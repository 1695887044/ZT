using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using RgvCollector.Config;
using RgvCollector.Data;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;

namespace RgvCollector.Tcp;

public sealed class AssistantConnectRequest
{
    /// <summary>目标会话；为空时使用第一个会话（兼容旧调用）。</summary>
    public string? SessionId { get; set; }
    public string Host { get; set; } = "";
    public int Port { get; set; } = 30000;
    public string ProtocolId { get; set; } = "";
    public bool AutoReconnect { get; set; } = true;
    public bool RecordToFile { get; set; }
    public string? DeviceKey { get; set; }
    /// <summary>透明流模式：收到的数据按 TCP 到达块原样成条，不按协议模板切帧。</summary>
    public bool RawStream { get; set; }
}

public sealed class AssistantSessionRequest
{
    public string? SessionId { get; set; }
}

public sealed class AssistantOptionsRequest
{
    public string? SessionId { get; set; }
    public bool? AutoReconnect { get; set; }
    public bool? RecordToFile { get; set; }
    public string? DeviceKey { get; set; }
    public bool? RawStream { get; set; }
}

public sealed class AssistantSendRequest
{
    public string? SessionId { get; set; }
    public string HexText { get; set; } = "";
    /// <summary>非空时按 UTF-8 文本发送（HEX 模式忽略此字段）。</summary>
    public string? Text { get; set; }
}

public sealed class AssistantStatus
{
    public string SessionId { get; set; } = "";
    public string Status { get; set; } = "disconnected";
    public bool Connected => Status == "connected";
    public string Host { get; set; } = "";
    public int Port { get; set; }
    public string ProtocolId { get; set; } = "";
    public string ProtocolName { get; set; } = "";
    public string DeviceKey { get; set; } = "";
    public bool AutoReconnect { get; set; } = true;
    public bool RecordToFile { get; set; }
    public bool RawStream { get; set; }
    public string LastError { get; set; } = "";
    public long? ConnectedAt { get; set; }
}

public sealed class AssistantLogEntry
{
    public long Id { get; set; }
    public long Timestamp { get; set; }
    public string TimeText { get; set; } = "";
    public string Direction { get; set; } = "";
    public string RawHex { get; set; } = "";
    public int Bytes { get; set; }
    public ParsedFrame? Parsed { get; set; }
    public string? Note { get; set; }
}

public sealed class AssistantSessionState
{
    public string SessionId { get; set; } = "";
    public AssistantStatus Status { get; set; } = new();
    public List<AssistantLogEntry> Logs { get; set; } = new();
}

public sealed class AssistantSessionsState
{
    public List<AssistantSessionState> Sessions { get; set; } = new();
    public int MaxSessions { get; set; }
}

/// <summary>
/// 网络车助手：后端作为 TCP 客户端主动连接小车/通讯模块，保持长连接，收发 HEX 报文。
/// 支持最多 4 路相互独立的会话；每路有独立的目标、连接、日志、选项与自动重连。
/// </summary>
public sealed class AssistantService
{
    public const int MaxSessions = 4;

    private readonly ConfigStore _config;
    private readonly ProtocolStore _protocols;
    private readonly FrameRepository _repo;
    private readonly RawFileService _raw;
    private readonly RealtimeHub _hub;
    private readonly ILogger<AssistantService> _logger;
    private readonly object _gate = new();
    private readonly List<Session> _sessions = new();
    private int _nextSessionSeq;

    public AssistantService(ConfigStore config, ProtocolStore protocols, FrameRepository repo,
        RawFileService raw, RealtimeHub hub, ILogger<AssistantService> logger)
    {
        _config = config;
        _protocols = protocols;
        _repo = repo;
        _raw = raw;
        _hub = hub;
        _logger = logger;
        CreateSessionLocked();
    }

    private Session CreateSessionLocked()
    {
        var session = new Session(this, $"s{++_nextSessionSeq}");
        _sessions.Add(session);
        return session;
    }

