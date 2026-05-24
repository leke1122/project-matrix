@echo off
chcp 65001 >nul
echo 正在安装并启动 mp-data-console ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-mp-data-console.ps1"
echo.
echo 若上方无报错，请打开:
echo   前端 http://127.0.0.1:5173
echo   API  http://127.0.0.1:18011/docs
echo.
echo 详细日志: %~dp0..\mp-data-console-setup.log
pause
