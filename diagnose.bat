@echo off
if /i not "%~1"=="run" (
  start "Project Matrix 诊断" cmd /k "%~f0" run
  exit /b 0
)
chcp 65001 >nul 2>&1
cd /d "%~dp0" || (echo cd failed & pause & exit /b 1)
set "LOG=%~dp0dashboard-start.log"

echo ===== Project Matrix 诊断 =====
echo 目录: %CD%
echo.

echo [1] Node.js
where node 2>nul || echo   未找到 node
node -v 2>nul
npm -v 2>nul
echo.

echo [2] node_modules
if exist node_modules\ (echo   OK) else (echo   缺失 - 需要 npm install)
echo.

echo [3] 编译产物
if exist packages\core\dist\research.js (echo   core OK) else (echo   core 缺失)
if exist packages\dashboard\dist\server.js (echo   dashboard OK) else (echo   dashboard 缺失)
echo.

echo [4] 端口
netstat -ano | findstr ":3920 "
netstat -ano | findstr ":3921 "
echo.

echo [5] npm run build
call npm run build 2>&1 | more
echo.
echo 完整日志可查看: %LOG%
pause
