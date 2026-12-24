using System.Net;
using System.Net.Sockets;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using VisionMaster;
using VisionMaster.Communications;

namespace RgvCollector.Plc;

// VM 的 Worker 独占连接并按组批量读。宿主只取内存快照，不在 HTTP 或 WebSocket 中访问 PLC。
internal abstract class VisionMasterProtocol : IDeviceProtocol
{
    public abstract string Id { get; }
    public abstract string DisplayName { get; }
    public abstract ProtocolEditor Editor { get; }
    protected static readonly string[] CommonTypes = ["Bool", "Int16", "UInt16", "Int32", "UInt32", "Float", "Double", "Int64", "UInt64"];
    protected static OptionField[] LinkFields(int port, params OptionField[] extra) =>
    [
        new("ip", "IP 地址", "127.0.0.1"), new("port", "端口", port), .. extra,
        new("connectTimeoutMs", "连接超时 (ms)", 3000, Advanced: true),
        new("readTimeoutMs", "读取超时 (ms)", 2000, Advanced: true),
        new("retryIntervalMs", "重连间隔 (ms)", 1000, Advanced: true)
    ];
    protected record Link(EthernetConfigBase Config, Func<VariableDefinition, Type, string> Address);
    protected abstract Link Configure(DeviceSource source);

    protected static readonly JsonSerializerOptions OptionsJson = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        Converters = { new JsonStringEnumConverter(allowIntegerValues: false) }
    };

    protected abstract record LinkOptions(string Ip, int Port)
    {
        public int ConnectTimeoutMs { get; init; } = 3000;
        public int ReadTimeoutMs { get; init; } = 2000;
        public int RetryIntervalMs { get; init; } = 1000;

        public T Apply<T>(T link) where T : EthernetConfigBase
        {
            if (!IPAddress.TryParse(Ip, out var ip) || ip.AddressFamily != AddressFamily.InterNetwork ||
                ip.ToString() != Ip || Port is < 1 or > 65535)
                throw new InvalidDataException("请配置完整的 IPv4 地址和 1～65535 的端口号");
            if (ConnectTimeoutMs is < 100 or > 60000 || ReadTimeoutMs is < 100 or > 60000 ||
                RetryIntervalMs is < 100 or > 30000)
                throw new InvalidDataException("连接或读超时应为 100～60000 ms，重连间隔应为 100～30000 ms");
            link.IpAddress = Ip;
            link.Port = Port;
            link.TimeoutMs = ConnectTimeoutMs;
            link.ReadTimeoutMs = ReadTimeoutMs;
            link.RetryIntervalMs = RetryIntervalMs;
            return link;
        }
    }

    private (Link Link, Point[] Points) Prepare(DeviceSource source)
    {
        var link = Configure(source);
        // 全部点位校验通过后才允许建连，避免错误地址退回 DLL 的非批量单读。
        var points = source.Variables.Select(definition =>
        {
            var type = ResolveType(definition.Type);
            if (definition.Bits is { Count: > 0 } bits)
            {
                var width = type == typeof(bool) ? 1 : System.Runtime.InteropServices.Marshal.SizeOf(type) * 8;
                if (type == typeof(float) || type == typeof(double) || bits.Keys.Any(i => i >= width))
                    throw new InvalidDataException($"{definition.Name} 的位号与类型 {definition.Type} 不匹配");
            }
            var address = link.Address(definition, type);
            return new Point(source.Id, definition, address, type);
        }).ToArray();
        return (link, points);
    }

    public IReadOnlyList<ReadBlock> Preview(DeviceSource source)
    {
        var (link, points) = Prepare(source);
        return OfflineReadPlan.Build(source.Id, link.Config.Type, points.Select(p => p.Variable).ToArray());
    }

    public async IAsyncEnumerable<DeviceReading> ReadAsync(DeviceSource source,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var (link, points) = Prepare(source);
        var config = new CommunicationConfig(source.Id, link.Config)
        {
            ReadCycleMs = source.IntervalMs, IsolateFaultedSegments = true, AutoReconnect = true
        };
        cancellationToken.ThrowIfCancellationRequested();
        using var manager = new AdvancedCommunicationManager();
        manager.AddConnection(config);
        using (manager.BeginBatchRegistration())
            foreach (var point in points) manager.RegisterVariable(point.Variable);
        manager.RequestConnect(source.Id);

        // Hub 每 250 ms 合并一次。快扫描仍由 DLL 独立执行，限制整张点表的复制和序列化频率。
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(Math.Clamp(source.IntervalMs, 250, 500)));
        do
        {
            var state = manager.GetConnectionState(source.Id);
            var connected = state == ConnectionState.Connected;
            var cutoff = Environment.TickCount64 - Math.Max(3L * source.IntervalMs, link.Config.ReadTimeoutMs + source.IntervalMs);
            var values = points.Select(p => p.Read(connected, cutoff)).ToArray();
            yield return new DeviceReading(connected, state.ToString(), manager.GetConnectionError(source.Id), values);
        } while (await timer.WaitForNextTickAsync(cancellationToken));
    }

    private static Type ResolveType(string name) => name.ToLowerInvariant() switch
    {
        "bool" or "boolean" => typeof(bool), "byte" => typeof(byte), "sbyte" => typeof(sbyte),
        "int16" or "short" => typeof(short), "uint16" or "ushort" => typeof(ushort),
        "int32" or "int" => typeof(int), "uint32" or "uint" => typeof(uint),
        "float" or "float32" or "single" => typeof(float), "double" or "float64" => typeof(double),
        "int64" or "long" => typeof(long), "uint64" or "ulong" => typeof(ulong),
        _ => throw new InvalidDataException($"不支持变量类型 {name}")
    };

    private sealed class Point
    {
        private sealed record Sample(object? Value, long Timestamp, long Tick);
        private Sample? _latest;
        public CommunicationVariable Variable { get; }

        public Point(string connection, VariableDefinition definition, string address, Type type)
        {
            Variable = new CommunicationVariable
            {
                ConnectionName = connection, VariableName = definition.Name, Address = address,
                MergeAdjacentRead = definition.MergeAdjacentRead,
                ValueType = type.AssemblyQualifiedName!, AccessMode = VariableAccessMode.ReadOnly,
                // DLL 的 LastUpdateTime 只随数值变化更新。转换回调覆盖每次成功解码，包括恒值。
                EngineeringConverter = raw =>
                {
                    Volatile.Write(ref _latest, new Sample(raw, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Environment.TickCount64));
                    return raw;
                }
            };
        }

        public VariableReading Read(bool connected, long cutoff)
        {
            var quality = Variable.Quality;
            var sample = Volatile.Read(ref _latest);
            var status = !connected || sample is null || quality == VariableQuality.Bad ? SampleQuality.Bad
                : quality == VariableQuality.Good && sample.Tick >= cutoff ? SampleQuality.Good : SampleQuality.Uncertain;
            return new(Variable.VariableName, sample?.Value, status, sample?.Timestamp);
        }
    }
}
