using System.Text.Json;
using Microsoft.Data.Sqlite;
using RgvCollector.Config;
using RgvCollector.Protocols;

namespace RgvCollector.Data;

/// <summary>SQLite 历史帧仓储：单连接 + 锁串行访问，写入后按条数与天数双限制清理。</summary>
public sealed class FrameRepository : IDisposable
{
    private readonly AppPaths _paths;
    private readonly ConfigStore _config;
    private readonly ILogger<FrameRepository> _logger;
    private readonly object _gate = new();
    private readonly SqliteConnection _conn;

    public FrameRepository(AppPaths paths, ConfigStore config, ILogger<FrameRepository> logger)
    {
        _paths = paths;
        _config = config;
        _logger = logger;
        Directory.CreateDirectory(paths.DataDir);
        _conn = new SqliteConnection($"Data Source={paths.DbPath}");
        _conn.Open();
        lock (_gate)
        {
            using (var pragma = _conn.CreateCommand())
            {
                pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";
                pragma.ExecuteNonQuery();
            }
            using var cmd = _conn.CreateCommand();
            cmd.CommandText = @"
CREATE TABLE IF NOT EXISTS frames (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_key TEXT NOT NULL,
  ts INTEGER NOT NULL,
  template_id TEXT,
  template_name TEXT,
  direction TEXT,
  raw_hex TEXT NOT NULL,
  length INTEGER NOT NULL,
  crc_status TEXT,
  crc_calc INTEGER,
  crc_actual INTEGER,
  errors_json TEXT,
  fields_json TEXT NOT NULL,
  device_id_text TEXT,
  protocol_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_frames_device_ts ON frames(device_key, ts DESC);
CREATE INDEX IF NOT EXISTS idx_frames_ts ON frames(ts);
";
            cmd.ExecuteNonQuery();
            // 旧库只记录模板。保留原记录，不用当前绑定回填历史协议。
            cmd.CommandText = "SELECT COUNT(*) FROM pragma_table_info('frames') WHERE name = 'protocol_id'";
            if (Convert.ToInt32(cmd.ExecuteScalar()) == 0)
            {
                cmd.CommandText = "ALTER TABLE frames ADD COLUMN protocol_id TEXT";
                cmd.ExecuteNonQuery();
            }
        }
    }

    public long Insert(ParsedFrame frame)
    {
        lock (_gate)
        {
            try
            {
                EnsureOpen();
                using (var cmd = _conn.CreateCommand())
                {
                    cmd.CommandText = @"
INSERT INTO frames (device_key, ts, template_id, template_name, direction, raw_hex, length, crc_status, crc_calc, crc_actual, errors_json, fields_json, device_id_text, protocol_id)
VALUES (@dk, @ts, @tid, @tname, @dir, @raw, @len, @crc, @calcv, @crcact, @err, @fields, @did, @pid);
SELECT last_insert_rowid();";
                    cmd.Parameters.AddWithValue("@pid", frame.ProtocolId);
                    cmd.Parameters.AddWithValue("@dk", frame.DeviceKey);
                    cmd.Parameters.AddWithValue("@ts", frame.Timestamp);
                    cmd.Parameters.AddWithValue("@tid", frame.TemplateId ?? "");
                    cmd.Parameters.AddWithValue("@tname", frame.TemplateName ?? "");
                    cmd.Parameters.AddWithValue("@dir", frame.Direction ?? "");
                    cmd.Parameters.AddWithValue("@raw", frame.RawHex ?? "");
                    cmd.Parameters.AddWithValue("@len", frame.Length);
                    cmd.Parameters.AddWithValue("@crc", (object?)frame.CrcStatus ?? DBNull.Value);
                    cmd.Parameters.AddWithValue("@calcv", (object?)frame.CrcCalc ?? DBNull.Value);
                    cmd.Parameters.AddWithValue("@crcact", (object?)frame.CrcActual ?? DBNull.Value);
                    cmd.Parameters.AddWithValue("@err", JsonSerializer.Serialize(frame.Errors ?? new List<string>(), JsonDefaults.Compact));
                    cmd.Parameters.AddWithValue("@fields", JsonSerializer.Serialize(frame.Fields ?? new List<ParsedField>(), JsonDefaults.Compact));
                    cmd.Parameters.AddWithValue("@did", frame.DeviceIdText ?? "");
                    frame.Id = Convert.ToInt64(cmd.ExecuteScalar());
                }
                PruneLocked(frame.DeviceKey, frame.Timestamp);
                return frame.Id;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "写入历史帧失败");
                return 0;
            }
        }
    }

