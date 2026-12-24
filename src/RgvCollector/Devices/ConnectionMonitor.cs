using RgvCollector.Config;

namespace RgvCollector.Devices;

/// <summary>
/// 记录 TCP 连接（包括从未匹配出有效帧的「未知设备」），断开后保留 5 分钟便于现场排查，
/// 供「设备监控 → 右键：显示未匹配连接」读取。
/// </summary>
public sealed class ConnectionMonitor
{
    public static readonly TimeSpan RetainAfterClose = TimeSpan.FromMinutes(5);

    private readonly object _gate = new();
    private readonly Dictionary<long, ConnectionContext> _items = new();

    public void Register(ConnectionContext conn)
    {
        lock (_gate)
        {
            _items[conn.Id] = conn;
        }
    }

    public void NoteData(ConnectionContext conn, long nowMs, int bytes)
    {
        lock (_gate)
        {
            conn.TotalBytes += bytes;
            conn.LastDataAt = nowMs;
        }
    }

    public void Close(ConnectionContext conn, long nowMs)
    {
        lock (_gate)
        {
            conn.ClosedAt = nowMs;
        }
        PurgeClosed(nowMs);
    }

    public List<ConnectionSnapshot> Snapshot(long nowMs)
    {
        PurgeClosed(nowMs);
        lock (_gate)
        {
            return _items.Values
                .OrderBy(c => c.ClosedAt != 0)
                .ThenByDescending(c => c.LastDataAt)
                .Select(c => new ConnectionSnapshot
                {
                    Id = c.Id,
                    RemoteIp = c.RemoteIp,
                    Mac = c.Mac,
                    ProtocolId = c.ProtocolId,
                    DeviceKey = c.DeviceKey,
                    ConnectedAt = c.ConnectedAt,
                    LastDataAt = c.LastDataAt,
                    ClosedAt = c.ClosedAt,
                    Connected = c.ClosedAt == 0,
                    TotalBytes = c.TotalBytes,
                    UnmatchedBytes = c.UnmatchedBytes,
                    Unknown = string.IsNullOrEmpty(c.DeviceKey)
                })
                .ToList();
        }
    }

    /// <summary>清掉已断开且超过保留期的连接；返回清掉的数量。</summary>
    public void PurgeClosed(long nowMs)
    {
        lock (_gate)
        {
            var retainMs = (long)RetainAfterClose.TotalMilliseconds;
            var expired = _items
                .Where(kv => kv.Value.ClosedAt != 0 && nowMs - kv.Value.ClosedAt > retainMs)
                .Select(kv => kv.Key)
                .ToList();
            foreach (var id in expired) _items.Remove(id);
        }
    }

    /// <summary>手动清掉所有已断开的连接记录（保留仍在连接的）。</summary>
    public int ClearClosed()
    {
        lock (_gate)
        {
            var ids = _items.Where(kv => kv.Value.ClosedAt != 0).Select(kv => kv.Key).ToList();
            foreach (var id in ids) _items.Remove(id);
            return ids.Count;
        }
    }

    /// <summary>
    /// 绑定保存后把仍在线的连接切到最新绑定的协议：下次收到字节就按新协议切帧，
    /// 不必等重连；同时清掉旧协议下累计的未匹配字节。返回切换的连接数。
    /// </summary>
    public int ApplyBindingProtocols(ConfigStore config)
    {
        var changed = 0;
        lock (_gate)
        {
            foreach (var c in _items.Values)
            {
                if (c.ClosedAt != 0) continue;
                var binding = !string.IsNullOrEmpty(c.DeviceKey) ? config.FindBinding(c.DeviceKey) : null;
                binding ??= config.FindBinding(c.RemoteIp);
                if (binding == null) continue;
                // 只认显式绑定的协议；留空「跟随默认协议」不改动已在线的连接
                var desired = (binding.ProtocolId ?? "").Trim();
                if (desired.Length == 0) continue;
                if (string.Equals(c.ProtocolId, desired, StringComparison.OrdinalIgnoreCase)) continue;
                c.ProtocolId = desired;
                c.UnmatchedBytes = 0;
                changed++;
            }
        }
        return changed;
    }

    /// <summary>
    /// 手动清空「未匹配 / 未识别」字节计数。deviceKey 为空时清空全部连接（含未知连接，
    /// 未知连接的累计字节一并归零，使头部的「未匹配」计数跟着归零，有新数据再重新累计）；
    /// 指定 deviceKey 时只清该设备的连接。返回清空的连接数与字节数。
    /// </summary>
    public (int Connections, long Bytes) ClearUnmatched(string? deviceKey)
    {
        var key = (deviceKey ?? "").Trim();
        var connections = 0;
        long bytes = 0;
        lock (_gate)
        {
            foreach (var c in _items.Values)
            {
                if (key.Length > 0)
                {
                    if (!string.Equals(c.DeviceKey, key, StringComparison.OrdinalIgnoreCase)) continue;
                    if (c.UnmatchedBytes <= 0) continue;
                    bytes += c.UnmatchedBytes;
                    c.UnmatchedBytes = 0;
                    connections++;
                    continue;
                }
                var unknown = string.IsNullOrEmpty(c.DeviceKey);
                if (c.UnmatchedBytes <= 0 && !(unknown && c.TotalBytes > 0)) continue;
                bytes += c.UnmatchedBytes;
                c.UnmatchedBytes = 0;
                if (unknown) c.TotalBytes = 0;
                connections++;
            }
        }
        return (connections, bytes);
    }
}
