using System.Text.Json;

namespace RgvCollector.Protocols;

/// <summary>协议方案的持久化与导入导出；兼容参考页「报文解析器」导出的 JSON 格式。</summary>
public sealed class ProtocolStore
{
    private readonly AppPaths _paths;
    private readonly object _lock = new();
    private volatile ProtocolDocument _doc;

    public ProtocolStore(AppPaths paths, ILogger<ProtocolStore> logger)
    {
        _paths = paths;
        ProtocolDocument? loaded = null;
        try
        {
            if (File.Exists(paths.ProtocolsFile))
            {
                var text = File.ReadAllText(paths.ProtocolsFile);
                loaded = JsonSerializer.Deserialize<ProtocolDocument>(text, JsonDefaults.Options);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "读取 protocols.json 失败，使用默认协议");
        }
        if (loaded == null || loaded.Profiles == null || loaded.Profiles.Count == 0)
        {
            loaded = DefaultProtocols.CreateDefaultDocument();
            Save(loaded);
        }
        else
        {
            NormalizeDocument(loaded, ensureIds: true);
            Save(loaded);
        }
        _doc = loaded;
    }

    /// <summary>当前协议文档快照（整体替换，读侧无需加锁）。</summary>
    public ProtocolDocument Document => _doc;

    public List<ProtocolProfile> Profiles => _doc.Profiles;

    public ProtocolProfile? FindProfile(string? idOrName)
    {
        if (string.IsNullOrWhiteSpace(idOrName)) return null;
        var key = idOrName.Trim();
        var doc = _doc;
        return doc.Profiles.FirstOrDefault(p => string.Equals(p.Id, key, StringComparison.OrdinalIgnoreCase))
            ?? doc.Profiles.FirstOrDefault(p => string.Equals(p.Name, key, StringComparison.OrdinalIgnoreCase));
    }

    public ProtocolProfile ResolveProfile(string? protocolId, string defaultProtocolId)
    {
        return FindProfile(protocolId)
            ?? FindProfile(defaultProtocolId)
            ?? _doc.Profiles.FirstOrDefault()
            ?? DefaultProtocols.CreateDefaultDocument().Profiles[0];
    }

    public ProtocolDocument Save(ProtocolDocument doc)
    {
        lock (_lock)
        {
            NormalizeDocument(doc, ensureIds: true);
            if (doc.Profiles.Count == 0) throw new InvalidOperationException("至少保留一个协议方案");
            WriteAtomic(_paths.ProtocolsFile, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            _doc = doc;
            return doc;
        }
    }

    /// <summary>导入参考页导出格式 / 旧版单模板格式 / 服务端格式的协议 JSON，追加到现有方案后。</summary>
    public (ProtocolDocument Document, List<string> ImportedNames) Import(string json)
    {
        using var jdoc = JsonDocument.Parse(json);
        var root = jdoc.RootElement;
        var incoming = new List<ProtocolProfile>();

        if (root.ValueKind == JsonValueKind.Object && TryGetArray(root, "profiles", out var profilesEl))
        {
            foreach (var pEl in profilesEl.EnumerateArray())
            {
                if (pEl.ValueKind != JsonValueKind.Object) continue;
                var p = ParseProfile(pEl, "导入协议");
                if (p.Templates.Count > 0) incoming.Add(p);
            }
        }
        else
        {
            JsonElement tplEl = default;
            bool hasTpl = root.ValueKind == JsonValueKind.Array;
            if (hasTpl) tplEl = root;
            else if (root.ValueKind == JsonValueKind.Object && TryGetArray(root, "templates", out var tArr)) { tplEl = tArr; hasTpl = true; }
            if (hasTpl)
            {
                var templates = NormalizeTemplates(tplEl);
                if (templates.Count > 0)
                {
                    incoming.Add(new ProtocolProfile
                    {
                        Id = NewId("proto"),
                        Name = "导入协议",
                        Templates = templates
                    });
                }
            }
        }

        if (incoming.Count == 0) throw new InvalidOperationException("格式不正确：未找到可导入的协议方案或帧模板");

        lock (_lock)
        {
            var doc = CloneDocument(_doc);
            var names = new List<string>();
            foreach (var p in incoming)
            {
                var baseName = string.IsNullOrWhiteSpace(p.Name) ? "导入协议" : p.Name.Trim();
                var name = baseName;
                int k = 2;
                while (doc.Profiles.Any(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase)))
                {
                    name = $"{baseName} ({k})";
                    k++;
                }
                p.Name = name;
                if (string.IsNullOrWhiteSpace(p.Id) || doc.Profiles.Any(x => x.Id == p.Id)) p.Id = NewId("proto");
                doc.Profiles.Add(p);
                names.Add(name);
            }
            doc.ActiveProfile = incoming[0].Id;
            Save(doc);
            return (doc, names);
        }
    }

