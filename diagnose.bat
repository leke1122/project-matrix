@echo off
chcp 65001 >nul 2>&1
title Project Matrix 诊断
cd /d "%~dp0"
echo.
echo === Project Matrix 诊断 ===
echo 目录: %CD%
echo.
echo [Node]
where node 2>nul && node -v || echo 未安装 Node
echo.
echo [npm]
where npm 2>nul && npm -v || echo 未安装 npm
echo.
echo [redbook]
where redbook 2>nul && redbook --version 2>nul || echo 未安装 redbook
echo.
echo [端口 3920/3921]
netstat -ano | findstr ":3920 :3921" | findstr LISTENING
echo.
echo [server.js]
if exist "packages\dashboard\dist\server.js" (echo OK) else (echo 缺失，请 npm run build)
echo.
echo [最近日志]
if exist "start-matrix.log" (
  powershell -NoProfile -Command "Get-Content -LiteralPath 'start-matrix.log' -Tail 20"
) else (
  echo 无 start-matrix.log
)
echo.
pause
