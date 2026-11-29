# Порівняльний аналіз реляційного (PostgreSQL) і документного (MongoDB) підходів на однакових даних спортклубу.
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "=== 1. Генерація даних у PostgreSQL (схема лаби 4) ==="
docker exec sportsclub_pg6 psql -U postgres -d sportsclub -q -f /compare/pg_seed.sql
Write-Host "=== 2. Генерація тих самих даних у MongoDB (документна модель) ==="
docker exec sportsclub_mongo1 mongosh --quiet --file /compare/mongo_seed.js
Write-Host "=== 3. Замір у PostgreSQL ==="
docker exec sportsclub_pg6 psql -U postgres -d sportsclub -q -f /compare/pg_bench.sql
Write-Host "=== 4. Замір у MongoDB і зведена таблиця ==="
docker exec sportsclub_mongo1 mongosh --quiet --file /compare/mongo_bench.js
