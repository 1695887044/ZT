@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0一键部署远程升级.ps1"
exit /b %ERRORLEVEL%
