using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace RgvCollector.Protocols;

/// <summary>
/// 报文解析引擎：切帧（粘包/半包）、CRC 校验、字段表解码。
/// 解析规则与参考页「报文解析器」保持一致，便于协议配置互通。
/// </summary>
public static class FrameParser
{
    static FrameParser()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    private static readonly RegexOptions BaseRegexOptions = RegexOptions.Compiled | RegexOptions.CultureInvariant;
    private static readonly ConcurrentDictionary<string, Regex?> RegexCache = new();
    private static readonly ConcurrentDictionary<string, int> RegexHintCache = new();
    private static readonly ConcurrentDictionary<string, byte[]> MatchBytesCache = new();

    public sealed class RawFrame
    {
        public FrameTemplate? Template { get; set; }
        public byte[] Bytes { get; set; } = Array.Empty<byte>();
        public List<string> Errors { get; set; } = new();
        public bool Unmatched { get; set; }
        public bool MatchedByRegex { get; set; }
    }

    public sealed class SegmentResult
    {
        public List<RawFrame> Frames { get; set; } = new();
        public int Consumed { get; set; }
    }

    private sealed class MatchResult
    {
        public FrameTemplate Template { get; set; } = null!;
        public bool MatchedByRegex { get; set; }
        public byte[]? FrameBytes { get; set; }
    }

    private sealed class HexTextCache
    {
        private readonly byte[] _bytes;
        private readonly int _len;
        private string? _compact;
        private string? _spaced;

        public HexTextCache(byte[] bytes, int len) { _bytes = bytes; _len = len; }

        public string Compact
        {
            get
            {
                if (_compact != null) return _compact;
                var chars = new char[_len * 2];
                const string hex = "0123456789ABCDEF";
                for (int i = 0; i < _len; i++)
                {
                    var b = _bytes[i];
                    chars[i * 2] = hex[b >> 4];
                    chars[i * 2 + 1] = hex[b & 0xF];
                }
                _compact = new string(chars);
                return _compact;
            }
        }

        public string Spaced
        {
            get
            {
                if (_spaced != null) return _spaced;
                if (_len == 0) return _spaced = "";
                var sb = new StringBuilder(_len * 3);
                const string hex = "0123456789ABCDEF";
                for (int i = 0; i < _len; i++)
                {
                    var b = _bytes[i];
                    sb.Append(hex[b >> 4]);
                    sb.Append(hex[b & 0xF]);
                    sb.Append(' ');
                }
                _spaced = sb.ToString();
                return _spaced;
            }
        }
    }

    /* ================= 切帧 ================= */

    public static SegmentResult Segment(byte[] bytes, int length, IReadOnlyList<FrameTemplate> templates, bool final, bool flushCheckTail = false)
    {
        var result = new SegmentResult();
        if (length <= 0 || templates.Count == 0) return result;

        var cache = new HexTextCache(bytes, length);
        int i = 0;
        int guard = 0;
        while (i < length && guard++ < 200000)
        {
            var mt = MatchTemplate(bytes, length, i, templates, cache);
            if (mt == null)
            {
                int j = i + 1;
                while (j < length && MatchTemplate(bytes, length, j, templates, cache) == null) j++;
                if (j >= length && !final)
                {
                    // 未匹配到任何帧头时不再固定扣留 16 字节：只保留可能是「半截帧头」的尾部，
                    // 其余字节按到达原样立即输出，避免把定长帧切成 96 + 16 这类错位条目。
                    int keep = PartialHeaderTail(bytes, i, length, templates);
                    int emit = length - i - keep;
                    if (emit > 0) result.Frames.Add(UnmatchedFrame(bytes, i, emit));
                    i = length - keep;
                    break;
                }
                result.Frames.Add(UnmatchedFrame(bytes, i, j - i));
                i = j;
                continue;
            }

            var t = mt.Template;
            bool byFrameRegex = t.RegexMode == "frame" && mt.MatchedByRegex;
            bool noLenField = t.LenSize <= 0 || t.LenMode is "none" or "check" or "ignore";
            int? total;
            bool bad = false;
            if (byFrameRegex)
            {
                total = mt.FrameBytes!.Length;
            }
            else
            {
                var ft = FrameTotal(bytes, length, i, t);
                total = ft.Total;
                bad = ft.Bad;
            }

            if (total == null)
            {
                int k = i + 1;
                while (k < length && MatchTemplate(bytes, length, k, templates, cache) == null) k++;
                if (k >= length && !final && !flushCheckTail) break; // 等下一个帧头再切
                var errs = new List<string>();
                if (byFrameRegex) errs.Add("正则没有匹配出整帧，已按下一帧头切分");
                else if (!noLenField) errs.Add(bad ? "长度字段异常，已按下一帧头切分" : "缺少长度字段，已按下一帧头切分");
                result.Frames.Add(new RawFrame { Template = t, Bytes = Slice(bytes, i, k - i), Errors = errs });
                i = k;
                continue;
            }

            int avail = length - i;
            if (total.Value > avail && !final) break; // 半帧，等更多字节
            int take = Math.Min(total.Value, avail);
            var frame = new RawFrame
            {
                Template = t,
                Bytes = byFrameRegex ? mt.FrameBytes!.ToArray() : Slice(bytes, i, take)
            };
            if (total.Value > avail)
                frame.Errors.Add($"帧被截断：应为 {total.Value} 字节，实际只有 {avail}");
            result.Frames.Add(frame);
            i += take;
        }
        result.Consumed = i;
        return result;
    }

