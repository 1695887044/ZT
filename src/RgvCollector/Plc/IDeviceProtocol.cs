using System.Text.Json;
using System.Text.Json.Serialization;

namespace RgvCollector.Plc;

/// <summary>每次调用独立管理一个数据源，取消时释放连接。连接期间每秒至少返回一次快照，也要报告断线。</summary>
public interface IDeviceProtocol
{
    string Id { get; }
    string DisplayName { get; }
    // 可选的编辑器描述和离线校验。未提供时仍可通过通用 JSON 参数和自定义类型接入。
    ProtocolEditor? Editor => null;
    IReadOnlyList<ReadBlock>? Preview(DeviceSource source) => null;
    IAsyncEnumerable<DeviceReading> ReadAsync(DeviceSource source, CancellationToken cancellationToken);
}

public sealed record OptionField(string Key, string Label, object DefaultValue,
    Dictionary<string, string>? Choices = null, bool Advanced = false);
public sealed record ProtocolEditor(OptionField[] Fields, string[] Types, string AddressHint,
    VariableDefinition[] Example, Dictionary<string, object>? ExampleOptions = null);
public sealed record ReadBlock(string Area, int Start, int Count, string Unit, List<string> Variables);

public sealed record DeviceSource(string Id, string Protocol, VariableDefinition[] Variables)
{
    public bool Enabled { get; init; } = true;
    public string? Name { get; init; }
    public int IntervalMs { get; init; } = 500;
    public JsonElement Options { get; init; } = JsonSerializer.SerializeToElement(new { });
}

public sealed record VariableDefinition(string Name, string Address, string Type)
{
    public string? Unit { get; init; }
    public bool MergeAdjacentRead { get; init; } = true;
    public double Scale { get; init; } = 1;
    public double Offset { get; init; }
    public Dictionary<int, string>? Bits { get; init; }
}

[JsonConverter(typeof(JsonStringEnumConverter<SampleQuality>))]
public enum SampleQuality { Bad, Uncertain, Good }

/// <summary>采样时间为 Unix 毫秒。值恒定时也要更新。每次返回该设备全部变量。</summary>
public sealed record VariableReading(string Name, object? Value, SampleQuality Quality, long? UpdatedAt);
public sealed record DeviceReading(bool Connected, string State, string? Error, IReadOnlyList<VariableReading> Variables);

public sealed record PlcVariable(string Name, string Address, string Type, string? Unit,
    object? Value, SampleQuality Quality, long? UpdatedAt, Dictionary<int, string>? Bits);
public sealed record PlcSnapshot(string State, string? Error, PlcVariable[] Variables, string Revision);

internal sealed record PlcConfig([property: JsonRequired] bool Enabled, [property: JsonRequired] DeviceSource[] Sources);
