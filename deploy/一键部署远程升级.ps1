#requires -Version 5.1
[CmdletBinding()]
param([switch]$Elevated)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Test-PrivateIPv4([string]$Value) {
  $address = $null
  if (![Net.IPAddress]::TryParse($Value, [ref]$address) -or $address.ToString() -ne $Value) { return $false }
  $bytes = $address.GetAddressBytes()
  return $bytes.Length -eq 4 -and (
    $bytes[0] -eq 10 -or
    ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or
    ($bytes[0] -eq 192 -and $bytes[1] -eq 168)
  )
}

function Get-RegisteredImage([string]$Name) {
  $key = "HKLM:\SYSTEM\CurrentControlSet\Services\$Name"
  if (Test-Path -LiteralPath $key) { return (Get-ItemProperty -LiteralPath $key).ImagePath.Trim().Trim('"') }
}

function Test-CollectorFirewallRule([string]$Name, [string]$Program, [int]$Port) {
  $rule = Get-NetFirewallRule -Name $Name -ErrorAction SilentlyContinue
  if (!$rule) { return $false }
  $portFilter = $rule | Get-NetFirewallPortFilter
  $addressFilter = $rule | Get-NetFirewallAddressFilter
  $programFilter = $rule | Get-NetFirewallApplicationFilter
  $profiles = @($rule.Profile -split '[, ]+' | Where-Object { $_ })
  $valid = $rule.Direction -eq 'Inbound' -and $rule.Action -eq 'Allow' -and
    $profiles -contains 'Private' -and $profiles -contains 'Domain' -and
    $portFilter.Protocol -eq 'TCP' -and @($portFilter.LocalPort) -contains [string]$Port -and
    @($addressFilter.RemoteAddress) -contains 'LocalSubnet' -and
    [string]::Equals($programFilter.Program, $Program, [StringComparison]::OrdinalIgnoreCase)
  if (!$valid) { throw "防火墙规则 $Name 已存在但内容不匹配。未覆盖该规则。" }
  return $true
}

function Ensure-CollectorFirewallRule([string]$Name, [string]$Program, [int]$Port) {
  if (Test-CollectorFirewallRule -Name $Name -Program $Program -Port $Port) { return }
  New-NetFirewallRule -Name $Name -DisplayName "$Name (Private and Domain networks, local subnet only)" `
    -Direction Inbound -Action Allow -Enabled True -Profile Domain,Private -Program $Program `
    -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet | Out-Null
}

