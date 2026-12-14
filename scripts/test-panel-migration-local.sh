#!/usr/bin/env bash
# Applies the repo migrations to a THROWAWAY local Postgres and runs the
# migration 043 contract test. Never point this at the Supabase project.
#
#   PGHOST=/path/to/socket PGPORT=54329 PGUSER=postgres scripts/test-panel-migration-local.sh
#
# Needs a local superuser connection. It drops and recreates the database
# named by TEST_DB (default kv_panel_test). Supabase-only pieces (auth schema,
# roles, pg_cron, storage) are stubbed in test/sql/supabase-stubs.sql;
# migrations that need more than the stubs (003 legacy syntax, 006 storage,
# 034 pg_cron) are skipped and reported. Any other failure stops the run.
set -euo pipefail

if [[ "${PGHOST:-}" == *supabase* ]]; then
  echo "Refusing to run against a Supabase host." >&2
  exit 1
fi

DB="${TEST_DB:-kv_panel_test}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PSQL=(psql -v ON_ERROR_STOP=1 -q)

"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}" \
  -c "ALTER DATABASE ${DB} SET search_path = public, extensions" >/dev/null
"${PSQL[@]}" -d "${DB}" -f "${ROOT}/test/sql/supabase-stubs.sql" >/dev/null

ERR="$(mktemp)"
for file in "${ROOT}"/lib/supabase/migrations/*.sql; do
  if ! "${PSQL[@]}" -d "${DB}" -f "${file}" >/dev/null 2>"${ERR}"; then
    case "$(basename "${file}")" in
      003_*|006_services_storage.sql|034_*) echo "skipped (needs Supabase-only pieces): $(basename "${file}")" ;;
      *) echo "FAILED: $(basename "${file}")"; cat "${ERR}"; exit 1 ;;
    esac
  fi
done

"${PSQL[@]}" -d "${DB}" -f "${ROOT}/test/sql/panel-stamp-receipts.test.sql"
