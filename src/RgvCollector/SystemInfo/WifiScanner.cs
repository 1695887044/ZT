using System.Diagnostics;
using System.Text;

namespace RgvCollector.SystemInfo;

/// <summary>服务端无线网卡扫描到的网络（同一 SSID 只保留信号最强的一条）。</summary>
public sealed record WifiNetwork(
    string Ssid,
    string? Authentication,
    string? Cipher,
    int SignalPercent,
    string? RadioType,
    bool Saved = false);

/// <summary>服务端无线扫描结果。<see cref="Available"/> 为 false 表示本机没有可用的无线网卡。</summary>
public sealed record WifiScanResult(
    bool Available,
    string Message,
    IReadOnlyList<string> Interfaces,
    IReadOnlyList<WifiNetwork> Networks,
    string? Error = null);

/// <summary>
/// 用 Windows 自带的 netsh 扫描服务端本机的无线网卡。
/// 只读取本机无线适配器状态，不访问任何设备；输出统一转成 UTF-8，避免中文 SSID 乱码。
/// 网卡是否存在用 Get-NetAdapter 判断：Windows 11 上 netsh 需要「定位服务」权限，
/// 权限被拒时 netsh 不会列出接口名称，只有这样才不会把「有网卡但读不到」误报成「没有网卡」。
/// </summary>
public static class WifiScanner
{
    /// <summary>扫描服务端无线网卡与附近网络。</summary>
    public static async Task<WifiScanResult> ScanAsync(CancellationToken ct = default)
    {
        if (!OperatingSystem.IsWindows())
        {
            return new WifiScanResult(false, "当前系统不是 Windows，无法扫描服务端无线网卡",
                Array.Empty<string>(), Array.Empty<WifiNetwork>());
        }

        try
        {
            var adapters = await RunPowerShellAsync(
                "Get-NetAdapter -Physical | Where-Object { $_.PhysicalMediaType -eq 'Native 802.11' } | Select-Object -ExpandProperty Name",
                ct).ConfigureAwait(false);

            var interfaceText = await RunNetshAsync("wlan show interfaces", ct).ConfigureAwait(false);
            var interfaces = new List<string>();
            foreach (var name in ParseWirelessAdapters(adapters))
            {
                if (!interfaces.Contains(name, StringComparer.OrdinalIgnoreCase)) interfaces.Add(name);
            }
            foreach (var name in ParseInterfaces(interfaceText))
            {
                if (!interfaces.Contains(name, StringComparer.OrdinalIgnoreCase)) interfaces.Add(name);
            }

            var blocked = DetectBlocked(interfaceText);

            if (interfaces.Count == 0)
            {
                if (blocked != null)
                {
                    return new WifiScanResult(false, "Windows 拒绝了无线查询：" + blocked + "；请手动输入 SSID", 
                        Array.Empty<string>(), Array.Empty<WifiNetwork>(), blocked);
                }
                return new WifiScanResult(false, DescribeNoInterface(interfaceText),
                    Array.Empty<string>(), Array.Empty<WifiNetwork>());
            }

            var names = string.Join("/", interfaces);
            if (blocked != null)
            {
                // 扫描被拒时退一步：本机保存过的无线配置不需要定位权限，仍然可以作为候选
                var profileText = await RunNetshAsync("wlan show profiles", ct).ConfigureAwait(false);
                var saved = ParseProfiles(profileText)
                    .Select(ssid => new WifiNetwork(ssid, null, null, 0, null, true))
                    .ToList();
                var tail = saved.Count > 0
                    ? $"；下面是本机已保存的 {saved.Count} 个无线配置，也可以手动输入 SSID"
                    : "；请手动输入 SSID，或以管理员身份并开启「定位服务」后重试";
                return new WifiScanResult(true,
                    $"检测到无线网卡 {names}：{blocked}，暂时扫不到附近网络{tail}",
                    interfaces, saved, blocked);
            }

            var networkText = await RunNetshAsync("wlan show networks mode=bssid", ct).ConfigureAwait(false);
            blocked = DetectBlocked(networkText);
            if (blocked != null)
            {
                return new WifiScanResult(true,
                    $"检测到无线网卡 {names}，但{blocked}，暂时列不出附近网络；请手动输入 SSID",
                    interfaces, Array.Empty<WifiNetwork>(), blocked);
            }

            var networks = ParseNetworks(networkText);
            var message = networks.Count == 0
                ? $"无线网卡 {names} 没有扫描到可用网络（无线开关可能未打开，或附近没有可加入的网络）"
                : $"无线网卡 {names} 扫描到 {networks.Count} 个无线网络";
            return new WifiScanResult(true, message, interfaces, networks);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            return new WifiScanResult(false, "扫描无线网络失败：" + ex.Message,
                Array.Empty<string>(), Array.Empty<WifiNetwork>(), ex.Message);
        }
    }

