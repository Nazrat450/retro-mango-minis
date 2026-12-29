@echo off
setlocal
cd /d "%~dp0"
set PORT=5317
set STOPPED=0

if exist .server.pid (
  set /p PID=<.server.pid
  call :killpid
  del .server.pid >nul 2>nul
)

rem Fallback: whatever is still listening on our port.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"127.0.0.1:%PORT% .*LISTENING"') do (
  set PID=%%p
  call :killpid
)

if "%STOPPED%"=="1" (
  echo Retro Mango Minis stopped.
) else (
  echo Retro Mango Minis was not running.
)
"%SystemRoot%\System32\timeout.exe" /t 2 >nul
exit /b 0

:killpid
taskkill /PID %PID% /T /F >nul 2>nul
if not errorlevel 1 set STOPPED=1
exit /b 0
