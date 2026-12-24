using System.Text;

namespace RgvCollector.Config;

/// <summary>
/// 一台「逻辑设备」（别名实体）的底层硬件身份：xPico 有线 / 无线网卡的 MAC 列表，
/// 以及它在各协议下出现过的身份值（小车ID / 设备ID）。
/// 运行态、历史、原始报文、绑定配置都以 Key（别名）为准，不再随协议或网卡切换而变。
/// </summary>
public sealed class DeviceIdentity
{
    /// <summary>逻辑设备键（别名）：一律使用唯一的小车ID / 设备ID。</summary>
    public string Key { get; set; } = "";
    /// <summary>该逻辑设备见过的接口 MAC（xPico 有线 / Wi-Fi 等，可多个）。</summary>
    public List<string> Macs { get; set; } = new();
    /// <summary>该逻辑设备在各协议下解析出的身份字段值（小车ID / 设备ID）。</summary>
    public List<string> Ids { get; set; } = new();
}

public sealed class DeviceIdentityDocument
{
    public List<DeviceIdentity> Identities { get; set; } = new();
}

/// <summary>MAC 地址规范化：统一存成 AA-BB-CC-DD-EE-FF。</summary>
public static class MacAddress
{
    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        var hex = new StringBuilder(12);
        foreach (var ch in value.Trim())
        {
            if (Uri.IsHexDigit(ch)) { if (hex.Length >= 12) return ""; hex.Append(char.ToUpperInvariant(ch)); }
            else if (ch is '-' or ':' or '.' or ' ') continue;
            else return "";
        }
        if (hex.Length != 12) return "";
        var s = hex.ToString();
        return $"{s[..2]}-{s[2..4]}-{s[4..6]}-{s[6..8]}-{s[8..10]}-{s[10..12]}";
    }

    public static bool IsValid(string? value) => Normalize(value).Length > 0;
}
