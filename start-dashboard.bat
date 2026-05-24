@echo off
REM 双击时先打开一个不会自动关闭的 cmd 窗口
if /i not "%~1"=="run" (
  start "Project Matrix" cmd /k "%~f0" run
  exit /b 0
)

chcp 65001 >nul 2>&1
cd /d "%~dp0" || (
  echo [错误] 无法进入项目目录: %~dp0
  goto end_pause
)

set "LOG=%~dp0dashboard-start.log"
set "PROJECT_MATRIX_ROOT=%~dp0"
if "%PROJECT_MATRIX_ROOT:~-1%"=="\" set "PROJECT_MATRIX_ROOT=%PROJECT_MATRIX_ROOT:~0,-1%"
set MATRIX_UI_PORT=3920
set MATRIX_OPEN_BROWSER=1

echo [%date% %time%] start >> "%LOG%"
echo.>> "%LOG%"

echo.
echo  ========================================
echo   Project Matrix 控制台
echo   目录: %CD%
echo  ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [错误] 未找到 Node.js
  echo 请安装 Node.js 18+ : https://nodejs.org
  echo 安装后请重新打开本窗口。
  echo [错误] node not found >> "%LOG%"
  goto end_pause
)

echo Node:
node -v
npm -v 2>nul
echo.

if not exist "node_modules\" (
  echo [1/4] npm install ...
  call npm install
  if errorlevel 1 (
    echo [错误] npm install 失败 >> "%LOG%"
    call npm install >> "%LOG%" 2>&1
    goto show_fail
  )
)

echo [2/4] npm run build ...
call npm run build
if errorlevel 1 (
  echo [错误] build 失败，详情见 %LOG%
  call npm run build >> "%LOG%" 2>&1
  goto show_fail
)

if not exist "packages\dashboard\dist\server.js" (
  echo [错误] 缺少 packages\dashboard\dist\server.js
  echo missing server.js >> "%LOG%"
  goto show_fail
)

echo [3/4] 检查端口 ...
netstat -ano | findstr ":%MATRIX_UI_PORT% " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
  echo [警告] 端口 %MATRIX_UI_PORT% 占用，改用 3921
  set MATRIX_UI_PORT=3921
)

echo [4/4] 启动 http://127.0.0.1:%MATRIX_UI_PORT%
echo  日志追加: %LOG%
echo  关闭本窗口 = 停止服务
echo.

set NODE_ENV=production
node "packages\dashboard\dist\server.js" 2>> "%LOG%"
set EXITCODE=%ERRORLEVEL%
if not "%EXITCODE%"=="0" goto show_fail

echo.
echo 服务已正常退出。
goto end_pause

:show_fail
echo.
echo [错误] 启动失败
echo  日志文件: %LOG%
echo.
echo 可尝试:
echo   1. 双击 diagnose.bat
echo   2. 双击 stop-dashboard.bat 后重试
echo   3. 在本目录执行: npm install ^&^& npm run build
echo.
if exist "%LOG%" (
  echo --- 日志末尾 ---
  powershell -NoProfile -Command "Get-Content -LiteralPath '%LOG%' -Tail 30 -ErrorAction SilentlyContinue"
  echo ----------------
)
goto end_pause

:end_pause
echo.
pause
