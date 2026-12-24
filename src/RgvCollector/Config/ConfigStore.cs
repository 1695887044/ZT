using System.Text.Json;
using RgvCollector.Protocols;

namespace RgvCollector.Config;

/// <summary>service.json 与 devices.json 的读写，写入时先落临时文件再替换，避免半写损坏配置。</summary>
public sealed partial class ConfigStore
{
    private readonly AppPaths _paths;
    private readonly object _lock = new();
    private volatile ServiceConfig _service;
    private volatile DeviceBindingDocument _bindings;
    private volatile DeviceIdentityDocument _identities;

    private readonly ConfigStore? _platform;
    public ConfigStore(AppPaths paths, ConfigStore? platform = null)
    {
        _paths = paths;
        _platform = platform;
        _service = platform?.Service ?? Load<ServiceConfig>(paths.ServiceConfigFile) ?? new ServiceConfig();
        if (platform == null)
        {
            NormalizeService(_service);
            if (!File.Exists(paths.ServiceConfigFile)) SaveService(_service);
        }

        _bindings = Load<DeviceBindingDocument>(paths.DevicesFile) ?? new DeviceBindingDocument();
        NormalizeBindings(_bindings);
        if (!File.Exists(paths.DevicesFile)) SaveBindings(_bindings.Devices);

        _identities = Load<DeviceIdentityDocument>(paths.DeviceIdentitiesFile) ?? new DeviceIdentityDocument();
        NormalizeIdentities(_identities);
        LoadProfiles();
        if (!File.Exists(paths.DeviceIdentitiesFile))
            WriteAtomic(paths.DeviceIdentitiesFile, JsonSerializer.Serialize(_identities, JsonDefaults.Options));
    }

    public ServiceConfig Service => _platform?.Service ?? _service;
    public IReadOnlyList<DeviceBinding> Bindings => _bindings.Devices;
    public IReadOnlyList<DeviceIdentity> Identities => _identities.Identities;

    public ServiceConfig SaveService(ServiceConfig cfg)
    {
        lock (_lock)
        {
            cfg.MonitorDisplay ??= new MonitorDisplayConfig();
            if (!cfg.MonitorDisplay.LampRulesSpecified || cfg.MonitorDisplay.LampRules == null)
                cfg.MonitorDisplay.LampRules = _service.MonitorDisplay.LampRules;
            NormalizeService(cfg);
            WriteAtomic(_paths.ServiceConfigFile, JsonSerializer.Serialize(cfg, JsonDefaults.Options));
            _service = cfg;
            return cfg;
        }
    }