    /// <summary>解析 Get-NetAdapter 的网卡名输出（每行一个名字，过滤掉 PowerShell 报错文本）。</summary>
    public static List<string> ParseWirelessAdapters(string text)
    {
        var names = new List<string>();
        if (string.IsNullOrWhiteSpace(text)) return names;

        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r').Trim();
            if (line.Length == 0 || line.Length > 80) continue;
            if (line.Contains("Get-NetAdapter", StringComparison.OrdinalIgnoreCase)) continue;
            if (line.Contains("Cannot", StringComparison.OrdinalIgnoreCase)) continue;
            if (line.Contains("无法", StringComparison.OrdinalIgnoreCase)) continue;
            if (names.Contains(line, StringComparer.OrdinalIgnoreCase)) continue;
            names.Add(line);
        }

        return names;
    }

    private static async Task<string> RunNetshAsync(string arguments, CancellationToken ct)
    {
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
        await process.WaitForExitAsync(ct).ConfigureAwait(false);
        return output;
    }

    private static async Task<string> RunPowerShellAsync(string command, CancellationToken ct)
    {
        var info = new ProcessStartInfo("powershell.exe")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        info.ArgumentList.Add("-NoProfile");
        info.ArgumentList.Add("-NonInteractive");
        info.ArgumentList.Add("-Command");
        // 输出编码固定成 UTF-8，避免网卡名（可能是中文）变成乱码
        info.ArgumentList.Add("[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + command);

        using var process = Process.Start(info) ?? throw new InvalidOperationException("无法启动 PowerShell");
        var output = await process.StandardOutput.ReadToEndAsync(ct).ConfigureAwait(false);
        await process.WaitForExitAsync(ct).ConfigureAwait(false);
        return output;
    }

    /// <summary>识别 Windows 拒绝查询无线信息的原因（定位服务权限、管理员权限、服务未启动）。</summary>
    private static string? DetectBlocked(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var lower = text.ToLowerInvariant();

        var location = lower.Contains("location permission") || lower.Contains("location services")
            || lower.Contains("定位") || lower.Contains("位置服务");
        var elevation = lower.Contains("requires elevation") || lower.Contains("run as administrator")
            || lower.Contains("error 5") || lower.Contains("错误 5");

        if (location && elevation) return "Windows 没有开启「定位服务」且当前进程不是管理员，netsh 无法读取无线信息";
        if (location) return "Windows 没有开启「定位服务」，netsh 无法读取无线信息";
        if (elevation) return "Windows 要求以管理员身份运行，netsh 无法读取无线信息";
        if (lower.Contains("wlansvc") || lower.Contains("wlan autoconfig") || lower.Contains("无线自动配置"))
            return "本机的 WLAN AutoConfig（wlansvc）服务未运行";
        return null;
    }

    /// <summary>解析 <c>netsh wlan show interfaces</c>，返回无线接口名称（没有则空列表）。</summary>
    public static List<string> ParseInterfaces(string text)
    {
        var names = new List<string>();
        if (string.IsNullOrWhiteSpace(text)) return names;

        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r').Trim();
            var separator = line.IndexOf(':');
            if (separator <= 0) continue;

            var key = line[..separator].Trim();
            if (!key.Equals("名称", StringComparison.OrdinalIgnoreCase)
                && !key.Equals("Name", StringComparison.OrdinalIgnoreCase)) continue;

            var value = line[(separator + 1)..].Trim();
            if (value.Length > 0 && !names.Contains(value, StringComparer.OrdinalIgnoreCase)) names.Add(value);
        }

        return names;
    }

    /// <summary>解析 <c>netsh wlan show networks mode=bssid</c>，按信号从强到弱、同一 SSID 去重。</summary>
    public static List<WifiNetwork> ParseNetworks(string text)
    {
        var best = new Dictionary<string, WifiNetwork>(StringComparer.Ordinal);

        if (string.IsNullOrWhiteSpace(text)) return new List<WifiNetwork>();

        string? ssid = null;
        string? auth = null;
        string? cipher = null;
        string? radio = null;
        var signal = -1;

        void Flush()
        {
            if (string.IsNullOrWhiteSpace(ssid)) return;
            var name = ssid.Trim();
            var network = new WifiNetwork(name, auth, cipher, signal < 0 ? 0 : signal, radio);
            if (!best.TryGetValue(name, out var existing) || network.SignalPercent > existing.SignalPercent)
                best[name] = network;
        }

        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r').Trim();
            if (line.Length == 0) continue;

            if (line.StartsWith("SSID ", StringComparison.OrdinalIgnoreCase))
            {
                var separator = line.IndexOf(':');
                if (separator < 0) continue;
                Flush();
                ssid = line[(separator + 1)..].Trim();
                auth = null;
                cipher = null;
                radio = null;
                signal = -1;
                continue;
            }

            if (ssid == null) continue;

            var colon = line.IndexOf(':');
            if (colon <= 0) continue;
            var key = line[..colon].Trim();
            var value = line[(colon + 1)..].Trim();

            if (key.Equals("身份验证", StringComparison.OrdinalIgnoreCase) || key.Equals("Authentication", StringComparison.OrdinalIgnoreCase))
                auth = value;
            else if (key.Equals("加密", StringComparison.OrdinalIgnoreCase) || key.Equals("Encryption", StringComparison.OrdinalIgnoreCase))
                cipher ??= value;
            else if (key.Equals("信号", StringComparison.OrdinalIgnoreCase) || key.Equals("Signal", StringComparison.OrdinalIgnoreCase))
            {
                var percent = value.TrimEnd('%', ' ');
                if (int.TryParse(percent, out var parsed) && parsed > signal) signal = parsed;
            }
            else if (key.Equals("无线电类型", StringComparison.OrdinalIgnoreCase) || key.Equals("Radio type", StringComparison.OrdinalIgnoreCase))
                radio ??= value;
        }

        Flush();

        return best.Values
            .OrderByDescending(n => n.SignalPercent)
            .ThenBy(n => n.Ssid, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    /// <summary>解析 <c>netsh wlan show profiles</c>，返回本机保存过的无线配置名（不需要定位权限）。</summary>
    public static List<string> ParseProfiles(string text)
    {
        var names = new List<string>();
        if (string.IsNullOrWhiteSpace(text)) return names;

        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r').Trim();
            var separator = line.IndexOf(':');
            if (separator <= 0) continue;

            var key = line[..separator].Trim();
            if (!key.Contains("Profile", StringComparison.OrdinalIgnoreCase)
                && !key.Contains("配置文件", StringComparison.OrdinalIgnoreCase)) continue;

            var value = line[(separator + 1)..].Trim();
            if (value.Length == 0 || value.StartsWith('<')) continue;
            if (!names.Contains(value, StringComparer.OrdinalIgnoreCase)) names.Add(value);
        }

        return names;
    }

    private static string DescribeNoInterface(string text)
    {
        var lower = (text ?? "").ToLowerInvariant();
        if (lower.Contains("wlansvc") || lower.Contains("wlan autoconfig") || lower.Contains("无线自动配置"))
            return "本机的 WLAN AutoConfig 服务未运行，无法扫描无线网络";
        if (lower.Contains("没有无线接口") || lower.Contains("no wireless interface") || lower.Contains("not available"))
            return "本机没有无线网卡（或无线网卡被禁用），请手动输入 SSID";
        return "本机没有可用的无线网卡，请手动输入 SSID";
    }
}
