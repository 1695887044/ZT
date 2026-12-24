namespace XpicoSimulator;

public sealed class XpicoSimulatorOptions
{
    /// <summary>模拟设备 MAC（Lantronix OUI 00-80-A3）。</summary>
    public string MacAddress { get; set; } = "00-80-A3-12-34-56";

    /// <summary>发现应答第 8~9 字节的设备代号，仅用于离线验证。</summary>
    public string DeviceId { get; set; } = "X2";

    public string HttpBindAddress { get; set; } = "127.0.0.1";
    public int HttpPort { get; set; } = 18080;

    public bool EnableLdp { get; set; } = true;
    public string LdpBindAddress { get; set; } = "0.0.0.0";
    public int LdpPort { get; set; } = 30718;

    public string Username { get; set; } = "admin";
    public string Password { get; set; } = "PASSWORD";
    public string Realm { get; set; } = "xPico 240";
}
