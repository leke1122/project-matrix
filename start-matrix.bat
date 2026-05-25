@echo off
REM ============================================================
REM  Project Matrix 一键启动
REM  双击本文件即可（窗口会保持打开）
REM  控制台: http://127.0.0.1:3920
REM ============================================================
chcp 65001 >nul 2>&1
title Project Matrix
echo.
echo [启动中] Project Matrix ...
echo.

pushd "%~dp0" 2>nul || (
  echo [错误] 无法进入目录: %~dp0
  pause
  exit /b 1
)

set "ROOT=%CD%"
set "LOG=%ROOT%\start-matrix.log"
set "PROJECT_MATRIX_ROOT=%ROOT%"
set MATRIX_UI_PORT=3920
set MATRIX_OPEN_BROWSER=1

if defined APPDATA set "PATH=%APPDATA%\npm;%PATH%"

echo [%date% %time%] start >> "%LOG%"

echo  ============================================
echo   Project Matrix
echo   目录: %ROOT%
echo  ============================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [错误] 未安装 Node.js，请从 https://nodejs.org 安装 18+
  pause
  exit /b 1
)
echo [OK] Node:
node -v
echo.

where redbook >nul 2>&1
if errorlevel 1 (
  echo [提示] 正在安装 redbook（可选）...
  call npm i -g @lucasygu/redbook >> "%LOG%" 2>&1
)
where redbook >nul 2>&1
if errorlevel 1 (
  echo [提示] 未安装 redbook，调研仍可用 xiaohongshu-mcp
) else (
  echo [OK] redbook:
  redbook --version 2>nul
)
echo.

echo [步骤] 释放端口 3920 / 3921 ...
for %%P in (3920 3921) do (
  for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%%P " ^| findstr LISTENING') do (
    echo   结束进程 %%a 端口 %%P
    taskkill /PID %%a /F >nul 2>&1
  )
)
ping -n 3 127.0.0.1 >nul

if not exist "%ROOT%\node_modules\" (
  echo [步骤] npm install ...
  call npm install
  if errorlevel 1 goto show_fail
) else (
  echo [步骤] 依赖已就绪
)

echo [步骤] npm run build（约 30 秒）...
call npm run build >> "%LOG%" 2>&1
if errorlevel 1 goto show_fail

if not exist "%ROOT%\packages\dashboard\dist\server.js" (
  echo [错误] 缺少 server.js，编译可能失败
  goto show_fail
)

netstat -ano | findstr ":%MATRIX_UI_PORT% " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
  echo [提示] 端口 %MATRIX_UI_PORT% 占用，改用 3921
  set MATRIX_UI_PORT=3921
)

echo.
echo [完成] 正在打开控制台
echo        http://127.0.0.1:%MATRIX_UI_PORT%
echo        关闭本窗口 = 停止服务
echo        日志: %LOG%
echo.

set NODE_ENV=production
node "%ROOT%\packages\dashboard\dist\server.js" 2>> "%LOG%"
set EXITCODE=%ERRORLEVEL%
if not "%EXITCODE%"=="0" goto show_fail
goto end_pause

:show_fail
echo.
echo [错误] 启动失败，日志末尾:
type "%LOG%" 2>nul | more +0
goto end_pause

:end_pause
echo.
pause
popd 2>nul
exit /b %EXITCODE%
