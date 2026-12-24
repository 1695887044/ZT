using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace XpicoModule;

/// <summary>本机一个 IPv4 网卡地址及其子网广播地址。</summary>
public sealed record LocalNetwork(string InterfaceName, int InterfaceIndex, IPAddress Address, IPAddress Mask)
{
    public int PrefixLength => IPv4.PrefixLength(Mask);
    public IPAddress Broadcast => IPv4.FromUInt(IPv4.ToUInt(Address) | ~IPv4.ToUInt(Mask));
    public bool Contains(IPAddress ip) => IPv4.SameSubnet(Address, ip, Mask);
    public override string ToString() => $"{InterfaceName} ({Address}/{PrefixLength})";
}

public static class LocalNetworks
{
    /// <summary>枚举所有已启用的 IPv4 网卡地址（排除回环）。</summary>
    public static IReadOnlyList<LocalNetwork> Get()
    {
        var list = new List<LocalNetwork>();
        NetworkInterface[] nics;
        try { nics = NetworkInterface.GetAllNetworkInterfaces(); }
        catch (NetworkInformationException) { return list; }

        foreach (var nic in nics)
        {
            if (nic.OperationalStatus != OperationalStatus.Up && nic.OperationalStatus != OperationalStatus.Unknown) continue;
            if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;

            IPInterfaceProperties props;
            int index = -1;
            try
            {
                props = nic.GetIPProperties();
                index = props.GetIPv4Properties()?.Index ?? -1;
            }
            catch (Exception ex) when (ex is NetworkInformationException or PlatformNotSupportedException) { continue; }

            foreach (var ua in props.UnicastAddresses)
            {
                if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                if (IPAddress.IsLoopback(ua.Address)) continue;
                var mask = ua.IPv4Mask;
                if (mask == null || mask.Equals(IPAddress.Any)) mask = IPv4.MaskFromPrefix(ua.PrefixLength);
                list.Add(new LocalNetwork(nic.Name, index, ua.Address, mask));
            }
        }
        return list;
    }

    public static LocalNetwork? Find(IEnumerable<LocalNetwork> networks, IPAddress ip)
        => networks.Where(n => n.Contains(ip)).OrderByDescending(n => n.PrefixLength).FirstOrDefault();
}

public static class IPv4
{
    public static uint ToUInt(IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return (uint)(b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]);
    }

    public static IPAddress FromUInt(uint value)
        => new([(byte)(value >> 24), (byte)(value >> 16), (byte)(value >> 8), (byte)value]);

    public static IPAddress MaskFromPrefix(int prefix)
        => FromUInt(prefix <= 0 ? 0u : prefix >= 32 ? uint.MaxValue : uint.MaxValue << (32 - prefix));

    public static int PrefixLength(IPAddress mask)
        => System.Numerics.BitOperations.PopCount(ToUInt(mask));

    public static bool SameSubnet(IPAddress a, IPAddress b, IPAddress mask)
    {
        if (a.AddressFamily != AddressFamily.InterNetwork || b.AddressFamily != AddressFamily.InterNetwork) return false;
        var m = ToUInt(mask);
        return (ToUInt(a) & m) == (ToUInt(b) & m);
    }
}
