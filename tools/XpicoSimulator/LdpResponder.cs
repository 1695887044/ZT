using System.Net;
using System.Net.Sockets;
using System.Text;
using XpicoModule;

namespace XpicoSimulator;

/// <summary>模拟 xPico 的 LDP 发现应答：监听 UDP 端口，收到 00 00 00 F6 后回复 30 字节 0xF7 报文。</summary>
public sealed class LdpResponder : IAsyncDisposable
{
    private readonly XpicoSimulatorOptions _options;
    private readonly Socket _socket;
    private readonly CancellationTokenSource _cts = new();
    private Task? _loop;

    public LdpResponder(XpicoSimulatorOptions options)
    {
        _options = options;
        _socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        if (OperatingSystem.IsWindows())
        {
            const int SIO_UDP_CONNRESET = -1744830452;
            try { _socket.IOControl(SIO_UDP_CONNRESET, [0, 0, 0, 0], null); } catch { }
        }
        _socket.Bind(new IPEndPoint(IPAddress.Parse(options.LdpBindAddress), options.LdpPort));
    }

    public void Start() => _loop = Task.Run(() => LoopAsync(_cts.Token));

    private async Task LoopAsync(CancellationToken ct)
    {
        var buffer = new byte[1024];
        EndPoint any = new IPEndPoint(IPAddress.Any, 0);
        var query = LantronixDiscoveryProtocol.Query.ToArray();
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var result = await _socket.ReceiveFromAsync(buffer, SocketFlags.None, any, ct).ConfigureAwait(false);
                if (result.ReceivedBytes != query.Length) continue;
                if (!buffer.AsSpan(0, query.Length).SequenceEqual(query)) continue;

                var reply = BuildReply(_options);
                await _socket.SendToAsync(reply, SocketFlags.None, result.RemoteEndPoint, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) { }
        }
    }

    public static byte[] BuildReply(XpicoSimulatorOptions options)
    {
        var reply = new byte[LantronixDiscoveryProtocol.ReplyLength];
        reply[3] = 0xF7;
        var idText = (options.DeviceId ?? "X2").PadRight(LantronixDiscoveryProtocol.DeviceIdLength);
        var id = Encoding.ASCII.GetBytes(idText[..LantronixDiscoveryProtocol.DeviceIdLength]);
        reply[LantronixDiscoveryProtocol.DeviceIdOffset] = id[0];
        reply[LantronixDiscoveryProtocol.DeviceIdOffset + 1] = id[1];
        var mac = ParseMac(options.MacAddress);
        Array.Copy(mac, 0, reply, LantronixDiscoveryProtocol.MacOffset, 6);
        return reply;
    }

    public static byte[] ParseMac(string macText)
    {
        var parts = macText.Split(['-', ':'], StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 6) throw new ArgumentException($"MAC 地址格式错误：{macText}", nameof(macText));
        return parts.Select(p => Convert.ToByte(p, 16)).ToArray();
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        try { _socket.Dispose(); } catch { }
        if (_loop != null)
        {
            try { await _loop.ConfigureAwait(false); } catch { }
        }
        _cts.Dispose();
    }
}
