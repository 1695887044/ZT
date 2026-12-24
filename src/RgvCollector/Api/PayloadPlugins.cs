using System.Net;
using System.Text.Json;

namespace RgvCollector.Api;

public static class PayloadPlugins
{
    private static bool Local(HttpContext context)
    {
        var peer = context.Connection.RemoteIpAddress;
        var host = context.Request.Host.Host;
        return peer != null && IPAddress.IsLoopback(peer) &&
            (host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
             IPAddress.TryParse(host, out var ip) && IPAddress.IsLoopback(ip));
    }

    public static void MapPayloadPlugins(this WebApplication app, AppPaths paths)
    {
        var store = new PayloadStore(paths);
        var group = app.MapGroup("/api/payload-plugins");
        group.AddEndpointFilter(async (ctx, next) =>
        {
            ctx.HttpContext.Response.Headers.CacheControl = "no-store";
            ctx.HttpContext.Response.Headers.XContentTypeOptions = "nosniff";
            return await next(ctx);
        });
        group.MapGet("", () => Results.Ok(store.List().Items.Where(i => i.Enabled).Select(i => i.Plugin)));
        group.MapGet("/management", (HttpContext ctx) =>
        {
            var (items, alerts) = store.List(true);
            return Results.Ok(new { items, alerts, local = Local(ctx), store.Trust.Fingerprint, store.Trust.PlatformMajor });
        });
        group.MapPost("/management", async Task<IResult> (HttpContext ctx) =>
        {
            var request = ctx.Request;
            var origin = request.Headers.Origin.ToString();
            if (!Local(ctx) || request.Headers["X-Rgv-Plugin"] != "1" ||
                (origin.Length != 0 && !origin.Equals($"{request.Scheme}://{request.Host}", StringComparison.OrdinalIgnoreCase)))
                return Results.Json(new { error = "请在部署电脑通过本机地址管理插件。" }, statusCode: 403);
            if (!request.HasJsonContentType() || request.ContentLength is null or <= 0 or > 2200000)
                return Results.BadRequest(new { error = "请选择不超过 2 MiB 的签名包。" });
            try
            {
                var input = await request.ReadFromJsonAsync<PayloadChange>(ctx.RequestAborted);
                if (input == null) throw new InvalidDataException("请选择插件和操作。");
                return Results.Ok(store.Change(input));
            }
            catch (Exception e) when (PayloadStore.IsStorageError(e))
            {
                return Results.BadRequest(new { error = PayloadStore.Reason(e) });
            }
        });
        group.MapGet("/{file}", (string file, HttpRequest request) =>
        {
            var found = store.List().Items.FirstOrDefault(i => i.Enabled && i.Plugin.File == file)?.Plugin;
            if (found == null || (request.Query.TryGetValue("v", out var version) && version != found.Version))
                return Results.NotFound();
            return Results.Bytes(found.Bytes, "text/javascript; charset=utf-8");
        });
    }
}
