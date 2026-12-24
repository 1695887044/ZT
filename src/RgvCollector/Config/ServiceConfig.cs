namespace RgvCollector.Config;

public sealed class ServiceConfig
{
    public string ServiceName { get; set; } = "RgvCollector";
    public string DefaultProtocolId { get; set; } = "proto_default";
    /// <summary>field：优先按协议中的设备标识字段解析小车ID，失败或未配置时退回远端IP；ip：始终使用远端IP。</summary>
    public string IdentityMode { get; set; } = "field";
    public TcpConfig Tcp { get; set; } = new();
    public WebConfig Web { get; set; } = new();
    public StorageConfig Storage { get; set; } = new();
    public HistoryConfig History { get; set; } = new();
    /// <summary>3D 车体与实时遥测卡片使用的协议字段名映射（全局默认，设备绑定可覆盖）。</summary>
    public TelemetryMapping Telemetry { get; set; } = new();
    /// <summary>设备监控画面可配置的展示属性列表（全局默认，设备绑定可覆盖）。</summary>
    public MonitorDisplayConfig MonitorDisplay { get; set; } = new();
    /// <summary>xPico 模块 Web 管理后台的登录凭据（默认 admin / PASSWORD），扫描、配置与一键登录共用。</summary>
    public XpicoAccessConfig Xpico { get; set; } = new();
}

/// <summary>xPico 模块管理后台凭据；在系统设置中修改后，扫描、配置下发与一键登录都使用这份凭据。</summary>
public sealed class XpicoAccessConfig
{
    public string Username { get; set; } = "admin";
    public string Password { get; set; } = "PASSWORD";
}

public sealed class MonitorDisplayConfig
{
    /// <summary>是否已初始化过；旧配置首次升级时自动写入默认展示属性。</summary>
    public bool Configured { get; set; }
    public List<MonitorDisplayItem> Items { get; set; } = new();

    private List<MonitorLampRule> _lampRules = new();
    internal bool LampRulesSpecified { get; private set; }
    /// <summary>按数组顺序匹配，首条命中生效。</summary>
    public List<MonitorLampRule> LampRules
    {
        get => _lampRules;
        set { _lampRules = value; LampRulesSpecified = true; }
    }
}

public sealed class MonitorDisplayOverride
{
    /// <summary>true 时使用 Items 覆盖全局默认；false 跟随全局。</summary>
    public bool Enabled { get; set; }
    public List<MonitorDisplayItem> Items { get; set; } = new();

    private List<MonitorLampRule>? _lampRules;
    // 旧客户端保存绑定时可能省略此字段，需与显式 null 区分。
    internal bool LampRulesSpecified { get; private set; }
    /// <summary>null 继承全局灯规则，空数组仅使用默认色。</summary>
    public List<MonitorLampRule>? LampRules
    {
        get => _lampRules;
        set { _lampRules = value; LampRulesSpecified = true; }
    }
}

public sealed class MonitorLampRule
{
    public string Condition { get; set; } = "";
    public string Color { get; set; } = "";
}

/// <summary>监控画面单个展示属性：可选直接引用协议字段或使用安全派生表达式，并配置格式化与告警高亮规则。</summary>
public sealed class MonitorDisplayItem
{
    public string Id { get; set; } = "";
    public string Label { get; set; } = "";
    /// <summary>field：协议字段；expr：派生表达式。</summary>
    public string SourceType { get; set; } = "field";
    /// <summary>来源帧模板 ID；留空表示任意帧自动查找。</summary>
    public string TemplateId { get; set; } = "";
    public string FieldName { get; set; } = "";
    public string Expression { get; set; } = "";
    /// <summary>auto：自动；number：数值；text：文本；hex：十六进制。</summary>
    public string Format { get; set; } = "auto";
    /// <summary>数值小数位，-1 表示自动。</summary>
    public int Decimals { get; set; } = -1;
    public string Unit { get; set; } = "";
    public List<MonitorAlertRule> Rules { get; set; } = new();
}

