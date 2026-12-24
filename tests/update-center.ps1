# PowerShell 7. Isolated loopback copies and temporary personal certificates removed in finally.
[CmdletBinding()]
param([string]$Release='release/RgvCollector-1.0.1-full-win-x64', [string]$Package='release/RgvCollector-1.0.2-full-win-x64.rgvupdate', [switch]$Browser, [string]$PublishedDir)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
$work=Join-Path $repo ('.build-tmp\center-test-'+[Guid]::NewGuid().ToString('N').Substring(0,10))
$app=Join-Path $work '工程 测试'
$center=Join-Path $app 'update-center'
[void][IO.Directory]::CreateDirectory($center)
$oldTemp,$oldTmp=$env:TEMP,$env:TMP
$env:TEMP=$env:TMP=$work
$previousPassword=$env:RGV_CENTER_PFX_PASSWORD
$env:RGV_CENTER_PFX_PASSWORD=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(20))
$script:testThumbprints=[Collections.Generic.List[string]]::new()
$script:testPrefix='RGV Isolated Center Test '+[Guid]::NewGuid().ToString('N')
function New-TestCertificate([string]$Name,[bool]$Server) {
  $purpose=if ($Server) { '1.3.6.1.5.5.7.3.1' } else { '1.3.6.1.5.5.7.3.2' }
  $export=if ($Server) { 'NonExportable' } else { 'Exportable' }
  $cert=New-SelfSignedCertificate -Type Custom -Subject "CN=RGV-$Name-127.0.0.1" -FriendlyName "$script:testPrefix $Name" -CertStoreLocation Cert:\CurrentUser\My -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy $export -KeyUsage DigitalSignature,KeyEncipherment -TextExtension '2.5.29.17={text}IPAddress=127.0.0.1',"2.5.29.37={text}$purpose",'2.5.29.19={critical}{text}ca=0' -NotAfter (Get-Date).AddHours(3)
  $script:testThumbprints.Add($cert.Thumbprint)
  if ($Server) { [IO.File]::WriteAllText("$work/server.pem",$cert.ExportCertificatePem()) }
  else {
    $secure=ConvertTo-SecureString -String $env:RGV_CENTER_PFX_PASSWORD -AsPlainText -Force
    Export-PfxCertificate -Cert $cert -FilePath "$work/$Name.pfx" -Password $secure -ChainOption EndEntityCertOnly -CryptoAlgorithmOption AES256_SHA256 | Out-Null
  }
  return $cert.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
}
function Get-TestPort {
  $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $listener.Start()
  try { return $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
try {
  Write-Output "Isolated test $work"
  $releasePath=(Resolve-Path -LiteralPath $Release).Path
  $packagePath=(Resolve-Path -LiteralPath $Package).Path
  foreach ($file in @('RgvCollector.exe','release.rgv','wwwroot','config')) { Copy-Item -LiteralPath "$releasePath/$file" -Destination $app -Recurse }
  $mainPort=Get-TestPort
  do { $tcp=Get-TestPort } while ($tcp -eq $mainPort)
  do { $port=Get-TestPort } while ($port -in @($tcp,$mainPort))
  $name='RgvTest'+[Guid]::NewGuid().ToString('N')
  $cfg=@{web=@{port=$mainPort;listenAddress='127.0.0.1';allowLan=$false};tcp=@{port=$tcp;listenAddress='127.0.0.1'};serviceName=$name}
  [IO.File]::WriteAllText("$app/config/service.json",($cfg | ConvertTo-Json))
  [IO.File]::WriteAllText("$app/config/plc.json",'{"enabled":false,"sources":[]}')
  $serverHash=New-TestCertificate 'server' $true
  $clientHash=New-TestCertificate 'client' $false
  $secondHash=New-TestCertificate 'second' $false
  $settings=@{listenAddress='127.0.0.1';port=$port;collectorService=$name;serverCertificateSha256=$serverHash;administrators=@{Tester=$clientHash;Other=$secondHash};allowedClients=@('127.0.0.1')}
  [IO.File]::WriteAllText("$center/settings.json",($settings | ConvertTo-Json -Depth 6))
  $starting=Get-Content -LiteralPath "$releasePath/release.rgv" -Encoding utf8 -Raw | ConvertFrom-Json
  $from=([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($starting.content)) | ConvertFrom-Json).version
  $packageInfo=[IO.Compression.ZipFile]::OpenRead($packagePath)
  try {
    $reader=[IO.StreamReader]::new($packageInfo.GetEntry('manifest.json').Open())
    try { $manifest=$reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
  } finally { $packageInfo.Dispose() }
  if ($manifest.kind -ne 'full' -or [version]$from -ge [version]$manifest.version) { throw 'Choose a newer full update' }
  if ($PublishedDir) {
    $published=(Resolve-Path -LiteralPath $PublishedDir).Path
    Copy-Item -LiteralPath "$published/update-center/RgvUpdateService.exe","$published/update-center/update-center.ps1" -Destination $center
    $site=Join-Path $work 'site'
    if ($Browser) {
      Copy-Item -LiteralPath "$published/wwwroot" -Destination $site -Recurse
      $testBin=Join-Path $work 'platform/bin/RgvCollector/release'
      [void][IO.Directory]::CreateDirectory($testBin)
      Copy-Item -LiteralPath "$published/RgvCollector.exe" -Destination $testBin
    }
  } else {
    $flags=@('-c','Release','--artifacts-path',"$work/build",'-p:NuGetAudit=false',"-p:RestoreSources=$work",'-r','win-x64','--self-contained','true','-p:IncludeNativeLibrariesForSelfExtract=true','-p:PublishSingleFile=true','-p:EnableCompressionInSingleFile=true','-p:DebugType=none')
    dotnet publish "$repo/src/RgvUpdateService/RgvUpdateService.csproj" @flags -o "$work/published" --nologo
    if ($LASTEXITCODE) { throw 'Center build failed' }
    Copy-Item -LiteralPath "$work/published/RgvUpdateService.exe" -Destination $center
    Copy-Item -LiteralPath "$repo/deploy/update-center.ps1" -Destination $center
  }
  $damaged=Join-Path $work 'damaged.rgvupdate'
  Copy-Item -LiteralPath $packagePath -Destination $damaged
  $archive=[IO.Compression.ZipFile]::Open($damaged,'Update')
  try {
    $stream=$archive.GetEntry('files/wwwroot/index.html').Open()
    try { $stream.WriteByte(0) } finally { $stream.Dispose() }
  } finally { $archive.Dispose() }
  $site=Join-Path $work 'site'
  if ($Browser -and !$PublishedDir) {
    Push-Location "$repo/web"
    try { npm.cmd run build -- --outDir $site *>&1 | Select-Object -Last 2; if ($LASTEXITCODE) { throw 'Web build' } } finally { Pop-Location }
    dotnet build "$repo/src/RgvCollector/RgvCollector.csproj" -c Release --artifacts-path "$work/platform" -p:NuGetAudit=false "-p:RestoreSources=$work" --nologo
    if ($LASTEXITCODE) { throw 'Platform build' }
  }
  node "$repo/tests/update-center.mjs" $work $packagePath $Browser.IsPresent $from $manifest.version
  if ($LASTEXITCODE) { throw 'Integration failed' }
} finally {
  $env:TEMP=$oldTemp; $env:TMP=$oldTmp
  $env:RGV_CENTER_PFX_PASSWORD=$previousPassword
  foreach ($p in (Get-Process -Name RgvCollector,RgvUpdateService -ErrorAction SilentlyContinue)) {
    if ($p.Path -notin @("$app\RgvCollector.exe","$center\RgvUpdateService.exe","$work\platform\bin\RgvCollector\release\RgvCollector.exe")) { continue }
    $ev=$null
    if ([Threading.EventWaitHandle]::TryOpenExisting("Local\RgvCollector.Stop.$($p.Id)",[ref]$ev)) {
      [void]$ev.Set(); $ev.Dispose()
      if ($p.WaitForExit(15000)) { continue }
    }
    if (!$p.HasExited) { $p.Kill(); $p.WaitForExit(10000) | Out-Null }
  }
  foreach ($thumbprint in $script:testThumbprints) {
    $leaf=Get-Item -LiteralPath "Cert:\CurrentUser\My\$thumbprint" -ErrorAction SilentlyContinue
    if ($leaf -and $leaf.FriendlyName.StartsWith($script:testPrefix)) { Remove-Item -LiteralPath $leaf.PSPath -DeleteKey }
  }
  foreach ($file in @("$work/client.pfx","$work/second.pfx")) {
    if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
  }
}
