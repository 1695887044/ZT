using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using XpicoModule;
using XpicoSimulator;

Console.OutputEncoding = Encoding.UTF8;

var failures = new List<string>();
var passed = 0;

void Check(bool condition, string name, string? detail = null)
{
    if (condition)
    {
        passed++;
        Console.WriteLine($"[PASS] {name}");
    }
    else
    {
        failures.Add(name);
        Console.WriteLine($"[FAIL] {name}{(string.IsNullOrEmpty(detail) ? "" : " — " + detail)}");
    }
}

/* ================= 1. LDP 报文解析 ================= */
{
    var packet = new byte[30];
    packet[3] = 0xF7;
    packet[8] = (byte)'X';
    packet[9] = (byte)'2';
    byte[] macBytes = [0x00, 0x80, 0xA3, 0x12, 0x34, 0x56];
    Array.Copy(macBytes, 0, packet, 24, 6);

    var ok = LantronixDiscoveryProtocol.TryParseReply(packet, out var mac, out var deviceId);
    Check(ok && LantronixDiscoveryProtocol.FormatMac(mac) == "00-80-A3-12-34-56" && deviceId == "X2" && LantronixDiscoveryProtocol.IsLantronixOui(mac),
        "LDP 应答解析：MAC 位于 24~29 字节、设备代号位于 8~9 字节");
    Check(!LantronixDiscoveryProtocol.TryParseReply(packet.AsSpan(0, 29), out _, out _), "LDP 应答长度不足 30 字节应判定无效");

    packet[3] = 0xF6;
    Check(!LantronixDiscoveryProtocol.TryParseReply(packet, out _, out _), "LDP 报文头不是 F7 应判定无效");
}

/* ================= 2. 配置校验 ================= */
{
    var missingHost = false;
    try { new XpicoTunnelConfig { Mode = XpicoTunnelMode.Client, ServerHost = "" }.Validate(); }
    catch (ArgumentException) { missingHost = true; }
    Check(missingHost, "客户端模式缺少服务器地址时校验失败");

    var badPort = false;
    try { new XpicoTunnelConfig { Mode = XpicoTunnelMode.Server, LocalPort = 70000 }.Validate(); }
    catch (ArgumentException) { badPort = true; }
    Check(badPort, "服务端模式端口越界时校验失败");
}

/* ================= 3. UDP 发现（针对模拟器） ================= */
{
    var udpPort = GetFreeUdpPort();
    var httpPort = GetFreeTcpPort();
    var simOptions = new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-AA-BB-CC",
        DeviceId = "X2",
        HttpPort = httpPort,
        EnableLdp = true,
        LdpPort = udpPort,
        LdpBindAddress = "127.0.0.1"
    };
    await using var sim = await XpicoSimulatorHost.StartAsync(simOptions);

    var discovery = new XpicoDiscoveryService();
    var warnings = new List<string>();
    var devices = await discovery.ScanAsync(new XpicoScanOptions
    {
        Broadcast = false,
        Targets = [IPAddress.Loopback],
        Port = udpPort,
        Rounds = 2,
        RoundInterval = TimeSpan.FromMilliseconds(80),
        Timeout = TimeSpan.FromMilliseconds(500),
        Warning = warnings.Add
    });

    var found = devices.FirstOrDefault(d => d.MacAddress == "00-80-A3-AA-BB-CC");
    Check(found != null && found.IpAddress == "127.0.0.1" && found.DeviceId == "X2",
        "UDP 发现：向目标发送 LDP 查询并收到模拟 xPico 的应答", warnings.Count > 0 ? string.Join("; ", warnings) : null);
}

/* ================= 3.1 广播发现路径（默认扫描方式） ================= */
{
    var udpPort = GetFreeUdpPort();
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-AA-BB-DD",
        HttpPort = httpPort,
        EnableLdp = true,
        LdpPort = udpPort,
        LdpBindAddress = "0.0.0.0"
    });

    var discovery = new XpicoDiscoveryService();
    var devices = await discovery.ScanAsync(new XpicoScanOptions
    {
        Broadcast = true,
        Targets = [],
        Port = udpPort,
        Rounds = 2,
        RoundInterval = TimeSpan.FromMilliseconds(100),
        Timeout = TimeSpan.FromMilliseconds(700)
    });
    var found = devices.FirstOrDefault(d => d.MacAddress == "00-80-A3-AA-BB-DD");
    Check(found != null, "广播发现：向广播地址发送 LDP 查询并收到应答");
}

/* ================= 4. Web API Digest 认证与导入导出 ================= */
{
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-00-00-01",
        HttpPort = httpPort,
        EnableLdp = false
    });

    var credentials = new XpicoCredentials { Username = "admin", Password = "PASSWORD" };
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        var configXml = await client.ExportConfigAsync();
        Check(configXml.Contains("Tunnel Accept") && configXml.Contains("20001"),
            "Web API Digest 认证导出配置成功（默认 Accept / 20001 / TCP）");
    }

    var authFailed = false;
    using (var badClient = new XpicoWebApiClient(sim.BaseUri, new XpicoCredentials { Username = "admin", Password = "WRONG" }))
    {
        try { await badClient.ExportConfigAsync(); }
        catch (XpicoApiException ex) { authFailed = ex.StatusCode == HttpStatusCode.Unauthorized; }
    }
    Check(authFailed, "Web API 密码错误时抛出 401 认证异常");

    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        const string partialXml = """
<?xml version="1.0" standalone="yes"?>
<configrecord version="0.1.0.1">
  <configgroup name="Tunnel Accept" instance="1">
    <configitem name="Local Port"><value>20002</value></configitem>
  </configgroup>
</configrecord>
""";
        await client.ImportConfigAsync(partialXml);
        await client.SaveAsync();
        var exported = await client.ExportConfigAsync("Tunnel Accept:1");
        var state = XpicoConfigBuilder.ParseTunnelState(exported);
        Check(state.AcceptLocalPort == "20002" && state.AcceptMode == "Always",
            "部分 XML 导入只修改指定字段，Save 后回读一致");
    }
}

/* ================= 4.1 导入遇到瞬时断连时自动重试一次 ================= */
{
    var handler = new FlakyImportHandler();
    using var http = new HttpClient(handler);
    using var client = new XpicoWebApiClient(new Uri("http://127.0.0.1/"), new XpicoCredentials(), http);

    await client.ImportConfigAsync("""<?xml version="1.0"?><configrecord version="0.1.0.1" />""");
    Check(handler.Attempts == 2, "导入遇到瞬时断连时自动重试一次并成功", $"attempts={handler.Attempts}");
}

