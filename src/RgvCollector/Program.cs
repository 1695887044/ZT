using System.Net;
using System.Net.WebSockets;
using System.Text.Json;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting.WindowsServices;
using RgvCollector;
using RgvCollector.Api;
using RgvCollector.Config;
using RgvCollector.Data;
using RgvCollector.Devices;
using RgvCollector.Logging;
using RgvCollector.Plc;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;
using RgvCollector.SystemInfo;
using RgvCollector.Tcp;
using RgvCollector.Xpico;

var paths = AppPaths.Resolve(args);
var configStore = new ConfigStore(paths);
var cfg = configStore.Service;
var isWinService = WindowsServiceHelpers.IsWindowsService();

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = paths.Home,
    WebRootPath = Directory.Exists(paths.WebRoot) ? paths.WebRoot : null
});

builder.Host.UseWindowsService(options => options.ServiceName = cfg.ServiceName);
builder.Logging.ClearProviders();
builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
builder.Logging.AddFilter("System", LogLevel.Warning);
builder.Logging.AddSimpleConsole(o =>
{
    o.SingleLine = true;
    o.TimestampFormat = "HH:mm:ss ";
});
builder.Logging.AddProvider(new FileLoggerProvider(paths.LogDir));

var webAddress = ParseAddress(cfg.Web.ListenAddress);
var webPort = cfg.Web.Port;
var lanAddresses = cfg.Web.AllowLan
    ? WebNetwork.Available().Where(n => n.IsPrivate).Select(n => n.Address).ToArray()
    : null;

builder.WebHost.ConfigureKestrel(options =>
{
    options.Listen(webAddress, webPort);
    foreach (var address in lanAddresses ?? []) options.Listen(IPAddress.Parse(address), webPort);
});

builder.Services.AddSingleton(paths);
builder.Services.AddSingleton(configStore);
builder.Services.AddSingleton(new RuntimeInfo
{
    StartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
    StartedTick = Environment.TickCount64,
    TcpAddress = cfg.Tcp.ListenAddress,
    TcpPort = cfg.Tcp.Port,
    TcpStartupPort = cfg.Tcp.Port,
    WebAddress = cfg.Web.ListenAddress,
    WebLanAddresses = lanAddresses,
    WebPort = webPort,
    WebStartupPort = cfg.Web.Port,
    WebFallbackFrom = 0,
    IsWindowsService = isWinService,
    ServiceName = cfg.ServiceName
});
builder.Services.AddSingleton<RuntimeResourceSampler>();
builder.Services.AddPlcMonitoring();
builder.Services.AddSingleton<ProjectCollection>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ProjectCollection>());
builder.Services.AddScoped<ProjectRequest>();
builder.Services.AddSingleton<TcpServerService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<TcpServerService>());
builder.Services.AddSingleton<IWifiLinkService>(sp => new WifiLinkService(sp.GetRequiredService<AppPaths>().DataDir));
builder.Services.AddSingleton<SoftApBatchService>();

var app = builder.Build();

if (lanAddresses != null)
{
    // 自动内网模式只允许本机和私网来源，覆盖网页、接口和 WebSocket。
    app.Use(async (context, next) =>
    {
        var peer = context.Connection.RemoteIpAddress;
        if (peer == null || (!IPAddress.IsLoopback(peer) && !WebNetwork.IsPrivateIPv4(peer)))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        await next(context);
    });
}

app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });

if (Directory.Exists(paths.WebRoot))
{
    var fp = new PhysicalFileProvider(paths.WebRoot);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = fp });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = fp });
}

var collection = app.Services.GetRequiredService<ProjectCollection>();
app.Use(collection.Route);
app.MapGet("/api/collection", () => Results.Ok(collection.Status()));
app.MapPost("/api/collection/activate", (CollectionChange change) => collection.Activate(change));
app.MapApi();
app.MapRfid();
app.MapWebAccess();
app.MapUpdateCenter(paths);
app.MapPayloadPlugins(paths);
app.MapTwinProjects(paths);

