#!/usr/bin/env bash
# Can the database be built from nothing out of supabase/migrations?
#
# If the live project were ever lost, this folder is what would bring the
# tables, rules and functions back (the data itself is Supabase's backups).
# Until 29 Dec 2026 it could not: six files did not run and two were missing.
#
# Builds an empty local Supabase database in Docker, runs every file in order
# and throws it away. It never touches the live project: nothing here is
# linked to it. Needs Docker. KEEP=1 leaves the database up on port 55322.
#
# A new project needs two things this makes up for itself, before the files:
#   - the vault secret push_webhook_secret (see 0038), a real one there;
#   - moderation_verify_secret, which the picture check reads once in use.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
cli=(npx --yes supabase@3.8.0 --workdir "$work")

finish() {
  [ "${KEEP:-}" = 1 ] || "${cli[@]}" stop --no-backup >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap finish EXIT

mkdir -p "$work/supabase"
cp -r "$repo/supabase/migrations" "$work/supabase/migrations"
cat > "$work/supabase/config.toml" <<'TOML'
project_id = "hypefy-rebuild-check"
[db]
port = 55322
shadow_port = 55320
major_version = 17
[db.vault]
push_webhook_secret = "made-up-for-the-rebuild-check"
moderation_verify_secret = "made-up-for-the-rebuild-check"
TOML

"${cli[@]}" db start
echo "Rebuilt from $(ls "$repo"/supabase/migrations/*.sql | wc -l) files."
