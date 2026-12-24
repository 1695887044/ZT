using System.Text.Json;
using System.Text.RegularExpressions;
using VisionMaster;
using VisionMaster.Communications;

namespace RgvCollector.Plc;

internal sealed class ModbusTcpProtocol : VisionMasterProtocol
{
    public override string Id => "ModbusTcp";
    public override string DisplayName => "Modbus TCP";
    public override ProtocolEditor Editor { get; } = new(
        LinkFields(502, new("station", "站号", 1),
            new("byteOrder", "字序", "CDAB", Enum.GetNames<ByteOrderFormat>().ToDictionary(s => s)),
            new("mArea", "M 地址映射", "Disabled", new()
            {
                ["Disabled"] = "不使用 M 地址", ["FC1"] = "FC01 线圈", ["FC2"] = "FC02 离散输入",
                ["FC3"] = "FC03 保持寄存器", ["FC4"] = "FC04 输入寄存器"
            }), new("mBase", "M0 零基偏移", 0)),
        CommonTypes,
        "00001 线圈、10001 离散输入、30001 输入寄存器、40001 保持寄存器。x=3;100 等同 40101。M100 取所选区的 M0 偏移加 100。",
        [new("小车状态", "M100", "UInt16") { Bits = new() { [0] = "运行中", [1] = "暂停" } },
         new("速度", "M104", "UInt16") { Unit = "mm/s" }], new() { ["mArea"] = "FC3" });

    private enum MArea { Disabled, FC1, FC2, FC3, FC4 }
    private sealed record Settings(string Ip, int Port = 502, byte Station = 1,
        ByteOrderFormat ByteOrder = ByteOrderFormat.CDAB, MArea MArea = MArea.Disabled, int MBase = 0) : LinkOptions(Ip, Port);

    protected override Link Configure(DeviceSource source)
    {
        var s = source.Options.Deserialize<Settings>(OptionsJson) ?? throw new InvalidDataException("缺少 Modbus TCP 参数");
        if (!Enum.IsDefined(s.ByteOrder)) throw new InvalidDataException("Modbus 字序无效");
        if (!Enum.IsDefined(s.MArea) || s.MBase is < 0 or > 65535) throw new InvalidDataException("请检查 M 地址映射和 M0 偏移（0～65535）");
        return new(s.Apply(new ModbusTcpConfig { Type = CommunicationType.ModbusTcp, ByteOrder = s.ByteOrder }),
            (variable, type) => Address(variable, type, s));
    }

    private static string Address(VariableDefinition variable, Type type, Settings settings)
    {
        var station = settings.Station;
        var address = variable.Address.ToLowerInvariant();
        if (Regex.IsMatch(address, @"^m[0-9]{1,5}\z"))
        {
            if (settings.MArea == MArea.Disabled) throw new InvalidDataException($"{variable.Name} 使用了 M 地址，请先选择 M 地址映射并核对 M0 偏移");
            address = $"x={(int)settings.MArea};{settings.MBase + int.Parse(address[1..])}";
        }
        // 拒绝 40000 等无效边界，防止旧地址兼容规则将其解释成线圈。
        if (Regex.IsMatch(address, @"^[0134][0-9]{4}\z") && !address.EndsWith("0000", StringComparison.Ordinal))
        {
            var fc = address[0] switch { '0' => 1, '1' => 2, '3' => 4, _ => 3 };
            address = $"s={station};x={fc};{int.Parse(address[1..]) - 1}";
        }
        else if (Regex.IsMatch(address, @"^x=[1-4];[0-9]{1,5}\z"))
            address = $"s={station};{address}";
        else
            throw new InvalidDataException($"{variable.Name} 的 Modbus 地址无效，请使用 40001 或 x=3;0 等格式");
        var poll = PollAddressResolver.ParseLegacy(address, type.FullName);
        if (poll?.Protocol != PollProtocol.Modbus || poll.Start + poll.SpanUnits > 65536 ||
            poll.IsBitArea != (type == typeof(bool)) || type == typeof(byte) || type == typeof(sbyte))
            throw new InvalidDataException($"{variable.Name} 的 Modbus 地址 {variable.Address} 与类型 {variable.Type} 不匹配或超出范围");
        return address;
    }
}
