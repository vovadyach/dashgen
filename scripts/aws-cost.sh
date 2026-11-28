#!/usr/bin/env bash
# make aws-cost: npm run cost on AWS (docs/runbooks/costs.md), for the
# session's own runs table, which make aws-down deletes with the database. It
# runs the report as a one-off task in the backend's network, on the image the
# backend runs, pinned by its digest, so the report comes from the same code
# as the runs, even after make aws-image moved the dev tag without a deploy.
# The task gets the migrations' settings (infra/aws/session/ecs.tf), which
# reach only the database, in a task definition of its own family,
# dashgen-cost, so a deploy doesn't wait for it, with the report as its
# command, so that started by itself, it never runs the migrations or the
# seed. It only reads, so it takes no deploy lock. It prints the report once CloudWatch has all of it, and only
# the report: its messages go to stderr, so make aws-cost > file keeps just
# that. For a session's final numbers, run make aws-close first, so that no
# question comes in after the report.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/aws-session.sh

cluster=$(output cluster)
service=$(output backend_service)
template=$(output migrate_template)
log_group=$(output migrate_log_group)
subnets=$(output private_subnets)
security_group=$(output backend_security_group)
# Each in an assignment of its own: a failed read inside another command's
# arguments wouldn't stop the script.
image_tag=$(output image_tag)

# The image the backend runs. Each deploy pins it by its digest; before the
# first one, the service still has Terraform's template, on a tag.
backend=$(aws ecs describe-services --cluster "$cluster" --services "$service" \
  --query 'services[0].taskDefinition' --output text)
image=$(aws ecs describe-task-definition --task-definition "$backend" \
  --query "taskDefinition.containerDefinitions[?name=='backend'].image | [0]" \
  --output text)
if [[ $image != *@sha256:* ]]; then
  echo "The backend runs $image, not an image pinned by its digest: deploy it first, with make aws-deploy." >&2
  exit 1
fi
definition=$(pin_task_definition "$template" dashgen-cost "$image" "$image_tag" \
  '["node", "src/scripts/cost.ts"]')

# In the private subnets, in the backend's security group, with no public IP.
started=$(aws ecs run-task --cluster "$cluster" --task-definition "$definition" \
  --launch-type FARGATE --started-by make-aws-cost \
  --network-configuration "awsvpcConfiguration={subnets=[$subnets],securityGroups=[$security_group],assignPublicIp=DISABLED}" \
  --query '[tasks[0].taskArn, failures[0].reason]' --output text)
read -r task failure <<<"$started"
if [[ $task == None ]]; then
  echo "ECS didn't start the task: $failure" >&2
  exit 1
fi

echo "Started the cost report's task. It takes about a minute." >&2
aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"

errors=$(mktemp)
trap 'rm -f "$errors"' EXIT

# The task's lines in CloudWatch, without their timestamps. None yet while its
# log stream doesn't exist, as when the container never started. Any other
# error, like an expired sign-in, shows as it is, and fails, since running
# the task again wouldn't help.
task_output() {
  if aws logs filter-log-events --log-group-name "$log_group" \
    --log-stream-names "migrate/migrate/${task##*/}" \
    --query 'events[].[message]' --output text 2>"$errors"; then
    return 0
  fi
  if grep -q ResourceNotFoundException "$errors"; then
    return 0
  fi
  cat "$errors" >&2
  return 1
}

# Only the report's own lines: its header, its dated rows and its Total row,
# or its one line when there are no runs. Any other line, like a database
# retry's warning, stays out, even between the rows: CloudWatch can order the
# container's stderr among its stdout. It fails until all of them are there:
# the Total row, after days whose questions add up to the Total's.
report_lines() {
  awk '
    $0 == "No runs yet." { print; whole = 1; exit }
    index($0, "Day (UTC) ") == 1 { started = 1; print; next }
    !started { next }
    $1 == "Total" { print; whole = ($2 == questions); exit }
    $1 ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/ { print; questions += $2 }
    END { exit !whole }
  '
}

# How it ended: the container's exit code, or why ECS stopped it before it ran.
ended=$(aws ecs describe-tasks --cluster "$cluster" --tasks "$task" \
  --query 'tasks[0].[containers[0].exitCode, stoppedReason]' --output text)
read -r code reason <<<"$ended"
if [[ $code != 0 ]]; then
  task_output >&2 || true
  echo "The cost report's task failed, with exit code $code: $reason" >&2
  exit 1
fi

# CloudWatch can show a task's lines a few seconds after it stops, and some
# before others.
for attempt in {1..10}; do
  lines=$(task_output) || exit 1
  if report=$(report_lines <<<"$lines"); then
    printf '%s\n' "$report"
    exit 0
  fi
  if ((attempt < 10)); then
    sleep 3
  fi
done
echo "The cost report's task ended, but its whole report isn't in $log_group after 30 seconds: run make aws-cost again." >&2
if [[ -n $lines ]]; then
  echo "What's there so far:" >&2
  printf '%s\n' "$lines" >&2
fi
exit 1