    public AssistantSessionsState GetState()
    {
        List<Session> sessions;
        lock (_gate) sessions = new List<Session>(_sessions);
        return new AssistantSessionsState
        {
            Sessions = sessions.Select(s => s.GetState()).ToList(),
            MaxSessions = MaxSessions
        };
    }

    public AssistantSessionState? GetSessionState(string? sessionId)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(sessionId);
        return session?.GetState();
    }

    public (bool Ok, string? Error, AssistantSessionState? State) CreateSession()
    {
        Session session;
        lock (_gate)
        {
            if (_sessions.Count >= MaxSessions) return (false, $"最多支持 {MaxSessions} 路连接，请先关闭不用的会话", null);
            session = CreateSessionLocked();
        }
        var state = session.GetState();
        BroadcastSessionEvent("assistant-session-created", state);
        return (true, null, state);
    }

    public bool DeleteSession(string sessionId)
    {
        Session? removed;
        Session? replacement = null;
        lock (_gate)
        {
            removed = _sessions.FirstOrDefault(s => string.Equals(s.Id, sessionId, StringComparison.OrdinalIgnoreCase));
            if (removed == null) return false;
            _sessions.Remove(removed);
            if (_sessions.Count == 0) replacement = CreateSessionLocked();
        }
        removed.Dispose();
        BroadcastJson(JsonSerializer.Serialize(new { type = "assistant-session-removed", sessionId = removed.Id }, JsonDefaults.Compact));
        if (replacement != null) BroadcastSessionEvent("assistant-session-created", replacement.GetState());
        return true;
    }

    public (bool Ok, string? Error) Connect(AssistantConnectRequest req)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(req.SessionId);
        if (session == null) return (false, "会话不存在，请刷新页面后重试");
        return session.Connect(req);
    }

    public void Disconnect(string? sessionId)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(sessionId);
        session?.Disconnect();
    }

    public AssistantStatus? SetOptions(AssistantOptionsRequest req)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(req.SessionId);
        return session?.SetOptions(req);
    }

    public void ClearLogs(string? sessionId)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(sessionId);
        session?.ClearLogs();
    }

    public async Task<(bool Ok, int Bytes, string? Error)> SendAsync(string hexText, string? text = null, string? sessionId = null)
    {
        Session? session;
        lock (_gate) session = ResolveLocked(sessionId);
        if (session == null) return (false, 0, "会话不存在，请刷新页面后重试");
        return await session.SendAsync(hexText, text);
    }

    private Session? ResolveLocked(string? sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId)) return _sessions.FirstOrDefault();
        return _sessions.FirstOrDefault(s => string.Equals(s.Id, sessionId, StringComparison.OrdinalIgnoreCase));
    }

    private void BroadcastJson(string json) => _hub.Broadcast(json);

    private void BroadcastSessionEvent(string type, AssistantSessionState state)
    {
        BroadcastJson(JsonSerializer.Serialize(new { type, session = state }, JsonDefaults.Compact));
    }

    /// <summary>单路连接的全部状态。所有字段只在自身 _gate 下读写，互不影响。</summary>
    private sealed class Session
    {
        // 保留条数上限：够看完整一段现场对话，又不至于让前端渲染卡顿
        private const int MaxLogs = 5000;

        private readonly AssistantService _owner;
        private readonly object _gate = new();
        private readonly SemaphoreSlim _writeLock = new(1, 1);
        private readonly List<AssistantLogEntry> _logs = new();

        private long _logSeq;
        private long _sessionGen;
        private CancellationTokenSource? _cts;
        private TcpClient? _client;
        private NetworkStream? _stream;

        private string _status = "disconnected";
        private string _host = "";
        private int _port = 30000;
        private string _protocolId = "";
        private string _protocolName = "";
        private string _deviceKey = "";
        private bool _autoReconnect = true;
        private bool _recordToFile;
        private bool _rawStream;
        private string _lastError = "";
        private long? _connectedAt;

        public Session(AssistantService owner, string id)
        {
            _owner = owner;
            Id = id;
        }

        public string Id { get; }

        public AssistantSessionState GetState()
        {
            lock (_gate)
            {
                return new AssistantSessionState
                {
                    SessionId = Id,
                    Status = BuildStatusLocked(),
                    Logs = new List<AssistantLogEntry>(_logs)
                };
            }
        }

        public AssistantStatus GetStatus()
        {
            lock (_gate) return BuildStatusLocked();
        }

        private AssistantStatus BuildStatusLocked() => new()
        {
            SessionId = Id,
            Status = _status,
            Host = _host,
            Port = _port,
            ProtocolId = _protocolId,
            ProtocolName = _protocolName,
            DeviceKey = _deviceKey,
            AutoReconnect = _autoReconnect,
            RecordToFile = _recordToFile,
            RawStream = _rawStream,
            LastError = _lastError,
            ConnectedAt = _connectedAt
        };

        private void BroadcastStatusLocked()
        {
            var status = BuildStatusLocked();
            _owner.BroadcastJson(JsonSerializer.Serialize(new
            {
                type = "assistant-status",
                sessionId = Id,
                status
            }, JsonDefaults.Compact));
        }

        public (bool Ok, string? Error) Connect(AssistantConnectRequest req)
        {
            var host = (req.Host ?? "").Trim();
            if (string.IsNullOrWhiteSpace(host)) return (false, "请填写目标 IP 或主机名");
            if (req.Port < 1 || req.Port > 65535) return (false, "端口范围应为 1~65535");
            var profile = _owner._protocols.ResolveProfile(req.ProtocolId, _owner._config.Service.DefaultProtocolId);
            var deviceKey = string.IsNullOrWhiteSpace(req.DeviceKey) ? host : req.DeviceKey.Trim();

            lock (_gate)
            {
                CancelSessionLocked();
                _sessionGen++;
                var gen = _sessionGen;
                _host = host;
                _port = req.Port;
                _protocolId = profile.Id;
                _protocolName = profile.Name;
                _deviceKey = deviceKey;
                _autoReconnect = req.AutoReconnect;
                _recordToFile = req.RecordToFile;
                _rawStream = req.RawStream;
                _lastError = "";
                _connectedAt = null;
                _status = "connecting";
                _cts = new CancellationTokenSource();
                var ct = _cts.Token;
                BroadcastStatusLocked();
                _ = Task.Run(() => RunSessionAsync(gen, host, req.Port, ct));
            }
            return (true, null);
        }

        public void Disconnect()
        {
            lock (_gate)
            {
                CancelSessionLocked();
                _status = "disconnected";
                _lastError = "";
                _connectedAt = null;
                BroadcastStatusLocked();
            }
        }

        public AssistantStatus SetOptions(AssistantOptionsRequest req)
        {
            lock (_gate)
            {
                if (req.AutoReconnect.HasValue) _autoReconnect = req.AutoReconnect.Value;
                if (req.RecordToFile.HasValue) _recordToFile = req.RecordToFile.Value;
                if (req.RawStream.HasValue) _rawStream = req.RawStream.Value;
                if (req.DeviceKey != null)
                {
                    var k = req.DeviceKey.Trim();
                    _deviceKey = k.Length > 0 ? k : _host;
                }
                BroadcastStatusLocked();
                return BuildStatusLocked();
            }
        }

        public void ClearLogs()
        {
            lock (_gate) _logs.Clear();
            _owner.BroadcastJson(JsonSerializer.Serialize(new { type = "assistant-clear", sessionId = Id }, JsonDefaults.Compact));
        }

        private void CancelSessionLocked()
        {
            try { _cts?.Cancel(); } catch { }
            _cts?.Dispose();
            _cts = null;
            try { _stream?.Dispose(); } catch { }
            _stream = null;
            try { _client?.Close(); } catch { }
            _client = null;
        }

        public void Dispose()
        {
            lock (_gate)
            {
                CancelSessionLocked();
                _status = "disconnected";
                _connectedAt = null;
            }
        }

        private async Task RunSessionAsync(long gen, string host, int port, CancellationToken ct)
        {
            while (!ct.IsCancellationRequested)
            {
                TcpClient? client = null;
                NetworkStream? stream = null;
                try
                {
                    client = new TcpClient();
                    using (var connectCts = CancellationTokenSource.CreateLinkedTokenSource(ct))
                    {
                        connectCts.CancelAfter(TimeSpan.FromSeconds(5));
                        await client.ConnectAsync(host, port, connectCts.Token);
                    }
                    client.NoDelay = true;
                    stream = client.GetStream();

                    lock (_gate)
                    {
                        if (gen != _sessionGen || ct.IsCancellationRequested)
                        {
                            try { stream.Dispose(); } catch { }
                            try { client.Close(); } catch { }
                            return;
                        }
                        _client = client;
                        _stream = stream;
                        _status = "connected";
                        _lastError = "";
                        _connectedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        BroadcastStatusLocked();
                    }

                    await ReadLoopAsync(gen, stream, ct);
                    if (ct.IsCancellationRequested) return;
                    SetSessionError(gen, "连接已被对端关闭");
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    if (ct.IsCancellationRequested) return;
                    SetSessionError(gen, ex.Message);
                }
                finally
                {
                    lock (_gate)
                    {
                        if (ReferenceEquals(_stream, stream)) _stream = null;
                        if (ReferenceEquals(_client, client)) _client = null;
                    }
                    try { stream?.Dispose(); } catch { }
                    try { client?.Close(); } catch { }
                }

                if (ct.IsCancellationRequested) return;

                // 等待自动重连：每秒检查开关，关闭自动重连时保持错误状态但会话仍在，重新打开后可继续尝试
                while (!ct.IsCancellationRequested)
                {
                    try { await Task.Delay(1000, ct); }
                    catch (OperationCanceledException) { return; }
                    bool auto;
                    lock (_gate) auto = _autoReconnect;
                    if (auto) break;
                }
            }
        }

        private void SetSessionError(long gen, string message)
        {
            lock (_gate)
            {
                if (gen != _sessionGen) return;
                _stream = null;
                _connectedAt = null;
                _status = "error";
                _lastError = message;
                BroadcastStatusLocked();
            }
        }

        private async Task ReadLoopAsync(long gen, NetworkStream stream, CancellationToken ct)
        {
            var buffer = new List<byte>(8192);
            var chunk = new byte[8192];
            var readTask = stream.ReadAsync(chunk.AsMemory(0, chunk.Length), ct).AsTask();
            while (!ct.IsCancellationRequested)
            {
                if (buffer.Count > 0 && !readTask.IsCompleted)
                {
                    var done = await Task.WhenAny(readTask, Task.Delay(250, ct));
                    if (done != readTask)
                    {
                        ProcessBuffer(gen, buffer, final: false, flushCheckTail: true);
                        continue;
                    }
                }
                int n = await readTask;
                if (n <= 0) break;
                if (CurrentRawStream())
                {
                    HandleRawChunk(gen, chunk.AsSpan(0, n).ToArray());
                    readTask = stream.ReadAsync(chunk.AsMemory(0, chunk.Length), ct).AsTask();
                    continue;
                }
                buffer.AddRange(chunk.AsSpan(0, n).ToArray());
                if (buffer.Count > 2 * 1024 * 1024)
                {
                    buffer.RemoveRange(0, buffer.Count - 1024 * 1024);
                }
                readTask = stream.ReadAsync(chunk.AsMemory(0, chunk.Length), ct).AsTask();
                ProcessBuffer(gen, buffer, final: false);
            }
            ProcessBuffer(gen, buffer, final: true);
        }

        private void ProcessBuffer(long gen, List<byte> buffer, bool final, bool flushCheckTail = false)
        {
            if (buffer.Count == 0) return;
            var profile = _owner._protocols.ResolveProfile(_protocolId, _owner._config.Service.DefaultProtocolId);
            var data = buffer.ToArray();
            var seg = FrameParser.Segment(data, data.Length, profile.Templates, final, flushCheckTail);
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var raw in seg.Frames)
            {
                HandleIncomingRaw(gen, profile, raw, now);
            }
            if (seg.Consumed > 0)
            {
                if (seg.Consumed >= buffer.Count) buffer.Clear();
                else buffer.RemoveRange(0, seg.Consumed);
            }
            if (final && buffer.Count > 0)
            {
                HandleIncomingRaw(gen, profile, new FrameParser.RawFrame
                {
                    Template = null,
                    Bytes = buffer.ToArray(),
                    Unmatched = true,
                    Errors = new List<string> { "未匹配到已知帧头" }
                }, now);
                buffer.Clear();
            }
        }

        private string CurrentDeviceKey()
        {
            lock (_gate) return string.IsNullOrWhiteSpace(_deviceKey) ? _host : _deviceKey;
        }

        private bool CurrentRecordEnabled()
        {
            lock (_gate) return _recordToFile;
        }

        private bool CurrentRawStream()
        {
            lock (_gate) return _rawStream;
        }

        private string CurrentProtocolId()
        {
            lock (_gate) return _protocolId;
        }

        private void HandleIncomingRaw(long gen, ProtocolProfile profile, FrameParser.RawFrame raw, long nowMs)
        {
            lock (_gate)
            {
                if (gen != _sessionGen) return;
            }
            var deviceKey = CurrentDeviceKey();
            string rawHex;
            ParsedFrame? parsed = null;
            if (raw.Template != null)
            {
                parsed = FrameParser.ParseFrame(profile, raw, nowMs);
                parsed.DeviceKey = deviceKey;
                rawHex = parsed.RawHex;
                if (CurrentRecordEnabled())
                {
                    try
                    {
                        _owner._repo.Insert(parsed);
                        _owner._raw.Enqueue(deviceKey, nowMs, parsed.RawHex);
                    }
                    catch (Exception ex) { _owner._logger.LogWarning(ex, "车助手落盘失败"); }
                }
            }
            else
            {
                rawHex = FrameParser.BytesToHex(raw.Bytes);
                if (CurrentRecordEnabled())
                {
                    try { _owner._raw.Enqueue(deviceKey, nowMs, rawHex); }
                    catch (Exception ex) { _owner._logger.LogWarning(ex, "车助手落盘失败"); }
                }
            }

            var entry = new AssistantLogEntry
            {
                Timestamp = nowMs,
                TimeText = DateTimeOffset.FromUnixTimeMilliseconds(nowMs).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff"),
                Direction = "RX",
                RawHex = rawHex,
                Bytes = raw.Bytes.Length,
                Parsed = parsed,
                Note = raw.Template == null ? "未匹配到已知帧头" : null
            };
            AddLog(entry);
        }

        /// <summary>透明流模式：按 TCP 到达块原样记录一条 RX，不切帧、不解析。</summary>
        private void HandleRawChunk(long gen, byte[] bytes)
        {
            lock (_gate)
            {
                if (gen != _sessionGen) return;
            }

            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var deviceKey = CurrentDeviceKey();
            var rawHex = FrameParser.BytesToHex(bytes);
            if (CurrentRecordEnabled())
            {
                try { _owner._raw.Enqueue(deviceKey, nowMs, rawHex); }
                catch (Exception ex) { _owner._logger.LogWarning(ex, "车助手落盘失败"); }
            }

            AddLog(new AssistantLogEntry
            {
                Timestamp = nowMs,
                TimeText = DateTimeOffset.FromUnixTimeMilliseconds(nowMs).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff"),
                Direction = "RX",
                RawHex = rawHex,
                Bytes = bytes.Length,
                Parsed = null,
                Note = "原始流（未切帧）"
            });
        }

        public async Task<(bool Ok, int Bytes, string? Error)> SendAsync(string hexText, string? text = null)
        {
            byte[] bytes;
            if (text != null)
            {
                bytes = Encoding.UTF8.GetBytes(text);
                if (bytes.Length == 0) return (false, 0, "文本内容为空");
            }
            else
            {
                var (hexBytes, hexError) = FrameParser.ParseHexStrict(hexText);
                if (hexError != null) return (false, 0, hexError);
                bytes = hexBytes;
            }
            if (bytes.Length > 65535) return (false, 0, "单次发送报文不能超过 65535 字节");

            NetworkStream? stream;
            string deviceKey;
            bool record;
            lock (_gate)
            {
                if (_status != "connected" || _stream == null) return (false, 0, "当前未连接到小车，请先建立连接");
                stream = _stream;
                deviceKey = string.IsNullOrWhiteSpace(_deviceKey) ? _host : _deviceKey;
                record = _recordToFile;
            }

            await _writeLock.WaitAsync();
            try
            {
                await stream.WriteAsync(bytes);
                await stream.FlushAsync();
            }
            catch (Exception ex)
            {
                SetStreamFailure(stream, ex.Message);
                return (false, 0, "发送失败：" + ex.Message);
            }
            finally
            {
                _writeLock.Release();
            }

            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var hex = FrameParser.BytesToHex(bytes);
            if (record)
            {
                try { RecordOutgoing(deviceKey, bytes, nowMs); }
                catch (Exception ex) { _owner._logger.LogWarning(ex, "车助手发送报文落盘失败"); }
            }
            AddLog(new AssistantLogEntry
            {
                Timestamp = nowMs,
                TimeText = DateTimeOffset.FromUnixTimeMilliseconds(nowMs).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff"),
                Direction = "TX",
                RawHex = hex,
                Bytes = bytes.Length
            });
            return (true, bytes.Length, null);
        }

        private void SetStreamFailure(NetworkStream stream, string message)
        {
            lock (_gate)
            {
                if (!ReferenceEquals(_stream, stream)) return;
                _stream = null;
                _connectedAt = null;
                _status = "error";
                _lastError = message;
                BroadcastStatusLocked();
            }
            try { stream.Dispose(); } catch { }
        }

        private void RecordOutgoing(string deviceKey, byte[] bytes, long nowMs)
        {
            var profile = _owner._protocols.ResolveProfile(CurrentProtocolId(), _owner._config.Service.DefaultProtocolId);
            var seg = FrameParser.Segment(bytes, bytes.Length, profile.Templates, final: true);
            foreach (var raw in seg.Frames)
            {
                if (raw.Template != null)
                {
                    var parsed = FrameParser.ParseFrame(profile, raw, nowMs);
                    parsed.DeviceKey = deviceKey;
                    _owner._repo.Insert(parsed);
                    _owner._raw.Enqueue(deviceKey, nowMs, parsed.RawHex);
                }
                else
                {
                    _owner._raw.Enqueue(deviceKey, nowMs, FrameParser.BytesToHex(raw.Bytes));
                }
            }
            if (seg.Frames.Count == 0)
            {
                _owner._raw.Enqueue(deviceKey, nowMs, FrameParser.BytesToHex(bytes));
            }
        }

        private void AddLog(AssistantLogEntry entry)
        {
            string json;
            lock (_gate)
            {
                entry.Id = ++_logSeq;
                _logs.Add(entry);
                if (_logs.Count > MaxLogs) _logs.RemoveRange(0, _logs.Count - MaxLogs);
                json = JsonSerializer.Serialize(new { type = "assistant-log", sessionId = Id, entry }, JsonDefaults.Compact);
            }
            _owner.BroadcastJson(json);
        }
    }
}
