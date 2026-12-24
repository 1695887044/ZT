using System.Security.Cryptography;
using System.Text.Json;
using Rgv.Offline;
using static Rgv.Offline.Package;

namespace Rgv.UpdateCenter;

internal sealed record Operator(string Name, string Address);
internal sealed class JobException(int status, string message) : Exception(message)
{
    public int Code => status;
}
internal sealed record Change(string Id, string Action, string From, string To, string Kind, string Mode,
    Operator Actor, DateTimeOffset Started, string State, string Step, string Message, DateTimeOffset? Finished = null);
internal sealed record PreviewTicket(Operator Actor, string Token, string Action, Plan Plan, string? File, DateTimeOffset Expires);
internal sealed record TargetInfo(string? Version, string? Core, string? Mode, bool Recovery, bool CanStart, string? Error);

// 单台部署一条队列。仅保存最近的操作摘要，详细日志和备份由共享升级器保管。
internal sealed class UpdateJobs : BackgroundService
{
    private readonly string root, store, journal;
    private readonly CenterOptions config;
    private readonly bool service;
    private readonly ILogger<UpdateJobs> logger;
    private readonly object gate = new();
    private readonly Update engine;
    private readonly FileStream owner;
    private readonly List<Change> history;
    private readonly string signer;
    private Task? work;
    private PreviewTicket? ticket;
    private bool receiving, closing;
    private TargetInfo? target;
    private DateTimeOffset checkedAt;
    private readonly SemaphoreSlim probe = new(1,1);
    private string? journalError;
    private bool Busy => receiving || work is { IsCompleted:false };
    private static DateTimeOffset Now => DateTimeOffset.UtcNow;

