using RgvCollector.Api;
using System.Net;
using System.Net.Sockets;
using RgvCollector.Config;
using RgvCollector.Devices;
using RgvCollector.Protocols;

namespace RgvCollector.Tcp;

/// <summary>TCP 监听服务：每台小车一条长连接，按协议切帧后交给 DeviceManager。</summary>
internal sealed class TcpServerService : BackgroundService
{
    private readonly ConfigStore _config;
    private readonly ProjectCollection _collection;
    private readonly ILogger<TcpServerService> _logger;
    private readonly RuntimeInfo _runtime;
    private long _connSeq;
    private TcpListener? _listener;

    public bool Listening { get; private set; }
    public string? LastError { get; private set; }

    public TcpServerService(ConfigStore config, ProjectCollection collection, RuntimeInfo runtime, ILogger<TcpServerService> logger)
    {
        _config = config;
        _collection = collection;
        _runtime = runtime;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var cfg = _config.Service;
        var address = ParseAddress(cfg.Tcp.ListenAddress);
        var port = cfg.Tcp.Port;
        try
        {
            _listener = new TcpListener(address, port);
            _listener.Start(256);
        }
        catch (SocketException ex) when (!stoppingToken.IsCancellationRequested)
        {
            LastError = ex.Message;
            Listening = false;
            var reason = ex.SocketErrorCode == SocketError.AddressAlreadyInUse ? "端口已被占用" : ex.Message;
            _logger.LogError(ex, "TCP 监听启动失败：{Address}:{Port}；{Reason}。不会自动切换端口，请登录后台修改或在启动前编辑 config/service.json",
                cfg.Tcp.ListenAddress, port, reason);
            return;
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            Listening = false;
            _logger.LogError(ex, "TCP 监听启动失败：{Address}:{Port}", cfg.Tcp.ListenAddress, port);
            return;
        }

        Listening = true;
        LastError = null;
        _logger.LogInformation("TCP 监听已启动：{Address}:{Port}", cfg.Tcp.ListenAddress, port);

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                TcpClient client;
                try
                {
                    client = await _listener.AcceptTcpClientAsync(stoppingToken);
                }
                catch (OperationCanceledException) { break; }
                catch (Exception ex)
                {
                    if (stoppingToken.IsCancellationRequested) break;
                    _logger.LogWarning(ex, "接受 TCP 连接失败");
                    continue;
                }
                var run = _collection.Active;
                if (!run.Attach(token => HandleClientAsync(run, client, token))) client.Dispose();
            }
        }
        finally
        {
            try { _listener.Stop(); } catch { }
            Listening = false;
            _logger.LogInformation("TCP 监听已停止");
        }
    }

    private async Task HandleClientAsync(CollectionRun run, TcpClient client, CancellationToken ct)
    {
        long connId = Interlocked.Increment(ref _connSeq);
        var ipEndpoint = client.Client.RemoteEndPoint as IPEndPoint;
        var remoteIp = ipEndpoint != null ? ipEndpoint.Address.MapToIPv4().ToString() : "unknown";
        var conn = new ConnectionContext { Id = connId, RemoteIp = remoteIp };
        conn.Mac = ArpResolver.Resolve(ipEndpoint?.Address);
        var ipBinding = run.Project.Config.FindBinding(remoteIp);
        // 底层身份优先：已知 MAC → 逻辑设备（别名），协议/网卡怎么切都还是同一台车
        var macKey = run.Project.Config.FindKeyByMac(conn.Mac);
        if (macKey.Length > 0)
        {
            conn.DeviceKey = macKey;
            var macBinding = run.Project.Config.FindBinding(macKey);
            if (macBinding != null && !string.IsNullOrWhiteSpace(macBinding.ProtocolId)) conn.ProtocolId = macBinding.ProtocolId;
        }
        if (string.IsNullOrEmpty(conn.ProtocolId) && ipBinding != null && !string.IsNullOrWhiteSpace(ipBinding.ProtocolId))
            conn.ProtocolId = ipBinding.ProtocolId;
        var connNowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        conn.ConnectedAt = connNowMs;
        conn.LastDataAt = connNowMs;
        run.Connections.Register(conn);
        if (!string.IsNullOrEmpty(conn.DeviceKey)) run.Devices.OnConnected(conn, connNowMs);

        client.NoDelay = true;
        _logger.LogInformation("小车连接 #{Id} 已建立：{Ip}（MAC {Mac}），协议 {Proto}", connId, remoteIp,
            string.IsNullOrEmpty(conn.Mac) ? "-" : conn.Mac,
            string.IsNullOrEmpty(conn.ProtocolId) ? "(默认)" : conn.ProtocolId);

        var buffer = new List<byte>(8192);
        var readBuf = new byte[8192];
        try
        {
            using (client)
            using (var stream = client.GetStream())
            {
                using var rfid = run.Rfid.Register(connId, ipEndpoint?.ToString() ?? remoteIp, stream);
                const int idleFlushMs = 250;
                var readTask = stream.ReadAsync(readBuf.AsMemory(0, readBuf.Length), ct).AsTask();
                while (!ct.IsCancellationRequested)
                {
                    // 缓冲区有已到字节时，等待下一批数据或空闲超时；超时则对「仅校验/忽略长度」的尾帧做冲刷
                    if (buffer.Count > 0 && !readTask.IsCompleted)
                    {
                        var done = await Task.WhenAny(readTask, Task.Delay(idleFlushMs, ct));
                        if (done != readTask)
                        {
                            var fcfg = run.Project.Config.Service;
                            var fprofile = run.Project.Protocols.ResolveProfile(conn.ProtocolId, fcfg.DefaultProtocolId);
                            var farr = buffer.ToArray();
                            var fseg = FrameParser.Segment(farr, farr.Length, fprofile.Templates, final: false, flushCheckTail: true);
                            if (fseg.Consumed > 0)
                            {
                                buffer.RemoveRange(0, Math.Min(fseg.Consumed, buffer.Count));
                                if (fseg.Frames.Count > 0)
                                    run.Devices.HandleFrames(conn, fseg.Frames, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                            }
                            continue;
                        }
                    }

                    int n = await readTask;
                    if (n <= 0) break;
                    rfid.Feed(readBuf.AsSpan(0, n));
                    for (int k = 0; k < n; k++) buffer.Add(readBuf[k]);
                    run.Connections.NoteData(conn, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), n);
                    readTask = stream.ReadAsync(readBuf.AsMemory(0, readBuf.Length), ct).AsTask();

                    while (buffer.Count > 0 && !ct.IsCancellationRequested)
                    {
                        var cfg = run.Project.Config.Service;
                        var profile = run.Project.Protocols.ResolveProfile(conn.ProtocolId, cfg.DefaultProtocolId);
                        var arr = buffer.ToArray();
                        var seg = FrameParser.Segment(arr, arr.Length, profile.Templates, final: false);
                        if (seg.Consumed > 0) buffer.RemoveRange(0, seg.Consumed);
                        if (seg.Frames.Count > 0)
                            run.Devices.HandleFrames(conn, seg.Frames, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        if (seg.Consumed == 0) break; // 尾帧不完整，等待更多字节
                    }

                    if (buffer.Count > 1_000_000)
                    {
                        _logger.LogWarning("连接 #{Id} 缓存异常增大（{Size} 字节），已清空", connId, buffer.Count);
                        buffer.Clear();
                    }
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (IOException) { }
        catch (SocketException) { }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "处理连接 #{Id} 异常", connId);
        }
        finally
        {
            // 连接结束时冲刷缓存中的最后一帧（如仅校验/忽略长度模式）
            try
            {
                if (buffer.Count > 0)
                {
                    var cfg = run.Project.Config.Service;
                    var profile = run.Project.Protocols.ResolveProfile(conn.ProtocolId, cfg.DefaultProtocolId);
                    var arr = buffer.ToArray();
                    var seg = FrameParser.Segment(arr, arr.Length, profile.Templates, final: true);
                    if (seg.Frames.Count > 0)
                        run.Devices.HandleFrames(conn, seg.Frames, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                }
            }
            catch { }
            var nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            try { run.Devices.OnDisconnected(conn, nowMs); } catch { }
            try { run.Connections.Close(conn, nowMs); } catch { }
            _logger.LogInformation("小车连接 #{Id} 已断开：{Ip}，未识别字节 {Bytes}", connId, remoteIp, conn.UnmatchedBytes);
        }
    }

    private static IPAddress ParseAddress(string? address)
    {
        var s = (address ?? "").Trim();
        if (s.Length == 0 || s == "0.0.0.0" || s == "*" || s == "+") return IPAddress.Any;
        if (s == "::" || s == "[::]") return IPAddress.IPv6Any;
        if (string.Equals(s, "localhost", StringComparison.OrdinalIgnoreCase)) return IPAddress.Loopback;
        if (IPAddress.TryParse(s, out var ip)) return ip;
        return IPAddress.Any;
    }
}
