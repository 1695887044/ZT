using System.Globalization;
using System.Text;
using RgvCollector.Config;

namespace RgvCollector.Protocols;

public sealed record FrameBuildResult(bool Ok, string Hex, int Bytes, string? Error);

/// <summary>
/// 按协议帧模板反向组装报文：写入帧头、参数值/固定值，自动计算长度字段与 CRC16。
/// 支持整字段参数、bits 位参数、固定字段值以及数字/HEX/枚举/开关等参数校验。
/// </summary>
public static class FrameBuilder
{
    public static string ParamKey(AssistantCommandParam p) =>
        p.BitIndex >= 0 ? $"{p.FieldIndex}.{p.BitIndex}" : p.FieldIndex.ToString();

    public static int DefaultFrameLength(FrameTemplate t)
    {
        int maxEnd = 0;
        foreach (var f in t.Fields ?? new List<FieldDef>())
        {
            if (f.Offset < 0 || f.Size <= 0 || f.Size > 8) continue;
            maxEnd = Math.Max(maxEnd, f.Offset + f.Size);
        }
        int matchLen = FrameParser.ExtractHexBytes(t.Match ?? "").Length;
        int matchEnd = Math.Max(0, t.MatchOffset) + matchLen;
        foreach (var fc in t.FixedChecks ?? new List<FixedCheck>())
        {
            if (string.IsNullOrWhiteSpace(fc.Hex)) continue;
            int fl = FrameParser.ExtractHexBytes(fc.Hex).Length;
            if (fl > 0) matchEnd = Math.Max(matchEnd, Math.Max(0, fc.Offset) + fl);
        }
        int crcLen = Math.Max(0, t.CrcLen);
        int len = Math.Max(maxEnd, matchEnd) + crcLen;
        if (t.LenSize > 0)
        {
            int headEnd = Math.Max(0, t.LenOffset) + t.LenSize;
            len = Math.Max(len, headEnd + crcLen);
        }
        if (len <= 0) len = 8;
        return Math.Min(len, 4096);
    }

    public static bool IsStructuralField(FieldDef f)
    {
        var kind = (f.Kind ?? "").Trim().ToLowerInvariant();
        if (kind is "match" or "length" or "crc") return true;
        var n = (f.Name ?? "").Trim();
        return n is "帧头" or "命令" or "数据长度" or "CRC16";
    }

