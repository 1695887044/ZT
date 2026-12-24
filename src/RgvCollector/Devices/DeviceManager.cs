using System.Text.Json;
using RgvCollector.Config;
using RgvCollector.Data;
using RgvCollector.Plc;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;

namespace RgvCollector.Devices;

/// <summary>
/// 设备注册与状态管理：自动发现连接设备、解析小车ID / 按IP识别、协议绑定切换、
/// 汇总最新帧并在解析后落盘、写 SQLite、通过 WebSocket 推送。
/// </summary>
public sealed class DeviceManager
{
    private sealed class DeviceRuntime
    {
        public string Key { get; set; } = "";
        public string ProfileKey { get; set; } = "";
        public string RemoteIp { get; set; } = "";
        public string Mac { get; set; } = "";
        public HashSet<long> Connections { get; } = new();
        public long? AnonymousOwner { get; set; }
        public long? ConnectedSince { get; set; }
        public long LastFrameAt { get; set; }
        public long FrameCount { get; set; }
        public long StateVersion { get; set; }
        public long SessionVersion { get; set; }
        public ParsedFrame? LatestFrame { get; set; }
        public Dictionary<(string Template, string Direction), ParsedFrame> Samples { get; } = new();
        public string ProtocolId { get; set; } = "";
        public bool Online { get; set; }
        /// <summary>身份归属异常提示（空 = 正常），由人工确认后再处理。</summary>
        public Dictionary<long, string> Conflicts { get; } = new();
        public string IdentityConflict => Conflicts.Values.FirstOrDefault() ?? "";
    }

    private readonly ConfigStore _config;
    private readonly ProtocolStore _protocols;
    private readonly FrameRepository _repo;
    private readonly RawFileService _raw;
    private readonly RealtimeHub _hub;
    private readonly PlcMonitor _plc;
    private readonly ILogger<DeviceManager> _logger;
    private readonly object _gate = new();
    private long _version;
    private readonly Dictionary<string, DeviceRuntime> _devices = new(StringComparer.OrdinalIgnoreCase);

    public DeviceManager(ConfigStore config, ProtocolStore protocols, FrameRepository repo,
        RawFileService raw, RealtimeHub hub, PlcMonitor plc, ILogger<DeviceManager> logger)
    {
        _config = config;
        _protocols = protocols;
        _repo = repo;
        _raw = raw;
        _hub = hub;
        _plc = plc;
        _logger = logger;
    }

