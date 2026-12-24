using System.Text.Json;

namespace RgvCollector.Protocols;

/// <summary>
/// 报文规划草稿持久化（config/template-drafts.json）：
/// 按协议方案隔离，同一方案下示例报文字节相同的草稿覆盖更新，每个方案保留最近 20 条。
/// </summary>
public sealed class TemplateDraftStore
{
    private const int MaxPerProfile = 20;
    private readonly AppPaths _paths;
    private readonly object _lock = new();
    private TemplateDraftDocument _doc;

    public TemplateDraftStore(AppPaths paths, ILogger<TemplateDraftStore> logger)
    {
        _paths = paths;
        TemplateDraftDocument? loaded = null;
        try
        {
            if (File.Exists(paths.TemplateDraftsFile))
            {
                var text = File.ReadAllText(paths.TemplateDraftsFile);
                loaded = JsonSerializer.Deserialize<TemplateDraftDocument>(text, JsonDefaults.Options);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "读取 template-drafts.json 失败，使用空草稿列表");
        }
        loaded ??= new TemplateDraftDocument();
        loaded.Drafts ??= new List<TemplateDraft>();
        loaded.Drafts = loaded.Drafts.Where(d => d != null).ToList();
        foreach (var d in loaded.Drafts) Normalize(d);
        loaded.Drafts.RemoveAll(d => d.ProfileId.Length == 0 || d.BytesHex.Length == 0);
        _doc = loaded;
    }

    /// <summary>按协议方案列出草稿（时间倒序）。profileId 为空时返回全部。</summary>
    public List<TemplateDraft> List(string? profileId)
    {
        var key = (profileId ?? "").Trim();
        lock (_lock)
        {
            IEnumerable<TemplateDraft> q = _doc.Drafts;
            if (key.Length > 0)
                q = q.Where(d => string.Equals(d.ProfileId, key, StringComparison.OrdinalIgnoreCase));
            return q.OrderByDescending(d => d.UpdatedAt)
                .ThenByDescending(d => d.CreatedAt)
                .Select(Clone)
                .ToList();
        }
    }

