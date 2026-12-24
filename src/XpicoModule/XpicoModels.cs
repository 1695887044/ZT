using System.Net;

namespace XpicoModule;

/// <summary>隧道工作模式：客户端（主动连接服务器）或服务端（本地监听端口）。</summary>
public enum XpicoTunnelMode
{
    Client,
    Server
}

public sealed class XpicoScanOptions
{
    /// <summary>最后一轮查询发出后等待应答的时长。</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(3);

    /// <summary>是否向广播地址发送查询。</summary>
    public bool Broadcast { get; set; } = true;

    /// <summary>额外直接查询的地址（单播，用于跨网段或防火墙拦截广播应答的场景）。</summary>
    public IReadOnlyList<IPAddress> Targets { get; set; } = Array.Empty<IPAddress>();

    /// <summary>广播轮数，UDP 可能丢包所以默认重复几轮。</summary>
    public int Rounds { get; set; } = 3;

    public TimeSpan RoundInterval { get; set; } = TimeSpan.FromMilliseconds(400);

    /// <summary>发现端口，xPico 默认 30718（0x77FE），测试/模拟器可改。</summary>
    public int Port { get; set; } = LantronixDiscoveryProtocol.Port;

    /// <summary>非致命错误回调（某个网卡发送失败等）。</summary>
    public Action<string>? Warning { get; set; }
}

public sealed record XpicoDeviceInfo(
    string IpAddress,
    string MacAddress,
    string? DeviceId,
    string? InterfaceName,
    bool InSameSubnet,
    byte[] RawReply,
    DateTimeOffset SeenAt);

public sealed class XpicoCredentials
{
    public string Username { get; set; } = "admin";
    public string Password { get; set; } = "PASSWORD";
}

/// <summary>需要下发给 xPico 240 的隧道参数。</summary>
public sealed class XpicoTunnelConfig
{
    public const string DefaultProtocol = "TCP";
    public static readonly string[] SupportedProtocols = ["TCP", "TCP AES", "TLS"];

    public XpicoTunnelMode Mode { get; set; } = XpicoTunnelMode.Client;

    /// <summary>客户端模式下小车要连接的服务器地址（IP 或主机名）。</summary>
    public string ServerHost { get; set; } = "";

    /// <summary>客户端模式下小车要连接的服务器端口，默认采集服务端口 30000。</summary>
    public int ServerPort { get; set; } = 30000;

    /// <summary>服务端模式下本地监听的端口，默认 20001。</summary>
    public int LocalPort { get; set; } = 20001;

    public string Protocol { get; set; } = DefaultProtocol;

    public void Validate()
    {
        var protocol = NormalizeProtocol(Protocol);
        if (!SupportedProtocols.Contains(protocol, StringComparer.OrdinalIgnoreCase))
            throw new ArgumentException($"不支持的协议：{Protocol}（可选：{string.Join(" / ", SupportedProtocols)}）", nameof(Protocol));

        if (Mode == XpicoTunnelMode.Client)
        {
            var host = (ServerHost ?? "").Trim();
            if (host.Length == 0) throw new ArgumentException("客户端模式必须填写服务器地址", nameof(ServerHost));
            if (host.Length > 50) throw new ArgumentException("服务器地址不能超过 50 个字符", nameof(ServerHost));
            if (ServerPort is < 1 or > 65535) throw new ArgumentException("服务器端口必须在 1~65535 之间", nameof(ServerPort));
        }
        else
        {
            if (LocalPort is < 1 or > 65535) throw new ArgumentException("本地监听端口必须在 1~65535 之间", nameof(LocalPort));
        }
    }

    public static string NormalizeProtocol(string? protocol)
        => string.IsNullOrWhiteSpace(protocol) ? DefaultProtocol : protocol.Trim().ToUpperInvariant();
}

/// <summary>从设备导出的 XML 中回读出来的隧道关键状态。</summary>
public sealed record XpicoTunnelState(
    string? LineProtocol,
    string? AcceptMode,
    string? AcceptLocalPort,
    string? AcceptProtocol,
    string? AcceptMultipleConnections,
    string? ConnectMode,
    string? ConnectHostAddress,
    string? ConnectHostPort,
    string? ConnectHostProtocol);

