using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Xml.Linq;

namespace RgvCollector.SystemInfo;

/// <summary>本机无线网卡当前的连接状态（<c>netsh wlan show interfaces</c> 解析结果）。</summary>
public sealed record WifiLinkState(
    bool Connected,
    string? Interface,
    string? Ssid,
    string? Profile,
    string? State,
    string? Output = null);

/// <summary>本机无线连接操作（加入/断开 SoftAP、增删临时配置档、读取当前连接与网关）。</summary>
public interface IWifiLinkService
{
    Task<WifiLinkState> GetStateAsync(CancellationToken ct = default);

    /// <summary>连接到指定 SSID（配置档必须已存在），并等待真正连上；超时或失败返回 false。</summary>
    Task<bool> ConnectAsync(string ssid, string profileName, int timeoutSeconds = 25, CancellationToken ct = default);

    Task DisconnectAsync(CancellationToken ct = default);

    /// <summary>写入临时配置档（WPA2-PSK/AES；密码为空时按开放网络写入），返回 (成功, netsh 输出)。</summary>
    Task<(bool Ok, string Output)> AddProfileAsync(string profileName, string ssid, string? passphrase, CancellationToken ct = default);

    Task DeleteProfileAsync(string profileName, CancellationToken ct = default);

    /// <summary>把配置档设为自动/手动连接（自动连接会把本机漫游回现场网络，批量期间应设为手动）。</summary>
    Task SetConnectionModeAsync(string profileName, bool auto, CancellationToken ct = default);

    Task<bool> ProfileExistsAsync(string profileName, CancellationToken ct = default);

    /// <summary>本机无线网卡当前的默认网关 IPv4（拿不到返回 null）。</summary>
    string? GetGatewayIPv4(string? interfaceName = null);
}

/// <summary>
/// 用 Windows 自带的 netsh 操作本机无线网卡。只操作「本机」的无线连接（加入 xPico SoftAP、恢复现场网络），
/// 不向任何设备下发配置；输出统一走 UTF-8，避免中文 SSID 乱码。
/// </summary>
public sealed class WifiLinkService : IWifiLinkService
{
    private readonly string? _workDir;

    public WifiLinkService() { }

    /// <param name="workDir">写入临时配置档 XML 的目录（服务运行目录下，避免服务账户对系统 TEMP 没有写权限）。</param>
    public WifiLinkService(string? workDir) { _workDir = workDir; }

    public async Task<WifiLinkState> GetStateAsync(CancellationToken ct = default)
    {
        var text = await RunNetshAsync("wlan show interfaces", ct).ConfigureAwait(false);
        return ParseState(text);
    }

    public async Task<bool> ConnectAsync(string ssid, string profileName, int timeoutSeconds = 25, CancellationToken ct = default)
    {
        await RunNetshAsync($"wlan connect name=\"{profileName}\" ssid=\"{ssid}\"", ct).ConfigureAwait(false);

        var deadline = DateTime.UtcNow.AddSeconds(Math.Max(3, timeoutSeconds));
        while (DateTime.UtcNow < deadline)
        {
            ct.ThrowIfCancellationRequested();
            await Task.Delay(500, ct).ConfigureAwait(false);
            var state = await GetStateAsync(ct).ConfigureAwait(false);
            if (state.Connected && string.Equals(state.Ssid, ssid, StringComparison.Ordinal))
                return true;
        }

        return false;
    }

    public async Task DisconnectAsync(CancellationToken ct = default)
    {
        await RunNetshAsync("wlan disconnect", ct).ConfigureAwait(false);
        var deadline = DateTime.UtcNow.AddSeconds(6);
        while (DateTime.UtcNow < deadline)
        {
            ct.ThrowIfCancellationRequested();
            await Task.Delay(400, ct).ConfigureAwait(false);
            var state = await GetStateAsync(ct).ConfigureAwait(false);
            if (!state.Connected) return;
        }
    }

