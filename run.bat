@echo off
REM ============================================================
REM  AI App Store - Run (dev server + open browser)
REM  Starts the store UI + API on http://127.0.0.1:5180
REM  and the bundle-serving origin on :5182 (both loopback only).
REM  Close this window (or run stop.bat) to stop the server.
REM ============================================================
setlocal
cd /d "%~dp0"

REM First-run guard: install deps if missing.
if not exist "node_modules" (
  echo node_modules not found. Installing dependencies first...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)

REM Open the browser ~5s after the server starts (detached, non-blocking).
start "" /min powershell -NoProfile -Command "Start-Sleep -Seconds 5; Start-Process 'http://127.0.0.1:5180/'; Start-Process 'http://127.0.0.1:5180/consumer/'"

echo.
echo ============================================================
echo  Store    : http://127.0.0.1:5180/
echo  Consumer : http://127.0.0.1:5180/consumer/
echo  (Press Ctrl+C or close this window to stop.)
echo ============================================================
echo.

REM Foreground: npm run dev also starts the bundle origin on :5182.
call npm run dev
