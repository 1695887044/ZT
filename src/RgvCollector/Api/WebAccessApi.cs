using System.Net;
using RgvCollector.Devices;
using RgvCollector.SystemInfo;

namespace RgvCollector.Api;

internal static class WebAccessApi
{
    private sealed record Trial(string Address, DateTimeOffset Expires)
    {
        public bool Received { get; set; }
    }

    private static bool OnServer(ConnectionInfo c) => c.RemoteIpAddress is { } peer &&
        (IPAddress.IsLoopback(peer) || peer.Equals(c.LocalIpAddress) ||
         WebNetwork.Available().Any(n => n.Address == peer.ToString()));

    public static void MapWebAccess(this WebApplication app)
    {
        var runtime = app.Services.GetRequiredService<RuntimeInfo>();
        var api = app.MapGroup("/api/system");
        var trials = new Dictionary<Guid, Trial>();
        var inspection = new SemaphoreSlim(1, 1);
        api.MapGet("/web-firewall", async (HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            var port = runtime.WebPort;
            if (!OnServer(context.Connection)) return Results.Ok(new { port, reason = "remote" });
            if (!await inspection.WaitAsync(0)) return Results.StatusCode(429);
            try
            {
                var profiles = await Task.Run(() => WebFirewall.Inspect(port));
                return Results.Ok(new { port, profiles });
            }
            catch (UnauthorizedAccessException)
            {
                return Results.Ok(new { port, reason = "permission" });
            }
            catch (Exception ex)
            {
                app.Logger.LogWarning(ex, "读取 Windows 防火墙策略失败");
                return Results.Ok(new { port, reason = "unavailable" });
            }
            finally { inspection.Release(); }
        });

        // 仅由部署机创建短时验证链接。另一台设备加载页面后回执，不对外发起探测。
        api.MapPost("/lan-check", (HttpContext context, string address) =>
        {
            if (!OnServer(context.Connection)) return Results.StatusCode(403);
            if (!WebNetwork.Available().Any(n => n.IsPrivate && n.Address == address) ||
                !(runtime.WebLanAddresses?.Contains(address) == true || runtime.WebAddress == address ||
                  runtime.WebAddress is "0.0.0.0" or "*" or "+"))
                return Results.BadRequest(new { error = "该内网地址当前未监听，请刷新地址并核对重启状态" });
            lock (trials)
            {
                var now = DateTimeOffset.UtcNow;
                foreach (var key in trials.Where(t => t.Value.Expires <= now).Select(t => t.Key).ToArray()) trials.Remove(key);
                if (trials.Count >= 32) return Results.StatusCode(429);
                var id = Guid.NewGuid();
                trials.Add(id, new(address, now.AddSeconds(60)));
                return Results.Ok(new { id, seconds = 60 });
            }
        });

        api.MapGet("/lan-check/{id:guid}", (HttpContext context, Guid id) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (!OnServer(context.Connection)) return Results.StatusCode(403);
            lock (trials)
            {
                if (!trials.TryGetValue(id, out var trial)) return Results.NotFound();
                var seconds = Math.Max(0, (int)Math.Ceiling((trial.Expires - DateTimeOffset.UtcNow).TotalSeconds));
                return Results.Ok(new { trial.Received, seconds });
            }
        });

        api.MapPost("/lan-check/{id:guid}", (HttpContext context, Guid id) =>
        {
            var c = context.Connection;
            if (OnServer(c)) return Results.BadRequest(new { error = "请用另一台内网设备打开验证链接" });
            lock (trials)
            {
                if (!trials.TryGetValue(id, out var trial) || trial.Expires <= DateTimeOffset.UtcNow)
                    return Results.BadRequest(new { error = "验证链接已过期，请重新生成" });
                if (c.LocalIpAddress?.ToString() != trial.Address || c.RemoteIpAddress is not { } peer || !WebNetwork.IsPrivateIPv4(peer))
                    return Results.BadRequest(new { error = "请从内网打开指定网卡的验证链接" });
                trial.Received = true;
                return Results.Ok(new { ok = true });
            }
        });
    }
}