    /// <summary>保存或更新草稿：同一方案下示例报文字节相同则更新原记录，否则新增。</summary>
    public TemplateDraft Upsert(TemplateDraft input)
    {
        if (input == null) throw new InvalidOperationException("草稿内容不能为空");
        Normalize(input);
        if (input.ProfileId.Length == 0) throw new InvalidOperationException("缺少所属协议方案");
        if (input.BytesHex.Length == 0) throw new InvalidOperationException("草稿缺少示例报文字节");
        lock (_lock)
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var existing = _doc.Drafts.FirstOrDefault(d =>
                string.Equals(d.ProfileId, input.ProfileId, StringComparison.OrdinalIgnoreCase)
                && string.Equals(d.BytesHex, input.BytesHex, StringComparison.OrdinalIgnoreCase));
            if (existing != null)
            {
                existing.Name = input.Name;
                existing.Direction = input.Direction;
                existing.Note = input.Note;
                existing.SampleText = input.SampleText;
                existing.BytesHex = input.BytesHex;
                existing.Plan = input.Plan;
                existing.UpdatedAt = now;
                if (existing.CreatedAt <= 0) existing.CreatedAt = now;
                Prune(input.ProfileId);
                Save();
                return Clone(existing);
            }
            input.Id = "draft_" + Guid.NewGuid().ToString("N")[..10];
            input.CreatedAt = now;
            input.UpdatedAt = now;
            _doc.Drafts.Add(input);
            Prune(input.ProfileId);
            Save();
            return Clone(input);
        }
    }

    public bool Delete(string id)
    {
        var key = (id ?? "").Trim();
        if (key.Length == 0) return false;
        lock (_lock)
        {
            int removed = _doc.Drafts.RemoveAll(d => string.Equals(d.Id, key, StringComparison.OrdinalIgnoreCase));
            if (removed == 0) return false;
            Save();
            return true;
        }
    }

    private void Prune(string profileId)
    {
        var group = _doc.Drafts
            .Where(d => string.Equals(d.ProfileId, profileId, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(d => d.UpdatedAt)
            .ThenByDescending(d => d.CreatedAt)
            .ToList();
        if (group.Count <= MaxPerProfile) return;
        var drop = group.Skip(MaxPerProfile).Select(d => d.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        _doc.Drafts.RemoveAll(d => drop.Contains(d.Id));
    }

    private void Save()
    {
        WriteAtomic(_paths.TemplateDraftsFile, JsonSerializer.Serialize(_doc, JsonDefaults.Options));
    }

    private static void Normalize(TemplateDraft d)
    {
        d.Id = (d.Id ?? "").Trim();
        d.ProfileId = (d.ProfileId ?? "").Trim();
        d.Name = string.IsNullOrWhiteSpace(d.Name) ? "未命名模板" : d.Name.Trim();
        d.Direction = string.Equals(d.Direction, "RX", StringComparison.OrdinalIgnoreCase) ? "RX"
            : string.Equals(d.Direction, "TX", StringComparison.OrdinalIgnoreCase) ? "TX" : "";
        d.Note = (d.Note ?? "").Trim();
        d.SampleText ??= "";
        d.BytesHex = FrameParser.BytesToHex(FrameParser.ExtractHexBytes(d.BytesHex ?? ""));
        d.Plan ??= new TemplateDraftPlan();
        var p = d.Plan;
        int n = FrameParser.ExtractHexBytes(d.BytesHex).Length;
        if (p.MatchMask == null) p.MatchMask = new List<bool>();
        if (p.AnyMask == null) p.AnyMask = new List<bool>();
        if (p.DefaultMask == null) p.DefaultMask = new List<bool>();
        if (p.CountMask == null) p.CountMask = new List<bool>();
        FixMask(p.MatchMask, n);
        FixMask(p.AnyMask, n);
        FixMask(p.DefaultMask, n);
        FixMask(p.CountMask, n);
        if (p.LengthRange != null)
        {
            p.LengthRange.Start = Math.Max(0, p.LengthRange.Start);
            p.LengthRange.Size = Math.Max(0, p.LengthRange.Size);
            if (p.LengthRange.Size <= 0 || p.LengthRange.Start >= n) p.LengthRange = null;
            else if (p.LengthRange.Start + p.LengthRange.Size > n) p.LengthRange.Size = n - p.LengthRange.Start;
        }
        string lenUsage = (p.LenUsage ?? "").Trim().ToLowerInvariant();
        p.LenUsage = lenUsage is "check" or "ignore" ? lenUsage : "framing";
        p.LenEndian = string.Equals(p.LenEndian, "le", StringComparison.OrdinalIgnoreCase) ? "le" : "be";
        p.LenAllowedText = (p.LenAllowedText ?? "").Trim();
        p.LenMinText = (p.LenMinText ?? "").Trim();
        p.LenMaxText = (p.LenMaxText ?? "").Trim();
        p.CrcLen = Math.Clamp(p.CrcLen, 0, n);
        string crcAlgo = (p.CrcAlgo ?? "").Trim().ToLowerInvariant();
        p.CrcAlgo = crcAlgo is "modbus" or "ccitt" or "xmodem" or "none" ? crcAlgo : "modbus";
        p.CrcEndian = string.Equals(p.CrcEndian, "le", StringComparison.OrdinalIgnoreCase) ? "le" : "be";
    }

    private static void FixMask(List<bool> mask, int n)
    {
        while (mask.Count < n) mask.Add(false);
        if (mask.Count > n) mask.RemoveRange(n, mask.Count - n);
    }

    private static TemplateDraft Clone(TemplateDraft d) =>
        JsonSerializer.Deserialize<TemplateDraft>(JsonSerializer.Serialize(d, JsonDefaults.Options), JsonDefaults.Options)!;

    private static void WriteAtomic(string path, string content)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, content);
        File.Move(tmp, path, overwrite: true);
    }
}