/* ================= 4.1b 标准导入方式被设备断开时，退回到无引号 boundary 的 multipart ================= */
{
    var handler = new SwitchImportHandler(failCount: 2);
    using var http = new HttpClient(handler);
    using var client = new XpicoWebApiClient(new Uri("http://127.0.0.1/"), new XpicoCredentials(), http);

    await client.ImportConfigAsync("""<?xml version="1.0"?><configrecord version="0.1.0.1" />""");
    Check(handler.Attempts == 3, "标准 multipart 连续两次被断开后改用第二种提交方式成功", $"attempts={handler.Attempts}");
    Check(client.LastImportVariant != null && client.LastImportVariant.Contains("无引号"),
        "记录实际成功的导入方式", client.LastImportVariant ?? "(null)");
    Check(handler.ContentTypes[2].Contains("multipart/form-data") && !handler.ContentTypes[2].Contains("boundary=\""),
        "第二种方式是 boundary 不带引号的 multipart", handler.ContentTypes[2]);
    Check(handler.Bodies[2].Contains("name=\"configrecord\""), "第二种方式带 configrecord 字段名");
}

/* ================= 4.1c 四种导入方式都被断开时给出汇总错误 ================= */
{
    var handler = new SwitchImportHandler(failCount: 99);
    using var http = new HttpClient(handler);
    using var client = new XpicoWebApiClient(new Uri("http://127.0.0.1/"), new XpicoCredentials(), http);

    var error = "";
    try
    {
        await client.ImportConfigAsync("""<?xml version="1.0"?><configrecord version="0.1.0.1" />""");
    }
    catch (XpicoApiException ex)
    {
        error = ex.Message;
        Check(ex.IsTransportFailure, "汇总错误标记为连接层失败", ex.Message);
    }
    Check(handler.Attempts == 5, "四种方式共发出 5 次导入请求（标准方式重试 1 次）", $"attempts={handler.Attempts}");
    Check(error.Contains("4 种提交方式"), "汇总错误列出试过的提交方式数量", error.Length > 200 ? error[..200] : error);
}

/* ================= 4.5 只改 Host 4，其它配置保持原样 ================= */
{
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-00-00-03",
        HttpPort = httpPort,
        EnableLdp = false
    });

    var credentials = new XpicoCredentials();
    var provisioning = new XpicoProvisioningService();

    // 模拟器默认只有 Host 1：目标 Host 不存在时必须失败且不写配置
    var missingHost = await provisioning.ConfigureHostAsync(sim.BaseUri, 4, "192.168.1.112", 30002, "TCP", credentials);
    Check(!missingHost.Success && missingHost.Message.Contains("Host 4"),
        "设备上没有目标 Host 时直接失败、不写入配置", missingHost.Message);

    // 还原工程现场：Host 1~3 为固定 IP，Host 4 有 Initial Send / Local Port 等既有值
    string beforeXml;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        const string siteXml = """
<?xml version="1.0" standalone="yes"?>
<configrecord version="0.1.0.1">
  <configgroup name="Tunnel Connect" instance="1">
    <configitem name="Host" instance="1">
      <value name="Address">192.168.1.253</value>
      <value name="Port">30000</value>
      <value name="Protocol">TCP</value>
    </configitem>
    <configitem name="Host" instance="2">
      <value name="Address">192.168.1.112</value>
      <value name="Port">30000</value>
      <value name="Protocol">TCP</value>
    </configitem>
    <configitem name="Host" instance="3">
      <value name="Address">192.168.1.112</value>
      <value name="Port">30001</value>
      <value name="Protocol">TCP</value>
    </configitem>
    <configitem name="Host" instance="4">
      <value name="Address"></value>
      <value name="Port"></value>
      <value name="Protocol">TCP</value>
      <value name="Initial Send"></value>
      <value name="Local Port">&lt;Random&gt;</value>
    </configitem>
    <configitem name="Mode"><value>Disable</value></configitem>
    <configitem name="Connections"><value>Simultaneous</value></configitem>
  </configgroup>
</configrecord>
""";
        await client.ImportConfigAsync(siteXml);
        await client.SaveAsync();
        beforeXml = await client.ExportConfigAsync();
    }

    var beforeValues = XpicoConfigBuilder.ParseConfigValues(beforeXml);
    var host4Before = XpicoConfigBuilder.ParseHostValues(beforeXml, 4)!;
    Check(host4Before.Any(v => v.Key == "Local Port"),
        "测试前置：Host 4 带 Initial Send / Local Port 等既有值");

    var result = await provisioning.ConfigureHostAsync(sim.BaseUri, 4, "192.168.1.112", 30002, "TCP", credentials);
    Check(result.Success, "只改 Host 4：配置成功并通过回读校验", result.Message);
    Check(result.SubmittedXml.Contains("instance=\"4\"")
          && !result.SubmittedXml.Contains("Tunnel Accept")
          && !result.SubmittedXml.Contains("name=\"Line\"")
          && !result.SubmittedXml.Contains("name=\"Mode\""),
        "下发的 XML 只含 Tunnel Connect 下的 Host 4，不含 Line / Tunnel Accept / Connect Mode");

    string afterXml;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
        afterXml = await client.ExportConfigAsync();

    var host4After = XpicoConfigBuilder.ParseHostValues(afterXml, 4)!
        .ToDictionary(v => v.Key, v => v.Value, StringComparer.OrdinalIgnoreCase);
    Check(host4After.GetValueOrDefault("Address") == "192.168.1.112"
          && host4After.GetValueOrDefault("Port") == "30002"
          && host4After.GetValueOrDefault("Protocol") == "TCP",
        "Host 4 的 Address / Port / Protocol 已更新");
    Check(host4After.GetValueOrDefault("Local Port") == "<Random>",
        "Host 4 原有的 Initial Send / Local Port 原样保留");

    var firstChanges = XpicoConfigBuilder.DiffConfigValues(beforeValues, XpicoConfigBuilder.ParseConfigValues(afterXml));
    Check(firstChanges.Count == 2 && firstChanges.All(k => k.Contains("/host|4/", StringComparison.OrdinalIgnoreCase)),
        "整份配置比对：只改 Host 4 时仅地址与端口变化（协议原本就是 TCP）", string.Join("; ", firstChanges));

    // 再改一次协议，验证协议也真的写进设备，且除 Host 4 外仍无其它变化
    var protocolResult = await provisioning.ConfigureHostAsync(sim.BaseUri, 4, "192.168.1.112", 30002, "TCP AES", credentials);
    Check(protocolResult.Success, "只改 Host 4：协议改为 TCP AES 成功", protocolResult.Message);

    string finalXml;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
        finalXml = await client.ExportConfigAsync();
    var finalChanges = XpicoConfigBuilder.DiffConfigValues(beforeValues, XpicoConfigBuilder.ParseConfigValues(finalXml));
    Check(finalChanges.Count == 3 && finalChanges.All(k => k.Contains("/host|4/", StringComparison.OrdinalIgnoreCase)),
        "整份配置比对：累计只有 Host 4 的 Address/Port/Protocol 三项变化", string.Join("; ", finalChanges));

    var host1After = XpicoConfigBuilder.ParseHostValues(finalXml, 1)!
        .ToDictionary(v => v.Key, v => v.Value, StringComparer.OrdinalIgnoreCase);
    Check(host1After.GetValueOrDefault("Address") == "192.168.1.253"
          && host1After.GetValueOrDefault("Port") == "30000",
        "Host 1（工程指定 IP）未被改动");

    var outOfRange = await provisioning.ConfigureHostAsync(sim.BaseUri, 5, "192.168.1.9", 1000, "TCP", credentials);
    Check(!outOfRange.Success && outOfRange.Message.Contains("1~4"),
        "Host 实例号越界时返回失败", outOfRange.Message);
}

