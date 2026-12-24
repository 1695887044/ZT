@echo off
setlocal
chcp 65001 >nul 2>&1
set "RGPS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%RGPS%" exit /b 1
cd /d "%~dp0"
"%RGPS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0一键部署远程升级.ps1"
if errorlevel 1 exit /b %ERRORLEVEL%
exit /b 0