    private static RawFrame UnmatchedFrame(byte[] bytes, int start, int count) => new()
    {
        Template = null,
        Bytes = Slice(bytes, start, count),
        Unmatched = true,
        Errors = new List<string> { "未匹配到已知帧头" }
    };

    private static byte[] Slice(byte[] bytes, int start, int count)
    {
        var arr = new byte[count];
        Buffer.BlockCopy(bytes, start, arr, 0, count);
        return arr;
    }

    /// <summary>
    /// 缓冲区末尾可能只是「半截帧头」的字节数：只保留真正的帧头前缀重叠（0 表示没有），
    /// 让等待更多数据时不会扣留正常的数据段。
    /// </summary>
    private static int PartialHeaderTail(byte[] bytes, int start, int end, IReadOnlyList<FrameTemplate> templates)
    {
        int available = end - start;
        if (available <= 0) return 0;

        int keep = 0;
        foreach (var t in templates)
        {
            if (!string.IsNullOrWhiteSpace(t.MatchRegex)) continue;
            keep = Math.Max(keep, PatternTailOverlap(bytes, start, end, GetMatchBytes(t.Match)));
            foreach (var fc in t.FixedChecks ?? new List<FixedCheck>())
            {
                if (string.IsNullOrWhiteSpace(fc.Hex)) continue;
                keep = Math.Max(keep, PatternTailOverlap(bytes, start, end, GetMatchBytes(fc.Hex)));
            }
        }

        return Math.Min(keep, available);
    }

    private static int PatternTailOverlap(byte[] bytes, int start, int end, byte[] pattern)
    {
        if (pattern.Length <= 1) return 0;

        int max = Math.Min(pattern.Length - 1, end - start);
        for (int k = max; k >= 1; k--)
        {
            bool ok = true;
            for (int m = 0; m < k; m++)
            {
                if (bytes[end - k + m] != pattern[m]) { ok = false; break; }
            }
            if (ok) return k;
        }

        return 0;
    }

