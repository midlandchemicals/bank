#!/usr/bin/env bash
# LOCAL DEVELOPMENT ONLY: rebuild the local database from the migrations and seed it.
# Needs a local Postgres on 127.0.0.1:54322 and scripts/dev-auth.mts running.
set -euo pipefail
cd "$(dirname "$0")/.."
export PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres
psql -qd postgres -c "drop database if exists bank with (force)" -c "create database bank"
psql -q -v ON_ERROR_STOP=1 -d bank -f supabase/local/supabase_stub.sql $(ls supabase/migrations/*.sql | sed 's/^/-f /')
psql -qd bank -c "alter role bank_app login password 'local'"
SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY=local-service-role-key \
DATABASE_OWNER_URL=postgres://postgres@127.0.0.1:54322/bank DEMO_PASSWORD=demo-password node scripts/seed.mts