    public static FrameBuildResult Build(ProtocolProfile profile, FrameTemplate template, int frameLengthOverride, AssistantCommand command, IReadOnlyDictionary<string, string>? values)
    {
        int crcLen = Math.Max(0, template.CrcLen);
        int frameLen = frameLengthOverride > 0 ? frameLengthOverride : DefaultFrameLength(template);
        if (frameLen < 2 || frameLen > 65535) return new FrameBuildResult(false, "", 0, "帧长度不合法");
        if (frameLen <= crcLen) return new FrameBuildResult(false, "", 0, "帧长度小于 CRC 长度");
        var frame = new byte[frameLen];

        var matchBytes = FrameParser.ExtractHexBytes(template.Match ?? "");
        int matchOffset = Math.Max(0, template.MatchOffset);
        if (matchOffset + matchBytes.Length > frameLen)
            return new FrameBuildResult(false, "", 0, $"匹配区域（偏移 {matchOffset}，{matchBytes.Length} 字节）超过帧长度 {frameLen}");
        if (matchBytes.Length > 0) Buffer.BlockCopy(matchBytes, 0, frame, matchOffset, matchBytes.Length);

        foreach (var fc in template.FixedChecks ?? new List<FixedCheck>())
        {
            if (string.IsNullOrWhiteSpace(fc.Hex)) continue;
            var fb = FrameParser.ExtractHexBytes(fc.Hex);
            if (fb.Length == 0) continue;
            int foff = Math.Max(0, fc.Offset);
            if (foff + fb.Length > frameLen)
                return new FrameBuildResult(false, "", 0, $"固定匹配条件（偏移 {foff}，{fb.Length} 字节）超过帧长度 {frameLen}");
            Buffer.BlockCopy(fb, 0, frame, foff, fb.Length);
        }

        values ??= new Dictionary<string, string>();
        var fields = template.Fields ?? new List<FieldDef>();

        var fixedByField = new Dictionary<int, string>();
        foreach (var ff in command.FixedFields ?? new List<AssistantFixedField>())
        {
            int? idx = ResolveFieldIndex(fields, ff.FieldIndex, ff.FieldName);
            if (idx == null) continue;
            if (IsStructuralField(fields[idx.Value])) continue;
            if (ff.BitIndex >= 0) continue; // 固定值只支持整字段
            fixedByField[idx.Value] = ff.Value ?? "";
        }

        var paramsByField = new Dictionary<int, List<AssistantCommandParam>>();
        var fieldOrder = new List<int>();
        foreach (var p in command.Params ?? new List<AssistantCommandParam>())
        {
            int? idx = ResolveFieldIndex(fields, p.FieldIndex, p.FieldName);
            if (idx == null)
            {
                var lbl0 = string.IsNullOrWhiteSpace(p.Label) ? (p.FieldName.Length > 0 ? p.FieldName : "参数") : p.Label;
                return new FrameBuildResult(false, "", 0, $"参数「{lbl0}」对应字段不存在，请重新编辑命令");
            }
            if (IsStructuralField(fields[idx.Value])) continue;
            if (!paramsByField.TryGetValue(idx.Value, out var list))
            {
                list = new List<AssistantCommandParam>();
                paramsByField[idx.Value] = list;
            }
            list.Add(p);
            if (!fieldOrder.Contains(idx.Value)) fieldOrder.Add(idx.Value);
        }
        foreach (var idx in fixedByField.Keys)
            if (!fieldOrder.Contains(idx)) fieldOrder.Add(idx);
        for (int idx = 0; idx < fields.Count; idx++)
        {
            if (!fieldOrder.Contains(idx) && !IsStructuralField(fields[idx]) && !string.IsNullOrWhiteSpace(fields[idx].DefaultValue))
                fieldOrder.Add(idx);
        }

        foreach (var idx in fieldOrder)
        {
            var field = fields[idx];
            int off = field.Offset;
            int size = field.Size;
            var allParams = paramsByField.TryGetValue(idx, out var plist) ? plist : new List<AssistantCommandParam>();
            var firstLabel = allParams.Count > 0
                ? (string.IsNullOrWhiteSpace(allParams[0].Label) ? field.Name : allParams[0].Label)
                : field.Name;
            if (size <= 0 || off < 0 || off + size > frameLen - crcLen)
                return new FrameBuildResult(false, "", 0, $"字段「{firstLabel}」偏移 {off}+{size} 超出帧长度（{frameLen}，CRC {crcLen} 字节）");

            bool isBits = string.Equals((field.Type ?? "").Trim(), "bits", StringComparison.OrdinalIgnoreCase);
            var bitParams = allParams.Where(p => p.BitIndex >= 0).ToList();
            var wholeParams = allParams.Where(p => p.BitIndex < 0).ToList();
            fixedByField.TryGetValue(idx, out var fixedVal);
            fixedVal ??= "";

            if (isBits && bitParams.Count > 0)
            {
                ulong mask = 0;
                bool any = false;
                if (wholeParams.Count > 0)
                {
                    var wp = wholeParams[0];
                    var wv = ResolveParamValue(wp, field, values, command);
                    if (!string.IsNullOrEmpty(wv))
                    {
                        var verr = ValidateParam(wp, field, wv);
                        if (verr != null) return new FrameBuildResult(false, "", 0, $"参数「{ParamLabel(wp, field)}」：{verr}");
                        wv = NormalizeForControl(wp, wv, out var nerr);
                        if (nerr != null) return new FrameBuildResult(false, "", 0, $"参数「{ParamLabel(wp, field)}」：{nerr}");
                        if (!TryParseBits(wv!, out mask))
                            return new FrameBuildResult(false, "", 0, $"参数「{ParamLabel(wp, field)}」：位值格式应为十进制掩码、0x 十六进制或逗号分隔位序号");
                        any = true;
                    }
                    else if (!string.IsNullOrEmpty(fixedVal))
                    {
                        if (!TryParseBits(fixedVal, out mask)) mask = 0;
                        any = true;
                    }
                }
                else if (!string.IsNullOrEmpty(fixedVal))
                {
                    if (!TryParseBits(fixedVal, out mask)) mask = 0;
                    any = true;
                }
                if (size < 8 && any && mask >= (1UL << (size * 8)))
                    return new FrameBuildResult(false, "", 0, $"字段「{firstLabel}」位掩码超出 {size * 8} 位范围");
                foreach (var bp in bitParams)
                {
                    int bitIdx = bp.BitIndex;
                    if (bitIdx < 0 || bitIdx >= size * 8)
                        return new FrameBuildResult(false, "", 0, $"参数「{ParamLabel(bp, field)}」位序号 {bitIdx} 超出字段范围");
                    var bv = ResolveParamValue(bp, field, values, command);
                    if (string.IsNullOrWhiteSpace(bv))
                    {
                        if (bp.Required) return new FrameBuildResult(false, "", 0, $"请填写参数「{ParamLabel(bp, field)}」");
                        continue;
                    }
                    if (!TryParseBool(bv, out bool on))
                        return new FrameBuildResult(false, "", 0, $"参数「{ParamLabel(bp, field)}」：开关值应为 true/false、1/0 或 是/否");
                    ulong bit = 1UL << bitIdx;
                    if (on) mask |= bit; else mask &= ~bit;
                    any = true;
                }
                if (any) WriteRawUInt(frame, off, size, mask, field.Endian);
                continue;
            }

            if (wholeParams.Count > 0)
            {
                var primary = wholeParams[0];
                var label = ParamLabel(primary, field);
                var value = ResolveParamValue(primary, field, values, command);
                if (string.IsNullOrEmpty(value) && !string.IsNullOrEmpty(fixedVal)) value = fixedVal;
                if (string.IsNullOrWhiteSpace(value))
                {
                    if (primary.Required) return new FrameBuildResult(false, "", 0, $"请填写参数「{label}」");
                    continue;
                }
                var verr = ValidateParam(primary, field, value);
                if (verr != null) return new FrameBuildResult(false, "", 0, $"参数「{label}」：{verr}");
                value = NormalizeForControl(primary, value, out var nerr);
                if (nerr != null) return new FrameBuildResult(false, "", 0, $"参数「{label}」：{nerr}");
                var werr = WriteField(frame, off, field, value!);
                if (werr != null) return new FrameBuildResult(false, "", 0, $"参数「{label}」：{werr}");
                continue;
            }

            if (!string.IsNullOrWhiteSpace(fixedVal))
            {
                var werr = WriteField(frame, off, field, fixedVal);
                if (werr != null) return new FrameBuildResult(false, "", 0, $"固定字段「{field.Name}」：{werr}");
                continue;
            }

            if (!IsStructuralField(field) && !string.IsNullOrWhiteSpace(field.DefaultValue))
            {
                var derr = WriteField(frame, off, field, field.DefaultValue);
                if (derr != null) return new FrameBuildResult(false, "", 0, $"字段「{field.Name}」默认值：{derr}");
            }
        }

        if (template.LenSize > 0 && !string.Equals(template.LenMode, "none", StringComparison.OrdinalIgnoreCase))
        {
            int lp = template.LenOffset;
            if (lp < 0) lp = frameLen + lp;
            if (lp < 0 || lp + template.LenSize > frameLen - crcLen)
                return new FrameBuildResult(false, "", 0, "长度字段位置超出帧范围，请检查帧长度或模板配置");
            long lenVal;
            string lenMode = (template.LenMode ?? "").Trim().ToLowerInvariant();
            if (lenMode == "total")
            {
                lenVal = frameLen;
            }
            else if (lenMode == "custom")
            {
                lenVal = frameLen - Math.Max(0, template.LenFixedOverhead);
                if (lenVal < 0) return new FrameBuildResult(false, "", 0, "自动计算的长度小于 0，请检查模板的固定不计入长度字节数或帧长度");
            }
            else if (lenMode == "check" || lenMode == "ignore")
            {
                lenVal = template.LenDefaultValue;
                if (lenMode == "check")
                {
                    if (template.LenAllowedValues != null && template.LenAllowedValues.Count > 0
                        && !template.LenAllowedValues.Contains((int)Math.Min(int.MaxValue, Math.Max(int.MinValue, lenVal))))
                        lenVal = template.LenAllowedValues[0];
                    if (template.LenMinValue.HasValue && lenVal < template.LenMinValue.Value) lenVal = template.LenMinValue.Value;
                    if (template.LenMaxValue.HasValue && lenVal > template.LenMaxValue.Value) lenVal = template.LenMaxValue.Value;
                }
            }
            else
            {
                lenVal = frameLen - (template.LenOffset + template.LenSize) - crcLen;
            }
            if (lenVal < 0) return new FrameBuildResult(false, "", 0, "自动计算的数据长度小于 0，请检查帧长度");
            WriteRawUInt(frame, lp, template.LenSize, (ulong)lenVal, template.LenEndian);
        }

        if (crcLen > 0 && !string.Equals(template.CrcAlgo, "none", StringComparison.OrdinalIgnoreCase))
        {
            var calc = Crc16.Compute(template.CrcAlgo, frame.AsSpan(0, frameLen - crcLen));
            if (calc == null) return new FrameBuildResult(false, "", 0, $"不支持的 CRC 算法：{template.CrcAlgo}");
            WriteRawUInt(frame, frameLen - crcLen, crcLen, (ulong)calc.Value, template.CrcEndian);
        }

        return new FrameBuildResult(true, FrameParser.BytesToHex(frame), frameLen, null);
    }

