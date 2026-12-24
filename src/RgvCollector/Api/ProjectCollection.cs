using System.Text.Json;
using Microsoft.Data.Sqlite;
using RgvCollector.Config;
using RgvCollector.Data;
using RgvCollector.Devices;
using RgvCollector.Plc;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;
using RgvCollector.Tcp;

namespace RgvCollector.Api;

// 编辑态只访问文件，不创建连接、后台任务或报文数据库。
internal sealed class ProjectSettings(string id, AppPaths paths, ConfigStore config, ILoggerFactory logs)
{
    public string Id => id;
    public AppPaths Paths => paths;
    public ConfigStore Config => config;
    public ProtocolStore Protocols { get; } = new(paths, logs.CreateLogger<ProtocolStore>());
    public TemplateDraftStore Templates { get; } = new(paths, logs.CreateLogger<TemplateDraftStore>());
    public string Applied => Path.Combine(Paths.ConfigDir, "plc.json");
    public string Draft => Path.Combine(Paths.ConfigDir, "plc.saved.json");
    public string Saved => File.Exists(Draft) ? Draft : Applied;
}

// 每次切换重建采集上下文，旧连接、合并队列和采样缓存均不跨项目复用。
internal sealed class CollectionRun
{
    public ProjectSettings Project { get; }
    public string Token { get; private set; } = Guid.NewGuid().ToString("N");
    public string Version { get; private set; }
    public PlcMonitor Plc { get; }
    public RealtimeHub Hub { get; }
    public FrameRepository Repo { get; }
    public RawFileService Raw { get; }
    public DeviceManager Devices { get; }
    public ConnectionMonitor Connections { get; } = new();
    public RfidFleet Rfid { get; } = new();
    public AssistantService Assistant { get; }
    public AssistantCommandsStore Commands { get; }
    private readonly CancellationTokenSource _end = new();
    public CancellationToken Ending => _end.Token;
    private readonly HashSet<Task> _clients = [];
    private bool _closed;

    public CollectionRun(ProjectSettings project, RuntimeInfo info, IEnumerable<IDeviceProtocol> drivers, ILoggerFactory logs)
    {
        Project = project;
        var paths = project.Paths;
        var config = project.Config;
        var protocols = project.Protocols;
        Version = PlcMonitor.VersionOf(File.Exists(project.Applied) ? File.ReadAllText(project.Applied) : "");
        Hub = new(logs.CreateLogger<RealtimeHub>());
        Raw = new(config, logs.CreateLogger<RawFileService>());
        Plc = new(paths, config, Hub, drivers, logs.CreateLogger<PlcMonitor>());
        Commands = new(paths, logs.CreateLogger<AssistantCommandsStore>());
        Repo = new(paths, config, logs.CreateLogger<FrameRepository>());
        Devices = new(config, protocols, Repo, Raw, Hub, Plc, logs.CreateLogger<DeviceManager>());
        Assistant = new(config, protocols, Repo, Raw, Hub, logs.CreateLogger<AssistantService>());
    }

    public void Applied(string version)
    {
        Version = version;
        Token = Guid.NewGuid().ToString("N");
    }

    public bool Attach(Func<CancellationToken, Task> process)
    {
        lock (_clients)
        {
            if (_closed) return false;
            var task = Task.Run(() => process(Ending));
            _clients.Add(task);
            _ = task.ContinueWith(t => { lock (_clients) _clients.Remove(t); }, TaskScheduler.Default);
            return true;
        }
    }

    public async Task StartAsync()
    {
        await Hub.StartAsync(default);
        await Raw.StartAsync(default);
        await Plc.StartAsync(default);
    }

    public async Task StopAsync()
    {
        Task[] clients;
        lock (_clients) { _closed = true; clients = _clients.ToArray(); }
        _end.Cancel();
        foreach (var session in Assistant.GetState().Sessions) Assistant.Disconnect(session.SessionId);
        await Plc.StopAsync(default);
        await Task.WhenAll(clients).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        await Raw.StopAsync(default);
        await Hub.StopAsync(default);
        Raw.Dispose();
        Hub.Dispose();
        Repo.Dispose();
    }
}

