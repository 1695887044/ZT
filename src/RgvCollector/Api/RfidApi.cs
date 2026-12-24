using RgvCollector.Devices;
using RgvCollector.Protocols;
using RgvCollector.Tcp;

namespace RgvCollector.Api;

internal static class RfidApi
{
    public static void MapRfid(this WebApplication app)
    {
        app.MapGet("/api/rfid", (ProjectRequest scope, RuntimeInfo runtime, TcpServerService tcp, long? after) =>
            Results.Ok(scope.Run.Rfid.Snapshot(after ?? 0, runtime.TcpPort, tcp.Listening)));

        app.MapPost("/api/rfid", (RfidCommand command, ProjectRequest scope, HttpContext context) =>
            Execute(command, scope.Run, context));

        app.MapPost("/api/rfid/stop", (RfidCommand command, ProjectCollection projects, HttpContext context) =>
        {
            var run = projects.Active;
            if (context.Request.Headers["X-Rgv-Run"].ToString() != run.Token || run.Ending.IsCancellationRequested ||
                context.Request.Query.TryGetValue("project", out var ids) && ids.ToString() != run.Project.Id)
                return Task.FromResult(Results.Conflict(new { error = "后台采集项目已变化，请核对车辆。" }));
            if (command.Action is not ("hold" or "holdAll" or "stopRead"))
                return Task.FromResult(Results.BadRequest(new { error = "仅允许停车和停止读卡。" }));
            return Execute(command, run, context);
        });
    }

    private static async Task<IResult> Execute(RfidCommand command, CollectionRun run, HttpContext context)
    {
        try
        {
            using var token = CancellationTokenSource.CreateLinkedTokenSource(run.Ending, context.RequestAborted);
            var results = await run.Rfid.Execute(command, token.Token);
            if (command.Action != "holdAll" && !results[0].Accepted)
                return Results.Conflict(new { error = results[0].Message });
            return Results.Ok(new { results });
        }
        catch (InvalidDataException ex) { return Results.BadRequest(new { error = ex.Message }); }
    }
}
