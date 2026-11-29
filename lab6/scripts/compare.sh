#!/usr/bin/env bash
# Порівняльний аналіз реляційного (PostgreSQL) і документного (MongoDB) підходів на однакових даних спортклубу.
set -euo pipefail
DOCKER=${DOCKER:-docker}
PSQL="$DOCKER exec sportsclub_pg6 psql -U postgres -d sportsclub -q"
MONGO="$DOCKER exec sportsclub_mongo1 mongosh --quiet --file"

echo "=== 1. Генерація даних у PostgreSQL (схема лаби 4) ==="
$PSQL -f /compare/pg_seed.sql
echo "=== 2. Генерація тих самих даних у MongoDB (документна модель) ==="
$MONGO /compare/mongo_seed.js
echo "=== 3. Замір у PostgreSQL ==="
$PSQL -f /compare/pg_bench.sql
echo "=== 4. Замір у MongoDB і зведена таблиця ==="
$MONGO /compare/mongo_bench.js
