#!/usr/bin/env bash
# Виконує всі кроки лабораторної в mongosh по черзі (01–03 перестворюють базу з нуля).
# Окремий крок:  docker compose exec mongo mongosh sportblog --quiet --file /lab07/04_aggregations.js
set -euo pipefail
cd "$(dirname "$0")/.."
for f in lab07/[0-9][0-9]_*.js; do
  echo; echo "########## $(basename "$f")"
  docker compose exec -T mongo mongosh sportblog --quiet --file "/lab07/$(basename "$f")"
done
