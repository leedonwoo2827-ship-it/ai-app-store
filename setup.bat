@echo off
REM ============================================================
REM  AI App Store - Setup (install dependencies + seed samples)
REM  Double-click once on first use (or to reinstall / reseed).
REM ============================================================
setlocal
cd /d "%~dp0"

echo.
echo [1/3] Checking Node.js...
where node >nul 2>nul
if errorlevel 1 (
  echo   ^> Node.js not found. Install LTS from https://nodejs.org then rerun.
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo   ^> Node %%v

echo.
echo [2/3] Installing dependencies (npm install)...
call npm install
if errorlevel 1 (
  echo   ^> Install failed. Check the errors above.
  pause
  exit /b 1
)

echo.
echo [3/3] Seeding sample apps (npm run seed)...
call npm run seed

echo.
echo ============================================================
echo  Setup complete. Now double-click run.bat to start the store.
echo ============================================================
pause