/* ================= 4.5b 回退报文：整组隧道 XML（Line + Tunnel Accept + Tunnel Connect，只换 Host:N） ================= */
{
    const string exported = """
<?xml version="1.0" standalone="yes"?>
<configrecord version="0.1.0.1">
  <configgroup name="Line" instance="1">
    <configitem name="Protocol"><value>Tunnel</value></configitem>
    <configitem name="Baud Rate"><value>115200</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Accept" instance="1">
    <configitem name="Mode"><value>Disable</value></configitem>
    <configitem name="Local Port"><value>20001</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Connect" instance="1">
    <configitem name="Mode"><value>Always</value></configitem>
    <configitem name="Host" instance="4">
      <value name="Address">10.10.56.1</value>
      <value name="Port">30000</value>
      <value name="Protocol">TCP</value>
      <value name="Initial Send"></value>
    </configitem>
    <configitem name="Host" instance="1">
      <value name="Address">192.168.1.253</value>
    </configitem>
  </configgroup>
</configrecord>
""";
    var merged = XpicoConfigBuilder.MergeHostValues(
        XpicoConfigBuilder.ParseHostValues(exported, 4)!, "10.10.56.236", 30000, "TCP");
    var xml = XpicoConfigBuilder.BuildHostWithTunnelXml(exported, 4, merged);

    var host4 = XpicoConfigBuilder.ParseHostValues(xml, 4)!;
    Check(host4.Any(p => p.Key == "Address" && p.Value == "10.10.56.236")
          && host4.Any(p => p.Key == "Initial Send"),
        "回退报文：Host 4 换成新地址且其余值保留");
    Check(XpicoConfigBuilder.ParseHostValues(xml, 1)!.Any(p => p.Key == "Address" && p.Value == "192.168.1.253"),
        "回退报文：其它 Host 原样带回");
    Check(XpicoConfigBuilder.ReadConfigValue(xml, "Tunnel Connect", "1", "Mode", "", "") == "Always"
          && XpicoConfigBuilder.ReadConfigValue(xml, "Line", "1", "Baud Rate", "", "") == "115200"
          && XpicoConfigBuilder.ReadConfigValue(xml, "Tunnel Accept", "1", "Local Port", "", "") == "20001",
        "回退报文：Line / Tunnel Accept / Tunnel Connect 的非 Host 项取自导出");
    Check(!xml.Contains("WLAN Profile") && !xml.Contains("Interface"),
        "回退报文不含无线/接口配置组");
}

/* ================= 4.5c 设备只拒绝「只导 Host」的 XML 时，自动回退整组隧道 XML 完成只改 Host ================= */
{
    var handler = new FakeHostDeviceHandler();
    using var http = new HttpClient(handler);
    var service = new XpicoProvisioningService
    {
        ClientFactory = (uri, creds) => new XpicoWebApiClient(uri, creds, http)
    };

    var result = await service.ConfigureHostAsync(
        new Uri("http://127.0.0.1/"), 4, "10.10.56.236", 30000, "TCP", new XpicoCredentials());

    Check(handler.HostOnlyImports > 0, "先按旧方式试了「只导 Host」的 XML", $"hostOnly={handler.HostOnlyImports}");
    Check(result.Success, "整组隧道 XML 回退后成功", result.Message);
    Check(result.SubmittedXml.Contains("name=\"Line\""), "最终提交的 XML 是整组隧道结构");
    Check(handler.Host4Address == "10.10.56.236" && handler.Saves == 1,
        "回退写入生效且只 Save 一次", $"addr={handler.Host4Address}; saves={handler.Saves}");
    Check(result.Message.Contains("整组隧道"), "结果说明里写清用了回退方式", result.Message);
}

/* ================= 4.6 读取设备当前配置与状态 ================= */
{
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-00-00-04",
        HttpPort = httpPort,
        EnableLdp = false
    });

    var provisioning = new XpicoProvisioningService();
    var read = await provisioning.ReadDeviceAsync(sim.BaseUri, new XpicoCredentials());
    Check(read.Success && read.Config != null, "读取设备当前配置成功", read.Message);
    Check(read.Config is { LineProtocol: "Tunnel", AcceptMode: "Always", AcceptLocalPort: "20001", ConnectMode: "Disable" },
        "回读 Line 1 = Tunnel、Tunnel Accept = Always/20001、Tunnel Connect = Disable");
    Check(read.Config is { Hosts.Count: 1 } && read.Config.Hosts[0].Instance == 1,
        "回读 Host 列表：默认只有 Host 1");
    Check(read.Status is { ProductType: "xPico 240", MacAddress: "00-80-A3-00-00-04" },
        "读取设备状态：型号 xPico 240、MAC 与设备一致", read.Status?.FirmwareVersion);

    var badRead = await provisioning.ReadDeviceAsync(sim.BaseUri, new XpicoCredentials { Username = "admin", Password = "WRONG" });
    Check(!badRead.Success && badRead.Message.Contains("认证失败"), "读取时密码错误返回认证失败", badRead.Message);
}