public sealed record XpicoConfigureResult(
    bool Success,
    string Message,
    XpicoTunnelMode Mode,
    string SubmittedXml,
    XpicoTunnelState? Readback = null,
    string? Error = null);

/// <summary>
/// 只改某个 Tunnel Connect Host 实例的结果：含回读的 Host 值、配置差异键，
/// 以及是否发现 Host 之外的配置项被改动。
/// </summary>
public sealed record XpicoHostConfigureResult(
    bool Success,
    string Message,
    int HostInstance,
    string Address,
    int Port,
    string Protocol,
    string SubmittedXml,
    IReadOnlyList<KeyValuePair<string, string>>? ReadbackHostValues = null,
    IReadOnlyList<string>? ChangedKeys = null,
    string? Error = null);

/// <summary>Tunnel Connect 中的一个 Host 实例（Values 保留导出时的全部 value，含 Initial Send / Local Port）。</summary>
public sealed record XpicoHostEntry(
    int Instance,
    string? Address,
    string? Port,
    string? Protocol,
    IReadOnlyList<KeyValuePair<string, string>> Values);

/// <summary>导出 XML 里原样抽出的一组「项 → 值」（配置组或状态组），用于只读展示。</summary>
public sealed record XpicoValueGroup(
    string Name,
    string? Instance,
    IReadOnlyList<KeyValuePair<string, string>> Values);

/// <summary>Tunnel 当前实际建立的一条连接（status 的 Tunnel Current Connection），HostInstance 未匹配上时为 0。</summary>
public sealed record XpicoTunnelLink(
    int HostInstance,
    string? RemoteAddress,
    string? RemotePort,
    string? LocalPort,
    string? Uptime,
    string? OctetsFromLine,
    string? OctetsFromNetwork);

/// <summary>设备导出的隧道配置快照（只读展示用）。</summary>
public sealed record XpicoDeviceConfigSnapshot(
    string? LineProtocol,
    string? LineState,
    string? LineBaudRate,
    string? AcceptMode,
    string? AcceptLocalPort,
    string? AcceptProtocol,
    string? AcceptMultipleConnections,
    string? ConnectMode,
    string? ConnectConnections,
    IReadOnlyList<XpicoHostEntry> Hosts)
{
    /// <summary>隧道之外的其它配置组（接口 / 无线 / 导入控制 / 打包与断开策略等），原样展示。</summary>
    public IReadOnlyList<XpicoValueGroup> Groups { get; init; } = Array.Empty<XpicoValueGroup>();
}

/// <summary>设备 /export/status 里能读到的型号与版本信息（缺项为 null）。</summary>
public sealed record XpicoDeviceStatusSnapshot(
    string? ProductType,
    string? ProductId,
    string? MacAddress,
    string? FirmwareVersion)
{
    public string? SerialNumber { get; init; }

    public string? Uptime { get; init; }

    /// <summary>Permanent Config：Saved 表示配置已落盘，重启不丢。</summary>
    public string? PermanentConfig { get; init; }

    public string? ConfigurationModified { get; init; }

    public string? LoginFailures { get; init; }

    public string? ClockTime { get; init; }

    public string? NtpLastUpdate { get; init; }

    public string? WlanSsid { get; init; }

    public string? WlanRssi { get; init; }

    public string? WlanSnr { get; init; }

    public string? InterfaceIp { get; init; }

    public string? TunnelAcceptState { get; init; }

    public string? TunnelConnectState { get; init; }

    /// <summary>状态组（Device / Clock / NTP / Interface / WLAN / Interface Counters / Line / File System 等），原样展示。</summary>
    public IReadOnlyList<XpicoValueGroup> Groups { get; init; } = Array.Empty<XpicoValueGroup>();

    /// <summary>Tunnel 1 当前建立的连接。</summary>
    public IReadOnlyList<XpicoTunnelLink> Links { get; init; } = Array.Empty<XpicoTunnelLink>();
}

