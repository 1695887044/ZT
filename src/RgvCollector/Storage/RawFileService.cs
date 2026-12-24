using System.Text;
using System.Threading.Channels;
using System.Globalization;
using RgvCollector.Config;

namespace RgvCollector.Storage;

public sealed record RawWriteItem(string DeviceKey, long TimestampMs, string Hex);

public sealed class RawFileInfo
{
    public string Name { get; set; } = "";
    public long SizeBytes { get; set; }
    public long LastWriteMs { get; set; }
}

public sealed class DeviceFileGroup
{
    public string DeviceKey { get; set; } = "";
    public List<RawFileInfo> Files { get; set; } = new();
}

public sealed class RawFileContent
{
    public string Name { get; set; } = "";
    public long SizeBytes { get; set; }
    public string Content { get; set; } = "";
    public bool Truncated { get; set; }
}

/// <summary>单个报文文件的统计信息（条数、首末条时间），由后端缓存，避免前端反复全量扫描。</summary>
public sealed class RawFileStat
{
    public string Name { get; set; } = "";
    public long SizeBytes { get; set; }
    public long LastWriteMs { get; set; }
    public int Lines { get; set; }
    public long? FirstTs { get; set; }
    public long? LastTs { get; set; }
}

/// <summary>报文文件中的一行：序号（1 起）、时间戳、HEX 与可读文本。</summary>
public sealed class RawLogLine
{
    public int Number { get; set; }
    public long? Ts { get; set; }
    public string TimeText { get; set; } = "";
    public string Hex { get; set; } = "";
    public string Text { get; set; } = "";
}

public sealed class RawFilePage
{
    public string Name { get; set; } = "";
    public long SizeBytes { get; set; }
    public int TotalLines { get; set; }
    public int Offset { get; set; }
    public int Limit { get; set; }
    public long? FirstTs { get; set; }
    public long? LastTs { get; set; }
    public bool IsLive { get; set; }
    public List<RawLogLine> Lines { get; set; } = new();
}

public sealed class RawFileSearchHit
{
    public int Number { get; set; }
    public long? Ts { get; set; }
    public string TimeText { get; set; } = "";
    public string Hex { get; set; } = "";
    public string Text { get; set; } = "";
}

public sealed class RawFileSearchResult
{
    public string Query { get; set; } = "";
    public int Scanned { get; set; }
    public bool Truncated { get; set; }
    public List<RawFileSearchHit> Matches { get; set; } = new();
}