    public List<DeviceBinding> SaveBindings(List<DeviceBinding> bindings)
    {
        lock (_lock)
        {
            var doc = new DeviceBindingDocument { Devices = bindings };
            var previous = _bindings.Devices.ToDictionary(b => b.Key, StringComparer.OrdinalIgnoreCase);
            NormalizeBindings(doc, previous);
            WriteAtomic(_paths.DevicesFile, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            _bindings = doc;
            return doc.Devices;
        }
    }

    public MonitorDisplayConfig SaveMonitorDisplay(List<MonitorDisplayItem>? items, List<MonitorLampRule>? lampRules = null)
    {
        lock (_lock)
        {
            _service.MonitorDisplay = new MonitorDisplayConfig
            {
                Configured = true,
                Items = NormalizeDisplayItems(items),
                LampRules = lampRules == null ? _service.MonitorDisplay.LampRules : NormalizeLampRules(lampRules)
            };
            WriteAtomic(_paths.ServiceConfigFile, JsonSerializer.Serialize(_service, JsonDefaults.Options));
            return _service.MonitorDisplay;
        }
    }

    public DeviceBinding? FindBinding(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return null;
        return _bindings.Devices.FirstOrDefault(b => string.Equals(b.Key, key, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>移除单台设备的绑定配置（手动剔除离线设备时使用），返回是否确有删除。</summary>
    public bool RemoveBinding(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return false;
        lock (_lock)
        {
            var doc = new DeviceBindingDocument { Devices = _bindings.Devices.ToList() };
            if (doc.Devices.RemoveAll(b => string.Equals(b.Key, key, StringComparison.OrdinalIgnoreCase)) == 0) return false;
            WriteAtomic(_paths.DevicesFile, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            _bindings = doc;
            return true;
        }
    }

    /// <summary>按 MAC 找到逻辑设备键（别名）；找不到返回空串。</summary>
    public string FindKeyByMac(string? mac)
    {
        var m = MacAddress.Normalize(mac);
        if (m.Length == 0) return "";
        return FindIdentityByMac(_identities, m)?.Key ?? Profiles.FirstOrDefault(p => p.Macs.Contains(m))?.DeviceKey ?? "";
    }

    /// <summary>按协议身份值（小车ID / 设备ID）找到逻辑设备键（别名）；找不到返回空串。</summary>
    public string FindKeyByAlias(string? alias)
    {
        var a = (alias ?? "").Trim();
        if (a.Length == 0) return "";
        return FindIdentityByAlias(_identities, a)?.Key ?? FindProfile(a)?.DeviceKey ?? "";
    }

    /// <summary>记录逻辑设备与网卡 MAC 的对应关系（同设备可多个 MAC；已被其他设备占用的 MAC 不抢）。</summary>
    public bool LearnMac(string key, string? mac)
    {
        var k = (key ?? "").Trim();
        var m = MacAddress.Normalize(mac);
        if (k.Length == 0 || m.Length == 0) return false;
        // 快路径：已经登记过（无论属于哪台）就不进锁、不写盘
        if (FindKeyByMac(m).Length != 0) return false;

        lock (_lock)
        {
            var doc = CloneIdentities(_identities.Identities);
            if (FindKeyByMac(m).Length != 0) return false;
            var identity = doc.Identities.FirstOrDefault(i => string.Equals(i.Key, k, StringComparison.OrdinalIgnoreCase));
            if (identity == null)
            {
                identity = new DeviceIdentity { Key = k };
                doc.Identities.Add(identity);
            }
            identity.Macs.Add(m);
            WriteAtomic(_paths.DeviceIdentitiesFile, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            _identities = doc;
            return true;
        }
    }

    /// <summary>记录逻辑设备在各协议下的身份值（小车ID / 设备ID）；已被其他设备占用的值不抢。</summary>
    public bool LearnAlias(string key, string? alias)
    {
        var k = (key ?? "").Trim();
        var a = (alias ?? "").Trim();
        if (k.Length == 0 || a.Length == 0) return false;
        if (string.Equals(k, a, StringComparison.OrdinalIgnoreCase)) return false;
        if (FindIdentityByAlias(_identities, a) != null) return false;

        lock (_lock)
        {
            var doc = CloneIdentities(_identities.Identities);
            if (FindKeyByAlias(a).Length != 0) return false;
            var identity = doc.Identities.FirstOrDefault(i => string.Equals(i.Key, k, StringComparison.OrdinalIgnoreCase));
            if (identity == null)
            {
                identity = new DeviceIdentity { Key = k };
                doc.Identities.Add(identity);
            }
            identity.Ids.Add(a);
            WriteAtomic(_paths.DeviceIdentitiesFile, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            _identities = doc;
            return true;
        }
    }

    private static DeviceIdentity? FindIdentityByMac(DeviceIdentityDocument doc, string mac)
        => doc.Identities.FirstOrDefault(i => i.Macs.Contains(mac, StringComparer.OrdinalIgnoreCase));

    private static DeviceIdentity? FindIdentityByAlias(DeviceIdentityDocument doc, string alias)
        => doc.Identities.FirstOrDefault(i =>
            string.Equals(i.Key, alias, StringComparison.OrdinalIgnoreCase) ||
            i.Ids.Contains(alias, StringComparer.OrdinalIgnoreCase));

    private static DeviceIdentityDocument CloneIdentities(IEnumerable<DeviceIdentity> source) => new()
    {
        Identities = source.Select(i => new DeviceIdentity
        {
            Key = i.Key,
            Macs = i.Macs.ToList(),
            Ids = i.Ids.ToList()
        }).ToList()
    };

    private static void NormalizeIdentities(DeviceIdentityDocument doc)
    {
        doc.Identities ??= new List<DeviceIdentity>();
        var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenMacs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var result = new List<DeviceIdentity>();
        foreach (var raw in doc.Identities)
        {
            if (raw == null) continue;
            var key = (raw.Key ?? "").Trim();
            if (key.Length == 0 || !seenKeys.Add(key)) continue;
            var identity = new DeviceIdentity { Key = key };
            foreach (var m in raw.Macs ?? new List<string>())
            {
                var n = MacAddress.Normalize(m);
                if (n.Length > 0 && seenMacs.Add(n)) identity.Macs.Add(n);
            }
            foreach (var id in raw.Ids ?? new List<string>())
            {
                var v = (id ?? "").Trim();
                if (v.Length == 0 || string.Equals(v, key, StringComparison.OrdinalIgnoreCase)) continue;
                if (seenIds.Add(v)) identity.Ids.Add(v);
            }
            seenIds.Add(key);
            result.Add(identity);
        }
        doc.Identities = result;
    }

    public string ResolveRawDir()
    {
        if (_platform != null) return Path.Combine(_paths.DataDir, "raw");
        var root = _service.Storage.RootDir;
        if (string.IsNullOrWhiteSpace(root)) root = "data";
        var dir = Path.IsPathRooted(root) ? root : Path.Combine(_paths.Home, root);
        return Path.Combine(Path.GetFullPath(dir), "raw");
    }

    private static T? Load<T>(string path) where T : class
    {
        try
        {
            if (!File.Exists(path)) return null;
            var text = File.ReadAllText(path);
            if (string.IsNullOrWhiteSpace(text)) return null;
            return JsonSerializer.Deserialize<T>(text, JsonDefaults.Options);
        }
        catch
        {
            return null;
        }
    }

    private static void WriteAtomic(string path, string content)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, content);
        File.Move(tmp, path, overwrite: true);
    }

    private static void NormalizeService(ServiceConfig c)
    {
        c.ServiceName = string.IsNullOrWhiteSpace(c.ServiceName) ? "RgvCollector" : c.ServiceName.Trim();
        c.IdentityMode = string.Equals(c.IdentityMode, "ip", StringComparison.OrdinalIgnoreCase) ? "ip" : "field";
        c.Tcp ??= new TcpConfig();
        if (string.IsNullOrWhiteSpace(c.Tcp.ListenAddress)) c.Tcp.ListenAddress = "0.0.0.0";
        if (c.Tcp.Port < 1 || c.Tcp.Port > 65535) c.Tcp.Port = 30000;
        c.Web ??= new WebConfig();
        if (c.Web.AllowLan || string.IsNullOrWhiteSpace(c.Web.ListenAddress)) c.Web.ListenAddress = "127.0.0.1";
        if (c.Web.Port < 1 || c.Web.Port > 65535) c.Web.Port = 30010;
        c.Storage ??= new StorageConfig();
        if (c.Storage.RetentionDays <= 0) c.Storage.RetentionDays = 7;
        if (c.Storage.MaxFileSizeMB <= 0) c.Storage.MaxFileSizeMB = 50;
        if (c.Storage.MaxStorageMBPerDevice < 0) c.Storage.MaxStorageMBPerDevice = 0;
        c.History ??= new HistoryConfig();
        if (c.History.MaxFramesPerDevice < 1) c.History.MaxFramesPerDevice = 500;
        if (c.History.MaxDays <= 0) c.History.MaxDays = 3;
        c.Telemetry ??= new TelemetryMapping();
        c.Telemetry.StatusField = TrimOr(c.Telemetry.StatusField, "小车状态");
        c.Telemetry.DirectionField = TrimOr(c.Telemetry.DirectionField, "运动方向");
        c.Telemetry.CurrentRfidField = TrimOr(c.Telemetry.CurrentRfidField, "当前RFID");
        c.Telemetry.TargetRfidField = TrimOr(c.Telemetry.TargetRfidField, "目的地RFID");
        c.Telemetry.SpeedField = TrimOr(c.Telemetry.SpeedField, "速度");
        c.Telemetry.WarningField = TrimOr(c.Telemetry.WarningField, "小车警告");
        c.Telemetry.ErrorField = TrimOr(c.Telemetry.ErrorField, "小车报错");
        c.Telemetry.TaskStatusField = TrimOr(c.Telemetry.TaskStatusField, "任务执行状态");
        c.MonitorDisplay ??= new MonitorDisplayConfig();
        if (!c.MonitorDisplay.Configured)
        {
            c.MonitorDisplay.Items = BuildDefaultDisplayItems(c.Telemetry);
            c.MonitorDisplay.Configured = true;
        }
        c.MonitorDisplay.Items = NormalizeDisplayItems(c.MonitorDisplay.Items);
        c.MonitorDisplay.LampRules = NormalizeLampRules(c.MonitorDisplay.LampRules);
        c.Xpico ??= new XpicoAccessConfig();
        c.Xpico.Username = TrimOr(c.Xpico.Username, "admin");
        c.Xpico.Password ??= "PASSWORD";
    }

    private const int MaxLampRules = 12;

    private static string? LampRuleError(MonitorLampRule? rule)
    {
        var condition = rule?.Condition?.Trim();
        if (string.IsNullOrEmpty(condition) || condition.Length > 500)
            return "条件不能为空且最多 500 个字符";
        var color = rule?.Color?.Trim();
        if (color == null || color.Length != 7 || color[0] != '#' || !color.Skip(1).All(char.IsAsciiHexDigit))
            return "颜色必须为 #RRGGBB 格式";
        return null;
    }

    internal static string? ValidateLampRules(List<MonitorLampRule>? rules)
    {
        if (rules == null) return null;
        if (rules.Count > MaxLampRules) return $"灯规则最多 {MaxLampRules} 条";
        for (int i = 0; i < rules.Count; i++)
        {
            var error = LampRuleError(rules[i]);
            if (error != null) return $"第 {i + 1} 条灯规则：{error}";
        }
        return null;
    }

    private static List<MonitorLampRule> NormalizeLampRules(List<MonitorLampRule>? rules)
    {
        var result = new List<MonitorLampRule>();
        if (rules == null) return result;
        foreach (var rule in rules)
        {
            if (LampRuleError(rule) != null) continue;
            result.Add(new MonitorLampRule
            {
                Condition = rule.Condition.Trim(),
                Color = rule.Color.Trim().ToUpperInvariant()
            });
            if (result.Count >= MaxLampRules) break;
        }
        return result;
    }

    private static List<MonitorDisplayItem> BuildDefaultDisplayItems(TelemetryMapping t)
    {
        var err = t.ErrorField;
        var warn = t.WarningField;
        return new List<MonitorDisplayItem>
        {
            FieldItem("md-direction", "运动方向", t.DirectionField),
            FieldItem("md-speed", "当前速度", t.SpeedField),
            FieldItem("md-rfid-current", "当前 RFID", t.CurrentRfidField),
            FieldItem("md-rfid-target", "目的地 RFID", t.TargetRfidField),
            FieldItem("md-task", "任务执行状态", t.TaskStatusField),
            new MonitorDisplayItem
            {
                Id = "md-alarm",
                Label = "告警 / 报错",
                SourceType = "expr",
                Expression = $"num(\"{EscapeExprString(err)}\") > 0 ? '设备报错' : (num(\"{EscapeExprString(warn)}\") > 0 ? '设备告警' : '正常')",
                Format = "auto",
                Rules = new List<MonitorAlertRule>
                {
                    new() { Condition = "value == '设备报错'", Level = "err", Text = "设备报错" },
                    new() { Condition = "value == '设备告警'", Level = "warn", Text = "设备告警" }
                }
            }
        };
    }

    private static MonitorDisplayItem FieldItem(string id, string label, string fieldName) => new()
    {
        Id = id,
        Label = label,
        SourceType = "field",
        FieldName = fieldName,
        Format = "auto"
    };

    private static string EscapeExprString(string s) => (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");

    private static List<MonitorDisplayItem> NormalizeDisplayItems(List<MonitorDisplayItem>? items)
    {
        var result = new List<MonitorDisplayItem>();
        if (items == null) return result;
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int seq = 0;
        foreach (var raw in items)
        {
            if (raw == null) continue;
            seq++;
            var item = new MonitorDisplayItem
            {
                Id = string.IsNullOrWhiteSpace(raw.Id) ? "md-" + Guid.NewGuid().ToString("N")[..8] : raw.Id.Trim(),
                Label = (raw.Label ?? "").Trim(),
                SourceType = string.Equals(raw.SourceType, "expr", StringComparison.OrdinalIgnoreCase) ? "expr" : "field",
                TemplateId = (raw.TemplateId ?? "").Trim(),
                FieldName = (raw.FieldName ?? "").Trim(),
                Expression = (raw.Expression ?? "").Trim(),
                Format = (raw.Format ?? "auto").Trim().ToLowerInvariant() switch
                {
                    "number" => "number",
                    "text" => "text",
                    "hex" => "hex",
                    _ => "auto"
                },
                Decimals = Math.Clamp(raw.Decimals, -1, 6),
                Unit = (raw.Unit ?? "").Trim(),
                Rules = new List<MonitorAlertRule>()
            };
            if (item.Id.Length > 64) item.Id = item.Id[..64];
            if (!seen.Add(item.Id))
            {
                var baseId = item.Id;
                int n = 2;
                while (!seen.Add($"{baseId}-{n}")) n++;
                item.Id = $"{baseId}-{n}";
            }
            if (item.Label.Length == 0) item.Label = "未命名属性";
            if (item.Label.Length > 40) item.Label = item.Label[..40];
            if (item.Expression.Length > 800) item.Expression = item.Expression[..800];
            if (item.Unit.Length > 16) item.Unit = item.Unit[..16];
            foreach (var r in raw.Rules ?? new List<MonitorAlertRule>())
            {
                if (r == null || string.IsNullOrWhiteSpace(r.Condition)) continue;
                var cond = r.Condition.Trim();
                if (cond.Length > 500) cond = cond[..500];
                var text = (r.Text ?? "").Trim();
                if (text.Length > 60) text = text[..60];
                var level = (r.Level ?? "warn").Trim().ToLowerInvariant() switch
                {
                    "ok" => "ok",
                    "err" => "err",
                    _ => "warn"
                };
                item.Rules.Add(new MonitorAlertRule { Condition = cond, Level = level, Text = text });
                if (item.Rules.Count >= 6) break;
            }
            result.Add(item);
            if (result.Count >= 24) break;
        }
        return result;
    }

    private static string TrimOr(string? value, string fallback)
    {
        var trimmed = (value ?? "").Trim();
        return trimmed.Length > 0 ? trimmed : fallback;
    }

    private static void NormalizeBindings(DeviceBindingDocument doc, IReadOnlyDictionary<string, DeviceBinding>? previous = null)
    {
        doc.Devices ??= new List<DeviceBinding>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int i = doc.Devices.Count - 1; i >= 0; i--)
        {
            var b = doc.Devices[i];
            if (b == null || string.IsNullOrWhiteSpace(b.Key) || !seen.Add(b.Key.Trim()))
            {
                doc.Devices.RemoveAt(i);
                continue;
            }
            b.Key = b.Key.Trim();
            b.Name = (b.Name ?? "").Trim();
            b.ProtocolId = (b.ProtocolId ?? "").Trim();
            b.IdentityMode = string.Equals(b.IdentityMode, "ip", StringComparison.OrdinalIgnoreCase) ? "ip"
                : string.Equals(b.IdentityMode, "field", StringComparison.OrdinalIgnoreCase) ? "field" : "";
            b.IdentityField = (b.IdentityField ?? "").Trim();
            b.Telemetry ??= new TelemetryOverride();
            b.Telemetry.StatusField = (b.Telemetry.StatusField ?? "").Trim();
            b.Telemetry.DirectionField = (b.Telemetry.DirectionField ?? "").Trim();
            b.Telemetry.CurrentRfidField = (b.Telemetry.CurrentRfidField ?? "").Trim();
            b.Telemetry.TargetRfidField = (b.Telemetry.TargetRfidField ?? "").Trim();
            b.Telemetry.SpeedField = (b.Telemetry.SpeedField ?? "").Trim();
            b.Telemetry.WarningField = (b.Telemetry.WarningField ?? "").Trim();
            b.Telemetry.ErrorField = (b.Telemetry.ErrorField ?? "").Trim();
            b.Telemetry.TaskStatusField = (b.Telemetry.TaskStatusField ?? "").Trim();
            b.MonitorDisplay ??= new MonitorDisplayOverride();
            b.MonitorDisplay.Items = NormalizeDisplayItems(b.MonitorDisplay.Items);
            if (!b.MonitorDisplay.LampRulesSpecified && previous != null && previous.TryGetValue(b.Key, out var old))
                b.MonitorDisplay.LampRules = old.MonitorDisplay.LampRules;
            if (b.MonitorDisplay.LampRules != null)
                b.MonitorDisplay.LampRules = NormalizeLampRules(b.MonitorDisplay.LampRules);
        }
    }
}
