# Виконує всі кроки лабораторної 01…19 по черзі (база sportsclub створюється з нуля).
# Окремий крок:  docker exec sportsclub_mongo1 mongosh sportsclub --quiet --file /lab06/04_crud_read.js
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Join-Path $PSScriptRoot "..")
Get-ChildItem lab06\[0-9][0-9]_*.js | Sort-Object Name | ForEach-Object {
    Write-Host "`n########## $($_.Name)"
    docker exec sportsclub_mongo1 mongosh sportsclub --quiet --file "/lab06/$($_.Name)"
}
