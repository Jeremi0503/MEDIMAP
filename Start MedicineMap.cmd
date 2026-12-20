@echo off
setlocal
title MedicineMap - Local demo
cd /d "%~dp0" || exit /b 1
echo Starting MedicineMap...

set "backendSetup="
if not exist "backend\.venv\Scripts\python.exe" set "backendSetup=1"
if not exist "backend\.venv\Lib\site-packages\openpyxl\__init__.py" set "backendSetup=1"
if not exist "backend\.venv\Lib\site-packages\defusedxml\__init__.py" set "backendSetup=1"
if not exist "backend\.venv\Lib\site-packages\PIL\__init__.py" set "backendSetup=1"
if defined backendSetup (
    echo Setting up the Python dependencies for this version...
    if not exist ".venv\tools\bin\uv.exe" (
        py -3.13 -m pip install --target ".venv\tools" uv==0.10.6 || goto failed
    )
    ".venv\tools\bin\uv.exe" sync --locked --project backend || goto failed
)
set "frontendSetup="
if not exist "frontend\node_modules\vite\bin\vite.js" set "frontendSetup=1"
if not exist "frontend\node_modules\@zxing\browser\package.json" set "frontendSetup=1"
if defined frontendSetup (
    echo Installing the web dependencies for this version...
    call npm.cmd --prefix frontend ci || goto failed
)
"backend\.venv\Scripts\python.exe" -u scripts\run_demo.py %*
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo MedicineMap could not start. Check the message above and README.md.
pause
exit /b 1
