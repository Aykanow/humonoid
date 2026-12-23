@echo off
cd /d "%~dp0"
set "SHERLOCK_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not exist "%SHERLOCK_PYTHON%" set "SHERLOCK_PYTHON=python"
if exist "%USERPROFILE%\.lmstudio\bin\lms.exe" "%USERPROFILE%\.lmstudio\bin\lms.exe" server start --bind 127.0.0.1 --port 1234
cd desktop
".\node_modules\electron\dist\electron.exe" .
if errorlevel 1 pause
