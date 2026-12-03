#!/bin/bash
# Runs 0068 against a throwaway schema in a local Postgres and checks that a
# private account's Showcase stays hidden from signed-out visitors and from
# signed-in strangers. Needs psql and a database you can drop the public and
# auth schemas of — never point this at a real project: stub.sql starts by
# dropping both.
#
#   PGDATABASE=scratch supabase/checks/showcase_public/run.sh
#
# Prints "ALL CHECKS PASSED", or stops at the first check that failed.
# MIGRATION=<file> runs the checks against a different policy file.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mig="$here/../../migrations"
cat "$here/stub.sql" "${MIGRATION:-$mig/0068_showcase_boards.sql}" "$here/checks.sql" \
  | psql -q -X -v ON_ERROR_STOP=1 2>&1 | grep -E "ALL CHECKS PASSED|ERROR|FAILED"
