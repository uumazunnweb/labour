#!/bin/bash
cd "$(dirname "$0")/.."
pkill -f "node src/server.js" 2>/dev/null; sleep 1
export PGPASSWORD=pw
psql -h 127.0.0.1 -U postgres -d postgres -qc 'DROP DATABASE IF EXISTS lc' -c 'CREATE DATABASE lc' 
psql -h 127.0.0.1 -U postgres -d lc -q -f prisma/migrations/20261218000000_init/migration.sql >/dev/null
export PRISMA_QUERY_ENGINE_LIBRARY=/tmp/dummy.so PRISMA_SCHEMA_ENGINE_BINARY=/tmp/dummy.so PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1
export DATABASE_URL=postgres://postgres:pw@127.0.0.1:5432/lc DB_SSL=false NODE_ENV=test PORT=3111 GM_EMAIL=president@test.org GM_PASSWORD='TestPresident123' LOGIN_RATE=10000 API_RATE=100000
(node src/server.js > /tmp/lc.log 2>&1 &); sleep 4; curl -s localhost:3111/health; echo
