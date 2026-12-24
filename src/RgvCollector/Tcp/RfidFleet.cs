using System.Net.Sockets;
using RgvCollector.Protocols;
using static System.Buffers.Binary.BinaryPrimitives;

namespace RgvCollector.Tcp;

internal sealed record RfidResult(long ConnectionId, ushort CarId, bool Accepted, string Message);

// 生命周期随 CollectionRun。只有 TCP 读循环持有注册句柄，旧页面无法通过车号找到替换连接。
internal sealed class RfidFleet
{
    private readonly Dictionary<long, Link> _links = [];
    private readonly Queue<(long Seq, object Event)> _events = [];
    private long _sequence;
    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private const int FreshMs = 5000;

    internal sealed class Link(RfidFleet owner, long id, string address, NetworkStream stream) : IDisposable
    {
        private readonly RuiDecoder _decoder = new();
        public long Id => id;
        public string Address => address;
        public NetworkStream Stream => stream;
        public readonly SemaphoreSlim Writer = new(1, 1);
        public ushort CarId;
        public bool Changed, CommandStop, Running, ReadRequested, WritePending;
        public volatile bool Received;
        public int Speed;
        public RfidCommand? LastRead;
        public string? Uid, Pending;
        public long HeartbeatAt, Revision, PendingAt;

        public void Feed(ReadOnlySpan<byte> bytes)
        {
            Received = true;
            _decoder.Feed(bytes, OnFrame);
        }
        private void OnFrame(ReadOnlySpan<byte> frame) => owner.Receive(this, frame);
        public void Dispose() { lock (owner._links) owner._links.Remove(id); }
    }

    public Link Register(long id, string address, NetworkStream stream)
    {
        var link = new Link(this, id, address, stream);
        lock (_links) _links.Add(id, link);
        return link;
    }

    private void Add(Link link, string kind, ReadOnlySpan<byte> frame, object? payload = null)
    {
        var seq = ++_sequence;
        _events.Enqueue((seq, new { seq, connectionId = link.Id, time = Now, kind,
            command = frame[1].ToString("X2"), index = ReadUInt16BigEndian(frame[4..]), raw = Convert.ToHexString(frame), payload }));
        if (_events.Count > 4096) _events.Dequeue();
    }

    private void Receive(Link link, ReadOnlySpan<byte> frame)
    {
        var id = ReadUInt16BigEndian(frame[6..]);
        lock (_links)
        {
            if (frame[1] == 1)
            {
                if (link.CarId != 0 && link.CarId != id) { link.Changed = true; return; }
                if (id == 0) return;
                link.CarId = id;
                link.HeartbeatAt = Now;
                link.Uid = ReadUInt32BigEndian(frame[14..]).ToString("X8");
                link.Speed = ReadInt16BigEndian(frame[24..]);
                link.Running = (frame[32] & 2) != 0;
                bool held = (frame[33] & 8) != 0;
                if (link.CommandStop != held) link.Revision++;
                link.CommandStop = held;
                if (link.Pending == (held ? "hold" : "release")) link.Pending = null;
                return;
            }
            if (id == 0 || link.CarId != id || link.Changed) return;
            if (frame[1] == 9)
                Add(link, "readReport", frame, new { rfid = ReadUInt32BigEndian(frame[8..]).ToString("X8"),
                    mark = frame[12], dist = ReadInt32BigEndian(frame[13..]), count = ReadInt32BigEndian(frame[17..]) });
            else
                // 说明书错误字段与车号重叠，保留原值，绝不据此宣告写入成功。
                Add(link, "writeReport", frame, new { rfid = ReadUInt32BigEndian(frame[9..]).ToString("X8"),
                    count = ReadUInt16BigEndian(frame[15..]), byte6 = frame[6], byte8 = frame[8] });
        }
    }

    private bool Duplicate(Link link) => link.CarId != 0 && _links.Values.Any(x => x != link && x.CarId == link.CarId);
    private static bool Fresh(Link l, long now) => l.HeartbeatAt > 0 && now - l.HeartbeatAt is >= 0 and <= FreshMs;

