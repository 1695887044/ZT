using System.Text.Json;

namespace RgvCollector.Config;

public sealed class AssistantCommandParam
{
    public int FieldIndex { get; set; }
    public string FieldName { get; set; } = "";
    /// <summary>位参数：对应 bits 字段中的第几位；-1 表示整字段。</summary>
    public int BitIndex { get; set; } = -1;
    public string Label { get; set; } = "";
    public string DefaultValue { get; set; } = "";
    public bool Required { get; set; } = true;
    /// <summary>输入控件：空/auto 按字段自动推断，可指定 number/hex/enum/switch/text/bits。</summary>
    public string ControlType { get; set; } = "";
    /// <summary>自定义下拉选项，格式：值=显示名，换行或分号分隔。</summary>
    public string EnumOptions { get; set; } = "";
    public string MinValue { get; set; } = "";
    public string MaxValue { get; set; } = "";
    public string Placeholder { get; set; } = "";
    /// <summary>默认值来源：value=固定默认值，param=引用另一参数，last=上次发送值。</summary>
    public string DefaultMode { get; set; } = "value";
    public string DefaultParamKey { get; set; } = "";
}

public sealed class AssistantFixedField
{
    public int FieldIndex { get; set; } = -1;
    public string FieldName { get; set; } = "";
    public int BitIndex { get; set; } = -1;
    public string Value { get; set; } = "";
}

/// <summary>命令模板：绑定协议帧模板、参数定义与固定字段；发送时按参数值组装报文。</summary>
public sealed class AssistantCommand
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>仅用于兼容旧版数据迁移，模板本身不再使用。</summary>
    public string Kind { get; set; } = "";
    public string Hex { get; set; } = "";
    public string ProtocolId { get; set; } = "";
    public string TemplateId { get; set; } = "";
    /// <summary>帧长度，0 或空表示按模板自动推算。</summary>
    public int FrameLength { get; set; }
    public List<AssistantCommandParam> Params { get; set; } = new();
    /// <summary>未作为参数的字段固定值。</summary>
    public List<AssistantFixedField> FixedFields { get; set; } = new();
    /// <summary>上次实际发送时各参数的值，供「上次发送值」默认模式使用。</summary>
    public Dictionary<string, string> LastValues { get; set; } = new();
}

/// <summary>常用命令：固定参数的一键发送项，可以是固定 HEX 或「模板引用 + 固定参数值」。</summary>
public sealed class AssistantFixedCommand
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>hex = 纯 HEX；template = 引用命令模板并保存固定参数值。</summary>
    public string Kind { get; set; } = "hex";
    public string Hex { get; set; } = "";
    public string TemplateId { get; set; } = "";
    public Dictionary<string, string> Values { get; set; } = new();
}

public sealed class AssistantCommandDocument
{
    public List<AssistantCommand> Templates { get; set; } = new();
    public List<AssistantFixedCommand> Commands { get; set; } = new();
}

public sealed class AssistantCommandBuildRequest
{
    public string Id { get; set; } = "";
    public Dictionary<string, string>? Values { get; set; }
}

public sealed class AssistantCommandPreviewRequest
{
    public AssistantCommand Command { get; set; } = new();
    public Dictionary<string, string>? Values { get; set; }
}

public sealed class AssistantCommandExecuteRequest
{
    public string Id { get; set; } = "";
    public string? SessionId { get; set; }
    public Dictionary<string, string>? Values { get; set; }
}

/// <summary>网络助手命令模板与常用命令的服务端共享存储（含旧版混合命令自动迁移）。</summary>
public sealed class AssistantCommandsStore
{
    private readonly AppPaths _paths;
    private readonly object _lock = new();
    private volatile AssistantCommandDocument _doc;

