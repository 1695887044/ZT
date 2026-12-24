using System.Globalization;
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace XpicoModule;

/// <summary>
/// 生成下发给 xPico 200 系列的部分 XML 配置（XCR），并解析设备导出的配置以做回读校验。
/// 采用部分配置导入：不包含 XML Import Control 组时，未出现的字段保持原值不变，避免误改 Wi-Fi 密码等密文字段。
/// </summary>
public static class XpicoConfigBuilder
{
    public const string ConfigRecordVersion = "0.1.0.1";

    /// <summary>xPico 240 的 Tunnel Connect Host 实例范围（Host 1~4）。</summary>
    public const int MinHostInstance = 1;
    public const int MaxHostInstance = 4;

    private const string DtdSubset = """
 <!ELEMENT configrecord (configgroup+)>
 <!ELEMENT configgroup (configitem+)>
 <!ELEMENT configitem (value+)>
 <!ELEMENT value (#PCDATA)>
 <!ATTLIST configrecord version CDATA #IMPLIED>
 <!ATTLIST configgroup name CDATA #IMPLIED>
 <!ATTLIST configgroup instance CDATA #IMPLIED>
 <!ATTLIST configitem name CDATA #IMPLIED>
 <!ATTLIST configitem instance CDATA #IMPLIED>
 <!ATTLIST value name CDATA #IMPLIED>
""";

