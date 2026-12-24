using System.Collections.Concurrent;
using System.Globalization;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using RgvCollector.Config;
using RgvCollector.Devices;
using RgvCollector.Realtime;

namespace RgvCollector.Plc;

internal static class PlcRegistration
{
    public static void AddPlcMonitoring(this IServiceCollection services, params Assembly[] assemblies)
    {
        foreach (var assembly in assemblies.Append(typeof(IDeviceProtocol).Assembly).Distinct())
        foreach (var type in assembly.DefinedTypes.Where(t => t.IsClass && !t.IsAbstract && !t.ContainsGenericParameters
                     && typeof(IDeviceProtocol).IsAssignableFrom(t)))
            services.AddSingleton(typeof(IDeviceProtocol), type);

    }
}

public sealed partial class PlcMonitor(AppPaths paths, ConfigStore config, RealtimeHub hub,
    IEnumerable<IDeviceProtocol> protocols, ILogger<PlcMonitor> logger) : IHostedService
{
    private readonly Dictionary<string, IDeviceProtocol> _protocols = protocols.ToDictionary(p => p.Id, StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, DeviceSnapshot> _devices = new(StringComparer.OrdinalIgnoreCase);
    private static readonly JsonSerializerOptions Settings = new(JsonDefaults.Options)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectNullableAnnotations = true
    };
    public bool Enabled { get; private set; }
    public string? ConfigError { get; private set; }
    public IEnumerable<DeviceSnapshot> Devices => _devices.Values;
    public DeviceSnapshot? Find(string key) => _devices.GetValueOrDefault(key);
    public static bool IsPlc(string key) => key.StartsWith("plc:", StringComparison.OrdinalIgnoreCase);
    public object Status => new
    {
        Enabled, ConfigError, count = _devices.Count, online = _devices.Values.Count(d => d.Online),
        protocols = _protocols.Values.Select(p => new { p.Id, p.DisplayName })
    };

    private sealed record Worker(string Definition, CancellationTokenSource Cancellation, Task Task);
    private readonly Dictionary<string, Worker> _workers = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _changes = new(1);
    private bool _stopping;

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            var doc = ReadFile(FilePath).Config;
            ValidateIds(doc.Sources);
            await ApplyAsync(doc);
        }
        catch (Exception ex)
        {
            ConfigError = ex.Message;
            logger.LogError(ex, "无法加载 config/plc.json，PLC 采集已停用");
        }
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        await _changes.WaitAsync(cancellationToken);
        try
        {
            _stopping = true;
            await ApplyAsync(new(false, []));
        }
        finally { _changes.Release(); }
    }

    // 同一 ID 的旧连接释放完毕才启动新连接。未变的 Worker 保留原采样和连接。
    private async Task ApplyAsync(PlcConfig doc)
    {
        var next = doc.Sources.Where(s => doc.Enabled && s.Enabled)
            .ToDictionary(s => s.Id, s => (Source: s, Definition: RevisionOf(s)));
        var retiring = _workers.Where(pair => !next.TryGetValue(pair.Key, out var n) || n.Definition != pair.Value.Definition).ToArray();
        foreach (var (_, worker) in retiring) worker.Cancellation.Cancel();
        await Task.WhenAll(retiring.Select(p => p.Value.Task));
        foreach (var (id, worker) in retiring)
        {
            worker.Cancellation.Dispose();
            _workers.Remove(id);
            var key = "plc:" + id;
            _devices.TryRemove(key, out _);
            // 与设备快照共用合并队列，覆盖最后一条旧快照，不清除监控绑定。
            hub.BroadcastLatest("device:" + key, JsonSerializer.Serialize(new { type = "plc-removed", deviceKey = key }));
        }
        foreach (var (id, n) in next)
        {
            if (_workers.ContainsKey(id)) continue;
            var cts = new CancellationTokenSource();
            _workers.Add(id, new(n.Definition, cts, MonitorAsync(n.Source, n.Definition, cts.Token)));
        }
        Enabled = doc.Enabled;
        ConfigError = null;
    }

    private async Task MonitorAsync(DeviceSource source, string revision, CancellationToken ct)
    {
        var key = "plc:" + source.Id;
        var protocolId = source.Protocol ?? "";
        var protocol = _protocols.GetValueOrDefault(protocolId);
        var ip = source.Options.ValueKind == JsonValueKind.Object && source.Options.TryGetProperty("ip", out var address)
            && address.ValueKind == JsonValueKind.String ? address.GetString() : null;
        long? since = null;
        void Publish(bool connected, string state, string? error, PlcVariable[] points)
        {
            since = connected ? since ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() : null;
            var alias = config.FindBinding(key)?.Name;
            var device = new DeviceSnapshot
            {
                Key = key, Name = !string.IsNullOrWhiteSpace(alias) ? alias : source.Name ?? source.Id,
                ProtocolId = protocolId, ProtocolName = protocol?.DisplayName ?? protocolId,
                RemoteIp = ip ?? "", Connected = connected, ConnectedSince = since,
                Online = connected && points.Length > 0 && points.All(p => p.Quality == SampleQuality.Good),
                LastFrameAt = points.Max(p => p.UpdatedAt), Plc = new(state, error, points, revision)
            };
            _devices[key] = device;
            if (hub.ClientCount > 0)
                hub.BroadcastLatest("device:" + key, JsonSerializer.Serialize(new { type = "device", device }, JsonDefaults.Compact));
        }

        try
        {
            if (protocol == null) throw new InvalidDataException($"协议未配置或未注册（{protocolId}）");
            Validate(source);
            await foreach (var sample in protocol.ReadAsync(source, ct).WithCancellation(ct))
            {
                var values = sample.Variables.ToDictionary(v => v.Name, StringComparer.OrdinalIgnoreCase);
                var points = source.Variables.Select(def => Project(def, values.GetValueOrDefault(def.Name), sample.Connected)).ToArray();
                Publish(sample.Connected, sample.State, sample.Error, points);
            }
            if (!ct.IsCancellationRequested) throw new IOException("采集已结束");
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        catch (Exception ex)
        {
            logger.LogError(ex, "PLC 数据源 {Key} 启动或采集失败", key);
            Publish(false, "Error", ex.Message, []);
        }
    }

    private static void Validate(DeviceSource source)
    {
        if (source.IntervalMs is < 50 or > 60000) throw new InvalidDataException("采样周期应为 50～60000 ms");
        if (source.Variables is not { Length: > 0 }) throw new InvalidDataException("未配置变量");
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var v in source.Variables)
        {
            if (v == null || string.IsNullOrWhiteSpace(v.Name) || v.Name != v.Name.Trim() || !names.Add(v.Name))
                throw new InvalidDataException($"变量名为空、含首尾空格或重复（{v?.Name}）");
            if (string.IsNullOrWhiteSpace(v.Address) || string.IsNullOrWhiteSpace(v.Type))
                throw new InvalidDataException($"{v.Name} 缺少地址或类型");
            if (!double.IsFinite(v.Scale) || !double.IsFinite(v.Offset))
                throw new InvalidDataException($"{v.Name} 的倍率或偏移无效");
            if (v.Bits?.Any(b => b.Key is < 0 or > 63 || string.IsNullOrWhiteSpace(b.Value)) == true ||
                v.Bits?.Count > 0 && (v.Scale != 1 || v.Offset != 0))
                throw new InvalidDataException($"{v.Name} 的位定义无效，位号为 0～63，位域不支持缩放");
        }
    }

    private static PlcVariable Project(VariableDefinition def, VariableReading? sample, bool connected)
    {
        var quality = connected && sample?.UpdatedAt != null ? sample.Quality : SampleQuality.Bad;
        object? value = sample?.Value;
        if (value != null && (def.Scale != 1 || def.Offset != 0))
            value = Convert.ToDouble(value, CultureInfo.InvariantCulture) * def.Scale + def.Offset;
        // 浏览器无法精确表示所有 64 位整数。保留原文，尤其是 RFID 和位域。
        if (value is long or ulong) value = Convert.ToString(value, CultureInfo.InvariantCulture);
        if (value is null || value is float f && !float.IsFinite(f) || value is double d && !double.IsFinite(d))
        {
            value = null;
            quality = SampleQuality.Bad;
        }
        return new(def.Name, def.Address, def.Type, def.Unit, value, quality, sample?.UpdatedAt, def.Bits);
    }
}
