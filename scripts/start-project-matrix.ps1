# Project Matrix 控制台启动
# 用法: powershell -ExecutionPolicy Bypass -File scripts/start-project-matrix.ps1

$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
Write-Host "Building project-matrix..."
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Starting dashboard http://localhost:3920"
node packages/dashboard/dist/server.js