    public async Task<(bool Ok, string Output)> AddProfileAsync(string profileName, string ssid, string? passphrase, CancellationToken ct = default)
    {
        var xml = BuildProfileXml(profileName, ssid, passphrase);
        var path = Path.Combine(ProfileDir(), $"rgv-wifi-{Guid.NewGuid():N}.xml");
        try
        {
            await File.WriteAllTextAsync(path, xml, new UTF8Encoding(false), ct).ConfigureAwait(false);
            var output = await RunNetshAsync($"wlan add profile filename=\"{path}\" user=current", ct).ConfigureAwait(false);
            // 以「配置档是否真的出现」为准，不依赖本地化的提示文字
            var exists = await ProfileExistsAsync(profileName, ct).ConfigureAwait(false);
            return (exists, output.Trim());
        }
        finally
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }
    }

    private string ProfileDir()
    {
        if (!string.IsNullOrWhiteSpace(_workDir))
        {
            try
            {
                var dir = Path.Combine(_workDir, "wifi-tmp");
                Directory.CreateDirectory(dir);
                return dir;
            }
            catch (Exception)
            {
                // 目录建不出来时退回系统 TEMP
            }
        }

        return Path.GetTempPath();
    }

    public async Task DeleteProfileAsync(string profileName, CancellationToken ct = default)
    {
        await RunNetshAsync($"wlan delete profile name=\"{profileName}\"", ct).ConfigureAwait(false);
    }

    public async Task SetConnectionModeAsync(string profileName, bool auto, CancellationToken ct = default)
    {
        var mode = auto ? "auto" : "manual";
        await RunNetshAsync($"wlan set profileparameter name=\"{profileName}\" connectionmode={mode}", ct).ConfigureAwait(false);
    }

    public async Task<bool> ProfileExistsAsync(string profileName, CancellationToken ct = default)
    {
        var text = await RunNetshAsync("wlan show profiles", ct).ConfigureAwait(false);
        return WifiScanner.ParseProfiles(text)
            .Any(p => string.Equals(p, profileName, StringComparison.OrdinalIgnoreCase));
    }

    public string? GetGatewayIPv4(string? interfaceName = null)
    {
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up) continue;
                if (nic.NetworkInterfaceType != NetworkInterfaceType.Wireless80211) continue;
                if (!string.IsNullOrWhiteSpace(interfaceName)
                    && !string.Equals(nic.Name, interfaceName, StringComparison.OrdinalIgnoreCase)
                    && !string.Equals(nic.Description, interfaceName, StringComparison.OrdinalIgnoreCase))
                    continue;

                var props = nic.GetIPProperties();
                var gateway = props.GatewayAddresses
                    .Select(g => g.Address)
                    .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !IsZero(a));
                if (gateway != null) return gateway.ToString();

                // 没有默认网关时（SoftAP 不带 DHCP 网关），退而取本网段里最可能作为设备的地址：
                // 不做猜测，只返回本机地址，由调用方决定是否改用 UDP 发现。
            }
        }
        catch (NetworkInformationException) { }
        return null;
    }

    private static bool IsZero(System.Net.IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return bytes.Length == 4 && bytes[0] == 0 && bytes[1] == 0 && bytes[2] == 0 && bytes[3] == 0;
    }

    /// <summary>解析 <c>netsh wlan show interfaces</c> 的第一块接口信息。</summary>
    public static WifiLinkState ParseState(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return new WifiLinkState(false, null, null, null, null, text);

        string? name = null, state = null, ssid = null, profile = null;
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r').Trim();
            var colon = line.IndexOf(':');
            if (colon <= 0) continue;
            var key = line[..colon].Trim();
            var value = line[(colon + 1)..].Trim();

            if (key.Equals("名称", StringComparison.OrdinalIgnoreCase) || key.Equals("Name", StringComparison.OrdinalIgnoreCase))
                name ??= value;
            else if (key.Equals("状态", StringComparison.OrdinalIgnoreCase) || key.Equals("State", StringComparison.OrdinalIgnoreCase))
                state ??= value;
            else if (key.Equals("SSID", StringComparison.OrdinalIgnoreCase))
                ssid ??= value;
            else if (key.Equals("配置文件", StringComparison.OrdinalIgnoreCase) || key.Equals("Profile", StringComparison.OrdinalIgnoreCase))
                profile ??= value;
        }

        var connected = state != null
                        && (state.Equals("已连接", StringComparison.OrdinalIgnoreCase) || state.Equals("connected", StringComparison.OrdinalIgnoreCase));
        return new WifiLinkState(connected, name, string.IsNullOrWhiteSpace(ssid) ? null : ssid,
            string.IsNullOrWhiteSpace(profile) ? null : profile, state, text);
    }

    /// <summary>生成 WPA2-PSK/AES 的 Windows 无线配置档 XML（密码为空时写开放网络）。</summary>
    public static string BuildProfileXml(string profileName, string ssid, string? passphrase)
    {
        XNamespace ns = "http://www.microsoft.com/networking/WLAN/profile/v1";
        var security = string.IsNullOrEmpty(passphrase)
            ? new XElement(ns + "security", new XElement(ns + "authEncryption",
                new XElement(ns + "authentication", "open"), new XElement(ns + "encryption", "none"), new XElement(ns + "useOneX", "false")))
            : new XElement(ns + "security",
                new XElement(ns + "authEncryption",
                    new XElement(ns + "authentication", "WPA2PSK"),
                    new XElement(ns + "encryption", "AES"),
                    new XElement(ns + "useOneX", "false")),
                new XElement(ns + "sharedKey",
                    new XElement(ns + "keyType", "passPhrase"),
                    new XElement(ns + "protected", "false"),
                    new XElement(ns + "keyMaterial", passphrase)));

        var doc = new XDocument(
            new XDeclaration("1.0", "UTF-8", null),
            new XElement(ns + "WLANProfile",
                new XElement(ns + "name", profileName),
                new XElement(ns + "SSIDConfig",
                    new XElement(ns + "SSID", new XElement(ns + "name", ssid))),
                new XElement(ns + "connectionType", "ESS"),
                new XElement(ns + "connectionMode", "manual"),
                new XElement(ns + "MSM", security)));
        return doc.Declaration + "\n" + doc;
    }

    private static async Task<string> RunNetshAsync(string arguments, CancellationToken ct)
    {
        if (!OperatingSystem.IsWindows())
            throw new InvalidOperationException("当前系统不是 Windows，无法操作本机无线网卡");

        var info = new ProcessStartInfo("cmd.exe")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        info.ArgumentList.Add("/c");
        // 先把控制台代码页切到 65001，netsh 才会输出 UTF-8，中文 SSID 不会变成乱码
        info.ArgumentList.Add("chcp 65001>nul & netsh " + arguments);

        using var process = Process.Start(info) ?? throw new InvalidOperationException("无法启动 netsh");
        var output = await process.StandardOutput.ReadToEndAsync(ct).ConfigureAwait(false);
        var error = await process.StandardError.ReadToEndAsync(ct).ConfigureAwait(false);
        await process.WaitForExitAsync(ct).ConfigureAwait(false);
        return output + (string.IsNullOrWhiteSpace(error) ? "" : "\n" + error);
    }
}
