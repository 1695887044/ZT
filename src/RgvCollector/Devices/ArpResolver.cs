using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using RgvCollector.Config;

namespace RgvCollector.Devices;

/// <summary>
/// 由对端 IPv4 取网卡 MAC（Windows SendARP，只对同网段有效）。
/// 回环 / 跨网段 / 非 Windows 取不到时返回空串，由调用方回退到协议身份或 IP。
/// </summary>
internal static class ArpResolver
{
    [DllImport("iphlpapi.dll", ExactSpelling = true)]
    private static extern int SendARP(uint destIp, uint srcIp, byte[] macAddress, ref uint length);

    public static string Resolve(IPAddress? ip)
    {
        try
        {
            if (!OperatingSystem.IsWindows()) return "";
            if (ip == null || ip.AddressFamily != AddressFamily.InterNetwork) return "";
            if (IPAddress.IsLoopback(ip)) return "";
            var bytes = ip.GetAddressBytes();
            if (bytes[0] == 127 || bytes[0] == 0) return "";
            uint dest = BitConverter.ToUInt32(bytes, 0);
            var mac = new byte[6];
            uint len = 6;
            var err = SendARP(dest, 0, mac, ref len);
            if (err != 0 || len < 6) return "";
            return MacAddress.Normalize(string.Join("-", mac.Take(6).Select(b => b.ToString("X2"))));
        }
        catch
        {
            return "";
        }
    }
}