public sealed class MonitorAlertRule
{
    /// <summary>条件表达式，可引用 value 以及 num()/text()/bit() 等函数，如 value &gt; 80。</summary>
    public string Condition { get; set; } = "";
    /// <summary>ok：正常（绿）；warn：警告（黄）；err：错误（红）。</summary>
    public string Level { get; set; } = "warn";
    public string Text { get; set; } = "";
}

/// <summary>全局默认遥测字段映射：字段名对应协议解析出的字段名称。</summary>
public sealed class TelemetryMapping
{
    public string StatusField { get; set; } = "小车状态";
    public string DirectionField { get; set; } = "运动方向";
    public string CurrentRfidField { get; set; } = "当前RFID";
    public string TargetRfidField { get; set; } = "目的地RFID";
    public string SpeedField { get; set; } = "速度";
    public string WarningField { get; set; } = "小车警告";
    public string ErrorField { get; set; } = "小车报错";
    public string TaskStatusField { get; set; } = "任务执行状态";
}

/// <summary>设备级遥测字段映射覆盖：留空表示继承全局默认。</summary>
public sealed class TelemetryOverride
{
    public string StatusField { get; set; } = "";
    public string DirectionField { get; set; } = "";
    public string CurrentRfidField { get; set; } = "";
    public string TargetRfidField { get; set; } = "";
    public string SpeedField { get; set; } = "";
    public string WarningField { get; set; } = "";
    public string ErrorField { get; set; } = "";
    public string TaskStatusField { get; set; } = "";
}

public sealed class TcpConfig
{
    public string ListenAddress { get; set; } = "0.0.0.0";
    public int Port { get; set; } = 30000;
}

public sealed class WebConfig
{
    public string ListenAddress { get; set; } = "127.0.0.1";
    public int Port { get; set; } = 30010;
    // 启用后在本机入口之外监听启动时的私有 IPv4 地址。旧配置仍使用原有显式地址。
    public bool AllowLan { get; set; }
}

public sealed class StorageConfig
{
    /// <summary>原始报文根目录，相对于 Home；默认 data。</summary>
    public string RootDir { get; set; } = "data";
    public bool SegmentByHour { get; set; } = true;
    /// <summary>报文文件保留天数，支持小数（0.5 = 12 小时）。</summary>
    public double RetentionDays { get; set; } = 7;
    /// <summary>单个报文文件大小上限（MB），超过后滚动到下一个文件。</summary>
    public double MaxFileSizeMB { get; set; } = 50;
    /// <summary>每台设备报文总容量上限（MB），超过时从最旧文件开始覆盖删除；0 表示不限制。</summary>
    public double MaxStorageMBPerDevice { get; set; } = 512;
}

public sealed class HistoryConfig
{
    public bool Enabled { get; set; } = true;
    /// <summary>每台设备最多保留的帧条数。</summary>
    public int MaxFramesPerDevice { get; set; } = 500;
    /// <summary>帧记录最多保留天数。</summary>
    public double MaxDays { get; set; } = 3;
}

public sealed class DeviceBinding
{
    /// <summary>设备标识：小车ID字段解析值，或远端IP。</summary>
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>绑定的协议方案 ID，留空使用默认协议。</summary>
    public string ProtocolId { get; set; } = "";
    /// <summary>留空跟随全局；field / ip 可针对该设备覆盖识别方式。</summary>
    public string IdentityMode { get; set; } = "";
    /// <summary>可覆盖协议里配置的设备标识字段名。</summary>
    public string IdentityField { get; set; } = "";
    /// <summary>该设备的 3D 遥测字段映射覆盖，各字段留空则跟随全局默认。</summary>
    public TelemetryOverride Telemetry { get; set; } = new();
    /// <summary>该设备的监控展示属性覆盖；未启用时跟随全局默认。</summary>
    public MonitorDisplayOverride MonitorDisplay { get; set; } = new();
}

public sealed class DeviceBindingDocument
{
    public List<DeviceBinding> Devices { get; set; } = new();
}
