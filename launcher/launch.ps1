# Starts the local service (if needed) and opens the Design Studio in the default browser.
. "$PSScriptRoot\common.ps1"
Write-Host ''
Write-Host 'Mini RvR Design Studio' -ForegroundColor Yellow

if (Test-Studio) {
  Write-Ok "Already running. Opening $Url"
  Start-Process $Url
  exit 0
}
if (Test-PortBusy) {
  Write-Fail "Port $Port is used by another program. Close that program, or set the MRVR_PORT environment variable to another port and run again."
  Read-Host 'Press Enter to close'
  exit 2
}

$nv = Get-NodeVersion
if (-not $nv) {
  Write-Fail 'Node.js is not installed. Run "Setup Design Studio.cmd" first (it explains how to install Node.js).'
  Read-Host 'Press Enter to close'
  exit 3
}
if ($nv -lt $MinNode) {
  Write-Fail "Node.js $nv is too old. Version $MinNode or newer is required. Install the current LTS from https://nodejs.org/ and run again."
  Read-Host 'Press Enter to close'
  exit 3
}
$server = Join-Path $AppDir 'server\dist\main.js'
$index  = Join-Path $AppDir 'dist\index.html'
if (-not (Test-Path $server) -or -not (Test-Path $index)) {
  Write-Fail 'The application is not built yet. Run "Setup Design Studio.cmd" first.'
  Read-Host 'Press Enter to close'
  exit 4
}

New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'logs') | Out-Null
$log = Join-Path $DataDir 'logs\launcher-service-output.log'
Write-Step "Starting local service on $Url"
$env:MRVR_PORT = "$Port"
$env:MRVR_DATA_DIR = $DataDir
$p = Start-Process -FilePath 'node' -ArgumentList @("`"$server`"") -WorkingDirectory $AppDir -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru

$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 250
  if ($p.HasExited) { break }
  if (Test-Studio) { $ok = $true; break }
}
if (-not $ok) {
  Write-Fail "The service did not start. Details: $log.err"
  if (Test-Path "$log.err") { Get-Content "$log.err" -Tail 20 }
  Read-Host 'Press Enter to close'
  exit 5
}
Set-Content -Path (Join-Path $DataDir 'logs\service.pid') -Value $p.Id
Write-Ok "Running (process $($p.Id)). Data folder: $DataDir"
Start-Process $Url
Write-Host '  The studio keeps running in the background. Use "Stop Design Studio.cmd" to stop it.'
Start-Sleep -Seconds 2
