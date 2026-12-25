@echo off
cd /d "%~dp0"
if not exist .venv (
  py -3 -m venv .venv
)
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
if not exist .env copy .env.example .env
echo.
findstr /R /C:"^DISCORD_TOKEN=." .env >nul
if errorlevel 1 (
  echo Edit .env and add your DISCORD_TOKEN, then run run.bat again.
  pause
  exit /b 0
)
findstr /C:"PUT_YOUR_BOT_TOKEN_HERE" .env >nul
if not errorlevel 1 (
  echo Replace the example DISCORD_TOKEN in .env, then run run.bat again.
  pause
  exit /b 0
)
python main.py
pause
