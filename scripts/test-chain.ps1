# 全链路自检（在项目根目录执行）
# powershell -ExecutionPolicy Bypass -File scripts/test-chain.ps1

$ErrorActionPreference = "Continue"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
$env:PATH = "$env:APPDATA\npm;$env:PATH"

Write-Host ""
Write-Host "=== Project Matrix 全链路自检 ===" -ForegroundColor Cyan
Write-Host ""

Write-Host "[1] Node.js"
node -v
if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: 安装 Node 18+" -ForegroundColor Red; exit 1 }
Write-Host "OK"
Write-Host ""

Write-Host "[2] redbook CLI"
if (-not (Get-Command redbook -ErrorAction SilentlyContinue)) {
  Write-Host "WARN: 安装 redbook..." -ForegroundColor Yellow
  npm i -g @lucasygu/redbook
}
redbook --version 2>$null
Write-Host "OK (若 Cookie 失败，调研仍可用 MCP)"
Write-Host ""

Write-Host "[3] npm run build"
npm run build
if ($LASTEXITCODE -ne 0) { exit 1 }
Write-Host "OK"
Write-Host ""

Write-Host "[4] redbook 适配器"
node --input-type=module -e "import { resolveRedbookExecutable } from './packages/core/dist/adapters/redbook-cli.js'; import { enrichNotesWithRedbookViral } from './packages/core/dist/adapters/redbook-viral.js'; console.log('bin', await resolveRedbookExecutable()); const r = await enrichNotesWithRedbookViral({ urls: ['https://www.xiaohongshu.com/explore/692287f1000000001e021b0b'], tryViralTemplate: true }); console.log('available', r.available); console.log('skip', r.skippedReason||''); r.items.forEach(i => console.log(i.command, i.output.slice(0,100)));"
Write-Host ""

Write-Host "[5] 控制台"
try {
  $h = Invoke-WebRequest -Uri "http://127.0.0.1:3920/api/health" -UseBasicParsing -TimeoutSec 3
  Write-Host "OK:" $h.Content
} catch {
  Write-Host "未启动 -> 双击 一键启动-ProjectMatrix.bat" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "=== 完成 ===" -ForegroundColor Green
