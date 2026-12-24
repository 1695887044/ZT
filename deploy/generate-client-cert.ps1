#requires -Version 5.1
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$installer = Join-Path $PSScriptRoot 'update-center.ps1'
if (!(Test-Path -LiteralPath $installer -PathType Leaf)) { throw 'update-center.ps1 was not found beside this helper.' }
$administrator = (Read-Host '输入升级管理员姓名').Trim()
if ($administrator -notmatch '^[\p{L}\p{N}._ -]{1,50}$') { throw '管理员姓名只能包含中英文、数字、空格、点、下划线或连字符，长度 1–50。' }
try {
  & $installer -Action Client -Administrator $administrator | Format-List
} catch {
  Write-Host "证书生成失败：$($_.Exception.Message)" -ForegroundColor Red
  Read-Host '按 Enter 退出'
  exit 1
}
Write-Host ''
Write-Host '请在同一 Windows 账户下使用升级中心，并把 SHA-256 指纹填入工程电脑的一键部署向导。不要导出或复制私钥。' -ForegroundColor Yellow
Read-Host '按 Enter 关闭窗口'