    private void PruneLocked(string deviceKey, long nowMs)
    {
        var h = _config.Service.History;
        int maxFrames = Math.Max(1, h.MaxFramesPerDevice);
        int maxDaysMs = (int)Math.Max(1, Math.Min(int.MaxValue, h.MaxDays * 24 * 60 * 60 * 1000));

        using (var cmd = _conn.CreateCommand())
        {
            cmd.CommandText = @"
DELETE FROM frames
WHERE device_key = @dk AND id NOT IN (
  SELECT id FROM frames WHERE device_key = @dk ORDER BY id DESC LIMIT @max
);";
            cmd.Parameters.AddWithValue("@dk", deviceKey);
            cmd.Parameters.AddWithValue("@max", maxFrames);
            cmd.ExecuteNonQuery();
        }
        using (var cmd = _conn.CreateCommand())
        {
            cmd.CommandText = "DELETE FROM frames WHERE ts < @cutoff;";
            cmd.Parameters.AddWithValue("@cutoff", nowMs - maxDaysMs);
            cmd.ExecuteNonQuery();
        }
    }

    public (long Total, List<ParsedFrame> Items) Query(string? deviceKey, int limit, int offset,
        long? fromMs, long? toMs, string? keyword, string? direction,
        string? templateId = null, bool onlyError = false, bool summary = false)
    {
        lock (_gate)
        {
            try
            {
                EnsureOpen();
                limit = Math.Clamp(limit, 1, 1000);
                offset = Math.Max(0, offset);
                var where = new List<string>();
                void AddParams(SqliteCommand cmd)
                {
                    if (!string.IsNullOrWhiteSpace(deviceKey))
                    {
                        where.Add("device_key = @dk");
                        cmd.Parameters.AddWithValue("@dk", deviceKey.Trim());
                    }
                    if (fromMs.HasValue)
                    {
                        where.Add("ts >= @from");
                        cmd.Parameters.AddWithValue("@from", fromMs.Value);
                    }
                    if (toMs.HasValue)
                    {
                        where.Add("ts <= @to");
                        cmd.Parameters.AddWithValue("@to", toMs.Value);
                    }
                    if (!string.IsNullOrWhiteSpace(direction))
                    {
                        where.Add("direction = @dir");
                        cmd.Parameters.AddWithValue("@dir", direction.Trim());
                    }
                    if (!string.IsNullOrWhiteSpace(keyword))
                    {
                        var kw = keyword.Trim().Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
                        where.Add("(raw_hex LIKE @kw ESCAPE '\\' OR fields_json LIKE @kw ESCAPE '\\' OR template_name LIKE @kw ESCAPE '\\' OR device_id_text LIKE @kw ESCAPE '\\')");
                        cmd.Parameters.AddWithValue("@kw", "%" + kw + "%");
                    }
                    if (!string.IsNullOrWhiteSpace(templateId))
                    {
                        where.Add("template_id = @tid");
                        cmd.Parameters.AddWithValue("@tid", templateId.Trim());
                    }
                    if (onlyError)
                    {
                        where.Add("((crc_status IS NOT NULL AND crc_status <> 'ok') OR (errors_json IS NOT NULL AND errors_json <> '' AND errors_json <> '[]'))");
                    }
                }

                long total;
                using (var countCmd = _conn.CreateCommand())
                {
                    AddParams(countCmd);
                    countCmd.CommandText = "SELECT COUNT(*) FROM frames" + (where.Count > 0 ? " WHERE " + string.Join(" AND ", where) : "");
                    total = Convert.ToInt64(countCmd.ExecuteScalar());
                }

                var items = new List<ParsedFrame>();
                using (var cmd = _conn.CreateCommand())
                {
                    AddParams(cmd);
                    var fieldsCol = summary ? "'[]' AS fields_json" : "fields_json";
                    cmd.CommandText = "SELECT id, device_key, ts, template_id, template_name, direction, raw_hex, length, crc_status, crc_calc, crc_actual, errors_json, " + fieldsCol + ", device_id_text, protocol_id FROM frames"
                        + (where.Count > 0 ? " WHERE " + string.Join(" AND ", where) : "")
                        + " ORDER BY id DESC LIMIT @limit OFFSET @offset";
                    cmd.Parameters.AddWithValue("@limit", limit);
                    cmd.Parameters.AddWithValue("@offset", offset);
                    using var r = cmd.ExecuteReader();
                    while (r.Read()) items.Add(MapReader(r));
                }
                return (total, items);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "查询历史帧失败");
                throw;
            }
        }
    }

    public ParsedFrame? GetById(long id)
    {
        lock (_gate)
        {
            try
            {
                EnsureOpen();
                using var cmd = _conn.CreateCommand();
                cmd.CommandText = "SELECT id, device_key, ts, template_id, template_name, direction, raw_hex, length, crc_status, crc_calc, crc_actual, errors_json, fields_json, device_id_text, protocol_id FROM frames WHERE id = @id";
                cmd.Parameters.AddWithValue("@id", id);
                using var r = cmd.ExecuteReader();
                return r.Read() ? MapReader(r) : null;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "读取历史帧失败");
                return null;
            }
        }
    }

    public List<string> ListDeviceKeys()
    {
        lock (_gate)
        {
            try
            {
                EnsureOpen();
                var list = new List<string>();
                using var cmd = _conn.CreateCommand();
                cmd.CommandText = "SELECT DISTINCT device_key FROM frames ORDER BY device_key";
                using var r = cmd.ExecuteReader();
                while (r.Read()) list.Add(r.GetString(0));
                return list;
            }
            catch { return new List<string>(); }
        }
    }

    public long DeleteByDevice(string? deviceKey)
    {
        lock (_gate)
        {
            try
            {
                EnsureOpen();
                using var cmd = _conn.CreateCommand();
                if (string.IsNullOrWhiteSpace(deviceKey))
                {
                    cmd.CommandText = "DELETE FROM frames";
                }
                else
                {
                    cmd.CommandText = "DELETE FROM frames WHERE device_key = @dk";
                    cmd.Parameters.AddWithValue("@dk", deviceKey.Trim());
                }
                return cmd.ExecuteNonQuery();
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "清理历史帧失败");
                throw;
            }
        }
    }

    private void EnsureOpen()
    {
        if (_conn.State != System.Data.ConnectionState.Open)
        {
            _conn.Close();
            _conn.Open();
        }
    }

    private static ParsedFrame MapReader(SqliteDataReader r)
    {
        var ts = r.GetInt64(2);
        var frame = new ParsedFrame
        {
            Id = r.GetInt64(0),
            DeviceKey = r.IsDBNull(1) ? "" : r.GetString(1),
            Timestamp = ts,
            TimeText = DateTimeOffset.FromUnixTimeMilliseconds(ts).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff"),
            TemplateId = r.IsDBNull(3) ? "" : r.GetString(3),
            TemplateName = r.IsDBNull(4) ? "" : r.GetString(4),
            Direction = r.IsDBNull(5) ? "" : r.GetString(5),
            RawHex = r.IsDBNull(6) ? "" : r.GetString(6),
            Length = r.IsDBNull(7) ? 0 : r.GetInt32(7),
            CrcStatus = r.IsDBNull(8) ? null : r.GetString(8),
            CrcCalc = r.IsDBNull(9) ? null : r.GetInt32(9),
            CrcActual = r.IsDBNull(10) ? null : r.GetInt32(10),
            DeviceIdText = r.IsDBNull(13) ? "" : r.GetString(13),
            ProtocolId = r.IsDBNull(14) ? "" : r.GetString(14)
        };
        try
        {
            var errJson = r.IsDBNull(11) ? "[]" : r.GetString(11);
            frame.Errors = JsonSerializer.Deserialize<List<string>>(errJson, JsonDefaults.Compact) ?? new List<string>();
        }
        catch { frame.Errors = new List<string>(); }
        try
        {
            var fieldsJson = r.IsDBNull(12) ? "[]" : r.GetString(12);
            frame.Fields = JsonSerializer.Deserialize<List<ParsedField>>(fieldsJson, JsonDefaults.Compact) ?? new List<ParsedField>();
        }
        catch { frame.Fields = new List<ParsedField>(); }
        return frame;
    }

    public void Dispose()
    {
        try { _conn.Dispose(); } catch { }
    }
}
