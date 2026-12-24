using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using RgvCollector.Config;
using RgvCollector.SystemInfo;

namespace RgvCollector.Api;

public sealed record UpdateCenterSetupRequest(
    string? ServerAddress,
    string? ClientAddress,
    string? Administrator,
    string? ClientSha256,
    int? Port);

// 只读生成下载包：本机不写文件、不改服务、不触发安装。所有写入均由下载后的脚本在 UAC 提权后执行。
internal static partial class UpdateCenterSetupPackage
{
    [GeneratedRegex(@"^[\p{L}\p{N}._ -]{1,50}$", RegexOptions.CultureInvariant)]
    private static partial Regex AdminNameRegex();

    [GeneratedRegex(@"^[A-F0-9]{64}$", RegexOptions.CultureInvariant)]
    private static partial Regex Sha256Regex();

    internal static string CleanFingerprint(string? value) =>
        string.Concat((value ?? "").Where(char.IsAsciiHexDigit)).ToUpperInvariant();

    private static bool TryPrivateIpv4(string? value, out IPAddress address)
    {
        if (IPAddress.TryParse(value, out address!) && address.ToString() == value && WebNetwork.IsPrivateIPv4(address)) return true;
        address = IPAddress.None;
        return false;
    }

    internal static object BuildInfo(HttpContext ctx, AppPaths paths, ConfigStore configStore)
    {
        ctx.Response.Headers.CacheControl = "no-store";
        var cfg = configStore.Service;
        var privateAddresses = WebNetwork.Available().Where(n => n.IsPrivate).Select(n => n.Address).ToArray();
        var peer = ctx.Connection.RemoteIpAddress;
        var clientAddress = peer != null && IPAddress.IsLoopback(peer) ? "" :
            (TryPrivateIpv4(peer?.ToString(), out _) ? peer!.ToString() : "");
        var defaultServer = privateAddresses.FirstOrDefault() ?? "";
        if (ctx.Connection.LocalIpAddress is { } local && TryPrivateIpv4(local.ToString(), out _) && privateAddresses.Contains(local.ToString()))
            defaultServer = local.ToString();

