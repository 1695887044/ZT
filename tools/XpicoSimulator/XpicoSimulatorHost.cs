using System.Net;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace XpicoSimulator;

/// <summary>
/// 离线模拟的 xPico 240：提供带 Digest 认证的 Web API 和 LDP 发现应答，并模拟隧道连接行为。
/// 可在测试进程内启动，也可通过 Program.cs 作为独立控制台程序运行。
/// </summary>
public sealed class XpicoSimulatorHost : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly LdpResponder? _ldp;
    private readonly TunnelEmulator _tunnel;
    private bool _disposed;

    public XpicoSimulatorOptions Options { get; }
    public XpicoConfigState Config { get; }
    public string TunnelStatus => _tunnel.LastStatus;

    public Uri BaseUri
    {
        get
        {
            var host = Options.HttpBindAddress is "0.0.0.0" or "::" ? "127.0.0.1" : Options.HttpBindAddress;
            return new Uri($"http://{host}:{Options.HttpPort}/");
        }
    }

    private XpicoSimulatorHost(WebApplication app, XpicoConfigState state, LdpResponder? ldp, TunnelEmulator tunnel, XpicoSimulatorOptions options)
    {
        _app = app;
        Config = state;
        _ldp = ldp;
        _tunnel = tunnel;
        Options = options;
    }

    public static async Task<XpicoSimulatorHost> StartAsync(XpicoSimulatorOptions options, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (options.HttpPort is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(options.HttpPort));
        if (options.EnableLdp && options.LdpPort is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(options.LdpPort));

        var state = new XpicoConfigState(options.MacAddress);
        var auth = new DigestAuth(options.Realm, options.Username, options.Password);

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            ApplicationName = typeof(XpicoSimulatorHost).Assembly.GetName().Name,
            EnvironmentName = Environments.Production,
            ContentRootPath = AppContext.BaseDirectory
        });
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Parse(options.HttpBindAddress), options.HttpPort));
        var app = builder.Build();

        app.Use(async (context, next) =>
        {
            if (!auth.IsAuthorized(context.Request))
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                context.Response.Headers["WWW-Authenticate"] = auth.Challenge;
                await context.Response.WriteAsync("Unauthorized");
                return;
            }
            await next(context);
        });

        async Task<IResult> ExportConfig(HttpContext ctx)
        {
            var groupList = "";
            if (ctx.Request.HasFormContentType)
            {
                var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
                groupList = form["optionalGroupList"].ToString();
            }
            return Results.Content(state.ExportConfig(groupList), "application/xml; charset=utf-8");
        }

        async Task<IResult> ExportStatus(HttpContext ctx)
        {
            var groupList = "";
            if (ctx.Request.HasFormContentType)
            {
                var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
                groupList = form["optionalGroupList"].ToString();
            }
            return Results.Content(state.ExportStatus(groupList), "application/xml; charset=utf-8");
        }

        async Task<IResult> ImportConfig(HttpContext ctx)
        {
            if (!ctx.Request.HasFormContentType) return Results.BadRequest("需要 multipart/form-data 或表单");
            var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
            var xml = form["configrecord"].ToString();
            if (string.IsNullOrWhiteSpace(xml))
            {
                var file = form.Files.GetFile("configrecord") ?? form.Files.FirstOrDefault();
                if (file != null)
                {
                    using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8);
                    xml = await reader.ReadToEndAsync(ctx.RequestAborted);
                }
            }
            if (string.IsNullOrWhiteSpace(xml)) return Results.BadRequest("缺少 configrecord 字段");
            try
            {
                state.ImportConfig(xml);
            }
            catch (InvalidOperationException ex)
            {
                return Results.BadRequest(ex.Message);
            }
            return Results.Content("<response>OK</response>", "application/xml; charset=utf-8");
        }

        async Task<IResult> ActionStatus(HttpContext ctx)
        {
            if (!ctx.Request.HasFormContentType) return Results.BadRequest("需要表单");
            var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
            var group = form["group"].ToString();
            var action = form["action"].ToString();
            if (string.Equals(group, "Device", StringComparison.OrdinalIgnoreCase)
                && (string.Equals(action, "Save", StringComparison.OrdinalIgnoreCase) || string.Equals(action, "Reboot", StringComparison.OrdinalIgnoreCase)))
                return Results.Text("OK");
            return Results.BadRequest($"不支持的动作：group={group}, action={action}");
        }

        app.MapPost("/export/config", (Delegate)ExportConfig);
        app.MapPost("/export/status", (Delegate)ExportStatus);
        app.MapPost("/import/config", (Delegate)ImportConfig);
        app.MapPost("/action/status", (Delegate)ActionStatus);
        app.MapGet("/", () => Results.Text("xPico 240 simulator (offline)", "text/plain; charset=utf-8"));

        await app.StartAsync(ct).ConfigureAwait(false);

        LdpResponder? ldp = null;
        TunnelEmulator? tunnel = null;
        try
        {
            ldp = options.EnableLdp ? new LdpResponder(options) : null;
            ldp?.Start();
            tunnel = new TunnelEmulator(state);
            tunnel.Start();
        }
        catch
        {
            if (ldp != null) await ldp.DisposeAsync().ConfigureAwait(false);
            if (tunnel != null) await tunnel.DisposeAsync().ConfigureAwait(false);
            try { await app.StopAsync().ConfigureAwait(false); } catch { }
            await app.DisposeAsync().ConfigureAwait(false);
            throw;
        }

        return new XpicoSimulatorHost(app, state, ldp, tunnel, options);
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed) return;
        _disposed = true;
        await _tunnel.DisposeAsync().ConfigureAwait(false);
        if (_ldp != null) await _ldp.DisposeAsync().ConfigureAwait(false);
        try { await _app.StopAsync(TimeSpan.FromSeconds(2)).ConfigureAwait(false); } catch { }
        await _app.DisposeAsync().ConfigureAwait(false);
    }
}
