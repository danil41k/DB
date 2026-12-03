# Виконує всі кроки лабораторної в mongosh по черзі (01–03 перестворюють базу з нуля).
# Окремий крок:  docker compose exec mongo mongosh sportblog --quiet --file /lab07/04_aggregations.js
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Join-Path $PSScriptRoot "..")
Get-ChildItem lab07\[0-9][0-9]_*.js | Sort-Object Name | ForEach-Object {
    Write-Host "`n########## $($_.Name)"
    docker compose exec -T mongo mongosh sportblog --quiet --file "/lab07/$($_.Name)"
}
