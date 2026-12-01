#!/usr/bin/env bash
# Lists the Terraform files in infra/ that git would commit, and that are
# there as plain files: tracked or new, but never an ignored one, like a
# terraform.tfvars, which holds private values, nor a deleted one whose
# deletion isn't staged yet. Not a folder or a link either, since Terraform
# would read what's in it or behind it, which git didn't choose.
# NUL-separated, for xargs -0. scripts/check.sh checks their format, and
# make fmt fixes it.
set -euo pipefail

cd "$(dirname "$0")/.."

git ls-files -z --cached --others --exclude-standard -- \
  'infra/*.tf' 'infra/*.tfvars' 'infra/*.tftest.hcl' |
  while IFS= read -r -d '' file; do
    if [[ -f $file && ! -L $file ]]; then printf '%s\0' "$file"; fi
  done
