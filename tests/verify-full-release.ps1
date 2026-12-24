# PowerShell 7, Windows x64. Only the embedded release public key's source is used.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$ReleaseDir, [string]$Baseline)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
$dir=(Resolve-Path -LiteralPath $ReleaseDir).Path.TrimEnd('\')
$stem=Split-Path -Leaf $dir
if ($stem -notmatch '^RgvCollector-(1\.\d+\.\d+)-full-win-x64$') { throw 'Specify the clean full baseline folder.' }
$version=$Matches[1]
function Read-ArchiveBytes($Archive,[string]$Name,[long]$Limit) {
  $entry=$Archive.GetEntry($Name)
  if (!$entry -or $entry.Length -gt $Limit -or $entry.Length -eq 0) { throw "Invalid entry $Name" }
  $stream=$entry.Open()
  try {
    $bytes=[byte[]]::new($entry.Length)
    $stream.ReadExactly($bytes,0,$bytes.Length)
    if ($stream.ReadByte() -ne -1) { throw "Excess data $Name" }
    return ,$bytes
  } finally { $stream.Dispose() }
}
function Assert-ArchiveAsset($Archive,[string]$Name,[long]$Size,[string]$Digest) {
  $entry=$Archive.GetEntry($Name)
  if (!$entry -or $entry.Length -ne $Size) { throw "Length mismatch $Name" }
  $stream=$entry.Open()
  try { if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) -ne $Digest) { throw "Content mismatch $Name" } }
  finally { $stream.Dispose() }
}
foreach ($path in @("$dir.rgvupdate","$dir.zip","$dir-updater.exe")) {
  $digest=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  $expected=(Get-Content -LiteralPath "$path.sha256" -Raw).Trim()
  if ($expected -cne ($digest+'  '+[IO.Path]::GetFileName($path))) { throw "Checksum mismatch $path" }
  Write-Output "PASS $digest  $([IO.Path]::GetFileName($path))"
}
$pub=[Security.Cryptography.RSA]::Create()
$package=[IO.Compression.ZipFile]::OpenRead("$dir.rgvupdate")
try {
  $pub.ImportFromPem([IO.File]::ReadAllText((Join-Path $repo 'deploy/payload-signer.pub')))
  $bytes=Read-ArchiveBytes $package 'manifest.json' 1000000
  $sig=Read-ArchiveBytes $package 'manifest.sig' 1024
  if (!$pub.VerifyData($bytes,$sig,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)) { throw 'Signature mismatch' }
  $manifest=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  $stamp=Get-Content -LiteralPath "$dir/release.rgv" -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($stamp.content -cne [Convert]::ToBase64String($bytes) -or $stamp.signature -cne [Convert]::ToBase64String($sig)) { throw 'Receipt mismatch' }
  if ($manifest.version -cne $version -or $manifest.core -cne $version -or $manifest.kind -cne 'full' -or $manifest.format -cne 'rgv.collector.win-x64/1' -or $manifest.dataSchema -ne 1 -or $manifest.baseHash) { throw 'Incompatible manifest' }
  $signed=@{}
  foreach ($asset in $manifest.files) {
    $rel=$asset.path
    if (!$asset.included -or $signed.ContainsKey($rel) -or $rel -cnotmatch '^(RgvCollector\.exe|wwwroot/(index\.html|(assets|licenses)/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css|txt|wasm|woff2|svg|png)))$') { throw "Invalid manifest asset $rel" }
    Assert-ArchiveAsset $package "files/$rel" $asset.size $asset.sha256
    if ((Get-FileHash -LiteralPath (Join-Path $dir $rel)).Hash -ne $asset.sha256) { throw "Local file mismatch $rel" }
    $signed[$rel]=$true
  }
  if ($package.Entries.Count -ne $signed.Count+2 -or !$signed['RgvCollector.exe'] -or !$signed['wwwroot/index.html'] -or !($signed.Keys -like 'wwwroot/assets/UpgradeView-*.js')) { throw 'Invalid package contents' }
  Write-Output "PASS RSA-PSS manifest $version and $($signed.Count) signed program assets, no center or customer files in patch"
} finally { $package.Dispose(); $pub.Dispose() }
$required=@('RgvUpdater.exe','release.rgv','start.bat','offline-service.ps1','offline-readme.txt','笔记本远程升级配置指南.txt','一键部署远程升级.cmd','一键部署远程升级.ps1','config/service.json','config/plc.json','update-center/RgvUpdateService.exe','update-center/update-center.ps1','update-center/generate-client-cert.cmd','update-center/generate-client-cert.ps1','update-center/远程升级中心.md')
$expectedNames=@($signed.Keys)+$required
$zip=[IO.Compression.ZipFile]::OpenRead("$dir.zip")
try {
  $disk=@(Get-ChildItem -LiteralPath $dir -File -Recurse -Force)
  if ($disk.Count -ne $expectedNames.Count -or $zip.Entries.Count -ne $expectedNames.Count) { throw "Unexpected ZIP or folder count $($zip.Entries.Count) vs $($expectedNames.Count)" }
  foreach ($rel in $expectedNames) {
    $item=Get-Item -LiteralPath (Join-Path $dir $rel)
    Assert-ArchiveAsset $zip "$stem/$rel" $item.Length (Get-FileHash -LiteralPath $item.FullName).Hash
  }
  Write-Output "PASS ZIP $($zip.Entries.Count) items match clean deployment, including standalone update center and setup guide"
} finally { $zip.Dispose() }
foreach ($file in @('RgvCollector.exe','update-center/RgvUpdateService.exe')) {
  $info=(Get-Item -LiteralPath "$dir/$file").VersionInfo
  if ("$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)" -ne $version) { throw "Version mismatch $file" }
}
if ((Get-FileHash -LiteralPath "$dir/RgvUpdater.exe").Hash -ne (Get-FileHash -LiteralPath "$dir-updater.exe").Hash) { throw 'Installer mismatch' }
$cfg=Get-Content -Raw -LiteralPath "$dir/config/service.json" | ConvertFrom-Json
$plc=Get-Content -Raw -LiteralPath "$dir/config/plc.json" | ConvertFrom-Json
if (!$cfg.web.allowLan -or $cfg.web.listenAddress -ne '127.0.0.1' -or $cfg.tcp.listenAddress -ne '0.0.0.0' -or $plc.enabled -ne $false -or $plc.sources.Count) { throw 'Review default connections' }
Write-Output 'PASS both EXE versions, updater copy, private-LAN Web, all-interface TCP and disabled PLC'
if ($Baseline) {
  $prior=(Resolve-Path -LiteralPath $Baseline).Path
  & "$dir-updater.exe" preview $prior "$dir.rgvupdate"
  if ($LASTEXITCODE) { throw 'Preview against prior release failed' }
}