/* ================= 4.7 扩展读取：配置核对组、状态组、隧道实时连接 ================= */
{
    // 结构与真机 xPico 240（固件 5.7.0.0R7）导出的片段一致：配置组用 configgroup/configitem，
    // 状态组用 statusgroup/statusitem，带名字的 value 用 name 属性。
    const string configXml = """
<?xml version="1.0" standalone="yes"?>
<configrecord version="0.1.0.1">
  <configgroup name="Line" instance="1">
    <configitem name="Protocol"><value>Tunnel</value></configitem>
    <configitem name="State"><value>Enabled</value></configitem>
    <configitem name="Baud Rate"><value>115200 bits per second</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Accept" instance="1">
    <configitem name="Mode"><value>Always</value></configitem>
    <configitem name="Local Port"><value>20000</value></configitem>
    <configitem name="Protocol"><value>TCP</value></configitem>
    <configitem name="Multiple Connections"><value>Disabled</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Connect" instance="1">
    <configitem name="Mode"><value>Always</value></configitem>
    <configitem name="Connections"><value>Simultaneous</value></configitem>
    <configitem name="Host" instance="1">
      <value name="Address">192.168.1.253</value>
      <value name="Port">30000</value>
      <value name="Protocol">TCP</value>
    </configitem>
    <configitem name="Host" instance="2">
      <value name="Address">192.168.1.112</value>
      <value name="Port">30000</value>
      <value name="Protocol">TCP</value>
    </configitem>
  </configgroup>
  <configgroup name="XML Import Control">
    <configitem name="Missing Values"><value>Set to Default</value></configitem>
    <configitem name="Reboot"><value>Disabled</value></configitem>
    <configitem name="Delete WLAN Profiles"><value>Enabled</value></configitem>
  </configgroup>
  <configgroup name="Interface" instance="wlan0">
    <configitem name="DHCP Client"><value>Disabled</value></configitem>
    <configitem name="IP Address"><value>192.168.1.111/24</value></configitem>
  </configgroup>
  <configgroup name="WLAN Profile" instance="ZTRGV_FNS_B4">
    <configitem name="Basic.Network Name"><value>ZTRGV_FNS_B4</value></configitem>
    <configitem name="Security.Suite"><value>WPA2</value></configitem>
    <configitem name="Security.WPAx Passphrase"><value>&lt;Configured&gt;</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Packing" instance="1">
    <configitem name="Mode"><value>Timeout</value></configitem>
    <configitem name="Timeout"><value>40 milliseconds</value></configitem>
  </configgroup>
</configrecord>
""";

    var config = XpicoConfigBuilder.ParseDeviceConfig(configXml);
    var importGroup = config.Groups.FirstOrDefault(g => g.Name == "XML Import Control");
    Check(importGroup != null && importGroup.Values.Any(v => v.Key == "Missing Values" && v.Value == "Set to Default"),
        "配置核对组读到 XML Import Control（Missing Values = Set to Default）",
        string.Join(", ", importGroup?.Values.Select(v => $"{v.Key}={v.Value}") ?? []));
    Check(config.Groups.Any(g => g.Name == "Interface" && g.Instance == "wlan0"),
        "配置核对组读到 Interface[wlan0]", $"组数 {config.Groups.Count}");
    var profile = config.Groups.FirstOrDefault(g => g.Name == "WLAN Profile");
    Check(profile != null && profile.Instance == "ZTRGV_FNS_B4" &&
          profile.Values.Any(v => v.Key == "Security.WPAx Passphrase" && v.Value == "<Configured>"),
        "配置核对组读到 WLAN Profile（密码为 <Configured>，不外泄）", profile?.Instance);

    const string statusXml = """
<?xml version="1.0" standalone="yes"?>
<statusrecord version="0.1.0.1">
  <statusgroup name="Device">
    <statusitem name="Product Type"><value>xPico 240</value></statusitem>
    <statusitem name="Product ID"><value>Y2</value></statusitem>
    <statusitem name="MAC Address"><value>00:80:A3:4D:8A:DE</value></statusitem>
    <statusitem name="Firmware Version"><value>5.7.0.0R7</value></statusitem>
    <statusitem name="Serial Number"><value>0080A34D8ADD</value></statusitem>
    <statusitem name="Uptime"><value>1 hour 29 minutes 4 seconds</value></statusitem>
    <statusitem name="Permanent Config"><value>Saved</value></statusitem>
    <statusitem name="Login Failures"><value>0</value></statusitem>
  </statusgroup>
  <statusgroup name="Clock">
    <statusitem name="Current Time"><value>2007-01-01 01:29:03</value></statusitem>
  </statusgroup>
  <statusgroup name="NTP">
    <statusitem name="Last Update Time"><value>Never</value></statusitem>
  </statusgroup>
  <statusgroup name="Interface" instance="wlan0">
    <statusitem name="Status"><value>Link up</value></statusitem>
    <statusitem name="Current">
      <value name="IP Address">192.168.1.111/24</value>
      <value name="Default Gateway">&lt;None&gt;</value>
      <value name="MTU">1500 bytes</value>
    </statusitem>
  </statusgroup>
  <statusgroup name="WLAN" instance="wlan0">
    <statusitem name="Connection State"><value>Connected</value></statusitem>
    <statusitem name="SSID"><value>ZTRGV_FNS_B4</value></statusitem>
    <statusitem name="Channel"><value>151</value></statusitem>
    <statusitem name="RSSI"><value>-57 dBm</value></statusitem>
    <statusitem name="SNR"><value>35 dB</value></statusitem>
  </statusgroup>
  <statusgroup name="Interface Counters" instance="wlan0">
    <statusitem name="Receive">
      <value name="Bytes">5550670</value>
      <value name="Errors">32102</value>
      <value name="Out-of-buffer Errors">32102</value>
    </statusitem>
  </statusgroup>
  <statusgroup name="Tunnel" instance="1">
    <statusitem name="Accept"><value>Waiting</value></statusitem>
    <statusitem name="Connect"><value>2 Active</value></statusitem>
    <statusitem name="Aggregate">
      <value name="Disconnects">1</value>
      <value name="Dropped Connects">1</value>
      <value name="Octets from Line">1151808</value>
    </statusitem>
    <statusitem name="Current Connection">
      <value name="Local Port">50296</value>
      <value name="Remote IP Address">192.168.1.253</value>
      <value name="Remote Port">30000</value>
      <value name="Octets from Line">772240</value>
      <value name="Octets from Network">96557</value>
      <value name="Uptime">34 minutes 26 seconds</value>
    </statusitem>
    <statusitem name="Current Connection">
      <value name="Local Port">52382</value>
      <value name="Remote IP Address">192.168.1.188</value>
      <value name="Remote Port">6000</value>
      <value name="Octets from Line">17248</value>
      <value name="Octets from Network">0</value>
      <value name="Uptime">46 seconds</value>
    </statusitem>
  </statusgroup>
  <statusgroup name="Line" instance="1">
    <statusitem name="Actual Baud"><value>115076 bits per second</value></statusitem>
    <statusitem name="Baud Error"><value>-0.10%</value></statusitem>
    <statusitem name="Receiver">
      <value name="Bytes">772128</value>
      <value name="Queued Bytes">0</value>
      <value name="Parity Errors">0</value>
      <value name="Framing Errors">0</value>
    </statusitem>
  </statusgroup>
</statusrecord>
""";

    var status = XpicoConfigBuilder.ParseDeviceStatus(statusXml, config.Hosts);
    Check(status is { WlanRssi: "-57 dBm", ClockTime: "2007-01-01 01:29:03", NtpLastUpdate: "Never", PermanentConfig: "Saved" },
        "状态摘要：RSSI / 时钟 / NTP / Permanent Config",
        $"{status.WlanRssi} · {status.ClockTime} · {status.NtpLastUpdate} · {status.PermanentConfig}");
    Check(status is { TunnelAcceptState: "Waiting", TunnelConnectState: "2 Active" },
        "Tunnel Accept/Connect 状态", $"{status.TunnelAcceptState} / {status.TunnelConnectState}");
    Check(status.Links.Count == 2, "Tunnel 实时连接读到 2 条", $"实际 {status.Links.Count}");
    Check(status.Links[0] is { HostInstance: 1, RemoteAddress: "192.168.1.253", OctetsFromLine: "772240" },
        "第一条连接按地址端口对上 Host 1", $"{status.Links[0].RemoteAddress}:{status.Links[0].RemotePort}");
    Check(status.Links[1].HostInstance == 0, "对不上 Host 的连接标记为未对应（HostInstance 0）",
        $"{status.Links[1].RemoteAddress}:{status.Links[1].RemotePort}");

    var counters = status.Groups.First(g => g.Name == "Interface Counters" && g.Instance == "wlan0");
    var oob = counters.Values.First(v => v.Key == "Receive.Out-of-buffer Errors").Value;
    Check(oob == "32102", "状态组读到无线接收缓冲溢出计数", oob);
    var line = status.Groups.First(g => g.Name == "Line" && g.Instance == "1");
    Check(line.Values.Any(v => v.Key == "Actual Baud" && v.Value == "115076 bits per second") &&
          line.Values.Any(v => v.Key == "Receiver.Parity Errors" && v.Value == "0"),
        "状态组读到串口实测波特率与错误计数");
}

