#!/bin/bash
# Runs 0233 twice (it must be idempotent) against a throwaway schema in a
# local Postgres and checks each of its five fixes. Needs psql and a
# database you can drop the public, auth and cron schemas of — never point
# this at a real project: stub.sql starts by dropping all three.
#
#   PGDATABASE=scratch supabase/checks/0233_audit_cheap_fixes/run.sh
#
# Prints "ALL CHECKS PASSED", or stops at the first check that failed.
# MIGRATION=<file> runs the checks against a different file (for mutation
# checks: revert one part and see its check fail).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mig="${MIGRATION:-$here/../../migrations/0233_audit_cheap_fixes.sql}"
cat "$here/stub.sql" "$mig" "$mig" "$here/checks.sql" \
  | psql -q -X -v ON_ERROR_STOP=1 2>&1 | grep -E "ALL CHECKS PASSED|ERROR|FAILED"