var runtime = app.Services.GetRequiredService<RuntimeInfo>();

app.Map("/ws", async context =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }
    var run = collection.Active;
    using var ws = await context.WebSockets.AcceptWebSocketAsync();
    using var linked = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, run.Ending);
    var requested = context.Request.Query["project"].ToString();
    if (requested.Length != 0 && requested != run.Project.Id)
    {
        await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "inactive", default);
        return;
    }
    try
    {
        var init = JsonSerializer.Serialize(new
        {
            type = "init",
            projectId = run.Project.Id, runId = run.Token, devices = run.Devices.GetSnapshots(),
            server = new
            {
                startedAt = runtime.StartedAt,
                wsTime = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            }
        }, JsonDefaults.Compact);
        await ws.SendAsync(RealtimeHub.ToBytes(init), WebSocketMessageType.Text, true, linked.Token);
        await run.Hub.RegisterAndReceiveAsync(ws, linked.Token);
    }
    catch (OperationCanceledException) { }
    catch (WebSocketException) { }
});

app.MapFallback(async context =>
{
    if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/ws"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    var indexPath = Path.Combine(paths.WebRoot, "index.html");
    if (File.Exists(indexPath))
    {
        context.Response.ContentType = "text/html; charset=utf-8";
        await context.Response.SendFileAsync(indexPath);
    }
    else
    {
        context.Response.ContentType = "text/plain; charset=utf-8";
        await context.Response.WriteAsync("RGV 报文采集服务已启动，但 Web 控制台尚未构建（wwwroot/index.html 不存在）。");
    }
});

app.Logger.LogInformation("RGV Collector 启动：Home={Home}，Web={Web}:{WebPort}，TCP={Tcp}:{TcpPort}，运行模式={Mode}",
    paths.Home, cfg.Web.ListenAddress, webPort, cfg.Tcp.ListenAddress, cfg.Tcp.Port, isWinService ? "Windows 服务" : "控制台");
if (!isWinService)
    ConsoleLink.PrintWebConsole(webPort);

// 免安装版通过同一 Windows 会话的本地事件正常退出，沿用宿主的停机与刷盘流程。
using var stop = !isWinService && OperatingSystem.IsWindows()
    ? new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\RgvCollector.Stop." + Environment.ProcessId) : null;
var lifetime = app.Lifetime;
var registration = stop == null ? null : ThreadPool.RegisterWaitForSingleObject(stop,
    (_, _) => lifetime.StopApplication(), null, Timeout.Infinite, true);
try
{
    await app.RunAsync();
}
catch (Exception ex) when (FindSocketException(ex) is { } socketException)
{
    Console.Error.WriteLine($"Web 监听启动失败：{cfg.Web.ListenAddress}:{webPort}；{(socketException.SocketErrorCode == System.Net.Sockets.SocketError.AddressAlreadyInUse ? "端口已被占用" : socketException.Message)}。请登录后台修改端口，或在启动前编辑 config/service.json。不会自动切换端口。");
    Environment.ExitCode = 1;
    return;
}

finally { registration?.Unregister(null); }

static IPAddress ParseAddress(string? address)
{
    var s = (address ?? "").Trim();
    if (s.Length == 0 || s == "0.0.0.0" || s == "*" || s == "+") return IPAddress.Any;
    if (s == "::" || s == "[::]") return IPAddress.IPv6Any;
    if (string.Equals(s, "localhost", StringComparison.OrdinalIgnoreCase)) return IPAddress.Loopback;
    return IPAddress.TryParse(s, out var ip) ? ip : IPAddress.Loopback;
}

static System.Net.Sockets.SocketException? FindSocketException(Exception exception)
{
    for (Exception? current = exception; current != null; current = current.InnerException)
        if (current is System.Net.Sockets.SocketException socketException) return socketException;
    return null;
}
