#!/usr/bin/env bash
# Демонстрація реплікації: стан rs0 → запис і читання з усіх вузлів → аварія PRIMARY → повернення вузла.
set -euo pipefail
DOCKER=${DOCKER:-docker}
M="mongosh --quiet --file"

$DOCKER exec sportsclub_mongo1 $M /lab06/replication/01_status.js
$DOCKER exec sportsclub_mongo1 $M /lab06/replication/02_write_read.js

echo; echo ">>> docker kill sportsclub_mongo1   (аварійна зупинка первинного вузла)"
$DOCKER kill sportsclub_mongo1 >/dev/null
$DOCKER exec sportsclub_mongo2 $M /lab06/replication/03_failover.js

echo; echo ">>> docker start sportsclub_mongo1  (вузол повертається)"
$DOCKER start sportsclub_mongo1 >/dev/null
$DOCKER exec sportsclub_mongo2 $M /lab06/replication/04_recovery.js