/* ================= 4.8 网络参数下发：只写 Interface / WLAN Profile ================= */
{
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-00-00-05",
        HttpPort = httpPort,
        EnableLdp = false
    });

    var credentials = new XpicoCredentials();
    var provisioning = new XpicoProvisioningService();

    string baseline;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        baseline = await client.ExportConfigAsync(null, CancellationToken.None);
    }
    var baselineValues = XpicoConfigBuilder.ParseConfigValues(baseline);

    var ipChange = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget(XpicoConfigBuilder.WlanInterface, "Disabled", "192.168.1.188/24", "192.168.1.1"),
        credentials);
    Check(ipChange.Success && ipChange.Message.Contains("其它项未变"),
        "改 wlan0 的 IP 与默认网关成功，整份配置比对通过", ipChange.Message);
    Check(ipChange.ChangedKeys is { Count: > 0 } && ipChange.ChangedKeys.All(k => k.StartsWith("interface|wlan0/")),
        "只有 Interface wlan0 的值发生变化",
        ipChange.ChangedKeys == null ? "null" : string.Join("；", ipChange.ChangedKeys));
    Check(ipChange.ReadbackInterfaceValues != null
          && ipChange.ReadbackInterfaceValues.Any(v => v.Key == "IP Address" && v.Value.StartsWith("192.168.1.188/"))
          && ipChange.ReadbackInterfaceValues.Any(v => v.Key == "Default Gateway" && v.Value == "192.168.1.1"),
        "回读到新的 IP 与默认网关");

    string afterIp;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        afterIp = await client.ExportConfigAsync(null, CancellationToken.None);
    }
    var afterIpConfig = XpicoConfigBuilder.ParseDeviceConfig(afterIp);
    Check(afterIpConfig.LineProtocol == "Tunnel" && afterIpConfig.AcceptMode == "Always",
        "隧道与串口配置未受影响", $"{afterIpConfig.LineProtocol} / {afterIpConfig.AcceptMode}");
    var afterIpValues = XpicoConfigBuilder.ParseConfigValues(afterIp);
    var ipDiff = XpicoConfigBuilder.DiffConfigValues(baselineValues, afterIpValues);
    Check(ipDiff.Count > 0 && ipDiff.All(k => k.StartsWith("interface|wlan0/")),
        "独立导出复核：整份配置只有 interface|wlan0 相关键变化", string.Join("；", ipDiff));

    var password = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget(XpicoConfigBuilder.WlanInterface, null, null, null, "ZTRGV_FNS_B4", "Ztrgv@123"),
        credentials);
    Check(password.Success && password.SubmittedXml.Contains("Ztrgv@123"),
        "已有 WLAN Profile 只更新密码", password.Message);
    Check(password.ChangedKeys != null && password.ChangedKeys.All(k => k.StartsWith("wlan profile|ztrgv_fns_b4/")),
        "改密码只影响该 SSID 的无线配置项",
        password.ChangedKeys == null ? "null" : string.Join("；", password.ChangedKeys));

    var create = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget(XpicoConfigBuilder.WlanInterface, null, null, null, "ZTRGV_TEST_AP", "Test12345"),
        credentials);
    Check(create.Success, "不存在的 SSID 会新建 WLAN Profile", create.Message);
    Check(create.ChangedKeys != null && create.ChangedKeys.All(k => k.StartsWith("wlan profile|ztrgv_test_ap/")),
        "新建档位只增加该 SSID 的键",
        create.ChangedKeys == null ? "null" : string.Join("；", create.ChangedKeys));

    string afterSsid;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        afterSsid = await client.ExportConfigAsync(null, CancellationToken.None);
    }
    Check(XpicoConfigBuilder.ParseWlanProfiles(afterSsid).Contains("ZTRGV_TEST_AP", StringComparer.OrdinalIgnoreCase),
        "新建的 SSID 已出现在设备配置里");

    var badIp = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget(XpicoConfigBuilder.WlanInterface, null, "192.168.1.999/24", null),
        credentials);
    Check(!badIp.Success && badIp.Message.Contains("IP 地址格式") && badIp.SubmittedXml.Length == 0,
        "非法 IP 直接失败且不写配置", badIp.Message);

    var shortPassword = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget(XpicoConfigBuilder.WlanInterface, null, null, null, "ZTRGV_FNS_B4", "123"),
        credentials);
    Check(!shortPassword.Success && shortPassword.Message.Contains("8"),
        "密码短于 8 位直接失败", shortPassword.Message);

    var badInterface = await provisioning.ConfigureNetworkAsync(
        sim.BaseUri,
        new XpicoNetworkTarget("wlan1", "Enabled", null, null),
        credentials);
    Check(!badInterface.Success && badInterface.Message.Contains("wlan0"),
        "未知接口直接失败", badInterface.Message);
}

