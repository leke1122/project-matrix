# Project Matrix — PowerShell 一键启动（在 PowerShell 里运行本脚本）
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
Set-Location -LiteralPath $Root
$env:PROJECT_MATRIX_ROOT = $Root
$env:MATRIX_UI_PORT = '3920'
$env:MATRIX_OPEN_BROWSER = '1'
$env:NODE_ENV = 'production'

Write-Host ''
Write-Host '========================================' -ForegroundColor Cyan
Write-Host ' Project Matrix' -ForegroundColor Cyan
Write-Host " 目录: $Root" -ForegroundColor Cyan
Write-Host '========================================' -ForegroundColor Cyan
Write-Host ''

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[错误] 未安装 Node.js' -ForegroundColor Red
  Read-Host '按 Enter 退出'
  exit 1
}
Write-Host '[OK] Node:' (node -v)

$server = Join-Path $Root 'packages\dashboard\dist\server.js'
if (-not (Test-Path -LiteralPath $server)) {
  Write-Host '[步骤] 未找到 server.js，正在 npm install + build ...' -ForegroundColor Yellow
  npm install
  if ($LASTEXITCODE -ne 0) { Read-Host 'build 失败，按 Enter'; exit 1 }
  npm run build
  if ($LASTEXITCODE -ne 0) { Read-Host 'build 失败，按 Enter'; exit 1 }
}

if (-not (Test-Path -LiteralPath $server)) {
  Write-Host "[错误] 仍缺少: $server" -ForegroundColor Red
  Read-Host '按 Enter 退出'
  exit 1
}

Write-Host ''
Write-Host "[完成] http://127.0.0.1:$($env:MATRIX_UI_PORT)" -ForegroundColor Green
Write-Host '关闭本窗口即停止服务' -ForegroundColor Gray
Write-Host ''

node $server
