namespace RgvCollector.Protocols;

/// <summary>协议配置模型，字段命名与参考页「报文解析器」导出的 JSON 保持一致。</summary>
public sealed class ProtocolDocument
{
    public string App { get; set; } = "frame-parser";
    public int Schema { get; set; } = 3;
    public string ActiveProfile { get; set; } = "";
    public List<ProtocolProfile> Profiles { get; set; } = new();
}

public sealed class ProtocolProfile
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>每行提取正则（仅手动调试 / 按行文本解析时使用）。</summary>
    public string LineRegex { get; set; } = "";
    public bool LineRegexSkip { get; set; }
    /// <summary>服务端扩展字段：用作设备标识（小车ID）的字段名，留空则始终使用远端 IP。</summary>
    public string DeviceIdField { get; set; } = "";
    public List<FrameTemplate> Templates { get; set; } = new();
}

public sealed class FrameTemplate
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Direction { get; set; } = "";
    /// <summary>帧标识，空格分隔的十六进制，如 "C5 56"。</summary>
    public string Match { get; set; } = "";
    /// <summary>帧标识在帧内的起始偏移（字节），默认 0 表示帧开头；大于 0 表示在帧内固定位置严格匹配。</summary>
    public int MatchOffset { get; set; }
    /// <summary>额外的固定匹配条件（可多段、任意偏移），命中帧标识后逐一严格校验。</summary>
    public List<FixedCheck> FixedChecks { get; set; } = new();
    /// <summary>帧标识正则（可选），支持 /pattern/flags 写法。</summary>
    public string MatchRegex { get; set; } = "";
    /// <summary>header：识别帧头后按长度字段切帧；frame：正则匹配整帧。</summary>
    public string RegexMode { get; set; } = "header";
    public int LenOffset { get; set; }
    public int LenSize { get; set; }
    public string LenEndian { get; set; } = "be";
    /// <summary>payload：数据区长度；total：整帧长度；custom：按勾选计入长度的字节数；check：仅校验允许值不切帧；ignore：忽略（不切帧不校验）；none：无长度字段。</summary>
    public string LenMode { get; set; } = "payload";
    /// <summary>仅 LenMode=custom 使用：不计入长度的固定字节数（整帧长度 = 长度字段值 + 该字节数）。</summary>
    public int LenFixedOverhead { get; set; }
    /// <summary>仅 LenMode=custom 使用：示例规划中标记为“计入长度”的区段，用于界面展示。</summary>
    public List<LenCountRange> LenCountRanges { get; set; } = new();
    /// <summary>长度字段允许值列表（可空）；非空时解析值必须命中其中之一。</summary>
    public List<int> LenAllowedValues { get; set; } = new();
    /// <summary>长度字段最小值约束（可空）。</summary>
    public int? LenMinValue { get; set; }
    /// <summary>长度字段最大值约束（可空）。</summary>
    public int? LenMaxValue { get; set; }
    /// <summary>组帧时写入的默认长度值（用于 check / ignore 模式，取示例报文中的长度值）。</summary>
    public int LenDefaultValue { get; set; }
    public int CrcLen { get; set; }
    public string CrcAlgo { get; set; } = "modbus";
    public string CrcEndian { get; set; } = "be";
    public string Note { get; set; } = "";
    public List<FieldDef> Fields { get; set; } = new();
}

public sealed class FieldDef
{
    public string Name { get; set; } = "";
    /// <summary>字段偏移，负数表示从帧尾倒数。</summary>
    public int Offset { get; set; }
    public int Size { get; set; }
    /// <summary>u / i / f32 / hex / ascii / string / bits</summary>
    public string Type { get; set; } = "u";
    /// <summary>be=ABCD 大端 / le=DCBA 小端 / badc=BADC 字节交换 / cdab=CDAB 字交换</summary>
    public string Endian { get; set; } = "be";
    public string Unit { get; set; } = "";
    public double Scale { get; set; } = 1;
    public string EnumText { get; set; } = "";
    public string Note { get; set; } = "";
    /// <summary>字段默认值（用于组帧/命令模板占位参数，取示例报文中的值）；空表示按类型默认。</summary>
    public string DefaultValue { get; set; } = "";
    /// <summary>结构角色：match=固定匹配段，length=长度字段，crc=校验尾；空或 normal 表示普通字段。</summary>
    public string Kind { get; set; } = "";
    public List<BitDef>? BitList { get; set; }
}

/// <summary>固定匹配条件：在帧内指定偏移处严格匹配一段十六进制字节。</summary>
public sealed class FixedCheck
{
    public int Offset { get; set; }
    public string Hex { get; set; } = "";
    public string Name { get; set; } = "";
}

public sealed class BitDef
{
    public int Index { get; set; }
    public string Name { get; set; } = "";
    public string On { get; set; } = "";
    public string Off { get; set; } = "";
}

public sealed class LenCountRange
{
    public int Offset { get; set; }
    public int Size { get; set; }
}

/* ================= 解析结果 DTO ================= */

public sealed class ParsedBit
{
    public int Index { get; set; }
    public string Name { get; set; } = "";
    public int Value { get; set; }
    public string On { get; set; } = "";
    public string Off { get; set; } = "";
}

public sealed class ParsedField
{
    public string Name { get; set; } = "";
    public int Index { get; set; }
    public int Offset { get; set; }
    public int Size { get; set; }
    public string Type { get; set; } = "";
    public string RawHex { get; set; } = "";
    public string Main { get; set; } = "";
    public string Sub { get; set; } = "";
    public string Note { get; set; } = "";
    public bool Missing { get; set; }
    public double? Num { get; set; }
    /// <summary>缩放前的原始数值，用于提取设备标识等。</summary>
    public double? RawNum { get; set; }
    public List<ParsedBit>? Bits { get; set; }
}

public sealed class ParsedFrame
{
    public long Id { get; set; }
    public string ProtocolId { get; set; } = "";
    public string DeviceKey { get; set; } = "";
    public long Timestamp { get; set; }
    public string TimeText { get; set; } = "";
    public string TemplateId { get; set; } = "";
    public string TemplateName { get; set; } = "";
    public string Direction { get; set; } = "";
    public string RawHex { get; set; } = "";
    public int Length { get; set; }
    public string? CrcStatus { get; set; }
    public int? CrcCalc { get; set; }
    public int? CrcActual { get; set; }
    public List<string> Errors { get; set; } = new();
    public List<ParsedField> Fields { get; set; } = new();
    /// <summary>从协议设备标识字段解析出的小车 ID 文本，未提取到为空。</summary>
    public string DeviceIdText { get; set; } = "";
}
