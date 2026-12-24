using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;

namespace XpicoModule;

/// <summary>
/// 局域网内发现 Lantronix xPico 设备：向本机每个网卡的广播地址和 255.255.255.255 发送 LDP 查询，
/// 收集 30 字节应答并按 IP+MAC 去重。
/// </summary>
public sealed class XpicoDiscoveryService
{
    private sealed record SocketInfo(Socket Socket, LocalNetwork? Network);

    public async Task<IReadOnlyList<XpicoDeviceInfo>> ScanAsync(XpicoScanOptions? options = null, CancellationToken ct = default)
    {
        options ??= new XpicoScanOptions();
        if (options.Timeout <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(options.Timeout), "扫描超时必须大于 0");
        if (options.Port is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(options.Port), "发现端口必须在 1~65535 之间");

        var networks = LocalNetworks.Get();
        var found = new ConcurrentDictionary<string, XpicoDeviceInfo>(StringComparer.Ordinal);
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var sockets = OpenSockets(networks, options.Warning);
        var receivers = sockets
            .Select(s => Task.Run(() => ReceiveLoopAsync(s, networks, found, stop.Token), CancellationToken.None))
            .ToArray();

        try
        {
            await SendQueriesAsync(sockets, options, ct).ConfigureAwait(false);
            // 等待应答；超时较长时每 2 秒补发一轮广播，照顾晚开机或防火墙缓存过期的设备
            var deadline = DateTime.UtcNow + options.Timeout;
            while (true)
            {
                var left = deadline - DateTime.UtcNow;
                if (left <= TimeSpan.Zero) break;
                var step = left < TimeSpan.FromSeconds(2) ? left : TimeSpan.FromSeconds(2);
                await Task.Delay(step, ct).ConfigureAwait(false);
                if (options.Broadcast && deadline - DateTime.UtcNow > TimeSpan.FromSeconds(1))
                    await SendQueriesAsync(sockets, options, ct, roundsOverride: 1, targetsOverride: Array.Empty<IPAddress>()).ConfigureAwait(false);
            }
        }
        finally
        {
            stop.Cancel();
            foreach (var item in sockets)
            {
                try { item.Socket.Dispose(); } catch { }
            }
            try { await Task.WhenAll(receivers).ConfigureAwait(false); } catch { }
        }

        var list = found.Values.ToList();
        list.Sort((a, b) =>
        {
            var cmp = IPv4.ToUInt(IPAddress.Parse(a.IpAddress)).CompareTo(IPv4.ToUInt(IPAddress.Parse(b.IpAddress)));
            return cmp != 0 ? cmp : string.CompareOrdinal(a.MacAddress, b.MacAddress);
        });
        return list;
    }

    private static List<SocketInfo> OpenSockets(IReadOnlyList<LocalNetwork> networks, Action<string>? warn)
    {
        // 一个绑定 0.0.0.0 的套接字负责 255.255.255.255 与单播目标；
        // 每个本机网卡地址各开一个，避免 Windows 只从一个网卡发出广播。
        var list = new List<SocketInfo> { new(NewSocket(IPAddress.Any), null) };
        foreach (var network in networks)
        {
            try { list.Add(new(NewSocket(network.Address), network)); }
            catch (SocketException ex) { warn?.Invoke($"{network}: {ex.Message}"); }
        }
        return list;
    }

    private static Socket NewSocket(IPAddress bindAddress)
    {
        var socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp) { EnableBroadcast = true };
        if (OperatingSystem.IsWindows())
        {
            // 否则单播目标返回 ICMP 端口不可达时 ReceiveFrom 会抛 ConnectionReset
            const int SIO_UDP_CONNRESET = -1744830452;
            try { socket.IOControl(SIO_UDP_CONNRESET, [0, 0, 0, 0], null); } catch { }
        }
        socket.Bind(new IPEndPoint(bindAddress, 0));
        return socket;
    }

    private static async Task SendQueriesAsync(
        IReadOnlyList<SocketInfo> sockets,
        XpicoScanOptions options,
        CancellationToken ct,
        int? roundsOverride = null,
        IReadOnlyList<IPAddress>? targetsOverride = null)
    {
        var query = LantronixDiscoveryProtocol.Query.ToArray();
        var any = sockets[0].Socket;
        var warned = new HashSet<string>(StringComparer.Ordinal);
        var targets = targetsOverride ?? options.Targets ?? Array.Empty<IPAddress>();

        async Task SendAsync(Socket socket, IPAddress to, string? label)
        {
            try
            {
                await socket.SendToAsync(query, SocketFlags.None, new IPEndPoint(to, options.Port), ct).ConfigureAwait(false);
            }
            catch (SocketException ex)
            {
                if (label != null && warned.Add(label)) options.Warning?.Invoke($"{label}: {ex.Message}");
            }
        }

        var rounds = Math.Max(1, roundsOverride ?? options.Rounds);
        for (var round = 0; round < rounds; round++)
        {
            if (round > 0) await Task.Delay(options.RoundInterval, ct).ConfigureAwait(false);

            if (options.Broadcast)
            {
                await SendAsync(any, IPAddress.Broadcast, "255.255.255.255").ConfigureAwait(false);
                foreach (var item in sockets.Skip(1))
                {
                    await SendAsync(item.Socket, IPAddress.Broadcast, null).ConfigureAwait(false);
                    if (item.Network != null && item.Network.PrefixLength < 31)
                        await SendAsync(item.Socket, item.Network.Broadcast, item.Network.Broadcast.ToString()).ConfigureAwait(false);
                }
            }

            var i = 0;
            foreach (var target in targets)
            {
                await SendAsync(any, target, null).ConfigureAwait(false);
                if (++i % 64 == 0) await Task.Delay(5, ct).ConfigureAwait(false);
            }
        }
    }

    private static async Task ReceiveLoopAsync(
        SocketInfo info,
        IReadOnlyList<LocalNetwork> networks,
        ConcurrentDictionary<string, XpicoDeviceInfo> found,
        CancellationToken ct)
    {
        var buffer = new byte[1500];
        EndPoint any = new IPEndPoint(IPAddress.Any, 0);
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var result = await info.Socket.ReceiveFromAsync(buffer, SocketFlags.None, any, ct).ConfigureAwait(false);
                var from = ((IPEndPoint)result.RemoteEndPoint).Address.MapToIPv4();
                if (!LantronixDiscoveryProtocol.TryParseReply(buffer.AsSpan(0, result.ReceivedBytes), out var mac, out var deviceId)) continue;

                var ipText = from.ToString();
                var macText = LantronixDiscoveryProtocol.FormatMac(mac);
                var network = LocalNetworks.Find(networks, from);
                var device = new XpicoDeviceInfo(
                    ipText,
                    macText,
                    deviceId,
                    network?.InterfaceName,
                    network != null || IPAddress.IsLoopback(from),
                    buffer.AsSpan(0, result.ReceivedBytes).ToArray(),
                    DateTimeOffset.Now);
                found.TryAdd(ipText + "|" + macText, device);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException ex) when (ex.SocketErrorCode is SocketError.ConnectionReset or SocketError.MessageSize) { }
            catch (SocketException) { break; }
        }
    }
}
