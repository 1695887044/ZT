using System.Globalization;

namespace XpicoModule;

/// <summary>
/// 把隧道配置下发给 xPico 设备：导入部分 XML → Save 写入 Flash → 回读配置校验。
/// </summary>
public sealed class XpicoProvisioningService
{
    /// <summary>
    /// 设置后，「只改 Host」每次尝试都会把导出/提交的 XML 落盘到 &lt;DumpDirectory&gt;/xpico-debug/ 下，便于现场排查导入被设备断开的问题。
    /// </summary>
    public string? DumpDirectory { get; set; }

    /// <summary>供测试注入请求通道（默认 null = 直连设备）。</summary>
    public Func<Uri, XpicoCredentials, XpicoWebApiClient>? ClientFactory { get; set; }

    public async Task<XpicoConfigureResult> ConfigureAsync(
        Uri deviceBaseUri,
        XpicoTunnelConfig config,
        XpicoCredentials credentials,
        bool verify = true,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(config);
        ArgumentNullException.ThrowIfNull(credentials);
        config.Validate();

        var xml = XpicoConfigBuilder.BuildTunnelConfigXml(config);
        try
        {
            using var client = new XpicoWebApiClient(deviceBaseUri, credentials);
            await client.ImportConfigAsync(xml, ct).ConfigureAwait(false);
            await client.SaveAsync(ct).ConfigureAwait(false);

            if (!verify)
                return new XpicoConfigureResult(true, "配置已导入并保存（未回读校验）", config.Mode, xml);

            var exported = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            XpicoTunnelState state;
            try
            {
                state = XpicoConfigBuilder.ParseTunnelState(exported);
            }
            catch (Exception ex) when (ex is FormatException)
            {
                return new XpicoConfigureResult(false, "配置已导入并保存，但回读 XML 解析失败：" + ex.Message, config.Mode, xml, null, ex.Message);
            }

            if (XpicoConfigBuilder.MatchesTunnelConfig(state, config, out var mismatch))
                return new XpicoConfigureResult(true, "配置成功，回读校验通过", config.Mode, xml, state);

            return new XpicoConfigureResult(false, "配置已导入并保存，但回读校验不一致：" + mismatch, config.Mode, xml, state, mismatch);
        }
        catch (OperationCanceledException) { throw; }
        catch (XpicoApiException ex)
        {
            return new XpicoConfigureResult(false, ex.Message, config.Mode, xml, null, ex.Message);
        }
        catch (Exception ex)
        {
            return new XpicoConfigureResult(false, "配置失败：" + ex.Message, config.Mode, xml, null, ex.Message);
        }
    }