    /// <summary>导出为参考页可识别的格式（包含 profiles / name / templates）。</summary>
    public string ExportJson()
    {
        var doc = _doc;
        var active = doc.Profiles.FirstOrDefault(p => p.Id == doc.ActiveProfile) ?? doc.Profiles.FirstOrDefault();
        var export = new ProtocolDocument
        {
            App = "frame-parser",
            Schema = 3,
            ActiveProfile = active?.Id ?? "",
            Profiles = doc.Profiles
        };
        return JsonSerializer.Serialize(export, JsonDefaults.Options);
    }

    private static ProtocolProfile ParseProfile(JsonElement pEl, string defaultName)
    {
        var p = new ProtocolProfile
        {
            Id = GetString(pEl, "id"),
            Name = GetString(pEl, "name", defaultName),
            LineRegex = GetString(pEl, "lineRegex"),
            LineRegexSkip = GetBool(pEl, "lineRegexSkip"),
            DeviceIdField = GetString(pEl, "deviceIdField")
        };
        if (TryGetArray(pEl, "templates", out var tplArr)) p.Templates = NormalizeTemplates(tplArr);
        return p;
    }

    private static List<FrameTemplate> NormalizeTemplates(JsonElement arr)
    {
        var list = new List<FrameTemplate>();
        foreach (var tEl in arr.EnumerateArray())
        {
            if (tEl.ValueKind != JsonValueKind.Object) continue;
            var t = new FrameTemplate
            {
                Id = GetString(tEl, "id"),
                Name = GetString(tEl, "name", "帧模板"),
                Direction = GetString(tEl, "direction"),
                Match = GetString(tEl, "match"),
                MatchOffset = Math.Max(0, GetInt(tEl, "matchOffset")),
                MatchRegex = GetString(tEl, "matchRegex"),
                RegexMode = GetString(tEl, "regexMode") == "frame" ? "frame" : "header",
                LenOffset = GetInt(tEl, "lenOffset"),
                LenSize = GetInt(tEl, "lenSize"),
                LenEndian = GetString(tEl, "lenEndian", "be"),
                LenMode = NormalizeLenMode(GetString(tEl, "lenMode", "payload")),
                LenFixedOverhead = Math.Max(0, GetInt(tEl, "lenFixedOverhead")),
                LenMinValue = GetNullableInt(tEl, "lenMinValue"),
                LenMaxValue = GetNullableInt(tEl, "lenMaxValue"),
                LenDefaultValue = Math.Max(0, GetInt(tEl, "lenDefaultValue")),
                CrcLen = GetInt(tEl, "crcLen"),
                CrcAlgo = GetString(tEl, "crcAlgo", "modbus"),
                CrcEndian = GetString(tEl, "crcEndian", "be"),
                Note = GetString(tEl, "note")
            };
            if (TryGetArray(tEl, "lenCountRanges", out var rangeArr))
            {
                foreach (var rEl in rangeArr.EnumerateArray())
                {
                    if (rEl.ValueKind != JsonValueKind.Object) continue;
                    var size = GetInt(rEl, "size");
                    if (size <= 0) continue;
                    t.LenCountRanges.Add(new LenCountRange { Offset = Math.Max(0, GetInt(rEl, "offset")), Size = size });
                }
            }
            if (TryGetArray(tEl, "fixedChecks", out var checkArr))
            {
                foreach (var cEl in checkArr.EnumerateArray())
                {
                    if (cEl.ValueKind != JsonValueKind.Object) continue;
                    var hex = GetString(cEl, "hex").Trim();
                    if (hex.Length == 0) continue;
                    t.FixedChecks.Add(new FixedCheck
                    {
                        Offset = Math.Max(0, GetInt(cEl, "offset")),
                        Hex = hex,
                        Name = GetString(cEl, "name").Trim()
                    });
                }
            }
            if (TryGetArray(tEl, "lenAllowedValues", out var allowedArr))
            {
                foreach (var aEl in allowedArr.EnumerateArray())
                {
                    if (aEl.ValueKind == JsonValueKind.Number && aEl.TryGetInt32(out var av)) t.LenAllowedValues.Add(av);
                    else if (aEl.ValueKind == JsonValueKind.String && int.TryParse(aEl.GetString(), out var sv)) t.LenAllowedValues.Add(sv);
                }
            }
            if (TryGetArray(tEl, "fields", out var fieldsArr))
            {
                foreach (var fEl in fieldsArr.EnumerateArray())
                {
                    if (fEl.ValueKind != JsonValueKind.Object) continue;
                    var f = new FieldDef
                    {
                        Name = GetString(fEl, "name"),
                        Offset = GetInt(fEl, "offset"),
                        Size = GetInt(fEl, "size"),
                        Type = string.IsNullOrWhiteSpace(GetString(fEl, "type")) ? "u" : GetString(fEl, "type"),
                        Endian = NormalizeEndian(GetString(fEl, "endian", "be")),
                        Unit = GetString(fEl, "unit"),
                        Scale = GetDouble(fEl, "scale", 1),
                        EnumText = GetString(fEl, "enumText"),
                        Note = GetString(fEl, "note"),
                        DefaultValue = GetString(fEl, "defaultValue"),
                        Kind = NormalizeFieldKind(GetString(fEl, "kind"))
                    };
                    if (TryGetArray(fEl, "bitList", out var bitArr))
                    {
                        f.BitList = new List<BitDef>();
                        foreach (var bEl in bitArr.EnumerateArray())
                        {
                            if (bEl.ValueKind != JsonValueKind.Object) continue;
                            f.BitList.Add(new BitDef
                            {
                                Index = GetInt(bEl, "index"),
                                Name = GetString(bEl, "name"),
                                On = GetString(bEl, "on"),
                                Off = GetString(bEl, "off")
                            });
                        }
                    }
                    t.Fields.Add(f);
                }
            }
            list.Add(t);
        }
        return list;
    }

