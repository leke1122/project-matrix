@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 正在 build 并启动 Project Matrix 控制台 ...
call npm run build
if errorlevel 1 pause & exit /b 1
echo 打开 http://localhost:3920
node packages\dashboard\dist\server.js
