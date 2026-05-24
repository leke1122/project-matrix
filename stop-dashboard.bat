@echo off
chcp 65001 >nul 2>&1
echo 结束占用 3920 / 3921 的进程...
for %%P in (3920 3921) do (
  for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%%P " ^| findstr LISTENING') do (
    echo 结束 PID %%a 端口 %%P
    taskkill /PID %%a /F 2>nul
  )
)
echo 完成。请重新运行 start-dashboard.bat
pause
