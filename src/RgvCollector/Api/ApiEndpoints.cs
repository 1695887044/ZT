using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using RgvCollector.Config;
using RgvCollector.Data;
using RgvCollector.Devices;
using RgvCollector.Plc;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;
using RgvCollector.SystemInfo;
using RgvCollector.Tcp;
using RgvCollector.Xpico;
using XpicoModule;

namespace RgvCollector.Api;

public sealed class ParseRequest
{
    public string ProtocolId { get; set; } = "";
    public string Text { get; set; } = "";
}

public sealed class MonitorDisplayUpdateRequest
{
    public List<MonitorDisplayItem> Items { get; set; } = new();
    public List<MonitorLampRule>? LampRules { get; set; }
}

public sealed class SimulateRequest
{
    public string HexText { get; set; } = "";
    public string? Host { get; set; }
    public int? Port { get; set; }
    public int? Repeat { get; set; }
    public int? IntervalMs { get; set; }
}

public sealed class XpicoConfigureDevice
{
    public string IpAddress { get; set; } = "";
    public string? MacAddress { get; set; }
}

public sealed class XpicoConfigureRequest
{
    public List<XpicoConfigureDevice>? Devices { get; set; }
    public string Mode { get; set; } = "client";
    public string? ServerHost { get; set; }
    public int? ServerPort { get; set; }
    public int? LocalPort { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
}

/// <summary>只改某个 Tunnel Connect Host 实例的请求（本工程只改 Host 4）。</summary>
public sealed class XpicoHostConfigureRequest
{
    public List<XpicoConfigureDevice>? Devices { get; set; }
    public int? HostInstance { get; set; }
    public string? Address { get; set; }
    public int? Port { get; set; }
    public string? Protocol { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
}

/// <summary>网络参数下发请求：接口 DHCP / IP / 网关，以及可选的无线 SSID 与密码。</summary>
public sealed class XpicoNetworkConfigureRequest
{
    public List<XpicoConfigureDevice>? Devices { get; set; }
    public string? Interface { get; set; }
    public string? DhcpClient { get; set; }
    public string? IpAddress { get; set; }
    public int? PrefixLength { get; set; }
    public string? DefaultGateway { get; set; }
    public string? Ssid { get; set; }
    public string? Passphrase { get; set; }
    public int? HttpPort { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
}

/// <summary>只读读取设备当前配置的请求（凭据默认取「设置」页保存的那一份）。</summary>
public sealed class XpicoReadRequest
{
    public List<XpicoConfigureDevice>? Devices { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
}

public static class ApiEndpoints
{
    public static void MapApi(this WebApplication app)
    {
        var paths = app.Services.GetRequiredService<AppPaths>();
        var configStore = app.Services.GetRequiredService<ConfigStore>();
        var tcp = app.Services.GetRequiredService<TcpServerService>();
        var runtime = app.Services.GetRequiredService<RuntimeInfo>();
        var resources = app.Services.GetRequiredService<RuntimeResourceSampler>();

        bool RestartRequired()
        {
            var cfg = configStore.Service;
            return !string.Equals(cfg.Tcp.ListenAddress, runtime.TcpAddress, StringComparison.OrdinalIgnoreCase)
                || cfg.Tcp.Port != runtime.TcpStartupPort
                || !string.Equals(cfg.Web.ListenAddress, runtime.WebAddress, StringComparison.OrdinalIgnoreCase)
                || cfg.Web.AllowLan != (runtime.WebLanAddresses != null)
                || cfg.Web.Port != runtime.WebStartupPort;
        }

        app.MapGet("/api/status", (ProjectRequest scope) =>
        {
            var snapshots = scope.Run.Devices.GetSnapshots();
            var cfg = configStore.Service;
            object? disk = null;
            try
            {
                var root = Path.GetPathRoot(Path.GetFullPath(paths.Home));
                if (!string.IsNullOrWhiteSpace(root) && Directory.Exists(root))
                {
                    var drive = new DriveInfo(root);
                    if (drive.IsReady)
                    {
                        disk = new
                        {
                            root,
                            totalBytes = drive.TotalSize,
                            availableBytes = drive.AvailableFreeSpace,
                            usedBytes = Math.Max(0, drive.TotalSize - drive.AvailableFreeSpace)
                        };
                    }
                }
            }
            catch (Exception) { }
            var info = new
            {
                version = runtime.Version,
                processId = Environment.ProcessId,
                machineName = runtime.MachineName,
                startedAt = runtime.StartedAt,
                uptimeSeconds = runtime.UptimeSeconds,
                isWindowsService = runtime.IsWindowsService,
                serviceName = runtime.ServiceName,
                tcp = new
                {
                    listening = tcp.Listening,
                    error = tcp.LastError,
                    runtimeAddress = runtime.TcpAddress,
                    runtimePort = runtime.TcpPort,
                    startupPort = runtime.TcpStartupPort,
                    fallbackFrom = runtime.TcpFallbackFrom,
                    configAddress = cfg.Tcp.ListenAddress,
                    configPort = cfg.Tcp.Port
                },
                web = new
                {
                    runtimeAddress = runtime.WebAddress,
                    runtimeLanAddresses = runtime.WebLanAddresses,
                    configAllowLan = cfg.Web.AllowLan,
                    runtimePort = runtime.WebPort,
                    startupPort = runtime.WebStartupPort,
                    fallbackFrom = runtime.WebFallbackFrom,
                    configAddress = cfg.Web.ListenAddress,
                    configPort = cfg.Web.Port
                },
                home = paths.Home,
                restartRequired = RestartRequired(),
                deviceCount = snapshots.Count,
                plc = scope.Run.Plc.Status,
                onlineCount = snapshots.Count(d => d.Online),
                wsClients = scope.Run.Hub.ClientCount,
                resources = new { snapshot = resources.Snapshot(), disk }
            };
            return Results.Ok(info);
        });

        app.MapGet("/api/system/network-interfaces", () => Results.Ok(WebNetwork.Available()));

        // 服务端无线扫描：本机有无线网卡时列出附近网络，作为 SSID 候选；没有就如实说明，前端回退手输
        app.MapGet("/api/system/wifi", async (CancellationToken ct) =>
        {
            var result = await WifiScanner.ScanAsync(ct);
            return Results.Ok(new
            {
                available = result.Available,
                message = result.Message,
                interfaces = result.Interfaces,
                networks = result.Networks.Select(n => new
                {
                    ssid = n.Ssid,
                    authentication = n.Authentication,
                    cipher = n.Cipher,
                    signal = n.SignalPercent,
                    radioType = n.RadioType
                }),
                error = result.Error
            });
        });

        /* ================= 监控展示属性 ================= */

        app.MapGet("/api/monitor/display", () =>
        {
            var cfg = configStore.Service.MonitorDisplay ?? new MonitorDisplayConfig();
            return Results.Ok(new { items = cfg.Items, lampRules = cfg.LampRules });
        });

        app.MapPut("/api/monitor/display", (MonitorDisplayUpdateRequest body) =>
        {
            if (body == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var error = ConfigStore.ValidateLampRules(body.LampRules);
            if (error != null) return Results.BadRequest(new { error });
            var saved = configStore.SaveMonitorDisplay(body.Items, body.LampRules);
            return Results.Ok(new { items = saved.Items, lampRules = saved.LampRules });
        });

        /* ================= 设备与帧 ================= */

        app.MapGet("/api/devices", (ProjectRequest scope) => Results.Ok(scope.Edit == scope.Run.Project ? scope.Run.Devices.GetSnapshots() : []));
        static IResult ProfileUnavailable(string error) => Results.Json(new { error }, statusCode: 503);
        app.MapGet("/api/device-profiles", (ProjectRequest scope) =>
            scope.Run.Project.Config.ProfileLoadError is string error ? ProfileUnavailable(error) :
            Results.Ok(VehicleSemanticProjection.Profiles(scope.Run.Project.Config, scope.Run.Devices)));
        app.MapPut("/api/device-profiles/{deviceKey}", (ProjectRequest scope, string deviceKey, DeviceProfileEdit body) =>
        {
            if (scope.Run.Project.Config.ProfileLoadError is string error) return ProfileUnavailable(error);
            try { return Results.Ok(scope.Run.Project.Config.SaveProfile(deviceKey, body)); }
            catch (KeyNotFoundException ex) { return Results.NotFound(new { error = ex.Message }); }
            catch (ArgumentException ex) { return Results.BadRequest(new { error = ex.Message }); }
            catch (ProfileConflict ex) { return Results.Conflict(new { error = ex.Message }); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                app.Logger.LogError(ex, "保存设备档案失败");
                return Results.Problem("设备档案写入失败，原档案已保留。");
            }
        });
        app.MapGet("/api/vehicle-states", (ProjectRequest scope) =>
            scope.Run.Project.Config.ProfileLoadError is string error ? ProfileUnavailable(error) :
            Results.Ok(VehicleSemanticProjection.States(scope.Run.Project.Config, scope.Run.Devices)));
        app.MapGet("/api/plc", (ProjectRequest scope) => Results.Ok(new { projectId = scope.Run.Project.Id, status = scope.Run.Plc.Status, devices = scope.Run.Plc.Devices }));
        app.MapGet("/api/plc/config", (ProjectRequest scope) => scope.Run.Plc.Configuration(scope.Scoped ? scope.Edit.Saved : null));
        app.MapPost("/api/plc/preview", (ProjectRequest scope, JsonElement body) => scope.Run.Plc.Preview(body));
        app.MapPut("/api/plc/config", async (ProjectRequest scope, JsonElement body, CancellationToken ct) =>
        {
            if (scope.Scoped) return await scope.Run.Plc.SaveAsync(body, ct, scope.Edit.Draft);
            if (scope.Run.Project.Id != ProjectCollection.Legacy)
                return Results.Conflict(new { error = "请按项目保存并手动应用通讯配置。" });
            var result = await scope.Run.Plc.SaveAsync(body, ct);
            if (result is IStatusCodeHttpResult { StatusCode: 200 }) scope.Run.Applied(PlcMonitor.ReadFile(scope.Run.Project.Applied).Version);
            return result;
        });

        app.MapGet("/api/devices/bindings", (ProjectRequest scope) => Results.Ok(scope.Run.Project.Config.Bindings));

        // 逻辑设备身份：每个别名下挂的 MAC 列表与各协议身份值（小车ID / 设备ID），用于核对归属
        app.MapGet("/api/devices/identities", (ProjectRequest scope) => Results.Ok(scope.Run.Project.Config.Identities));

        app.MapPut("/api/devices/bindings", (ProjectRequest scope, List<DeviceBinding> body) =>
        {
            if (body == null) return Results.BadRequest(new { error = "请求体不能为空" });
            foreach (var binding in body)
            {
                var error = ConfigStore.ValidateLampRules(binding?.MonitorDisplay?.LampRules);
                if (error != null) return Results.BadRequest(new { error = $"设备 {binding?.Key}：{error}" });
            }
            var saved = scope.Run.Project.Config.SaveBindings(body);
            // 已在线的连接立即切到最新绑定的协议，下次收字节即按新协议切帧（不必等重连）
            scope.Run.Connections.ApplyBindingProtocols(scope.Run.Project.Config);
            scope.Run.Devices.BroadcastAllDevices();
            return Results.Ok(saved);
        });

        // 手动剔除一台离线设备（同时移除绑定配置）；在线设备拒绝。不删除历史报文和原始文件。
        app.MapDelete("/api/devices/{key}", (ProjectRequest scope, string key) =>
        {
            var (result, error) = scope.Run.Devices.RemoveDevice(key);
            if (error != null) return Results.BadRequest(new { error });
            if (result == null) return Results.NotFound(new { error = "设备不存在" });
            scope.Run.Devices.BroadcastRemoved(result.Key);
            return Results.Ok(result);
        });

        // 手动剔除全部离线设备，返回被剔除的设备键列表。
        app.MapPost("/api/devices/clear-offline", (ProjectRequest scope) =>
        {
            var removed = scope.Run.Devices.RemoveOfflineDevices();
            foreach (var key in removed) scope.Run.Devices.BroadcastRemoved(key);
            return Results.Ok(new { removed });
        });

        /* ================= 连接监视（含未匹配连接） ================= */

        app.MapGet("/api/connections", (ProjectRequest scope) =>
        {
            var nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            return Results.Ok(scope.Run.Connections.Snapshot(nowMs));
        });

        app.MapPost("/api/connections/clear-closed", (ProjectRequest scope) => Results.Ok(new { removed = scope.Run.Connections.ClearClosed() }));

        // 手动清空未匹配 / 未识别字节计数；不传 deviceKey 清空全部（含未知连接）
        app.MapPost("/api/connections/clear-unmatched", (ProjectRequest scope, string? deviceKey) =>
        {
            var (cleared, bytes) = scope.Run.Connections.ClearUnmatched(deviceKey);
            return Results.Ok(new { connections = cleared, bytes });
        });

        app.MapGet("/api/frames", (ProjectRequest scope, string? deviceKey, int? limit, int? offset, long? from, long? to, string? keyword, string? direction, string? templateId, bool? onlyError, bool? summary) =>
        {
            var result = scope.Run.Repo.Query(deviceKey, limit ?? 100, offset ?? 0, from, to, keyword, direction, templateId, onlyError ?? false, summary ?? false);
            return Results.Ok(new { total = result.Total, items = result.Items });
        });

        app.MapGet("/api/frames/devices", (ProjectRequest scope) => Results.Ok(scope.Run.Repo.ListDeviceKeys()));

        app.MapGet("/api/frames/{id:long}", (ProjectRequest scope, long id) =>
        {
            var f = scope.Run.Repo.GetById(id);
            return f == null ? Results.NotFound(new { error = "帧不存在" }) : Results.Ok(f);
        });

        app.MapDelete("/api/frames", (ProjectRequest scope, string? deviceKey) =>
        {
            var deleted = scope.Run.Repo.DeleteByDevice(deviceKey);
            return Results.Ok(new { deleted });
        });

        /* ================= 协议配置 ================= */

        app.MapGet("/api/protocols", (ProjectRequest scope) => Results.Ok(scope.Edit.Protocols.Document));

        app.MapPut("/api/protocols", (ProjectRequest scope, ProtocolDocument doc) =>
        {
            if (doc == null) return Results.BadRequest(new { error = "请求体不能为空" });
            try
            {
                var saved = scope.Edit.Protocols.Save(doc);
                if (scope.Edit == scope.Run.Project) scope.Run.Devices.BroadcastAllDevices();
                return Results.Ok(saved);
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        app.MapPost("/api/protocols/import", async (ProjectRequest scope, HttpRequest req) =>
        {
            try
            {
                using var reader = new StreamReader(req.Body, Encoding.UTF8);
                var text = await reader.ReadToEndAsync();
                if (string.IsNullOrWhiteSpace(text)) return Results.BadRequest(new { error = "导入内容为空" });
                var (doc, names) = scope.Edit.Protocols.Import(text);
                if (scope.Edit == scope.Run.Project) scope.Run.Devices.BroadcastAllDevices();
                return Results.Ok(new { imported = names, document = doc });
            }
            catch (JsonException)
            {
                return Results.BadRequest(new { error = "不是合法的 JSON 文件" });
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        app.MapGet("/api/protocols/export", (ProjectRequest scope) =>
        {
            var json = scope.Edit.Protocols.ExportJson();
            return Results.Text(json, "application/json; charset=utf-8");
        });

        app.MapGet("/api/protocols/defaults", () => Results.Ok(new { templates = DefaultProtocols.DefaultTemplates() }));

        /* ================= 报文规划草稿 ================= */

        app.MapGet("/api/template-drafts", (ProjectRequest scope, string? profileId) => Results.Ok(scope.Edit.Templates.List(profileId)));

        app.MapPost("/api/template-drafts", (ProjectRequest scope, TemplateDraft input) =>
        {
            if (input == null) return Results.BadRequest(new { error = "请求体不能为空" });
            try
            {
                return Results.Ok(scope.Edit.Templates.Upsert(input));
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        app.MapDelete("/api/template-drafts/{id}", (ProjectRequest scope, string id) => Results.Ok(new { deleted = scope.Edit.Templates.Delete(id) }));

        app.MapPost("/api/parse", (ProjectRequest scope, ParseRequest req) =>
        {
            if (req == null || string.IsNullOrWhiteSpace(req.Text))
                return Results.BadRequest(new { error = "请提供报文内容" });
            var cfg = scope.Run.Project.Config.Service;
            var profile = scope.Edit.Protocols.ResolveProfile(req.ProtocolId, cfg.DefaultProtocolId);
            var frames = FrameParser.ParseText(profile, req.Text, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            return Results.Ok(new
            {
                protocolId = profile.Id,
                protocolName = profile.Name,
                frames
            });
        });

        /* ================= 服务配置与控制 ================= */

        app.MapGet("/api/service/config", () => Results.Ok(configStore.Service));

        app.MapPut("/api/service/config", (ServiceConfig body) =>
        {
            if (body == null) return Results.BadRequest(new { error = "请求体不能为空" });
            if (body.Web is { } web)
            {
                if (web.Port is < 1 or > 65535) return Results.BadRequest(new { error = "Web 端口应为 1 到 65535 的整数" });
                var address = web.ListenAddress?.Trim();
                if (!web.AllowLan && address is not ("*" or "+" or "[::]") &&
                    !string.Equals(address, "localhost", StringComparison.OrdinalIgnoreCase) && !IPAddress.TryParse(address, out _))
                    return Results.BadRequest(new { error = "请填写有效的 Web 监听地址" });
            }
            var error = ConfigStore.ValidateLampRules(body.MonitorDisplay?.LampRules);
            if (error != null) return Results.BadRequest(new { error });
            var saved = configStore.SaveService(body);
            return Results.Ok(new { config = saved, restartRequired = RestartRequired() });
        });

        app.MapPost("/api/service/restart", () =>
        {
            var svcName = configStore.Service.ServiceName;
            if (runtime.IsWindowsService && OperatingSystem.IsWindows())
            {
                try
                {
                    var args = $"/c ping -n 2 127.0.0.1 >nul & sc stop \"{svcName}\" >nul & ping -n 6 127.0.0.1 >nul & sc start \"{svcName}\" >nul";
                    var psi = new ProcessStartInfo("cmd.exe", args)
                    {
                        CreateNoWindow = true,
                        UseShellExecute = false,
                        WindowStyle = ProcessWindowStyle.Hidden
                    };
                    Process.Start(psi);
                    return Results.Ok(new { ok = true, message = $"已触发服务 {svcName} 重启，请稍候刷新页面" });
                }
                catch (Exception ex)
                {
                    return Results.Ok(new { ok = false, message = "触发服务重启失败：" + ex.Message });
                }
            }
            return Results.Ok(new { ok = true, manual = true, message = "请在部署电脑停止程序，再运行 start.bat 使监听设置生效" });
        });

        /* ================= 原始报文文件 ================= */

        app.MapGet("/api/files", (ProjectRequest scope) =>
        {
            var cfg = scope.Run.Project.Config.Service;
            var rawRoot = scope.Run.Project.Config.ResolveRawDir();
            var groupsByKey = scope.Run.Raw.ListFiles()
                .GroupBy(g => g.DeviceKey, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
            var snapByKey = scope.Run.Devices.GetSnapshots()
                .GroupBy(s => s.Key, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            var keys = new HashSet<string>(groupsByKey.Keys, StringComparer.OrdinalIgnoreCase);
            foreach (var k in snapByKey.Keys) keys.Add(k);

            bool IsLoopbackIp(string? ip)
            {
                if (string.IsNullOrWhiteSpace(ip)) return false;
                if (ip == "::1" || ip.StartsWith("127.", StringComparison.Ordinal)) return true;
                return string.Equals(ip, "localhost", StringComparison.OrdinalIgnoreCase);
            }

            int CarNumber(string key) => int.TryParse(key, out var n) ? n : int.MaxValue;

            var list = new List<DeviceFileGroupDto>();
            foreach (var key in keys)
            {
                groupsByKey.TryGetValue(key, out var group);
                snapByKey.TryGetValue(key, out var snap);
                var binding = scope.Run.Project.Config.FindBinding(key);

                var files = new List<FileInfoDto>();
                if (group != null)
                {
                    foreach (var f in group.Files)
                    {
                        files.Add(new FileInfoDto
                        {
                            Name = f.Name,
                            SizeBytes = f.SizeBytes,
                            LastWriteMs = f.LastWriteMs,
                            IsLive = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - f.LastWriteMs <= 10_000
                        });
                    }
                }

                var isUnknown = key.StartsWith("unknown-", StringComparison.OrdinalIgnoreCase);
                var isLocal = string.Equals(key, "127.0.0.1", StringComparison.Ordinal) ||
                              string.Equals(key, "localhost", StringComparison.OrdinalIgnoreCase) ||
                              IsLoopbackIp(snap?.RemoteIp);

                list.Add(new DeviceFileGroupDto
                {
                    DeviceKey = key,
                    Name = string.IsNullOrWhiteSpace(snap?.Name) ? (binding?.Name ?? key) : snap!.Name,
                    RemoteIp = snap?.RemoteIp,
                    Online = snap?.Online ?? false,
                    Connected = snap?.Connected ?? false,
                    Bound = binding != null,
                    IsLocal = isLocal,
                    IsUnknown = isUnknown,
                    ProtocolName = snap?.ProtocolName,
                    LastFrameAt = snap?.LastFrameAt,
                    FrameCount = snap?.FrameCount ?? 0,
                    FileCount = files.Count,
                    TotalBytes = files.Sum(f => f.SizeBytes),
                    StatsLoaded = false,
                    Files = files
                });
            }

            // 已知车号按数字升序并让在线车靠前；本机、未知设备排在最后。
            list = list
                .OrderBy(d => d.IsUnknown ? 3 : d.IsLocal ? 2 : d.Bound ? 0 : 1)
                .ThenByDescending(d => d.Online)
                .ThenBy(d => CarNumber(d.DeviceKey))
                .ThenBy(d => d.DeviceKey, StringComparer.OrdinalIgnoreCase)
                .ToList();

            long diskFree = 0, diskTotal = 0;
            try
            {
                var root = Path.GetPathRoot(Path.GetFullPath(rawRoot));
                if (!string.IsNullOrEmpty(root) && Directory.Exists(root))
                {
                    var drive = new DriveInfo(root);
                    if (drive.IsReady)
                    {
                        diskFree = drive.AvailableFreeSpace;
                        diskTotal = drive.TotalSize;
                    }
                }
            }
            catch (Exception) { /* 磁盘信息拿不到不影响文件列表 */ }

            var overview = new FilesOverviewDto
            {
                RawDir = rawRoot,
                RetentionDays = cfg.Storage.RetentionDays,
                MaxStorageMBPerDevice = cfg.Storage.MaxStorageMBPerDevice,
                TotalBytes = list.Sum(d => d.TotalBytes),
                DiskFreeBytes = diskFree,
                DiskTotalBytes = diskTotal,
                DeviceCount = list.Count,
                OnlineCount = list.Count(d => d.Online),
                FileCount = list.Sum(d => d.FileCount),
                OldestTs = list.SelectMany(d => d.Files).Select(f => (long?)f.LastWriteMs).Min(),
                NewestTs = list.SelectMany(d => d.Files).Select(f => (long?)f.LastWriteMs).Max(),
                Devices = list
            };
            return Results.Ok(overview);
        });

        // 文件条数/首末时间按设备懒加载并缓存：避免一次打开页面就扫描全部历史文件。
        app.MapGet("/api/files/stats", (ProjectRequest scope, string deviceKey) => Results.Ok(scope.Run.Raw.GetStats(deviceKey)));

        app.MapGet("/api/files/page", (ProjectRequest scope, string deviceKey, string name, int? offset, int? limit, bool? tail) =>
        {
            var page = scope.Run.Raw.ReadPage(deviceKey, name, offset ?? 0, limit ?? 200, tail ?? false);
            return page == null ? Results.NotFound(new { error = "文件不存在" }) : Results.Ok(page);
        });

        app.MapGet("/api/files/search", (ProjectRequest scope, string deviceKey, string name, string q, int? limit) =>
        {
            var result = scope.Run.Raw.Search(deviceKey, name, q, limit ?? 200);
            return result == null ? Results.NotFound(new { error = "文件不存在" }) : Results.Ok(result);
        });

        app.MapGet("/api/files/parse", (ProjectRequest scope, string deviceKey, string name, int line) =>
        {
            var page = scope.Run.Raw.ReadPage(deviceKey, name, Math.Max(0, line - 1), 1, false);
            if (page == null || page.Lines.Count == 0)
                return Results.NotFound(new { error = "行不存在" });

            var row = page.Lines[0];
            var bytes = FrameParser.ExtractHexBytes(row.Hex);
            if (bytes.Length == 0)
                return Results.BadRequest(new { error = "该行没有可解析的 HEX 数据" });

            var cfg = scope.Run.Project.Config.Service;
            var binding = scope.Run.Project.Config.FindBinding(deviceKey);
            var profile = scope.Run.Project.Protocols.ResolveProfile(binding?.ProtocolId, cfg.DefaultProtocolId);
            var result = new FileParseResultDto
            {
                Line = row.Number,
                Ts = row.Ts,
                Hex = row.Hex,
                ProtocolId = profile?.Id,
                ProtocolName = profile?.Name
            };
            if (profile == null)
            {
                result.Error = "未找到可用的协议配置";
                return Results.Ok(result);
            }

            var segment = FrameParser.Segment(bytes, bytes.Length, profile.Templates, true, true);
            var ts = row.Ts ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var frame in segment.Frames.Take(20))
                result.Frames.Add(FrameParser.ParseFrame(profile, frame, ts));
            result.FrameCount = segment.Frames.Count;
            if (result.FrameCount == 0) result.Error = "未匹配到协议模板，可按 HEX/文本视图核对";
            return Results.Ok(result);
        });

        app.MapGet("/api/files/content", (ProjectRequest scope, string deviceKey, string name) =>
        {
            var content = scope.Run.Raw.ReadContent(deviceKey, name);
            return content == null ? Results.NotFound(new { error = "文件不存在" }) : Results.Ok(content);
        });

        app.MapGet("/api/files/download", (ProjectRequest scope, string deviceKey, string name) =>
        {
            var path = scope.Run.Raw.ResolveExistingFile(deviceKey, name);
            if (path == null) return Results.NotFound(new { error = "文件不存在" });
            return Results.File(path, "text/plain; charset=utf-8", name);
        });

        /* ================= 网络车助手 ================= */

        app.MapGet("/api/assistant/state", (ProjectRequest scope) => Results.Ok(scope.Run.Assistant.GetState()));

        app.MapPost("/api/assistant/sessions", (ProjectRequest scope) =>
        {
            var (ok, error, state) = scope.Run.Assistant.CreateSession();
            return ok ? Results.Ok(state) : Results.BadRequest(new { error });
        });

        app.MapDelete("/api/assistant/sessions/{sessionId}", (ProjectRequest scope, string sessionId) =>
        {
            return scope.Run.Assistant.DeleteSession(sessionId)
                ? Results.Ok(scope.Run.Assistant.GetState())
                : Results.NotFound(new { error = "会话不存在" });
        });

        app.MapPost("/api/assistant/connect", (ProjectRequest scope, AssistantConnectRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var (ok, error) = scope.Run.Assistant.Connect(req);
            return ok ? Results.Ok(scope.Run.Assistant.GetSessionState(req.SessionId)) : Results.BadRequest(new { error });
        });

        app.MapPost("/api/assistant/disconnect", (ProjectRequest scope, AssistantSessionRequest? req) =>
        {
            scope.Run.Assistant.Disconnect(req?.SessionId);
            return Results.Ok(scope.Run.Assistant.GetSessionState(req?.SessionId));
        });

        app.MapPost("/api/assistant/options", (ProjectRequest scope, AssistantOptionsRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var status = scope.Run.Assistant.SetOptions(req);
            return status == null ? Results.NotFound(new { error = "会话不存在" }) : Results.Ok(status);
        });

        app.MapPost("/api/assistant/send", async (ProjectRequest scope, AssistantSendRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var (ok, bytes, error) = await scope.Run.Assistant.SendAsync(req.HexText ?? "", req.Text, req.SessionId);
            return ok ? Results.Ok(new { ok = true, bytes }) : Results.BadRequest(new { error });
        });

        app.MapPost("/api/assistant/clear-logs", (ProjectRequest scope, AssistantSessionRequest? req) =>
        {
            scope.Run.Assistant.ClearLogs(req?.SessionId);
            return Results.Ok(new { ok = true });
        });

        /* ================= 命令模板 ================= */

        app.MapGet("/api/assistant/templates", (ProjectRequest scope) => Results.Ok(scope.Run.Commands.Templates));

        app.MapPut("/api/assistant/templates", (ProjectRequest scope, List<AssistantCommand>? body) =>
        {
            if (body == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var incomingIds = new HashSet<string>(
                body.Where(t => !string.IsNullOrWhiteSpace(t.Id)).Select(t => t.Id.Trim()),
                StringComparer.OrdinalIgnoreCase);
            var blocked = scope.Run.Commands.Commands.FirstOrDefault(c =>
                string.Equals(c.Kind, "template", StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(c.TemplateId) && !incomingIds.Contains(c.TemplateId));
            if (blocked != null)
                return Results.BadRequest(new { error = $"模板正在被常用命令「{blocked.Name}」引用，请先删除对应常用命令" });
            return Results.Ok(scope.Run.Commands.SaveTemplates(body));
        });

        app.MapPost("/api/assistant/templates/preview", (ProjectRequest scope, AssistantCommandPreviewRequest req) =>
        {
            if (req?.Command == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var cmd = req.Command;
            var profile = scope.Run.Project.Protocols.FindProfile(cmd.ProtocolId);
            if (profile == null) return Results.BadRequest(new { error = "请选择有效的协议" });
            var frameTpl = profile.Templates.FirstOrDefault(t => string.Equals(t.Id, cmd.TemplateId, StringComparison.OrdinalIgnoreCase))
                ?? profile.Templates.FirstOrDefault(t => string.Equals(t.Name, cmd.TemplateId, StringComparison.OrdinalIgnoreCase));
            if (frameTpl == null) return Results.BadRequest(new { error = "请选择有效的帧模板" });
            var result = FrameBuilder.Build(profile, frameTpl, cmd.FrameLength, cmd, req.Values);
            if (!result.Ok) return Results.BadRequest(new { error = result.Error });
            return Results.Ok(new { ok = true, hex = result.Hex, bytes = result.Bytes, templateName = frameTpl.Name, profileName = profile.Name });
        });

        app.MapPost("/api/assistant/templates/build", (ProjectRequest scope, AssistantCommandBuildRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var cmd = scope.Run.Commands.FindTemplate(req.Id);
            if (cmd == null) return Results.NotFound(new { error = "命令模板不存在" });
            var profile = scope.Run.Project.Protocols.FindProfile(cmd.ProtocolId);
            if (profile == null) return Results.BadRequest(new { error = "模板绑定的协议不存在，请重新编辑模板" });
            var frameTpl = profile.Templates.FirstOrDefault(t => string.Equals(t.Id, cmd.TemplateId, StringComparison.OrdinalIgnoreCase))
                ?? profile.Templates.FirstOrDefault(t => string.Equals(t.Name, cmd.TemplateId, StringComparison.OrdinalIgnoreCase));
            if (frameTpl == null) return Results.BadRequest(new { error = "模板绑定的帧模板不存在，请重新编辑模板" });
            var result = FrameBuilder.Build(profile, frameTpl, cmd.FrameLength, cmd, req.Values);
            if (!result.Ok) return Results.BadRequest(new { error = result.Error });
            return Results.Ok(new { ok = true, hex = result.Hex, bytes = result.Bytes, templateName = frameTpl.Name, profileName = profile.Name });
        });

        app.MapPost("/api/assistant/templates/execute", async (ProjectRequest scope, AssistantCommandExecuteRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var cmd = scope.Run.Commands.FindTemplate(req.Id);
            if (cmd == null) return Results.NotFound(new { error = "命令模板不存在" });
            var profile = scope.Run.Project.Protocols.FindProfile(cmd.ProtocolId);
            if (profile == null) return Results.BadRequest(new { error = "模板绑定的协议不存在，请重新编辑模板" });
            var frameTpl = profile.Templates.FirstOrDefault(t => string.Equals(t.Id, cmd.TemplateId, StringComparison.OrdinalIgnoreCase))
                ?? profile.Templates.FirstOrDefault(t => string.Equals(t.Name, cmd.TemplateId, StringComparison.OrdinalIgnoreCase));
            if (frameTpl == null) return Results.BadRequest(new { error = "模板绑定的帧模板不存在，请重新编辑模板" });
            var result = FrameBuilder.Build(profile, frameTpl, cmd.FrameLength, cmd, req.Values);
            if (!result.Ok) return Results.BadRequest(new { error = result.Error });
            var (ok, sentBytes, error) = await scope.Run.Assistant.SendAsync(result.Hex, sessionId: req.SessionId);
            if (!ok) return Results.BadRequest(new { error });
            // 报文已写出后才保存"上次参数"：保存失败只作警告，不能把已发生的发送结果反转成失败，
            // 否则操作者会误判并重发，可能造成设备重复动作。
            string? warning = null;
            try
            {
                scope.Run.Commands.UpdateLastValues(cmd.Id, req.Values);
            }
            catch (Exception ex)
            {
                app.Logger.LogWarning(ex, "网络助手保存上次参数失败");
                warning = "上次参数保存失败：" + ex.Message;
            }
            return Results.Ok(new { ok = true, hex = result.Hex, bytes = sentBytes, templateName = frameTpl.Name, profileName = profile.Name, warning });
        });

        /* ================= 常用命令（固定参数 / 纯 HEX） ================= */

        app.MapGet("/api/assistant/commands", (ProjectRequest scope) => Results.Ok(scope.Run.Commands.Commands));

        app.MapPut("/api/assistant/commands", (ProjectRequest scope, List<AssistantFixedCommand>? body) =>
        {
            if (body == null) return Results.BadRequest(new { error = "请求体不能为空" });
            foreach (var c in body)
            {
                if (string.Equals(c.Kind, "template", StringComparison.OrdinalIgnoreCase))
                {
                    if (string.IsNullOrWhiteSpace(c.TemplateId) || scope.Run.Commands.FindTemplate(c.TemplateId) == null)
                        return Results.BadRequest(new { error = $"常用命令「{c.Name}」引用的命令模板不存在" });
                }
            }
            return Results.Ok(scope.Run.Commands.SaveCommands(body));
        });

        app.MapPost("/api/assistant/commands/execute", async (ProjectRequest scope, AssistantCommandExecuteRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var cmd = scope.Run.Commands.FindCommand(req.Id);
            if (cmd == null) return Results.NotFound(new { error = "常用命令不存在" });
            if (!string.Equals(cmd.Kind, "template", StringComparison.OrdinalIgnoreCase))
            {
                if (string.IsNullOrWhiteSpace(cmd.Hex)) return Results.BadRequest(new { error = "该常用命令未填写 HEX 报文" });
                var (hok, hbytes, herror) = await scope.Run.Assistant.SendAsync(cmd.Hex, sessionId: req.SessionId);
                if (!hok) return Results.BadRequest(new { error = herror });
                return Results.Ok(new { ok = true, hex = cmd.Hex, bytes = hbytes, templateName = "", profileName = "" });
            }
            var tpl = scope.Run.Commands.FindTemplate(cmd.TemplateId);
            if (tpl == null) return Results.BadRequest(new { error = "常用命令引用的命令模板不存在，请重新编辑或删除该常用命令" });
            var profile = scope.Run.Project.Protocols.FindProfile(tpl.ProtocolId);
            if (profile == null) return Results.BadRequest(new { error = "命令模板绑定的协议不存在，请重新编辑模板" });
            var frameTpl = profile.Templates.FirstOrDefault(t => string.Equals(t.Id, tpl.TemplateId, StringComparison.OrdinalIgnoreCase))
                ?? profile.Templates.FirstOrDefault(t => string.Equals(t.Name, tpl.TemplateId, StringComparison.OrdinalIgnoreCase));
            if (frameTpl == null) return Results.BadRequest(new { error = "命令模板绑定的帧模板不存在，请重新编辑模板" });
            var result = FrameBuilder.Build(profile, frameTpl, tpl.FrameLength, tpl, cmd.Values);
            if (!result.Ok) return Results.BadRequest(new { error = result.Error });
            var (ok, sentBytes, error) = await scope.Run.Assistant.SendAsync(result.Hex, sessionId: req.SessionId);
            if (!ok) return Results.BadRequest(new { error });
            return Results.Ok(new { ok = true, hex = result.Hex, bytes = sentBytes, templateName = frameTpl.Name, profileName = profile.Name });
        });

        /* ================= 模拟小车发送 ================= */

        app.MapPost("/api/simulate/send", async (SimulateRequest req) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });
            var bytes = FrameParser.ExtractHexBytes(req.HexText ?? "");
            if (bytes.Length == 0) return Results.BadRequest(new { error = "未识别到有效的十六进制报文" });
            if (bytes.Length > 1024 * 1024) return Results.BadRequest(new { error = "单次报文长度过大" });
            var host = string.IsNullOrWhiteSpace(req.Host) ? "127.0.0.1" : req.Host.Trim();
            var port = req.Port ?? runtime.TcpPort;
            if (port < 1 || port > 65535) return Results.BadRequest(new { error = "端口范围应为 1~65535" });
            var repeat = Math.Clamp(req.Repeat ?? 1, 1, 100);
            var interval = Math.Clamp(req.IntervalMs ?? 0, 0, 5000);

            try
            {
                using var client = new TcpClient();
                using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await client.ConnectAsync(host, port, timeoutCts.Token);
                using var stream = client.GetStream();
                for (int i = 0; i < repeat; i++)
                {
                    await stream.WriteAsync(bytes, timeoutCts.Token);
                    await stream.FlushAsync(timeoutCts.Token);
                    if (interval > 0 && i < repeat - 1) await Task.Delay(interval);
                }
                return Results.Ok(new { ok = true, bytes = bytes.Length, repeat, target = $"{host}:{port}" });
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = $"发送失败：{ex.Message}" });
            }
        });

        /* ================= xPico 240 模块配置 ================= */

        app.MapPost("/api/xpico/scan", async (CancellationToken ct) =>
        {
            var warnings = new List<string>();
            try
            {
                var discovery = new XpicoDiscoveryService();
                var devices = await discovery.ScanAsync(new XpicoScanOptions { Warning = warnings.Add }, ct);
                return Results.Ok(new
                {
                    devices = devices.Select(d => new
                    {
                        ipAddress = d.IpAddress,
                        macAddress = d.MacAddress,
                        deviceId = d.DeviceId,
                        interfaceName = d.InterfaceName,
                        inSameSubnet = d.InSameSubnet,
                        seenAt = d.SeenAt
                    }),
                    warnings
                });
            }
            catch (OperationCanceledException)
            {
                return Results.StatusCode(499);
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = "扫描失败：" + ex.Message });
            }
        });

        app.MapPost("/api/xpico/configure", async (XpicoConfigureRequest req, CancellationToken ct) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });

            var targets = (req.Devices ?? new List<XpicoConfigureDevice>())
                .Where(d => d != null && !string.IsNullOrWhiteSpace(d.IpAddress))
                .ToList();
            if (targets.Count == 0) return Results.BadRequest(new { error = "请先选择要配置的设备" });

            XpicoTunnelMode mode;
            switch ((req.Mode ?? "").Trim().ToLowerInvariant())
            {
                case "client": mode = XpicoTunnelMode.Client; break;
                case "server": mode = XpicoTunnelMode.Server; break;
                default: return Results.BadRequest(new { error = "工作模式只能为 client 或 server" });
            }

            var config = new XpicoTunnelConfig
            {
                Mode = mode,
                ServerHost = (req.ServerHost ?? "").Trim(),
                ServerPort = req.ServerPort ?? 30000,
                LocalPort = req.LocalPort ?? 20001,
                Protocol = XpicoTunnelConfig.DefaultProtocol
            };
            try { config.Validate(); }
            catch (ArgumentException ex) { return Results.BadRequest(new { error = ex.Message }); }

            // 未显式提供时使用系统设置里保存的 xPico 凭据（默认 admin / PASSWORD）
            var savedAccess = configStore.Service.Xpico ?? new XpicoAccessConfig();
            var username = (req.Username ?? "").Trim();
            if (username.Length == 0) username = (savedAccess.Username ?? "").Trim();
            if (username.Length == 0) return Results.BadRequest(new { error = "请填写设备用户名" });
            var password = string.IsNullOrEmpty(req.Password) ? (savedAccess.Password ?? "") : req.Password;

            var credentials = new XpicoCredentials { Username = username, Password = password };
            var service = new XpicoProvisioningService();
            var modeText = mode == XpicoTunnelMode.Server ? "server" : "client";
            var results = new List<object>();

            app.Logger.LogInformation(
                "xPico 隧道配置请求：mode={Mode} serverHost={Host} serverPort={Port} localPort={LocalPort}，设备 {Count} 台",
                modeText, config.ServerHost, config.ServerPort, config.LocalPort, targets.Count);

            foreach (var target in targets)
            {
                if (ct.IsCancellationRequested) break;
                var ip = target.IpAddress.Trim();
                var mac = (target.MacAddress ?? "").Trim();

                if (!IPAddress.TryParse(ip, out var address) || address.AddressFamily != AddressFamily.InterNetwork)
                {
                    results.Add(new { ipAddress = ip, macAddress = mac, success = false, mode = modeText, message = "无效的 IPv4 地址" });
                    continue;
                }

                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(30));
                bool success;
                string message;
                try
                {
                    var result = await service.ConfigureAsync(new Uri($"http://{ip}/"), config, credentials, verify: true, timeout.Token);
                    success = result.Success;
                    message = result.Message;
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested)
                {
                    success = false;
                    message = "配置超时（设备未响应）";
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                results.Add(new { ipAddress = ip, macAddress = mac, success, mode = modeText, message });
                app.Logger.LogInformation("xPico 隧道配置：{Ip} mode={Mode} → {Success}：{Message}", ip, modeText, success, message);
            }

            return Results.Ok(new { mode = modeText, results });
        });

        app.MapPost("/api/xpico/configure-host", async (XpicoHostConfigureRequest req, CancellationToken ct) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });

            var targets = (req.Devices ?? new List<XpicoConfigureDevice>())
                .Where(d => d != null && !string.IsNullOrWhiteSpace(d.IpAddress))
                .ToList();
            if (targets.Count == 0) return Results.BadRequest(new { error = "请先选择要配置的设备" });

            const int defaultHostInstance = 4;
            var hostInstance = req.HostInstance ?? defaultHostInstance;
            if (hostInstance is < XpicoConfigBuilder.MinHostInstance or > XpicoConfigBuilder.MaxHostInstance)
                return Results.BadRequest(new
                {
                    error = $"Host 实例号只能为 {XpicoConfigBuilder.MinHostInstance}~{XpicoConfigBuilder.MaxHostInstance}"
                });

            var address = (req.Address ?? "").Trim();
            if (address.Length == 0) return Results.BadRequest(new { error = "请填写 Host 地址" });
            if (address.Length > 50) return Results.BadRequest(new { error = "Host 地址不能超过 50 个字符" });
            if (req.Port is null or < 1 or > 65535) return Results.BadRequest(new { error = "Host 端口范围应为 1~65535" });

            var protocol = XpicoTunnelConfig.NormalizeProtocol(req.Protocol);
            if (!XpicoTunnelConfig.SupportedProtocols.Contains(protocol, StringComparer.OrdinalIgnoreCase))
                return Results.BadRequest(new
                {
                    error = $"不支持的协议：{protocol}（可选：{string.Join(" / ", XpicoTunnelConfig.SupportedProtocols)}）"
                });

            // 未显式提供时使用系统设置里保存的 xPico 凭据（默认 admin / PASSWORD）
            var savedAccess = configStore.Service.Xpico ?? new XpicoAccessConfig();
            var username = (req.Username ?? "").Trim();
            if (username.Length == 0) username = (savedAccess.Username ?? "").Trim();
            if (username.Length == 0) return Results.BadRequest(new { error = "请填写设备用户名" });
            var password = string.IsNullOrEmpty(req.Password) ? (savedAccess.Password ?? "") : req.Password;

            var credentials = new XpicoCredentials { Username = username, Password = password };
            var service = new XpicoProvisioningService();
            service.DumpDirectory = paths.DataDir;   // 现场排查：每次只改 Host 的导出/提交 XML 落到 data/xpico-debug/
            var results = new List<object>();
            var port = req.Port.Value;

            app.Logger.LogInformation("xPico 只改 Host {Host} 请求：{Address}:{Port} {Protocol}，设备 {Count} 台",
                hostInstance, address, port, protocol, targets.Count);

            foreach (var target in targets)
            {
                if (ct.IsCancellationRequested) break;
                var ip = target.IpAddress.Trim();
                var mac = (target.MacAddress ?? "").Trim();

                if (!IPAddress.TryParse(ip, out var parsed) || parsed.AddressFamily != AddressFamily.InterNetwork)
                {
                    results.Add(new { ipAddress = ip, macAddress = mac, success = false, mode = "host", hostInstance, message = "无效的 IPv4 地址" });
                    continue;
                }

                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(40));
                bool success;
                string message;
                try
                {
                    var result = await service.ConfigureHostAsync(
                        new Uri($"http://{ip}/"), hostInstance, address, port, protocol, credentials, verify: true, timeout.Token);
                    success = result.Success;
                    message = result.Message;
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested)
                {
                    success = false;
                    message = "配置超时（设备未响应）";
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                results.Add(new { ipAddress = ip, macAddress = mac, success, mode = "host", hostInstance, message });
                app.Logger.LogInformation("xPico 只改 Host {Host}：{Ip} → {Address}:{Port} {Protocol} → {Success}：{Message}",
                    hostInstance, ip, address, port, protocol, success, message);
            }

            return Results.Ok(new { mode = "host", hostInstance, results });
        });

        app.MapPost("/api/xpico/configure-network", async (XpicoNetworkConfigureRequest req, CancellationToken ct) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });

            var targets = (req.Devices ?? new List<XpicoConfigureDevice>())
                .Where(d => d != null && !string.IsNullOrWhiteSpace(d.IpAddress))
                .ToList();
            if (targets.Count == 0) return Results.BadRequest(new { error = "请先选择要配置的设备" });

            var iface = (req.Interface ?? XpicoConfigBuilder.WlanInterface).Trim();
            if (!string.Equals(iface, XpicoConfigBuilder.WlanInterface, StringComparison.OrdinalIgnoreCase)
                && !string.Equals(iface, XpicoConfigBuilder.EthernetInterface, StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest(new { error = "接口只能是 wlan0 或 eth0" });

            var httpPort = req.HttpPort ?? 80;
            if (httpPort is < 1 or > 65535) return Results.BadRequest(new { error = "设备 Web 端口应为 1~65535" });

            var dhcp = (req.DhcpClient ?? "").Trim();
            if (dhcp.Length > 0
                && !string.Equals(dhcp, "Enabled", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(dhcp, "Disabled", StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest(new { error = "DHCP Client 只能是 Enabled 或 Disabled" });

            var ipText = (req.IpAddress ?? "").Trim();
            string? ipAddress = null;
            if (ipText.Length > 0)
            {
                var prefix = req.PrefixLength ?? 24;
                if (prefix is < 1 or > 32) return Results.BadRequest(new { error = "子网前缀长度应为 1~32" });
                ipAddress = ipText.Contains('/') ? ipText : $"{ipText}/{prefix}";
            }

            var gateway = (req.DefaultGateway ?? "").Trim();
            if (gateway.Length > 0
                && (!IPAddress.TryParse(gateway, out var gwAddr) || gwAddr.AddressFamily != AddressFamily.InterNetwork))
                return Results.BadRequest(new { error = "默认网关必须是 IPv4 地址，例如 192.168.1.1" });

            var ssid = (req.Ssid ?? "").Trim();
            var passphrase = req.Passphrase ?? "";
            if (passphrase.Length > 0 && passphrase.Length < 8)
                return Results.BadRequest(new { error = "WPA2 密码至少 8 个字符" });

            if (dhcp.Length == 0 && ipAddress == null && gateway.Length == 0 && ssid.Length == 0)
                return Results.BadRequest(new { error = "请至少填写 DHCP、IP、默认网关或 SSID 中的一项" });

            // 未显式提供时使用系统设置里保存的 xPico 凭据（默认 admin / PASSWORD）
            var savedAccess = configStore.Service.Xpico ?? new XpicoAccessConfig();
            var username = (req.Username ?? "").Trim();
            if (username.Length == 0) username = (savedAccess.Username ?? "").Trim();
            if (username.Length == 0) return Results.BadRequest(new { error = "请填写设备用户名" });
            var password = string.IsNullOrEmpty(req.Password) ? (savedAccess.Password ?? "") : req.Password;

            var credentials = new XpicoCredentials { Username = username, Password = password };
            var service = new XpicoProvisioningService();
            var network = new XpicoNetworkTarget(
                iface,
                dhcp.Length > 0 ? dhcp : null,
                ipAddress,
                gateway.Length > 0 ? gateway : null,
                ssid.Length > 0 ? ssid : null,
                passphrase.Length > 0 ? passphrase : null);

            var results = new List<object>();
            app.Logger.LogInformation(
                "xPico 网络配置请求：{Count} 台 interface={Interface} dhcp={Dhcp} ip={Ip} gateway={Gateway} ssid={Ssid}（密码{Pass}）",
                targets.Count, iface, dhcp, ipAddress, gateway, ssid, passphrase.Length > 0 ? "已填" : "未填");
            foreach (var target in targets)
            {
                if (ct.IsCancellationRequested) break;
                var ip = target.IpAddress.Trim();
                var mac = (target.MacAddress ?? "").Trim();

                if (!IPAddress.TryParse(ip, out var parsed) || parsed.AddressFamily != AddressFamily.InterNetwork)
                {
                    results.Add(new { ipAddress = ip, macAddress = mac, success = false, mode = "network", @interface = iface, ssid, message = "无效的 IPv4 地址" });
                    continue;
                }

                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(40));
                bool success;
                string message;
                try
                {
                    var result = await service.ConfigureNetworkAsync(
                        new Uri($"http://{ip}:{httpPort}/"), network, credentials, verify: true, timeout.Token);
                    success = result.Success;
                    message = result.Message;
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested)
                {
                    success = false;
                    message = "配置超时（设备未响应）";
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                results.Add(new { ipAddress = ip, macAddress = mac, success, mode = "network", @interface = iface, ssid, message });
                app.Logger.LogInformation("xPico 网络配置：{Ip} {Interface} → {Success}：{Message}", ip, iface, success, message);
            }

            return Results.Ok(new { mode = "network", @interface = iface, ssid, results });
        });

        app.MapPost("/api/xpico/read", async (XpicoReadRequest req, CancellationToken ct) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });

            var targets = (req.Devices ?? new List<XpicoConfigureDevice>())
                .Where(d => d != null && !string.IsNullOrWhiteSpace(d.IpAddress))
                .ToList();
            if (targets.Count == 0) return Results.BadRequest(new { error = "请先选择要读取的设备" });

            var savedAccess = configStore.Service.Xpico ?? new XpicoAccessConfig();
            var username = (req.Username ?? "").Trim();
            if (username.Length == 0) username = (savedAccess.Username ?? "").Trim();
            if (username.Length == 0) return Results.BadRequest(new { error = "请先在「设置」页保存 xPico 用户名" });
            var password = string.IsNullOrEmpty(req.Password) ? (savedAccess.Password ?? "") : req.Password;

            var credentials = new XpicoCredentials { Username = username, Password = password };
            var service = new XpicoProvisioningService();
            var results = new List<object>();

            foreach (var target in targets)
            {
                if (ct.IsCancellationRequested) break;
                var ip = target.IpAddress.Trim();
                var mac = (target.MacAddress ?? "").Trim();

                if (!IPAddress.TryParse(ip, out var parsed) || parsed.AddressFamily != AddressFamily.InterNetwork)
                {
                    results.Add(new { ipAddress = ip, macAddress = mac, success = false, message = "无效的 IPv4 地址", config = (object?)null, status = (object?)null });
                    continue;
                }

                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(30));
                bool success;
                string message;
                XpicoDeviceConfigSnapshot? config = null;
                XpicoDeviceStatusSnapshot? status = null;
                try
                {
                    var result = await service.ReadDeviceAsync(new Uri($"http://{ip}/"), credentials, timeout.Token);
                    success = result.Success;
                    message = result.Message;
                    config = result.Config;
                    status = result.Status;
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested)
                {
                    success = false;
                    message = "读取超时（设备未响应）";
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                results.Add(new { ipAddress = ip, macAddress = mac, success, message, config, status });
                app.Logger.LogInformation("xPico 读取：{Ip} → {Success}：{Message}", ip, success, message);
            }

            return Results.Ok(new { results });
        });

        /* ───────────── xPico SoftAP 批量开网（串行逐台） ───────────── */

        app.MapPost("/api/xpico/softap/jobs", (SoftApBatchJobRequest req, SoftApBatchService service) =>
        {
            if (req == null) return Results.BadRequest(new { error = "请求体不能为空" });

            var savedAccess = configStore.Service.Xpico ?? new XpicoAccessConfig();
            var username = (req.Username ?? "").Trim();
            if (username.Length == 0) username = (savedAccess.Username ?? "").Trim();
            if (username.Length == 0) return Results.BadRequest(new { error = "请先在「设置」页保存 xPico 用户名" });
            var password = string.IsNullOrEmpty(req.Password) ? (savedAccess.Password ?? "") : req.Password;

            var credentials = new XpicoCredentials { Username = username, Password = password };
            var (ok, error, job) = service.Start(req, credentials);
            if (!ok) return Results.BadRequest(new { error });
            return Results.Ok(new { job });
        });

        app.MapGet("/api/xpico/softap/jobs/current", (SoftApBatchService service) => Results.Ok(new { job = service.Current }));

        app.MapGet("/api/xpico/softap/jobs/{id}", (string id, SoftApBatchService service) =>
        {
            var job = service.Get(id);
            if (job == null) return Results.NotFound(new { error = "没有找到该任务" });
            return Results.Ok(new { job });
        });

        app.MapPost("/api/xpico/softap/jobs/{id}/cancel", (string id, SoftApBatchService service) =>
        {
            var (ok, error, job) = service.Cancel(id);
            if (!ok) return Results.NotFound(new { error });
            return Results.Ok(new { job });
        });
    }
}
