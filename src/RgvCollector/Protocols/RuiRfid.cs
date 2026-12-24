using System.Globalization;
using static System.Buffers.Binary.BinaryPrimitives;

namespace RgvCollector.Protocols;

internal sealed record RfidGroup(string Start, string? End, string Target);
internal sealed record RfidCommand(string Action, long ConnectionId, ushort CarId, long? Revision = null,
    short? Speed = null, int? Mode = null, string? Start = null, string? End = null,
    RfidGroup[]? Groups = null, bool Confirmed = false);

// R_UI V2.0 §2，长度字段不含前四字节及尾部 CRC。所有多字节数（含 CRC）高位在前。
internal static class RuiRfid
{
    private static uint Uid(string? value)
    {
        if (value?.Length != 8 || !value.All(char.IsAsciiHexDigit) ||
            !uint.TryParse(value, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var number))
            throw new InvalidDataException("UID 需要 8 位十六进制字符。");
        return number;
    }

    private static byte[] Request(byte cmd, ushort carId, int size)
    {
        var data = new byte[size];
        data[0] = 0xA5;
        data[1] = cmd;
        WriteUInt16BigEndian(data.AsSpan(2), (ushort)(size - 6));
        // 与原工具一致，交管固定 0，心跳和读写卡固定 1。响应序号不作为任务结束标志。
        data[5] = (byte)(cmd == 2 ? 0 : 1);
        WriteUInt16BigEndian(data.AsSpan(6), carId);
        return data;
    }

    public static byte[] Encode(RfidCommand c)
    {
        byte[] data;
        switch (c.Action)
        {
            case "heartbeat":
                data = Request(1, c.CarId, 14);
                data[11] = 1;
                break;
            case "hold":
            case "release":
                if (c.Action == "release" && !c.Confirmed) throw new InvalidDataException("请确认解除交管。");
                data = Request(2, c.CarId, 11);
                data[8] = (byte)(c.Action == "hold" ? 1 : 0);
                break;
            case "read":
            case "stopRead":
                data = Request(9, c.CarId, 21);
                if (c.Action == "read")
                {
                    if (c.Mode is not (1 or 2) || c.Speed == null) throw new InvalidDataException("请核对读卡方向和速度。");
                    data[8] = (byte)c.Mode;
                    WriteUInt32BigEndian(data.AsSpan(11), Uid(c.Start));
                    WriteUInt32BigEndian(data.AsSpan(15), Uid(c.End));
                }
                WriteInt16BigEndian(data.AsSpan(9), c.Speed ?? 0);
                break;
            case "write":
            case "batch":
                var batch = c.Action == "batch";
                if (!c.Confirmed) throw new InvalidDataException("请核对并确认写入。");
                if (c.Groups is not { Length: >= 1 and <= 39 } groups || !batch && groups.Length != 1)
                    throw new InvalidDataException("0A 限 1 组，A0 支持 1 至 39 组。");
                if (batch && c.Mode is not (>= 0 and <= 7)) throw new InvalidDataException("请核对 A0 模式位。");
                data = batch ? Request(0xA0, c.CarId, 14 + groups.Length * 12) : Request(0x0A, c.CarId, 25);
                if (batch) { data[8] = (byte)c.Mode!.Value; data[9] = (byte)groups.Length; }
                HashSet<uint> targets = [];
                HashSet<(uint, uint)> ranges = [];
                for (int i = 0; i < groups.Length; i++)
                {
                    var group = groups[i] ?? throw new InvalidDataException("写入分组不能为空。");
                    uint start = Uid(group.Start), end = batch ? Uid(group.End) : 0, target = Uid(group.Target);
                    if (start == target || !targets.Add(target) || !ranges.Add((start, end)))
                        throw new InvalidDataException($"第 {i+1} 组新旧 UID 相同，或目标和范围存在重复。");
                    var offset = batch ? 12 + i * 12 : 8;
                    WriteUInt32BigEndian(data.AsSpan(offset), start);
                    if (batch) WriteUInt32BigEndian(data.AsSpan(offset + 4), end);
                    WriteUInt32BigEndian(data.AsSpan(offset + (batch ? 8 : 5)), target);
                }
                break;
            default: throw new InvalidDataException("不支持的读写卡操作。");
        }
        WriteUInt16BigEndian(data.AsSpan(data.Length - 2), (ushort)Crc16.Compute("modbus", data.AsSpan(0, data.Length - 2))!.Value);
        return data;
    }
}

// 旁路观察，不消费采集解析器的缓冲区。只保留可能构成已知响应的尾部。
internal sealed class RuiDecoder
{
    private readonly byte[] _frame = new byte[134];
    private int _count;
    public void Feed(ReadOnlySpan<byte> bytes, Action<ReadOnlySpan<byte>> receive)
    {
        foreach (var b in bytes)
        {
            if (_count == 0 && b != 0xF5) continue;
            _frame[_count++] = b;
            while (_count >= 4)
            {
                int size = _frame[1] switch { 1 => 134, 9 => 23, 0x0A or 0xA0 => 19, _ => 0 };
                if (size != 0 && ReadUInt16BigEndian(_frame.AsSpan(2)) == size - 6)
                {
                    if (_count < size) break;
                    var frame = _frame.AsSpan(0, size);
                    if (Crc16.Compute("modbus", frame[..^2]) == ReadUInt16BigEndian(frame[^2..]))
                    {
                        receive(frame);
                        _count -= size;
                        _frame.AsSpan(size, _count).CopyTo(_frame);
                        if (_count == 0 || _frame[0] == 0xF5) continue;
                    }
                }
                var next = Array.IndexOf(_frame, (byte)0xF5, 1, _count - 1);
                if (next < 0) { _count = 0; break; }
                _count -= next;
                _frame.AsSpan(next, _count).CopyTo(_frame);
            }
        }
    }
}
