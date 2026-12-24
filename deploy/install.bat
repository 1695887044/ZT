@echo off
setlocal
cd /d "%~dp0"

set "SVC_NAME=RgvCollector"
set "LEGACY_SVC_NAME=RcvCollector"
set "EXE_PATH=%~dp0RgvCollector.exe"

rem Check administrator privileges; relaunch elevated if needed.
net session >nul 2>&1
if not "%errorlevel%"=="0" (
  echo Requesting administrator privileges...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

if not exist "%EXE_PATH%" (
  echo [ERROR] RgvCollector.exe not found. Keep this script in the same folder as the program.
  pause
  exit /b 1
)

sc query "%SVC_NAME%" >nul 2>&1
if "%errorlevel%"=="0" (
  echo Existing service %SVC_NAME% found. Stopping and deleting...
  sc stop "%SVC_NAME%" >nul 2>&1
  ping -n 4 127.0.0.1 >nul
  sc delete "%SVC_NAME%" >nul 2>&1
  ping -n 2 127.0.0.1 >nul
)

rem Remove the legacy RcvCollector service from older packages so it cannot keep holding
rem the configured Web/TCP ports and block this installation.
sc query "%LEGACY_SVC_NAME%" >nul 2>&1
if "%errorlevel%"=="0" (
  echo Legacy service %LEGACY_SVC_NAME% found. Stopping and deleting...
  sc stop "%LEGACY_SVC_NAME%" >nul 2>&1
  ping -n 4 127.0.0.1 >nul
  sc delete "%LEGACY_SVC_NAME%" >nul 2>&1
  ping -n 2 127.0.0.1 >nul
)

echo Registering Windows service %SVC_NAME% ...
sc create "%SVC_NAME%" binPath= "\"%EXE_PATH%\"" start= auto DisplayName= "RGV Collector" >nul
if not "%errorlevel%"=="0" (
  echo [ERROR] Failed to register the service. Run this script as administrator.
  pause
  exit /b 1
)
rem Single-file builds unpack native libraries at startup; point the service at a

rem writable folder so a broken system TEMP cannot block startup.
set "RTMP=%~dp0.runtime-tmp"
if not exist "%RTMP%" mkdir "%RTMP%" >nul 2>&1
reg add "HKLM\SYSTEM\CurrentControlSet\Services\%SVC_NAME%\Environment" /v TEMP /t REG_SZ /d "%RTMP%" /f >nul
reg add "HKLM\SYSTEM\CurrentControlSet\Services\%SVC_NAME%\Environment" /v TMP /t REG_SZ /d "%RTMP%" /f >nul

sc description "%SVC_NAME%" "RGV collector: receives TCP frames, parses them, stores data and keeps recent frame history." >nul
sc failure "%SVC_NAME%" reset= 86400 actions= restart/5000/restart/10000/restart/30000 >nul
sc start "%SVC_NAME%" >nul
if not "%errorlevel%"=="0" goto :start_failed
echo Service started and set to auto-start.
rem Give the service a moment to start and read the configured Web port.
ping -n 3 127.0.0.1 >nul
call :read_web_port
call :print_url "http://localhost:%WEB_PORT%"
goto :done
:start_failed
echo [WARNING] Service registered for auto-start, but failed to start. Check the logs folder.
:done
echo.
echo To change configuration or uninstall, use uninstall.bat. To run in a console window, use start.bat.
pause
endlocal
exit /b 0

:read_web_port
rem Read the Web port from config\service.json (30010 when the file cannot be read).
set "WEB_PORT=30010"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$c = Get-Content -Raw -Encoding UTF8 -ErrorAction SilentlyContinue '%~dp0config\service.json' | ConvertFrom-Json; $c.Web.Port"`) do set "WEB_PORT=%%p"
exit /b 0

:print_url
rem Print a clickable, highlighted URL (OSC 8 hyperlink + bright cyan bold; works in Windows Terminal and other VT terminals).
setlocal EnableDelayedExpansion
set "ESC="
for /F "delims=" %%E in ('echo prompt $E^| cmd') do set "ESC=%%E"
if not defined ESC goto :eof
set "URL=%~1"
set "LINK=%ESC%]8;;%URL%%ESC%\%URL%%ESC%]8;;%ESC%\"
echo %ESC%[1;4;96m!LINK!%ESC%[0m
endlocal
exit /b 0