    /// <summary>
    /// 只改指定 Host 实例（默认业务上只用 Host 4）：整份导出读出现有值 → 合并 Address/Port/Protocol →
    /// 只导入该 Host 的 XML → Save → 再整份导出，既校验目标三项，也比对其它配置项确认未被改动。
    /// </summary>
    public async Task<XpicoHostConfigureResult> ConfigureHostAsync(
        Uri deviceBaseUri,
        int hostInstance,
        string address,
        int port,
        string protocol,
        XpicoCredentials credentials,
        bool verify = true,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(credentials);

        var addr = (address ?? "").Trim();
        var proto = XpicoTunnelConfig.NormalizeProtocol(protocol);
        var xml = "";

        try
        {
            ValidateHostTarget(hostInstance, addr, port, proto);

            using var client = ClientFactory?.Invoke(deviceBaseUri, credentials)
                ?? new XpicoWebApiClient(deviceBaseUri, credentials);

            var dumpDir = PrepareDumpDirectory(deviceBaseUri, $"host{hostInstance}");
            DumpText(dumpDir, "request.txt",
                $"hostInstance={hostInstance}\naddress={addr}\nport={port}\nprotocol={proto}\ntime={DateTime.Now:yyyy-MM-dd HH:mm:ss}");

            var beforeXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            DumpText(dumpDir, "before.xml", beforeXml);
            var beforeValues = XpicoConfigBuilder.ParseConfigValues(beforeXml);
            var existing = XpicoConfigBuilder.ParseHostValues(beforeXml, hostInstance);
            if (existing == null)
            {
                var known = XpicoConfigBuilder.ListHostInstances(beforeXml);
                var hint = known.Count > 0
                    ? $"（设备导出中只有 Host {string.Join("、Host ", known)}）"
                    : "（设备导出的配置里没有 Tunnel Connect 分组或没有任何 Host 项）";
                return new XpicoHostConfigureResult(false,
                    $"设备导出的配置中没有 Tunnel Connect Host {hostInstance}{hint}，未做任何修改",
                    hostInstance, addr, port, proto, "");
            }

            var merged = XpicoConfigBuilder.MergeHostValues(existing, addr, port, proto);
            xml = XpicoConfigBuilder.BuildHostOnlyXml(hostInstance, merged);
            DumpText(dumpDir, "sent.xml", xml);

            // 导入应答可能拿不到（真机实测导入请求被设备断开连接）：先回读确认是否其实已经写进去了
            string importNote;
            try
            {
                await client.ImportConfigAsync(xml, ct).ConfigureAwait(false);
                importNote = client.LastImportVariant == null
                    ? ""
                    : $"（标准导入方式被设备断开，改用「{client.LastImportVariant}」成功）";
            }
            catch (XpicoApiException ex)
            {
                var confirmed = await ConfirmHostAppliedAsync(client, hostInstance, addr, port, proto, ct).ConfigureAwait(false);
                if (confirmed == null)
                {
                    // 回退：改成与「整套隧道配置」一样的报文结构（Line 1 + Tunnel Accept 1 + Tunnel Connect 1，
                    // 值全部取自设备导出，只把 Host:N 换成新值）。设备若不接受只含 Host 一个 configitem 的 Tunnel Connect 组，这一步能过。
                    var fallbackXml = XpicoConfigBuilder.BuildHostWithTunnelXml(beforeXml, hostInstance, merged);
                    DumpText(dumpDir, "sent-fallback.xml", fallbackXml);
                    try
                    {
                        await client.ImportConfigAsync(fallbackXml, ct).ConfigureAwait(false);
                        xml = fallbackXml;
                        importNote = "（只导 Host 的 XML 被设备断开，改用整组隧道 XML 导入成功）";
                    }
                    catch (XpicoApiException ex2)
                    {
                        var confirmed2 = await ConfirmHostAppliedAsync(client, hostInstance, addr, port, proto, ct).ConfigureAwait(false);
                        if (confirmed2 == null)
                        {
                            var detail = DescribeApiError(ex);
                            var detail2 = DescribeApiError(ex2);
                            DumpText(dumpDir, "result.txt", "失败：" + detail + "\n回退也失败：" + detail2);
                            return new XpicoHostConfigureResult(false,
                                $"{detail}（随后回读配置，Host {hostInstance} 未变成目标值；改用整组隧道 XML 重试也失败：{detail2}）",
                                hostInstance, addr, port, proto, xml, null, null, detail);
                        }
                        xml = fallbackXml;
                        importNote = confirmed2;
                    }
                }
                else
                {
                    importNote = confirmed;
                }
            }

            await client.SaveAsync(ct).ConfigureAwait(false);

            if (!verify)
            {
                return new XpicoHostConfigureResult(true,
                    $"Host {hostInstance} 已写入并保存（未回读校验）{importNote}",
                    hostInstance, addr, port, proto, xml);
            }

            // 保存后设备可能短暂重启 Web 服务、或延迟应用配置：回读失败 / 不一致 / 比对有差异时重试几次再下结论
            const int ReadbackAttempts = 3;
            List<KeyValuePair<string, string>>? readback = null;
            List<string> changedKeys = new();
            List<string> mismatches = new();
            List<string> unexpected = new();
            string? readbackFailure = null;
            var targetKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                XpicoConfigBuilder.HostValueKey(hostInstance, "Address"),
                XpicoConfigBuilder.HostValueKey(hostInstance, "Port"),
                XpicoConfigBuilder.HostValueKey(hostInstance, "Protocol")
            };

            for (var attempt = 1; attempt <= ReadbackAttempts; attempt++)
            {
                readback = null;
                changedKeys = new List<string>();
                mismatches = new List<string>();
                unexpected = new List<string>();
                readbackFailure = null;

                string? afterXml = null;
                try
                {
                    afterXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
                }
                catch (XpicoApiException ex)
                {
                    readbackFailure = DescribeApiError(ex);
                }

                if (afterXml != null)
                {
                    readback = XpicoConfigBuilder.ParseHostValues(afterXml, hostInstance);
                    var afterValues = XpicoConfigBuilder.ParseConfigValues(afterXml);

                    if (readback == null)
                    {
                        mismatches.Add($"回读配置中找不到 Tunnel Connect Host {hostInstance}");
                    }
                    else
                    {
                        var readbackMap = readback
                            .Where(p => !string.IsNullOrWhiteSpace(p.Key))
                            .GroupBy(p => p.Key.Trim(), StringComparer.OrdinalIgnoreCase)
                            .ToDictionary(g => g.Key, g => (g.Last().Value ?? "").Trim(), StringComparer.OrdinalIgnoreCase);
                        foreach (var expected in new (string Name, string Value)[]
                                 {
                                     ("Address", addr),
                                     ("Port", port.ToString(CultureInfo.InvariantCulture)),
                                     ("Protocol", proto)
                                 })
                        {
                            if (!readbackMap.TryGetValue(expected.Name, out var actual))
                                mismatches.Add($"{expected.Name} 缺失");
                            else if (!string.Equals(actual, expected.Value, StringComparison.OrdinalIgnoreCase))
                                mismatches.Add($"{expected.Name} 期望 {expected.Value}，实际 {actual}");
                        }
                    }

                    changedKeys = XpicoConfigBuilder.DiffConfigValues(beforeValues, afterValues);
                    unexpected = changedKeys.Where(k => !targetKeys.Contains(k)).ToList();
                }

                if (afterXml != null && mismatches.Count == 0 && unexpected.Count == 0) break;
                if (attempt < ReadbackAttempts) await Task.Delay(TimeSpan.FromSeconds(1), ct).ConfigureAwait(false);
            }

            if (readback == null && mismatches.Count == 0)
            {
                DumpText(dumpDir, "result.txt", $"失败：配置已导入并保存，但回读失败（重试 {ReadbackAttempts} 次）：{readbackFailure}");
                return new XpicoHostConfigureResult(false,
                    $"配置已导入并保存，但回读失败（重试 {ReadbackAttempts} 次）：{readbackFailure}",
                    hostInstance, addr, port, proto, xml, null, null, readbackFailure);
            }

            if (mismatches.Count > 0)
            {
                return new XpicoHostConfigureResult(false,
                    "配置已导入并保存，但回读校验不一致：" + string.Join("；", mismatches),
                    hostInstance, addr, port, proto, xml, readback, changedKeys,
                    string.Join("；", mismatches));
            }

            if (unexpected.Count > 0)
            {
                return new XpicoHostConfigureResult(false,
                    $"Host {hostInstance} 已更新，但比对发现其它配置项被改动：{string.Join("；", unexpected)}",
                    hostInstance, addr, port, proto, xml, readback, changedKeys,
                    "其它配置项发生变化");
            }

            return new XpicoHostConfigureResult(true,
                $"Host {hostInstance} 已更新为 {addr}:{port} {proto}，整份配置比对确认其它项未变{importNote}",
                hostInstance, addr, port, proto, xml, readback, changedKeys);
        }
        catch (OperationCanceledException) { throw; }
        catch (ArgumentException ex)
        {
            return new XpicoHostConfigureResult(false, ex.Message, hostInstance, addr, port, proto, xml, null, null, ex.Message);
        }
        catch (XpicoApiException ex)
        {
            var detail = DescribeApiError(ex);
            return new XpicoHostConfigureResult(false, detail, hostInstance, addr, port, proto, xml, null, null, detail);
        }
        catch (Exception ex)
        {
            return new XpicoHostConfigureResult(false, "配置失败：" + ex.Message, hostInstance, addr, port, proto, xml, null, null, ex.Message);
        }
    }

    /// <summary>把设备 HTTP 错误连同响应体摘要一起写进消息，便于定位设备为何拒绝配置。</summary>
    private static string DescribeApiError(XpicoApiException ex)
    {
        var body = (ex.ResponseBody ?? "").Trim();
        if (body.Length == 0) return ex.Message;
        var compact = string.Join(" ", body.Split(new[] { '\r', '\n', '\t', ' ' }, StringSplitOptions.RemoveEmptyEntries));
        if (compact.Length > 300) compact = compact[..300] + "…";
        return $"{ex.Message}；设备返回：{compact}";
    }

    /// <summary>
    /// 导入请求没有拿到正常应答时（设备断开连接 / 超时），轮询回读配置确认 Host 是否已变成目标值。
    /// 已生效则返回一条说明；否则返回 null。
    /// </summary>
    private static async Task<string?> ConfirmHostAppliedAsync(
        XpicoWebApiClient client,
        int hostInstance,
        string addr,
        int port,
        string proto,
        CancellationToken ct)
    {
        for (var attempt = 0; attempt < 5; attempt++)
        {
            await Task.Delay(TimeSpan.FromSeconds(1), ct).ConfigureAwait(false);
            try
            {
                var afterXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
                var values = XpicoConfigBuilder.ParseHostValues(afterXml, hostInstance);
                if (values == null) continue;
                var map = values
                    .Where(p => !string.IsNullOrWhiteSpace(p.Key))
                    .GroupBy(p => p.Key.Trim(), StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(g => g.Key, g => (g.Last().Value ?? "").Trim(), StringComparer.OrdinalIgnoreCase);
                var addrOk = map.TryGetValue("Address", out var a) && string.Equals(a, addr, StringComparison.OrdinalIgnoreCase);
                var portOk = map.TryGetValue("Port", out var p) && string.Equals(p, port.ToString(CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase);
                var protoOk = map.TryGetValue("Protocol", out var pr) && string.Equals(pr, proto, StringComparison.OrdinalIgnoreCase);
                if (addrOk && portOk && protoOk)
                    return $"（导入请求被设备断开连接，但回读确认 Host {hostInstance} 已变成 {addr}:{port} {proto}）";
            }
            catch (XpicoApiException)
            {
                // 设备可能还在重启 Web 服务，继续等下一轮
            }
        }
        return null;
    }

    /// <summary>
    /// 只下发网络参数：Interface（DHCP / IP / 默认网关）与可选 WLAN Profile（SSID 密码）。
    /// 只写这两类配置组，写入后整份配置比对其余项未变。
    /// </summary>
    public async Task<XpicoNetworkConfigureResult> ConfigureNetworkAsync(
        Uri deviceBaseUri,
        XpicoNetworkTarget target,
        XpicoCredentials credentials,
        bool verify = true,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(target);
        ArgumentNullException.ThrowIfNull(credentials);

        var iface = (target.Interface ?? "").Trim();
        var ssid = (target.Ssid ?? "").Trim();
        var xml = "";

        try
        {
            ValidateNetworkTarget(target, iface, ssid);
            var ipAddress = string.IsNullOrWhiteSpace(target.IpAddress) ? null : NormalizeCidr(target.IpAddress);

            using var client = new XpicoWebApiClient(deviceBaseUri, credentials);

            var beforeXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            var beforeValues = XpicoConfigBuilder.ParseConfigValues(beforeXml);

            var existingInterface = XpicoConfigBuilder.ParseInterfaceValues(beforeXml, iface);
            if (existingInterface == null)
            {
                return new XpicoNetworkConfigureResult(false,
                    $"设备导出的配置中没有 Interface {iface}，未做任何修改",
                    iface, "");
            }

            var interfaceValues = XpicoConfigBuilder.MergeInterfaceValues(
                existingInterface, target.DhcpClient, ipAddress, target.DefaultGateway);

            List<KeyValuePair<string, string>>? wlanValues = null;
            if (ssid.Length > 0)
            {
                var existingProfile = XpicoConfigBuilder.ParseWlanProfileValues(beforeXml, ssid);
                if (existingProfile == null)
                {
                    wlanValues = XpicoConfigBuilder.BuildWlanProfileValues(ssid, target.Passphrase);
                }
                else if (!string.IsNullOrEmpty(target.Passphrase))
                {
                    var merged = existingProfile
                        .Where(p => !string.Equals(p.Key, "Security.WPAx Passphrase", StringComparison.OrdinalIgnoreCase))
                        .ToList();
                    merged.Add(new KeyValuePair<string, string>("Security.WPAx Passphrase", target.Passphrase));
                    wlanValues = merged;
                }
                else
                {
                    ssid = ""; // 档位已存在又没有新密码，无需写无线组
                }
            }

            xml = XpicoConfigBuilder.BuildNetworkXml(iface, interfaceValues, ssid.Length > 0 ? ssid : null, wlanValues);

            await client.ImportConfigAsync(xml, ct).ConfigureAwait(false);
            await client.SaveAsync(ct).ConfigureAwait(false);

            var summary = DescribeNetworkChange(iface, target, ipAddress, ssid);
            if (!verify)
            {
                return new XpicoNetworkConfigureResult(true, summary + "（未回读校验）", iface, xml, ssid, null, null);
            }

            string afterXml;
            try
            {
                afterXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            }
            catch (XpicoApiException ex)
            {
                // 改 IP 之后原地址通常已经不可达，此时只能如实说明「已写入但未能回读」。
                var moved = ipAddress != null;
                return new XpicoNetworkConfigureResult(moved,
                    moved
                        ? summary + $"；配置已保存，但原地址已不可达（{ex.Message}），请用新地址访问该设备核对"
                        : summary + $"；配置已保存，但回读失败（{ex.Message}）",
                    iface, xml, ssid, null, null,
                    moved ? null : ex.Message);
            }

            var afterValues = XpicoConfigBuilder.ParseConfigValues(afterXml);
            var readback = XpicoConfigBuilder.ParseInterfaceValues(afterXml, iface);
            var mismatches = new List<string>();
            if (readback == null)
            {
                mismatches.Add($"回读配置中找不到 Interface {iface}");
            }
            else
            {
                var map = readback
                    .Where(p => !string.IsNullOrWhiteSpace(p.Key))
                    .GroupBy(p => p.Key.Trim(), StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(g => g.Key, g => (g.Last().Value ?? "").Trim(), StringComparer.OrdinalIgnoreCase);

                void Expect(string name, string? expected, bool loose)
                {
                    if (string.IsNullOrWhiteSpace(expected)) return;
                    if (!map.TryGetValue(name, out var actual)) { mismatches.Add($"{name} 缺失"); return; }
                    if (string.Equals(actual, expected.Trim(), StringComparison.OrdinalIgnoreCase)) return;
                    // 启用 DHCP 时设备会把静态地址显示成 <None>，这属于预期。
                    if (loose && string.Equals(expected.Trim(), "Enabled", StringComparison.OrdinalIgnoreCase)
                        && actual.StartsWith("<", StringComparison.Ordinal)) return;
                    mismatches.Add($"{name} 期望 {expected}，实际 {actual}");
                }

                Expect("DHCP Client", target.DhcpClient, false);
                Expect("IP Address", ipAddress, true);
                Expect("Default Gateway", target.DefaultGateway, false);
            }

            if (ssid.Length > 0)
            {
                var profiles = XpicoConfigBuilder.ParseWlanProfiles(afterXml);
                if (!profiles.Any(p => string.Equals(p, ssid, StringComparison.OrdinalIgnoreCase)))
                    mismatches.Add($"回读配置中找不到 WLAN Profile {ssid}");
            }

            var allowedPrefixes = new List<string> { $"interface|{iface.ToLowerInvariant()}/" };
            if (ssid.Length > 0) allowedPrefixes.Add($"wlan profile|{ssid.ToLowerInvariant()}/");

            var changedKeys = XpicoConfigBuilder.DiffConfigValues(beforeValues, afterValues);
            var unexpected = changedKeys
                .Where(k => !allowedPrefixes.Any(p => k.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
                .ToList();

            if (mismatches.Count > 0)
            {
                return new XpicoNetworkConfigureResult(false,
                    "网络参数已导入并保存，但回读校验不一致：" + string.Join("；", mismatches),
                    iface, xml, ssid, changedKeys, readback, string.Join("；", mismatches));
            }

            if (unexpected.Count > 0)
            {
                return new XpicoNetworkConfigureResult(false,
                    $"网络参数已写入，但比对发现预期之外的配置项被改动：{string.Join("；", unexpected)}",
                    iface, xml, ssid, changedKeys, readback, "其它配置项发生变化");
            }

            return new XpicoNetworkConfigureResult(true,
                summary + "，整份配置比对确认其它项未变",
                iface, xml, ssid, changedKeys, readback);
        }
        catch (OperationCanceledException) { throw; }
        catch (ArgumentException ex)
        {
            return new XpicoNetworkConfigureResult(false, ex.Message, iface, xml, ssid, null, null, ex.Message);
        }
        catch (XpicoApiException ex)
        {
            return new XpicoNetworkConfigureResult(false, ex.Message, iface, xml, ssid, null, null, ex.Message);
        }
        catch (Exception ex)
        {
            return new XpicoNetworkConfigureResult(false, "网络参数下发失败：" + ex.Message, iface, xml, ssid, null, null, ex.Message);
        }
    }

    private static string DescribeNetworkChange(string iface, XpicoNetworkTarget target, string? ipAddress, string ssid)
    {
        var parts = new List<string>();
        if (!string.IsNullOrWhiteSpace(target.DhcpClient)) parts.Add("DHCP " + target.DhcpClient.Trim());
        if (ipAddress != null) parts.Add("IP " + ipAddress);
        if (!string.IsNullOrWhiteSpace(target.DefaultGateway)) parts.Add("网关 " + target.DefaultGateway.Trim());
        if (ssid.Length > 0)
            parts.Add(string.IsNullOrEmpty(target.Passphrase) ? "无线 " + ssid : "无线 " + ssid + "（已设密码）");
        return $"{iface} 已写入：" + string.Join("，", parts);
    }

    private static void ValidateNetworkTarget(XpicoNetworkTarget target, string iface, string ssid)
    {
        if (!string.Equals(iface, XpicoConfigBuilder.WlanInterface, StringComparison.OrdinalIgnoreCase)
            && !string.Equals(iface, XpicoConfigBuilder.EthernetInterface, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("接口只能是 wlan0 或 eth0");

        var hasInterfaceChange = !string.IsNullOrWhiteSpace(target.DhcpClient)
                                 || !string.IsNullOrWhiteSpace(target.IpAddress)
                                 || !string.IsNullOrWhiteSpace(target.DefaultGateway);
        if (!hasInterfaceChange && ssid.Length == 0)
            throw new ArgumentException("没有需要下发的项：请至少填写 DHCP、IP、默认网关或 SSID 中的一项");

        if (!string.IsNullOrWhiteSpace(target.DhcpClient))
        {
            var dhcp = target.DhcpClient.Trim();
            if (!string.Equals(dhcp, "Enabled", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(dhcp, "Disabled", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("DHCP Client 只能是 Enabled 或 Disabled");
        }

        if (!string.IsNullOrWhiteSpace(target.IpAddress)) NormalizeCidr(target.IpAddress);

        if (!string.IsNullOrWhiteSpace(target.DefaultGateway)
            && !TryParseIPv4(target.DefaultGateway.Trim()))
            throw new ArgumentException("默认网关必须是 IPv4 地址，例如 192.168.1.1");

        if (ssid.Length > 32) throw new ArgumentException("SSID 最多 32 个字符");
        if (!string.IsNullOrEmpty(target.Passphrase) && target.Passphrase.Length < 8)
            throw new ArgumentException("WPA2 密码至少 8 个字符");
    }

    private static bool TryParseIPv4(string text)
        => System.Net.IPAddress.TryParse(text, out var addr)
           && addr.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork;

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

    /// <summary>
    /// 只读读取一台设备当前的隧道配置与状态（/export/config + /export/status），不写任何配置。
    /// 状态读取失败不影响配置结果。
    /// </summary>
    public async Task<XpicoReadResult> ReadDeviceAsync(
        Uri deviceBaseUri,
        XpicoCredentials credentials,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(credentials);

        try
        {
            using var client = new XpicoWebApiClient(deviceBaseUri, credentials);
            var configXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            var config = XpicoConfigBuilder.ParseDeviceConfig(configXml);

            XpicoDeviceStatusSnapshot? status = null;
            string? statusError = null;
            try
            {
                var statusXml = await client.ExportStatusAsync(null, ct).ConfigureAwait(false);
                status = XpicoConfigBuilder.ParseDeviceStatus(statusXml, config.Hosts);
            }
            catch (XpicoApiException ex) { statusError = ex.Message; }
            catch (FormatException ex) { statusError = ex.Message; }

            var message = statusError == null
                ? "已读取设备当前配置"
                : "已读取隧道配置（设备状态读取失败：" + statusError + "）";
            return new XpicoReadResult(true, message, config, status);
        }
        catch (OperationCanceledException) { throw; }
        catch (XpicoApiException ex)
        {
            return new XpicoReadResult(false, ex.Message, null, null, ex.Message);
        }
        catch (FormatException ex)
        {
            return new XpicoReadResult(false, "设备配置解析失败：" + ex.Message, null, null, ex.Message);
        }
        catch (Exception ex)
        {
            return new XpicoReadResult(false, "读取失败：" + ex.Message, null, null, ex.Message);
        }
    }

    /// <summary>
    /// 「SoftAP 批量开网」前的只读准备：导出配置与状态，识别 WLAN 模式字段并列出 WLAN 相关配置项。
    /// 不写任何配置。
    /// </summary>
    public async Task<XpicoBatchPrepareResult> PrepareBatchAsync(
        Uri deviceBaseUri,
        XpicoCredentials credentials,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(credentials);

        try
        {
            using var client = new XpicoWebApiClient(deviceBaseUri, credentials);
            var configXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            var config = XpicoConfigBuilder.ParseDeviceConfig(configXml);

            string? mac = null;
            string? product = null;
            try
            {
                var statusXml = await client.ExportStatusAsync(null, ct).ConfigureAwait(false);
                var status = XpicoConfigBuilder.ParseDeviceStatus(statusXml, config.Hosts);
                mac = status.MacAddress;
                product = status.ProductType;
            }
            catch (XpicoApiException) { }
            catch (FormatException) { }

            var mode = XpicoConfigBuilder.DetectWlanModeField(configXml);
            var wlanValues = XpicoConfigBuilder.ListWlanConfigValues(configXml);

            string message;
            if (mode == null)
                message = "已读取设备配置，但未能在配置中识别 WLAN 模式字段（需要在页面上手动指定）";
            else if (!mode.NeedsChange)
                message = $"已读取设备配置；WLAN 模式字段 {DescribeMode(mode)} 当前已是 {mode.CurrentValue}，无需切换";
            else
                message = $"已读取设备配置；WLAN 模式字段 {DescribeMode(mode)} 当前 {mode.CurrentValue}，将切换为 {mode.TargetValue}";

            return new XpicoBatchPrepareResult(true, message, configXml, mac, product, mode, wlanValues);
        }
        catch (OperationCanceledException) { throw; }
        catch (XpicoApiException ex)
        {
            return new XpicoBatchPrepareResult(false, ex.Message, Error: ex.Message);
        }
        catch (FormatException ex)
        {
            return new XpicoBatchPrepareResult(false, "设备配置解析失败：" + ex.Message, Error: ex.Message);
        }
        catch (Exception ex)
        {
            return new XpicoBatchPrepareResult(false, "读取失败：" + ex.Message, Error: ex.Message);
        }
    }

    /// <summary>
    /// 「SoftAP 批量开网」：一次导入 wlan0 地址 + 目标 WLAN Profile + 可选 WLAN 模式切换 + 隧道/Host 1~4，
    /// 保存后回读校验，再按需重启设备。
    /// </summary>
    public async Task<XpicoBatchConfigureResult> ConfigureBatchAsync(
        Uri deviceBaseUri,
        XpicoBatchConfig batch,
        XpicoCredentials credentials,
        bool verify = true,
        bool reboot = true,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(deviceBaseUri);
        ArgumentNullException.ThrowIfNull(batch);
        ArgumentNullException.ThrowIfNull(credentials);

        var xml = "";
        try
        {
            XpicoConfigBuilder.ValidateBatch(batch);

            using var client = new XpicoWebApiClient(deviceBaseUri, credentials);

            var beforeXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
            var beforeValues = XpicoConfigBuilder.ParseConfigValues(beforeXml);

            string? mac = null;
            string? product = null;
            try
            {
                var statusXml = await client.ExportStatusAsync(null, ct).ConfigureAwait(false);
                var status = XpicoConfigBuilder.ParseDeviceStatus(statusXml, null);
                mac = status.MacAddress;
                product = status.ProductType;
            }
            catch (XpicoApiException) { }
            catch (FormatException) { }

            xml = XpicoConfigBuilder.BuildBatchXml(beforeXml, batch);

            await client.ImportConfigAsync(xml, ct).ConfigureAwait(false);
            await client.SaveAsync(ct).ConfigureAwait(false);

            var summary = DescribeBatchChange(batch);
            var readbackOk = false;
            var rebooted = false;
            string? readbackError = null;
            List<string>? changedKeys = null;

            if (verify)
            {
                string? afterXml = null;
                try
                {
                    afterXml = await client.ExportConfigAsync(null, ct).ConfigureAwait(false);
                }
                catch (XpicoApiException ex)
                {
                    // 改 IP / 切模式后原地址可能已不可达：如实说明「已写入但未能回读」。
                    readbackError = ex.Message;
                }

                if (afterXml != null)
                {
                    var mismatches = VerifyBatchReadback(beforeXml, afterXml, beforeValues, batch, out changedKeys);
                    if (mismatches.Count > 0)
                    {
                        return new XpicoBatchConfigureResult(false,
                            "批量配置已导入并保存，但回读校验不一致：" + string.Join("；", mismatches),
                            xml, mac, product, true, false, false, changedKeys, string.Join("；", mismatches));
                    }
                    readbackOk = true;
                }
            }

            if (reboot)
            {
                try
                {
                    await client.RebootAsync(ct).ConfigureAwait(false);
                    rebooted = true;
                }
                catch (XpicoApiException ex)
                {
                    // 重启瞬间连接被设备主动断开属常见情况，配置已保存，这里只如实记录。
                    readbackError = (readbackError == null ? "" : readbackError + "；") + "重启指令响应异常：" + ex.Message;
                }
            }

            var message = summary;
            if (!verify) message += "（未回读校验）";
            else if (readbackOk) message += "，回读校验通过";
            else message += $"；配置已保存，但未能回读（{readbackError}），请用新地址核对";
            if (reboot) message += rebooted ? "；已重启" : "；重启未确认";

            return new XpicoBatchConfigureResult(true, message, xml, mac, product, true, readbackOk, rebooted, changedKeys);
        }
        catch (OperationCanceledException) { throw; }
        catch (ArgumentException ex)
        {
            return new XpicoBatchConfigureResult(false, ex.Message, xml, Error: ex.Message);
        }
        catch (XpicoApiException ex)
        {
            return new XpicoBatchConfigureResult(false, ex.Message, xml, Error: ex.Message);
        }
        catch (Exception ex)
        {
            return new XpicoBatchConfigureResult(false, "批量配置下发失败：" + ex.Message, xml, Error: ex.Message);
        }
    }

    private static string DescribeMode(XpicoWlanModeField mode)
    {
        var label = mode.Group + (mode.GroupInstance.Length > 0 ? $"[{mode.GroupInstance}]" : "");
        label += " " + mode.Item + (mode.ItemInstance.Length > 0 ? $"[{mode.ItemInstance}]" : "");
        if (mode.ValueName.Length > 0) label += "/" + mode.ValueName;
        return label;
    }

    private static string DescribeBatchChange(XpicoBatchConfig batch)
    {
        var parts = new List<string>();
        var dhcp = string.IsNullOrWhiteSpace(batch.DhcpClient) ? "Disabled" : batch.DhcpClient.Trim();
        parts.Add(dhcp.Equals("Enabled", StringComparison.OrdinalIgnoreCase)
            ? "DHCP Enabled"
            : "IP " + NormalizeCidr(batch.IpAddress)
              + (string.IsNullOrWhiteSpace(batch.DefaultGateway) ? "" : "，网关 " + batch.DefaultGateway!.Trim()));
        parts.Add("SSID " + batch.Ssid.Trim());
        if (batch.TunnelClientMode)
        {
            parts.Add("客户端模式");
            parts.Add("Host " + string.Join(", ", batch.Hosts.OrderBy(h => h.Instance).Select(h => $"{h.Instance}={h.Address}:{h.Port}")));
        }
        if (batch.WlanMode != null && batch.WlanMode.NeedsChange)
            parts.Add($"WLAN 模式 {batch.WlanMode.CurrentValue}→{batch.WlanMode.TargetValue}");
        return string.Join("；", parts);
    }

    private static List<string> VerifyBatchReadback(
        string beforeXml,
        string afterXml,
        IReadOnlyDictionary<string, string> beforeValues,
        XpicoBatchConfig batch,
        out List<string> changedKeys)
    {
        var mismatches = new List<string>();
        var iface = XpicoConfigBuilder.WlanInterface;
        var dhcp = string.IsNullOrWhiteSpace(batch.DhcpClient) ? "Disabled" : batch.DhcpClient.Trim();
        var dhcpEnabled = dhcp.Equals("Enabled", StringComparison.OrdinalIgnoreCase);
        var expectedIp = dhcpEnabled ? null : NormalizeCidr(batch.IpAddress);

        var readback = XpicoConfigBuilder.ParseInterfaceValues(afterXml, iface);
        if (readback == null)
        {
            mismatches.Add($"回读配置中找不到 Interface {iface}");
        }
        else
        {
            var map = readback
                .Where(p => !string.IsNullOrWhiteSpace(p.Key))
                .GroupBy(p => p.Key.Trim(), StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => (g.Last().Value ?? "").Trim(), StringComparer.OrdinalIgnoreCase);

            void Expect(string name, string? expected, bool loose)
            {
                if (string.IsNullOrWhiteSpace(expected)) return;
                if (!map.TryGetValue(name, out var actual)) { mismatches.Add($"{name} 缺失"); return; }
                if (string.Equals(actual, expected.Trim(), StringComparison.OrdinalIgnoreCase)) return;
                // 启用 DHCP 时设备会把静态地址显示成 <None>，这属于预期。
                if (loose && actual.StartsWith("<", StringComparison.Ordinal)) return;
                mismatches.Add($"{name} 期望 {expected}，实际 {actual}");
            }

            Expect("DHCP Client", dhcp, false);
            Expect("IP Address", expectedIp, true);
            Expect("Default Gateway", dhcpEnabled ? null : batch.DefaultGateway, false);
        }

        var ssid = batch.Ssid.Trim();
        var profiles = XpicoConfigBuilder.ParseWlanProfiles(afterXml);
        if (!profiles.Any(p => string.Equals(p, ssid, StringComparison.OrdinalIgnoreCase)))
            mismatches.Add($"回读配置中找不到 WLAN Profile {ssid}");

        if (batch.TunnelClientMode)
        {
            var line = XpicoConfigBuilder.ReadConfigValue(afterXml, "Line", "1", "Protocol", "", "");
            if (!string.Equals(line, "Tunnel", StringComparison.OrdinalIgnoreCase))
                mismatches.Add($"Line 1 Protocol 期望 Tunnel，实际 {line ?? "<缺失>"}");

            var acceptMode = XpicoConfigBuilder.ReadConfigValue(afterXml, "Tunnel Accept", "1", "Mode", "", "");
            if (!string.Equals(acceptMode, "Disable", StringComparison.OrdinalIgnoreCase))
                mismatches.Add($"Tunnel Accept 1 Mode 期望 Disable，实际 {acceptMode ?? "<缺失>"}");

            var connectMode = XpicoConfigBuilder.ReadConfigValue(afterXml, "Tunnel Connect", "1", "Mode", "", "");
            if (!string.Equals(connectMode, "Always", StringComparison.OrdinalIgnoreCase))
                mismatches.Add($"Tunnel Connect 1 Mode 期望 Always，实际 {connectMode ?? "<缺失>"}");

            foreach (var host in batch.Hosts)
            {
                var values = XpicoConfigBuilder.ParseHostValues(afterXml, host.Instance) ?? new List<KeyValuePair<string, string>>();
                string? Read(string name)
                    => values.FirstOrDefault(p => string.Equals(p.Key, name, StringComparison.OrdinalIgnoreCase)).Value?.Trim();
                var addr = Read("Address");
                var port = Read("Port");
                var proto = Read("Protocol");
                if (!string.Equals(addr, host.Address.Trim(), StringComparison.OrdinalIgnoreCase))
                    mismatches.Add($"Host {host.Instance} Address 期望 {host.Address}，实际 {addr ?? "<缺失>"}");
                if (!string.Equals(port, host.Port.ToString(), StringComparison.OrdinalIgnoreCase))
                    mismatches.Add($"Host {host.Instance} Port 期望 {host.Port}，实际 {port ?? "<缺失>"}");
                if (!string.Equals(XpicoTunnelConfig.NormalizeProtocol(proto), XpicoTunnelConfig.NormalizeProtocol(host.Protocol), StringComparison.OrdinalIgnoreCase))
                    mismatches.Add($"Host {host.Instance} Protocol 期望 {host.Protocol}，实际 {proto ?? "<缺失>"}");
            }
        }

        if (batch.WlanMode != null && batch.WlanMode.NeedsChange)
        {
            var mode = batch.WlanMode;
            var actual = XpicoConfigBuilder.ReadConfigValue(afterXml, mode.Group, mode.GroupInstance, mode.Item, mode.ItemInstance, mode.ValueName);
            if (!string.Equals(actual, mode.TargetValue, StringComparison.OrdinalIgnoreCase))
                mismatches.Add($"WLAN 模式 {DescribeMode(mode)} 期望 {mode.TargetValue}，实际 {actual ?? "<缺失>"}");
        }

        var afterValues = XpicoConfigBuilder.ParseConfigValues(afterXml);
        changedKeys = XpicoConfigBuilder.DiffConfigValues(beforeValues, afterValues);

        var allowedPrefixes = new List<string>
        {
            $"interface|{iface.ToLowerInvariant()}/",
            $"wlan profile|{ssid.ToLowerInvariant()}/",
        };
        if (batch.TunnelClientMode)
        {
            allowedPrefixes.Add("line|1/");
            allowedPrefixes.Add("tunnel connect|1/");
            allowedPrefixes.Add("tunnel accept|1/");
        }
        if (batch.WlanMode != null && batch.WlanMode.NeedsChange)
        {
            var mode = batch.WlanMode;
            allowedPrefixes.Add($"{mode.Group.ToLowerInvariant()}|{mode.GroupInstance.ToLowerInvariant()}/");
        }

        var unexpected = changedKeys
            .Where(k => !allowedPrefixes.Any(p => k.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
            .ToList();
        if (unexpected.Count > 0)
            mismatches.Add("预期之外的配置项被改动：" + string.Join("；", unexpected));

        return mismatches;
    }

    private static void ValidateHostTarget(int hostInstance, string address, int port, string protocol)
    {
        if (hostInstance is < XpicoConfigBuilder.MinHostInstance or > XpicoConfigBuilder.MaxHostInstance)
            throw new ArgumentException(
                $"Host 实例号必须在 {XpicoConfigBuilder.MinHostInstance}~{XpicoConfigBuilder.MaxHostInstance} 之间",
                nameof(hostInstance));
        if (address.Length == 0) throw new ArgumentException("Host 地址不能为空", nameof(address));
        if (address.Length > 50) throw new ArgumentException("Host 地址不能超过 50 个字符", nameof(address));
        if (port is < 1 or > 65535) throw new ArgumentException("Host 端口必须在 1~65535 之间", nameof(port));
        if (!XpicoTunnelConfig.SupportedProtocols.Contains(protocol, StringComparer.OrdinalIgnoreCase))
            throw new ArgumentException(
                $"不支持的协议：{protocol}（可选：{string.Join(" / ", XpicoTunnelConfig.SupportedProtocols)}）",
                nameof(protocol));
    }

    /// <summary>在 DumpDirectory 下建本次尝试的目录（未配置或创建失败返回 null，不影响主流程）。</summary>
    private string? PrepareDumpDirectory(Uri deviceBaseUri, string tag)
    {
        if (string.IsNullOrWhiteSpace(DumpDirectory)) return null;
        try
        {
            var dir = System.IO.Path.Combine(DumpDirectory, "xpico-debug",
                $"{DateTime.Now:yyyyMMdd-HHmmss}-{tag}-{deviceBaseUri.Host}");
            Directory.CreateDirectory(dir);
            return dir;
        }
        catch
        {
            return null;
        }
    }

    private static void DumpText(string? dir, string fileName, string content)
    {
        if (dir == null) return;
        try
        {
            File.WriteAllText(System.IO.Path.Combine(dir, fileName), content, new System.Text.UTF8Encoding(false));
        }
        catch
        {
            // 落盘失败不影响下发结果
        }
    }
}