/* ================= 4.9 SoftAP 批量开网：一次写入 Interface / WLAN Profile / 隧道 / Host 1~4 ================= */
{
    var httpPort = GetFreeTcpPort();
    await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
    {
        MacAddress = "00-80-A3-00-00-06",
        HttpPort = httpPort,
        EnableLdp = false
    });

    var credentials = new XpicoCredentials();
    var provisioning = new XpicoProvisioningService();

    // 模拟器默认配置没有 WLAN 配置组 → 自动识别必须返回 null，并把 WLAN 相关项列出来给人看。
    var prepareDefault = await provisioning.PrepareBatchAsync(sim.BaseUri, credentials);
    Check(prepareDefault.Success && prepareDefault.WlanMode == null,
        "默认配置没有 WLAN 模式组时自动识别返回空（不猜）", prepareDefault.Message);
    Check(prepareDefault.WlanValues is { Count: > 0 }
          && prepareDefault.WlanValues.Any(v => v.StartsWith("WLAN Profile", StringComparison.Ordinal)),
        "探测结果列出 WLAN 相关配置项");
    Check(prepareDefault.MacAddress == "00-80-A3-00-00-06" && prepareDefault.ProductType == "xPico 240",
        "探测结果带 MAC 与型号", $"{prepareDefault.MacAddress} / {prepareDefault.ProductType}");

    // 注入真机形态的 WLAN 模式组（SoftAP），验证自动识别与映射。
    sim.Config.ImportConfig("""
        <?xml version="1.0" standalone="yes"?>
        <configrecord version="0.1.0.1">
          <configgroup name="WLAN" instance="wlan0">
            <configitem name="Mode"><value>SoftAP</value></configitem>
          </configgroup>
        </configrecord>
        """);

    var prepareSoftAp = await provisioning.PrepareBatchAsync(sim.BaseUri, credentials);
    var detected = prepareSoftAp.WlanMode;
    Check(prepareSoftAp.Success && detected != null
          && detected.Group == "WLAN" && detected.Item == "Mode"
          && detected.CurrentValue == "SoftAP" && detected.TargetValue == "Station" && detected.NeedsChange,
        "识别 WLAN 模式字段 SoftAP → Station", prepareSoftAp.Message);

    // 非法参数：Host 实例号重复 → 直接失败、不写配置。
    var duplicate = new XpicoBatchConfig
    {
        IpAddress = "192.168.1.188/24",
        DefaultGateway = "192.168.1.1",
        Ssid = "ZTRGV_FNS_B4",
        Hosts =
        [
            new XpicoBatchHost(1, "192.168.1.50", 6000, "TCP"),
            new XpicoBatchHost(1, "192.168.1.51", 6000, "TCP"),
        ]
    };
    var duplicateResult = await provisioning.ConfigureBatchAsync(sim.BaseUri, duplicate, credentials, verify: false, reboot: false);
    Check(!duplicateResult.Success && duplicateResult.Message.Contains("重复") && duplicateResult.SubmittedXml.Length == 0,
        "Host 实例号重复直接失败且不写配置", duplicateResult.Message);

    string baseline;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        baseline = await client.ExportConfigAsync(null, CancellationToken.None);
    }
    var baselineValues = XpicoConfigBuilder.ParseConfigValues(baseline);

    var batch = new XpicoBatchConfig
    {
        DhcpClient = "Disabled",
        IpAddress = "192.168.1.188",
        DefaultGateway = "192.168.1.1",
        Ssid = "ZTRGV_FNS_B4",
        Passphrase = "Ztrgv@123",
        Hosts =
        [
            new XpicoBatchHost(1, "192.168.1.50", 6000, "TCP"),
            new XpicoBatchHost(2, "192.168.1.51", 6001, "TLS"),
        ],
        WlanMode = detected
    };

    var result = await provisioning.ConfigureBatchAsync(sim.BaseUri, batch, credentials, verify: true, reboot: true);
    Check(result.Success && result.ReadbackOk && result.Rebooted,
        "批量开网一次写入、回读校验通过并重启", result.Message);
    Check(result.MacAddress == "00-80-A3-00-00-06", "写入结果带设备 MAC", result.MacAddress);

    var allowed = new[] { "interface|wlan0/", "wlan profile|ztrgv_fns_b4/", "wlan|wlan0/", "line|1/", "tunnel connect|1/", "tunnel accept|1/" };
    Check(result.ChangedKeys is { Count: > 0 } && result.ChangedKeys.All(k => allowed.Any(p => k.StartsWith(p, StringComparison.OrdinalIgnoreCase))),
        "改动只落在预期配置组",
        result.ChangedKeys == null ? "null" : string.Join("；", result.ChangedKeys));

    string after;
    using (var client = new XpicoWebApiClient(sim.BaseUri, credentials))
    {
        after = await client.ExportConfigAsync(null, CancellationToken.None);
    }
    var afterConfig = XpicoConfigBuilder.ParseDeviceConfig(after);
    Check(afterConfig.LineProtocol == "Tunnel" && afterConfig.AcceptMode == "Disable" && afterConfig.ConnectMode == "Always",
        "隧道切到客户端模式：Line=Tunnel、Accept=Disable、Connect=Always",
        $"{afterConfig.LineProtocol} / {afterConfig.AcceptMode} / {afterConfig.ConnectMode}");

    var host1 = XpicoConfigBuilder.ParseHostValues(after, 1) ?? new List<KeyValuePair<string, string>>();
    var host2 = XpicoConfigBuilder.ParseHostValues(after, 2) ?? new List<KeyValuePair<string, string>>();
    string? HostVal(List<KeyValuePair<string, string>> values, string name)
        => values.FirstOrDefault(p => string.Equals(p.Key, name, StringComparison.OrdinalIgnoreCase)).Value?.Trim();
    Check(HostVal(host1, "Address") == "192.168.1.50" && HostVal(host1, "Port") == "6000" && HostVal(host1, "Protocol") == "TCP",
        "Host 1 写入地址/端口/协议");
    Check(HostVal(host2, "Address") == "192.168.1.51" && HostVal(host2, "Port") == "6001" && HostVal(host2, "Protocol") == "TLS",
        "Host 2 写入地址/端口/协议");

    var wlan0 = XpicoConfigBuilder.ParseInterfaceValues(after, XpicoConfigBuilder.WlanInterface) ?? new List<KeyValuePair<string, string>>();
    Check(wlan0.Any(v => v.Key == "IP Address" && v.Value == "192.168.1.188/24")
          && wlan0.Any(v => v.Key == "Default Gateway" && v.Value == "192.168.1.1")
          && wlan0.Any(v => v.Key == "DHCP Client" && v.Value == "Disabled"),
        "Interface wlan0 写入静态 IP/网关");
    Check(XpicoConfigBuilder.ReadConfigValue(after, "WLAN", "wlan0", "Mode", "", "") == "Station",
        "WLAN 模式字段已切到 Station");
    Check(XpicoConfigBuilder.ReadConfigValue(after, "Line", "1", "State", "", "") == "Enabled"
          && XpicoConfigBuilder.ReadConfigValue(after, "Tunnel Connect", "1", "Connections", "", "") == "Sequential"
          && XpicoConfigBuilder.ReadConfigValue(after, "Tunnel Accept", "1", "Local Port", "", "") == "20001",
        "未写入的同组其它配置项保持原值");

    var afterValues = XpicoConfigBuilder.ParseConfigValues(after);
    var diff = XpicoConfigBuilder.DiffConfigValues(baselineValues, afterValues);
    Check(diff.Count > 0 && diff.All(k => allowed.Any(p => k.StartsWith(p, StringComparison.OrdinalIgnoreCase))),
        "独立导出复核：只有预期配置组发生变化", string.Join("；", diff));

    // 已是 Station 时再次探测：NeedsChange=false（不必再写模式组）
    var prepareAgain = await provisioning.PrepareBatchAsync(sim.BaseUri, credentials);
    Check(prepareAgain.WlanMode is { NeedsChange: false },
        "已是 Station 时 NeedsChange=false", prepareAgain.Message);
}

