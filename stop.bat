@echo off
REM ============================================================
REM  AI App Store - Stop (kill anything listening on 5180 / 5182)
REM  Use if a server was left running in the background.
REM ============================================================
setlocal enabledelayedexpansion
cd /d "%~dp0"

set FOUND=0
for %%P in (5180 5182) do (
  for /f "tokens=5" %%A in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    echo Killing PID %%A on port %%P...
    taskkill /PID %%A /F >nul 2>nul
    set FOUND=1
  )
)

if "!FOUND!"=="0" (
  echo No server was listening on 5180 or 5182.
) else (
  echo Done.
)
pause
