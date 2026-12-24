# Run from Windows PowerShell or PowerShell 7 with local NuGet cache and web/node_modules.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^1\.\d{1,5}\.\d{1,5}$')][string]$Version,
  [ValidateSet('full','web','delta')][string]$Kind='full',
  [string]$Base,
  [string]$Notes='RGV Platform',
  [string]$Destination
)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
if (($Kind -ne 'full') -ne [bool]$Base) { throw 'Specify -Base <previous clean release directory> only for web or delta.' }
if ($Base) { $Base=(Resolve-Path -LiteralPath $Base).Path }
if (!$Destination) { $Destination=Join-Path $repo 'release' }
$Destination=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
$build=Join-Path $repo ('.build-tmp\release-'+[Guid]::NewGuid().ToString('N').Substring(0,10))
$artifacts=Join-Path $build 'build'
$name="RgvCollector-$Version-$Kind-win-x64"
$folder=Join-Path $Destination $name
$patch=Join-Path $Destination "$name.rgvupdate"
$zip=Join-Path $Destination "$name.zip"
$tool=Join-Path $Destination "$name-updater.exe"
foreach ($file in @($folder,$patch,$zip,$tool,"$patch.sha256","$zip.sha256","$tool.sha256")) { if (Test-Path -LiteralPath $file) { throw "Already exists: $file" } }
if (!(Test-Path -LiteralPath (Join-Path $repo 'web\node_modules\.bin\vite.cmd'))) { throw 'Missing offline web dependencies.' }
New-Item -ItemType Directory -Path $build | Out-Null
[IO.Directory]::CreateDirectory($Destination) | Out-Null
$cache=Join-Path $build 'temp'
New-Item -ItemType Directory -Path $cache | Out-Null
$oldTemp,$oldTmp,$oldTelemetry=$env:TEMP,$env:TMP,$env:DOTNET_CLI_TELEMETRY_OPTOUT
$env:TEMP=$env:TMP=$cache
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$flags=@('-c','Release','--artifacts-path',$artifacts,'-p:NuGetAudit=false',"-p:RestoreSources=$cache")
$stage=Join-Path $build $name
$frontend=Join-Path $stage 'wwwroot'
function Confirm-ReleaseStep([string]$Step) {
  if ($LASTEXITCODE -ne 0) { throw "$Step failed ($LASTEXITCODE)" }
}
Push-Location $repo
try {
  Push-Location web
  try {
    npm.cmd run engineering:check
    Confirm-ReleaseStep 'Engineering check'
    npm.cmd run build -- --outDir $frontend
    Confirm-ReleaseStep 'Web build'
  } finally { Pop-Location }
  if ($Kind -ne 'web') {
    dotnet publish src/RgvCollector/RgvCollector.csproj @flags '-p:PublishProfile=win-x64-singlefile' '-p:RgvSeparateWeb=true' "-p:Version=$Version" -o "$build\core"
    Confirm-ReleaseStep 'Collector publish'
    Copy-Item -LiteralPath "$build\core\RgvCollector.exe" -Destination $stage
    $sidecars=Get-ChildItem -LiteralPath "$build\core" -Filter '*.dll' -File
    if ($sidecars) { throw 'Unexpected native dependencies. Verify the self-contained publish profile.' }
  }
  if ($Kind -eq 'full') {
    dotnet publish src/RgvUpdater/RgvUpdater.csproj @flags -r win-x64 --self-contained true '-p:IncludeNativeLibrariesForSelfExtract=true' '-p:PublishSingleFile=true' '-p:EnableCompressionInSingleFile=true' '-p:DebugType=none' -o "$build\updater"
    Confirm-ReleaseStep 'Updater publish'
    Copy-Item -LiteralPath "$build\updater\RgvUpdater.exe" -Destination $stage
    # The HTTPS host and the bootstrap script are installed separately from signed program updates.
    dotnet publish src/RgvUpdateService/RgvUpdateService.csproj @flags -r win-x64 --self-contained true '-p:IncludeNativeLibrariesForSelfExtract=true' '-p:PublishSingleFile=true' '-p:EnableCompressionInSingleFile=true' '-p:DebugType=none' "-p:Version=$Version" -o "$build\center"
    Confirm-ReleaseStep 'Upgrade center publish'
    New-Item -ItemType Directory -Path "$stage\update-center" | Out-Null
    Copy-Item -LiteralPath "$build\center\RgvUpdateService.exe","$PSScriptRoot\update-center.ps1","$repo\docs\远程升级中心.md" -Destination "$stage\update-center"
    Copy-Item -LiteralPath "$PSScriptRoot\generate-client-cert.cmd","$PSScriptRoot\generate-client-cert.ps1" -Destination "$stage\update-center"
  } else {
    Copy-Item -LiteralPath "$Base\RgvUpdater.exe" -Destination $stage
  }
  dotnet build tools/RgvPack/RgvPack.csproj @flags
  Confirm-ReleaseStep 'Build release signer'
  $arguments=@($Kind,$Version,$stage,"$build\$name.rgvupdate",$Notes)
  if ($Base) { $arguments+=$Base }
  & "$artifacts\bin\RgvPack\release\RgvPack.exe" @arguments
  Confirm-ReleaseStep 'Issue package'
  # Only clean program files become a development baseline. No runtime directories from a developer or a customer.
  Copy-Item -LiteralPath "$PSScriptRoot\start.bat","$PSScriptRoot\offline-service.ps1","$PSScriptRoot\offline-readme.txt","$PSScriptRoot\笔记本远程升级配置指南.txt" -Destination $stage
  if ($Kind -eq 'full') { Copy-Item -LiteralPath "$PSScriptRoot\一键部署远程升级.cmd","$PSScriptRoot\一键部署远程升级.ps1" -Destination $stage }
  New-Item -ItemType Directory -Path "$stage\config" | Out-Null
  $settings='{"serviceName":"RgvCollector","web":{"listenAddress":"127.0.0.1","port":30120,"allowLan":true},"tcp":{"listenAddress":"0.0.0.0","port":30121}}'
  [IO.File]::WriteAllText("$stage\config\service.json",$settings)
  [IO.File]::WriteAllText("$stage\config\plc.json",'{"enabled":false,"sources":[]}')
  Copy-Item -LiteralPath "$build\$name.rgvupdate" -Destination $patch
  $outputs=@($patch)
  if ($Kind -eq 'full') {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip,[IO.Compression.CompressionLevel]::Optimal,$true)
    Copy-Item -LiteralPath "$stage\RgvUpdater.exe" -Destination $tool
    $outputs+=@($zip,$tool)
  }
  foreach ($item in $outputs) {
    $hash=(Get-FileHash -LiteralPath $item -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$item.sha256",$hash+'  '+[IO.Path]::GetFileName($item)+[Environment]::NewLine)
    Write-Host "$hash  $item"
  }
  Copy-Item -LiteralPath $stage -Destination $folder -Recurse
  Write-Host "Baseline: $folder"
} finally {
  Pop-Location
  $env:TEMP,$env:TMP,$env:DOTNET_CLI_TELEMETRY_OPTOUT=$oldTemp,$oldTmp,$oldTelemetry
}