        string serverSha256 = "";
        try
        {
            var cer = Path.Combine(paths.Home, "update-center", "server.cer");
            if (File.Exists(cer) && new FileInfo(cer).Length > 0 && new FileInfo(cer).Length < 65536)
                serverSha256 = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(cer)));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }

        var localScriptsReady = File.Exists(Path.Combine(paths.Home, "offline-service.ps1")) &&
            File.Exists(Path.Combine(paths.Home, "update-center", "update-center.ps1")) &&
            File.Exists(Path.Combine(paths.Home, "update-center", "RgvUpdateService.exe")) &&
            File.Exists(Path.Combine(paths.Home, "RgvCollector.exe"));

        return new
        {
            privateAddresses,
            defaultServerAddress = defaultServer,
            clientAddress,
            webPort = cfg.Web.Port,
            tcpPort = cfg.Tcp.Port,
            serviceName = cfg.ServiceName,
            localScriptsReady,
            serverSha256
        };
    }

    internal static bool TryValidateRequest(UpdateCenterSetupRequest? req, ConfigStore configStore, out string error)
    {
        error = "";
        var cfg = configStore.Service;
        if (req == null) { error = "缺少部署参数。"; return false; }
        var server = (req.ServerAddress ?? "").Trim();
        var client = (req.ClientAddress ?? "").Trim();
        var admin = (req.Administrator ?? "").Trim();
        var fp = CleanFingerprint(req.ClientSha256);
        var port = req.Port is > 0 ? req.Port.Value : 30122;

        if (!TryPrivateIpv4(server, out _) || !WebNetwork.Available().Any(n => n.IsPrivate && n.Address == server))
        {
            error = "工程电脑 IP 必须选择本机当前已连接的私有 IPv4 地址（10.x、172.16–31.x 或 192.168.x）。";
            return false;
        }
        if (!TryPrivateIpv4(client, out _))
        {
            error = "笔记本 IP 必须是单个私有 IPv4 地址（10.x、172.16–31.x 或 192.168.x）。";
            return false;
        }
        if (!AdminNameRegex().IsMatch(admin) || admin.Trim().Length == 0 || admin.IndexOfAny(['\r', '\n', '\t']) >= 0)
        {
            error = "管理员姓名只能包含中英文、数字、空格、点、下划线或连字符，长度 1–50。";
            return false;
        }
        if (!Sha256Regex().IsMatch(fp))
        {
            error = "客户端证书 SHA-256 指纹必须为 64 位十六进制字符。";
            return false;
        }
        if (port < 1024 || port > 65535 || port == cfg.Web.Port || port == cfg.Tcp.Port)
        {
            error = "HTTPS 端口必须在 1024–65535 之间，且不能与 Web 或小车 TCP 端口相同。";
            return false;
        }
        return true;
    }

    internal static byte[] BuildLaptopCertZip() => BuildZip(
    [
        ("generate-client-cert.cmd", Encoding.ASCII.GetBytes(LaptopCmd)),
        ("generate-client-cert.ps1", Utf8Bom(LaptopPs1)),
        ("README.txt", Utf8Bom(LaptopReadme))
    ]);

    internal static byte[] BuildServerSetupZip(UpdateCenterSetupRequest req)
    {
        var port = req.Port is > 0 ? req.Port.Value : 30122;
        var ps1 = ServerPs1
            .Replace("__SERVER_ADDRESS__", req.ServerAddress!.Trim(), StringComparison.Ordinal)
            .Replace("__CLIENT_ADDRESS__", req.ClientAddress!.Trim(), StringComparison.Ordinal)
            .Replace("__ADMINISTRATOR__", req.Administrator!.Trim(), StringComparison.Ordinal)
            .Replace("__CLIENT_SHA256__", CleanFingerprint(req.ClientSha256), StringComparison.Ordinal)
            .Replace("__HTTPS_PORT__", port.ToString(), StringComparison.Ordinal);
        return BuildZip(
        [
            ("setup-remote-upgrade.cmd", Encoding.ASCII.GetBytes(ServerCmd)),
            ("setup-remote-upgrade.ps1", Utf8Bom(ps1)),
            ("README.txt", Utf8Bom(BuildServerReadme(port)))
        ]);
    }

    private static string BuildServerReadme(int port) =>
        "RGV 远程升级 · 一键部署包\n\n" +
        "1. 先把新版完整发行 ZIP 解压到固定本机目录（例如 C:\\RgvCollector，不要放在桌面、下载目录或网盘同步目录里直接运行）。\n" +
        "2. 把本压缩包里的 setup-remote-upgrade.cmd 和 setup-remote-upgrade.ps1 复制到上面目录，与 RgvCollector.exe 放在一起。\n" +
        "3. 双击 setup-remote-upgrade.cmd 并允许 UAC。脚本已预填参数，无需手动输入指纹，会自动修正目录写权限、注册采集与升级服务并配置防火墙。\n" +
        "4. 完成后核对窗口输出的 Server certificate SHA-256，与 update-center\\server.cer 一致后，在笔记本导入该公开证书（Cert:\\CurrentUser\\Root），再打开 https://工程电脑IP:" + port + "/。\n";

    private static byte[] Utf8Bom(string text) =>
        Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(text)).ToArray();

    private static byte[] BuildZip(IReadOnlyList<(string Name, byte[] Bytes)> files)
    {
        using var memory = new MemoryStream();
        using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, bytes) in files)
            {
                var entry = zip.CreateEntry(name, CompressionLevel.Optimal);
                entry.LastWriteTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
                using var stream = entry.Open();
                stream.Write(bytes, 0, bytes.Length);
            }
        }
        return memory.ToArray();
    }

    private const string LaptopCmd =
        "@echo off\r\n" +
        "setlocal\r\n" +
        "chcp 65001 >nul 2>&1\r\n" +
        "cd /d \"%~dp0\"\r\n" +
        "\"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0generate-client-cert.ps1\"\r\n" +
        "if errorlevel 1 pause\r\n" +
        "exit /b 0\r\n";

    private const string LaptopPs1 = """
        #requires -Version 5.1
        [CmdletBinding()]
        param([string]$Administrator = '')
        $ErrorActionPreference = 'Stop'
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        try {
          Write-Host ''
          Write-Host 'RGV 远程升级 · 笔记本管理员证书生成' -ForegroundColor Cyan
          Write-Host '本脚本只在当前 Windows 用户的证书库创建非导出私钥证书，不会上传私钥。' -ForegroundColor Yellow
          Write-Host ''
          if ([string]::IsNullOrWhiteSpace($Administrator)) { $Administrator = (Read-Host '请输入管理员姓名（中英文、数字，1–50 位）').Trim() } else { $Administrator = $Administrator.Trim() }
          if ($Administrator -notmatch '^[\p{L}\p{N}._ -]{1,50}$') { throw '管理员姓名只能包含中英文、数字、空格、点、下划线或连字符，长度 1–50。' }
          $cert = New-SelfSignedCertificate -Type Custom -Subject "CN=RGV Update $Administrator" -FriendlyName "RGV Update $Administrator" -CertStoreLocation 'Cert:\CurrentUser\My' -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyExportPolicy NonExportable -KeyUsage DigitalSignature -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.2','2.5.29.19={critical}{text}ca=0' -NotAfter (Get-Date).AddYears(1)
          $sha = [Security.Cryptography.SHA256]::Create()
          try { $fp = [BitConverter]::ToString($sha.ComputeHash($cert.RawData)).Replace('-', '') } finally { $sha.Dispose() }
          $outFile = Join-Path $PSScriptRoot 'client-fingerprint.txt'
          [IO.File]::WriteAllText($outFile, ($fp + [Environment]::NewLine), [Text.UTF8Encoding]::new($true))
          Write-Host ''
          Write-Host "管理员姓名：$Administrator" -ForegroundColor Green
          Write-Host '客户端证书 SHA-256 指纹（复制下面这一整行）：' -ForegroundColor Green
          Write-Host $fp -ForegroundColor White
          Write-Host ''
          $ips = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object -ExpandProperty IPAddress -Unique)
          if ($ips.Count) { Write-Host ("本机私网 IPv4 地址（填到引导页的【笔记本固定 IP】）：" + ($ips -join '、')) -ForegroundColor Cyan }
          Write-Host ("指纹已同时保存到文件：" + $outFile)
          Write-Host '注意：证书私钥不可导出，请始终以同一 Windows 用户打开升级中心网页。' -ForegroundColor Yellow
          Write-Host '回到网页粘贴上面的指纹，下一步生成一键部署包即可。'
          try { Read-Host '按 Enter 关闭窗口' } catch {}
          exit 0
        } catch {
          Write-Host "生成失败：$($_.Exception.Message)" -ForegroundColor Red
          try { Read-Host '按 Enter 关闭窗口' } catch {}
          exit 1
        }
        """ + "\n";

    private const string LaptopReadme = """
        RGV 笔记本管理员证书生成工具（无需下载完整安装包）

        1. 在“管理笔记本”上把这两个文件解压到同一个本地文件夹（不要在压缩软件预览窗口里直接双击）。
        2. 双击 generate-client-cert.cmd，输入管理员姓名。
        3. 记下屏幕上的 64 位 SHA-256 指纹，或直接打开同目录的 client-fingerprint.txt 复制。
        4. 回到平台「公共设置 → 平台设置 → 系统升级」的引导页粘贴指纹，继续下一步。

        说明：
        - 私钥保存在当前 Windows 用户证书库，不可导出，也不需要复制到工程电脑。
        - 必须使用生成证书时的同一个 Windows 用户登录系统并打开升级中心的 HTTPS 地址 。
        - 证书有效期 1 年，到期前重新生成并把新指纹告诉工程电脑管理员更新授权。

        """ + "\n";

    private const string ServerCmd =
        "@echo off\r\n" +
        "setlocal\r\n" +
        "chcp 65001 >nul 2>&1\r\n" +
        "set \"RGPS=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"\r\n" +
        "if not exist \"%RGPS%\" exit /b 1\r\n" +
        "cd /d \"%~dp0\"\r\n" +
        "\"%RGPS%\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0setup-remote-upgrade.ps1\"\r\n" +
        "if errorlevel 1 pause\r\n" +
        "exit /b 0\r\n";

    private const string ServerPs1 = """
        #requires -Version 5.1
        [CmdletBinding()]
        param([switch]$Elevated)
        $ErrorActionPreference = 'Stop'
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

        $serverAddress = '__SERVER_ADDRESS__'
        $clientAddress = '__CLIENT_ADDRESS__'
        $administrator = '__ADMINISTRATOR__'
        $fingerprint = '__CLIENT_SHA256__'
        $httpsPort = __HTTPS_PORT__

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
          $valid = $rule.Direction -eq 'Inbound' -and $rule.Action -eq 'Allow' -and $profiles -contains 'Private' -and $profiles -contains 'Domain' -and $portFilter.Protocol -eq 'TCP' -and @($portFilter.LocalPort) -contains [string]$Port -and @($addressFilter.RemoteAddress) -contains 'LocalSubnet' -and [string]::Equals($programFilter.Program, $Program, [StringComparison]::OrdinalIgnoreCase)
          if (!$valid) { throw "防火墙规则 $Name 已存在但内容不匹配。请先在 Windows 防火墙中核对该规则。" }
          return $true
        }
        function Ensure-CollectorFirewallRule([string]$Name, [string]$Program, [int]$Port) {
          if (Test-CollectorFirewallRule -Name $Name -Program $Program -Port $Port) { return }
          New-NetFirewallRule -Name $Name -DisplayName "$Name (Private and Domain networks, local subnet only)" -Direction Inbound -Action Allow -Enabled True -Profile Domain,Private -Program $Program -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet | Out-Null
        }
        function Set-PrivateDeploymentAcl([string]$Path) {
          $acl = New-Object Security.AccessControl.DirectorySecurity
          $acl.SetAccessRuleProtection($true, $false)
          $inh = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
          $prop = [Security.AccessControl.PropagationFlags]::None
          foreach ($sid in @('S-1-5-18','S-1-5-32-544')) {
            $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)), 'FullControl', $inh, $prop, 'Allow')))
          }
          $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier('S-1-5-11')), 'ReadAndExecute', $inh, $prop, 'Allow')))
          $acl.SetOwner((New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')))
          Set-Acl -LiteralPath $Path -AclObject $acl
          foreach ($child in (Get-ChildItem -LiteralPath $Path -Force -Recurse -ErrorAction Stop)) {
            $c = if ($child.PSIsContainer) { New-Object Security.AccessControl.DirectorySecurity } else { New-Object Security.AccessControl.FileSecurity }
            $c.SetAccessRuleProtection($false, $false)
            Set-Acl -LiteralPath $child.FullName -AclObject $c
          }
        }

        try {
          $root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
          if ($root.StartsWith('\\')) { throw '请把脚本放到工程电脑本机固定目录运行。' }
          $configPath = Join-Path $root 'config\service.json'
          $collectorInstaller = Join-Path $root 'offline-service.ps1'
          $centerDir = Join-Path $root 'update-center'
          $centerInstaller = Join-Path $centerDir 'update-center.ps1'
          $centerExe = Join-Path $centerDir 'RgvUpdateService.exe'
          $collectorExe = Join-Path $root 'RgvCollector.exe'
          if (!(Test-Path -LiteralPath $configPath -PathType Leaf) -or !(Test-Path -LiteralPath $collectorInstaller -PathType Leaf) -or !(Test-Path -LiteralPath $centerInstaller -PathType Leaf) -or !(Test-Path -LiteralPath $centerExe -PathType Leaf) -or !(Test-Path -LiteralPath $collectorExe -PathType Leaf)) {
            throw "当前文件夹不是完整的 RGV 发行目录（缺少 RgvCollector.exe、offline-service.ps1 或 update-center 文件）。请先解压完整发行 ZIP，再把 setup-remote-upgrade.cmd / .ps1 复制进去重试。"
          }

          $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
          if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
            if ($Elevated) { throw '请接受 UAC 提权后继续部署；未获得管理员权限。' }
            $command = "& '" + $PSCommandPath.Replace("'", "''") + "' -Elevated"
            $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
            $child = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Verb RunAs -Wait -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded"
            if ($null -eq $child) { throw '没有返回管理员安装进程。' }
            exit $child.ExitCode
          }

          Write-Host ''
          Write-Host 'RGV 远程升级 · 一键自动部署（参数已预填）' -ForegroundColor Cyan
          Write-Host "工程电脑：$serverAddress · 笔记本：$clientAddress · 管理员：$administrator"

          if (!(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $serverAddress -ErrorAction SilentlyContinue)) { throw "工程电脑 IP $serverAddress 当前不在本机网卡上，请检查网线/Wi-Fi 后重试。" }

          Set-PrivateDeploymentAcl $root
          Write-Host '目录写权限已安全锁定（仅管理员和 SYSTEM 可写）。'

          $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
          $serviceName = if ($cfg.serviceName) { [string]$cfg.serviceName } else { 'RgvCollector' }
          $centerName = $serviceName + '.Updates'
          $centerImage = Get-RegisteredImage $centerName
          $collectorImage = Get-RegisteredImage $serviceName

          if (!$centerImage) {
            foreach ($p in @(Get-Process -Name RgvCollector -ErrorAction SilentlyContinue)) {
              if ($p.Path -and [string]::Equals($p.Path, $collectorExe, [StringComparison]::OrdinalIgnoreCase)) { continue }
              $ev = $null
              if ([Threading.EventWaitHandle]::TryOpenExisting("Local\RgvCollector.Stop.$($p.Id)", [ref]$ev)) {
                [void]$ev.Set(); $ev.Dispose()
                if ($p.WaitForExit(45000)) { continue }
              }
              if (!$p.HasExited) { $p.Kill(); $p.WaitForExit(15000) | Out-Null }
            }
          }

          $tcpPort = [int]$cfg.tcp.port
          $webPort = [int]$cfg.web.port
          if ($tcpPort -lt 1 -or $tcpPort -gt 65535 -or $webPort -lt 1 -or $webPort -gt 65535) { throw 'config\service.json 端口无效。' }
          $changed = $cfg.tcp.listenAddress -ne '0.0.0.0' -or $cfg.web.listenAddress -ne '127.0.0.1' -or !$cfg.web.allowLan
          if ($changed) {
            $backup = $configPath + '.before-remote-setup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.bak'
            Copy-Item -LiteralPath $configPath -Destination $backup
            $cfg.tcp.listenAddress = '0.0.0.0'
            $cfg.web.listenAddress = '127.0.0.1'
            $cfg.web.allowLan = $true
            [IO.File]::WriteAllText($configPath, ($cfg | ConvertTo-Json -Depth 50), [Text.UTF8Encoding]::new($false))
          }

          if (!$collectorImage) {
            & $collectorInstaller -Action Install
            if (!$?) { throw '采集 Windows 服务安装失败。' }
            Write-Host '采集 Windows 服务已注册启动。'
          } else {
            if ($collectorImage -ine $collectorExe) { throw "Windows 服务 $serviceName 指向其他目录（$collectorImage）。请改用原部署目录的完整包再运行。" }
            $collectorService = Get-Service -Name $serviceName
            if ($changed -and $collectorService.Status -eq 'Running') { Restart-Service -Name $serviceName -Force }
            elseif ($collectorService.Status -ne 'Running') { Start-Service -Name $serviceName }
            Write-Host '采集 Windows 服务运行中。'
          }

          Ensure-CollectorFirewallRule -Name ($serviceName + '.CollectorTCP') -Program $collectorExe -Port $tcpPort
          Ensure-CollectorFirewallRule -Name ($serviceName + '.Web') -Program $collectorExe -Port $webPort

          $settingsPath = Join-Path $centerDir 'settings.json'
          $serverCer = Join-Path $centerDir 'server.cer'
          if ($centerImage) {
            if ($centerImage -ine $centerExe) { throw "Windows 服务 $centerName 已指向其他目录。" }
            if ((Get-Service -Name $centerName).Status -ne 'Running') { Start-Service -Name $centerName }
            Write-Host '升级中心服务已在运行，无需重复注册。'
          } else {
            if (Test-Path -LiteralPath $settingsPath -PathType Leaf) {
              $saved = Get-Content -LiteralPath $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
              $savedFp = $saved.administrators.PSObject.Properties[$administrator].Value
              if ($saved.listenAddress -ne $serverAddress -or [int]$saved.port -ne $httpsPort -or $savedFp -ne $fingerprint -or $clientAddress -notin @($saved.allowedClients)) {
                throw "检测到已有的另一组升级中心设置（$settingsPath）。未覆盖原设置，请先核对备份后再重试。"
              }
              & $centerInstaller -Action Install -OpenFirewall
            } else {
              $extra = @{}
              if (Test-Path -LiteralPath $serverCer -PathType Leaf) { $extra['ServerSha256'] = (Get-FileHash -LiteralPath $serverCer -Algorithm SHA256).Hash }
              & $centerInstaller -Action Install -ListenAddress $serverAddress -Port $httpsPort -ClientAddress $clientAddress -Administrator $administrator -ClientSha256 $fingerprint -OpenFirewall @extra
            }
            if (!$?) { throw '升级中心安装未完成，请按上方错误提示处理后再次双击本脚本。' }
          }

          $serverSha = (Get-FileHash -LiteralPath $serverCer -Algorithm SHA256).Hash
          $url = 'https://' + $serverAddress + ':' + $httpsPort + '/'
          Write-Host ''
          Write-Host '首次部署成功！接下来只需在笔记本完成最后一步：' -ForegroundColor Green
          Write-Host "1. 把 $serverCer 复制到笔记本。"
          Write-Host "2. 在笔记本核对指纹一致后运行：Import-Certificate -FilePath .\server.cer -CertStoreLocation Cert:\CurrentUser\Root"
          Write-Host "3. 在浏览器打开 $url 即可开始网页升级。"
          Write-Host "Server certificate SHA-256: $serverSha" -ForegroundColor White
          try { Read-Host '按 Enter 关闭安装窗口' } catch {}
          exit 0
        } catch {
          Write-Host ''
          Write-Host "部署未完成：$($_.Exception.Message)" -ForegroundColor Red
          Write-Host '已完成的步骤会保留，排除上述问题后可直接重新双击本脚本继续安装。'
          try { Read-Host '按 Enter 关闭窗口' } catch {}
          exit 1
        }
        """ + "\n";
}
