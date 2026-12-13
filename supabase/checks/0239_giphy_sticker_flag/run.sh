#!/bin/bash
# Runs 0239 twice (it must be idempotent) against a throwaway schema in a
# local Postgres and checks what send_message keeps of a GIPHY sticker flag. Needs
# psql and a database you can drop the public and auth schemas of — never
# point this at a real project: stub.sql starts by dropping both.
#
#   PGDATABASE=scratch supabase/checks/0239_giphy_sticker_flag/run.sh
#
# Prints "ALL CHECKS PASSED", or stops at the first check that failed.
# MIGRATION=<file> runs the checks against a different file (for mutation
# checks: revert one part and see its check fail).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mig="${MIGRATION:-$here/../../migrations/0239_giphy_sticker_flag.sql}"
cat "$here/stub.sql" "$mig" "$mig" "$here/checks.sql" \
  | psql -q -X -v ON_ERROR_STOP=1 2>&1 | grep -E "ALL CHECKS PASSED|ERROR|FAILED"
