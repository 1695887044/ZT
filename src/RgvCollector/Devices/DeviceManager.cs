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
        public string RemoteIp { get; set; } = "";
        public string Mac { get; set; } = "";
        public HashSet<long> Connections { get; } = new();
        /// <summary>当前挂在它上面的连接的网卡 MAC（connId → mac），用于发现「同一身份多个 MAC 同时在线」。</summary>
        public Dictionary<long, string> ConnectionMacs { get; } = new();
        public long? ConnectedSince { get; set; }
        public long LastFrameAt { get; set; }
        public long FrameCount { get; set; }
        public long StateVersion { get; set; }
        public long SessionVersion { get; set; }
        public ParsedFrame? LatestFrame { get; set; }
        public string ProtocolId { get; set; } = "";
        public bool Online { get; set; }
        /// <summary>身份归属异常提示（空 = 正常），由人工确认后再处理。</summary>
        public string IdentityConflict { get; set; } = "";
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
                rt.ConnectionMacs.Remove(conn.Id);
                if (rt.Connections.Count == 0)
                {
                    rt.Online = false;
                    rt.ConnectedSince = null;
                }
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
            rt.Connections.Add(conn.Id);
            rt.ConnectionMacs[conn.Id] = conn.Mac;
            if (rt.ConnectedSince == null) rt.ConnectedSince = nowMs;
            rt.RemoteIp = conn.RemoteIp;
            if (!string.IsNullOrEmpty(conn.Mac)) rt.Mac = conn.Mac;
            rt.Online = true;
            if (string.IsNullOrEmpty(rt.ProtocolId))
                rt.ProtocolId = _protocols.ResolveProfile(conn.ProtocolId, _config.Service.DefaultProtocolId).Id;
            BroadcastDevice(rt);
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

        // 已是逻辑设备（MAC 认出）就沿用它的别名；否则用身份字段值（或已有别名归属 / IP）识别
        string key;
        if (knownKey.Length > 0) key = knownKey;
        else if (idText.Length > 0)
        {
            var byAlias = _config.FindKeyByAlias(idText);
            key = byAlias.Length > 0 ? byAlias : idText;
        }
        else key = conn.RemoteIp;

        // 主动轮询和被动上报有独立的命名空间，禁止 TCP 帧覆盖 PLC 快照。
        if (PlcMonitor.IsPlc(key)) key = "tcp:" + key;
        parsed.DeviceKey = key;
        if (cfg.History.Enabled) _repo.Insert(parsed);
        _raw.Enqueue(key, nowMs, parsed.RawHex);

        lock (_gate)
        {
            if (!string.IsNullOrEmpty(conn.DeviceKey) &&
                !string.Equals(conn.DeviceKey, key, StringComparison.OrdinalIgnoreCase) &&
                _devices.TryGetValue(conn.DeviceKey!, out var oldRt))
            {
                oldRt.Connections.Remove(conn.Id);
                oldRt.ConnectionMacs.Remove(conn.Id);
                if (oldRt.Connections.Count == 0)
                {
                    oldRt.Online = false;
                    oldRt.ConnectedSince = null;
                }
                BroadcastDevice(oldRt);
            }

            if (!_devices.TryGetValue(key, out var rt))
            {
                rt = new DeviceRuntime { Key = key, ConnectedSince = nowMs };
                _devices[key] = rt;
            }
            rt.Connections.Add(conn.Id);
            if (rt.Connections.Count == 1) rt.ConnectedSince ??= nowMs;
            conn.DeviceKey = key;
            rt.ConnectionMacs[conn.Id] = conn.Mac;
            rt.RemoteIp = conn.RemoteIp;
            if (!string.IsNullOrEmpty(conn.Mac)) rt.Mac = conn.Mac;
            rt.LastFrameAt = nowMs;
            rt.FrameCount++;
            rt.ProtocolId = profile.Id;
            rt.Online = true;
            rt.LatestFrame = parsed;

            // 学习身份对应关系：别名（小车ID/设备ID）↔ 逻辑设备、MAC ↔ 逻辑设备
            // 归属异常只记录提示、不自动改写，留给人工确认
            var conflict = "";
            if (idText.Length > 0)
            {
                var owner = _config.FindKeyByAlias(idText);
                if (owner.Length > 0 && !string.Equals(owner, key, StringComparison.OrdinalIgnoreCase))
                    conflict = $"身份冲突：身份值「{idText}」已归属设备 {owner}，本连接按 {key} 计";
                else
                    _config.LearnAlias(key, idText);
            }
            if (conflict.Length == 0 && conn.Mac.Length > 0)
            {
                var macOwner = _config.FindKeyByMac(conn.Mac);
                if (macOwner.Length == 0)
                {
                    var otherMacs = rt.ConnectionMacs
                        .Where(kv => kv.Key != conn.Id && !string.IsNullOrEmpty(kv.Value) &&
                                     !string.Equals(kv.Value, conn.Mac, StringComparison.OrdinalIgnoreCase))
                        .Select(kv => kv.Value).Distinct().ToList();
                    if (otherMacs.Count > 0)
                        conflict = $"设备 {key} 已有另一个 MAC 在线（{string.Join("、", otherMacs)}），新 MAC {conn.Mac} 未自动并入";
                    else
                        _config.LearnMac(key, conn.Mac);
                }
            }
            rt.IdentityConflict = conflict;
            if (conflict.Length > 0) _logger.LogWarning("{Conflict}", conflict);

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