    public UpdateJobs(string root, CenterOptions config, bool service, ILogger<UpdateJobs> logger)
    {
        this.root = root;
        this.config = config;
        this.service = service;
        this.logger = logger;
        using var key = PublicKey();
        signer = Hash(key.ExportSubjectPublicKeyInfo()).ToLowerInvariant();
        engine = new Update(root, line=>logger.LogInformation("{Upgrade}",line), h=>config.CheckTarget(h,service), Report);
        store = Path.Combine(root,".rgv-updates","center");
        Directory.CreateDirectory(store);
        Require(!File.GetAttributes(store).HasFlag(FileAttributes.ReparsePoint),"升级暂存目录不能重定向。");
        owner = File.Open(Path.Combine(store,"center.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
        journal = Path.Combine(store,"history.json");
        history = File.Exists(journal) ? JsonSerializer.Deserialize<List<Change>>(File.ReadAllBytes(journal),Json)
            ?? throw new InvalidDataException("升级记录无效。") : [];
        if (history.FirstOrDefault() is { State:"running" } last)
        {
            history[0] = last with { State="interrupted", Finished=Now, Message=engine.NeedsRecovery ?
                "检测到未完成的切换，请执行中断恢复。" : "升级中心在执行期间退出，请核对当前版本、采集状态和本机日志。" };
            Persist();
        }
        foreach (var file in Directory.EnumerateFiles(store,"*.rgvupdate"))
            if (Guid.TryParseExact(Path.GetFileNameWithoutExtension(file),"N",out _)) Discard(file);
    }
    private void Persist()
    {
        var temp = journal + ".new";
        using (var output = new FileStream(temp,FileMode.Create,FileAccess.Write,FileShare.None))
        {
            JsonSerializer.Serialize(output,history,Json);
            output.Flush(true);
        }
        File.Move(temp,journal,true);
        journalError = null;
    }
    private void SaveProgress()
    {
        // 不因进度记录异常打断文件切换或失败回退。
        try { Persist(); }
        catch (Exception e)
        {
            logger.LogError(e,"无法保存升级摘要");
            journalError = "升级记录写入异常，请核对磁盘及 .rgv-updates 中的本机记录。";
        }
    }
    private void Report(UpdateStep step)
    {
        lock (gate)
        {
            history[0] = history[0] with { Step = step.ToString() };
            SaveProgress();
        }
    }
    private void Discard(string? file)
    {
        if (file == null) return;
        try { File.Delete(file); }
        catch (Exception e) { logger.LogWarning(e,"暂存包清理失败"); }
    }
    private void Expire()
    {
        if (ticket != null && ticket.Expires <= Now) { Discard(ticket.File); ticket = null; }
    }
    private void Idle()
    {
        if (closing || Busy) throw new JobException(409,"升级中心正忙，请稍后刷新状态。");
        Expire();
    }
    private PreviewTicket Find(Operator actor, string token)
    {
        Idle();
        if (ticket == null || ticket.Actor != actor || ticket.Token != token)
            throw new JobException(409,"确认信息已失效或与操作人不符，请重新预检。");
        return ticket;
    }
    private static object View(PreviewTicket t) => new { t.Token, t.Action, t.Expires, t.Plan.From, t.Plan.To,
        t.Plan.Kind, t.Plan.Mode, t.Plan.Notes, t.Plan.BackupBytes, t.Plan.Hot,
        maintenance = !t.Plan.Hot && t.Plan.Mode != "已停机" };
    private TargetInfo Inspect()
    {
        string? version = null, core = null, mode = null;
        var recovery = engine.NeedsRecovery;
        try
        {
            using var host = new Collector(root);
            config.CheckTarget(host,service);
            mode = host.Mode;
            if (recovery) return new(null,null,mode,true,false,null);
            var m = Verify(ReadStamp(root));
            version = m.Version;
            core = CoreVersion(root);
            Require(m.Core == core,"当前程序与发行记录不匹配。");
            return new(version,core,mode,false,service && !host.Running,null);
        }
        catch (Exception e) { return new(version,core,mode,recovery,false,Summary(e)); }
    }
    private int? PlatformPort()
    {
        try
        {
            using var cfg = JsonDocument.Parse(File.ReadAllText(Path.Combine(root,"config","service.json")));
            var web = cfg.RootElement.GetProperty("web");
            var ip = web.GetProperty("listenAddress").GetString();
            var port = web.GetProperty("port").GetInt32();
            bool available = ip == config.ListenAddress || ip is "0.0.0.0" or "*" or "+" ||
                web.TryGetProperty("allowLan",out var lan) && lan.GetBoolean();
            return available && port is > 0 and <= 65535 && port != config.Port ? port : null;
        }
        catch { return null; }
    }
    public async Task<object> Status(Operator actor)
    {
        if (await probe.WaitAsync(0))
        {
            try
            {
                bool refresh;
                lock (gate) refresh = !Busy && (target == null || Now-checkedAt > TimeSpan.FromSeconds(5));
                if (refresh)
                {
                    var info = await Task.Run(Inspect);
                    lock (gate) { if (!Busy) { target = info; checkedAt = Now; } }
                }
            }
            finally { probe.Release(); }
        }
        lock (gate)
        {
            Expire();
            return new { actor, platformPort = PlatformPort(), machine = Environment.MachineName, config.CollectorService, target, signer,
                maxBytes = MaxPackageBytes, busy = Busy, receiving, journalError,
                preview = ticket?.Actor == actor ? View(ticket) : null, reserved = ticket != null && ticket.Actor != actor,
                history = history.ToArray() };
        }
    }
    public async Task<object> Preview(Operator actor,string action,Stream? input,long length,CancellationToken aborted)
    {
        lock (gate)
        {
            Idle();
            if (ticket != null) throw new JobException(409,"有待确认的操作，请取消预检或等待其到期。");
            receiving = true;
        }
        string? file = null;
        try
        {
            if (input != null)
            {
                Require(new DriveInfo(Path.GetPathRoot(root)!).AvailableFreeSpace > length + 64L*1024*1024,"暂存空间不足。");
                file = Path.Combine(store,Guid.NewGuid().ToString("N") + ".rgvupdate");
                using var limit = CancellationTokenSource.CreateLinkedTokenSource(aborted);
                limit.CancelAfter(TimeSpan.FromMinutes(15));
                await using var output = new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,FileOptions.Asynchronous);
                await input.CopyToAsync(output,81920,limit.Token);
                Require(output.Length == length,"文件上传不完整，请重新选择升级包。");
                output.Flush(true);
            }
            var plan = await Task.Run(()=>action switch
            {
                "upload" or "rollback" => engine.Preview(file,verifyContents:true),
                "recover" or "start" => engine.MaintenancePreview(action == "recover"),
                _ => throw new JobException(400,"不支持的操作。")
            }, aborted);
            lock (gate)
            {
                aborted.ThrowIfCancellationRequested();
                if (closing) throw new JobException(503,"升级中心正在退出。");
                ticket = new(actor,Convert.ToHexString(RandomNumberGenerator.GetBytes(32)),action,plan,file,Now.AddMinutes(10));
                file = null;
                return View(ticket);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex,"预检失败 {Actor} {Action}",actor,action);
            throw;
        }
        finally { Discard(file); lock (gate) receiving = false; }
    }
    public IResult Cancel(Operator actor,string token)
    {
        lock (gate)
        {
            Discard(Find(actor,token).File);
            ticket = null;
            return Results.Ok(new { cancelled = true });
        }
    }
    public IResult Confirm(Operator actor,string token,bool maintenance)
    {
        lock (gate)
        {
            var t = Find(actor,token);
            var plan = t.Plan;
            if (!plan.Hot && plan.Mode != "已停机" && !maintenance)
                throw new JobException(409,"请确认已安排维护时间，采集会暂时中断。");
            var job = new Change(Guid.NewGuid().ToString("N"),t.Action,plan.From,plan.To,plan.Kind,plan.Mode,actor,Now,"running","Verify","");
            history.Insert(0,job);
            if (history.Count > 30) history.RemoveAt(history.Count-1);
            try { Persist(); } catch { history.RemoveAt(0); throw; }
            ticket = null;
            // 任务一旦受理就与浏览器连接解耦。事务仍使用桌面升级器同一把 update.lock。
            work = Task.Run(()=>Execute(t,job));
            return Results.Json(new { job.Id },statusCode:202);
        }
    }
    private void Execute(PreviewTicket t, Change job)
    {
        var result = job with { State="succeeded", Message=t.Plan.Mode == "已停机" && t.Action != "start" ?
            "已校验程序，采集仍停机。" : "操作完成，运行检查通过。" };
        try
        {
            if (t.Action is "start" or "recover") engine.Maintain(t.Plan,t.Action=="recover");
            else engine.Apply(t.File,t.Plan);
        }
        catch (Exception e)
        {
            logger.LogError(e,"升级任务 {Id} 未完成",job.Id);
            result = job with { State="failed", Message=Summary(e) };
        }
        finally
        {
            Discard(t.File);
            lock (gate)
            {
                history[0] = result with { Finished=Now, Step=history[0].Step };
                SaveProgress();
                target = null;
            }
        }
    }
    public static string Summary(Exception e) => e switch
    {
        JobException => e.Message,
        InvalidDataException or InvalidOperationException when e.Message.Any(c=>c is >= '\u4e00' and <= '\u9fff') => e.Message.Split(['\\','/'])[0][..Math.Min(180,e.Message.Split(['\\','/'])[0].Length)],
        UnauthorizedAccessException => "服务账户权限不足，请核对目录及服务管理权限。",
        IOException => "文件占用、读写失败或连接中断，请检查磁盘、升级锁和本机日志。",
        OperationCanceledException => "请求超时或已取消，请重新预检。",
        _ => "操作未完成，请核对签名包、部署配置及本机日志。"
    };
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(20));
        while (await timer.WaitForNextTickAsync(stoppingToken)) lock (gate) Expire();
    }
    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        Task? running;
        lock (gate)
        {
            closing = true;
            running = work;
            Discard(ticket?.File);
            ticket = null;
        }
        if (running != null) await running.WaitAsync(cancellationToken);
        await base.StopAsync(cancellationToken);
    }
    public override void Dispose() { owner.Dispose(); base.Dispose(); }
}
