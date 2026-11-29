# Демонстрація реплікації: стан rs0 → запис і читання з усіх вузлів → аварія PRIMARY → повернення вузла.
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

docker exec sportsclub_mongo1 mongosh --quiet --file /lab06/replication/01_status.js
docker exec sportsclub_mongo1 mongosh --quiet --file /lab06/replication/02_write_read.js

Write-Host "`n>>> docker kill sportsclub_mongo1   (аварійна зупинка первинного вузла)"
docker kill sportsclub_mongo1 | Out-Null
docker exec sportsclub_mongo2 mongosh --quiet --file /lab06/replication/03_failover.js

Write-Host "`n>>> docker start sportsclub_mongo1  (вузол повертається)"
docker start sportsclub_mongo1 | Out-Null
docker exec sportsclub_mongo2 mongosh --quiet --file /lab06/replication/04_recovery.js
