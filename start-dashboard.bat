@echo off
chcp 65001 >nul
cd /d "%~dp0"

REM 去掉末尾反斜杠，避免部分工具路径异常
set "PROJECT_MATRIX_ROOT=%~dp0"
if "%PROJECT_MATRIX_ROOT:~-1%"=="\" set "PROJECT_MATRIX_ROOT=%PROJECT_MATRIX_ROOT:~0,-1%"
set MATRIX_UI_PORT=3920
set MATRIX_OPEN_BROWSER=1

echo.
echo  ========================================
echo   Project Matrix 控制台
echo   目录: %CD%
echo  ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [错误] 未找到 Node.js。请先安装: https://nodejs.org
  echo 安装后请重启电脑，再双击本文件。
  pause
  exit /b 1
)

echo Node 版本:
node -v
echo.

if not exist "node_modules\" (
  echo [1/3] 首次运行: npm install （可能需要几分钟）...
  call npm install
  if errorlevel 1 goto :failed
)

if not exist "packages\core\dist\index.js" (
  echo [2/3] 正在编译项目...
  call npm run build
  if errorlevel 1 goto :failed
)

if not exist "packages\dashboard\dist\server.js" (
  echo [2/3] 正在编译控制台...
  call npm run build -w @project-matrix/dashboard
  if errorlevel 1 goto :failed
)

echo [3/3] 启动服务 http://127.0.0.1:%MATRIX_UI_PORT%
echo.
echo  请勿关闭本窗口！关闭 = 停止服务。
echo  启动成功后会自动打开浏览器。
echo.

set NODE_ENV=production
node "packages\dashboard\dist\server.js"
if errorlevel 1 goto :failed
goto :eof

:failed
echo.
echo [错误] 启动失败。常见原因:
echo   1. 未安装 Node.js
echo   2. 编译失败 - 在项目目录打开终端执行: npm install ^&^& npm run build
echo   3. 端口 %MATRIX_UI_PORT% 被占用
echo.
if exist "dashboard-start.log" type "dashboard-start.log"
pause
exit /b 1
