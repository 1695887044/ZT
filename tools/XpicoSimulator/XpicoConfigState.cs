using System.Globalization;
using System.Xml;
using System.Xml.Linq;

namespace XpicoSimulator;

public sealed record SimulatorTunnelSnapshot(
    string LineProtocol,
    string AcceptMode,
    int AcceptLocalPort,
    string ConnectMode,
    string ConnectHost,
    int ConnectPort);

/// <summary>
/// 模拟 xPico 240 的配置存储，默认状态与手册截图一致：
/// Line 1 Protocol=Tunnel，Tunnel Accept Mode=Always / Local Port=20001 / Protocol=TCP，Tunnel Connect Mode=Disable。
/// </summary>
public sealed class XpicoConfigState
{
    private readonly object _lock = new();
    private readonly XDocument _doc;
    private readonly string _macAddress;

    public XpicoConfigState(string macAddress)
    {
        _macAddress = macAddress;
        _doc = CreateDefault();
    }

    private static XDocument CreateDefault()
    {
        var root = new XElement("configrecord", new XAttribute("version", "0.1.0.1"),
            Group("Line", "1",
                Item("State", "Enabled"),
                Item("Protocol", "Tunnel"),
                Item("Baud Rate", "115200")),
            Group("Tunnel Accept", "1",
                Item("Mode", "Always"),
                Item("Local Port", "20001"),
                Item("Multiple Connections", "Disabled"),
                Item("Protocol", "TCP")),
            Group("Tunnel Connect", "1",
                Item("Mode", "Disable"),
                new XElement("configitem", new XAttribute("name", "Host"), new XAttribute("instance", "1"),
                    new XElement("value", new XAttribute("name", "Address"), ""),
                    new XElement("value", new XAttribute("name", "Port"), ""),
                    new XElement("value", new XAttribute("name", "Protocol"), "TCP")),
                Item("Connections", "Sequential")),
            // 与真机导出的字段名保持一致，便于验证「网络参数批量下发」。
            Group("Interface", "eth0",
                Item("State", "Enabled"),
                Item("Hostname", ""),
                Item("Priority", "1"),
                Item("MSS", "1460 bytes"),
                Item("DHCP Client", "Enabled"),
                Item("DHCP Client Lease duration", "1 day"),
                Item("DHCP Server", "Disabled"),
                Item("IP Address", "<None>"),
                Item("Domain", ""),
                Item("Default Gateway", "<None>"),
                Item("DNS", "DHCP")),
            Group("Interface", "wlan0",
                Item("State", "Enabled"),
                Item("Hostname", ""),
                Item("Priority", "1"),
                Item("MSS", "1460 bytes"),
                Item("DHCP Client", "Disabled"),
                Item("IP Address", "192.168.1.111/24"),
                Item("Domain", ""),
                Item("Default Gateway", "<None>"),
                Item("IPv6 State", "Disabled")),
            // 真机上 WLAN Profile 的 instance 就是 SSID，item 为 Basic/Security，value 带名字。
            Group("WLAN Profile", "ZTRGV_FNS_B4",
                NamedItem("Basic", ("Network Name", "ZTRGV_FNS_B4"), ("State", "Enabled")),
                NamedItem("Security", ("Suite", "WPA2"), ("WPAx Authentication", "PSK"),
                    ("WPAx Key Type", "Passphrase"), ("WPAx Passphrase", "<Configured>"))),
            Group("WLAN Profile", "Streamline_WIFI",
                NamedItem("Basic", ("Network Name", "Streamline_WIFI"), ("State", "Enabled")),
                NamedItem("Security", ("Suite", "WPA2"), ("WPAx Authentication", "PSK"),
                    ("WPAx Key Type", "Passphrase"), ("WPAx Passphrase", "<Configured>"))));
        return new XDocument(new XDeclaration("1.0", null, "yes"), root);
    }

