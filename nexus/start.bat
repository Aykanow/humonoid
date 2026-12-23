@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv || exit /b 1
)
".venv\Scripts\python.exe" -c "import fastapi,uvicorn,websockets,httpx,aiosqlite,psutil,feedparser,duckduckgo_search,pypdf,PIL,defusedxml" 2>nul
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || exit /b 1
)
".venv\Scripts\python.exe" main.py
