using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace RgvCollector.Plc;

public sealed partial class PlcMonitor
{
    private string FilePath => Path.Combine(paths.ConfigDir, "plc.json");
    internal sealed record Edit([property: JsonRequired] string Version, [property: JsonRequired] PlcConfig Config);

    internal static string VersionOf(string content) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(content)));
    private static string RevisionOf(DeviceSource source) => VersionOf(JsonSerializer.Serialize(source, JsonDefaults.Compact));
    internal static Edit ReadFile(string file)
    {
        if (!File.Exists(file)) return new(VersionOf(""), new(false, []));
        var text = File.ReadAllText(file);
        var doc = JsonSerializer.Deserialize<PlcConfig>(text, Settings) ?? throw new InvalidDataException("缺少 PLC 配置");
        if (doc.Sources == null || doc.Sources.Any(s => s == null || s.Variables == null || s.Variables.Any(v => v == null)))
            throw new InvalidDataException("请检查 config/plc.json 的设备与变量列表");
        return new(VersionOf(text), doc);
    }

    private static void ValidateIds(DeviceSource[] sources)
    {
        if (sources == null || sources.Any(s => s == null)) throw new InvalidDataException("请检查设备列表");
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in sources)
            if (string.IsNullOrWhiteSpace(s.Id) || s.Id.Trim() != s.Id || !ids.Add(s.Id))
                throw new InvalidDataException($"设备 ID 为空、含首尾空格或重复（{s.Id}）");
    }

    private IReadOnlyList<ReadBlock>? Plan(DeviceSource source)
    {
        Validate(source);
        if (!_protocols.TryGetValue(source.Protocol ?? "", out var protocol))
            throw new InvalidDataException($"未注册的协议（{source.Protocol}）");
        if (source.Options.ValueKind != JsonValueKind.Object) throw new InvalidDataException("通讯参数必须是对象");
        return protocol.Preview(source);
    }

    internal IResult Configuration(string? file = null)
    {
        try
        {
            var edit = ReadFile(file ?? FilePath);
            return Results.Ok(new { saved = File.Exists(file ?? FilePath), edit.Version, edit.Config, revisions = edit.Config.Sources.Select(RevisionOf),
                protocols = _protocols.Values.Select(p => new { p.Id, p.DisplayName, p.Editor }) });
        }
        catch (Exception ex) { return Results.BadRequest(new { error = $"读取 config/plc.json 失败，{ex.Message}" }); }
    }

    internal IResult Preview(JsonElement body)
    {
        try
        {
            var source = body.Deserialize<DeviceSource>(Settings) ?? throw new InvalidDataException("缺少设备");
            ValidateIds([source]);
            return Results.Ok(new { blocks = Plan(source) });
        }
        catch (Exception ex) { return Results.BadRequest(new { error = ex.Message }); }
    }

    internal void CheckConfig(PlcConfig doc)
    {
        ValidateIds(doc.Sources);
        foreach (var source in doc.Sources)
        {
            try { Plan(source); }
            catch (Exception ex) { throw new InvalidDataException($"设备 {source.Id} · {ex.Message}", ex); }
        }
    }

    internal async Task ApplySavedAsync(PlcConfig doc)
    {
        await _changes.WaitAsync();
        try { await ApplyAsync(doc); }
        finally { _changes.Release(); }
    }

    internal async Task<IResult> SaveAsync(JsonElement body, CancellationToken ct, string? draft = null)
    {
        Edit edit;
        try
        {
            edit = body.Deserialize<Edit>(Settings) ?? throw new InvalidDataException("缺少配置");
            CheckConfig(edit.Config);
        }
        catch (Exception ex) { return Results.BadRequest(new { error = ex.Message }); }

        await _changes.WaitAsync(ct);
        try
        {
            if (_stopping) return Results.StatusCode(503);
            var file = draft ?? FilePath;
            var prior = draft != null && !File.Exists(file) ? Path.Combine(Path.GetDirectoryName(file)!, "plc.json") : file;
            if (edit.Version != VersionOf(File.Exists(prior) ? File.ReadAllText(prior) : ""))
                return Results.Conflict(new { error = "配置已被修改，请重新载入后再保存" });
            var text = JsonSerializer.Serialize(edit.Config, Settings);
            var temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await File.WriteAllTextAsync(temp, text, ct);
                File.Move(temp, file, true);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
            // 旧版无项目接口保持原行为，项目草稿只能由显式应用操作启用。
            if (draft == null) await ApplyAsync(edit.Config);
            return Results.Ok(new { version = VersionOf(text), edit.Config, revisions = edit.Config.Sources.Select(RevisionOf) });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return Results.Problem("无法保存 config/plc.json", title: ex.Message);
        }
        finally { _changes.Release(); }
    }
}
