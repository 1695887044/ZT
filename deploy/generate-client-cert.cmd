@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0generate-client-cert.ps1"
exit /b %ERRORLEVEL%
