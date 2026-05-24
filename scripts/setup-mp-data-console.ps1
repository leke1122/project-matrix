# mp-data-console 一键安装与启动（Windows）
# 用法: powershell -ExecutionPolicy Bypass -File scripts/setup-mp-data-console.ps1

$ErrorActionPreference = "Continue"
$InstallRoot = Join-Path (Split-Path $PSScriptRoot -Parent) "vendor\mp-data-console"
$LogFile = Join-Path $PSScriptRoot "..\mp-data-console-setup.log"
$Repo = "https://github.com/joshleeeeee/mp-data-console.git"

function Log($msg) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

Remove-Item $LogFile -ErrorAction SilentlyContinue
Log "=== mp-data-console setup start ==="

New-Item -ItemType Directory -Path "E:\tools" -Force | Out-Null

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Log "ERROR: git not found"
  exit 1
}
Log "git=$(git --version)"

$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) {
  Log "ERROR: python not found (need 3.11+)"
  exit 1
}
Log "python=$(python --version 2>&1)"

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Log "ERROR: node not found (need 20+)"
  exit 1
}
Log "node=$(node --version 2>&1)"

if (Test-Path $InstallRoot\.git) {
  Log "clone=already_present"
} else {
  Log "clone=start $Repo -> $InstallRoot"
  git clone $Repo $InstallRoot 2>&1 | ForEach-Object { Log "git: $_" }
  if ($LASTEXITCODE -ne 0) {
    Log "clone=failed exit=$LASTEXITCODE"
    exit 1
  }
  Log "clone=ok"
}

Set-Location $InstallRoot
Log "cwd=$InstallRoot"

if (-not (Test-Path .venv\Scripts\python.exe)) {
  Log "venv=creating"
  python -m venv .venv 2>&1 | ForEach-Object { Log "venv: $_" }
}
$PyExe = Join-Path $InstallRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $PyExe)) {
  Log "ERROR: venv python missing"
  exit 1
}

Log "pip=install requirements"
& $PyExe -m pip install -r requirements.txt 2>&1 | ForEach-Object { Log "pip: $_" }
if ($LASTEXITCODE -ne 0) {
  Log "pip=failed exit=$LASTEXITCODE"
  exit 1
}

if (-not (Test-Path web\node_modules)) {
  Log "npm=install web"
  Push-Location web
  npm install 2>&1 | ForEach-Object { Log "npm: $_" }
  Pop-Location
  if ($LASTEXITCODE -ne 0) {
    Log "npm=failed exit=$LASTEXITCODE"
    exit 1
  }
}

# 停止旧进程（同端口）
Get-NetTCPConnection -LocalPort 18011 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Get-NetTCPConnection -LocalPort 5173 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

$backendLog = Join-Path $InstallRoot "mp-backend.log"
$frontendLog = Join-Path $InstallRoot "mp-frontend.log"

Log "backend=start :18011"
$be = Start-Process -FilePath $PyExe `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "18011") `
  -WorkingDirectory $InstallRoot `
  -RedirectStandardOutput $backendLog `
  -RedirectStandardError $backendLog `
  -PassThru -WindowStyle Hidden
Log "backend_pid=$($be.Id)"

Log "frontend=start :5173"
$fe = Start-Process -FilePath "cmd.exe" `
  -ArgumentList @("/c", "npm run dev -- --host 127.0.0.1 --port 5173") `
  -WorkingDirectory (Join-Path $InstallRoot "web") `
  -RedirectStandardOutput $frontendLog `
  -RedirectStandardError $frontendLog `
  -PassThru -WindowStyle Hidden
Log "frontend_pid=$($fe.Id)"

Start-Sleep -Seconds 8

foreach ($url in @("http://127.0.0.1:18011/", "http://127.0.0.1:5173/")) {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15
    Log "probe $url -> HTTP $($r.StatusCode)"
  } catch {
    Log "probe $url -> FAIL $($_.Exception.Message)"
  }
}

Log "=== done ==="
Log "前端: http://127.0.0.1:5173"
Log "后端 API: http://127.0.0.1:18011/docs"
Log "日志: $LogFile , $backendLog , $frontendLog"
