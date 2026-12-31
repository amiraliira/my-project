@echo off
setlocal
cd /d "%~dp0"
set "TOOLS=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies"
set "LOCAL=%CD%\..\work"
if exist "%LOCAL%\pak-local-qa" (
  set "TEMP=%LOCAL%\pak-local-qa"
  set "TMP=%LOCAL%\pak-local-qa"
)
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"
set "PYTHONPATH="
set "NODE_PATH="
set "PYTHON=python"
if exist "%TOOLS%\python\python.exe" if exist "%LOCAL%\pm-qa-deps\psycopg" (
  set "PYTHON=%TOOLS%\python\python.exe"
  set "PYTHONPATH=%LOCAL%\pak-local-qa\deps;%LOCAL%\pm-qa-deps"
  set "NODE_PATH=%TOOLS%\node\node_modules"
)
if exist "%CD%\.venv\Scripts\python.exe" (
  set "PYTHON=%CD%\.venv\Scripts\python.exe"
  set "PYTHONPATH="
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "PAK_CHROMIUM_PATH=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined PAK_QA_RUNTIME set "PAK_QA_RUNTIME=%LOCAL%\pm-pg-runtime\postgresql-18.6.0-x86_64-pc-windows-msvc"
if not exist "%PAK_QA_RUNTIME%\bin\postgres.exe" set "PAK_QA_RUNTIME=%ProgramFiles%\PostgreSQL\18"
set "PROFILE=%~1"
if defined PROFILE goto run
echo PAK local tests. No deployment.
echo 1. Quick checks
echo 2. UI build and Chromium
echo 3. Check including temporary PostgreSQL
echo 4. Watch changes and repeat quick checks
echo 5. Extended local checks
choice /C 12345 /N /M "Choose 1-5: "
if errorlevel 5 (set "PROFILE=extended") else if errorlevel 4 (set "PROFILE=watch") else if errorlevel 3 (set "PROFILE=check") else if errorlevel 2 (set "PROFILE=ui") else set "PROFILE=fast"
:run
"%PYTHON%" -B qa\run.py "%PROFILE%" --runtime "%PAK_QA_RUNTIME%"
set "RESULT=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %RESULT%
