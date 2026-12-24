namespace RgvCollector.Xpico;

/// <summary>批量开网请求里的一台设备（一个 SoftAP 热点）。</summary>
public sealed class SoftApBatchDeviceRequest
{
    /// <summary>设备 SoftAP 的 SSID（扫描列表里选中的那个热点）。</summary>
    public string SoftApSsid { get; set; } = "";

    /// <summary>该 SoftAP 的密码；为空时沿用请求级的 <see cref="SoftApBatchJobRequest.SoftApPassphrase"/>。</summary>
    public string? SoftApPassphrase { get; set; }

    /// <summary>开网后 wlan0 的静态 IPv4（方式 B：起始 IP + 步长在页面预览、可逐台手改）。</summary>
    public string IpAddress { get; set; } = "";

    public int PrefixLength { get; set; } = 24;

    public string DefaultGateway { get; set; } = "";
}

/// <summary>写入每台设备 Tunnel Connect 的一个 Host（实例 1~4）。</summary>
public sealed class SoftApBatchHostRequest
{
    public int Instance { get; set; } = 1;
    public string Address { get; set; } = "";
    public int Port { get; set; } = 30000;
    public string Protocol { get; set; } = "TCP";
}

/// <summary>
/// 手动指定 WLAN 模式字段（自动识别不到时使用）：字段位置 + 切到 Station 后的目标值。
/// 填写依据是设备导出的配置 XML。
/// </summary>
public sealed class SoftApWlanModeRequest
{
    public string Group { get; set; } = "";
    public string? GroupInstance { get; set; }
    public string Item { get; set; } = "";
    public string? ItemInstance { get; set; }
    public string? ValueName { get; set; }
    public string TargetValue { get; set; } = "";
}

public sealed class SoftApBatchJobRequest
{
    public List<SoftApBatchDeviceRequest>? Devices { get; set; }
    public string TargetSsid { get; set; } = "";
    public string? TargetPassphrase { get; set; }
    public List<SoftApBatchHostRequest>? Hosts { get; set; }

    /// <summary>所有 SoftAP 共用的密码（单台可用 <see cref="SoftApBatchDeviceRequest.SoftApPassphrase"/> 覆盖）。</summary>
    public string? SoftApPassphrase { get; set; }

    public SoftApWlanModeRequest? WlanMode { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }

    /// <summary>任务结束后恢复本机原来的 Wi-Fi 连接（默认 true）。</summary>
    public bool RestoreWifi { get; set; } = true;

    /// <summary>全部处理完后在现场网用 UDP 30718 + HTTP 复核（默认 true）。</summary>
    public bool Verify { get; set; } = true;
}

public sealed class SoftApBatchStep
{
    public string Key { get; set; } = "";
    public string Title { get; set; } = "";
    /// <summary>pending / running / ok / fail / skip</summary>
    public string Status { get; set; } = "pending";
    public string? Detail { get; set; }
    public long? StartedAt { get; set; }
    public long? FinishedAt { get; set; }
}

public sealed class SoftApBatchDeviceState
{
    public string SoftApSsid { get; set; } = "";
    public string IpAddress { get; set; } = "";
    public int PrefixLength { get; set; } = 24;
    public string DefaultGateway { get; set; } = "";
    /// <summary>pending / joining / preparing / writing / done / failed / cancelled</summary>
    public string Stage { get; set; } = "pending";
    public bool? Success { get; set; }
    public string? Message { get; set; }
    public string? MacAddress { get; set; }
    public string? ProductType { get; set; }
    /// <summary>加入 SoftAP 后访问设备用的地址（通常是本机无线网卡的默认网关）。</summary>
    public string? DeviceAddress { get; set; }
    public string? WlanModeText { get; set; }
    public string? BackupFile { get; set; }
    /// <summary>现场网复核：UDP 30718 是否按 MAC 发现到、发现的地址、HTTP 读到的 SSID。</summary>
    public bool? Verified { get; set; }
    public string? VerifiedIp { get; set; }
    public string? VerifiedSsid { get; set; }
    public string? VerifyMessage { get; set; }
    public List<SoftApBatchStep> Steps { get; set; } = new();
    public long? StartedAt { get; set; }
    public long? FinishedAt { get; set; }
}

public sealed class SoftApBatchJobState
{
    public string Id { get; set; } = "";
    /// <summary>running / completed / cancelled / failed</summary>
    public string Status { get; set; } = "running";
    /// <summary>init / backup-wifi / processing / restoring / verifying / done</summary>
    public string Stage { get; set; } = "init";
    public string Message { get; set; } = "";
    public string? Error { get; set; }
    public string TargetSsid { get; set; } = "";
    public string? OriginalSsid { get; set; }
    public string? OriginalProfile { get; set; }
    public string? OriginalInterface { get; set; }
    public List<SoftApBatchDeviceState> Devices { get; set; } = new();
    public List<string> Log { get; set; } = new();
    public int OkCount { get; set; }
    public int FailCount { get; set; }
    public long StartedAt { get; set; }
    public long? FinishedAt { get; set; }
}
