using System.Net;
using System.Net.Sockets;
using System.Text;

namespace XpicoSimulator;

/// <summary>
/// 模拟 xPico 的 TruPort Serial 隧道行为（离线验证用）：
/// 客户端模式且 Connect Mode=Always 时主动连接配置的服务器并周期发送示例帧；
/// 服务端模式且 Accept Mode=Always 时监听配置的本地端口并接受连接。
/// </summary>
public sealed class TunnelEmulator : IAsyncDisposable
{
    private readonly XpicoConfigState _state;
    private readonly CancellationTokenSource _cts = new();
    private Task? _loop;
    private volatile string _lastStatus = "idle";

    public string LastStatus => _lastStatus;

    public TunnelEmulator(XpicoConfigState state)
    {
        _state = state;
    }

    public void Start() => _loop = Task.Run(() => LoopAsync(_cts.Token));

    public static byte[] BuildSampleFrame(int sequence)
    {
        var frame = new byte[32];
        var prefix = Encoding.ASCII.GetBytes("RGV-SIM");
        Array.Copy(prefix, frame, prefix.Length);
        BitConverter.GetBytes(sequence).CopyTo(frame, 8);
        for (var i = 12; i < frame.Length; i++) frame[i] = (byte)(i + sequence);
        return frame;
    }

    private async Task LoopAsync(CancellationToken ct)
    {
        TcpClient? client = null;
        TcpListener? listener = null;
        var currentKey = "";
        var sequence = 0;

        try
        {
            while (!ct.IsCancellationRequested)
            {
                var snap = _state.GetTunnelSnapshot();
                var lineOk = string.Equals(snap.LineProtocol, "Tunnel", StringComparison.OrdinalIgnoreCase);
                var key = lineOk
                    ? $"{snap.ConnectMode}|{snap.ConnectHost}:{snap.ConnectPort}|{snap.AcceptMode}:{snap.AcceptLocalPort}"
                    : "";
                if (!string.Equals(key, currentKey, StringComparison.Ordinal))
                {
                    Cleanup(ref client, ref listener);
                    currentKey = key;
                }

                if (!lineOk)
                {
                    _lastStatus = "idle";
                    await Task.Delay(150, ct).ConfigureAwait(false);
                    continue;
                }

                if (string.Equals(snap.ConnectMode, "Always", StringComparison.OrdinalIgnoreCase))
                {
                    if (client == null || !client.Connected)
                    {
                        Cleanup(ref client, ref listener);
                        if (string.IsNullOrWhiteSpace(snap.ConnectHost) || snap.ConnectPort is < 1 or > 65535)
                        {
                            _lastStatus = "client waiting host/port";
                            await Task.Delay(200, ct).ConfigureAwait(false);
                            continue;
                        }
                        try
                        {
                            var tcp = new TcpClient { NoDelay = true };
                            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                            timeoutCts.CancelAfter(TimeSpan.FromMilliseconds(800));
                            await tcp.ConnectAsync(snap.ConnectHost, snap.ConnectPort, timeoutCts.Token).ConfigureAwait(false);
                            client = tcp;
                            _lastStatus = $"client connected {snap.ConnectHost}:{snap.ConnectPort}";
                        }
                        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                        catch
                        {
                            _lastStatus = $"client retry {snap.ConnectHost}:{snap.ConnectPort}";
                            await Task.Delay(400, ct).ConfigureAwait(false);
                            continue;
                        }
                    }

                    if (client != null && client.Connected)
                    {
                        try
                        {
                            var frame = BuildSampleFrame(sequence++);
                            await client.GetStream().WriteAsync(frame, ct).ConfigureAwait(false);
                            _lastStatus = $"client sent {frame.Length}B to {snap.ConnectHost}:{snap.ConnectPort}";
                        }
                        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                        catch
                        {
                            Cleanup(ref client, ref listener);
                            await Task.Delay(300, ct).ConfigureAwait(false);
                            continue;
                        }
                    }
                    await Task.Delay(300, ct).ConfigureAwait(false);
                }
                else if (string.Equals(snap.AcceptMode, "Always", StringComparison.OrdinalIgnoreCase)
                         && snap.AcceptLocalPort is > 0 and <= 65535)
                {
                    if (listener == null)
                    {
                        try
                        {
                            var l = new TcpListener(IPAddress.Loopback, snap.AcceptLocalPort);
                            l.Start();
                            listener = l;
                            _lastStatus = $"server listening 127.0.0.1:{snap.AcceptLocalPort}";
                        }
                        catch (SocketException)
                        {
                            _lastStatus = $"server bind failed {snap.AcceptLocalPort}";
                            await Task.Delay(500, ct).ConfigureAwait(false);
                            continue;
                        }
                    }

                    if (listener.Pending())
                    {
                        using var accepted = await listener.AcceptTcpClientAsync(ct).ConfigureAwait(false);
                        _lastStatus = $"server accepted {accepted.Client.RemoteEndPoint}";
                        var reply = BuildSampleFrame(sequence++);
                        try { await accepted.GetStream().WriteAsync(reply, ct).ConfigureAwait(false); } catch { }
                        await Task.Delay(100, ct).ConfigureAwait(false);
                    }
                    await Task.Delay(100, ct).ConfigureAwait(false);
                }
                else
                {
                    _lastStatus = "idle";
                    await Task.Delay(150, ct).ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException) { }
        finally
        {
            Cleanup(ref client, ref listener);
        }
    }

    private static void Cleanup(ref TcpClient? client, ref TcpListener? listener)
    {
        if (client != null)
        {
            try { client.Dispose(); } catch { }
            client = null;
        }
        if (listener != null)
        {
            try { listener.Stop(); } catch { }
            listener = null;
        }
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        if (_loop != null)
        {
            try { await _loop.ConfigureAwait(false); } catch { }
        }
        _cts.Dispose();
    }
}
