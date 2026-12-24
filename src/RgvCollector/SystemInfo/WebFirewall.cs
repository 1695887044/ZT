using System.Runtime.InteropServices;

namespace RgvCollector.SystemInfo;

// 只读取当前 Windows 防火墙策略。匹配规则不等于从另一台设备实测可达。
internal static class WebFirewall
{
    internal record Profile(string Name, string State);

    internal static bool IncludesPort(string? ports, int port)
    {
        if (string.IsNullOrWhiteSpace(ports) || ports == "*") return true;
        foreach (var item in ports.Split(',', StringSplitOptions.TrimEntries))
        {
            var range = item.Split('-', 2);
            if (int.TryParse(range[0], out var first) && (range.Length == 1 ? port == first :
                int.TryParse(range[1], out var last) && first <= port && port <= last)) return true;
        }
        return false;
    }

    // 同一台电脑可能同时使用域、专用、公用网络，分开报告，避免合并为“全部已放行”。
    public static Profile[] Inspect(int port)
    {
        if (!OperatingSystem.IsWindows()) return [];
        dynamic policy = Activator.CreateInstance(Type.GetTypeFromProgID("HNetCfg.FwPolicy2", true)!)!;
        try
        {
            int current = policy.CurrentProfileTypes;
            int allow = 0, block = 0;
            foreach (dynamic rule in policy.Rules)
            {
                try
                {
                    if (!(bool)rule.Enabled || (int)rule.Direction != 1) continue;
                    int protocol = rule.Protocol;
                    if (protocol != 256 && (protocol != 6 || !IncludesPort((string?)rule.LocalPorts, port))) continue;
                    string? program = rule.ApplicationName;
                    if (!string.IsNullOrWhiteSpace(program) && program != "*" &&
                        !string.Equals(Environment.ExpandEnvironmentVariables(program), Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) continue;
                    string? service = rule.ServiceName;
                    if (!string.IsNullOrWhiteSpace(service) && service != "*") continue;
                    if ((int)rule.Action == 0) block |= (int)rule.Profiles;
                    else allow |= (int)rule.Profiles;
                }
                finally { Marshal.ReleaseComObject(rule); }
            }

            var results = new List<Profile>();
            foreach (var (id, name) in new[] { (1, "域网络"), (2, "专用网络"), (4, "公用网络") })
            {
                if ((current & id) == 0) continue;
                var state = !(bool)policy.FirewallEnabled[id] ? "disabled" :
                    (bool)policy.BlockAllInboundTraffic[id] ? "blocked" :
                    (block & id) != 0 ? "blockRule" : (allow & id) != 0 ? "allowRule" :
                    (int)policy.DefaultInboundAction[id] == 1 ? "defaultAllow" : "missing";
                results.Add(new(name, state));
            }
            return results.ToArray();
        }
        finally { Marshal.ReleaseComObject(policy); }
    }
}
