#!/bin/sh
# Adatbázisteszt üres, eldobható Postgresen (PGHOST, PGUSER stb. környezeti változókkal). Élő adatbázison NE futtasd.
set -e
cd "$(dirname "$0")/.."
psql -v ON_ERROR_STOP=1 -q -f tests/db_stub.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q -1 -f "$f"; done
psql -v ON_ERROR_STOP=1 -q -f tests/db_test.sql
echo "Adatbázistesztek rendben."