    public AssistantCommandsStore(AppPaths paths, ILogger<AssistantCommandsStore> logger)
    {
        _paths = paths;
        AssistantCommandDocument? loaded = null;
        try
        {
            if (File.Exists(paths.AssistantCommandsFile))
            {
                var json = File.ReadAllText(paths.AssistantCommandsFile);
                using var jd = JsonDocument.Parse(json);
                if (jd.RootElement.TryGetProperty("templates", out _))
                {
                    loaded = JsonSerializer.Deserialize<AssistantCommandDocument>(json, JsonDefaults.Options);
                }
                else
                {
                    // 旧版：{"commands":[{kind:template|hex ...}]}，按 kind 拆分为模板与固定命令
                    var legacy = JsonSerializer.Deserialize<LegacyDocument>(json, JsonDefaults.Options);
                    loaded = new AssistantCommandDocument();
                    foreach (var c in legacy?.Commands ?? new List<AssistantCommand>())
                    {
                        if (string.Equals(c.Kind, "template", StringComparison.OrdinalIgnoreCase))
                        {
                            c.Kind = "";
                            c.Hex = "";
                            loaded.Templates.Add(c);
                        }
                        else
                        {
                            loaded.Commands.Add(new AssistantFixedCommand
                            {
                                Id = c.Id, Name = c.Name, Kind = "hex", Hex = c.Hex
                            });
                        }
                    }
                }
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "读取网络助手模板/命令配置失败，使用空列表");
        }
        loaded ??= new AssistantCommandDocument();
        NormalizeDocument(loaded);
        _doc = loaded;
        if (!File.Exists(paths.AssistantCommandsFile)) SaveDocument(loaded);
        else
        {
            // 若发生旧结构迁移则立即写回新结构
            try { SaveDocument(loaded); } catch { }
        }
    }

    private sealed class LegacyDocument
    {
        public List<AssistantCommand> Commands { get; set; } = new();
    }

    public List<AssistantCommand> Templates => _doc.Templates;
    public List<AssistantFixedCommand> Commands => _doc.Commands;

    public AssistantCommand? FindTemplate(string? id) =>
        string.IsNullOrWhiteSpace(id) ? null : _doc.Templates.FirstOrDefault(c => string.Equals(c.Id, id.Trim(), StringComparison.OrdinalIgnoreCase));

    public AssistantFixedCommand? FindCommand(string? id) =>
        string.IsNullOrWhiteSpace(id) ? null : _doc.Commands.FirstOrDefault(c => string.Equals(c.Id, id.Trim(), StringComparison.OrdinalIgnoreCase));

    public List<AssistantCommand> SaveTemplates(List<AssistantCommand>? templates)
    {
        lock (_lock)
        {
            var list = templates ?? new List<AssistantCommand>();
            var old = _doc.Templates.ToList();
            foreach (var t in list)
            {
                t.Kind = "";
                t.Hex = "";
                if (string.IsNullOrWhiteSpace(t.Id))
                {
                    var prev = old.FirstOrDefault(x => string.Equals(x.Name, t.Name, StringComparison.OrdinalIgnoreCase));
                    if (prev != null) t.Id = prev.Id;
                }
                var exist = old.FirstOrDefault(x => string.Equals(x.Id, t.Id, StringComparison.OrdinalIgnoreCase));
                if (exist != null && exist.LastValues.Count > 0 && (t.LastValues == null || t.LastValues.Count == 0))
                    t.LastValues = new Dictionary<string, string>(exist.LastValues);
            }
            var doc = new AssistantCommandDocument { Templates = list, Commands = _doc.Commands };
            NormalizeDocument(doc);
            // 保留仍存在的模板的上次发送值
            foreach (var t in doc.Templates)
            {
                var prev = old.FirstOrDefault(x => string.Equals(x.Id, t.Id, StringComparison.OrdinalIgnoreCase));
                if (prev != null && prev.LastValues.Count > 0 && t.LastValues.Count == 0)
                    t.LastValues = new Dictionary<string, string>(prev.LastValues);
            }
            _doc = doc;
            SaveDocument(doc);
            return doc.Templates;
        }
    }

    public List<AssistantFixedCommand> SaveCommands(List<AssistantFixedCommand>? commands)
    {
        lock (_lock)
        {
            var doc = new AssistantCommandDocument
            {
                Templates = _doc.Templates,
                Commands = commands ?? new List<AssistantFixedCommand>()
            };
            NormalizeDocument(doc);
            _doc = doc;
            SaveDocument(doc);
            return doc.Commands;
        }
    }

