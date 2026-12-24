# PowerShell 7. Run from the repository root. Only local, unique test installations are touched.
param([Parameter(Mandatory)][string]$ReleaseDir, [string]$LegacyZip='release/RgvCollector-20261223-154413-win-x64.zip', [switch]$Extended)
$ErrorActionPreference='Stop'
$ReleaseDir=(Resolve-Path -LiteralPath $ReleaseDir).Path
$test=Join-Path $PWD ('.build-tmp\field-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$null=New-Item -Type Directory -Path $test
$oldTemp,$oldTmp=$env:TEMP,$env:TMP
$env:TEMP=$env:TMP=$test
function Assert-FieldResult($ok,$text) { if (!$ok) { throw $text }; Write-Output "PASS $text" }
function Get-FreeLocalPort {
  $server=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $server.Start()
  try { return $server.LocalEndpoint.Port } finally { $server.Stop() }
}
function Start-FixtureCollector {
  $script:child=Start-Process -FilePath "$app\RgvCollector.exe" -WorkingDirectory $app -ArgumentList ('"--home='+$app+'"') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$test\stdout-$round.log" -RedirectStandardError "$test\stderr-$round.log"
  $script:round++
  for ($i=0;$i -lt 100;$i++) {
    if ($child.HasExited) { throw 'Collector exited' }
    try {
      $state=Invoke-RestMethod "$base/api/status" -NoProxy -TimeoutSec 2
      if ($state.home.TrimEnd('\') -eq $app -and $state.tcp.listening) { return }
    } catch {}
    Start-Sleep -Milliseconds 200
  }
  throw 'Timeout waiting for isolated collector'
}
function Stop-FixtureCollector {
  foreach ($proc in (Get-Process -Name RgvCollector -ErrorAction SilentlyContinue)) {
    if ($proc.Path -ne "$app\RgvCollector.exe") { continue }
    $ev=$null
    if ([Threading.EventWaitHandle]::TryOpenExisting("Local\RgvCollector.Stop.$($proc.Id)",[ref]$ev)) {
      $null=$ev.Set(); $ev.Dispose()
      if ($proc.WaitForExit(20000)) { continue }
    }
    # The legacy test EXE has no stop event. Only stop a verified process from the generated fixture folder.
    if ($proc.Path -eq "$app\RgvCollector.exe" -and $app.StartsWith($test+'\')) { $proc.Kill(); $proc.WaitForExit() }
  }
}
function Invoke-FixtureUpdate([string[]]$Command,[switch]$Reject) {
  & $updater @Command 2>&1 | ForEach-Object { Write-Output $_.ToString() }
  if (($LASTEXITCODE -eq 0) -eq $Reject.IsPresent) { throw "Unexpected result for $Command" }
}
function Get-Digest($file) { return (Get-FileHash -LiteralPath $file).Hash }
function Set-FixtureConfig {
  $script:port=Get-FreeLocalPort
  do { $tcp=Get-FreeLocalPort } while ($port -eq $tcp)
  $script:base="http://127.0.0.1:$port"
  $cfg=@{web=@{port=$port;listenAddress='127.0.0.1';allowLan=$false};tcp=@{port=$tcp;listenAddress='127.0.0.1'};serviceName='RgvOfflineTest'}
  Set-Content -LiteralPath "$app\config\service.json" -Value ($cfg | ConvertTo-Json) -Encoding utf8NoBOM
  Set-Content -LiteralPath "$app\config\plc.json" -Value '{"enabled":false,"sources":[]}' -Encoding utf8NoBOM
}
$round=0
try {
  $oldZip=(Resolve-Path -LiteralPath $LegacyZip).Path
  [IO.Compression.ZipFile]::ExtractToDirectory($oldZip,"$test\旧 版")
  $app=(Get-ChildItem -LiteralPath "$test\旧 版" -Directory)[0].FullName
  $updater="$ReleaseDir-updater.exe"
  $package="$ReleaseDir.rgvupdate"
  Set-FixtureConfig
  Start-FixtureCollector
  $null=Invoke-RestMethod "$base/api/twin/projects" -Method Post -ContentType 'application/json; charset=utf-8' -Body '{"name":"离线保留项目"}' -NoProxy
  Stop-FixtureCollector
  Set-Content -LiteralPath "$app\payloads\field.payload.js" -Value '// legacy fixture only'
  $before=@{}
  $files=@('config/service.json','config/plc.json','data/twin.db','data/frames.db','payloads/field.payload.js')
  foreach ($f in $files) { $before[$f]=Get-Digest "$app/$f" }
  $oldCore=Get-Digest "$app/RgvCollector.exe"
  $bad="$test\damaged.rgvupdate"
  Copy-Item -LiteralPath $package -Destination $bad
  $archive=[IO.Compression.ZipFile]::Open($bad,'Update')
  try {
    $entry=$archive.GetEntry('files/wwwroot/index.html')
    $stream=$entry.Open(); $stream.WriteByte(0); $stream.Dispose()
  } finally { $archive.Dispose() }
  Invoke-FixtureUpdate -Command @('apply',$app,$bad) -Reject
  Assert-FieldResult ((Get-Digest "$app/RgvCollector.exe") -eq $oldCore) 'damaged payload rejected before switch'
  Invoke-FixtureUpdate -Command @('apply',$app,$package)
  Invoke-FixtureUpdate -Command @('apply',$app,$package) -Reject
  $job=(Get-ChildItem "$app/.rgv-updates" -Directory | Where-Object { Test-Path "$($_.FullName)/done" })[0].FullName
  foreach ($f in $files) { Assert-FieldResult ((Get-Digest "$app/$f") -eq $before[$f] -and (Get-Digest "$job/snapshot/$f") -eq $before[$f]) "preserved and backed up $f" }
  Assert-FieldResult ((Get-Digest "$app/RgvCollector.exe") -eq (Get-Digest "$ReleaseDir/RgvCollector.exe")) 'full program installed'
  Start-FixtureCollector
  $projects=Invoke-RestMethod "$base/api/twin/projects" -NoProxy
  Assert-FieldResult ($projects[0].name -eq '离线保留项目') 'legacy project reopens'
  $plugins=Invoke-RestMethod "$base/api/payload-plugins/management" -NoProxy
  Assert-FieldResult ($plugins.items.Count -eq 2 -and $plugins.alerts.file -contains 'field.payload.js') 'legacy JS kept inactive'
  $null=Invoke-RestMethod "$base/api/twin/projects" -Method Post -ContentType 'application/json; charset=utf-8' -Body '{"name":"升级后新增"}' -NoProxy
  Stop-FixtureCollector
  $saved=Get-Digest "$app/data/twin.db"
  Invoke-FixtureUpdate -Command @('rollback',$app)
  Assert-FieldResult ((Get-Digest "$app/RgvCollector.exe") -eq $oldCore -and (Get-Digest "$app/data/twin.db") -eq $saved) 'rollback keeps new changes'
  [IO.Compression.ZipFile]::ExtractToDirectory("$ReleaseDir.zip","$test\new")
  $app=(Get-ChildItem "$test\new" -Directory)[0].FullName
  Assert-FieldResult ((Get-ChildItem "$app/config").Count -eq 2 -and !(Test-Path "$app/data") -and !(Test-Path "$app/payloads")) 'clean first installation'
  Set-FixtureConfig
  Start-FixtureCollector
  $status=Invoke-RestMethod "$base/api/status" -NoProxy
  Assert-FieldResult ($status.processId -eq $child.Id -and !$status.isWindowsService -and !$status.plc.enabled) 'isolated portable process and PLC disabled'
  Stop-FixtureCollector
  if ($Extended) { . "$PSScriptRoot/update-flow.ps1" }
  Write-Output "Verified $test"
} finally {
  if ($app) { Stop-FixtureCollector }
  $env:TEMP,$env:TMP=$oldTemp,$oldTmp
}
