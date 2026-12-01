#!/usr/bin/env bash
# Runs every check in the repo: formatters, linters, type checkers and tests.
# CI runs this script too, and Claude's stop hook runs it when Claude finishes
# a turn that changed files.
set -euo pipefail

cd "$(dirname "$0")/.."

# npm ci reinstalls every workspace, so it runs only when node_modules is
# missing or older than the lockfile. In CI it always runs.
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci --no-audit --no-fund --loglevel=error
fi
npm run --silent format:check
# Terraform's own format, which no plan checks, with what it would change. Only
# the files git would commit (scripts/terraform-files.sh): an ignored
# terraform.tfvars holds private values, which a diff would print, and Claude's
# stop hook would pass on. CI installs Terraform for it, so only a machine
# without Terraform skips it, and CI fails without it.
if command -v terraform >/dev/null; then
  scripts/terraform-files.sh | xargs -0 -r terraform fmt -check -diff
elif [[ -n "${CI:-}" ]]; then
  echo "Terraform isn't installed, so terraform fmt can't run. CI must set it up." >&2
  exit 1
else
  echo "Terraform isn't installed, so terraform fmt is skipped. CI runs it."
fi
npm run --silent lint
npm run --silent typecheck
# The frontend's production build, which catches what only the bundler sees.
npm run --silent build --workspace frontend -- --logLevel warn
# Database tests need the throwaway Postgres from compose.test.yaml.
docker compose --file compose.test.yaml up --detach --wait --quiet-pull
npm test --silent

echo "All checks passed."