    /// <summary>
    /// 生成隧道配置 XML：
    /// Line 1 固定为 Tunnel 协议；两种模式互斥（启用一种时把另一种 Mode 设为 Disable）。
    /// </summary>
    public static string BuildTunnelConfigXml(XpicoTunnelConfig config)
    {
        ArgumentNullException.ThrowIfNull(config);
        config.Validate();

        var protocol = XpicoTunnelConfig.NormalizeProtocol(config.Protocol);
        var record = new XElement("configrecord", new XAttribute("version", ConfigRecordVersion));

        record.Add(Group("Line", "1", Item("Protocol", "Tunnel")));

        if (config.Mode == XpicoTunnelMode.Client)
        {
            record.Add(Group("Tunnel Accept", "1", Item("Mode", "Disable")));
            record.Add(Group("Tunnel Connect", "1",
                Item("Mode", "Always"),
                HostItem(config.ServerHost.Trim(), config.ServerPort, protocol)));
        }
        else
        {
            record.Add(Group("Tunnel Connect", "1", Item("Mode", "Disable")));
            record.Add(Group("Tunnel Accept", "1",
                Item("Mode", "Always"),
                Item("Local Port", config.LocalPort.ToString(CultureInfo.InvariantCulture)),
                Item("Multiple Connections", "Disabled"),
                Item("Protocol", protocol)));
        }

        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" standalone=\"yes\"?>");
        sb.AppendLine("<!-- Automatically generated XML -->");
        sb.AppendLine("<!DOCTYPE configrecord [");
        sb.AppendLine(DtdSubset);
        sb.AppendLine("]>");
        sb.Append(record.ToString(SaveOptions.None));
        return sb.ToString();
    }

    /// <summary>解析设备导出的完整配置 XML，提取与隧道相关的字段；缺失字段返回 null。</summary>
    public static XpicoTunnelState ParseTunnelState(string configXml)
    {
        var root = LoadConfigRoot(configXml);

        string? GetItem(string group, string instance, string item)
        {
            var groupEl = FindGroup(root, group, instance);
            var itemEl = groupEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "configitem"
                && string.Equals((string?)e.Attribute("name"), item, StringComparison.OrdinalIgnoreCase));
            var valueEl = itemEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "value");
            return valueEl?.Value.Trim();
        }

        string? GetHostValue(string valueName)
        {
            var groupEl = FindGroup(root, "Tunnel Connect", "1");
            var itemEl = groupEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "configitem"
                && string.Equals((string?)e.Attribute("name"), "Host", StringComparison.OrdinalIgnoreCase)
                && string.Equals((string?)e.Attribute("instance") ?? "1", "1", StringComparison.OrdinalIgnoreCase));
            var valueEl = itemEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "value"
                && string.Equals((string?)e.Attribute("name"), valueName, StringComparison.OrdinalIgnoreCase));
            return valueEl?.Value.Trim();
        }

        return new XpicoTunnelState(
            LineProtocol: GetItem("Line", "1", "Protocol"),
            AcceptMode: GetItem("Tunnel Accept", "1", "Mode"),
            AcceptLocalPort: GetItem("Tunnel Accept", "1", "Local Port"),
            AcceptProtocol: GetItem("Tunnel Accept", "1", "Protocol"),
            AcceptMultipleConnections: GetItem("Tunnel Accept", "1", "Multiple Connections"),
            ConnectMode: GetItem("Tunnel Connect", "1", "Mode"),
            ConnectHostAddress: GetHostValue("Address"),
            ConnectHostPort: GetHostValue("Port"),
            ConnectHostProtocol: GetHostValue("Protocol"));
    }

    /// <summary>
    /// 只生成指定 Host 实例的部分 XML（Tunnel Connect → Host:N），
    /// 不包含 Line / Tunnel Accept / Tunnel Connect Mode 等任何其它字段，因此下发后其它配置保持原值。
    /// </summary>
    public static string BuildHostOnlyXml(int hostInstance, IEnumerable<KeyValuePair<string, string>> values)
    {
        ArgumentNullException.ThrowIfNull(values);
        ValidateHostInstance(hostInstance);

        var instance = hostInstance.ToString(CultureInfo.InvariantCulture);
        var item = new XElement("configitem", new XAttribute("name", "Host"), new XAttribute("instance", instance));
        foreach (var pair in values)
        {
            var name = (pair.Key ?? "").Trim();
            if (name.Length == 0) continue;
            item.Add(new XElement("value", new XAttribute("name", name), pair.Value ?? ""));
        }

        var record = new XElement("configrecord", new XAttribute("version", ConfigRecordVersion),
            Group("Tunnel Connect", "1", item));

        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" standalone=\"yes\"?>");
        sb.AppendLine("<!-- Automatically generated XML -->");
        sb.AppendLine("<!DOCTYPE configrecord [");
        sb.AppendLine(DtdSubset);
        sb.AppendLine("]>");
        sb.Append(record.ToString(SaveOptions.None));
        return sb.ToString();
    }

    /// <summary>
    /// 生成"整组隧道"XML：Line 1 / Tunnel Accept 1 / Tunnel Connect 1 三个分组的值全部取自设备导出配置（原样带回），
    /// 只把 Tunnel Connect 里的 Host:N 换成新值。用于「只导入 Host 的 XML」被设备拒绝（连接被断开）时的回退：
    /// 与之前"整套隧道配置"下发的报文结构一致，只是 Host 实例号可以是 1~4。
    /// 导出配置缺少 Tunnel Connect 分组时抛 FormatException。
    /// </summary>
    public static string BuildHostWithTunnelXml(
        string existingConfigXml,
        int hostInstance,
        IEnumerable<KeyValuePair<string, string>> values)
    {
        ArgumentNullException.ThrowIfNull(existingConfigXml);
        ArgumentNullException.ThrowIfNull(values);
        ValidateHostInstance(hostInstance);

        var root = LoadConfigRoot(existingConfigXml);
        var instance = hostInstance.ToString(CultureInfo.InvariantCulture);

        var newHost = new XElement("configitem",
            new XAttribute("name", "Host"),
            new XAttribute("instance", instance));
        foreach (var pair in values)
        {
            var name = (pair.Key ?? "").Trim();
            if (name.Length == 0) continue;
            newHost.Add(new XElement("value", new XAttribute("name", name), pair.Value ?? ""));
        }

        var connect = FindGroup(root, "Tunnel Connect", "1")
            ?? throw new FormatException("设备导出的配置中没有 Tunnel Connect 分组");

        var record = new XElement("configrecord", new XAttribute("version", ConfigRecordVersion));
        foreach (var name in new[] { "Line", "Tunnel Accept", "Tunnel Connect" })
        {
            var groupEl = FindGroup(root, name, "1");
            if (groupEl == null) continue;

            var copy = new XElement(groupEl);
            if (string.Equals(name, "Tunnel Connect", StringComparison.OrdinalIgnoreCase))
            {
                var oldHost = copy.Elements().FirstOrDefault(e => e.Name.LocalName == "configitem"
                    && string.Equals((string?)e.Attribute("name"), "Host", StringComparison.OrdinalIgnoreCase)
                    && string.Equals((string?)e.Attribute("instance") ?? "1", instance, StringComparison.OrdinalIgnoreCase));
                if (oldHost != null)
                {
                    oldHost.AddAfterSelf(newHost);
                    oldHost.Remove();
                }
                else
                {
                    copy.Add(newHost);
                }
            }
            record.Add(copy);
        }

        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" standalone=\"yes\"?>");
        sb.AppendLine("<!-- Automatically generated XML -->");
        sb.AppendLine("<!DOCTYPE configrecord [");
        sb.AppendLine(DtdSubset);
        sb.AppendLine("]>");
        sb.Append(record.ToString(SaveOptions.None));
        return sb.ToString();
    }

    /// <summary>
    /// 读取导出配置中指定 Host 实例的全部 value（保留原顺序与名称，例如 Initial Send / Local Port）。
    /// Host 项不存在时返回 null。
    /// </summary>
    public static List<KeyValuePair<string, string>>? ParseHostValues(string configXml, int hostInstance)
    {
        var root = LoadConfigRoot(configXml);
        return ReadHostValues(root, hostInstance);
    }

    /// <summary>
    /// 列出导出配置里 Tunnel Connect 下实际存在的 Host 实例号（升序）；没有 Tunnel Connect 分组时返回空列表。
    /// 用于 Host 缺失时给出诊断信息（例如设备导出中只有 Host 1~3）。
    /// </summary>
    public static List<int> ListHostInstances(string configXml)
    {
        var root = LoadConfigRoot(configXml);
        var groupEl = FindGroup(root, "Tunnel Connect", "1");
        var result = new List<int>();
        if (groupEl == null) return result;

        foreach (var e in groupEl.Elements())
        {
            if (e.Name.LocalName != "configitem") continue;
            if (!string.Equals((string?)e.Attribute("name"), "Host", StringComparison.OrdinalIgnoreCase)) continue;
            var text = ((string?)e.Attribute("instance") ?? "1").Trim();
            if (text.Length == 0) text = "1";
            if (int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) && !result.Contains(n))
                result.Add(n);
        }

        result.Sort();
        return result;
    }

    /// <summary>
    /// 把 Address / Port / Protocol 合并进原 Host value 列表：已存在的项原位替换，其余 value（含空值）原样保留，
    /// 缺失的三项按 Address、Port、Protocol 顺序追加。
    /// </summary>
    public static List<KeyValuePair<string, string>> MergeHostValues(
        IEnumerable<KeyValuePair<string, string>> existing,
        string address,
        int port,
        string protocol)
    {
        ArgumentNullException.ThrowIfNull(existing);

        var desired = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Address"] = (address ?? "").Trim(),
            ["Port"] = port.ToString(CultureInfo.InvariantCulture),
            ["Protocol"] = XpicoTunnelConfig.NormalizeProtocol(protocol)
        };
        var order = new[] { "Address", "Port", "Protocol" };

        var result = new List<KeyValuePair<string, string>>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var pair in existing)
        {
            var name = (pair.Key ?? "").Trim();
            if (name.Length == 0)
            {
                result.Add(pair);
                continue;
            }

            result.Add(desired.TryGetValue(name, out var value)
                ? new KeyValuePair<string, string>(name, value)
                : pair);
            seen.Add(name);
        }

        foreach (var name in order)
            if (!seen.Contains(name)) result.Add(new KeyValuePair<string, string>(name, desired[name]));

        return result;
    }

    /// <summary>
    /// 把整份导出配置展开成 “组|实例/项|实例/值名” → 值 的字典（键统一小写），
    /// 用于只改 Host 后比对其它配置项是否被意外改动。
    /// </summary>
    public static Dictionary<string, string> ParseConfigValues(string configXml)
    {
        var root = LoadConfigRoot(configXml);
        var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var group in root.Elements().Where(e => e.Name.LocalName == "configgroup"))
        {
            var groupName = (string?)group.Attribute("name") ?? "";
            var groupInstance = (string?)group.Attribute("instance") ?? "";
            foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
            {
                var itemName = (string?)item.Attribute("name") ?? "";
                var itemInstance = (string?)item.Attribute("instance") ?? "";
                foreach (var valueEl in item.Elements().Where(e => e.Name.LocalName == "value"))
                {
                    var valueName = (string?)valueEl.Attribute("name") ?? "";
                    values[ValueKey(groupName, groupInstance, itemName, itemInstance, valueName)] = valueEl.Value.Trim();
                }
            }
        }

        return values;
    }

    /// <summary>
    /// 解析整份导出配置中的隧道字段（Line 1 / Tunnel Accept 1 / Tunnel Connect 1 / Host 1~4），
    /// 供「读取设备当前配置」只读展示，不做任何判断。
    /// </summary>
    public static XpicoDeviceConfigSnapshot ParseDeviceConfig(string configXml)
    {
        var root = LoadConfigRoot(configXml);

        string? GetItem(string group, string instance, string item)
        {
            var groupEl = FindGroup(root, group, instance);
            var itemEl = groupEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "configitem"
                && string.Equals((string?)e.Attribute("name"), item, StringComparison.OrdinalIgnoreCase));
            var valueEl = itemEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "value" && e.Attribute("name") == null);
            return valueEl?.Value.Trim();
        }

        var hosts = new List<XpicoHostEntry>();
        for (var hostInstance = MinHostInstance; hostInstance <= MaxHostInstance; hostInstance++)
        {
            var values = ReadHostValues(root, hostInstance);
            if (values == null) continue;

            string? Value(string name) => values
                .Where(v => string.Equals((v.Key ?? "").Trim(), name, StringComparison.OrdinalIgnoreCase))
                .Select(v => (v.Value ?? "").Trim())
                .FirstOrDefault();

            hosts.Add(new XpicoHostEntry(hostInstance, Value("Address"), Value("Port"), Value("Protocol"), values));
        }

        return new XpicoDeviceConfigSnapshot(
            LineProtocol: GetItem("Line", "1", "Protocol"),
            LineState: GetItem("Line", "1", "State"),
            LineBaudRate: GetItem("Line", "1", "Baud Rate"),
            AcceptMode: GetItem("Tunnel Accept", "1", "Mode"),
            AcceptLocalPort: GetItem("Tunnel Accept", "1", "Local Port"),
            AcceptProtocol: GetItem("Tunnel Accept", "1", "Protocol"),
            AcceptMultipleConnections: GetItem("Tunnel Accept", "1", "Multiple Connections"),
            ConnectMode: GetItem("Tunnel Connect", "1", "Mode"),
            ConnectConnections: GetItem("Tunnel Connect", "1", "Connections"),
            Hosts: hosts)
        {
            Groups = ReadConfigGroups(root)
        };
    }

    /// <summary>解析 /export/status 的 XML（statusrecord），取型号、固件版本、MAC；缺项返回 null。</summary>
    public static XpicoDeviceStatusSnapshot ParseDeviceStatus(string statusXml, IReadOnlyList<XpicoHostEntry>? hosts = null)
    {
        if (string.IsNullOrWhiteSpace(statusXml)) throw new ArgumentException("状态 XML 为空", nameof(statusXml));

        XDocument doc;
        try
        {
            using var text = new StringReader(statusXml);
            using var reader = XmlReader.Create(text, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null });
            doc = XDocument.Load(reader);
        }
        catch (XmlException ex)
        {
            throw new FormatException("状态 XML 解析失败：" + ex.Message, ex);
        }

        var root = doc.Root ?? throw new FormatException("状态 XML 缺少根节点");
        if (!string.Equals(root.Name.LocalName, "statusrecord", StringComparison.OrdinalIgnoreCase))
            throw new FormatException($"状态 XML 根节点应为 statusrecord，实际为 {root.Name.LocalName}");

        string? Get(string groupName, string itemName, string? instance = null, string? valueName = null)
        {
            var groupEl = root.Elements().FirstOrDefault(e => e.Name.LocalName == "statusgroup"
                && string.Equals((string?)e.Attribute("name"), groupName, StringComparison.OrdinalIgnoreCase)
                && (instance == null || string.Equals((string?)e.Attribute("instance") ?? "", instance, StringComparison.OrdinalIgnoreCase)));
            var itemEl = groupEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "statusitem"
                && string.Equals((string?)e.Attribute("name"), itemName, StringComparison.OrdinalIgnoreCase));
            var valueEl = itemEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "value"
                && string.Equals((string?)e.Attribute("name") ?? "", valueName ?? "", StringComparison.OrdinalIgnoreCase));
            return valueEl?.Value.Trim();
        }

        return new XpicoDeviceStatusSnapshot(
            ProductType: Get("Device", "Product Type"),
            ProductId: Get("Device", "Product ID"),
            MacAddress: Get("Device", "MAC Address"),
            FirmwareVersion: Get("Device", "Firmware Version"))
        {
            SerialNumber = Get("Device", "Serial Number"),
            Uptime = Get("Device", "Uptime"),
            PermanentConfig = Get("Device", "Permanent Config"),
            ConfigurationModified = Get("Device", "Configuration Modified"),
            LoginFailures = Get("Device", "Login Failures"),
            ClockTime = Get("Clock", "Current Time"),
            NtpLastUpdate = Get("NTP", "Last Update Time"),
            WlanSsid = Get("WLAN", "SSID", "wlan0"),
            WlanRssi = Get("WLAN", "RSSI", "wlan0"),
            WlanSnr = Get("WLAN", "SNR", "wlan0"),
            InterfaceIp = Get("Interface", "Current", "wlan0", "IP Address"),
            TunnelAcceptState = Get("Tunnel", "Accept", "1"),
            TunnelConnectState = Get("Tunnel", "Connect", "1"),
            Groups = ReadStatusGroups(root),
            Links = ReadTunnelLinks(root, hosts)
        };
    }

    /// <summary>Host 值的比较键，与 <see cref="ParseConfigValues"/> 使用同一格式。</summary>
    public static string HostValueKey(int hostInstance, string valueName)
        => ValueKey("Tunnel Connect", "1", "Host", hostInstance.ToString(CultureInfo.InvariantCulture), valueName);

    /// <summary>比较两份展开后的配置，返回发生变化的键（新增、删除或值不同）。</summary>
    public static List<string> DiffConfigValues(IReadOnlyDictionary<string, string> before, IReadOnlyDictionary<string, string> after)
    {
        ArgumentNullException.ThrowIfNull(before);
        ArgumentNullException.ThrowIfNull(after);

        var changed = new List<string>();
        foreach (var pair in after)
        {
            if (!before.TryGetValue(pair.Key, out var oldValue) ||
                !string.Equals((oldValue ?? "").Trim(), (pair.Value ?? "").Trim(), StringComparison.OrdinalIgnoreCase))
                changed.Add(pair.Key);
        }

        foreach (var key in before.Keys)
            if (!after.ContainsKey(key)) changed.Add(key);

        changed.Sort(StringComparer.OrdinalIgnoreCase);
        return changed;
    }

    /// <summary>回读结果是否与期望配置一致；不一致时给出第一个不匹配项。</summary>
    /// <summary>xPico 240 的无线接口名。</summary>
    public const string WlanInterface = "wlan0";

    /// <summary>xPico 240 的有线接口名。</summary>
    public const string EthernetInterface = "eth0";

    /// <summary>读取 Interface 组（instance 为 wlan0 / eth0）的项与值，保持原顺序；组不存在返回 null。</summary>
    public static List<KeyValuePair<string, string>>? ParseInterfaceValues(string configXml, string interfaceName)
    {
        var root = LoadConfigRoot(configXml);
        var group = FindGroup(root, "Interface", interfaceName);
        if (group == null) return null;

        var list = new List<KeyValuePair<string, string>>();
        foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
        {
            var name = ((string?)item.Attribute("name") ?? "").Trim();
            if (name.Length == 0) continue;
            var value = item.Elements()
                .FirstOrDefault(v => v.Name.LocalName == "value" && v.Attribute("name") == null)?.Value.Trim() ?? "";
            list.Add(new KeyValuePair<string, string>(name, value));
        }
        return list;
    }

    /// <summary>读取全部 WLAN Profile 的实例名（真机上就是 SSID），保持导出顺序。</summary>
    public static IReadOnlyList<string> ParseWlanProfiles(string configXml)
    {
        var root = LoadConfigRoot(configXml);
        var list = new List<string>();
        foreach (var group in root.Elements().Where(e => e.Name.LocalName == "configgroup"))
        {
            if (!string.Equals((string?)group.Attribute("name"), "WLAN Profile", StringComparison.OrdinalIgnoreCase)) continue;
            var instance = ((string?)group.Attribute("instance") ?? "").Trim();
            if (instance.Length > 0) list.Add(instance);
        }
        return list;
    }

    /// <summary>
    /// 读取某个 WLAN Profile 的值，键形如 "Basic.Network Name"（item.valueName）；
    /// 组不存在返回 null。
    /// </summary>
    public static List<KeyValuePair<string, string>>? ParseWlanProfileValues(string configXml, string profileInstance)
    {
        var root = LoadConfigRoot(configXml);
        var group = FindGroup(root, "WLAN Profile", profileInstance);
        if (group == null) return null;

        var list = new List<KeyValuePair<string, string>>();
        foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
        {
            var itemName = ((string?)item.Attribute("name") ?? "").Trim();
            if (itemName.Length == 0) continue;
            foreach (var valueEl in item.Elements().Where(e => e.Name.LocalName == "value"))
            {
                var valueName = ((string?)valueEl.Attribute("name") ?? "").Trim();
                if (valueName.Length == 0) continue;
                list.Add(new KeyValuePair<string, string>($"{itemName}.{valueName}", valueEl.Value.Trim()));
            }
        }
        return list;
    }

    /// <summary>
    /// 按需替换 Interface 值：DHCP Client / IP Address / Default Gateway，
    /// 传 null 的字段保持原值，其余项原样保留。
    /// </summary>
    public static List<KeyValuePair<string, string>> MergeInterfaceValues(
        IEnumerable<KeyValuePair<string, string>> existing,
        string? dhcpClient,
        string? ipAddress,
        string? defaultGateway)
    {
        ArgumentNullException.ThrowIfNull(existing);
        var desired = new List<KeyValuePair<string, string>>();
        if (!string.IsNullOrWhiteSpace(dhcpClient)) desired.Add(new("DHCP Client", dhcpClient.Trim()));
        if (!string.IsNullOrWhiteSpace(ipAddress)) desired.Add(new("IP Address", ipAddress.Trim()));
        if (!string.IsNullOrWhiteSpace(defaultGateway)) desired.Add(new("Default Gateway", defaultGateway.Trim()));
        return MergeValues(existing, desired);
    }

    /// <summary>生成一个 WLAN Profile 的最小字段集（新增档位或改某档的 SSID/密码）。</summary>
    public static List<KeyValuePair<string, string>> BuildWlanProfileValues(string ssid, string? passphrase)
    {
        if (string.IsNullOrWhiteSpace(ssid)) throw new ArgumentException("SSID 不能为空", nameof(ssid));
        var list = new List<KeyValuePair<string, string>>
        {
            new("Basic.Network Name", ssid.Trim()),
            new("Basic.State", "Enabled"),
            new("Security.Suite", "WPA2"),
            new("Security.WPAx Authentication", "PSK"),
            new("Security.WPAx Key Type", "Passphrase")
        };
        if (!string.IsNullOrEmpty(passphrase)) list.Add(new("Security.WPAx Passphrase", passphrase));
        return list;
    }

    /// <summary>
    /// 生成只含 Interface（以及可选 WLAN Profile）的 XML，其余配置一律不出现，
    /// 因此导入时不会改动隧道、串口等其它设置。
    /// </summary>
    public static string BuildNetworkXml(
        string interfaceName,
        IEnumerable<KeyValuePair<string, string>> interfaceValues,
        string? wlanProfileInstance,
        IEnumerable<KeyValuePair<string, string>>? wlanValues)
    {
        ArgumentNullException.ThrowIfNull(interfaceValues);
        if (string.IsNullOrWhiteSpace(interfaceName)) throw new ArgumentException("接口名不能为空", nameof(interfaceName));

        var record = new XElement("configrecord", new XAttribute("version", ConfigRecordVersion));

        var ifaceItems = new List<XElement>();
        foreach (var pair in interfaceValues)
        {
            var name = (pair.Key ?? "").Trim();
            if (name.Length == 0) continue;
            ifaceItems.Add(Item(name, pair.Value ?? ""));
        }
        record.Add(Group("Interface", interfaceName.Trim(), ifaceItems.ToArray()));

        if (!string.IsNullOrWhiteSpace(wlanProfileInstance) && wlanValues != null)
        {
            var wlanItems = new Dictionary<string, List<XElement>>(StringComparer.OrdinalIgnoreCase);
            var order = new List<string>();
            foreach (var pair in wlanValues)
            {
                var key = (pair.Key ?? "").Trim();
                if (key.Length == 0) continue;
                var dot = key.IndexOf('.');
                if (dot <= 0 || dot >= key.Length - 1)
                    throw new ArgumentException($"WLAN 字段名应形如 Basic.Network Name，实际为 {key}", nameof(wlanValues));
                var itemName = key[..dot];
                var valueName = key[(dot + 1)..];
                if (!wlanItems.TryGetValue(itemName, out var bucket))
                {
                    bucket = new List<XElement>();
                    wlanItems[itemName] = bucket;
                    order.Add(itemName);
                }
                bucket.Add(new XElement("value", new XAttribute("name", valueName), pair.Value ?? ""));
            }

            var items = order
                .Select(itemName => new XElement("configitem", new XAttribute("name", itemName), wlanItems[itemName]))
                .ToArray();
            record.Add(Group("WLAN Profile", wlanProfileInstance.Trim(), items));
        }

        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" standalone=\"yes\"?>");
        sb.AppendLine("<!-- Automatically generated XML -->");
        sb.AppendLine("<!DOCTYPE configrecord [");
        sb.AppendLine(DtdSubset);
        sb.AppendLine("]>");
        sb.Append(record.ToString(SaveOptions.None));
        return sb.ToString();
    }

    /* ================= SoftAP 批量开网 ================= */

    /// <summary>
    /// 在设备导出的配置里找「WLAN 模式」字段：组名含 WLAN（不含 WLAN Profile），项名或值名含 Mode，
    /// 且取值能识别为 Station 类或可映射到 Station 的 AP 类。找不到返回 null（调用方不得猜测）。
    /// </summary>
    public static XpicoWlanModeField? DetectWlanModeField(string configXml)
    {
        var root = LoadConfigRoot(configXml);

        foreach (var group in root.Elements().Where(e => e.Name.LocalName == "configgroup"))
        {
            var groupName = ((string?)group.Attribute("name") ?? "").Trim();
            if (!groupName.Contains("WLAN", StringComparison.OrdinalIgnoreCase)) continue;
            if (groupName.Contains("Profile", StringComparison.OrdinalIgnoreCase)) continue; // WLAN Profile 是无线档位，不是模式
            var groupInstance = ((string?)group.Attribute("instance") ?? "").Trim();

            foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
            {
                var itemName = ((string?)item.Attribute("name") ?? "").Trim();
                var itemInstance = ((string?)item.Attribute("instance") ?? "").Trim();

                foreach (var valueEl in item.Elements().Where(e => e.Name.LocalName == "value"))
                {
                    var valueName = ((string?)valueEl.Attribute("name") ?? "").Trim();
                    var current = valueEl.Value.Trim();
                    if (!IsModeLikeName(itemName) && !IsModeLikeName(valueName) && !IsModeLikeName(groupName)) continue;

                    var target = MapStationModeValue(current);
                    if (target == null) continue; // 不认识的值不当成模式字段，避免误改

                    return new XpicoWlanModeField(groupName, groupInstance, itemName, itemInstance, valueName, current, target);
                }
            }
        }

        return null;
    }

    /// <summary>列出导出配置里所有 WLAN 相关配置项（组[实例] 项[实例]/值名 = 值），用于探测失败时给人看。</summary>
    public static IReadOnlyList<string> ListWlanConfigValues(string configXml)
    {
        var root = LoadConfigRoot(configXml);
        var list = new List<string>();

        foreach (var group in root.Elements().Where(e => e.Name.LocalName == "configgroup"))
        {
            var groupName = ((string?)group.Attribute("name") ?? "").Trim();
            if (!groupName.Contains("WLAN", StringComparison.OrdinalIgnoreCase)) continue;
            var groupInstance = ((string?)group.Attribute("instance") ?? "").Trim();

            foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
            {
                var itemName = ((string?)item.Attribute("name") ?? "").Trim();
                var itemInstance = ((string?)item.Attribute("instance") ?? "").Trim();
                foreach (var valueEl in item.Elements().Where(e => e.Name.LocalName == "value"))
                {
                    var valueName = ((string?)valueEl.Attribute("name") ?? "").Trim();
                    var label = $"{groupName}[{groupInstance}]";
                    if (itemName.Length > 0) label += $" {itemName}";
                    if (itemInstance.Length > 0) label += $"[{itemInstance}]";
                    if (valueName.Length > 0) label += $"/{valueName}";
                    list.Add($"{label} = {valueEl.Value.Trim()}");
                }
            }
        }

        return list;
    }

    /// <summary>按 组/组实例/项/项实例/值名 读取一个配置值（不存在返回 null）。</summary>
    public static string? ReadConfigValue(string configXml, string group, string groupInstance, string item, string itemInstance, string valueName)
    {
        var values = ParseConfigValues(configXml);
        var key = ValueKey(group ?? "", groupInstance ?? "", item ?? "", itemInstance ?? "", valueName ?? "");
        return values.TryGetValue(key, out var value) ? value : null;
    }

    /// <summary>
    /// 生成「SoftAP 批量开网」的一次性配置 XML：Interface wlan0 + 目标 WLAN Profile + 可选 WLAN 模式组 +
    /// Line / Tunnel Accept / Tunnel Connect + Host 1~4。未出现的配置组/项保持设备原值（部分导入）。
    /// </summary>
    public static string BuildBatchXml(string existingConfigXml, XpicoBatchConfig batch)
    {
        ArgumentNullException.ThrowIfNull(batch);
        ValidateBatch(batch);

        var root = LoadConfigRoot(existingConfigXml);
        var record = new XElement("configrecord", new XAttribute("version", ConfigRecordVersion));

        // 1) Interface wlan0：DHCP / IP / 网关（其余项原样保留）
        var existingInterface = ParseInterfaceValues(existingConfigXml, WlanInterface);
        if (existingInterface == null)
            throw new InvalidOperationException($"设备导出的配置中没有 Interface {WlanInterface}，未做任何修改");

        var dhcp = (batch.DhcpClient ?? "").Trim();
        if (dhcp.Length == 0) dhcp = "Disabled";
        var dhcpEnabled = dhcp.Equals("Enabled", StringComparison.OrdinalIgnoreCase);
        var interfaceValues = MergeInterfaceValues(
            existingInterface,
            dhcp,
            dhcpEnabled ? null : NormalizeCidr(batch.IpAddress),
            dhcpEnabled ? null : (string.IsNullOrWhiteSpace(batch.DefaultGateway) ? null : batch.DefaultGateway!.Trim()));
        record.Add(Group("Interface", WlanInterface, interfaceValues
            .Where(p => !string.IsNullOrWhiteSpace(p.Key))
            .Select(p => Item(p.Key.Trim(), p.Value ?? ""))
            .ToArray()));

        // 2) 目标 WLAN Profile：已有档位只换密码并启用；没有则新建
        var ssid = batch.Ssid.Trim();
        var existingProfile = ParseWlanProfileValues(existingConfigXml, ssid);
        List<KeyValuePair<string, string>> profileValues;
        if (existingProfile == null)
        {
            profileValues = BuildWlanProfileValues(ssid, batch.Passphrase);
        }
        else
        {
            profileValues = existingProfile
                .Where(p => !string.Equals(p.Key, "Security.WPAx Passphrase", StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (!string.IsNullOrEmpty(batch.Passphrase))
                profileValues.Add(new KeyValuePair<string, string>("Security.WPAx Passphrase", batch.Passphrase));
            profileValues = MergeValues(profileValues, new[] { new KeyValuePair<string, string>("Basic.State", "Enabled") });
        }
        record.Add(Group("WLAN Profile", ssid, BuildProfileItems(profileValues)));

        // 3) WLAN 模式（仅当识别/指定到字段且需要切换）
        if (batch.WlanMode != null && batch.WlanMode.NeedsChange)
        {
            var mode = batch.WlanMode;
            var modeItem = new XElement("configitem", new XAttribute("name", mode.Item));
            if (!string.IsNullOrWhiteSpace(mode.ItemInstance)) modeItem.Add(new XAttribute("instance", mode.ItemInstance));
            if (string.IsNullOrWhiteSpace(mode.ValueName))
            {
                modeItem.Add(new XElement("value", mode.TargetValue));
            }
            else
            {
                modeItem.Add(new XElement("value", new XAttribute("name", mode.ValueName), mode.TargetValue));
            }
            record.Add(Group(mode.Group, mode.GroupInstance ?? "", modeItem));
        }

        // 4) 隧道：Line Protocol=Tunnel，客户端模式（Tunnel Connect Always + Host 1..N，Tunnel Accept Disable）
        if (batch.TunnelClientMode)
        {
            record.Add(Group("Line", "1", Item("Protocol", "Tunnel")));

            var connectGroup = FindGroup(root, "Tunnel Connect", "1");
            var connectPlain = ReadPlainGroupValues(connectGroup);
            var connectMerged = MergeValues(connectPlain, new[] { new KeyValuePair<string, string>("Mode", "Always") });

            var connectItems = new List<XElement>();
            connectItems.AddRange(connectMerged.Select(p => Item(p.Key, p.Value ?? "")));
            foreach (var host in batch.Hosts.OrderBy(h => h.Instance))
            {
                var existingHost = ReadHostValues(root, host.Instance) ?? new List<KeyValuePair<string, string>>();
                var mergedHost = MergeHostValues(existingHost, host.Address, host.Port, host.Protocol);
                var instance = host.Instance.ToString(CultureInfo.InvariantCulture);
                var hostItem = new XElement("configitem", new XAttribute("name", "Host"), new XAttribute("instance", instance));
                foreach (var pair in mergedHost)
                {
                    var name = (pair.Key ?? "").Trim();
                    if (name.Length == 0) continue;
                    hostItem.Add(new XElement("value", new XAttribute("name", name), pair.Value ?? ""));
                }
                connectItems.Add(hostItem);
            }
            record.Add(Group("Tunnel Connect", "1", connectItems.ToArray()));
            record.Add(Group("Tunnel Accept", "1", Item("Mode", "Disable")));
        }

        return SerializeRecord(record);
    }

    /// <summary>校验批量开网参数，不合法时抛 <see cref="ArgumentException"/>。</summary>
    public static void ValidateBatch(XpicoBatchConfig batch)
    {
        ArgumentNullException.ThrowIfNull(batch);

        var dhcp = (batch.DhcpClient ?? "").Trim();
        if (dhcp.Length == 0) dhcp = "Disabled";
        if (!dhcp.Equals("Enabled", StringComparison.OrdinalIgnoreCase) && !dhcp.Equals("Disabled", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("DHCP Client 只能是 Enabled 或 Disabled");
        if (dhcp.Equals("Disabled", StringComparison.OrdinalIgnoreCase))
            NormalizeCidr(batch.IpAddress);
        if (!string.IsNullOrWhiteSpace(batch.DefaultGateway) && !TryParseIPv4(batch.DefaultGateway.Trim()))
            throw new ArgumentException("默认网关必须是 IPv4 地址，例如 192.168.1.1");

        var ssid = (batch.Ssid ?? "").Trim();
        if (ssid.Length == 0) throw new ArgumentException("目标 SSID 不能为空");
        if (ssid.Length > 32) throw new ArgumentException("SSID 最多 32 个字符");
        if (!string.IsNullOrEmpty(batch.Passphrase) && batch.Passphrase.Length < 8)
            throw new ArgumentException("WPA2 密码至少 8 个字符");

        if (batch.Hosts == null || batch.Hosts.Count == 0) throw new ArgumentException("至少填写一个 Host");
        var seen = new HashSet<int>();
        foreach (var host in batch.Hosts)
        {
            if (host == null) throw new ArgumentException("Host 不能为空");
            if (host.Instance is < MinHostInstance or > MaxHostInstance)
                throw new ArgumentException($"Host 实例号必须在 {MinHostInstance}~{MaxHostInstance} 之间");
            if (!seen.Add(host.Instance)) throw new ArgumentException($"Host {host.Instance} 重复");
            var address = (host.Address ?? "").Trim();
            if (address.Length == 0) throw new ArgumentException($"Host {host.Instance} 地址不能为空");
            if (address.Length > 50) throw new ArgumentException($"Host {host.Instance} 地址不能超过 50 个字符");
            if (host.Port is < 1 or > 65535) throw new ArgumentException($"Host {host.Instance} 端口必须在 1~65535 之间");
            var protocol = XpicoTunnelConfig.NormalizeProtocol(host.Protocol);
            if (!XpicoTunnelConfig.SupportedProtocols.Contains(protocol, StringComparer.OrdinalIgnoreCase))
                throw new ArgumentException($"不支持的协议：{host.Protocol}（可选：{string.Join(" / ", XpicoTunnelConfig.SupportedProtocols)}）");
        }

        if (batch.WlanMode != null)
        {
            if (string.IsNullOrWhiteSpace(batch.WlanMode.Group) || string.IsNullOrWhiteSpace(batch.WlanMode.Item))
                throw new ArgumentException("WLAN 模式字段缺少组名或项名");
            if (string.IsNullOrWhiteSpace(batch.WlanMode.TargetValue))
                throw new ArgumentException("WLAN 模式目标值不能为空");
        }
    }

    private static readonly (string From, string To)[] ApToStationMap =
    [
        ("SoftAP", "Station"),
        ("Soft AP", "Station"),
        ("AP", "STA"),
        ("Access Point", "Station"),
        ("AccessPoint", "Station"),
        ("SoftAP+Station", "Station"),
        ("Station+SoftAP", "Station"),
        ("SoftAP+STA", "STA"),
        ("STA+SoftAP", "STA"),
        ("AP+STA", "STA"),
        ("STA+AP", "STA"),
    ];

    private static bool IsModeLikeName(string name)
        => name.Contains("mode", StringComparison.OrdinalIgnoreCase) || name.Contains("模式");

    private static bool IsStationModeValue(string value)
        => value.Equals("Station", StringComparison.OrdinalIgnoreCase)
           || value.Equals("STA", StringComparison.OrdinalIgnoreCase)
           || value.Equals("Client", StringComparison.OrdinalIgnoreCase);

    /// <summary>把 WLAN 模式取值映射成切到 Station 后的取值；不认识返回 null。</summary>
    private static string? MapStationModeValue(string current)
    {
        var v = (current ?? "").Trim();
        if (v.Length == 0) return null;
        if (IsStationModeValue(v)) return v; // 已是 Station，无需切换
        foreach (var (from, to) in ApToStationMap)
            if (string.Equals(v, from, StringComparison.OrdinalIgnoreCase)) return to;
        return null;
    }

    /// <summary>读取配置组里的「无名 value」项（name → 值），用于原位保留原有项。</summary>
    private static List<KeyValuePair<string, string>> ReadPlainGroupValues(XElement? group)
    {
        var list = new List<KeyValuePair<string, string>>();
        if (group == null) return list;
        foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
        {
            var name = ((string?)item.Attribute("name") ?? "").Trim();
            if (name.Length == 0) continue;
            if (item.Attribute("instance") != null) continue; // 带实例的项（如 Host）单独处理
            var valueEl = item.Elements().FirstOrDefault(v => v.Name.LocalName == "value" && v.Attribute("name") == null);
            if (valueEl == null) continue;
            list.Add(new KeyValuePair<string, string>(name, valueEl.Value.Trim()));
        }
        return list;
    }

    /// <summary>把 "Item.ValueName" 键的 WLAN Profile 值展开成 configitem（带名字的 value）。</summary>
    private static XElement[] BuildProfileItems(IEnumerable<KeyValuePair<string, string>> wlanValues)
    {
        var items = new Dictionary<string, List<XElement>>(StringComparer.OrdinalIgnoreCase);
        var order = new List<string>();
        foreach (var pair in wlanValues)
        {
            var key = (pair.Key ?? "").Trim();
            if (key.Length == 0) continue;
            var dot = key.IndexOf('.');
            if (dot <= 0 || dot >= key.Length - 1)
                throw new ArgumentException($"WLAN 字段名应形如 Basic.Network Name，实际为 {key}");
            var itemName = key[..dot];
            var valueName = key[(dot + 1)..];
            if (!items.TryGetValue(itemName, out var bucket))
            {
                bucket = new List<XElement>();
                items[itemName] = bucket;
                order.Add(itemName);
            }
            bucket.Add(new XElement("value", new XAttribute("name", valueName), pair.Value ?? ""));
        }

        return order
            .Select(itemName => new XElement("configitem", new XAttribute("name", itemName), items[itemName]))
            .ToArray();
    }

    private static string SerializeRecord(XElement record)
    {
        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" standalone=\"yes\"?>");
        sb.AppendLine("<!-- Automatically generated XML -->");
        sb.AppendLine("<!DOCTYPE configrecord [");
        sb.AppendLine(DtdSubset);
        sb.AppendLine("]>");
        sb.Append(record.ToString(SaveOptions.None));
        return sb.ToString();
    }

    private static bool TryParseIPv4(string text)
        => System.Net.IPAddress.TryParse(text, out var addr)
           && addr.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork;

    /// <summary>规范化 "a.b.c.d" 或 "a.b.c.d/prefix"（缺省 /24），返回 "a.b.c.d/prefix"。</summary>
    private static string NormalizeCidr(string ipText)
    {
        var text = (ipText ?? "").Trim();
        if (text.Length == 0) throw new ArgumentException("IP 地址不能为空");
        var slash = text.IndexOf('/');
        var addressPart = slash >= 0 ? text[..slash].Trim() : text;
        var prefixPart = slash >= 0 ? text[(slash + 1)..].Trim() : "24";
        if (!TryParseIPv4(addressPart)) throw new ArgumentException($"IP 地址格式不正确：{text}");
        if (!int.TryParse(prefixPart, NumberStyles.Integer, CultureInfo.InvariantCulture, out var prefix) || prefix is < 1 or > 32)
            throw new ArgumentException($"子网前缀长度必须是 1~32：{text}");
        return $"{System.Net.IPAddress.Parse(addressPart)}/{prefix}";
    }

    public static bool MatchesTunnelConfig(XpicoTunnelState state, XpicoTunnelConfig config, out string mismatch)
    {
        ArgumentNullException.ThrowIfNull(state);
        ArgumentNullException.ThrowIfNull(config);

        var protocol = XpicoTunnelConfig.NormalizeProtocol(config.Protocol);

        if (!EqualsIgnore(state.LineProtocol, "Tunnel"))
            return Fail($"Line 1 Protocol 期望 Tunnel，实际 {Show(state.LineProtocol)}", out mismatch);

        if (config.Mode == XpicoTunnelMode.Client)
        {
            if (!EqualsIgnore(state.AcceptMode, "Disable"))
                return Fail($"Tunnel Accept Mode 期望 Disable，实际 {Show(state.AcceptMode)}", out mismatch);
            if (!EqualsIgnore(state.ConnectMode, "Always"))
                return Fail($"Tunnel Connect Mode 期望 Always，实际 {Show(state.ConnectMode)}", out mismatch);
            if (!EqualsIgnore(state.ConnectHostAddress, config.ServerHost.Trim()))
                return Fail($"Tunnel Connect Host Address 期望 {config.ServerHost.Trim()}，实际 {Show(state.ConnectHostAddress)}", out mismatch);
            if (!EqualsIgnore(state.ConnectHostPort, config.ServerPort.ToString(CultureInfo.InvariantCulture)))
                return Fail($"Tunnel Connect Host Port 期望 {config.ServerPort}，实际 {Show(state.ConnectHostPort)}", out mismatch);
            if (!EqualsIgnore(state.ConnectHostProtocol, protocol))
                return Fail($"Tunnel Connect Host Protocol 期望 {protocol}，实际 {Show(state.ConnectHostProtocol)}", out mismatch);
        }
        else
        {
            if (!EqualsIgnore(state.ConnectMode, "Disable"))
                return Fail($"Tunnel Connect Mode 期望 Disable，实际 {Show(state.ConnectMode)}", out mismatch);
            if (!EqualsIgnore(state.AcceptMode, "Always"))
                return Fail($"Tunnel Accept Mode 期望 Always，实际 {Show(state.AcceptMode)}", out mismatch);
            if (!EqualsIgnore(state.AcceptLocalPort, config.LocalPort.ToString(CultureInfo.InvariantCulture)))
                return Fail($"Tunnel Accept Local Port 期望 {config.LocalPort}，实际 {Show(state.AcceptLocalPort)}", out mismatch);
            if (!EqualsIgnore(state.AcceptProtocol, protocol))
                return Fail($"Tunnel Accept Protocol 期望 {protocol}，实际 {Show(state.AcceptProtocol)}", out mismatch);
            if (!EqualsIgnore(state.AcceptMultipleConnections, "Disabled"))
                return Fail($"Tunnel Accept Multiple Connections 期望 Disabled，实际 {Show(state.AcceptMultipleConnections)}", out mismatch);
        }

        mismatch = "";
        return true;
    }

    /// <summary>「读取配置」额外展示的配置组（隧道之外的接口、无线、导入控制、打包/断开策略等）。</summary>
    private static readonly (string Group, string Instance)[] ConfigGroupWhitelist =
    [
        ("XML Import Control", ""),
        ("HTTP Server", ""),
        ("Interface", "eth0"),
        ("Interface", "wlan0"),
        ("WLAN Profile", "*"),
        ("Tunnel Packing", "1"),
        ("Tunnel Disconnect", "1"),
        ("Tunnel Line", "1"),
        ("NTP", ""),
        ("MQTT", "1"),
    ];

    /// <summary>「读取状态」展示的状态组；Diagnostics / CPM 等内部诊断组体积大且无现场价值，不读。</summary>
    private static readonly (string Group, string Instance)[] StatusGroupWhitelist =
    [
        ("Device", ""),
        ("Clock", ""),
        ("NTP", ""),
        ("Interface", "eth0"),
        ("Interface", "wlan0"),
        ("WLAN", "wlan0"),
        ("Interface Counters", "eth0"),
        ("Interface Counters", "wlan0"),
        ("Tunnel", "1"),
        ("Line", "1"),
        ("File System", ""),
        ("Radio", ""),
        ("Bridge", ""),
    ];

    private static IReadOnlyList<XpicoValueGroup> ReadConfigGroups(XElement root)
        => ReadGroups(root, "configgroup", ConfigGroupWhitelist, null);

    private static IReadOnlyList<XpicoValueGroup> ReadStatusGroups(XElement root)
        => ReadGroups(root, "statusgroup", StatusGroupWhitelist, "Current Connection");

    private static List<XpicoValueGroup> ReadGroups(
        XElement root,
        string groupElementName,
        IEnumerable<(string Group, string Instance)> whitelist,
        string? skipItemName)
    {
        var result = new List<XpicoValueGroup>();
        foreach (var (group, instance) in whitelist)
        {
            var matched = root.Elements()
                .Where(e => string.Equals(e.Name.LocalName, groupElementName, StringComparison.OrdinalIgnoreCase)
                    && string.Equals((string?)e.Attribute("name"), group, StringComparison.OrdinalIgnoreCase)
                    && (instance == "*" || string.Equals((string?)e.Attribute("instance") ?? "", instance, StringComparison.OrdinalIgnoreCase)))
                .ToList();

            foreach (var groupEl in matched)
                result.Add(ReadGroup(groupEl, group, (string?)groupEl.Attribute("instance"), skipItemName));
        }

        return result;
    }

    /// <summary>把一个配置组/状态组原样展开成「项 → 值」；带名字的 value 展开为「项.值名」。</summary>
    private static XpicoValueGroup ReadGroup(XElement groupEl, string name, string? instance, string? skipItemName)
    {
        var values = new List<KeyValuePair<string, string>>();
        foreach (var item in groupEl.Elements().Where(e => e.Name.LocalName.EndsWith("item", StringComparison.OrdinalIgnoreCase)))
        {
            var itemName = ((string?)item.Attribute("name") ?? "").Trim();
            if (itemName.Length == 0) continue;
            if (skipItemName != null && string.Equals(itemName, skipItemName, StringComparison.OrdinalIgnoreCase)) continue;

            var valueEls = item.Elements().Where(e => e.Name.LocalName == "value").ToList();
            var named = valueEls.Any(e => e.Attribute("name") != null);
            foreach (var valueEl in valueEls)
            {
                var valueName = ((string?)valueEl.Attribute("name") ?? "").Trim();
                var key = named && valueName.Length > 0 ? $"{itemName}.{valueName}" : itemName;
                var text = valueEl.Value.Trim();
                var unique = key;
                for (var n = 2; values.Any(v => v.Key == unique); n++) unique = $"{key}#{n}";
                values.Add(new KeyValuePair<string, string>(unique, text));
            }
        }

        return new XpicoValueGroup(name, string.IsNullOrEmpty(instance) ? null : instance, values);
    }

    /// <summary>status 的 Tunnel "Current Connection" 按出现顺序展开成实际连接列表。</summary>
    private static List<XpicoTunnelLink> ReadTunnelLinks(XElement root, IReadOnlyList<XpicoHostEntry>? hosts)
    {
        var links = new List<XpicoTunnelLink>();
        var tunnel = root.Elements().FirstOrDefault(e => e.Name.LocalName == "statusgroup"
            && string.Equals((string?)e.Attribute("name"), "Tunnel", StringComparison.OrdinalIgnoreCase)
            && string.Equals((string?)e.Attribute("instance") ?? "", "1", StringComparison.OrdinalIgnoreCase));
        if (tunnel == null) return links;

        var current = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in tunnel.Elements().Where(e => e.Name.LocalName == "statusitem"
            && string.Equals((string?)e.Attribute("name"), "Current Connection", StringComparison.OrdinalIgnoreCase)))
        {
            foreach (var valueEl in item.Elements().Where(e => e.Name.LocalName == "value"))
            {
                var valueName = ((string?)valueEl.Attribute("name") ?? "").Trim();
                if (valueName.Length == 0) continue;

                // Local Port 是每条连接的第一个值，再次出现说明上一条已经读完。
                if (string.Equals(valueName, "Local Port", StringComparison.OrdinalIgnoreCase) && current.Count > 0)
                {
                    links.Add(ToTunnelLink(current, hosts));
                    current.Clear();
                }

                current[valueName] = valueEl.Value.Trim();
            }
        }

        if (current.Count > 0) links.Add(ToTunnelLink(current, hosts));
        return links;
    }

    private static XpicoTunnelLink ToTunnelLink(IReadOnlyDictionary<string, string> values, IReadOnlyList<XpicoHostEntry>? hosts)
    {
        string? Get(string key) => values.TryGetValue(key, out var v) ? v : null;

        var remote = Get("Remote IP Address");
        var remotePort = Get("Remote Port");
        var hostInstance = 0;
        if (hosts != null)
        {
            foreach (var host in hosts)
            {
                if (!string.Equals((host.Address ?? "").Trim(), (remote ?? "").Trim(), StringComparison.OrdinalIgnoreCase)) continue;
                if (!string.Equals((host.Port ?? "").Trim(), (remotePort ?? "").Trim(), StringComparison.OrdinalIgnoreCase)) continue;
                hostInstance = host.Instance;
                break;
            }
        }

        return new XpicoTunnelLink(
            hostInstance,
            remote,
            remotePort,
            Get("Local Port"),
            Get("Uptime"),
            Get("Octets from Line"),
            Get("Octets from Network"));
    }

    private static bool Fail(string message, out string mismatch)
    {
        mismatch = message;
        return false;
    }

    private static string Show(string? value) => string.IsNullOrWhiteSpace(value) ? "<缺失>" : value.Trim();

    private static bool EqualsIgnore(string? a, string b)
        => string.Equals((a ?? "").Trim(), b, StringComparison.OrdinalIgnoreCase);

    private static XElement? FindGroup(XElement root, string group, string instance)
        => root.Elements().FirstOrDefault(e => e.Name.LocalName == "configgroup"
            && string.Equals((string?)e.Attribute("name"), group, StringComparison.OrdinalIgnoreCase)
            && string.Equals((string?)e.Attribute("instance") ?? "", instance, StringComparison.OrdinalIgnoreCase));

    private static XElement? FindHostItem(XElement root, int hostInstance)
    {
        var groupEl = FindGroup(root, "Tunnel Connect", "1");
        var instance = hostInstance.ToString(CultureInfo.InvariantCulture);
        return groupEl?.Elements().FirstOrDefault(e => e.Name.LocalName == "configitem"
            && string.Equals((string?)e.Attribute("name"), "Host", StringComparison.OrdinalIgnoreCase)
            && string.Equals((string?)e.Attribute("instance") ?? "1", instance, StringComparison.OrdinalIgnoreCase));
    }

    private static List<KeyValuePair<string, string>>? ReadHostValues(XElement root, int hostInstance)
    {
        var item = FindHostItem(root, hostInstance);
        if (item == null) return null;

        return item.Elements()
            .Where(e => e.Name.LocalName == "value")
            .Select(e => new KeyValuePair<string, string>((string?)e.Attribute("name") ?? "", e.Value))
            .ToList();
    }

    private static XElement LoadConfigRoot(string configXml)
    {
        if (string.IsNullOrWhiteSpace(configXml)) throw new ArgumentException("配置 XML 为空", nameof(configXml));

        XDocument doc;
        try
        {
            using var text = new StringReader(configXml);
            using var reader = XmlReader.Create(text, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null });
            doc = XDocument.Load(reader);
        }
        catch (XmlException ex)
        {
            throw new FormatException("配置 XML 解析失败：" + ex.Message, ex);
        }

        var root = doc.Root ?? throw new FormatException("配置 XML 缺少根节点");
        if (!string.Equals(root.Name.LocalName, "configrecord", StringComparison.OrdinalIgnoreCase))
            throw new FormatException($"配置 XML 根节点应为 configrecord，实际为 {root.Name.LocalName}");
        return root;
    }

    private static void ValidateHostInstance(int hostInstance)
    {
        if (hostInstance is < MinHostInstance or > MaxHostInstance)
            throw new ArgumentOutOfRangeException(nameof(hostInstance),
                $"Host 实例号必须在 {MinHostInstance}~{MaxHostInstance} 之间");
    }

    private static string ValueKey(string group, string groupInstance, string item, string itemInstance, string valueName)
        => $"{group.ToLowerInvariant()}|{groupInstance.ToLowerInvariant()}/{item.ToLowerInvariant()}|{itemInstance.ToLowerInvariant()}/{valueName.ToLowerInvariant()}";

    /// <summary>按名称替换值：已有项原位替换，其余保持原顺序，缺少的追加到末尾。</summary>
    private static List<KeyValuePair<string, string>> MergeValues(
        IEnumerable<KeyValuePair<string, string>> existing,
        IEnumerable<KeyValuePair<string, string>> desired)
    {
        var pending = desired.ToList();
        var result = new List<KeyValuePair<string, string>>();
        foreach (var pair in existing)
        {
            var match = pending.FirstOrDefault(p => string.Equals(p.Key, pair.Key, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrEmpty(match.Key))
            {
                pending.Remove(match);
                result.Add(new KeyValuePair<string, string>(pair.Key, match.Value));
            }
            else
            {
                result.Add(pair);
            }
        }
        result.AddRange(pending);
        return result;
    }

    private static XElement Group(string name, string instance, params XElement[] items)
        => new("configgroup", new XAttribute("name", name), new XAttribute("instance", instance), items);

    private static XElement Item(string name, string value)
        => new("configitem", new XAttribute("name", name), new XElement("value", value));

    private static XElement HostItem(string address, int port, string protocol)
        => new("configitem", new XAttribute("name", "Host"), new XAttribute("instance", "1"),
            new XElement("value", new XAttribute("name", "Address"), address),
            new XElement("value", new XAttribute("name", "Port"), port.ToString(CultureInfo.InvariantCulture)),
            new XElement("value", new XAttribute("name", "Protocol"), protocol));
}
