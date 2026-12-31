#!/usr/bin/env bash
# Requires PostgreSQL 17 command line tools. No existing cluster is used.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d /tmp/retro-pg.XXXXXXXX)
cleanup() {
  if [[ -f "$tmp/data/postmaster.pid" ]]; then
    pg_ctl -D "$tmp/data" -m immediate -w stop >/dev/null
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
initdb -D "$tmp/data" -A trust --no-locale -E UTF8 -U postgres >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/log" -o "-h '' -k $tmp" -w start >/dev/null
migrations=()
for file in supabase/migrations/*.sql; do
  migrations+=(-f "$file")
done
psql -X -h "$tmp" -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c 'create role anon nologin' \
  "${migrations[@]}" -f tests/rooms.sql
