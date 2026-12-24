using System.Security.Cryptography;
using System.Text.Json;

namespace RgvCollector.Api;

internal sealed record PayloadChange(string Action, string? Id, string? Expected, string? Package);
internal sealed record PayloadEntry(PayloadModule Plugin, bool Enabled, string Revision, string? Previous);
internal sealed record PayloadAlert(string File, string Reason);

internal sealed class PayloadStore(AppPaths paths)
{
    private readonly string _root = Path.Combine(paths.Home, "payloads");
    private string Managed => Path.Combine(_root, "managed");
    private readonly object _gate = new();
    internal readonly PayloadTrust Trust = new();
    private sealed record State(string Current, string? Previous, bool Enabled);
    private sealed record Loaded(State State, PayloadEntry Entry);
    private static string FileName(string id) => "pkg-" + id + ".json";
    private static void CheckPath(FileSystemInfo item)
    {
        if (item.LinkTarget != null || (item.Exists && item.Attributes.HasFlag(FileAttributes.ReparsePoint)))
            throw new InvalidDataException("不允许使用链接文件或重定向目录。");
    }
    private static byte[] Read(FileInfo file, int limit)
    {
        CheckPath(file);
        using var stream = file.Open(FileMode.Open, FileAccess.Read, FileShare.Read);
        if (stream.Length > limit) throw new InvalidDataException("文件过大。");
        var data = new byte[stream.Length];
        stream.ReadExactly(data);
        return data;
    }
    private Loaded Load(FileInfo file)
    {
        var bytes = Read(file, 6 * 1024 * 1024);
        var state = JsonSerializer.Deserialize<State>(bytes, JsonDefaults.Compact) ?? throw new InvalidDataException("插件记录损坏。");
        var plugin = Trust.Verify(state.Current);
        if (FileName(plugin.Id) != file.Name) throw new InvalidDataException("插件 ID 与存储记录不一致。");
        var previous = state.Previous == null ? null : Trust.Verify(state.Previous);
        if (previous != null && previous.Id != plugin.Id) throw new InvalidDataException("历史插件 ID 不一致。");
        return new(state, new(plugin, state.Enabled, Convert.ToHexString(SHA256.HashData(bytes)), previous?.Release));
    }
    internal static bool IsStorageError(Exception e) => e is IOException or UnauthorizedAccessException or InvalidDataException or JsonException;
    internal static string Reason(Exception e) => e is InvalidDataException ? e.Message : "记录损坏或目录无法读写，请在部署电脑检查。";

    public (List<PayloadEntry> Items, List<PayloadAlert> Alerts) List(bool includeLegacy = false)
    {
        lock (_gate)
        {
            var items = Trust.Builtins.Select(p => new PayloadEntry(p, true, p.Version, null)).ToList();
            var alerts = new List<PayloadAlert>();
            try
            {
                var dir = new DirectoryInfo(_root);
                CheckPath(dir);
                if (!dir.Exists) return (items, alerts);
                if (includeLegacy)
                {
                    foreach (var file in dir.EnumerateFiles("*.payload.js"))
                    {
                        var builtin = Trust.Builtins.FirstOrDefault(p => p.File == file.Name);
                        try
                        {
                            if (builtin != null && Read(file, 1048576).AsSpan().SequenceEqual(builtin.Bytes)) continue;
                            alerts.Add(new(file.Name, "旧版独立脚本已保留，未执行。请交开发方审核签发。"));
                        }
                        catch (Exception e) when (IsStorageError(e)) { alerts.Add(new(file.Name, Reason(e))); }
                    }
                }
                dir = new DirectoryInfo(Managed);
                CheckPath(dir);
                if (dir.Exists)
                    foreach (var file in dir.EnumerateFiles("pkg-*.json").OrderBy(f => f.Name))
                    {
                        try { items.Add(Load(file).Entry); }
                        catch (Exception e) when (IsStorageError(e)) { alerts.Add(new(file.Name, Reason(e))); }
                    }
            }
            catch (Exception e) when (IsStorageError(e)) { alerts.Add(new("payloads", Reason(e))); }
            return (items, alerts);
        }
    }

    // 每个 ID 一份快照，当前包、上一包和启用状态同时替换，保留原方案的变量绑定。
    public object Change(PayloadChange input)
    {
        var incoming = input.Action is "preview" or "install" ? Trust.Verify(input.Package) : null;
        var id = incoming?.Id ?? input.Id;
        if (id == null || !PayloadTrust.Identifier.IsMatch(id) || Trust.Builtins.Any(p => p.Id.Equals(id, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidDataException("请选择可管理的外部插件。");
        lock (_gate)
        {
            CheckPath(new DirectoryInfo(_root));
            CheckPath(new DirectoryInfo(Managed));
            var file = new FileInfo(Path.Combine(Managed, FileName(id)));
            CheckPath(file);
            var old = file.Exists ? Load(file) : null;
            if (old != null && old.Entry.Plugin.Id != id) throw new InvalidDataException("插件 ID 大小写冲突。");
            var expected = old?.Entry.Revision ?? "new";
            if (input.Action != "preview" && input.Expected != expected)
                throw new InvalidDataException("插件状态已变化，请刷新后重新确认。");
            State next;
            if (incoming != null)
            {
                if (old != null && Version.Parse(incoming.Release) <= Version.Parse(old.Entry.Plugin.Release))
                    throw new InvalidDataException("安装版本必须高于现有版本。如需回退，请使用版本恢复。");
                if (input.Action == "preview") return new { plugin = incoming, expected, current = old?.Entry.Plugin.Release, enabled = old?.State.Enabled ?? true };
                if (input.Id != id) throw new InvalidDataException("待安装插件已变化。");
                next = new(input.Package!, old?.State.Current, old?.State.Enabled ?? true);
            }
            else
            {
                var state = old?.State ?? throw new InvalidDataException("未找到可管理的插件。");
                next = input.Action switch
                {
                    "enable" => state with { Enabled = true },
                    "disable" => state with { Enabled = false },
                    "restore" when state.Previous != null => new(state.Previous, state.Current, state.Enabled),
                    _ => throw new InvalidDataException("操作无效或没有历史版本。")
                };
            }
            Directory.CreateDirectory(Managed);
            var temp = Path.Combine(Managed, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    JsonSerializer.Serialize(stream, next, JsonDefaults.Compact);
                    stream.Flush(true);
                }
                File.Move(temp, file.FullName, old != null);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
            return new { ok = true };
        }
    }
}
