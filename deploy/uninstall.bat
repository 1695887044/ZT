@echo off
setlocal
cd /d "%~dp0"

set "SVC_NAME=RgvCollector"

net session >nul 2>&1
if not "%errorlevel%"=="0" (
  echo Requesting administrator privileges...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

sc query "%SVC_NAME%" >nul 2>&1
if not "%errorlevel%"=="0" (
  echo Service %SVC_NAME% not found. Nothing to uninstall.
  pause
  exit /b
)

echo Stopping service %SVC_NAME% ...
sc stop "%SVC_NAME%" >nul 2>&1
ping -n 4 127.0.0.1 >nul
echo Deleting service %SVC_NAME% ...
sc delete "%SVC_NAME%" >nul
if not "%errorlevel%"=="0" (
  echo [ERROR] Failed to delete the service. Run as administrator and make sure no other program is using it.
) else (
  echo Service uninstalled. The config, data and logs folders are kept for backup.
)
pause
endlocal
