# First-time setup and updates: checks Node.js, installs pinned dependencies, builds the app,
# places the research archive in the data folder and creates a desktop shortcut.
param([string]$ResearchZip = '')
. "$PSScriptRoot\common.ps1"
Write-Host ''
Write-Host 'Mini RvR Design Studio setup' -ForegroundColor Yellow

$nv = Get-NodeVersion
if (-not $nv -or $nv -lt $MinNode) {
  Write-Fail "Node.js $MinNode or newer is required (found: $(if ($nv) { $nv } else { 'none' }))."
  Write-Host '  Install it with:  winget install OpenJS.NodeJS.LTS'
  Write-Host '  or download the LTS installer from https://nodejs.org/ , then run this setup again.'
  Read-Host 'Press Enter to close'
  exit 3
}
Write-Ok "Node.js $nv"

if (Test-Studio) {
  Write-Step 'Stopping the running studio before updating'
  & "$PSScriptRoot\stop.ps1" | Out-Null
}

Push-Location $AppDir
try {
  Write-Step 'Installing pinned dependencies (npm ci; needs internet the first time)'
  & npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
  Write-Step 'Building the application'
  & npm run build
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
  Write-Ok 'Build complete'
} catch {
  Write-Fail $_
  Pop-Location
  Read-Host 'Press Enter to close'
  exit 1
}
Pop-Location

New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'research') | Out-Null
$research = Join-Path $DataDir 'research'
$existing = Get-ChildItem $research -Filter '*.zip' -ErrorAction SilentlyContinue
if (-not $existing) {
  $candidates = @(@($ResearchZip, (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT\RvR Planning\mini-rvr-research.zip'), (Join-Path $env:USERPROFILE 'Documents\ChatGPT\RvR Planning\mini-rvr-research.zip')) | Where-Object { $_ -and (Test-Path $_) })
  if ($candidates) {
    Copy-Item $candidates[0] (Join-Path $research 'mini-rvr-research.zip')
    Write-Ok "Research archive copied from $($candidates[0])"
  } else {
    Write-Host '  Research archive not found automatically. Import it from the Dashboard after launch.' -ForegroundColor Yellow
  }
} else { Write-Ok 'Research archive already present' }

try {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut((Join-Path $desktop 'Mini RvR Design Studio.lnk'))
  $lnk.TargetPath = Join-Path $AppDir 'Start Design Studio.cmd'
  $lnk.WorkingDirectory = $AppDir
  $lnk.WindowStyle = 7
  $lnk.Description = 'Mini RvR Design Studio'
  $lnk.Save()
  Write-Ok 'Desktop shortcut created'
} catch { Write-Host '  (Desktop shortcut could not be created; use "Start Design Studio.cmd")' }

Write-Ok "Setup finished. Data folder: $DataDir"
Write-Host '  Start the studio with the desktop shortcut or "Start Design Studio.cmd".'
Start-Sleep -Seconds 3