/// <summary>
/// 原始报文落盘：每设备一个目录，按小时（或按天）分段，单文件超限滚动，
/// 保留期到期删除，超过每设备容量上限时优先删除最旧文件。
/// </summary>
public sealed class RawFileService : BackgroundService
{
    private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);
    private readonly ConfigStore _config;
    private readonly ILogger<RawFileService> _logger;
    private readonly Channel<RawWriteItem> _channel = Channel.CreateBounded<RawWriteItem>(new BoundedChannelOptions(50000)
    {
        SingleReader = true,
        FullMode = BoundedChannelFullMode.Wait
    });

    private sealed class OpenHandle
    {
        public string Path { get; set; } = "";
        public string BaseName { get; set; } = "";
        public FileStream Stream { get; set; } = null!;
        public long Size { get; set; }
        public DateTime LastWriteUtc { get; set; } = DateTime.UtcNow;
    }

    private readonly Dictionary<string, OpenHandle> _handles = new(StringComparer.OrdinalIgnoreCase);
    private sealed class StatCacheEntry
    {
        public long Length { get; init; }
        public long WriteTicks { get; init; }
        public RawFileStat Stat { get; init; } = null!;
    }

    private readonly Dictionary<string, StatCacheEntry> _statCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _statGate = new();
    private string _root = "";
    private long _dropped;
    private long _lastCleanupMs;

    public RawFileService(ConfigStore config, ILogger<RawFileService> logger)
    {
        _config = config;
        _logger = logger;
    }

    public void Enqueue(string deviceKey, long timestampMs, string hex)
    {
        if (string.IsNullOrWhiteSpace(deviceKey) || string.IsNullOrWhiteSpace(hex)) return;
        if (!_channel.Writer.TryWrite(new RawWriteItem(deviceKey, timestampMs, hex)))
        {
            var n = Interlocked.Increment(ref _dropped);
            if (n == 1 || n % 1000 == 0) _logger.LogWarning("报文写入队列已满，累计丢弃 {Count} 条", n);
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _lastCleanupMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                bool gotAny = false;
                while (_channel.Reader.TryRead(out var item))
                {
                    WriteItem(item);
                    gotAny = true;
                }
                if (gotAny) FlushAll();

                // 即使持续有报文写入，也保证每 30 秒执行一次过期/超容清理
                var nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if (nowMs - _lastCleanupMs >= 30_000)
                {
                    _lastCleanupMs = nowMs;
                    try { Cleanup(); } catch (Exception ex) { _logger.LogWarning(ex, "清理过期报文文件失败"); }
                }

                if (!gotAny)
                {
                    if (!await _channel.Reader.WaitToReadAsync(stoppingToken)) break;
                }
            }
        }
        catch (OperationCanceledException) { }
        finally
        {
            while (_channel.Reader.TryRead(out var item)) WriteItem(item);
            FlushAll();
            CloseAll();
        }
    }

    private void WriteItem(RawWriteItem item)
    {
        try
        {
            var cfg = _config.Service;
            var rawRoot = _config.ResolveRawDir();
            if (!string.Equals(_root, rawRoot, StringComparison.OrdinalIgnoreCase))
            {
                CloseAll();
                _root = rawRoot;
            }
            var safeKey = SanitizeSegment(item.DeviceKey);
            var dir = Path.Combine(rawRoot, safeKey);
            Directory.CreateDirectory(dir);

            var localTime = DateTimeOffset.FromUnixTimeMilliseconds(item.TimestampMs).LocalDateTime;
            var baseName = cfg.Storage.SegmentByHour
                ? $"{safeKey}_{localTime:yyyyMMdd_HH}"
                : $"{safeKey}_{localTime:yyyyMMdd}";
            var maxBytes = (long)(Math.Max(0.1, cfg.Storage.MaxFileSizeMB) * 1024 * 1024);

            if (!_handles.TryGetValue(item.DeviceKey, out var h) ||
                !string.Equals(h.BaseName, baseName, StringComparison.OrdinalIgnoreCase))
            {
                if (h != null) CloseHandle(h);
                h = OpenRolloverHandle(dir, safeKey, baseName, maxBytes);
                _handles[item.DeviceKey] = h;
            }
            else if (h.Size >= maxBytes)
            {
                CloseHandle(h);
                h = OpenRolloverHandle(dir, safeKey, baseName, maxBytes);
                _handles[item.DeviceKey] = h;
            }

            var line = $"[{localTime:yyyy-MM-dd HH:mm:ss.fff}] {item.Hex}\n";
            var bytes = Utf8NoBom.GetBytes(line);
            h.Stream.Write(bytes, 0, bytes.Length);
            h.Size += bytes.Length;
            h.LastWriteUtc = DateTime.UtcNow;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "写入原始报文失败：设备 {Key}", item.DeviceKey);
            if (_handles.TryGetValue(item.DeviceKey, out var h))
            {
                CloseHandle(h);
                _handles.Remove(item.DeviceKey);
            }
        }
    }

    private static OpenHandle OpenRolloverHandle(string dir, string safeKey, string baseName, long maxBytes)
    {
        for (int n = 0; n < 100000; n++)
        {
            var fileName = n == 0 ? $"{baseName}.log" : $"{baseName}_{n}.log";
            var path = Path.Combine(dir, fileName);
            long len = 0;
            if (File.Exists(path))
            {
                var fi = new FileInfo(path);
                len = fi.Length;
                if (len >= maxBytes) continue;
            }
            var fs = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.ReadWrite, 64 * 1024);
            return new OpenHandle { Path = path, BaseName = baseName, Stream = fs, Size = len };
        }
        throw new IOException("无法创建滚动报文文件：" + baseName);
    }

    private void FlushAll()
    {
        foreach (var h in _handles.Values)
        {
            try { h.Stream.Flush(true); } catch { }
        }
    }

    private void CloseAll()
    {
        foreach (var h in _handles.Values) CloseHandle(h);
        _handles.Clear();
    }

    private static void CloseHandle(OpenHandle h)
    {
        try { h.Stream.Flush(true); h.Stream.Dispose(); } catch { }
    }

    /* ================= 清理策略 ================= */

    private void Cleanup()
    {
        var cfg = _config.Service;
        var rawRoot = _config.ResolveRawDir();
        if (!Directory.Exists(rawRoot)) return;

        // 长时间没有写入的设备句柄先关闭，保证其旧小时文件可以被保留期/容量策略正常删除
        var nowUtc = DateTime.UtcNow;
        var idleKeys = _handles.Where(kv => (nowUtc - kv.Value.LastWriteUtc).TotalSeconds > 60)
            .Select(kv => kv.Key).ToList();
        foreach (var k in idleKeys)
        {
            CloseHandle(_handles[k]);
            _handles.Remove(k);
        }

        var retentionMs = (long)(Math.Max(0.01, cfg.Storage.RetentionDays) * 24 * 60 * 60 * 1000);
        var cutoffMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - retentionMs;
        var maxStorageBytes = (long)(Math.Max(0, cfg.Storage.MaxStorageMBPerDevice) * 1024 * 1024);
        var openPaths = new HashSet<string>(_handles.Values.Select(h => h.Path), StringComparer.OrdinalIgnoreCase);

        foreach (var dir in Directory.GetDirectories(rawRoot))
        {
            try
            {
                var files = new DirectoryInfo(dir).GetFiles("*.log")
                    .OrderBy(f => f.LastWriteTimeUtc)
                    .ToList();
                if (files.Count == 0) continue;

                // 1) 保留期到期删除（跳过当前正在写入的句柄文件）
                foreach (var f in files.ToList())
                {
                    if (openPaths.Contains(f.FullName)) continue;
                    var writeMs = new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeMilliseconds();
                    if (writeMs >= cutoffMs) continue;
                    try { f.Delete(); files.Remove(f); } catch { }
                }

                // 2) 容量上限：从最旧文件开始覆盖删除
                if (maxStorageBytes > 0)
                {
                    long total = files.Sum(f => f.Length);
                    foreach (var f in files.OrderBy(f => f.LastWriteTimeUtc))
                    {
                        if (total <= maxStorageBytes) break;
                        if (openPaths.Contains(f.FullName)) continue;
                        try
                        {
                            total -= f.Length;
                            f.Delete();
                        }
                        catch { }
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "清理目录失败：{Dir}", dir);
            }
        }
    }

    /* ================= 文件浏览接口 ================= */

    public List<DeviceFileGroup> ListFiles()
    {
        var rawRoot = _config.ResolveRawDir();
        var list = new List<DeviceFileGroup>();
        if (!Directory.Exists(rawRoot)) return list;
        foreach (var dir in Directory.GetDirectories(rawRoot).OrderBy(d => d, StringComparer.OrdinalIgnoreCase))
        {
            var group = new DeviceFileGroup
            {
                DeviceKey = Path.GetFileName(dir),
                Files = new DirectoryInfo(dir).GetFiles("*.log")
                    .OrderByDescending(f => f.LastWriteTimeUtc)
                    .Select(f => new RawFileInfo
                    {
                        Name = f.Name,
                        SizeBytes = f.Length,
                        LastWriteMs = new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeMilliseconds()
                    }).ToList()
            };
            list.Add(group);
        }
        return list;
    }

    public string? ResolveExistingFile(string deviceKey, string fileName)
    {
        if (string.IsNullOrWhiteSpace(deviceKey) || string.IsNullOrWhiteSpace(fileName)) return null;
        if (fileName != Path.GetFileName(fileName)) return null;
        var rawRoot = _config.ResolveRawDir();
        var dir = Path.Combine(rawRoot, SanitizeSegment(deviceKey));
        var full = Path.GetFullPath(Path.Combine(dir, fileName));
        var rootFull = Path.GetFullPath(rawRoot);
        if (!full.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)) return null;
        if (!File.Exists(full)) return null;
        return full;
    }

    public RawFileContent? ReadContent(string deviceKey, string fileName, int maxBytes = 512 * 1024)
    {
        var path = ResolveExistingFile(deviceKey, fileName);
        if (path == null) return null;
        var fi = new FileInfo(path);
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        bool truncated = fi.Length > maxBytes;
        if (truncated)
        {
            fs.Seek(fi.Length - maxBytes, SeekOrigin.Begin);
            // 跳过被截断的首行残片
            int b;
            while ((b = fs.ReadByte()) != -1 && b != '\n') { }
        }
        using var sr = new StreamReader(fs, Encoding.UTF8);
        var content = sr.ReadToEnd();
        return new RawFileContent { Name = fileName, SizeBytes = fi.Length, Content = content, Truncated = truncated };
    }

    /* ================= 文件统计 / 分页 / 搜索 ================= */

    public RawFileStat? GetFileStat(string deviceKey, string fileName)
    {
        var path = ResolveExistingFile(deviceKey, fileName);
        return path == null ? null : GetStat(path);
    }

    /// <summary>统计整组文件。以文件长度 + 最后写入时间作缓存键，文件追加后自动重算。</summary>
    public List<RawFileStat> GetStats(string deviceKey)
    {
        var result = new List<RawFileStat>();
        var dir = Path.Combine(_config.ResolveRawDir(), SanitizeSegment(deviceKey));
        if (!Directory.Exists(dir)) return result;
        foreach (var f in new DirectoryInfo(dir).GetFiles("*.log").OrderByDescending(f => f.LastWriteTimeUtc))
        {
            var stat = GetStat(f.FullName);
            if (stat != null) result.Add(stat);
        }
        return result;
    }

    public RawFilePage? ReadPage(string deviceKey, string fileName, int offset, int limit, bool tail)
    {
        var path = ResolveExistingFile(deviceKey, fileName);
        if (path == null) return null;
        limit = Math.Clamp(limit, 1, 2000);
        offset = Math.Max(0, offset);
        var stat = GetStat(path);
        if (stat == null) return null;

        var total = stat.Lines;
        if (tail) offset = Math.Max(0, total - limit);
        else if (offset > total) offset = total;

        var lines = new List<RawLogLine>();
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var sr = new StreamReader(fs, Encoding.UTF8, true, 64 * 1024);
            int lineNo = 0;
            string? line;
            while ((line = sr.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                lineNo++;
                if (lineNo <= offset) continue;
                lines.Add(ParseLogLine(line, lineNo));
                if (lines.Count >= limit) break;
            }
        }
        catch (FileNotFoundException) { return null; }
        catch (IOException) { return null; }

        return new RawFilePage
        {
            Name = fileName,
            SizeBytes = stat.SizeBytes,
            TotalLines = total,
            Offset = offset,
            Limit = limit,
            FirstTs = stat.FirstTs,
            LastTs = stat.LastTs,
            IsLive = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - stat.LastWriteMs <= 10_000,
            Lines = lines
        };
    }

    public RawFileSearchResult? Search(string deviceKey, string fileName, string query, int limit)
    {
        var path = ResolveExistingFile(deviceKey, fileName);
        if (path == null) return null;
        limit = Math.Clamp(limit, 1, 500);
        var q = (query ?? "").Trim();
        var result = new RawFileSearchResult { Query = q };
        if (q.Length == 0) return result;

        var hexQuery = q.All(c => char.IsWhiteSpace(c) || Uri.IsHexDigit(c));
        var qCompact = new string(q.Where(Uri.IsHexDigit).ToArray()).ToUpperInvariant();

        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var sr = new StreamReader(fs, Encoding.UTF8, true, 64 * 1024);
            int lineNo = 0;
            string? line;
            while ((line = sr.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                lineNo++;
                var parsed = ParseLogLine(line, lineNo);
                bool hit = line.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                           parsed.Text.Contains(q, StringComparison.OrdinalIgnoreCase);
                if (!hit && hexQuery && qCompact.Length >= 2)
                {
                    var compact = new string(parsed.Hex.Where(Uri.IsHexDigit).ToArray());
                    hit = compact.Contains(qCompact, StringComparison.OrdinalIgnoreCase);
                }
                if (!hit) continue;

                result.Matches.Add(new RawFileSearchHit
                {
                    Number = parsed.Number,
                    Ts = parsed.Ts,
                    TimeText = parsed.TimeText,
                    Hex = parsed.Hex,
                    Text = parsed.Text
                });
                if (result.Matches.Count >= limit)
                {
                    result.Truncated = true;
                    break;
                }
            }
            result.Scanned = lineNo;
        }
        catch (FileNotFoundException) { return null; }
        catch (IOException) { return null; }

        return result;
    }

    private RawFileStat? GetStat(string path)
    {
        try
        {
            var fi = new FileInfo(path);
            if (!fi.Exists) return null;
            var length = fi.Length;
            var ticks = fi.LastWriteTimeUtc.Ticks;

            lock (_statGate)
            {
                if (_statCache.TryGetValue(path, out var cached) && cached.Length == length && cached.WriteTicks == ticks)
                    return cached.Stat;
            }

            var stat = ComputeStat(path, length, fi.LastWriteTimeUtc);
            lock (_statGate)
            {
                _statCache[path] = new StatCacheEntry { Length = length, WriteTicks = ticks, Stat = stat };
                if (_statCache.Count > 512) PruneStatCache();
            }
            return stat;
        }
        catch (FileNotFoundException) { return null; }
        catch (IOException) { return null; }
    }

    private static RawFileStat ComputeStat(string path, long length, DateTime lastWriteUtc)
    {
        int lines = 0;
        long? first = null;
        long? last = null;
        using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (var sr = new StreamReader(fs, Encoding.UTF8, true, 64 * 1024))
        {
            string? line;
            while ((line = sr.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                lines++;
                var ts = ParseTimestamp(line);
                if (ts == null) continue;
                first ??= ts;
                last = ts;
            }
        }
        return new RawFileStat
        {
            Name = Path.GetFileName(path),
            SizeBytes = length,
            LastWriteMs = new DateTimeOffset(lastWriteUtc).ToUnixTimeMilliseconds(),
            Lines = lines,
            FirstTs = first,
            LastTs = last
        };
    }

    private static RawLogLine ParseLogLine(string raw, int number)
    {
        var line = raw.TrimEnd('\r');
        string timeText = "";
        string hex;
        if (line.StartsWith('['))
        {
            var end = line.IndexOf(']');
            if (end > 1)
            {
                timeText = line[1..end];
                hex = line[(end + 1)..].Trim();
            }
            else hex = line.Trim();
        }
        else hex = line.Trim();
        return new RawLogLine
        {
            Number = number,
            Ts = ParseTimestamp(line),
            TimeText = timeText,
            Hex = hex,
            Text = HexToText(hex)
        };
    }

    private static long? ParseTimestamp(string line)
    {
        if (line.Length < 25 || line[0] != '[') return null;
        var end = line.IndexOf(']');
        if (end < 2) return null;
        var text = line.AsSpan(1, end - 1);
        if (!DateTime.TryParseExact(text, "yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var dt)) return null;
        return new DateTimeOffset(dt).ToUnixTimeMilliseconds();
    }

    private static string HexToText(string hex)
    {
        var sb = new StringBuilder(hex.Length / 3 + 1);
        int hi = -1;
        foreach (var c in hex)
        {
            var v = HexValue(c);
            if (v < 0) continue;
            if (hi < 0) { hi = v; continue; }
            var b = (hi << 4) | v;
            sb.Append(b >= 32 && b < 127 ? (char)b : '.');
            hi = -1;
        }
        return sb.ToString();
    }

    private static int HexValue(char c) => c switch
    {
        >= '0' and <= '9' => c - '0',
        >= 'a' and <= 'f' => c - 'a' + 10,
        >= 'A' and <= 'F' => c - 'A' + 10,
        _ => -1
    };

    private void PruneStatCache()
    {
        var stale = _statCache.Keys.Where(k => !File.Exists(k)).ToList();
        foreach (var key in stale) _statCache.Remove(key);
        if (_statCache.Count > 512) _statCache.Clear();
    }

    public static string SanitizeSegment(string? key)
    {
        var s = (key ?? "").Trim();
        if (s.Length == 0) return "unknown";
        var invalid = Path.GetInvalidFileNameChars();
        var sb = new StringBuilder(s.Length);
        foreach (var c in s)
            sb.Append(invalid.Contains(c) || c == ' ' ? '_' : c);
        var result = sb.ToString().Trim('.');
        if (result.Length == 0 || result == "." || result == "..") result = "_" + result;
        return result;
    }
}