    private static MatchResult? MatchTemplate(byte[] bytes, int len, int i, IReadOnlyList<FrameTemplate> templates, HexTextCache cache)
    {
        foreach (var t in templates)
        {
            if (!string.IsNullOrWhiteSpace(t.MatchRegex))
            {
                var re = GetStickyRegex(t.MatchRegex);
                if (re == null) continue;
                int hint = GetFirstByteHint(t.MatchRegex);
                if (hint >= 0 && bytes[i] != hint) continue;

                string? matched = null;
                int off = i * 2;
                var compact = cache.Compact;
                if (off <= compact.Length)
                {
                    var m = re.Match(compact, off);
                    if (m.Success && m.Index == off) matched = m.Value;
                }
                if (matched == null)
                {
                    int soff = i * 3;
                    var spaced = cache.Spaced;
                    if (soff <= spaced.Length)
                    {
                        var m2 = re.Match(spaced, soff);
                        if (m2.Success && m2.Index == soff) matched = m2.Value;
                    }
                }
                if (matched != null)
                {
                    if (t.RegexMode == "frame")
                    {
                        var fb = ExtractHexBytes(matched);
                        if (fb.Length == 0) continue;
                        return new MatchResult { Template = t, MatchedByRegex = true, FrameBytes = fb };
                    }
                    if (matched.Length == 0) continue;
                    return new MatchResult { Template = t, MatchedByRegex = true };
                }
                continue;
            }

            var pattern = GetMatchBytes(t.Match);
            int moff = Math.Max(0, t.MatchOffset);
            bool hasAnyPattern = false;
            bool ok = true;
            if (pattern.Length > 0)
            {
                hasAnyPattern = true;
                if (i + moff + pattern.Length > len) ok = false;
                else
                {
                    for (int k = 0; k < pattern.Length; k++)
                    {
                        if (bytes[i + moff + k] != pattern[k]) { ok = false; break; }
                    }
                }
            }
            if (ok)
            {
                foreach (var fc in t.FixedChecks ?? new List<FixedCheck>())
                {
                    if (string.IsNullOrWhiteSpace(fc.Hex)) continue;
                    var fp = GetMatchBytes(fc.Hex);
                    if (fp.Length == 0) continue;
                    hasAnyPattern = true;
                    int fOff = i + Math.Max(0, fc.Offset);
                    if (fOff + fp.Length > len) { ok = false; break; }
                    for (int k = 0; k < fp.Length; k++)
                    {
                        if (bytes[fOff + k] != fp[k]) { ok = false; break; }
                    }
                    if (!ok) break;
                }
            }
            if (ok && hasAnyPattern) return new MatchResult { Template = t, MatchedByRegex = false };
        }
        return null;
    }

    private static (int? Total, bool Bad) FrameTotal(byte[] bytes, int len, int i, FrameTemplate t)
    {
        if (t.LenSize <= 0 || t.LenMode is "none" or "check" or "ignore") return (null, false);
        int lp = i + t.LenOffset;
        if (lp < 0 || lp + t.LenSize > len) return (null, false);
        ulong v = ReadUInt(bytes, lp, t.LenSize, t.LenEndian);
        if (t.LenMode == "custom")
        {
            if (v > 8192) return (null, true);
            long total = (long)v + Math.Max(0, t.LenFixedOverhead);
            if (total <= 0 || total > 65535) return (null, true);
            return ((int)total, false);
        }
        if (t.LenMode == "total")
        {
            if (v < (ulong)(t.LenSize + 1) || v > 65535) return (null, true);
            return ((int)v, false);
        }
        if (v > 8192) return (null, true);
        int headEnd = t.LenOffset + t.LenSize;
        return ((int)(headEnd + (long)v + t.CrcLen), false);
    }

    public static Regex? GetStickyRegex(string? src)
    {
        src = (src ?? "").Trim();
        if (src.Length == 0) return null;
        return RegexCache.GetOrAdd(src, key =>
        {
            string body = key;
            bool ignoreCase = true;
            if (body.StartsWith('/'))
            {
                int last = body.LastIndexOf('/');
                if (last > 0)
                {
                    var flags = body[(last + 1)..];
                    body = body[1..last];
                    ignoreCase = flags.Contains('i', StringComparison.OrdinalIgnoreCase);
                }
            }
            if (body.StartsWith('^')) body = body[1..];
            try
            {
                var opts = BaseRegexOptions | (ignoreCase ? RegexOptions.IgnoreCase : RegexOptions.None);
                return new Regex(@"\G(?:" + body + ")", opts);
            }
            catch
            {
                return null;
            }
        });
    }

    private static int GetFirstByteHint(string src)
    {
        src = (src ?? "").Trim();
        if (src.Length == 0) return -1;
        return RegexHintCache.GetOrAdd(src, key =>
        {
            string body = key;
            if (body.StartsWith('/'))
            {
                int last = body.LastIndexOf('/');
                if (last > 0) body = body[1..last];
            }
            if (body.StartsWith('^')) body = body[1..];
            if (body.Length >= 2 && IsHex(body[0]) && IsHex(body[1]))
                return int.Parse(body[..2], NumberStyles.HexNumber);
            return -1;
        });
    }

