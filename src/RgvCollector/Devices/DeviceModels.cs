using RgvCollector.Protocols;
using RgvCollector.Plc;

namespace RgvCollector.Devices;

/// <summary>一次 TCP 连接的上下文：协议绑定、当前关联的设备标识与未识别字节计数。</summary>
public sealed class ConnectionContext
{
    public long Id { get; set; }
    public string RemoteIp { get; set; } = "";
    /// <summary>对端网卡 MAC（同网段由 ARP 解析，AA-BB-CC-DD-EE-FF；回环 / 跨网段为空）。</summary>
    public string Mac { get; set; } = "";
    public string ProtocolId { get; set; } = "";
    public string? DeviceKey { get; set; }
    public long ConnectedAt { get; set; }
    public long LastDataAt { get; set; }
    /// <summary>连接关闭时间；0 表示仍在连接中。</summary>
    public long ClosedAt { get; set; }
    public long TotalBytes { get; set; }
    public long UnmatchedBytes { get; set; }
}

/// <summary>
/// 连接快照：设备监控默认只看「解析出帧」的设备，勾选「显示未匹配连接」后才会列出
/// 有数据但没有任何帧匹配到模板的连接。
/// </summary>
public sealed class ConnectionSnapshot
{
    public long Id { get; set; }
    public string RemoteIp { get; set; } = "";
    public string Mac { get; set; } = "";
    public string ProtocolId { get; set; } = "";
    public string? DeviceKey { get; set; }
    public long ConnectedAt { get; set; }
    public long LastDataAt { get; set; }
    public long ClosedAt { get; set; }
    public bool Connected { get; set; }
    public long TotalBytes { get; set; }
    public long UnmatchedBytes { get; set; }
    /// <summary>从未解析出可识别的设备键（因此没有出现在设备监控里）。</summary>
    public bool Unknown { get; set; }
}

public sealed class DeviceSnapshot
{
    /// <summary>本次采集任务内 TCP 状态变更序号，重新连接时开启新的会话。</summary>
    public long StateVersion { get; set; }
    public long SessionVersion { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public ParsedFrame? LastFrame { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public PlcSnapshot? Plc { get; set; }
    public string Key { get; set; } = "";
    public string ProfileKey { get; set; } = "";
    public string Name { get; set; } = "";
    public string RemoteIp { get; set; } = "";
    /// <summary>当前（最后一次）连接的网卡 MAC，用于核对底层身份。</summary>
    public string Mac { get; set; } = "";
    /// <summary>身份归属异常提示（空 = 正常）：需要人工确认，不自动合并。</summary>
    public string IdentityConflict { get; set; } = "";
    public bool Connected { get; set; }
    public bool Online { get; set; }
    public long? ConnectedSince { get; set; }
    public long? LastFrameAt { get; set; }
    public long FrameCount { get; set; }
    public string ProtocolId { get; set; } = "";
    public string ProtocolName { get; set; } = "";
    public string BoundProtocolId { get; set; } = "";
    public string IdentityMode { get; set; } = "";
}

/// <summary>手动剔除设备的结果：运行态记录与绑定配置分别是否被删除。</summary>
public sealed class DeviceRemoveResult
{
    public string Key { get; set; } = "";
    public bool RuntimeRemoved { get; set; }
    public bool BindingRemoved { get; set; }
    public bool Removed => RuntimeRemoved || BindingRemoved;
}

public sealed class RuntimeInfo
{
    public string Version { get; set; } = typeof(RuntimeInfo).Assembly.GetName().Version!.ToString(3);
    public string MachineName { get; set; } = Environment.MachineName;
    public long StartedAt { get; set; }
    // 启动时的单调时钟读数（毫秒），不受系统时间校时影响
    public long StartedTick { get; set; }
    public long UptimeSeconds => Math.Max(0, (Environment.TickCount64 - StartedTick) / 1000);
    public string TcpAddress { get; set; } = "0.0.0.0";
    public int TcpPort { get; set; }
    /// <summary>启动时生效的 TCP 端口。</summary>
    public int TcpStartupPort { get; set; }
    /// <summary>兼容字段：已取消随机端口回退，固定为 0。</summary>
    public int TcpFallbackFrom { get; set; }
    public string WebAddress { get; set; } = "0.0.0.0";
    /// <summary>null 为单地址监听，空数组为已启用内网但启动时没有可用私网地址。</summary>
    public string[]? WebLanAddresses { get; init; }
    public int WebPort { get; set; }
    /// <summary>启动时生效的 Web 端口。</summary>
    public int WebStartupPort { get; set; }
    /// <summary>兼容字段：已取消随机端口回退，固定为 0。</summary>
    public int WebFallbackFrom { get; set; }
    public bool IsWindowsService { get; set; }
    public string ServiceName { get; set; } = "";
}
