@echo off
setlocal
cd /d "%~dp0"
set PORT=5317
set URL=http://localhost:%PORT%
set PS="%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or not on PATH.
  echo Install it from https://nodejs.org and run this again.
  pause
  exit /b 1
)

rem Already running? Just open the browser.
%PS% -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%URL%/api/sprites' | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  echo Retro Mango Minis is already running.
  start "" "%URL%"
  exit /b 0
)

echo Starting Retro Mango Minis...
if not exist logs mkdir logs
start "Retro Mango Minis Server" /min cmd /c "node server\server.js > logs\server.log 2>&1"

rem Wait (up to ~10s) for the server to answer, then open the browser.
%PS% -NoProfile -Command "for ($i=0; $i -lt 40; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 '%URL%/api/sprites' | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 250 } }; exit 1"
if errorlevel 1 (
  echo The server did not start. See logs\server.log
  pause
  exit /b 1
)

start "" "%URL%"
echo Retro Mango Minis is running at %URL%  (run stop.bat to stop it)
"%SystemRoot%\System32\timeout.exe" /t 3 >nul
