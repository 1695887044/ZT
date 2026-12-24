using VisionMaster;
using VisionMaster.Communications;

namespace RgvCollector.Plc;

// 用内存连接跑一次 DLL 的真实计划。每次 Read 都记录一个段，解码回调给出段内变量，
// 即使同地址存在独立读和合并读，也无需根据地址范围猜测归属。此处没有网络连接。
internal sealed class OfflineReadPlan(string id, CommunicationType type) : ICommunicationConnection
{
    private readonly List<ReadBlock> _blocks = [];
    public string ConnectionName => id;
    public CommunicationType Type => type;
    public ByteOrderFormat ByteOrder => ByteOrderFormat.ABCD;
    public bool IsConnected => true;

    public static IReadOnlyList<ReadBlock> Build(string id, CommunicationType type, CommunicationVariable[] variables)
    {
        using var offline = new OfflineReadPlan(id, type);
        foreach (var variable in variables)
            variable.EngineeringConverter = raw =>
            {
                offline._blocks[^1].Variables.Add(variable.VariableName);
                return raw;
            };
        var plan = PollBatchPlanner.Build(variables, PollTransportKind.Ethernet);
        if (plan.FallbackCount > 0 || !plan.Poll(offline) || offline._blocks.Count != plan.SegmentCount ||
            offline._blocks.Sum(b => b.Variables.Count) != variables.Length)
            throw new InvalidDataException("无法为全部变量生成读取计划，请核对地址和数据类型");
        return offline._blocks;
    }

    private void Record(string address, int count, string unit)
    {
        var poll = PollAddressResolver.ParseLegacy(address, typeof(byte).FullName)
            ?? throw new InvalidDataException($"段地址无效 {address}");
        var area = poll.GroupKey.Replace("s=", "站 ").Replace(";", " · ");
        _blocks.Add(new(area, poll.Start, count, unit, []));
    }

    public byte[] ReadBytes(string address, ushort length)
    {
        var words = type == CommunicationType.ModbusTcp;
        Record(address, length, words ? "寄存器" : "字节");
        return new byte[words ? length * 2 : length];
    }

    public bool[] ReadBits(string address, ushort count)
    {
        Record(address, count, "位");
        return new bool[count];
    }

    public bool Connect() => throw new NotSupportedException();
    public bool TestConnection() => throw new NotSupportedException();
    public T Read<T>(string address) where T : struct => throw new NotSupportedException();
    public void Write(string address, object value) => throw new NotSupportedException();
    public void WriteBytes(string address, byte[] data) => throw new NotSupportedException();
    public void Disconnect() { }
    public void Dispose() { }
}