    public List<DeviceSnapshot> GetSnapshots()
    {
        lock (_gate)
        {
            return _devices.Values
                .Select(BuildSnapshot)
                .Concat(_plc.Devices)
                .OrderBy(d => d.Key, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
    }

    // 在线 WebSocket 快照刻意省略报文。只读投影按模板取本会话最新一帧，避免上、下行互相覆盖。
    internal Dictionary<string, VehicleSample> VehicleSamples()
    {
        lock (_gate)
        {
            // 临时档案补录 MAC 后，旧的 IP 监控记录可能还在，新连接已经按档案键分组。
            return _devices.Values.GroupBy(rt => rt.ProfileKey, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(group => group.Key, group =>
                {
                    var rt = group.MaxBy(item => (item.Online, item.StateVersion))!;
                    var snapshot = BuildSnapshot(rt);
                    if (group.Count(item => item.Online) > 1)
                        snapshot.IdentityConflict = "同一档案对应多个在线设备，请复核。";
                    return new VehicleSample(snapshot, rt.Samples.Values.OrderByDescending(f => f.Timestamp).ToArray());
                }, StringComparer.OrdinalIgnoreCase);
        }
    }

    public DeviceSnapshot? GetSnapshot(string key)
    {
        if (PlcMonitor.IsPlc(key)) return _plc.Find(key);
        lock (_gate)
        {
            return _devices.TryGetValue(key, out var rt) ? BuildSnapshot(rt) : null;
        }
    }

    public void OnDisconnected(ConnectionContext conn, long nowMs)
    {
        var key = conn.DeviceKey;
        if (string.IsNullOrEmpty(key)) return;
        lock (_gate)
        {
            if (_devices.TryGetValue(key, out var rt) && rt.Connections.Remove(conn.Id))
            {
                if (rt.Connections.Count == 0)
                {
                    if (rt.Conflicts.Count == 0 && rt.LastFrameAt > 0 && _config.FindProfile(rt.ProfileKey) != null)
                        FlushObservation(rt);
                    rt.Online = false;
                    rt.ConnectedSince = null;
                }
                else rt.Conflicts.Remove(conn.Id);
                BroadcastDevice(rt);
            }
        }
    }

    /// <summary>
    /// 连接建立时已由 MAC 认出逻辑设备：立即标为在线，不必等第一帧解析成功。
    /// 协议不对、帧匹配不上也只是「在线但未匹配帧」，不会掉线、不会新建另一台设备。
    /// </summary>
    public void OnConnected(ConnectionContext conn, long nowMs)
    {
        var key = conn.DeviceKey;
        if (string.IsNullOrEmpty(key) || PlcMonitor.IsPlc(key)) return;
        lock (_gate)
        {
            if (!_devices.TryGetValue(key, out var rt))
            {
                rt = new DeviceRuntime { Key = key, ConnectedSince = nowMs };
                _devices[key] = rt;
            }
            StartSession(rt, key);
            rt.Connections.Add(conn.Id);
            if (rt.ConnectedSince == null) rt.ConnectedSince = nowMs;
            rt.RemoteIp = conn.RemoteIp;
            if (!string.IsNullOrEmpty(conn.Mac)) rt.Mac = conn.Mac;
            rt.Online = true;
            if (string.IsNullOrEmpty(rt.ProtocolId))
                rt.ProtocolId = _protocols.ResolveProfile(conn.ProtocolId, _config.Service.DefaultProtocolId).Id;
            BroadcastDevice(rt);
        }
    }

    private static void StartSession(DeviceRuntime rt, string profileKey)
    {
        if (rt.Online) return;
        rt.ProfileKey = profileKey;
        rt.AnonymousOwner = null;
        rt.Conflicts.Clear();
        rt.Mac = "";
        rt.LatestFrame = null;
        rt.Samples.Clear();
        rt.LastFrameAt = 0;
    }

    private void FlushObservation(DeviceRuntime rt)
    {
        try { _config.ObserveDevice(rt.ProfileKey, rt.RemoteIp, rt.LastFrameAt, flush: true); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.LogError(ex, "设备 {Key} 档案写入失败，继续采集", rt.Key);
        }
    }

    /// <summary>处理同一连接上切出的若干原始帧（批次内按顺序逐帧解析与推送）。</summary>
    public void HandleFrames(ConnectionContext conn, List<FrameParser.RawFrame> rawFrames, long nowMs)
    {
        foreach (var raw in rawFrames)
        {
            if (raw.Template == null)
            {
                conn.UnmatchedBytes += raw.Bytes.Length;
                // 未匹配片段同样写入原始报文文件（归到 unknown-<远端 IP> 分组），
                // 便于现场事后追溯「当时到底收到了什么字节」；不参与解析、不入历史库。
                _raw.Enqueue("unknown-" + conn.RemoteIp, nowMs, FrameParser.BytesToHex(raw.Bytes));
                continue;
            }
            try
            {
                ProcessOneFrame(conn, raw, nowMs);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "处理帧失败（连接 #{Id}）", conn.Id);
            }
        }
    }

    private void ProcessOneFrame(ConnectionContext conn, FrameParser.RawFrame raw, long nowMs)
    {
        var cfg = _config.Service;
        var profile = _protocols.ResolveProfile(conn.ProtocolId, cfg.DefaultProtocolId);
        var parsed = FrameParser.ParseFrame(profile, raw, nowMs);

        var ipBinding = _config.FindBinding(conn.RemoteIp);
        var knownKey = conn.DeviceKey ?? "";
        // 未识别连接的坏帧不可信。保留诊断记录，下一帧仍可按有效车号识别。
        if (knownKey.Length == 0 && (parsed.CrcStatus == "fail" || parsed.Errors.Count > 0))
        {
            parsed.DeviceKey = "unknown-" + conn.RemoteIp;
            if (cfg.History.Enabled) _repo.Insert(parsed);
            _raw.Enqueue(parsed.DeviceKey, nowMs, parsed.RawHex);
            return;
        }

        // 身份字段值（小车ID / 设备ID）：优先用该逻辑设备的绑定，其次 IP 绑定，最后全局配置
        string IdOf(ProtocolProfile p, DeviceBinding? bound)
        {
            var mode = !string.IsNullOrEmpty(bound?.IdentityMode) ? bound!.IdentityMode
                : !string.IsNullOrEmpty(ipBinding?.IdentityMode) ? ipBinding!.IdentityMode
                : cfg.IdentityMode;
            var field = !string.IsNullOrEmpty(bound?.IdentityField) ? bound!.IdentityField
                : !string.IsNullOrEmpty(ipBinding?.IdentityField) ? ipBinding!.IdentityField
                : p.DeviceIdField;
            return mode == "ip" ? "" : FrameParser.ExtractFieldValue(parsed.Fields, field);
        }

        var keyBinding = knownKey.Length > 0 ? _config.FindBinding(knownKey) : null;
        var idText = IdOf(profile, keyBinding);

        // 若该设备已绑定专属协议，且与当前解析所用协议不同，则切到绑定协议并重新解析当前帧
        var protoBinding = keyBinding ?? (knownKey.Length == 0
            ? _config.FindBinding(idText.Length > 0 ? idText : conn.RemoteIp)
            : null);
        if (protoBinding != null && !string.IsNullOrWhiteSpace(protoBinding.ProtocolId) &&
            !string.Equals(protoBinding.ProtocolId, profile.Id, StringComparison.OrdinalIgnoreCase))
        {
            var newProfile = _protocols.FindProfile(protoBinding.ProtocolId);
            if (newProfile != null && !string.Equals(newProfile.Id, profile.Id, StringComparison.OrdinalIgnoreCase))
            {
                conn.ProtocolId = newProfile.Id;
                profile = newProfile;
                var reseg = FrameParser.Segment(raw.Bytes, raw.Bytes.Length, profile.Templates, final: true);
                var reRaw = reseg.Frames.FirstOrDefault();
                if (reRaw != null && reRaw.Template != null) parsed = FrameParser.ParseFrame(profile, reRaw, nowMs);
                keyBinding = knownKey.Length > 0 ? _config.FindBinding(knownKey) : _config.FindBinding(protoBinding.Key);
                idText = IdOf(profile, keyBinding ?? protoBinding);
            }
        }

        // 默认协议的“序列号”是递增报文计数器。只采用明确命名的硬件字段。
        string Hardware(string name, string localized)
        {
            var value = FrameParser.ExtractFieldValue(parsed.Fields, name);
            return value.Length > 0 ? value : FrameParser.ExtractFieldValue(parsed.Fields, localized);
        }
        var uuid = Hardware("hardwareUuid", "硬件UUID");
        var serial = Hardware("serialNumber", "设备序列号");
        var conflict = "";
        var key = knownKey;
        var valid = parsed.CrcStatus != "fail" && parsed.Errors.Count == 0;
        try { if (knownKey.Length == 0 && valid) key = _config.ResolveHardware(uuid, serial, conn.Mac, idText, ""); }
        catch (Exception ex) when (ex is ProfileConflict or ArgumentException) { conflict = ex.Message; }
        var anonymous = idText.Length == 0 && uuid.Length == 0 && serial.Length == 0 && conn.Mac.Length == 0;
        if (key.Length == 0)
            key = idText.Length > 0 ? idText : anonymous ? conn.RemoteIp : "dev-" + Guid.NewGuid().ToString("N");

        // 主动轮询和被动上报有独立的命名空间，禁止 TCP 帧覆盖 PLC 快照。
        if (PlcMonitor.IsPlc(key)) key = "tcp:" + key;
        parsed.DeviceKey = key;
        if (cfg.History.Enabled) _repo.Insert(parsed);
        _raw.Enqueue(key, nowMs, parsed.RawHex);

        lock (_gate)
        {
            if (!_devices.TryGetValue(key, out var rt))
            {
                rt = new DeviceRuntime { Key = key, ConnectedSince = nowMs };
                _devices[key] = rt;
            }
            // 老配置仍可按 IP 分组监控。没有稳定线索时每次新会话分配独立档案，防止同 IP 换车继承车型。
            if (!rt.Online)
            {
                var temporary = anonymous && key == conn.RemoteIp;
                StartSession(rt, temporary ? "dev-" + Guid.NewGuid().ToString("N") : key);
                if (temporary) rt.AnonymousOwner = conn.Id;
            }
            if (rt.AnonymousOwner is long owner && owner != conn.Id)
                conflict = "同一 IP 存在多个无硬件标识的连接，无法确认设备归属。";
            rt.Connections.Add(conn.Id);
            if (rt.Connections.Count == 1) rt.ConnectedSince ??= nowMs;
            conn.DeviceKey = key;
            rt.RemoteIp = conn.RemoteIp;
            if (!string.IsNullOrEmpty(conn.Mac)) rt.Mac = conn.Mac;
            rt.LastFrameAt = nowMs;
            rt.FrameCount++;
            if (rt.ProtocolId != profile.Id) rt.Samples.Clear();
            rt.ProtocolId = profile.Id;
            rt.Online = true;
            rt.LatestFrame = parsed;

            // 学习身份对应关系：别名（小车ID/设备ID）↔ 逻辑设备、MAC ↔ 逻辑设备
            // 归属异常只记录提示、不自动改写，留给人工确认
            if (conflict.Length == 0 && valid)
            {
                try
                {
                    _config.ObserveFrame(rt.ProfileKey, conn.RemoteIp, nowMs, uuid, serial, conn.Mac, idText);
                }
                catch (Exception ex) when (ex is ProfileConflict or ArgumentException) { conflict = ex.Message; }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    conflict = "档案写入失败，暂时无法确认身份。";
                    if (!rt.Conflicts.ContainsKey(conn.Id)) _logger.LogError(ex, "设备 {Key} 档案写入失败，继续采集", key);
                }
            }
            if (conflict.Length > 0)
            {
                if (rt.Conflicts.GetValueOrDefault(conn.Id) != conflict) _logger.LogWarning("{Conflict}", conflict);
                rt.Conflicts[conn.Id] = conflict;
            }
            else if (valid) rt.Conflicts.Remove(conn.Id);

            if (rt.Conflicts.Count > 0) rt.Samples.Clear();
            else if (!valid)
                rt.Samples.Remove((parsed.TemplateId, parsed.Direction));
            else rt.Samples[(parsed.TemplateId, parsed.Direction)] = parsed;
            BroadcastDevice(rt, immediate: false);
            BroadcastFrame(rt, parsed);
        }
    }

    public void BroadcastAllDevices()
    {
        lock (_gate)
            foreach (var rt in _devices.Values) BroadcastDevice(rt);
    }

    /// <summary>手动剔除一台离线设备：移除运行态记录并删除它的绑定配置。在线设备拒绝剔除。</summary>
    public (DeviceRemoveResult? Result, string? Error) RemoveDevice(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return (null, "设备标识不能为空");
        var k = key.Trim();
        if (PlcMonitor.IsPlc(k)) return (null, "请到「通讯配置」管理 PLC 数据源");
        var result = new DeviceRemoveResult { Key = k };
        lock (_gate)
        {
            if (_devices.TryGetValue(k, out var rt))
            {
                if (rt.Online || rt.Connections.Count > 0) return (null, "设备在线，无法剔除");
                _devices.Remove(k);
                result.RuntimeRemoved = true;
            }
        }
        result.BindingRemoved = _config.RemoveBinding(k);
        return result.Removed ? (result, null) : (null, null);
    }

    /// <summary>剔除全部离线设备（含仅存在于绑定配置、从未上线的预绑定设备），返回被剔除的设备键。</summary>
    public List<string> RemoveOfflineDevices()
    {
        var removed = new List<string>();
        List<string> onlineKeys;
        lock (_gate)
        {
            foreach (var kv in _devices.ToList())
            {
                if (kv.Value.Online || kv.Value.Connections.Count > 0) continue;
                _devices.Remove(kv.Key);
                removed.Add(kv.Key);
            }
            onlineKeys = _devices.Keys.ToList();
        }
        foreach (var b in _config.Bindings.ToList())
        {
            if (string.IsNullOrWhiteSpace(b.Key) || PlcMonitor.IsPlc(b.Key)) continue;
            if (onlineKeys.Contains(b.Key, StringComparer.OrdinalIgnoreCase)) continue;
            if (_config.RemoveBinding(b.Key) && !removed.Contains(b.Key, StringComparer.OrdinalIgnoreCase))
                removed.Add(b.Key);
        }
        return removed;
    }

    public void BroadcastRemoved(string key)
    {
        var json = JsonSerializer.Serialize(new { type = "device-removed", deviceKey = key }, JsonDefaults.Compact);
        lock (_gate)
            if (!_devices.ContainsKey(key)) _hub.BroadcastNow("device:" + key, json, discardFrames: true);
    }

    private DeviceSnapshot BuildSnapshot(DeviceRuntime rt)
    {
        var binding = _config.FindBinding(rt.Key);
        var profile = _protocols.FindProfile(rt.ProtocolId);
        return new DeviceSnapshot
        {
            Key = rt.Key,
            ProfileKey = rt.ProfileKey,
            StateVersion = rt.StateVersion,
            SessionVersion = rt.SessionVersion,
            LastFrame = rt.Online ? null : rt.LatestFrame,
            Name = binding != null && !string.IsNullOrWhiteSpace(binding.Name) ? binding.Name : rt.Key,
            RemoteIp = rt.RemoteIp,
            Mac = rt.Mac,
            IdentityConflict = rt.IdentityConflict,
            Connected = rt.Connections.Count > 0,
            Online = rt.Online,
            ConnectedSince = rt.ConnectedSince,
            LastFrameAt = rt.LastFrameAt > 0 ? rt.LastFrameAt : null,
            FrameCount = rt.FrameCount,
            ProtocolId = rt.ProtocolId,
            ProtocolName = profile?.Name ?? rt.ProtocolId,
            BoundProtocolId = binding?.ProtocolId ?? "",
            IdentityMode = binding?.IdentityMode ?? ""
        };
    }

    // 在 _gate 内完成版本分配和入队，实际的网络发送由 RealtimeHub 异步处理。
    private void BroadcastDevice(DeviceRuntime rt, bool immediate = true)
    {
        rt.StateVersion = ++_version;
        if (!rt.Online) rt.SessionVersion = 0;
        else if (rt.SessionVersion == 0) rt.SessionVersion = rt.StateVersion;
        var snap = BuildSnapshot(rt);
        var json = JsonSerializer.Serialize(new { type = "device", device = snap }, JsonDefaults.Compact);
        if (immediate) _hub.BroadcastNow("device:" + snap.Key, json, discardFrames: !snap.Online);
        else _hub.BroadcastLatest("device:" + snap.Key, json);
    }

    private void BroadcastFrame(DeviceRuntime rt, ParsedFrame frame)
    {
        var json = JsonSerializer.Serialize(new { type = "frame", deviceKey = rt.Key, rt.SessionVersion, frame }, JsonDefaults.Compact);
        // 同一设备的上行/下行分两条通道各自合并，避免 TX 与 RX 在 250ms 窗口内互相覆盖导致遥测字段丢失
        _hub.BroadcastLatest("device:" + rt.Key, json, "frame:" + frame.Direction);
    }
}
