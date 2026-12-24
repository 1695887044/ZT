# Run elevated in a permanent local deployment. Never delete or replace another service.
param([ValidateSet('Install','Uninstall')][string]$Action='Install')
$ErrorActionPreference='Stop'
$exe=Join-Path $PSScriptRoot 'RgvCollector.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or $exe.StartsWith('\\')) { throw 'Choose a fixed local deployment folder.' }
$config=Get-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot\config\service.json" | ConvertFrom-Json
$name=$config.serviceName
if (!$name) { $name='RgvCollector' }
if ($name -notmatch '^[a-zA-Z0-9_.-]{1,80}$') { throw 'Invalid service name.' }
$svc=Get-Service -Name $name -ErrorAction SilentlyContinue
if ($Action -eq 'Install') {
  if ($svc) { throw 'Service already exists. Use the offline updater. No existing services were changed.' }
  if (Get-Process -Name RgvCollector -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { throw 'Stop the portable collector first.' }
  New-Service -Name $name -DisplayName $name -BinaryPathName ('"'+$exe+'"') -StartupType Automatic | Out-Null
  Start-Service -Name $name
} else {
  $image=(Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Services\$name").ImagePath
  if (!$svc -or $image.Trim('"') -ne $exe) { throw 'Service path does not match this deployment.' }
  Stop-Service -Name $name
  sc.exe delete $name
  if ($LASTEXITCODE) { throw 'Service removal failed.' }
}
Write-Host "Completed $Action for $exe"