$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$isAdmin) {
  if ($Elevated) { throw '请接受 UAC 提权后继续部署；未获得管理员权限。' }
  try {
    $command = "& '" + $PSCommandPath.Replace("'", "''") + "' -Elevated"
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
    $child = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Verb RunAs -Wait -PassThru `
      -ArgumentList "-NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded"
    if ($null -eq $child) { throw '没有返回管理员安装进程。' }
    exit $child.ExitCode
  } catch {
    try {
      Write-Host "未启动管理员安装向导：$($_.Exception.Message)" -ForegroundColor Red
      Read-Host '按 Enter 退出'
    } catch {}
    exit 1
  }
}
try {
  $root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
  if ($root.StartsWith('\\') -or !(Test-Path -LiteralPath (Join-Path $root 'RgvCollector.exe') -PathType Leaf)) {
    throw '请将完整 ZIP 解压到工程电脑本机固定目录，再从该目录运行此向导。'
  }
  $configPath = Join-Path $root 'config\service.json'
  $collectorInstaller = Join-Path $root 'offline-service.ps1'
  $centerDir = Join-Path $root 'update-center'
  $centerInstaller = Join-Path $centerDir 'update-center.ps1'
  if (!(Test-Path -LiteralPath $configPath -PathType Leaf) -or !(Test-Path -LiteralPath $collectorInstaller -PathType Leaf) -or
      !(Test-Path -LiteralPath (Join-Path $centerDir 'RgvUpdateService.exe') -PathType Leaf) -or
      !(Test-Path -LiteralPath $centerInstaller -PathType Leaf)) {
    throw '安装文件不完整。请使用包含 update-center 文件夹的完整 Windows x64 ZIP。'
  }

  $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if (!$cfg.tcp -or !$cfg.web) { throw 'config\service.json 缺少 Web 或 TCP 配置。' }
  $serviceName = if ($cfg.serviceName) { [string]$cfg.serviceName } else { 'RgvCollector' }
  if ($serviceName -notmatch '^[a-zA-Z0-9_.-]{1,80}$') { throw '采集服务名称不符合 Windows 服务名称规则。' }
  $centerName = $serviceName + '.Updates'
  $centerImage = Get-RegisteredImage $centerName
  $existingCenter = Get-Service -Name $centerName -ErrorAction SilentlyContinue
  if ($centerImage -or $existingCenter) {
    if ($centerImage -ieq (Join-Path $centerDir 'RgvUpdateService.exe')) {
      throw "升级中心服务 $centerName 已安装。请勿重复注册，可在 update-center 文件夹运行 .\update-center.ps1 -Action Inspect 查看状态。"
    }
    throw "Windows 服务 $centerName 已指向其他程序。未更改任何服务。"
  }

  $collectorExe = Join-Path $root 'RgvCollector.exe'
  $collectorImage = Get-RegisteredImage $serviceName
  if ($collectorImage -and $collectorImage -ine $collectorExe) {
    throw "Windows 服务 $serviceName 已指向其他目录。未停止或覆盖该服务。"
  }
  if (!$collectorImage) {
    $portable = @(Get-CimInstance Win32_Process -Filter "Name='RgvCollector.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.ExecutablePath -and [string]::Equals($_.ExecutablePath, $collectorExe, [StringComparison]::OrdinalIgnoreCase) })
    if ($portable.Count) { throw '检测到 start.bat 启动的程序。请先在工程电脑原窗口按 Ctrl+C，再重新运行向导。' }
  }

  $serverAddresses = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction Stop |
    Where-Object { Test-PrivateIPv4 $_.IPAddress } | Select-Object -ExpandProperty IPAddress -Unique)
  if (!$serverAddresses.Count) { throw '工程电脑没有可用的私有 IPv4 地址。请先连接现场局域网，再运行向导。' }
  Write-Host ''
  Write-Host 'RGV 远程升级首次部署' -ForegroundColor Cyan
  Write-Host 'Web 管理页监听本机和所有私有 IPv4 网卡，无登录认证。小车 TCP 监听 0.0.0.0。升级中心绑定工程电脑选定的私网 IP。'
  Write-Host ''
  Write-Host '工程电脑可选私网 IP：'
  for ($i = 0; $i -lt $serverAddresses.Count; $i++) { Write-Host "  $($i + 1). $($serverAddresses[$i])" }
  $serverDefault = if ($serverAddresses.Count -eq 1) { $serverAddresses[0] } else { '' }
  $serverInput = Read-Host "工程电脑 IP$(if ($serverDefault) { " [$serverDefault]" })"
  $serverAddress = if ([string]::IsNullOrWhiteSpace($serverInput) -and $serverDefault) { $serverDefault } else { $serverInput.Trim() }
  if (!(Test-PrivateIPv4 $serverAddress) -or $serverAddress -notin $serverAddresses) { throw '工程电脑 IP 必须从本机已连接的私网 IPv4 地址中选择。' }

  $clientAddress = (Read-Host '笔记本固定私网 IPv4 地址').Trim()
  if (!(Test-PrivateIPv4 $clientAddress)) { throw '笔记本 IP 必须是单个 10.x、172.16–31.x 或 192.168.x 私网 IPv4 地址。' }
  $administrator = (Read-Host '升级管理员姓名').Trim()
  if ($administrator -notmatch '^[\p{L}\p{N}._ -]{1,50}$') { throw '管理员姓名只能包含中英文、数字、空格、点、下划线或连字符，长度 1–50。' }
  $fingerprint = ((Read-Host '粘贴笔记本 generate-client-cert.cmd 输出的 SHA-256 指纹') -replace '[\s:-]', '').ToUpperInvariant()
  if ($fingerprint -notmatch '^[A-F0-9]{64}$') { throw '客户端证书 SHA-256 指纹必须为 64 位十六进制字符。' }

  $tcpPort = [int]$cfg.tcp.port
  $webPort = [int]$cfg.web.port
  if ($tcpPort -lt 1 -or $tcpPort -gt 65535 -or $webPort -lt 1 -or $webPort -gt 65535) { throw 'Web 或 TCP 端口配置无效。' }
  $tcpRuleName = $serviceName + '.CollectorTCP'
  $webRuleName = $serviceName + '.Web'
  $null = Test-CollectorFirewallRule -Name $tcpRuleName -Program $collectorExe -Port $tcpPort
  $null = Test-CollectorFirewallRule -Name $webRuleName -Program $collectorExe -Port $webPort
  if (@(Get-NetTCPConnection -LocalPort 30122 -State Listen -ErrorAction SilentlyContinue).Count) {
    throw 'HTTPS 端口 30122 已被占用。请先确认占用程序并安排其他端口后再安装。'
  }
  $centerSettingsPath = Join-Path $centerDir 'settings.json'
  $savedCenter = $null
  if (Test-Path -LiteralPath $centerSettingsPath) {
    $savedCenter = Get-Content -LiteralPath $centerSettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $savedFingerprint = $savedCenter.administrators.PSObject.Properties[$administrator].Value
    if ($savedCenter.listenAddress -ne $serverAddress -or [int]$savedCenter.port -ne 30122 -or
        $savedFingerprint -ne $fingerprint -or $clientAddress -notin @($savedCenter.allowedClients)) {
      throw '检测到另一组未完成的升级中心设置。未覆盖证书或管理员白名单。请核对 update-center\settings.json 后再处理。'
    }
  } elseif (Test-Path -LiteralPath (Join-Path $centerDir 'server.cer')) {
    throw '发现尚未登记设置的 server.cer。为避免覆盖已有服务证书，请人工核对 update-center 文件夹后再处理。'
  }
  Write-Host ''
  Write-Host "工程电脑：$serverAddress"
  Write-Host "笔记本：$clientAddress · $administrator"
  Write-Host "Web 管理页：http://127.0.0.1:$webPort/（局域网私有网卡也可访问；Private/Domain 网络仅本地子网入站）"
  Write-Host '安全提示：Web 管理页当前没有登录认证，同一可信局域网的设备可查看和修改配置。'
  Write-Host "小车 TCP：0.0.0.0:$tcpPort（Private/Domain 网络，仅本地子网入站）"
  Write-Host "远程升级：https://${serverAddress}:30122/（仅允许上述笔记本 IP 和证书）"
  Write-Host '安装可能短暂中断采集并断开小车连接；公共网络不添加入站规则。'
  if ((Read-Host '输入 YES 继续安装') -cne 'YES') { Write-Host '已取消，未安装服务。'; exit 0 }

  $configBackup = $configPath + '.before-remote-setup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.bak'
  Copy-Item -LiteralPath $configPath -Destination $configBackup
  $changed = $cfg.tcp.listenAddress -ne '0.0.0.0' -or $cfg.web.listenAddress -ne '127.0.0.1' -or !$cfg.web.allowLan
  $cfg.tcp.listenAddress = '0.0.0.0'
  $cfg.web.listenAddress = '127.0.0.1'
  $cfg.web.allowLan = $true
  $tempConfig = $configPath + '.remote-setup.tmp'
  [IO.File]::WriteAllText($tempConfig, ($cfg | ConvertTo-Json -Depth 50), [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $tempConfig -Destination $configPath -Force
  Write-Host "监听配置已设置，原配置备份为 $(Split-Path -Leaf $configBackup)。"

  if (!$collectorImage) {
    & $collectorInstaller -Action Install
    if (!$?) { throw '采集 Windows 服务安装失败。配置备份已保留。' }
  } else {
    $collectorService = Get-Service -Name $serviceName
    if ($changed -and $collectorService.Status -eq 'Running') { Restart-Service -Name $serviceName -Force }
    elseif ($collectorService.Status -ne 'Running') { Start-Service -Name $serviceName }
  }

  Ensure-CollectorFirewallRule -Name $tcpRuleName -Program $collectorExe -Port $tcpPort
  Ensure-CollectorFirewallRule -Name $webRuleName -Program $collectorExe -Port $webPort
  if ($savedCenter) {
    & $centerInstaller -Action Install -OpenFirewall
  } else {
    & $centerInstaller -Action Install -ListenAddress $serverAddress -Port 30122 -ClientAddress $clientAddress `
      -Administrator $administrator -ClientSha256 $fingerprint -OpenFirewall
  }
  if (!$?) { throw '升级中心安装失败。已安装的采集服务和监听配置保留，可修复报错后重新运行向导。' }

  Write-Host ''
  Write-Host '首次部署完成。请在笔记本核对并导入 update-center\server.cer，然后打开上方 HTTPS 地址。' -ForegroundColor Green
  Write-Host '升级中心证书指纹已由安装脚本输出。核对时不要跳过浏览器证书错误。'
  try { Read-Host '按 Enter 关闭安装向导' } catch {}
} catch {
  Write-Host "部署未完成：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host '未覆盖现有 Windows 服务。若采集服务已成功安装，请修正提示的问题后重新运行向导。'
  try { Read-Host '按 Enter 关闭安装向导' } catch {}
  exit 1
}
