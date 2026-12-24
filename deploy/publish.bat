@echo off
chcp 65001 >nul
setlocal enableextensions
cd /d "%~dp0.."

rem 自包含单文件发布（方案 A）：产物只有一个 RgvCollector.exe，目标机不需要安装 .NET。
rem 用法：
rem   deploy\publish.bat                  → 发布到 release\RgvCollector-<时间戳>\
rem   deploy\publish.bat D:\pkg\RGV      → 发布到指定目录

set "STAMP=%DATE:~0,4%%DATE:~5,2%%DATE:~8,2%-%TIME:~0,2%%TIME:~3,2%"
set "STAMP=%STAMP: =0%"
if "%~1"=="" (set "OUT=release\RgvCollector-%STAMP%") else (set "OUT=%~1")

if not exist "web\node_modules" (
  echo [提示] web\node_modules 不存在，请先执行：cd web ^&^& npm install
  exit /b 1
)

rem 前端构建用仓库内的临时目录，避免系统 TEMP 权限问题
set "TEMP=%CD%\.build-tmp\publish-%RANDOM%-%RANDOM%"
set "TMP=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%"

echo [1/2] 构建前端 ...
pushd web
call npm run build
if errorlevel 1 (
  popd
  echo 前端构建失败，已中止。
  exit /b 1
)
popd

echo [2/2] 发布自包含单文件 ...
dotnet publish src\RgvCollector\RgvCollector.csproj -c Release -p:PublishProfile=win-x64-singlefile -o "%OUT%"
if errorlevel 1 (
  echo 发布失败，已中止。
  exit /b 1
)

rem 清掉发布目录里不需要的调试/开发文件
del /q "%OUT%\*.pdb" 2>nul
del /q "%OUT%\web.config" 2>nul
del /q "%OUT%\appsettings.Development.json" 2>nul

echo.
echo 完成：%OUT%
echo 产物清单：
dir /b "%OUT%"
echo.
echo 现场升级请使用 deploy\offline-release.ps1 生成签名包，在部署电脑通过 RgvUpdater.exe 导入。
endlocal