internal sealed record CollectionChange(string ProjectId, string Version, string ExpectedRun);
internal sealed class ProjectRequest
{
    public CollectionRun Run { get; set; } = null!;
    public ProjectSettings Edit { get; set; } = null!;
    public bool Scoped { get; set; }
}

internal sealed class ProjectCollection(AppPaths root, ConfigStore platform, RuntimeInfo info,
    IEnumerable<IDeviceProtocol> drivers, ILoggerFactory logs) : IHostedService
{
    public const string Legacy = "legacy";
    private string Selection => Path.Combine(root.ConfigDir, "collection.json");
    private readonly Dictionary<string, ProjectSettings> _projects = [];
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly HashSet<Task> _reads = [];
    private volatile CollectionRun _active = null!;
    public CollectionRun Active => _active;

    private string Name(string id)
    {
        if (id == Legacy) return "原有配置";
        if (Guid.TryParseExact(id, "N", out var key) && key.ToString("N") == id)
        {
            using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
                DataSource = Path.Combine(root.DataDir, "twin.db"), Mode = SqliteOpenMode.ReadOnly
            }.ToString());
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = "SELECT name FROM projects WHERE id=$id";
            cmd.Parameters.AddWithValue("$id", id);
            if (cmd.ExecuteScalar() is string name) return name;
        }
        throw new InvalidDataException("项目不存在或已删除，请刷新项目列表。");
    }

    private ProjectSettings Settings(string id)
    {
        if (_projects.TryGetValue(id, out var value)) return value;
        var paths = id == Legacy ? root : new AppPaths(Path.Combine(root.DataDir, "projects", id));
        Directory.CreateDirectory(paths.ConfigDir);
        var config = id == Legacy ? platform : new ConfigStore(paths, platform);
        return _projects[id] = new(id, paths, config, logs);
    }

    public async Task StartAsync(CancellationToken ct)
    {
        var id = File.Exists(Selection) ? JsonSerializer.Deserialize<string>(File.ReadAllText(Selection)) ?? "" : Legacy;
        Name(id);
        _active = new(Settings(id), info, drivers, logs);
        await _active.StartAsync();
    }

    public async Task StopAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try { await Active.StopAsync(); }
        finally { _gate.Release(); }
    }

    public object Status() => new { projectId = Active.Project.Id, name = Name(Active.Project.Id),
        run = Active.Token, version = Active.Version, enabled = Active.Plc.Enabled,
        sources = Active.Plc.Devices.Count(), error = Active.Plc.ConfigError };

    // 项目删除、配置写入和手动切换共用同一把锁，版本校验至提交之间不受另一窗口干扰。
    public async Task Route(HttpContext context, RequestDelegate next)
    {
        var http = context.Request;
        var path = http.Path;
        if (!path.StartsWithSegments("/api") || path.StartsWithSegments("/api/system") ||
            path.StartsWithSegments("/api/xpico") || path.StartsWithSegments("/api/payload-plugins") ||
            path.StartsWithSegments("/api/twin") && !HttpMethods.IsDelete(http.Method))
        {
            await next(context);
            return;
        }
        // 停车请求独立校验任务和连接，不排在配置写入、批量操作或下载后面。
        if (path == "/api/rfid/stop" && HttpMethods.IsPost(http.Method))
        {
            await next(context);
            return;
        }
        var scope = context.RequestServices.GetRequiredService<ProjectRequest>();
        TaskCompletionSource? read = null;
        await _gate.WaitAsync(context.RequestAborted);
        try
        {
            scope.Run = Active;
            scope.Edit = Active.Project;
            var expected = http.Headers["X-Rgv-Run"].ToString();
            if ((expected.Length > 0 || path.StartsWithSegments("/api/rfid")) && expected != Active.Token)
            {
                context.Response.StatusCode = 409;
                await context.Response.WriteAsJsonAsync(new { error = "后台采集项目已变化，请刷新后重试。" });
                return;
            }
            if (http.Query.TryGetValue("project", out var ids))
            {
                var id = ids.ToString();
                try
                {
                    Name(id);
                    // 只允许明确支持离线编辑的接口跨项目。其他接口不可回落到运行项目。
                    var editable = path.StartsWithSegments("/api/protocols") || path.StartsWithSegments("/api/template-drafts")
                        || path == "/api/parse" || path == "/api/plc/config" || path == "/api/plc/preview"
                        || path == "/api/devices" && HttpMethods.IsGet(http.Method);
                    if (id != Active.Project.Id && !editable)
                    {
                        context.Response.StatusCode = 409;
                        await context.Response.WriteAsJsonAsync(new { error = "该数据属于当前后台采集项目，请核对项目。" });
                        return;
                    }
                    scope.Edit = Settings(id);
                    scope.Scoped = true;
                }
                catch (InvalidDataException ex)
                {
                    context.Response.StatusCode = 404;
                    await context.Response.WriteAsJsonAsync(new { error = ex.Message });
                    return;
                }
            }
            context.Response.Headers.CacheControl = "no-store";
            // 允许多个页面同时读取。仅切换任务时等待在途读取完成，避免提前释放旧数据库。
            if (HttpMethods.IsGet(http.Method) && path != "/api/collection")
            {
                read = new(TaskCreationOptions.RunContinuationsAsynchronously);
                lock (_reads) _reads.Add(read.Task);
                _gate.Release();
            }
            await next(context);
        }
        finally
        {
            if (read == null) _gate.Release();
            else
            {
                lock (_reads) _reads.Remove(read.Task);
                read.SetResult();
            }
        }
    }

    private static void WriteAtomic(string path, string content)
    {
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try { File.WriteAllText(temp, content); File.Move(temp, path, true); }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    public async Task<IResult> Activate(CollectionChange change)
    {
        if (change.ExpectedRun != Active.Token) return Results.Conflict(new { error = "采集任务已变化，请核对后重新确认。" });
        var prior = Active;
        CollectionRun? next = null;
        PlcMonitor.Edit edit;
        try
        {
            Name(change.ProjectId);
            var target = Settings(change.ProjectId);
            if (!File.Exists(target.Saved)) return Results.BadRequest(new { error = "请先保存目标项目的通讯配置。" });
            edit = PlcMonitor.ReadFile(target.Saved);
            if (edit.Version != change.Version) return Results.Conflict(new { error = "目标配置已变化，请重新载入。" });
            prior.Plc.CheckConfig(edit.Config);
            if (edit.Config.Enabled && !edit.Config.Sources.Any(s => s.Enabled))
                return Results.BadRequest(new { error = "已勾选 PLC 采集，请至少启用一台设备或关闭 PLC 采集。" });
            var text = File.ReadAllText(target.Saved);
            if (PlcMonitor.VersionOf(text) != edit.Version) return Results.Conflict(new { error = "配置已变化。" });
            if (target != prior.Project)
            {
                Task[] reads;
                lock (_reads) reads = _reads.ToArray();
                try { await Task.WhenAll(reads).WaitAsync(TimeSpan.FromSeconds(5)); }
                catch (TimeoutException) { return Results.Conflict(new { error = "仍有文件下载或查询未完成，本次未切换。" }); }
                next = new(target, info, drivers, logs);
                WriteAtomic(target.Applied, text);
                WriteAtomic(Selection, JsonSerializer.Serialize(target.Id));
            }
            else WriteAtomic(target.Applied, text);
        }
        catch (Exception ex)
        {
            if (next != null) await next.StopAsync();
            return Results.BadRequest(new { error = "目标配置未应用，原采集保持不变。" + ex.Message });
        }
        if (next == null)
        {
            await prior.Plc.ApplySavedAsync(edit.Config);
            prior.Applied(edit.Version);
        }
        else
        {
            await prior.StopAsync();
            next.Applied(edit.Version);
            await next.StartAsync();
            _active = next;
        }
        return Results.Ok(Status());
    }
}
