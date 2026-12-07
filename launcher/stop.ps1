# Stops the local service cleanly.
. "$PSScriptRoot\common.ps1"
if (-not (Test-Studio)) { Write-Ok 'Design Studio is not running.'; Start-Sleep 1; exit 0 }
try {
  Invoke-RestMethod -Method Post -Uri "$($Url)api/shutdown" -Headers @{ 'X-MRVR-Client' = 'mini-rvr-design-studio'; 'Origin' = $Url.TrimEnd('/') } -TimeoutSec 5 | Out-Null
} catch { }
for ($i = 0; $i -lt 20; $i++) { if (-not (Test-Studio)) { break }; Start-Sleep -Milliseconds 250 }
if (Test-Studio) { Write-Fail 'The service did not stop. Close the node.exe process in Task Manager.'; Read-Host 'Press Enter'; exit 1 }
Write-Ok 'Design Studio stopped. Your work is saved in the browser and in the backups folder.'
Start-Sleep 2
