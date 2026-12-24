# Invoked only by offline-upgrade.ps1 -Extended on the extracted test copy. The test signer is ephemeral.
if (!$Extended -or !$app.StartsWith($test+'\new\')) { throw 'Run via offline-upgrade.ps1 -Extended' }
$signer=[Security.Cryptography.RSA]::Create(2048)
$pub=Join-Path $test 'test.pub'
[IO.File]::WriteAllText($pub,$signer.ExportSubjectPublicKeyInfoPem())
$flags=@('-c','Release','--artifacts-path',"$test/build",'-p:NuGetAudit=false',"-p:RestoreSources=$test")
dotnet build src/RgvUpdater/RgvUpdater.csproj @flags "-p:RgvPluginPublicKey=$pub"
if ($LASTEXITCODE) { throw 'test updater build' }
$updater="$test/build/bin/RgvUpdater/release/RgvUpdater.exe"
$meta=Get-Content -Raw -LiteralPath "$app/release.rgv" | ConvertFrom-Json
$baseBytes=[Convert]::FromBase64String($meta.content)
$release=[Text.Encoding]::UTF8.GetString($baseBytes) | ConvertFrom-Json
$releaseVersion=[Version]$release.version
function Get-NextRelease([int]$n) { return "1.$($releaseVersion.Minor).$($releaseVersion.Build+$n)" }
function Get-FixtureSignature([byte[]]$bytes) {
  return ,$signer.SignData($bytes,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)
}
$meta.signature=[Convert]::ToBase64String((Get-FixtureSignature $baseBytes))
[IO.File]::WriteAllText("$app/release.rgv",($meta | ConvertTo-Json -Compress))
$initialIndex=Get-Digest "$app/wwwroot/index.html"
function New-FixturePatch([string]$name,[string]$kind,[string]$version,[string]$changed,[string]$inputPath) {
  $doc=[Text.Encoding]::UTF8.GetString($baseBytes) | ConvertFrom-Json
  $doc.kind=$kind
  $doc.version=$version
  if ($kind -eq 'delta') { $doc.core=$version }
  $doc.baseHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($baseBytes))
  foreach ($f in $doc.files) {
    $f.included=$f.path -eq $changed
    if ($f.included) { $f.sha256=Get-Digest $inputPath; $f.size=(Get-Item -LiteralPath $inputPath).Length }
  }
  $bytes=[Text.Encoding]::UTF8.GetBytes(($doc | ConvertTo-Json -Depth 8 -Compress))
  $zip=[IO.Compression.ZipFile]::Open("$test/$name.rgvupdate",'Create')
  try {
    $stream=$zip.CreateEntry('manifest.json').Open(); $stream.Write($bytes); $stream.Dispose()
    $stream=$zip.CreateEntry('manifest.sig').Open(); $stream.Write((Get-FixtureSignature $bytes)); $stream.Dispose()
    $null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$inputPath,'files/'+$changed,'NoCompression')
  } finally { $zip.Dispose() }
}
[IO.File]::WriteAllText("$test/index.html",[IO.File]::ReadAllText("$app/wwwroot/index.html")+'<!-- fixture -->')
New-FixturePatch 'web' 'web' (Get-NextRelease 1) 'wwwroot/index.html' "$test/index.html"
Start-FixtureCollector
$first=$child.Id
Invoke-FixtureUpdate -Command @('apply',$app,"$test/web.rgvupdate")
$state=Invoke-RestMethod "$base/api/status" -NoProxy
Assert-FieldResult ($state.processId -eq $first -and (Get-Digest "$app/wwwroot/index.html") -ne $initialIndex) 'web update preserves collector PID'
Invoke-FixtureUpdate -Command @('rollback',$app)
Assert-FieldResult ((Invoke-RestMethod "$base/api/status" -NoProxy).processId -eq $first -and (Get-Digest "$app/wwwroot/index.html") -eq $initialIndex) 'hot rollback preserves PID and restores index'
Stop-FixtureCollector
# Simulate a pending journal after interruption, without affecting a running installation.
$last=(Get-ChildItem "$app/.rgv-updates" -Directory | Sort-Object Name -Descending)[0].FullName
Rename-Item -LiteralPath "$last/done" -NewName 'pending'
Invoke-FixtureUpdate -Command @('recover',$app)
Assert-FieldResult ((Get-Digest "$app/wwwroot/index.html") -ne $initialIndex) 'unfinished update restored'
Invoke-FixtureUpdate -Command @('rollback',$app)
$next=Get-NextRelease 2
dotnet publish src/RgvCollector/RgvCollector.csproj @flags '-p:PublishProfile=win-x64-singlefile' '-p:RgvSeparateWeb=true' "-p:Version=$next" -o "$test/next"
if ($LASTEXITCODE) { throw 'fixture publish' }
New-FixturePatch 'delta' 'delta' $next 'RgvCollector.exe' "$test/next/RgvCollector.exe"
$fixture="$test/failure"
$null=New-Item -Type Directory -Path $fixture
Set-Content -LiteralPath "$fixture/RgvCollector.csproj" -Value '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>'
Set-Content -LiteralPath "$fixture/Program.cs" -Value 'return 23;'
dotnet publish "$fixture/RgvCollector.csproj" @flags '-r' 'win-x64' '--self-contained' 'false' '-p:PublishSingleFile=true' "-p:Version=$next" -o "$test/broken"
if ($LASTEXITCODE) { throw 'startup failure fixture publish' }
New-FixturePatch 'broken' 'delta' $next 'RgvCollector.exe' "$test/broken/RgvCollector.exe"
$signer.Dispose()
$proj=Join-Path $app 'data/projects/00000000000000000000000000000001/data'
$null=New-Item -Type Directory -Path $proj -Force
python -c "import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); db.execute('CREATE TABLE frames (device_key TEXT, ts INTEGER, fields_json TEXT)'); db.execute('INSERT INTO frames VALUES (1,2,3)'); db.commit()" "$proj/frames.db"
if ($LASTEXITCODE) { throw 'SQLite fixture creation' }
Start-FixtureCollector
$oldPid=$child.Id
Invoke-FixtureUpdate -Command @('apply',$app,"$test/broken.rgvupdate") -Reject
$state=Invoke-RestMethod "$base/api/status" -NoProxy
Assert-FieldResult ($state.version -eq $release.version -and $state.processId -ne $oldPid -and $state.tcp.listening) 'failed start auto-restores and restarts previous version'
Invoke-FixtureUpdate -Command @('apply',$app,"$test/delta.rgvupdate")
$after=Invoke-RestMethod "$base/api/status" -NoProxy
Assert-FieldResult ($after.version -eq $next -and $after.processId -ne $state.processId -and $after.tcp.listening) 'live delta upgrade, graceful restart and health check'
python -c "import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); assert db.execute('SELECT ts,protocol_id FROM frames').fetchall()==[(2,None)]" "$proj/frames.db"
Assert-FieldResult ($LASTEXITCODE -eq 0) 'per-project migration preserves old samples'
Invoke-FixtureUpdate -Command @('rollback',$app)
Assert-FieldResult ((Invoke-RestMethod "$base/api/status" -NoProxy).version -eq $release.version) 'live program rollback'
# 停机成功但备份阶段文件被外部占用：升级必须失败并自动重启原版本通过健康检查。
$lockFileDir=Join-Path $app 'payloads'
$null=New-Item -ItemType Directory -Path $lockFileDir -Force
$lockFile=Join-Path $lockFileDir 'lock-holder.dat'
[IO.File]::WriteAllText($lockFile,'held')
$cfgHashBefore=Get-Digest "$app/config/service.json"
$runPidBefore=(Invoke-RestMethod "$base/api/status" -NoProxy).processId
$heldStream=[IO.File]::Open($lockFile,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try {
  Invoke-FixtureUpdate -Command @('apply',$app,"$test/delta.rgvupdate") -Reject
} finally { $heldStream.Dispose() }
$backState=Invoke-RestMethod "$base/api/status" -NoProxy
Assert-FieldResult ($backState.version -eq $release.version -and $backState.processId -ne $runPidBefore -and $backState.tcp.listening -and (Get-Digest "$app/config/service.json") -eq $cfgHashBefore -and (Get-Content -Raw -LiteralPath $lockFile) -eq 'held') 'backup failure after stop auto-restarts previous version'
Stop-FixtureCollector
