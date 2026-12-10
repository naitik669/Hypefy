#!/bin/bash
# Runs 0234, then old-style links, then 0236 twice (it must be idempotent)
# against a throwaway schema in a local Postgres, and checks short invite
# codes and the invite preview. Never point this at a real project: the
# stub drops the public and auth schemas.
#
#   PGDATABASE=scratch supabase/checks/0236_invite_short_codes/run.sh
#
# MIGRATION=<file> runs the checks against a different 0236 (for mutation
# checks: revert one part and see its check fail).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mig="${MIGRATION:-$here/../../migrations/0236_invite_short_codes.sql}"
cat "$here/../0234_invite_links/stub.sql" "$here/../../migrations/0234_invite_links.sql" "$here/seed.sql" "$mig" "$mig" "$here/checks.sql" \
  | psql -q -X -v ON_ERROR_STOP=1 2>&1 | grep -E "ALL CHECKS PASSED|ERROR|FAILED"
