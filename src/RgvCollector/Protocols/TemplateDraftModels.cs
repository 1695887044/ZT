namespace RgvCollector.Protocols;

/// <summary>报文规划草稿文档：保存从报文手动规划区域时的示例报文与全部区域标记，供下次载入继续编辑。</summary>
public sealed class TemplateDraftDocument
{
    public List<TemplateDraft> Drafts { get; set; } = new();
}

public sealed class TemplateDraft
{
    public string Id { get; set; } = "";
    /// <summary>所属协议方案 ID，按方案隔离草稿列表。</summary>
    public string ProfileId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Direction { get; set; } = "";
    public string Note { get; set; } = "";
    /// <summary>用户粘贴的原始文本（仅作记录）。</summary>
    public string SampleText { get; set; } = "";
    /// <summary>规范化后的当前示例报文字节（空格分隔大写 HEX，含双击修改后的值），用于恢复与去重。</summary>
    public string BytesHex { get; set; } = "";
    public TemplateDraftPlan Plan { get; set; } = new();
    public long CreatedAt { get; set; }
    public long UpdatedAt { get; set; }
}

public sealed class TemplateDraftPlan
{
    public List<bool> MatchMask { get; set; } = new();
    public List<bool> AnyMask { get; set; } = new();
    public List<bool> DefaultMask { get; set; } = new();
    public List<bool> CountMask { get; set; } = new();
    public DraftRange? LengthRange { get; set; }
    public string LenUsage { get; set; } = "framing";
    public string LenEndian { get; set; } = "be";
    public string LenAllowedText { get; set; } = "";
    public string LenMinText { get; set; } = "";
    public string LenMaxText { get; set; } = "";
    public int CrcLen { get; set; }
    public string CrcAlgo { get; set; } = "modbus";
    public string CrcEndian { get; set; } = "be";
}

public sealed class DraftRange
{
    public int Start { get; set; }
    public int Size { get; set; }
}