/* ================= 5. 两种模式配置 + 虚拟隧道端到端 ================= */
{
    var collectorPort = GetFreeTcpPort();
    var collector = new TcpListener(IPAddress.Loopback, collectorPort);
    collector.Start();
    try
    {
        var httpPort = GetFreeTcpPort();
        await using var sim = await XpicoSimulatorHost.StartAsync(new XpicoSimulatorOptions
        {
            MacAddress = "00-80-A3-00-00-02",
            HttpPort = httpPort,
            EnableLdp = false
        });

        var provisioning = new XpicoProvisioningService();
        var credentials = new XpicoCredentials();

        // 5.1 切换为客户端模式，指向假采集服务
        var clientConfig = new XpicoTunnelConfig
        {
            Mode = XpicoTunnelMode.Client,
            ServerHost = "127.0.0.1",
            ServerPort = collectorPort,
            Protocol = "TCP"
        };
        var clientResult = await provisioning.ConfigureAsync(sim.BaseUri, clientConfig, credentials);
        Check(clientResult.Success && clientResult.Readback != null, "客户端模式配置成功并完成回读校验", clientResult.Message);
        Check(clientResult.Success && clientResult.Readback is
            {
                ConnectMode: "Always",
                ConnectHostAddress: "127.0.0.1",
                ConnectHostProtocol: "TCP",
                AcceptMode: "Disable",
                LineProtocol: "Tunnel"
            } && clientResult.Readback.ConnectHostPort == collectorPort.ToString(),
            "客户端模式回读：Connect=Always、Host 地址/端口/协议正确、Accept=Disable、Line=Tunnel");

        var acceptTask = collector.AcceptTcpClientAsync();
        var accepted = await Task.WhenAny(acceptTask, Task.Delay(3000)) == acceptTask;
        Check(accepted, "配置生效后模拟隧道主动连接采集服务器", $"status={sim.TunnelStatus}");
        if (accepted)
        {
            using var tcp = await acceptTask;
            using var readCts = new CancellationTokenSource(3000);
            var buffer = new byte[128];
            var n = await tcp.GetStream().ReadAsync(buffer, readCts.Token);
            var text = Encoding.ASCII.GetString(buffer, 0, n);
            Check(n >= 12 && text.StartsWith("RGV-SIM", StringComparison.Ordinal),
                $"采集端收到模拟小车数据帧（{n} 字节）", text);
        }

        // 5.2 切换回服务端模式
        var localPort = GetFreeTcpPort();
        var serverConfig = new XpicoTunnelConfig
        {
            Mode = XpicoTunnelMode.Server,
            LocalPort = localPort,
            Protocol = "TCP"
        };
        var serverResult = await provisioning.ConfigureAsync(sim.BaseUri, serverConfig, credentials);
        Check(serverResult.Success && serverResult.Readback != null, "切换回服务端模式配置成功并完成回读校验", serverResult.Message);
        Check(serverResult.Success && serverResult.Readback is
            {
                AcceptMode: "Always",
                AcceptProtocol: "TCP",
                AcceptMultipleConnections: "Disabled",
                ConnectMode: "Disable",
                LineProtocol: "Tunnel"
            } && serverResult.Readback.AcceptLocalPort == localPort.ToString(),
            "服务端模式回读：Accept=Always、Local Port/TCP/Multiple Connections 正确、Connect=Disable、Line=Tunnel");

        var listening = await CanConnectAsync(IPAddress.Loopback, localPort, TimeSpan.FromSeconds(2));
        Check(listening, "服务端模式下模拟隧道监听配置的本地端口", $"status={sim.TunnelStatus}");
    }
    finally
    {
        collector.Stop();
    }
}