    private static void NormalizeDocument(ProtocolDocument doc, bool ensureIds)
    {
        doc.App = "frame-parser";
        doc.Schema = 3;
        doc.Profiles ??= new List<ProtocolProfile>();
        if (doc.Profiles.Count == 0) doc.Profiles = DefaultProtocols.CreateDefaultDocument().Profiles;
        var usedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var usedTplIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int pi = 0; pi < doc.Profiles.Count; pi++)
        {
            var p = doc.Profiles[pi];
            if (string.IsNullOrWhiteSpace(p.Id) || !usedIds.Add(p.Id)) { p.Id = ensureIds ? NewId("proto") : p.Id; usedIds.Add(p.Id); }
            p.Name = string.IsNullOrWhiteSpace(p.Name) ? $"协议 {pi + 1}" : p.Name.Trim();
            p.LineRegex = p.LineRegex ?? "";
            p.DeviceIdField = (p.DeviceIdField ?? "").Trim();
            p.Templates ??= new List<FrameTemplate>();
            for (int ti = 0; ti < p.Templates.Count; ti++)
            {
                var t = p.Templates[ti];
                if (string.IsNullOrWhiteSpace(t.Id) || !usedTplIds.Add(t.Id)) { t.Id = NewId("tpl"); usedTplIds.Add(t.Id); }
                else usedTplIds.Add(t.Id);
                t.Name = string.IsNullOrWhiteSpace(t.Name) ? $"帧模板 {ti + 1}" : t.Name.Trim();
                t.Match = t.Match ?? "";
                t.MatchOffset = Math.Max(0, t.MatchOffset);
                t.MatchRegex = t.MatchRegex ?? "";
                t.RegexMode = t.RegexMode == "frame" ? "frame" : "header";
                t.LenEndian = NormalizeEndian(t.LenEndian);
                t.LenMode = NormalizeLenMode(t.LenMode);
                t.CrcAlgo = string.IsNullOrWhiteSpace(t.CrcAlgo) ? "none" : t.CrcAlgo.Trim().ToLowerInvariant();
                t.CrcEndian = NormalizeEndian(t.CrcEndian);
                t.LenOffset = Math.Max(0, t.LenOffset);
                t.LenSize = Math.Max(0, t.LenSize);
                t.LenFixedOverhead = Math.Max(0, t.LenFixedOverhead);
                t.LenCountRanges ??= new List<LenCountRange>();
                t.LenCountRanges = t.LenCountRanges
                    .Where(r => r != null && r.Size > 0)
                    .Select(r => new LenCountRange { Offset = Math.Max(0, r.Offset), Size = r.Size })
                    .OrderBy(r => r.Offset)
                    .ToList();
                t.FixedChecks ??= new List<FixedCheck>();
                t.FixedChecks = t.FixedChecks
                    .Where(c => c != null && !string.IsNullOrWhiteSpace(c.Hex))
                    .Select(c => new FixedCheck
                    {
                        Offset = Math.Max(0, c.Offset),
                        Hex = c.Hex.Trim(),
                        Name = (c.Name ?? "").Trim()
                    })
                    .OrderBy(c => c.Offset)
                    .ToList();
                t.LenAllowedValues ??= new List<int>();
                t.LenAllowedValues = t.LenAllowedValues
                    .Where(v => v >= 0)
                    .Distinct()
                    .OrderBy(v => v)
                    .ToList();
                if (t.LenMinValue.HasValue && t.LenMinValue.Value < 0) t.LenMinValue = null;
                if (t.LenMaxValue.HasValue && t.LenMaxValue.Value < 0) t.LenMaxValue = null;
                if (t.LenMinValue.HasValue && t.LenMaxValue.HasValue && t.LenMinValue > t.LenMaxValue)
                {
                    var tmp = t.LenMinValue;
                    t.LenMinValue = t.LenMaxValue;
                    t.LenMaxValue = tmp;
                }
                t.LenDefaultValue = Math.Max(0, t.LenDefaultValue);
                t.CrcLen = Math.Max(0, t.CrcLen);
                t.Fields ??= new List<FieldDef>();
                foreach (var f in t.Fields)
                {
                    f.Name = (f.Name ?? "").Trim();
                    f.Type = string.IsNullOrWhiteSpace(f.Type) ? "u" : f.Type.Trim().ToLowerInvariant();
                    f.Endian = NormalizeEndian(f.Endian);
                    f.Unit = f.Unit ?? "";
                    f.EnumText = f.EnumText ?? "";
                    f.Note = f.Note ?? "";
                    f.DefaultValue = (f.DefaultValue ?? "").Trim();
                    f.Kind = NormalizeFieldKind(f.Kind);
                    if (f.Scale == 0) f.Scale = 1;
                }
            }
        }
        if (string.IsNullOrWhiteSpace(doc.ActiveProfile) || doc.Profiles.All(p => p.Id != doc.ActiveProfile))
            doc.ActiveProfile = doc.Profiles[0].Id;
    }

    private static ProtocolDocument CloneDocument(ProtocolDocument doc)
    {
        var json = JsonSerializer.Serialize(doc, JsonDefaults.Options);
        return JsonSerializer.Deserialize<ProtocolDocument>(json, JsonDefaults.Options)!;
    }

    private static string NormalizeEndian(string? v)
    {
        var s = (v ?? "").Trim().ToLowerInvariant();
        return s is "be" or "le" or "badc" or "cdab" ? s : "be";
    }

    private static string NormalizeLenMode(string? v)
    {
        var s = (v ?? "").Trim().ToLowerInvariant();
        return s is "payload" or "total" or "none" or "custom" or "check" or "ignore" ? s : "payload";
    }

    private static string NormalizeFieldKind(string? v)
    {
        var s = (v ?? "").Trim().ToLowerInvariant();
        return s is "match" or "length" or "crc" ? s : "";
    }

    private static int? GetNullableInt(JsonElement obj, string name)
    {
        if (obj.ValueKind != JsonValueKind.Object) return null;
        foreach (var prop in obj.EnumerateObject())
        {
            if (!string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
            if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetInt32(out var n)) return n;
            if (prop.Value.ValueKind == JsonValueKind.String && int.TryParse(prop.Value.GetString(), out var s)) return s;
            return null;
        }
        return null;
    }

    private static string NewId(string prefix) => prefix + "_" + Guid.NewGuid().ToString("N")[..7];

    private static bool TryGetArray(JsonElement obj, string name, out JsonElement arr)
    {
        arr = default;
        if (obj.ValueKind != JsonValueKind.Object) return false;
        foreach (var prop in obj.EnumerateObject())
        {
            if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase) && prop.Value.ValueKind == JsonValueKind.Array)
            {
                arr = prop.Value;
                return true;
            }
        }
        return false;
    }

    private static string GetString(JsonElement obj, string name, string fallback = "")
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        foreach (var prop in obj.EnumerateObject())
        {
            if (!string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
            return prop.Value.ValueKind switch
            {
                JsonValueKind.String => prop.Value.GetString() ?? fallback,
                JsonValueKind.Number => prop.Value.GetRawText(),
                JsonValueKind.True => "true",
                JsonValueKind.False => "false",
                _ => fallback
            };
        }
        return fallback;
    }

    private static int GetInt(JsonElement obj, string name, int fallback = 0)
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        foreach (var prop in obj.EnumerateObject())
        {
            if (!string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
            if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetInt32(out var n)) return n;
            if (prop.Value.ValueKind == JsonValueKind.String && int.TryParse(prop.Value.GetString(), out var s)) return s;
        }
        return fallback;
    }

    private static double GetDouble(JsonElement obj, string name, double fallback = 0)
    {
        if (obj.ValueKind != JsonValueKind.Object) return fallback;
        foreach (var prop in obj.EnumerateObject())
        {
            if (!string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
            if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetDouble(out var n)) return n;
            if (prop.Value.ValueKind == JsonValueKind.String && double.TryParse(prop.Value.GetString(), out var s)) return s;
        }
        return fallback;
    }

    private static bool GetBool(JsonElement obj, string name)
    {
        if (obj.ValueKind != JsonValueKind.Object) return false;
        foreach (var prop in obj.EnumerateObject())
        {
            if (!string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
            if (prop.Value.ValueKind == JsonValueKind.True) return true;
            if (prop.Value.ValueKind == JsonValueKind.String && bool.TryParse(prop.Value.GetString(), out var b)) return b;
        }
        return false;
    }

    private static void WriteAtomic(string path, string content)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, content);
        File.Move(tmp, path, overwrite: true);
    }
}
