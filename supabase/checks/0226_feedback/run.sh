#!/bin/bash
# Runs 0226 against a throwaway schema in a local Postgres and checks who
# can send, read and triage feedback, by calling each function as each
# person. Needs psql and a database you can drop the public and auth
# schemas of — never point this at a real project: stub.sql drops both.
#
#   PGDATABASE=scratch supabase/checks/0226_feedback/run.sh
#
# Set MIGRATION to run a changed copy instead (that is how the mutation
# checks run). Prints "ALL CHECKS PASSED", or stops at the first failure.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mig="$here/../../migrations"
{ cat "$here/stub.sql" "${MIGRATION:-$mig/0226_feedback.sql}" "$here/checks.sql"; echo "\\echo ALL CHECKS PASSED"; } \
  | psql -q -X -v ON_ERROR_STOP=1 2>&1 | grep -E "ALL CHECKS PASSED|ERROR|FAILED" || true
