using System.Net;
using System.Text.Json;
using RgvCollector.Config;
using RgvCollector.SystemInfo;

namespace RgvCollector.Api;

internal static class UpdateCenterApi
{
    private sealed record UpgradeHistoryItem(string Id, string From, string To, string Kind,
        string Mode, string Started, string State, string Step, string Message, string? Finished, string? Notes);

    // 仅发布入口。身份认证、文件和控制操作都由独立 HTTPS 站点处理。
    internal static void MapUpdateCenter(this WebApplication app, AppPaths paths)
    {
        app.MapGet("/api/system/update-center/setup-info", (HttpContext ctx, ConfigStore configStore) =>
            Results.Ok(UpdateCenterSetupPackage.BuildInfo(ctx, paths, configStore)));

        app.MapGet("/api/system/update-center/laptop-cert-tool", (HttpContext ctx) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.File(UpdateCenterSetupPackage.BuildLaptopCertZip(), "application/zip", "RGV-client-cert-tool.zip");
        });

        app.MapPost("/api/system/update-center/setup-script", async (HttpContext ctx, ConfigStore configStore) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            if (ctx.Request.ContentLength is > 16384) return Results.BadRequest(new { error = "请求内容过大。" });
            UpdateCenterSetupRequest? body;
            try { body = await JsonSerializer.DeserializeAsync<UpdateCenterSetupRequest>(ctx.Request.Body, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }, ctx.RequestAborted); }
            catch (JsonException) { return Results.BadRequest(new { error = "请求格式无效。" }); }
            if (!UpdateCenterSetupPackage.TryValidateRequest(body, configStore, out var error))
                return Results.BadRequest(new { error });
            return Results.File(UpdateCenterSetupPackage.BuildServerSetupZip(body!), "application/zip", "RGV-one-click-setup.zip");
        });

        app.MapGet("/api/system/update-center/history", (HttpContext ctx) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            var updates = Path.Combine(paths.Home, ".rgv-updates");
            var center = Path.Combine(updates, "center");
            var file = Path.Combine(center, "history.json");
            try
            {
                if (!Directory.Exists(center)) return Results.Ok(Array.Empty<UpgradeHistoryItem>());
                if (IsReparsePoint(updates) || IsReparsePoint(center) || !File.Exists(file))
                    return Results.Ok(Array.Empty<UpgradeHistoryItem>());
                if (IsReparsePoint(file) || new FileInfo(file).Length > 262144)
                    return Results.Problem("升级记录暂不可用。", statusCode: StatusCodes.Status503ServiceUnavailable);

                using var history = JsonDocument.Parse(File.ReadAllBytes(file), new JsonDocumentOptions { MaxDepth = 12 });
                if (history.RootElement.ValueKind != JsonValueKind.Array)
                    return Results.Problem("升级记录暂不可用。", statusCode: StatusCodes.Status503ServiceUnavailable);
                var records = history.RootElement.EnumerateArray()
                    .Select(ReadHistoryItem)
                    .Where(item => item is not null)
                    .Take(5)
                    .ToArray();
                return Results.Ok(records);
            }
            catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException or System.Security.SecurityException)
            {
                app.Logger.LogWarning("无法读取远程升级记录。");
                return Results.Problem("升级记录暂不可用。", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        });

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

    private static bool IsReparsePoint(string path) =>
        (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;

    private static UpgradeHistoryItem? ReadHistoryItem(JsonElement item)
    {
        var id = ReadText(item, "id", 80);
        var from = ReadText(item, "from", 32);
        var to = ReadText(item, "to", 32);
        var started = ReadText(item, "started", 64);
        if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(from) ||
            string.IsNullOrWhiteSpace(to) || string.IsNullOrWhiteSpace(started)) return null;
        return new UpgradeHistoryItem(id, from, to, ReadText(item, "kind", 80),
            ReadText(item, "mode", 80), started, ReadText(item, "state", 32),
            ReadText(item, "step", 32), ReadText(item, "message", 500),
            ReadText(item, "finished", 64), ReadText(item, "notes", 1000));
    }

    private static string ReadText(JsonElement item, string name, int limit)
    {
        if (item.ValueKind != JsonValueKind.Object) return "";
        foreach (var property in item.EnumerateObject())
            if (property.Name.Equals(name, StringComparison.OrdinalIgnoreCase) && property.Value.ValueKind == JsonValueKind.String)
            {
                var value = property.Value.GetString()?.Trim() ?? "";
                return value.Length > limit ? value[..limit] : value;
            }
        return "";
    }
}