    private static int? ResolveFieldIndex(List<FieldDef> fields, int fieldIndex, string? fieldName)
    {
        if (fieldIndex >= 0 && fieldIndex < fields.Count)
        {
            if (string.IsNullOrWhiteSpace(fieldName) || string.Equals(fields[fieldIndex].Name, fieldName, StringComparison.Ordinal))
                return fieldIndex;
        }
        var byName = fields.FindIndex(f => string.Equals(f.Name, fieldName, StringComparison.Ordinal));
        return byName >= 0 ? byName : null;
    }

    private static string ParamLabel(AssistantCommandParam p, FieldDef field) =>
        string.IsNullOrWhiteSpace(p.Label) ? field.Name : p.Label;

    private static string ResolveParamValue(AssistantCommandParam p, FieldDef field, IReadOnlyDictionary<string, string> values, AssistantCommand cmd, int depth = 0)
    {
        var key = ParamKey(p);
        if (values.TryGetValue(key, out var v) && !string.IsNullOrEmpty(v)) return v;
        if (p.BitIndex < 0 && values.TryGetValue(p.FieldIndex.ToString(), out var legacy) && !string.IsNullOrEmpty(legacy)) return legacy;
        if (p.DefaultMode == "param" && !string.IsNullOrWhiteSpace(p.DefaultParamKey))
        {
            if (values.TryGetValue(p.DefaultParamKey, out var refv) && !string.IsNullOrEmpty(refv)) return refv;
            if (depth < 6)
            {
                var refParam = cmd.Params?.FirstOrDefault(x => ParamKey(x) == p.DefaultParamKey);
                if (refParam != null)
                {
                    var rv = ResolveParamValue(refParam, field, values, cmd, depth + 1);
                    if (!string.IsNullOrEmpty(rv)) return rv;
                }
            }
        }
        if (p.DefaultMode == "last" && cmd.LastValues.TryGetValue(key, out var lastv) && !string.IsNullOrEmpty(lastv)) return lastv;
        if (!string.IsNullOrEmpty(p.DefaultValue)) return p.DefaultValue;
        if (p.DefaultMode == "param" && !string.IsNullOrWhiteSpace(p.DefaultParamKey)
            && values.TryGetValue(p.DefaultParamKey, out var refv2)) return refv2 ?? "";
        return "";
    }

