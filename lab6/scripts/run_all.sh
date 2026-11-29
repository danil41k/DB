#!/usr/bin/env bash
# Виконує всі кроки лабораторної 01…19 по черзі (база sportsclub створюється з нуля).
# Окремий крок:  docker exec sportsclub_mongo1 mongosh sportsclub --quiet --file /lab06/04_crud_read.js
set -euo pipefail
DOCKER=${DOCKER:-docker}          # для Podman:  DOCKER=podman bash scripts/run_all.sh
cd "$(dirname "$0")/.."
for f in lab06/[0-9][0-9]_*.js; do
  echo; echo "########## $(basename "$f")"
  $DOCKER exec sportsclub_mongo1 mongosh sportsclub --quiet --file "/lab06/$(basename "$f")"
done
