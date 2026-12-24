using System.Text.Json;
using System.Text.RegularExpressions;
using VisionMaster;
using VisionMaster.Communications;

namespace RgvCollector.Plc;

internal sealed class SiemensS7Protocol : VisionMasterProtocol
{
    public override string Id => "SiemensS7";
    public override string DisplayName => "西门子 S7";
    public override ProtocolEditor Editor { get; } = new(
        LinkFields(102, new("cpu", "CPU 型号", "S1200", Enum.GetNames<S7CpuType>()
            .Intersect(Enum.GetNames<HslCommunication.Profinet.Siemens.SiemensPLCS>()).ToDictionary(s => s)),
            new("rack", "机架", 0), new("slot", "插槽", 0)),
        [.. CommonTypes, "Byte", "SByte"],
        "位用 M100.0 或 DB1.DBX0.0，字用 MW100 或 DB1.DBW2。不同区域、不同 DB 分开读取。",
        [new("小车状态", "MW100", "UInt16") { Bits = new() { [0] = "运行中", [1] = "暂停" } },
         new("速度", "MW104", "Int16") { Unit = "mm/s" }]);

    private sealed record Settings(string Ip, int Port = 102, S7CpuType Cpu = S7CpuType.S1200,
        byte Rack = 0, byte Slot = 0) : LinkOptions(Ip, Port);

    protected override Link Configure(DeviceSource source)
    {
        var s = source.Options.Deserialize<Settings>(OptionsJson) ?? throw new InvalidDataException("缺少 S7 参数");
        // VM 的枚举还列出了 S500，但当前驱动无法识别，会静默回退到 S1200。
        if (!Enum.IsDefined(s.Cpu) || !Enum.IsDefined(typeof(HslCommunication.Profinet.Siemens.SiemensPLCS), s.Cpu.ToString()))
            throw new InvalidDataException($"当前驱动不支持 CPU {s.Cpu}");
        if (s.Rack > 7 || s.Slot > 31) throw new InvalidDataException("S7 机架应为 0～7，插槽应为 0～31");
        return new(s.Apply(new SiemensS7Config
        {
            Type = CommunicationType.SiemensS7, S7CpuType = s.Cpu, Rack = s.Rack, Slot = s.Slot
        }), Address);
    }

    private static string Address(VariableDefinition variable, Type type)
    {
        var address = variable.Address.ToUpperInvariant();
        var match = Regex.Match(address, @"^(?:DB[0-9]{1,5}\.DB|[MIQV])([XBWD]?)([0-9]{1,7})(\.[0-7])?\z");
        var poll = PollAddressResolver.ParseLegacy(address, type.FullName);
        var width = match.Groups[1].Value;
        var bit = match.Groups[3].Success;
        if (!match.Success || poll?.Protocol != PollProtocol.S7 || poll.Start + poll.SpanUnits > 2097152 ||
            bit != (type == typeof(bool)) || bit != poll.IsBitAccess ||
            (bit ? width is not ("" or "X") : width switch
            {
                "B" => poll.SpanUnits != 1, "W" => poll.SpanUnits != 2, "D" => poll.SpanUnits != 4,
                "" => false, _ => true
            }))
            throw new InvalidDataException($"{variable.Name} 的 S7 地址 {address} 与类型 {variable.Type} 不匹配或超出范围");
        return address;
    }
}
