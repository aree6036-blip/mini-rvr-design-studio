# Shared settings for the Mini RvR Design Studio launcher scripts.
$ErrorActionPreference = 'Stop'
$Script:AppDir  = Split-Path -Parent $PSScriptRoot
$Script:Port    = if ($env:MRVR_PORT) { [int]$env:MRVR_PORT } else { 47820 }
$Script:DataDir = if ($env:MRVR_DATA_DIR) { $env:MRVR_DATA_DIR } else { Join-Path $env:USERPROFILE 'MiniRvRDesignStudio' }
$Script:Url     = "http://127.0.0.1:$Port/"
$Script:MinNode = [version]'20.19.0'

function Write-Step($msg) { Write-Host "  > $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "  OK $msg" -ForegroundColor Green }
function Write-Fail($msg) { Write-Host "  ERROR: $msg" -ForegroundColor Red }

function Get-NodeVersion {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { return $null }
  $v = (& node --version) -replace '^v', ''
  try { return [version]$v } catch { return $null }
}

function Test-Studio {
  try {
    $r = Invoke-RestMethod -Uri "$($Script:Url)api/health" -TimeoutSec 2
    return ($r.app -eq 'mini-rvr-design-studio')
  } catch { return $false }
}

function Test-PortBusy {
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $c.Connect('127.0.0.1', $Script:Port)
    $c.Close()
    return $true
  } catch { return $false }
}
