using System.Text.Json;
using System.Text.RegularExpressions;
using static Rgv.Offline.Package;

namespace Rgv.Offline;

internal sealed record Plan(string From, string To, string Kind, string Mode, string Notes, string Identity,
    string CurrentHash, bool Hot, bool Rollback, string? Source, long BackupBytes)
{
    public override string ToString() => $"{From} → {To}    {Kind}    {Mode}\n{Notes}\n" +
        (Hot ? "仅切换网页，采集进程保持运行。" : Mode == "已停机" ? "程序已停止，更新后保持停机。请启动后核对运行。" : "将暂时中断采集，完成后自动启动并检查。") +
        $"\n预计备份至少 {BackupBytes / 1048576.0:F1} MiB。";
}

internal enum UpdateStep { Verify, Stop, Backup, Migrate, Switch, Start, Check, Restore }

internal sealed class Update
{
    private readonly string root, store;
    private readonly Action<string> log;
    private readonly Action<Collector>? validateTarget;
    private readonly Action<UpdateStep>? progress;
    private const string Journal = "operation.json";
    private static string At(string path, string name) => Path.Combine(path,name);
    private static void Plain(string path)
    {
        FileSystemInfo item = Directory.Exists(path) ? new DirectoryInfo(path) : new FileInfo(path);
        Require(item.LinkTarget == null && (!item.Exists || !item.Attributes.HasFlag(FileAttributes.ReparsePoint)),"升级目录不能使用链接或重定向，"+path);
    }
    public Update(string home, Action<string> report, Action<Collector>? validateTarget = null, Action<UpdateStep>? progress = null)
    {
        root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(home));
        store = At(root,".rgv-updates");
        log = report;
        this.validateTarget = validateTarget;
        this.progress = progress;
        Require(!root.StartsWith(@"\\") && root != Path.GetPathRoot(root), "请选择本机程序目录。");
        foreach (var path in new[] { root, store, At(root,Exe), At(root,Web), At(root,Stamp), At(root,"config"), At(root,"config/service.json") }) Plain(path);
        Require(File.Exists(At(root,"config/service.json")), "请选择包含 config/service.json 的部署目录。");
    }
    private static IEnumerable<(string Path,long Size)> Tree(string path)
    {
        Plain(path);
        if (!Directory.Exists(path)) yield break;
        foreach (var item in Directory.EnumerateFileSystemEntries(path))
        {
            Plain(item);
            if (Directory.Exists(item)) { foreach (var child in Tree(item)) yield return child; }
            else yield return (item,new FileInfo(item).Length);
        }
    }
    private static void CopyTree(string path,string to)
    {
        if (!Directory.Exists(path)) return;
        Directory.CreateDirectory(to);
        foreach (var f in Tree(path))
        {
            var target = At(to,Path.GetRelativePath(path,f.Path));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(f.Path,target);
        }
    }
    private static string Identity(string dir)
    {
        var core = CoreVersion(dir);
        if (!File.Exists(At(dir,Stamp))) return "legacy-"+HashFile(At(dir,Exe))+"-"+HashFile(At(dir,Package.Index));
        var receipt = ReadStamp(dir);
        var m = Verify(receipt);
        Require(core == m.Core,"程序版本与本机发行记录不匹配。");
        return Hash(receipt.Content);
    }
    public string Current => VersionOf(root);
    private static string VersionOf(string dir) => File.Exists(At(dir,Stamp)) ? Verify(ReadStamp(dir)).Version : CoreVersion(dir);
    private IEnumerable<string> Jobs() => !Directory.Exists(store) ? [] : Directory.EnumerateDirectories(store)
        .Where(d => Regex.IsMatch(Path.GetFileName(d),@"\A[0-9]{17}-[a-f0-9]{8}\z")).OrderDescending(StringComparer.Ordinal);
    private static Plan Record(string job) => JsonSerializer.Deserialize<Plan>(File.ReadAllBytes(At(job,Journal)),Json)!;
    public string History() => string.Join(Environment.NewLine, Jobs().Where(j=>File.Exists(At(j,"log.txt"))).Take(30).Select(j=>File.ReadAllText(At(j,"log.txt"))));
    private string? Pending => Jobs().FirstOrDefault(j => File.Exists(At(j,"pending")));
    public bool NeedsRecovery => Pending != null;
    private static string[] DataRoots(Collector host, string dir)
    {
        var roots = new List<string> { At(dir,"config"),At(dir,"data"),At(dir,"payloads") };
        if (host.OtherRaw is { } raw && Directory.Exists(raw))
        {
            Require(!raw.StartsWith(@"\\"),"请先单独备份网络存储的报文目录并核对配置。");
            Require(!dir.StartsWith(raw+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase) && !Collector.Same(raw,dir),"报文目录不能包含部署目录。");
            if (!roots.Any(d => raw.StartsWith(d+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))) roots.Add(raw);
        }
        return roots.ToArray();
    }
    private Plan Inspect(string? path, Collector host, bool verifyContents = false)
    {
        validateTarget?.Invoke(host);
        Require(!NeedsRecovery,"检测到上次未完成的切换，请先执行中断恢复。");
        var from = Current;
        var currentHash = Identity(root);
        if (validateTarget != null)
        {
            Require(!currentHash.StartsWith("legacy-"), "旧版首次迁移请使用部署电脑上的离线升级工具。");
            CheckTree(root, Verify(ReadStamp(root)));
        }
        string to, kind, notes, identity;
        string? source = null;
        bool hot;
        long targetBytes;
        if (path == null)
        {
            var last = Jobs().FirstOrDefault(d=>File.Exists(At(d,"done"))) ?? throw new InvalidOperationException("尚无可回退的升级记录。");
            Plain(last);
            var record = Record(last);
            Require(record.Identity == currentHash,"当前程序与最近一次变更记录不符。");
            source = At(last,"before");
            Plain(source);
            identity = Identity(source);
            Require(validateTarget == null || !identity.StartsWith("legacy-"), "未签名的旧版本只能在部署电脑上回退。");
            Require(identity == record.CurrentHash,"备份校验失败。");
            if (File.Exists(At(source,Stamp))) CheckTree(source,Verify(ReadStamp(source)));
            to = VersionOf(source);
            kind = "程序回退";
            hot = record.Hot;
            Require(!identity.StartsWith("legacy-") || host.Mode != "免安装", "回退到旧免安装版前，请先在控制台按 Ctrl+C 正常停机。");
            notes = "仅切换程序，保留当前项目、数据库与配置。" + (identity.StartsWith("legacy-") ? "旧版可能直接执行 payloads 中的独立脚本，请先确认其来源。" : "");
            targetBytes = Tree(source).Sum(f=>f.Size);
        }
        else
        {
            var (receipt,m) = Read(path, verifyContents: verifyContents);
            Require(Parse(m.Version) > Parse(from),"更新版本必须高于当前版本。需要降级请用版本回退。");
            Require(m.BaseHash == null || m.BaseHash == currentHash,"基线版本不匹配，请改用对应的增量包或完整包。");
            if (m.BaseHash != null && validateTarget == null) CheckTree(root,Verify(ReadStamp(root)));
            hot = m.Kind == "web";
            if (hot) Require(m.Core == CoreVersion(root) && Matches(At(root,Exe),m.Files.Single(f=>f.Path == Exe)),"网页更新要求相同的后端。");
            to = m.Version;
            kind = m.Kind switch { "web" => "网页更新", "delta" => "增量更新", _ => "完整更新" };
            notes = m.Notes;
            identity = Hash(receipt.Content);
            targetBytes = m.Files.Sum(f=>f.Size);
        }
        long bytes = new FileInfo(At(root,Exe)).Length + Tree(At(root,Web)).Sum(f=>f.Size);
        if (!hot) bytes += DataRoots(host,root).Sum(p=>Tree(p).Sum(f=>f.Size));
        Require(new DriveInfo(Path.GetPathRoot(root)!).AvailableFreeSpace > bytes + targetBytes + 64L*1024*1024,"磁盘空间不足，请为程序、数据备份和暂存文件留出空间。");
        return new(from,to,kind,host.Mode,notes,identity,currentHash,hot,path==null,source,bytes);
    }
    public Plan Preview(string? path, bool verifyContents = false)
    {
        using var host = new Collector(root);
        return Inspect(path,host,verifyContents);
    }
    private static void CopyProgram(string source,string target)
    {
        Directory.CreateDirectory(target);
        File.Copy(At(source,Exe),At(target,Exe));
        if (File.Exists(At(source,Stamp))) File.Copy(At(source,Stamp),At(target,Stamp));
        CopyTree(At(source,Web),At(target,Web));
    }
    private FileStream Lock()
    {
        Directory.CreateDirectory(store);
        Plain(At(store,"update.lock"));
        return File.Open(At(store,"update.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
    }
    private static void Mark(string job,string name,string text="")
    {
        using var file = File.Open(At(job,name),FileMode.CreateNew,FileAccess.Write,FileShare.None);
        file.Write(System.Text.Encoding.UTF8.GetBytes(text));
        file.Flush(true);
    }
    private void Publish(string stage, string job, bool hot)
    {
        if (hot)
        {
            // 先发布带内容哈希的资源，最后原子交换入口。已打开的页面可继续加载旧资源。
            foreach (var f in Tree(At(stage,Web)))
            {
                var relative = Path.GetRelativePath(stage,f.Path);
                var target = At(root,relative);
                if (Collector.Same(target,At(root,Package.Index))) continue;
                if (File.Exists(target) && HashFile(target) == HashFile(f.Path)) continue;
                Require(!File.Exists(target) || relative.StartsWith("wwwroot"+Path.DirectorySeparatorChar+"licenses"+Path.DirectorySeparatorChar,StringComparison.Ordinal),
                    "网页资源同名但内容不同，需完整更新。" + relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                File.Move(f.Path,target,true);
            }
            File.Move(At(stage,Package.Index),At(root,Package.Index),true);
        }
        else
        {
            File.Move(At(stage,Exe),At(root,Exe),true);
            Directory.Move(At(root,Web),At(job,"displaced"));
            Directory.Move(At(stage,Web),At(root,Web));
        }
        if (File.Exists(At(stage,Stamp))) File.Move(At(stage,Stamp),At(root,Stamp),true);
        else File.Delete(At(root,Stamp));
    }
    private void Undo(string job,Plan plan)
    {
        var before = At(job,"before");
        Require(Identity(before) == plan.CurrentHash,"原程序备份与升级记录不匹配，请人工核对。");
        if (File.Exists(At(before,Stamp))) CheckTree(before,Verify(ReadStamp(before)));
        var temp = At(job,"restore-" + Guid.NewGuid().ToString("N"));
        CopyProgram(before,temp);
        if (!plan.Hot && Directory.Exists(At(root,Web))) Directory.Move(At(root,Web),temp+"-failed");
        if (!plan.Hot)
        {
            File.Move(At(temp,Exe),At(root,Exe),true);
            Directory.Move(At(temp,Web),At(root,Web));
            if (File.Exists(At(temp,Stamp))) File.Move(At(temp,Stamp),At(root,Stamp),true);
            else File.Delete(At(root,Stamp));
        }
        else Publish(temp,job,true);
        Require(Identity(root) == plan.CurrentHash,"恢复后校验失败。");
    }
    // 受管部署只允许从已验签的上一份程序备份恢复，保留当前客户数据。
    public Plan MaintenancePreview(bool recovery)
    {
        using var host = new Collector(root);
        return MaintenancePlan(host, recovery);
    }
    private Plan MaintenancePlan(Collector host, bool recovery)
    {
        if (validateTarget == null) throw new InvalidOperationException("需要受管部署。");
        validateTarget(host);
        if (!recovery)
        {
            Require(!NeedsRecovery && !host.Running && host.RegisteredHere, "请先核对服务状态和中断记录。");
            var hash = Identity(root);
            CheckTree(root,Verify(ReadStamp(root)));
            return new(Current,Current,"启动服务",host.Mode,"启动本机已注册的采集服务并检查运行状态。",hash,hash,false,false,null,0);
        }
        var job = Pending ?? throw new InvalidOperationException("没有中断的升级。");
        Plain(job);
        var record = Record(job);
        var committed = File.Exists(At(job,"done"));
        var source = committed ? root : At(job,"before");
        Plain(source);
        var identity = Identity(source);
        Require(identity == (committed ? record.Identity : record.CurrentHash),"恢复记录与程序不匹配。");
        CheckTree(source,Verify(ReadStamp(source)));
        Require(committed || new DriveInfo(Path.GetPathRoot(root)!).AvailableFreeSpace > Tree(source).Sum(f=>f.Size) + 64L*1024*1024, "恢复所需磁盘空间不足。");
        return new(record.To,VersionOf(source),"中断恢复",host.Mode,committed ? "已提交，检查后清除中断标志。" :
            "还原切换前的程序和网页，保留现有数据。原来已停机的服务将保持停机。",identity,record.Identity,committed,false,job,0);
    }
    public void Maintain(Plan confirmed, bool recovery)
    {
        using var mutex = Lock();
        using var host = new Collector(root);
        var plan = MaintenancePlan(host,recovery);
        Require(plan == confirmed,"恢复记录或运行状态已变化，请重新确认。");
        if (!recovery)
        {
            progress?.Invoke(UpdateStep.Start);
            host.StartRegistered();
        }
        else if (!plan.Hot)
        {
            progress?.Invoke(UpdateStep.Stop);
            host.Stop();
            progress?.Invoke(UpdateStep.Restore);
            Undo(plan.Source!,Record(plan.Source!));
            CheckTree(root,Verify(ReadStamp(root)));
            if (host.Running) { progress?.Invoke(UpdateStep.Start); host.Start(); }
        }
        if (host.Running) progress?.Invoke(UpdateStep.Check);
        host.Healthy(CoreVersion(root),HashFile(At(root,Package.Index)));
        if (recovery)
        {
            File.AppendAllText(At(plan.Source!,"log.txt"), "远程中断恢复已完成，保留现有数据。\n");
            File.Delete(At(plan.Source!,"pending"));
        }
    }
    public void Recover()
    {
        using var mutex = Lock();
        var job = Pending ?? throw new InvalidOperationException("没有中断的升级。");
        Plain(job);
        if (!File.Exists(At(job,"done")))
        {
            using var host = new Collector(root);
            Require(!host.Running,"中断恢复前请先正常停止程序或服务。");
            Undo(job,Record(job));
            File.AppendAllText(At(job,"log.txt"),"中断恢复完成，保留现有数据，请重新启动。\n");
        }
        File.Delete(At(job,"pending"));
        log("中断记录已处理。");
    }
    public void Apply(string? path, Plan confirmed)
    {
        using var mutex = Lock();
        using var host = new Collector(root);
        var plan = Inspect(path,host);
        Require(plan with { BackupBytes=confirmed.BackupBytes } == confirmed,"升级包或运行状态已变化，请重新确认。");
        var job = At(store,DateTime.Now.ToString("yyyyMMddHHmmssfff")+"-"+Guid.NewGuid().ToString("N")[..8]);
        var stage = At(job,"new");
        Directory.CreateDirectory(stage);
        void Report(string message)
        {
            var line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message;
            File.AppendAllText(At(job,"log.txt"),line+"\n");
            log(line);
        }
        var stopped = false;
        var switching = false;
        var launched = false;
        try
        {
            progress?.Invoke(UpdateStep.Verify);
            Mark(job,Journal,JsonSerializer.Serialize(plan,Json));
            Report($"{plan.Kind} {plan.From} → {plan.To}，正在校验所有文件。");
            if (plan.Rollback) CopyProgram(plan.Source!,stage);
            else Read(path!,stage,root);
            Require(Identity(stage) == plan.Identity,"待安装内容与预览不符。");
            if (File.Exists(At(stage,Stamp))) CheckTree(stage,Verify(ReadStamp(stage)));
            if (!plan.Hot)
            {
                Report("确认停机，备份配置、数据库、项目和插件。");
                progress?.Invoke(UpdateStep.Stop);
                // 在停机调用之前记录原运行状态：Stop 中途失败（如文件锁未释放）也必须由回滚分支重启原程序。
                stopped = host.Running;
                host.Stop();
                progress?.Invoke(UpdateStep.Backup);
                foreach (var data in DataRoots(host,root)) CopyTree(data,At(At(job,"snapshot"),Path.GetFileName(data)));
            }
            if (plan.Hot) progress?.Invoke(UpdateStep.Backup);
            CopyProgram(root,At(job,"before"));
            Require(Identity(At(job,"before")) == plan.CurrentHash,"备份时版本发生变化。");
            if (File.Exists(At(root,Stamp))) CheckTree(At(job,"before"),Verify(ReadStamp(root)));
            Report("备份已完成，切换程序。备份目录 " + job);
            if (!plan.Hot && !plan.Rollback)
            {
                progress?.Invoke(UpdateStep.Migrate);
                Migration.CheckAndUpgrade(root,Report);
            }
            progress?.Invoke(UpdateStep.Switch);
            Mark(job,"pending");
            switching = true;
            Publish(stage,job,plan.Hot);
            Require(Identity(root) == plan.Identity,"切换后版本不匹配。");
            if (File.Exists(At(root,Stamp))) CheckTree(root,Verify(ReadStamp(root)));
            if (stopped) { progress?.Invoke(UpdateStep.Start); launched = true; host.Start(); }
            if (host.Running) progress?.Invoke(UpdateStep.Check);
            if (host.Running) Report("检查运行版本、网页、项目库和 TCP 监听。");
            host.Healthy(CoreVersion(root), HashFile(At(root,Package.Index)));
            Mark(job,"done");
        }
        catch (Exception error)
        {
            try
            {
                progress?.Invoke(UpdateStep.Restore);
                if (launched) host.Stop();
                if (switching) Undo(job,plan);
                if (stopped) host.Start();
                if (switching) File.Delete(At(job,"pending"));
                if (stopped) host.Healthy(CoreVersion(root),HashFile(At(root,Package.Index)));
            }
            catch (Exception recovery)
            {
                throw new InvalidOperationException(error.Message + " 恢复需人工核对，" + recovery.Message + " 记录目录 " + job);
            }
            Report("操作失败，原程序已保留，"+error.Message);
            throw;
        }
        File.Delete(At(job,"pending"));
        Report(host.Running ? "变更完成，健康检查通过。" : "变更完成，已校验程序文件。仍为停机状态，请启动后检查。");
    }
}