    /// <summary>模拟 POST /export/config；groupList 为 null/空时导出全部组。</summary>
    public string ExportConfig(string? groupList)
    {
        lock (_lock)
        {
            var root = _doc.Root!;
            IEnumerable<XElement> groups = root.Elements("configgroup");
            if (!string.IsNullOrWhiteSpace(groupList))
            {
                var filters = ParseGroupList(groupList);
                groups = groups.Where(g => filters.Any(f => GroupMatches(g, f)));
            }
            var record = new XElement("configrecord", new XAttribute("version", "0.1.0.1"), groups.Select(g => new XElement(g)));
            return "<?xml version=\"1.0\" standalone=\"yes\"?>\n" + record.ToString(SaveOptions.None);
        }
    }

    /// <summary>模拟极简的 POST /export/status，便于后续识别型号。</summary>
    public string ExportStatus(string? groupList)
    {
        var status = new XElement("statusrecord", new XAttribute("version", "0.1.0.1"),
            new XElement("statusgroup", new XAttribute("name", "Device"),
                new XElement("statusitem", new XAttribute("name", "Product Type"), new XElement("value", "xPico 240")),
                new XElement("statusitem", new XAttribute("name", "Product ID"), new XElement("value", "X2")),
                new XElement("statusitem", new XAttribute("name", "MAC Address"), new XElement("value", _macAddress)),
                new XElement("statusitem", new XAttribute("name", "Firmware Version"), new XElement("value", "SIM-1.0.0"))));
        return "<?xml version=\"1.0\" standalone=\"yes\"?>\n" + status.ToString(SaveOptions.None);
    }

    /// <summary>模拟 POST /import/config：按组名/实例/项名合并，未出现的字段保持不变。</summary>
    public void ImportConfig(string xml)
    {
        if (string.IsNullOrWhiteSpace(xml)) throw new InvalidOperationException("配置 XML 为空");

        XDocument incoming;
        try
        {
            using var text = new StringReader(xml);
            using var reader = XmlReader.Create(text, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null });
            incoming = XDocument.Load(reader);
        }
        catch (XmlException ex)
        {
            throw new InvalidOperationException("配置 XML 解析失败：" + ex.Message, ex);
        }

