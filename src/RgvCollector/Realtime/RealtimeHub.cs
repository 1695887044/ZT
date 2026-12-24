using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Threading.Channels;

namespace RgvCollector.Realtime;

/// <summary>WebSocket 实时推送中心：广播走单一发送队列，避免同一连接的并发发送问题。</summary>
public sealed class RealtimeHub : BackgroundService
{
    private sealed class Client
    {
        public WebSocket Socket { get; init; } = null!;
    }

    private readonly ConcurrentDictionary<Guid, Client> _clients = new();
    private readonly Dictionary<string, Dictionary<string, string>> _latest = new();
    private readonly Channel<string> _outbox = Channel.CreateBounded<string>(new BoundedChannelOptions(4096)
    {
        SingleReader = true,
        FullMode = BoundedChannelFullMode.DropOldest
    });
    private readonly ILogger<RealtimeHub> _logger;
    private static readonly TimeSpan CoalesceInterval = TimeSpan.FromMilliseconds(250);

    public RealtimeHub(ILogger<RealtimeHub> logger) { _logger = logger; }
    public int ClientCount => _clients.Count;

    public void Broadcast(string json)
    {
        if (_clients.IsEmpty) return;
        _outbox.Writer.TryWrite(json);
    }

    /// <summary>按设备和通道合并高频消息，状态及不同方向报文各保留最新一条。</summary>
    public void BroadcastLatest(string key, string json, string lane = "")
    {
        if (string.IsNullOrEmpty(key) || _clients.IsEmpty) return;
        lock (_latest)
        {
            if (!_latest.TryGetValue(key, out var lanes)) _latest[key] = lanes = new();
            lanes[lane] = json;
        }
    }

    // 取出与写入发送队列必须是同一临界区，避免定时器取出的旧在线状态排在离线状态之后。
    public void BroadcastNow(string key, string json, bool discardFrames)
    {
        lock (_latest)
        {
            if (discardFrames) _latest.Remove(key);
            else if (_latest.TryGetValue(key, out var lanes)) lanes.Remove("");
            Broadcast(json);
        }
    }

    public async Task RegisterAndReceiveAsync(WebSocket socket, CancellationToken ct)
    {
        var id = Guid.NewGuid();
        _clients[id] = new Client { Socket = socket };
        var buffer = new byte[1024];
        try
        {
            while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var result = await socket.ReceiveAsync(buffer, ct);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    try { await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None); } catch { }
                    break;
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        catch (Exception ex) { _logger.LogDebug(ex, "WebSocket 接收异常"); }
        finally
        {
            _clients.TryRemove(id, out _);
            try { if (socket.State == WebSocketState.Open) socket.Abort(); } catch { }
        }
    }

    public static byte[] ToBytes(string json) => Encoding.UTF8.GetBytes(json);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.WhenAll(
                SendOutboxAsync(stoppingToken),
                FlushLatestAsync(stoppingToken));
        }
        catch (OperationCanceledException) { }
    }

    private async Task SendOutboxAsync(CancellationToken ct)
    {
        await foreach (var json in _outbox.Reader.ReadAllAsync(ct))
        {
            if (_clients.IsEmpty) continue;
            var bytes = ToBytes(json);
            foreach (var kv in _clients)
            {
                var socket = kv.Value.Socket;
                if (socket.State != WebSocketState.Open) continue;
                try
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    timeout.CancelAfter(5000);
                    await socket.SendAsync(bytes, WebSocketMessageType.Text, true, timeout.Token);
                }
                catch
                {
                    _clients.TryRemove(kv.Key, out _);
                    try { socket.Abort(); } catch { }
                }
            }
        }
    }

    private async Task FlushLatestAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(CoalesceInterval);
        while (await timer.WaitForNextTickAsync(ct))
        {
            lock (_latest)
            {
                foreach (var lanes in _latest.Values)
                {
                    if (lanes.TryGetValue("", out var status)) Broadcast(status);
                    foreach (var (lane, json) in lanes) if (lane != "") Broadcast(json);
                }
                _latest.Clear();
            }
        }
    }
}