    public object Snapshot(long after, int port, bool listening)
    {
        lock (_links)
        {
            var now = Now;
            var links = _links.Values.Select(l => new {
                connectionId = l.Id, l.Address, l.CarId, l.Revision, l.HeartbeatAt, fresh = Fresh(l, now),
                l.Uid, l.Speed, l.CommandStop, l.Running, l.Pending, l.PendingAt, l.ReadRequested, readSpeed = l.LastRead?.Speed ?? 0, l.WritePending,
                lastRead = l.LastRead == null ? null : new { l.LastRead.Mode, l.LastRead.Speed, l.LastRead.Start, l.LastRead.End },
                canProbe = !l.Received, conflict = l.Changed ? "连接车号已改变" : Duplicate(l) ? "在线车号重复" : null
            }).ToArray();
            return new { port, listening, now, links, cursor = _sequence,
                truncated = _events.TryPeek(out var first) && after < first.Seq - 1,
                events = after == _sequence ? [] : _events.Where(e => e.Seq > after).Select(e => e.Event).ToArray() };
        }
    }

    private string? Check(Link link, RfidCommand c)
    {
        if (!_links.ContainsKey(link.Id) || link.CarId != c.CarId) return "连接或车号已变化，请重新选择。";
        if (link.Changed || Duplicate(link)) return "车号变化或重复，无法确认目标。";
        if (c.CarId == 0)
            return c.Action == "heartbeat" && c.Confirmed && !link.Received ? null : "仅允许对已核对的静默连接查询心跳。";
        if (c.Action is "hold" or "stopRead" or "heartbeat") return null;
        if (c.Revision != link.Revision) return "车辆操作状态已变化，请重新核对。";
        if (c.Action == "finishWrite") return c.Confirmed && link.WritePending ? null : "请先核实本次写入已结束。";
        if (!Fresh(link, Now)) return "心跳已过期，请先查询心跳。";
        if (c.Action == "release") return link.CommandStop && link.Pending == null ? null : "未确认交管状态，无法解除。";
        if (link.Pending != null || link.CommandStop) return "交管中或等待交管反馈，禁止开始读写。";
        if (link.ReadRequested || link.WritePending) return "请先停止读卡或核实上次写卡已结束。";
        return null;
    }

    public async Task<RfidResult[]> Execute(RfidCommand c, CancellationToken ct)
    {
        if (c.Action == "holdAll")
        {
            RfidCommand[] fleet;
            lock (_links) fleet = _links.Values.Where(l => l.CarId != 0)
                .Select(l => new RfidCommand("hold", l.Id, l.CarId)).ToArray();
            if (fleet.Length == 0) throw new InvalidDataException("当前没有已识别的 R_UI 小车。");
            return await Task.WhenAll(fleet.Select(request => Send(request, ct)));
        }
        return [await Send(c, ct)];
    }

    private async Task<RfidResult> Send(RfidCommand c, CancellationToken ct)
    {
        RfidResult Error(string text) => new(c.ConnectionId, c.CarId, false, text);
        Link? link;
        lock (_links) _links.TryGetValue(c.ConnectionId, out link);
        if (link == null) return Error("目标连接已断开，请重新选择。");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(800);
        bool acquired = false;
        try
        {
            await link.Writer.WaitAsync(timeout.Token);
            acquired = true;
            ValueTask write;
            byte[] data;
            lock (_links)
            {
                if (Check(link, c) is string error) return Error(error);
                if (c.Action == "finishWrite")
                {
                    link.WritePending = false;
                    link.Revision++;
                    return new(link.Id, link.CarId, true, "已记录人工核实，未发送指令。");
                }
                if (c.Action == "stopRead") c = c with { Speed = link.LastRead?.Speed };
                data = RuiRfid.Encode(c);
                timeout.Token.ThrowIfCancellationRequested();
                // 写入前占用操作版本，避免多窗口重复写。停车不等待业务回报。
                if (c.Action != "heartbeat") link.Revision++;
                switch (c.Action)
                {
                    case "hold": case "release": link.Pending = c.Action; link.PendingAt = Now; break;
                    case "read": link.ReadRequested = true; link.LastRead = c with { Groups = null }; break;
                    case "write": case "batch": link.WritePending = true; break;
                }
                write = link.Stream.WriteAsync(data, timeout.Token);
                if (c.Action != "heartbeat") Add(link, c.Action, data, c.Action is "write" or "batch" ? c.Groups : null);
            }
            await write;
            if (c.Action == "stopRead") { lock (_links) link.ReadRequested = false; }
            return new(link.Id, link.CarId, true, "请求已发送，等待车端反馈。");
        }
        catch (Exception ex) when (ex is IOException or SocketException or ObjectDisposedException or OperationCanceledException)
        {
            return Error("连接异常或发送超时，执行情况未知，请现场核实。");
        }
        finally { if (acquired) link.Writer.Release(); }
    }
}