        var incomingRoot = incoming.Root ?? throw new InvalidOperationException("配置 XML 缺少根节点");
        if (!string.Equals(incomingRoot.Name.LocalName, "configrecord", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("配置 XML 根节点不是 configrecord");

        lock (_lock)
        {
            var root = _doc.Root!;
            foreach (var group in incomingRoot.Elements().Where(e => e.Name.LocalName == "configgroup"))
            {
                var groupName = (string?)group.Attribute("name");
                if (string.IsNullOrWhiteSpace(groupName)) continue;
                var groupInstance = (string?)group.Attribute("instance") ?? "";
                var targetGroup = FindGroup(root, groupName, groupInstance);
                if (targetGroup == null)
                {
                    targetGroup = new XElement("configgroup", new XAttribute("name", groupName));
                    if (groupInstance.Length > 0) targetGroup.Add(new XAttribute("instance", groupInstance));
                    root.Add(targetGroup);
                }

                foreach (var item in group.Elements().Where(e => e.Name.LocalName == "configitem"))
                {
                    var itemName = (string?)item.Attribute("name");
                    if (string.IsNullOrWhiteSpace(itemName)) continue;
                    var itemInstance = (string?)item.Attribute("instance") ?? "";
                    var targetItem = targetGroup.Elements("configitem").FirstOrDefault(e =>
                        Eq((string?)e.Attribute("name"), itemName) && Eq((string?)e.Attribute("instance") ?? "", itemInstance));
                    if (targetItem == null)
                    {
                        targetItem = new XElement("configitem", new XAttribute("name", itemName));
                        if (itemInstance.Length > 0) targetItem.Add(new XAttribute("instance", itemInstance));
                        targetGroup.Add(targetItem);
                    }

                    var incomingValues = item.Elements("value").ToList();
                    var namedValues = incomingValues.Any(v => v.Attribute("name") != null);
                    if (namedValues)
                    {
                        foreach (var value in incomingValues)
                        {
                            var valueName = (string?)value.Attribute("name");
                            if (string.IsNullOrWhiteSpace(valueName)) continue;
                            var targetValue = targetItem.Elements("value").FirstOrDefault(v => Eq((string?)v.Attribute("name"), valueName));
                            if (targetValue == null)
                            {
                                targetValue = new XElement("value", new XAttribute("name", valueName));
                                targetItem.Add(targetValue);
                            }
                            targetValue.Value = value.Value;
                        }
                    }
                    else
                    {
                        var value = incomingValues.FirstOrDefault();
                        if (value == null) continue;
                        var targetValue = targetItem.Elements("value").FirstOrDefault(v => v.Attribute("name") == null);
                        if (targetValue == null)
                        {
                            targetValue = new XElement("value");
                            targetItem.Add(targetValue);
                        }
                        targetValue.Value = value.Value;
                    }
                }
            }
        }
    }

    public SimulatorTunnelSnapshot GetTunnelSnapshot()
    {
        lock (_lock)
        {
            var root = _doc.Root!;
            return new SimulatorTunnelSnapshot(
                GetItem(root, "Line", "1", "Protocol") ?? "None",
                GetItem(root, "Tunnel Accept", "1", "Mode") ?? "Disable",
                ParseInt(GetItem(root, "Tunnel Accept", "1", "Local Port")),
                GetItem(root, "Tunnel Connect", "1", "Mode") ?? "Disable",
                GetHostValue(root, "Address") ?? "",
                ParseInt(GetHostValue(root, "Port")));
        }
    }

    private static List<(string Name, string? Instance)> ParseGroupList(string groupList)
    {
        var list = new List<(string, string?)>();
        foreach (var part in groupList.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var idx = part.IndexOf(':');
            if (idx >= 0)
                list.Add((part[..idx].Trim(), part[(idx + 1)..].Trim()));
            else
                list.Add((part.Trim(), null));
        }
        return list;
    }

    private static bool GroupMatches(XElement group, (string Name, string? Instance) filter)
    {
        if (!Eq((string?)group.Attribute("name"), filter.Name)) return false;
        if (filter.Instance == null) return true;
        return Eq((string?)group.Attribute("instance") ?? "", filter.Instance);
    }

    private static XElement? FindGroup(XElement root, string name, string instance)
        => root.Elements("configgroup").FirstOrDefault(e =>
            Eq((string?)e.Attribute("name"), name) && Eq((string?)e.Attribute("instance") ?? "", instance));

    private static string? GetItem(XElement root, string group, string instance, string item)
    {
        var groupEl = FindGroup(root, group, instance);
        var itemEl = groupEl?.Elements("configitem").FirstOrDefault(e => Eq((string?)e.Attribute("name"), item));
        return itemEl?.Elements("value").FirstOrDefault(v => v.Attribute("name") == null)?.Value.Trim();
    }

    private static string? GetHostValue(XElement root, string valueName)
    {
        var groupEl = FindGroup(root, "Tunnel Connect", "1");
        var itemEl = groupEl?.Elements("configitem").FirstOrDefault(e =>
            Eq((string?)e.Attribute("name"), "Host") && Eq((string?)e.Attribute("instance") ?? "", "1"));
        return itemEl?.Elements("value").FirstOrDefault(v => Eq((string?)v.Attribute("name"), valueName))?.Value.Trim();
    }

    private static int ParseInt(string? value)
        => int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : 0;

    private static bool Eq(string? a, string? b) => string.Equals(a ?? "", b ?? "", StringComparison.OrdinalIgnoreCase);

    private static XElement Group(string name, string instance, params XElement[] items)
        => new("configgroup", new XAttribute("name", name), new XAttribute("instance", instance), items);

    private static XElement Item(string name, string value)
        => new("configitem", new XAttribute("name", name), new XElement("value", value));

    private static XElement NamedItem(string name, params (string Name, string Value)[] values)
        => new("configitem", new XAttribute("name", name),
            values.Select(v => new XElement("value", new XAttribute("name", v.Name), v.Value)));
}
