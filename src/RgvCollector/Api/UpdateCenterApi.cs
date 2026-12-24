using System.Net;
using System.Text.Json;
using RgvCollector.SystemInfo;

namespace RgvCollector.Api;

internal static class UpdateCenterApi
{
    // 仅发布入口。身份认证、文件和控制操作都由独立 HTTPS 站点处理。
    internal static void MapUpdateCenter(this WebApplication app, AppPaths paths)
    {
        app.MapGet("/api/system/update-center", (HttpContext ctx) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            var file = Path.Combine(paths.Home,"update-center","settings.json");
            try
            {
                if (File.Exists(file) && new FileInfo(file).Length <= 65536)
                {
                    using var settings = JsonDocument.Parse(File.ReadAllText(file));
                    var data = settings.RootElement;
                    var port = data.GetProperty("port").GetInt32();
                    var address = data.GetProperty("listenAddress").GetString();
                    if (port is >= 1024 and <= 65535 && IPAddress.TryParse(address,out var ip) && ip.ToString() == address &&
                        (WebNetwork.IsPrivateIPv4(ip) || (ip.Equals(IPAddress.Loopback) && ctx.Connection.RemoteIpAddress is { } peer && IPAddress.IsLoopback(peer))))
                        return Results.Ok(new { configured=true, address, port });
                }
            }
            catch (Exception e) when (e is IOException or JsonException or KeyNotFoundException or InvalidOperationException or FormatException or UnauthorizedAccessException)
            {
                app.Logger.LogWarning("无法读取升级中心入口，请核对部署设置。");
            }
            return Results.Ok(new { configured=false });
        });
    }
}
