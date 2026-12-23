@echo off
cd /d "%~dp0"
set "P=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not exist "%P%" set "P=python"
if exist "%USERPROFILE%\.lmstudio\bin\lms.exe" "%USERPROFILE%\.lmstudio\bin\lms.exe" server start --bind 127.0.0.1 --port 1234
"%P%" -B sherlock.py
if errorlevel 1 pause