    public static byte[] GetMatchBytes(string? match)
    {
        match = (match ?? "").Trim();
        if (match.Length == 0) return Array.Empty<byte>();
        return MatchBytesCache.GetOrAdd(match, key =>
        {
            var list = new List<byte>();
            foreach (var tok in key.Split(new[] { ' ', '\t', ',', ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (byte.TryParse(tok, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b)) list.Add(b);
            }
            return list.ToArray();
        });
    }

    private static bool IsHex(char c) =>
        (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

    /* ================= 十六进制文本提取 ================= */

    /// <summary>从文本中提取十六进制字节，兼容空格、逗号、分号、[时间戳]、0x 前缀与连续写法。</summary>
    public static byte[] ExtractHexBytes(string line)
    {
        if (string.IsNullOrEmpty(line)) return Array.Empty<byte>();
        var s = Regex.Replace(line, @"\[[^\]]*\]", " ");
        s = s.Replace(',', ' ').Replace(';', ' ');
        var tokens = s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var list = new List<byte>();
        foreach (var rawTok in tokens)
        {
            var t = rawTok.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? rawTok[2..] : rawTok;
            if (t.Length < 2 || t.Length % 2 != 0 || t.Length > 65536) continue;
            bool allHex = true;
            for (int i = 0; i < t.Length; i++) if (!IsHex(t[i])) { allHex = false; break; }
            if (!allHex) continue;
            for (int j = 0; j < t.Length; j += 2)
                list.Add(byte.Parse(t.AsSpan(j, 2), NumberStyles.HexNumber));
        }
        return list.ToArray();
    }

    /// <summary>
    /// 严格解析发送用 HEX 文本：允许空白、逗号、分号分隔与 0x 前缀；
    /// 遇到非法字符或半个字节立即返回错误，绝不静默跳过，保证"发出去的就是输入的内容"。
    /// </summary>
    public static (byte[] Bytes, string? Error) ParseHexStrict(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return (Array.Empty<byte>(), "请填写报文内容");
        var list = new List<byte>();
        int i = 0;
        while (i < text.Length)
        {
            char c = text[i];
            if (char.IsWhiteSpace(c) || c == ',' || c == ';') { i++; continue; }
            if (c == '0' && i + 1 < text.Length && (text[i + 1] == 'x' || text[i + 1] == 'X'))
            {
                if (i + 3 >= text.Length || !IsHex(text[i + 2]) || !IsHex(text[i + 3]))
                    return (Array.Empty<byte>(), $"第 {i + 1} 个字符处的 0x 后需要两个十六进制字符");
                list.Add(Convert.ToByte(text.Substring(i + 2, 2), 16));
                i += 4;
                continue;
            }
            if (!IsHex(c))
                return (Array.Empty<byte>(), $"第 {i + 1} 个字符「{c}」不是合法的十六进制字符，只支持 0-9、A-F、空格、换行、逗号、分号与 0x 前缀");
            if (i + 1 >= text.Length || !IsHex(text[i + 1]))
                return (Array.Empty<byte>(), $"第 {i + 1} 个字符处的十六进制字符不成对（半个字节）");
            list.Add(Convert.ToByte(text.Substring(i, 2), 16));
            i += 2;
        }
        if (list.Count == 0) return (Array.Empty<byte>(), "未识别到有效的十六进制报文");
        return (list.ToArray(), null);
    }

    /* ================= 帧解析 ================= */

    public sealed record CrcCheck(bool Ok, int Calc, int Actual, string? Reason = null);

    private static void ValidateLengthRules(FrameTemplate t, byte[] frame, List<string> errors)
    {
        if (t.LenSize <= 0) return;
        string mode = (t.LenMode ?? "").Trim().ToLowerInvariant();
        if (mode == "none" || mode == "ignore") return;
        bool hasRules = (t.LenAllowedValues != null && t.LenAllowedValues.Count > 0)
            || t.LenMinValue.HasValue || t.LenMaxValue.HasValue;
        if (!hasRules && mode != "check") return;
        int lp = t.LenOffset;
        if (lp < 0 || lp + t.LenSize > frame.Length)
        {
            errors.Add("长度字段超出帧范围");
            return;
        }
        ulong raw = ReadUInt(frame, lp, t.LenSize, t.LenEndian);
        long val = raw > long.MaxValue ? long.MaxValue : (long)raw;
        if (!hasRules) return;
        if (t.LenAllowedValues != null && t.LenAllowedValues.Count > 0
            && !(raw <= int.MaxValue && t.LenAllowedValues.Contains((int)raw)))
        {
            errors.Add($"长度字段值 {val} 不在允许值 [{string.Join(", ", t.LenAllowedValues)}] 中");
        }
        if (t.LenMinValue.HasValue && val < t.LenMinValue.Value)
            errors.Add($"长度字段值 {val} 小于最小值 {t.LenMinValue.Value}");
        if (t.LenMaxValue.HasValue && val > t.LenMaxValue.Value)
            errors.Add($"长度字段值 {val} 大于最大值 {t.LenMaxValue.Value}");
    }

    public static CrcCheck? CheckCrc(FrameTemplate t, byte[] frame)
    {
        if (t.CrcLen <= 0 || string.Equals(t.CrcAlgo, "none", StringComparison.OrdinalIgnoreCase)) return null;
        if (frame.Length < t.CrcLen + 2) return new CrcCheck(false, 0, 0, "帧长不足，无法校验");
        var body = frame.AsSpan(0, frame.Length - t.CrcLen);
        ulong actual = ReadUInt(frame, frame.Length - t.CrcLen, t.CrcLen, t.CrcEndian);
        var calc = Crc16.Compute(t.CrcAlgo, body);
        if (calc == null) return null;
        return new CrcCheck(calc.Value == (int)actual, calc.Value, (int)actual);
    }

    public static ParsedFrame ParseFrame(ProtocolProfile profile, RawFrame raw, long timestampMs)
    {
        var f = new ParsedFrame
        {
            ProtocolId = profile.Id,
            Timestamp = timestampMs,
            TimeText = DateTimeOffset.FromUnixTimeMilliseconds(timestampMs).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff"),
            RawHex = BytesToHex(raw.Bytes),
            Length = raw.Bytes.Length,
            Errors = new List<string>(raw.Errors)
        };
        if (raw.Template != null)
        {
            var t = raw.Template;
            f.TemplateId = t.Id;
            f.TemplateName = t.Name;
            f.Direction = t.Direction;
            var crc = CheckCrc(t, raw.Bytes);
            if (crc != null)
            {
                f.CrcStatus = crc.Ok ? "ok" : "fail";
                f.CrcCalc = crc.Calc;
                f.CrcActual = crc.Actual;
                if (!crc.Ok)
                {
                    f.Errors.Add(crc.Reason ?? $"CRC 校验失败：计算值 0x{crc.Calc:X4}，帧内值 0x{crc.Actual:X4}");
                }
            }
            ValidateLengthRules(t, raw.Bytes, f.Errors);
            f.Fields = DecodeFields(t, raw.Bytes);
            f.DeviceIdText = ExtractDeviceId(profile, f);
        }
        return f;
    }

    public static ParsedFrame ParseFrame(ProtocolProfile profile, FrameTemplate template, byte[] frameBytes, long timestampMs)
        => ParseFrame(profile, new RawFrame { Template = template, Bytes = frameBytes }, timestampMs);

    private static string ExtractDeviceId(ProtocolProfile profile, ParsedFrame frame)
        => ExtractFieldValue(frame.Fields, profile.DeviceIdField);

    /// <summary>从已解析字段中取指定字段名作为设备标识文本（数值取原始数值，字符串取主值）。</summary>
    public static string ExtractFieldValue(IReadOnlyList<ParsedField> fields, string? fieldName)
    {
        fieldName = (fieldName ?? "").Trim();
        if (fieldName.Length == 0) return "";
        var fld = fields.FirstOrDefault(x =>
            !x.Missing && string.Equals(x.Name, fieldName, StringComparison.OrdinalIgnoreCase));
        if (fld == null) return "";
        if (fld.RawNum is double n && double.IsFinite(n))
        {
            if (Math.Abs(n - Math.Round(n)) < 1e-9) return ((long)Math.Round(n)).ToString(CultureInfo.InvariantCulture);
            return n.ToString("G15", CultureInfo.InvariantCulture);
        }
        var text = (fld.Main ?? "").Trim();
        if (text.Length == 0 || text == "—" || text == "（空）") return "";
        return text;
    }

    /* ================= 字段解码 ================= */

    public static List<ParsedField> DecodeFields(FrameTemplate t, byte[] bytes)
    {
        var output = new List<ParsedField>();
        int total = bytes.Length;
        for (int idx = 0; idx < t.Fields.Count; idx++)
        {
            var f = t.Fields[idx];
            int off = f.Offset;
            if (off < 0) off = total + off;
            int size = Math.Max(0, f.Size);
            var outField = new ParsedField
            {
                Name = f.Name,
                Index = idx,
                Offset = off,
                Size = size,
                Type = string.IsNullOrWhiteSpace(f.Type) ? "u" : f.Type,
                Note = f.Note ?? ""
            };
            if (size == 0 || off < 0 || off + size > total)
            {
                outField.Missing = true;
                outField.Main = "—";
                if (string.IsNullOrEmpty(outField.Note)) outField.Note = "超出帧长";
                output.Add(outField);
                continue;
            }

            var bs = new byte[size];
            Buffer.BlockCopy(bytes, off, bs, 0, size);
            outField.RawHex = BytesToHex(bs);
            var ob = ApplyEndian(bs, f.Endian);
            var enums = ParseEnums(f.EnumText);
            string type = outField.Type;

            if (type == "hex")
            {
                outField.Main = "0x" + outField.RawHex.Replace(" ", "");
                if (size <= 6)
                {
                    var v = ReadUInt(ob, 0, size, "be");
                    outField.Sub = v.ToString(CultureInfo.InvariantCulture);
                    outField.RawNum = v;
                    outField.Num = v;
                }
            }
            else if (type == "bytes")
            {
                outField.Main = outField.RawHex;
                outField.Sub = size + " 字节";
            }
            else if (type == "ascii")
            {
                var sb = new StringBuilder(size);
                for (int i = 0; i < bs.Length; i++) sb.Append(bs[i] >= 32 && bs[i] < 127 ? (char)bs[i] : '·');
                outField.Main = sb.ToString();
            }
            else if (type == "string")
            {
                var txt = DecodeText(bs);
                outField.Main = txt.Length == 0 ? "（空）" : txt;
                outField.Sub = size + " 字节";
                if (string.IsNullOrEmpty(outField.Note)) outField.Note = "遇到 0 字节截断，UTF-8 / GBK 自动识别";
            }
            else if (type == "f32")
            {
                if (size != 4)
                {
                    outField.Main = "0x" + outField.RawHex.Replace(" ", "");
                    outField.Note = (outField.Note.Length > 0 ? outField.Note + "；" : "") + "32 位浮点需要 4 字节";
                }
                else
                {
                    double fv = ReadFloat32(ob);
                    outField.Num = fv;
                    outField.RawNum = fv;
                    outField.Main = FormatFloat(fv);
                    outField.Sub = "0x" + BytesToHex(ob).Replace(" ", "");
                }
            }
            else if (type == "bits")
            {
                ulong num = ReadUInt(ob, 0, size, "be");
                outField.RawNum = num;
                outField.Num = num;
                outField.Main = string.Join(" ", bs.Select(b => Convert.ToString(b, 2).PadLeft(8, '0')));
                var infos = new List<ParsedBit>();
                var seen = new HashSet<int>();
                foreach (var b in f.BitList ?? new List<BitDef>())
                {
                    if (b.Index < 0 || b.Index >= size * 8 || !seen.Add(b.Index)) continue;
                    int val = BitAt(num, b.Index);
                    infos.Add(new ParsedBit
                    {
                        Index = b.Index,
                        Name = string.IsNullOrWhiteSpace(b.Name) ? $"bit{b.Index}" : b.Name,
                        Value = val,
                        On = b.On ?? "",
                        Off = b.Off ?? ""
                    });
                }
                foreach (var kv in enums)
                {
                    if (kv.Key < 0 || kv.Key >= size * 8) continue;
                    int idxBit = (int)kv.Key;
                    if (!seen.Add(idxBit)) continue;
                    infos.Add(new ParsedBit { Index = idxBit, Name = kv.Value, Value = BitAt(num, idxBit) });
                }
                infos.Sort((a, b) => b.Index.CompareTo(a.Index));
                outField.Bits = infos;
                outField.Sub = string.Join(" · ", infos.Select(b =>
                    b.Name + "=" + b.Value + (b.Value == 1 ? (b.On.Length > 0 ? "(" + b.On + ")" : "") : (b.Off.Length > 0 ? "(" + b.Off + ")" : ""))));
            }
            else
            {
                ulong raw = ReadUInt(ob, 0, size, "be");
                double num = raw;
                if (type == "i")
                {
                    int bits = size * 8;
                    if (bits > 0 && bits <= 64)
                    {
                        double half = Math.Pow(2, bits - 1);
                        if (raw >= (ulong)half) num = raw - Math.Pow(2, bits);
                    }
                }
                double scale = f.Scale;
                if (!double.IsFinite(scale) || scale == 0) scale = 1;
                double disp = scale == 1 ? num : Math.Round(num * scale * 1000) / 1000;
                outField.RawNum = num;
                outField.Num = disp;

                long enumKey = (long)Math.Truncate(num);
                if (Math.Abs(num - enumKey) < 1e-9 && enums.TryGetValue(enumKey, out var enumLabel))
                {
                    outField.Main = enumLabel;
                    outField.Sub = FormatNumber(disp) + (string.IsNullOrEmpty(f.Unit) ? "" : " " + f.Unit);
                }
                else
                {
                    outField.Main = FormatNumber(disp);
                    var parts = new List<string>();
                    if (size <= 4 && type != "i")
                        parts.Add("0x" + raw.ToString("X", CultureInfo.InvariantCulture).PadLeft(size * 2, '0'));
                    if (!string.IsNullOrEmpty(f.Unit)) parts.Add(f.Unit);
                    outField.Sub = string.Join(" · ", parts);
                }
            }
            output.Add(outField);
        }
        return output;
    }

    public static Dictionary<long, string> ParseEnums(string? text)
    {
        var map = new Dictionary<long, string>();
        if (string.IsNullOrWhiteSpace(text)) return map;
        foreach (var lineRaw in Regex.Split(text, "[\n;,]+"))
        {
            var s = lineRaw.Trim();
            if (s.Length == 0) continue;
            var m = Regex.Match(s, "^([^=:：]+)[=:：]\\s*(.+)$");
            if (!m.Success) continue;
            var key = m.Groups[1].Value.Trim();
            var val = m.Groups[2].Value.Trim();
            long num;
            var bm = Regex.Match(key, "^bit\\s*(\\d+)$", RegexOptions.IgnoreCase);
            if (bm.Success) num = long.Parse(bm.Groups[1].Value);
            else if (key.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            {
                if (!long.TryParse(key[2..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out num)) continue;
            }
            else if (double.TryParse(key, NumberStyles.Float, CultureInfo.InvariantCulture, out var dv))
            {
                num = (long)Math.Truncate(dv);
            }
            else continue;
            map[num] = val;
        }
        return map;
    }

    public static byte[] ApplyEndian(byte[] bs, string? endian)
    {
        var outArr = (byte[])bs.Clone();
        switch ((endian ?? "be").ToLowerInvariant())
        {
            case "le":
                Array.Reverse(outArr);
                return outArr;
            case "badc":
                for (int i = 0; i + 1 < outArr.Length; i += 2)
                    (outArr[i], outArr[i + 1]) = (outArr[i + 1], outArr[i]);
                return outArr;
            case "cdab":
                if (outArr.Length == 4) return new[] { outArr[2], outArr[3], outArr[0], outArr[1] };
                var words = new List<byte[]>();
                for (int i = 0; i + 1 < outArr.Length; i += 2) words.Add(new[] { outArr[i], outArr[i + 1] });
                if (outArr.Length % 2 == 1) words.Add(new[] { outArr[^1] });
                words.Reverse();
                var flat = new List<byte>(outArr.Length);
                foreach (var w in words) flat.AddRange(w);
                return flat.ToArray();
            default:
                return outArr;
        }
    }

    public static ulong ReadUInt(byte[] bs, int off, int size, string? endian)
    {
        ulong v = 0;
        bool le = string.Equals(endian, "le", StringComparison.OrdinalIgnoreCase);
        if (le)
        {
            for (int i = size - 1; i >= 0; i--) v = v * 256 + (off + i < bs.Length && off + i >= 0 ? bs[off + i] : (byte)0);
        }
        else
        {
            for (int i = 0; i < size; i++) v = v * 256 + (off + i < bs.Length && off + i >= 0 ? bs[off + i] : (byte)0);
        }
        return v;
    }

    public static double ReadFloat32(byte[] bs)
    {
        if (bs.Length != 4) return double.NaN;
        int bits = (bs[0] << 24) | (bs[1] << 16) | (bs[2] << 8) | bs[3];
        return BitConverter.Int32BitsToSingle(bits);
    }

    public static int BitAt(ulong num, int idx) => idx < 0 || idx >= 64 ? 0 : (int)((num >> idx) & 1UL);

    public static string DecodeText(byte[] bs)
    {
        int n = 0;
        while (n < bs.Length && bs[n] != 0) n++;
        if (n == 0) return "";
        var arr = bs.AsSpan(0, n).ToArray();
        try
        {
            return new UTF8Encoding(false, true).GetString(arr);
        }
        catch
        {
            try { return Encoding.GetEncoding("GBK").GetString(arr); }
            catch
            {
                var sb = new StringBuilder(arr.Length);
                foreach (var b in arr) sb.Append(b >= 32 && b < 127 ? (char)b : '·');
                return sb.ToString();
            }
        }
    }

    public static string BytesToHex(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length == 0) return "";
        var sb = new StringBuilder(bytes.Length * 3);
        for (int i = 0; i < bytes.Length; i++)
        {
            if (i > 0) sb.Append(' ');
            sb.Append(bytes[i].ToString("X2", CultureInfo.InvariantCulture));
        }
        return sb.ToString();
    }

    public static string FormatFloat(double x)
    {
        if (double.IsNaN(x)) return "NaN";
        if (double.IsPositiveInfinity(x)) return "Infinity";
        if (double.IsNegativeInfinity(x)) return "-Infinity";
        if (x == 0) return "0";
        var single = (float)x;
        return single.ToString(CultureInfo.InvariantCulture);
    }

    private static string FormatNumber(double x)
    {
        if (double.IsNaN(x)) return "NaN";
        if (double.IsInfinity(x)) return x > 0 ? "Infinity" : "-Infinity";
        if (Math.Abs(x - Math.Round(x)) < 1e-9 && Math.Abs(x) < 1e15)
            return ((long)Math.Round(x)).ToString(CultureInfo.InvariantCulture);
        return x.ToString("0.############", CultureInfo.InvariantCulture);
    }

    /* ================= 手动调试：文本解析 ================= */

    /// <summary>按参考页“每行提取十六进制”的方式解析一段文本（支持 TX/RX 行、时间戳、HEX 行）。</summary>
    public static List<ParsedFrame> ParseText(ProtocolProfile profile, string text, long timestampMs)
    {
        var frames = new List<ParsedFrame>();
        if (string.IsNullOrWhiteSpace(text)) return frames;

        Regex? lineRegex = null;
        if (!string.IsNullOrWhiteSpace(profile.LineRegex))
        {
            try
            {
                var src = profile.LineRegex.Trim();
                string body = src;
                bool ignoreCase = true;
                if (src.StartsWith('/'))
                {
                    int last = src.LastIndexOf('/');
                    if (last > 0)
                    {
                        var flags = src[(last + 1)..];
                        body = src[1..last];
                        ignoreCase = flags.Contains('i', StringComparison.OrdinalIgnoreCase);
                    }
                }
                lineRegex = new Regex(body, BaseRegexOptions | (ignoreCase ? RegexOptions.IgnoreCase : RegexOptions.None));
            }
            catch { lineRegex = null; }
        }

        var allBytes = new List<byte>();
        foreach (var rawLine in text.Split(new[] { "\r\n", "\n", "\r" }, StringSplitOptions.None))
        {
            var line = rawLine;
            if (lineRegex != null)
            {
                var m = lineRegex.Match(line);
                if (m.Success)
                {
                    var captured = m.Groups.Count > 1 && m.Groups[1].Success ? m.Groups[1].Value : m.Value;
                    allBytes.AddRange(ExtractHexBytes(captured));
                }
                else if (!profile.LineRegexSkip)
                {
                    allBytes.AddRange(ExtractHexBytes(line));
                }
            }
            else
            {
                allBytes.AddRange(ExtractHexBytes(line));
            }
        }
        if (allBytes.Count == 0) return frames;

        var bytes = allBytes.ToArray();
        var seg = Segment(bytes, bytes.Length, profile.Templates, final: true);
        foreach (var rf in seg.Frames)
        {
            frames.Add(ParseFrame(profile, rf, timestampMs));
        }
        return frames;
    }
}
