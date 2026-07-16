@echo off
REM ============================================================
REM  AI App Store - Run on LAN (share with people on your network)
REM  Binds to 0.0.0.0 so teammates can open it from their machines.
REM
REM  *** WARNING - PROTOTYPE, NO BACKEND AUTH ***
REM  Anyone on the same network can access this, INCLUDING the admin
REM  console (approve / publish / DELETE). Use only on a trusted
REM  internal network for demos. Do NOT expose to the internet.
REM  Real auth (SSO/RBAC) is required before real exposure.
REM ============================================================
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo node_modules not found. Installing dependencies first...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)

REM Opt-in LAN mode flag read by vite.config / security.mjs / bundleServer.mjs
set STORE_LAN=1

echo.
echo ============================================================
echo  LAN SHARE MODE (prototype, no auth)
echo ------------------------------------------------------------
echo  Your machine's IPv4 address(es) - share ONE of these:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  echo    http://%%a:5180/          ^(store^)
  echo    http://%%a:5180/consumer/ ^(demo consumer^)
)
echo.
echo  On THIS pc you can also use http://127.0.0.1:5180/
echo  (If teammates cannot connect, allow Node.js through the
echo   Windows Firewall for port 5180 and 5182 - Private network.)
echo ============================================================
echo.
echo  Press Ctrl+C or close this window to stop.
echo.

call npm run dev