    public void UpdateLastValues(string templateId, Dictionary<string, string>? values)
    {
        lock (_lock)
        {
            var cmd = _doc.Templates.FirstOrDefault(c => string.Equals(c.Id, templateId, StringComparison.OrdinalIgnoreCase));
            if (cmd == null) return;
            var merged = new Dictionary<string, string>(cmd.LastValues);
            if (values != null)
            {
                foreach (var kv in values)
                {
                    if (kv.Key.Length <= 32) merged[kv.Key] = kv.Value ?? "";
                }
            }
            cmd.LastValues = merged;
            SaveDocument(_doc);
        }
    }

    private void SaveDocument(AssistantCommandDocument doc)
    {
        var json = JsonSerializer.Serialize(doc, JsonDefaults.Options);
        var path = _paths.AssistantCommandsFile;
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, json);
        File.Move(tmp, path, overwrite: true);
    }

    private static void NormalizeDocument(AssistantCommandDocument doc)
    {
        doc.Templates ??= new List<AssistantCommand>();
        doc.Commands ??= new List<AssistantFixedCommand>();

        var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var c in doc.Templates)
        {
            c.Id = string.IsNullOrWhiteSpace(c.Id) ? Guid.NewGuid().ToString("N")[..10] : c.Id.Trim();
            while (!seenIds.Add(c.Id)) c.Id = Guid.NewGuid().ToString("N")[..10];
            c.Name = (c.Name ?? "").Trim();
            c.Kind = "";
            c.Hex = "";
            c.ProtocolId = (c.ProtocolId ?? "").Trim();
            c.TemplateId = (c.TemplateId ?? "").Trim();
            if (c.FrameLength < 0) c.FrameLength = 0;
            c.Params ??= new List<AssistantCommandParam>();
            foreach (var p in c.Params)
            {
                p.FieldIndex = p.FieldIndex < 0 ? -1 : p.FieldIndex;
                p.FieldName = (p.FieldName ?? "").Trim();
                p.BitIndex = p.BitIndex < -1 ? -1 : p.BitIndex;
                p.Label = (p.Label ?? "").Trim();
                p.DefaultValue ??= "";
                p.ControlType = NormalizeControl(p.ControlType);
                p.EnumOptions = (p.EnumOptions ?? "").Trim();
                p.MinValue = (p.MinValue ?? "").Trim();
                p.MaxValue = (p.MaxValue ?? "").Trim();
                p.Placeholder = (p.Placeholder ?? "").Trim();
                p.DefaultMode = p.DefaultMode switch
                {
                    "param" => "param",
                    "last" => "last",
                    _ => "value"
                };
                p.DefaultParamKey = (p.DefaultParamKey ?? "").Trim();
            }
            c.FixedFields ??= new List<AssistantFixedField>();
            foreach (var f in c.FixedFields)
            {
                f.FieldIndex = f.FieldIndex < 0 ? -1 : f.FieldIndex;
                f.FieldName = (f.FieldName ?? "").Trim();
                f.BitIndex = f.BitIndex < -1 ? -1 : f.BitIndex;
                f.Value ??= "";
            }
            c.LastValues ??= new Dictionary<string, string>();
        }
        doc.Templates.RemoveAll(c => string.IsNullOrWhiteSpace(c.Name));

        var cmdIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var c in doc.Commands)
        {
            c.Id = string.IsNullOrWhiteSpace(c.Id) ? Guid.NewGuid().ToString("N")[..10] : c.Id.Trim();
            while (!cmdIds.Add(c.Id)) c.Id = Guid.NewGuid().ToString("N")[..10];
            c.Name = (c.Name ?? "").Trim();
            c.Kind = string.Equals(c.Kind, "template", StringComparison.OrdinalIgnoreCase) ? "template" : "hex";
            c.Hex = (c.Hex ?? "").Trim();
            c.TemplateId = (c.TemplateId ?? "").Trim();
            c.Values ??= new Dictionary<string, string>();
        }
        doc.Commands.RemoveAll(c => string.IsNullOrWhiteSpace(c.Name));
    }

    private static string NormalizeControl(string? value)
    {
        var v = (value ?? "").Trim().ToLowerInvariant();
        return v is "number" or "hex" or "enum" or "switch" or "text" or "bits" ? v : "";
    }
}
