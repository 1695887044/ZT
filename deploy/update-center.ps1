#requires -Version 5.1
# One-time, local setup. No private key is transferred between machines.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Client','Install','Inspect','Uninstall')][string]$Action,
  [string]$ListenAddress,
  [string]$ClientAddress,
  [string]$ClientSha256,
  [string]$Administrator,
  [ValidateRange(1024,65535)][int]$Port=30122,
  [string]$ServerSha256,
  [switch]$OpenFirewall
)
$ErrorActionPreference='Stop'
function Get-LeafFingerprint($Certificate) {
  $sha=[Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash($Certificate.RawData)).Replace('-','') }
  finally { $sha.Dispose() }
}
function Test-PrivateIPv4([string]$Value) {
  $address=$null
  if (![Net.IPAddress]::TryParse($Value,[ref]$address) -or $address.ToString() -ne $Value) { return $false }
  $bytes=$address.GetAddressBytes()
  return $bytes.Length -eq 4 -and ($bytes[0] -eq 10 -or ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168))
}
function Test-Name([string]$Value) { return $Value -match '^[\p{L}\p{N}._ -]{1,50}$' -and $Value.Trim().Length -gt 0 }
if ($Action -eq 'Client') {
  if (!(Test-Name $Administrator)) { throw 'Specify -Administrator (1-50 letters, digits, spaces, dot, hyphen or underscore).' }
  $cert=New-SelfSignedCertificate -Type Custom -Subject "CN=RGV Update $Administrator" -FriendlyName "RGV Update $Administrator" -CertStoreLocation Cert:\CurrentUser\My -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyExportPolicy NonExportable -KeyUsage DigitalSignature -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.2','2.5.29.19={critical}{text}ca=0' -NotAfter (Get-Date).AddYears(1)
  [pscustomobject]@{Administrator=$Administrator;ClientSha256=(Get-LeafFingerprint $cert);Expires=$cert.NotAfter}
  return
}
$root=Split-Path -Parent $PSScriptRoot
$exe=Join-Path $PSScriptRoot 'RgvUpdateService.exe'
$main=Join-Path $root 'RgvCollector.exe'
$settings=Join-Path $PSScriptRoot 'settings.json'
$public=Join-Path $PSScriptRoot 'server.cer'
if ((Split-Path -Leaf $PSScriptRoot) -ne 'update-center' -or $root.StartsWith('\\') -or !(Test-Path -LiteralPath "$root\config\service.json" -PathType Leaf)) { throw 'Run from the update-center subfolder of a fixed local RGV deployment.' }
$cfg=Get-Content -LiteralPath "$root\config\service.json" -Encoding UTF8 -Raw | ConvertFrom-Json
$name=$cfg.serviceName
if (!$name) { $name='RgvCollector' }
if (Test-Path -LiteralPath $settings) { $saved=Get-Content -Raw -Encoding UTF8 -LiteralPath $settings | ConvertFrom-Json; $name=$saved.collectorService }
if ($name -notmatch '^[a-zA-Z0-9_.-]{1,80}$') { throw 'Invalid collector service name.' }
$center=$name+'.Updates'
$rule=$center+'.PrivateHTTPS'
function Get-RegisteredImage([string]$ServiceName) {
  $key="HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName"
  if (Test-Path -LiteralPath $key) { return (Get-ItemProperty -LiteralPath $key).ImagePath.Trim().Trim('"') }
}
if ($Action -eq 'Inspect') {
  [pscustomobject]@{Name=$center;RegisteredHere=((Get-RegisteredImage $center) -eq $exe);CollectorHere=((Get-RegisteredImage $name) -eq $main);Status=(Get-Service -Name $center -ErrorAction SilentlyContinue).Status;ListenAddress=$saved.listenAddress;Port=$saved.port;Clients=$saved.allowedClients;ServerSha256=$saved.serverCertificateSha256}
  return
}
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run locally in an elevated PowerShell window.' }
if ($Action -eq 'Uninstall') {
  if ((Get-RegisteredImage $center) -ne $exe) { throw 'Service does not belong to this deployment.' }
  $lockPath=Join-Path $root '.rgv-updates\update.lock'
  if (Test-Path -LiteralPath $lockPath) { $testLock=[IO.File]::Open($lockPath,'Open','ReadWrite','None'); $testLock.Dispose() }
  Stop-Service -Name $center -ErrorAction Stop
  sc.exe delete $center
  if ($LASTEXITCODE) { throw 'Could not unregister upgrade service.' }
  $firewall=Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue
  if ($firewall -and ($firewall | Get-NetFirewallApplicationFilter).Program -eq $exe) { $firewall | Remove-NetFirewallRule }
  Write-Output 'Upgrade service removed. Settings, certificates, history and backups are retained.'
  return
}
if ((Get-RegisteredImage $center) -or (Get-Service -Name $center -ErrorAction SilentlyContinue)) { throw 'Upgrade service already exists. No changes made.' }
if ((Get-RegisteredImage $name) -ne $main) { throw 'First register the collector service in this folder using offline-service.ps1.' }
foreach ($file in @($exe,$main,"$root\release.rgv","$root\wwwroot\index.html")) { if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing file $file" } }
# LocalSystem runs the signed release. Refuse common shared or user-writable installation folders.
foreach ($item in @($root,$PSScriptRoot,$exe,$main,"$root\config","$root\config\service.json","$root\release.rgv","$root\wwwroot","$root\.rgv-updates",$settings)) {
  if (!(Test-Path -LiteralPath $item)) { continue }
  if ((Get-Item -Force -LiteralPath $item).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked deployment path $item" }
  $acl=Get-Acl -LiteralPath $item
  foreach ($ace in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
    if ($ace.AccessControlType -ne 'Allow' -or $ace.IdentityReference.Value -in @('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')) { continue }
    $mask=[Security.AccessControl.FileSystemRights]'Write,Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership'
    if (($ace.FileSystemRights -band $mask) -ne 0) { throw "Use a private deployment directory writable only by Administrators and SYSTEM. Check $item" }
  }
}
if ($saved) {
  if ($PSBoundParameters.Keys | Where-Object { $_ -in @('ListenAddress','ClientAddress','ClientSha256','Administrator','ServerSha256','Port') }) { throw 'Existing settings retained. Review the local settings file before reinstalling without parameters.' }
  $ListenAddress=$saved.listenAddress; $Port=$saved.port; $ServerSha256=$saved.serverCertificateSha256
  $clients=@($saved.allowedClients)
} else {
  if (!(Test-Name $Administrator) -or $ClientSha256 -notmatch '^[0-9a-fA-F]{64}$') { throw 'Supply -Administrator and -ClientSha256 from the management laptop.' }
  $clients=@($ClientAddress)
}
if (!(Test-PrivateIPv4 $ListenAddress) -or !$clients.Count -or @($clients | Where-Object { !(Test-PrivateIPv4 $_) }).Count) { throw 'Supply individual private IPv4 addresses for the server and management laptop.' }
if (!(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $ListenAddress -ErrorAction SilentlyContinue)) { throw 'The chosen server IP is not assigned locally.' }
if ($Port -in @($cfg.web.port,$cfg.tcp.port) -or (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { throw 'Choose an unused HTTPS port.' }
if (!$cfg.web.allowLan -and $cfg.web.listenAddress -notin @('127.0.0.1','localhost','0.0.0.0','*','+','::1','::','[::]')) { throw 'Local HTTP health checks require loopback access to the collector.' }
if ($OpenFirewall -and (Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue)) { throw 'A firewall rule with this name already exists.' }
if (!$saved) {
  if (!$ServerSha256) {
    if (Test-Path -LiteralPath $public) { throw 'server.cer exists. Supply its fingerprint or archive it before creating another certificate.' }
    $cert=New-SelfSignedCertificate -Type Custom -Subject "CN=$ListenAddress" -FriendlyName "RGV HTTPS $ListenAddress" -CertStoreLocation Cert:\LocalMachine\My -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyExportPolicy NonExportable -KeyUsage DigitalSignature,KeyEncipherment -TextExtension "2.5.29.17={text}IPAddress=$ListenAddress",'2.5.29.37={text}1.3.6.1.5.5.7.3.1','2.5.29.19={critical}{text}ca=0' -NotAfter (Get-Date).AddYears(1)
    $ServerSha256=Get-LeafFingerprint $cert
    Export-Certificate -Cert $cert -FilePath $public -NoClobber | Out-Null
  }
  if ($ServerSha256 -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid server SHA-256 fingerprint.' }
  $admins=@{}; $admins[$Administrator]=$ClientSha256
  $doc=@{listenAddress=$ListenAddress;port=$Port;collectorService=$name;serverCertificateSha256=$ServerSha256;administrators=$admins;allowedClients=$clients}
  $bytes=[Text.Encoding]::UTF8.GetBytes(($doc | ConvertTo-Json -Depth 4))
  $stream=[IO.File]::Open($settings,'CreateNew','Write','None')
  try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}
$created=$false
try {
  New-Service -Name $center -DisplayName $center -BinaryPathName ('"'+$exe+'"') -StartupType Automatic -Description 'RGV signed offline upgrade center (HTTPS)' | Out-Null
  $created=$true
  Start-Service -Name $center
  (Get-Service -Name $center).WaitForStatus('Running',[TimeSpan]::FromSeconds(45))
  Start-Sleep -Seconds 2
  if ((Get-Service -Name $center).Status -ne 'Running' -or !(Get-NetTCPConnection -LocalAddress $ListenAddress -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { throw 'Upgrade center did not open the configured listener. Check the Windows application log.' }
  if ($OpenFirewall) { New-NetFirewallRule -Name $rule -DisplayName $rule -Direction Inbound -Action Allow -Profile Private,Domain -Protocol TCP -Program $exe -LocalAddress $ListenAddress -LocalPort $Port -RemoteAddress $clients | Out-Null }
} catch {
  if ($created -and (Get-RegisteredImage $center) -eq $exe) {
    Stop-Service -Name $center -ErrorAction SilentlyContinue
    sc.exe delete $center | Out-Null
  }
  throw
}
Write-Output ("https://{0}:{1}/" -f $ListenAddress,$Port)
Write-Output "Server certificate SHA-256 $ServerSha256"
Write-Output 'Check this fingerprint out of band before trusting server.cer on the management laptop.'
