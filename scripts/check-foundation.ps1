param(
    [string]$ApiBaseUrl = 'http://127.0.0.1:8000',
    [string]$WebBaseUrl = 'http://127.0.0.1:5173'
)

$ErrorActionPreference = 'Stop'

$health = Invoke-RestMethod -Uri "$ApiBaseUrl/api/v1/health"
$ready = Invoke-RestMethod -Uri "$ApiBaseUrl/api/v1/ready"
$proxied = Invoke-RestMethod -Uri "$WebBaseUrl/api/v1/health"
$shell = Invoke-WebRequest -Uri "$WebBaseUrl/" -UseBasicParsing

if ($health.status -ne 'ok' -or $ready.status -ne 'ready' -or $proxied.status -ne 'ok') {
    throw 'Expected a live API, a ready PostGIS database, and a working frontend proxy.'
}

if ($shell.Content -notmatch '<title>MedicineMap</title>') {
    throw 'The frontend did not serve the MedicineMap shell.'
}

Write-Output 'MedicineMap shell, API, PostGIS readiness, and frontend API proxy passed.'
