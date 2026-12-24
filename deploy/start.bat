@echo off
setlocal
cd /d "%~dp0"

rem A self-contained single-file exe extracts native libraries to TEMP at startup.
rem On machines where the system TEMP is not writable this fails; point TEMP/TMP
rem at a folder beside the program instead.
set "RTMP=%~dp0.runtime-tmp"
if not exist "%RTMP%" mkdir "%RTMP%" >nul 2>&1
set "TEMP=%RTMP%"
set "TMP=%RTMP%"

echo Starting RGV Collector ... Close this window or press Ctrl+C to stop.
call :read_web_port
call :print_url "http://localhost:%WEB_PORT%"
"%~dp0RgvCollector.exe" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo Program exited with code %RC%. Check the logs folder.
  pause
)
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
