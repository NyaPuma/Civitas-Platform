#!/usr/bin/env bash
# Backup/restore drill: dumps every service database from the running
# compose Postgres, restores the identity database into a scratch database
# and verifies the restore (tables exist, row counts readable).
# Safety: never touches the source databases; the scratch DB is dropped.
set -euo pipefail

cd "$(dirname "$0")/.."
PG_USER="${POSTGRES_USER:-postgres}"
WORKDIR="${1:-/tmp/opencode/civitas-backups}"
mkdir -p "$WORKDIR"

DATABASES="$(docker compose exec -T postgres psql -U "$PG_USER" -d postgres -Atqc \
  "SELECT datname FROM pg_database WHERE datname LIKE 'civitas_%' AND datname NOT LIKE '%\_test' ORDER BY 1")"

if [ -z "$DATABASES" ]; then
  echo "no civitas_* databases found; is compose up?" >&2
  exit 1
fi

for db in $DATABASES; do
  out="$WORKDIR/${db}.sql"
  echo "dumping $db -> $out"
  docker compose exec -T postgres pg_dump -U "$PG_USER" -d "$db" --clean --if-exists > "$out"
  test -s "$out"
done

echo "restoring civitas_identity into civitas_restore_test"
docker compose exec -T postgres psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 -qc \
  "DROP DATABASE IF EXISTS civitas_restore_test" -qc \
  "CREATE DATABASE civitas_restore_test OWNER $PG_USER"
docker compose exec -T postgres psql -U "$PG_USER" -d civitas_restore_test -v ON_ERROR_STOP=1 -q \
  < "$WORKDIR/civitas_identity.sql"

TENANTS="$(docker compose exec -T postgres psql -U "$PG_USER" -d civitas_restore_test -Atqc \
  "SELECT count(*) FROM tenants")"
TABLES="$(docker compose exec -T postgres psql -U "$PG_USER" -d civitas_restore_test -Atqc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")"
echo "restore verified: tables=$TABLES tenants=$TENANTS"

docker compose exec -T postgres psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 -qc \
  "DROP DATABASE civitas_restore_test"
echo "backup drill OK (dumps kept in $WORKDIR)"
