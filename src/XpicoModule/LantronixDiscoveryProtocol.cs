using System.Net.NetworkInformation;
using System.Text;

namespace XpicoModule;

/// <summary>
/// Lantronix Discovery Protocol（LDP，UDP 30718 / 0x77FE）的最小实现。
/// 查询：4 字节 00 00 00 F6；应答：30 字节，以 00 00 00 F7 开头，第 24~29 字节为 MAC。
/// </summary>
public static class LantronixDiscoveryProtocol
{
    public const int Port = 30718;
    public const int ReplyLength = 30;
    public const int DeviceIdOffset = 8;
    public const int DeviceIdLength = 2;
    public const int MacOffset = 24;

    public static ReadOnlySpan<byte> Query => [0x00, 0x00, 0x00, 0xF6];

    public static bool TryParseReply(ReadOnlySpan<byte> packet, out PhysicalAddress mac, out string? deviceId)
    {
        mac = PhysicalAddress.None;
        deviceId = null;
        if (packet.Length < ReplyLength) return false;
        if (packet[0] != 0x00 || packet[1] != 0x00 || packet[2] != 0x00 || packet[3] != 0xF7) return false;

        mac = new PhysicalAddress(packet.Slice(MacOffset, 6).ToArray());
        var idBytes = packet.Slice(DeviceIdOffset, DeviceIdLength);
        if (idBytes[0] >= 0x20 && idBytes[0] < 0x7F && idBytes[1] >= 0x20 && idBytes[1] < 0x7F)
            deviceId = Encoding.ASCII.GetString(idBytes);
        return true;
    }

    /// <summary>Lantronix 的 MAC OUI 前缀为 00-80-A3。</summary>
    public static bool IsLantronixOui(PhysicalAddress mac)
    {
        var bytes = mac.GetAddressBytes();
        return bytes.Length == 6 && bytes[0] == 0x00 && bytes[1] == 0x80 && bytes[2] == 0xA3;
    }

    public static string FormatMac(PhysicalAddress mac)
        => string.Join("-", mac.GetAddressBytes().Select(b => b.ToString("X2")));
}
