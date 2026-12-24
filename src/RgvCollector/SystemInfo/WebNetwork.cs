using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace RgvCollector.SystemInfo;

public sealed record WebNetwork(string Name, string Description, string Address, bool IsPrivate)
{
    public bool Loopback => false; // 保留原网卡接口字段，枚举时已排除回环。

    public static bool IsPrivateIPv4(IPAddress address) => address.GetAddressBytes() is
        [10, _, _, _] or [172, >= 16 and <= 31, _, _] or [192, 168, _, _];

    public static IReadOnlyList<WebNetwork> Available()
    {
        var items = new List<WebNetwork>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            IPInterfaceProperties properties;
            try { properties = nic.GetIPProperties(); }
            catch (NetworkInformationException) { continue; } // 枚举期间拔出网卡。
            foreach (var entry in properties.UnicastAddresses)
            {
                var ip = entry.Address;
                if (ip.AddressFamily != AddressFamily.InterNetwork || IPAddress.IsLoopback(ip) ||
                    ip.Equals(IPAddress.Any) || ip.GetAddressBytes() is [169, 254, _, _]) continue;
                items.Add(new(nic.Name, nic.Description, ip.ToString(), IsPrivateIPv4(ip)));
            }
        }
        return items.DistinctBy(x => x.Address).OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(x => x.Address, StringComparer.OrdinalIgnoreCase).ToArray();
    }
}
