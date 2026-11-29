# Автоматизоване резервне копіювання БД sportsclub утилітою mongodump (Windows PowerShell).
# Що робить — див. backup.sh. Щоденний запуск о 02:00 через Планувальник завдань:
#   schtasks /Create /SC DAILY /ST 02:00 /TN "sportsclub_backup" /TR "powershell -ExecutionPolicy Bypass -File C:\шлях\lab06-mongodb\scripts\backup.ps1"
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Join-Path $PSScriptRoot "..")
$Keep = 5
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$archive = "/backups/sportsclub_$stamp.archive.gz"
function Log($msg) { $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"; Write-Host $line; Add-Content backups\backup.log $line -Encoding UTF8 }

Log "Початок резервного копіювання"
docker exec sportsclub_mongo1 mongodump --quiet --db sportsclub --gzip --archive=$archive
Log "mongodump → $archive"
docker exec sportsclub_mongo1 mongoexport --quiet --db sportsclub --collection members --jsonArray --pretty --out "/backups/members_$stamp.json"
Log "mongoexport members → /backups/members_$stamp.json"

docker exec sportsclub_mongo1 sh -c "ls -1t /backups/sportsclub_*.archive.gz | tail -n +$($Keep + 1) | xargs -r rm -f; ls -1t /backups/members_*.json | tail -n +$($Keep + 1) | xargs -r rm -f"
Log "Ротація: залишено останні $Keep копій"

docker exec sportsclub_mongo1 mongorestore --quiet --gzip --archive=$archive --nsFrom "sportsclub.*" --nsTo "sportsclub_restore.*" --drop
docker exec sportsclub_mongo1 mongosh --quiet --file /lab06/backup/verify_restore.js | Tee-Object -Variable verify
Add-Content backups\backup.log $verify -Encoding UTF8

Write-Host "`nФайли резервних копій:"
Get-ChildItem backups -File | Format-Table Name, @{n = "Size, KB"; e = { [math]::Round($_.Length / 1KB, 1) } }, LastWriteTime
