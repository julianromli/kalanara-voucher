#!/usr/bin/env bash
# Applies the repo migrations to a THROWAWAY local Postgres and runs the
# panel migration contract tests (test/sql/panel-*.test.sql). Never point this
# at the Supabase project.
#
#   PGHOST=/path/to/socket PGPORT=54329 PGUSER=postgres scripts/test-panel-migration-local.sh
#
# Needs a local superuser connection. It drops and recreates the database
# named by TEST_DB (default kv_panel_test). Supabase-only pieces (auth schema,
# roles, pg_cron, storage) are stubbed in test/sql/supabase-stubs.sql;
# migrations that need more than the stubs (006 storage, 034 pg_cron) are
# skipped without running, and 003 runs without its one invalid statement
# (CREATE POLICY IF NOT EXISTS). Any other error in a migration stops the
# script.
#
# Connection guard: the script only talks to a Unix socket or a loopback host.
# It refuses PGSERVICE and PGHOSTADDR (both can redirect libpq elsewhere), any
# PGHOST entry that is not a socket path, localhost, 127.0.0.1 or ::1, a
# non-local DATABASE_URL, and a TEST_DB that is not a plain database name.
set -euo pipefail

refuse() {
  echo "Refusing to run: $1. This script only runs against a local throwaway Postgres." >&2
  exit 1
}

is_local_host() {
  case "$1" in
    /*|localhost|127.0.0.1|::1) return 0 ;;
    *) return 1 ;;
  esac
}

[[ -z "${PGSERVICE:-}" ]] || refuse "PGSERVICE is set"
[[ -z "${PGHOSTADDR:-}" ]] || refuse "PGHOSTADDR is set"

if [[ -n "${PGHOST:-}" ]]; then
  IFS=',' read -r -a HOSTS <<< "${PGHOST}"
  for host in "${HOSTS[@]}"; do
    is_local_host "${host}" || refuse "PGHOST entry '${host}' is not a socket or loopback host"
  done
fi

if [[ -n "${DATABASE_URL:-}" ]]; then
  if [[ ! "${DATABASE_URL}" =~ ^postgres(ql)?://([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/[A-Za-z0-9_]*)?$ ]]; then
    refuse "DATABASE_URL is not a plain loopback URL"
  fi
fi

DB="${TEST_DB:-kv_panel_test}"
[[ "${DB}" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || refuse "TEST_DB must be a plain database name"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PSQL=(psql -X -v ON_ERROR_STOP=1 -q)

"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}" \
  -c "ALTER DATABASE ${DB} SET search_path = public, extensions" >/dev/null
"${PSQL[@]}" -d "${DB}" -f "${ROOT}/test/sql/supabase-stubs.sql" >/dev/null

ERR="$(mktemp)"
trap 'rm -f "${ERR}"' EXIT
for file in "${ROOT}"/lib/supabase/migrations/*.sql; do
  name="$(basename "${file}")"
  case "${name}" in
    006_services_storage.sql|034_*)
      echo "skipped (needs Supabase-only pieces): ${name}"
      continue
      ;;
    003_midtrans_integration.sql)
      # Its last statement uses CREATE POLICY IF NOT EXISTS, which Postgres
      # has never supported. Run every other statement of the file.
      echo "ran without its invalid CREATE POLICY IF NOT EXISTS statement: ${name}"
      if ! sed '/^CREATE POLICY IF NOT EXISTS/,/;/d' "${file}" | "${PSQL[@]}" -d "${DB}" -f - >/dev/null 2>"${ERR}"; then
        echo "FAILED: ${name}"
        cat "${ERR}"
        exit 1
      fi
      continue
      ;;
  esac
  if ! "${PSQL[@]}" -d "${DB}" -f "${file}" >/dev/null 2>"${ERR}"; then
    echo "FAILED: ${name}"
    cat "${ERR}"
    exit 1
  fi
done

for test_file in "${ROOT}"/test/sql/panel-*.test.sql; do
  "${PSQL[@]}" -d "${DB}" -f "${test_file}"
done