    private static string? ValidateParam(AssistantCommandParam p, FieldDef field, string value)
    {
        var control = (p.ControlType ?? "").Trim().ToLowerInvariant();
        if (control == "enum" && !string.IsNullOrWhiteSpace(p.EnumOptions))
        {
            var keys = ParseOptionKeys(p.EnumOptions);
            if (keys.Count > 0 && !keys.Contains(value.Trim()))
                return $"值必须在选项 {string.Join("/", keys)} 中";
        }
        if ((control == "number" || control == "") && (!string.IsNullOrWhiteSpace(p.MinValue) || !string.IsNullOrWhiteSpace(p.MaxValue)))
        {
            if (!double.TryParse(value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var num))
                return "请输入有效数字";
            if (double.TryParse(p.MinValue, NumberStyles.Float, CultureInfo.InvariantCulture, out var min) && num < min)
                return $"不能小于 {p.MinValue}";
            if (double.TryParse(p.MaxValue, NumberStyles.Float, CultureInfo.InvariantCulture, out var max) && num > max)
                return $"不能大于 {p.MaxValue}";
        }
        return null;
    }

    private static string? NormalizeForControl(AssistantCommandParam p, string value, out string? error)
    {
        error = null;
        if (string.Equals(p.ControlType, "switch", StringComparison.OrdinalIgnoreCase))
        {
            if (!TryParseBool(value, out bool on))
            {
                error = "开关值应为 true/false、1/0 或 是/否";
                return value;
            }
            return on ? "1" : "0";
        }
        return value;
    }