Console.WriteLine();
Console.WriteLine($"测试结果：通过 {passed} 项，失败 {failures.Count} 项");
if (failures.Count > 0)
{
    foreach (var name in failures) Console.WriteLine("  - " + name);
    Environment.ExitCode = 1;
}

static int GetFreeTcpPort()
{
    using var listener = new TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    return ((IPEndPoint)listener.LocalEndpoint).Port;
}

static int GetFreeUdpPort()
{
    using var socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
    socket.Bind(new IPEndPoint(IPAddress.Loopback, 0));
    return ((IPEndPoint)socket.LocalEndPoint!).Port;
}

static async Task<bool> CanConnectAsync(IPAddress address, int port, TimeSpan timeout)
{
    var deadline = DateTime.UtcNow + timeout;
    while (DateTime.UtcNow < deadline)
    {
        try
        {
            using var client = new TcpClient();
            using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
            await client.ConnectAsync(address, port, cts.Token);
            return true;
        }
        catch (OperationCanceledException) { await Task.Delay(80); }
        catch (SocketException) { await Task.Delay(80); }
    }
    return false;
}

sealed class FlakyImportHandler : HttpMessageHandler
{
    public int Attempts { get; private set; }

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.RequestUri?.AbsolutePath == "/import/config")
        {
            Attempts++;
            if (Attempts == 1)
            {
                return Task.FromException<HttpResponseMessage>(
                    new HttpRequestException(
                        HttpRequestError.ConnectionError,
                        "An error occurred while sending the request.",
                        new IOException("connection reset by peer")));
            }
        }

        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("<response>OK</response>")
        });
    }
}

/// <summary>前 failCount 次 /import/config 请求都按真机那样直接断开（ResponseEnded），之后返回 200。</summary>
sealed class SwitchImportHandler : HttpMessageHandler
{
    private readonly int _failCount;
    public int Attempts { get; private set; }
    public List<string> ContentTypes { get; } = new();
    public List<string> Bodies { get; } = new();

    public SwitchImportHandler(int failCount) => _failCount = failCount;

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.RequestUri?.AbsolutePath == "/import/config")
        {
            Attempts++;
            ContentTypes.Add(request.Content?.Headers.ContentType?.ToString() ?? "");
            Bodies.Add(request.Content == null ? "" : await request.Content.ReadAsStringAsync(cancellationToken));
            if (Attempts <= _failCount)
            {
                throw new HttpRequestException(
                    HttpRequestError.ResponseEnded,
                    "An error occurred while sending the request.",
                    new IOException("The response ended prematurely. (ResponseEnded)"));
            }
        }

        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("<response>OK</response>")
        };
    }
}

/// <summary>
/// 4.5c 用的假设备：/export/config 与 /action/status 正常；/import/config 只接受整组隧道 XML
/// （正文含 configgroup name="Line"），对「只导 Host」的 XML 一律按真机那样断开连接（ResponseEnded）。
/// </summary>
sealed class FakeHostDeviceHandler : HttpMessageHandler
{
    public int Exports { get; private set; }
    public int HostOnlyImports { get; private set; }
    public int FullTunnelImports { get; private set; }
    public int Saves { get; private set; }
    public string Host4Address { get; private set; } = "10.10.56.1";
    public string Host4Port { get; private set; } = "30000";
    public string Host4Protocol { get; private set; } = "TCP";

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = request.RequestUri?.AbsolutePath ?? "";

        if (path.EndsWith("/export/config", StringComparison.OrdinalIgnoreCase))
        {
            Exports++;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(ExportXml(), Encoding.UTF8, "text/xml")
            };
        }

        if (path.EndsWith("/import/config", StringComparison.OrdinalIgnoreCase))
        {
            var body = request.Content == null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            if (!body.Contains("name=\"Line\"", StringComparison.Ordinal))
            {
                HostOnlyImports++;
                throw new HttpRequestException(
                    HttpRequestError.ResponseEnded,
                    "An error occurred while sending the request.",
                    new IOException("The response ended prematurely. (ResponseEnded)"));
            }

            FullTunnelImports++;
            var address = Regex.Match(body, "<value name=\"Address\">([^<]*)</value>");
            var port = Regex.Match(body, "<value name=\"Port\">([^<]*)</value>");
            var protocol = Regex.Match(body, "<value name=\"Protocol\">([^<]*)</value>");
            if (address.Success) Host4Address = WebUtility.HtmlDecode(address.Groups[1].Value);
            if (port.Success) Host4Port = port.Groups[1].Value;
            if (protocol.Success) Host4Protocol = WebUtility.HtmlDecode(protocol.Groups[1].Value);

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("OK")
            };
        }

        if (path.EndsWith("/action/status", StringComparison.OrdinalIgnoreCase))
        {
            Saves++;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("OK")
            };
        }

        return new HttpResponseMessage(HttpStatusCode.NotFound);
    }

    private string ExportXml() => $"""
<?xml version="1.0" standalone="yes"?>
<configrecord version="0.1.0.1">
  <configgroup name="Line" instance="1">
    <configitem name="Protocol"><value>Tunnel</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Accept" instance="1">
    <configitem name="Mode"><value>Disable</value></configitem>
  </configgroup>
  <configgroup name="Tunnel Connect" instance="1">
    <configitem name="Mode"><value>Always</value></configitem>
    <configitem name="Host" instance="4">
      <value name="Address">{Host4Address}</value>
      <value name="Port">{Host4Port}</value>
      <value name="Protocol">{Host4Protocol}</value>
      <value name="Initial Send"></value>
    </configitem>
  </configgroup>
</configrecord>
""";
}