public sealed record XpicoReadResult(
    bool Success,
    string Message,
    XpicoDeviceConfigSnapshot? Config,
    XpicoDeviceStatusSnapshot? Status,
    string? Error = null);

/// <summary>
/// 一次「网络参数下发」的目标值：接口（wlan0 / eth0）上的 DHCP / IP / 网关，
/// 以及可选的无线档位（SSID + 密码）。为 null 的字段表示保持设备原值。
/// </summary>
public sealed record XpicoNetworkTarget(
    string Interface,
    string? DhcpClient = null,
    string? IpAddress = null,
    string? DefaultGateway = null,
    string? Ssid = null,
    string? Passphrase = null);

/// <summary>网络参数下发结果：只写 Interface（与可选 WLAN Profile），并通过整份配置比对确认其它项未变。</summary>
public sealed record XpicoNetworkConfigureResult(
    bool Success,
    string Message,
    string Interface,
    string SubmittedXml,
    string? Ssid = null,
    IReadOnlyList<string>? ChangedKeys = null,
    IReadOnlyList<KeyValuePair<string, string>>? ReadbackInterfaceValues = null,
    string? Error = null);

/// <summary>「SoftAP 批量开网」一次写入的一个 Tunnel Connect Host（实例 1~4）。</summary>
public sealed record XpicoBatchHost(int Instance, string Address, int Port, string Protocol);

/// <summary>
/// 从设备导出配置里识别出的「WLAN 模式」字段（例如 组 WLAN / 项 Mode / 值 Station）。
/// <see cref="TargetValue"/> 是切到 Station（客户端）后该字段应取的值；与 <see cref="CurrentValue"/> 相同表示当前已是 Station。
/// </summary>
public sealed record XpicoWlanModeField(
    string Group,
    string GroupInstance,
    string Item,
    string ItemInstance,
    string ValueName,
    string CurrentValue,
    string TargetValue)
{
    public bool NeedsChange => !string.Equals(CurrentValue, TargetValue, StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// 「SoftAP 批量开网」一次写入设备的内容：wlan0 静态地址（或 DHCP）+ 目标无线档位 + 可选的 WLAN 模式切换 +
/// Line / Tunnel Accept / Tunnel Connect + Host 1~4。空字段表示保持设备原值。
/// </summary>
public sealed class XpicoBatchConfig
{
    public string DhcpClient { get; set; } = "Disabled";

    /// <summary>静态地址，形如 192.168.1.188/24。</summary>
    public string IpAddress { get; set; } = "";

    public string? DefaultGateway { get; set; }

    /// <summary>目标现场无线的 SSID（同时作为 WLAN Profile 的实例名）。</summary>
    public string Ssid { get; set; } = "";

    public string? Passphrase { get; set; }

    public IReadOnlyList<XpicoBatchHost> Hosts { get; set; } = Array.Empty<XpicoBatchHost>();

    /// <summary>true：Line Protocol=Tunnel、Tunnel Connect Mode=Always、Tunnel Accept Mode=Disable（客户端模式）。</summary>
    public bool TunnelClientMode { get; set; } = true;

    /// <summary>WLAN 模式切换字段；null 或 NeedsChange=false 时不写该组。</summary>
    public XpicoWlanModeField? WlanMode { get; set; }
}

/// <summary>批量开网写入结果。</summary>
public sealed record XpicoBatchConfigureResult(
    bool Success,
    string Message,
    string SubmittedXml,
    string? MacAddress = null,
    string? ProductType = null,
    bool Saved = false,
    bool ReadbackOk = false,
    bool Rebooted = false,
    IReadOnlyList<string>? ChangedKeys = null,
    string? Error = null);

/// <summary>批量开网前的只读准备结果：导出配置与状态、识别 WLAN 模式字段、列出 WLAN 相关配置项。</summary>
public sealed record XpicoBatchPrepareResult(
    bool Success,
    string Message,
    string? ConfigXml = null,
    string? MacAddress = null,
    string? ProductType = null,
    XpicoWlanModeField? WlanMode = null,
    IReadOnlyList<string>? WlanValues = null,
    string? Error = null);