    private static List<string> ParseOptionKeys(string options)
    {
        var keys = new List<string>();
        foreach (var line in options.Split(new[] { '\n', '\r', ';', '；' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var eq = line.IndexOf('=');
            keys.Add((eq >= 0 ? line[..eq] : line).Trim());
        }
        return keys;
    }

    private static bool TryParseBool(string value, out bool on)
    {
        var s = value.Trim().ToLowerInvariant();
        switch (s)
        {
            case "1": case "true": case "on": case "yes": case "是": on = true; return true;
            case "0": case "false": case "off": case "no": case "否": on = false; return true;
            default: on = false; return false;
        }
    }

    private static string? WriteField(byte[] frame, int off, FieldDef field, string value)
    {
        int size = field.Size;
        string type = (field.Type ?? "").Trim().ToLowerInvariant();
        switch (type)
        {
            case "bytes":
            case "hex":
            {
                var bytes = FrameParser.ExtractHexBytes(value);
                if (bytes.Length != size)
                    return $"需要 {size} 字节十六进制（当前 {bytes.Length} 字节）";
                Buffer.BlockCopy(bytes, 0, frame, off, size);
                return null;
            }
            case "ascii":
            case "string":
            {
                var bytes = Encoding.UTF8.GetBytes(value);
                if (bytes.Length > size) return $"文本超过 {size} 字节";
                Buffer.BlockCopy(bytes, 0, frame, off, bytes.Length);
                return null;
            }
            case "bits":
            {
                if (!TryParseBits(value, out var mask))
                    return "位值格式应为十进制掩码、0x 十六进制或逗号分隔的位序号";
                if (size < 8 && (size <= 0 || mask >= (1UL << (size * 8))))
                    return $"位掩码超出 {size * 8} 位范围";
                WriteRawUInt(frame, off, size, mask, field.Endian);
                return null;
            }
            case "f32":
            {
                if (size != 4) return "32 位浮点需要 4 字节";
                if (!double.TryParse(value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var fv))
                    return "请输入有效数字";
                var be = new byte[4];
                int bits = BitConverter.SingleToInt32Bits((float)fv);
                be[0] = (byte)(bits >> 24); be[1] = (byte)(bits >> 16); be[2] = (byte)(bits >> 8); be[3] = (byte)bits;
                var stored = FrameParser.ApplyEndian(be, field.Endian);
                Buffer.BlockCopy(stored, 0, frame, off, 4);
                return null;
            }
            case "i":
            case "u":
            default:
            {
                if (!double.TryParse(value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var num))
                    return "请输入有效数字";
                double scale = field.Scale;
                if (!double.IsFinite(scale) || scale == 0) scale = 1;
                double rawD = scale == 1 ? num : num / scale;
                int bitsCount = size * 8;
                if (bitsCount <= 0 || bitsCount > 64) return "字段长度不合法";
                ulong raw;
                if (type == "i")
                {
                    double rounded = Math.Round(rawD);
                    double min = -Math.Pow(2, bitsCount - 1);
                    double max = Math.Pow(2, bitsCount - 1) - 1;
                    if (rounded < min || rounded > max) return $"有符号数值超出 {bitsCount} 位范围";
                    long sv = (long)rounded;
                    raw = bitsCount == 64 ? unchecked((ulong)sv) : (ulong)(sv & ((1L << bitsCount) - 1));
                }
                else
                {
                    double rounded = Math.Round(rawD);
                    double max = bitsCount == 64 ? ulong.MaxValue : Math.Pow(2, bitsCount) - 1;
                    if (rounded < 0 || rounded > max) return $"无符号数值超出 {bitsCount} 位范围";
                    raw = (ulong)rounded;
                }
                WriteRawUInt(frame, off, size, raw, field.Endian);
                return null;
            }
        }
    }

    private static bool TryParseBits(string value, out ulong mask)
    {
        mask = 0;
        var s = value.Trim();
        if (s.Length == 0) return false;
        if (s.Contains(','))
        {
            foreach (var part in s.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (!int.TryParse(part, out var idx) || idx < 0 || idx >= 64) return false;
                mask |= 1UL << idx;
            }
            return true;
        }
        if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            return ulong.TryParse(s[2..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out mask);
        return ulong.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out mask);
    }

    /// <summary>写入数值：与 FrameParser.ReadUInt 的读取方式对应（le=小端，其余按大端/交换规则）。</summary>
    private static void WriteRawUInt(byte[] frame, int off, int size, ulong value, string? endian)
    {
        var be = new byte[size];
        for (int i = size - 1; i >= 0; i--)
        {
            be[i] = (byte)(value & 0xFF);
            value >>= 8;
        }
        var mode = (endian ?? "be").ToLowerInvariant();
        byte[] stored;
        if (mode == "le")
        {
            stored = (byte[])be.Clone();
            Array.Reverse(stored);
        }
        else
        {
            stored = FrameParser.ApplyEndian(be, mode);
        }
        Buffer.BlockCopy(stored, 0, frame, off, Math.Min(size, stored.Length));
    }
}
