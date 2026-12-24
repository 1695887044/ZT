namespace RgvCollector.Protocols;

/// <summary>RGV 默认协议：与参考页「报文解析器」内置模板保持一致，并指定设备标识字段为「小车ID」。</summary>
public static class DefaultProtocols
{
    public const string DefaultProfileId = "proto_default";

    public static ProtocolDocument CreateDefaultDocument() => new()
    {
        App = "frame-parser",
        Schema = 3,
        ActiveProfile = DefaultProfileId,
        Profiles = new List<ProtocolProfile>
        {
            new()
            {
                Id = DefaultProfileId,
                Name = "默认协议",
                LineRegex = "",
                LineRegexSkip = false,
                DeviceIdField = "小车ID",
                Templates = DefaultTemplates()
            }
        }
    };

    public static List<FrameTemplate> DefaultTemplates() => new() { UpTemplate(), DownTemplate() };

    private static FieldDef F(string name, int offset, int size, string type, string? note = null, string? unit = null,
        double scale = 1, string? enumText = null, List<BitDef>? bitList = null)
    {
        return new FieldDef
        {
            Name = name,
            Offset = offset,
            Size = size,
            Type = type,
            Endian = "be",
            Unit = unit ?? "",
            Scale = scale,
            EnumText = enumText ?? "",
            Note = note ?? "",
            BitList = bitList
        };
    }

    private static BitDef B(int index, string name, string on = "", string off = "") =>
        new() { Index = index, Name = name, On = on, Off = off };

    private static FrameTemplate UpTemplate() => new()
    {
        Id = "up",
        Name = "上行帧",
        Direction = "TX",
        Match = "C5 56",
        MatchRegex = "",
        RegexMode = "header",
        LenOffset = 2,
        LenSize = 2,
        LenEndian = "be",
        LenMode = "payload",
        CrcLen = 2,
        CrcAlgo = "modbus",
        CrcEndian = "be",
        Note = "按 PLC 发送代码整理：普通帧 32 字节（数据区 26），读写帧 232 字节（数据区 226）",
        Fields = new List<FieldDef>
        {
            F("帧头", 0, 1, "hex", "固定 0xC5"),
            F("命令", 1, 1, "hex", "固定 0x56"),
            F("数据长度", 2, 2, "u", "普通帧 0x001A（26），读写帧 0x00E2（226）", "字节"),
            F("序列号", 4, 2, "u", "Write_Num，高位在前，0~255 递增"),
            F("小车ID", 6, 2, "u"),
            F("目标RFID", 8, 4, "hex"),
            F("位移距离", 12, 4, "u", unit: "mm"),
            F("运动方向", 16, 1, "u", enumText: "0=停止\n1=正向\n2=反向"),
            F("速度", 17, 2, "u", "JOG 速度，代码限制在 2~10"),
            F("触发标志", 19, 1, "bits", "bit0 运动触发 / bit1 Mark 标志 / bit2 任务取消 / bit3 使能",
                bitList: new List<BitDef>
                {
                    B(0, "运动触发"), B(1, "Mark标志"), B(2, "任务取消"), B(3, "使能")
                }),
            F("运动暂停", 20, 1, "u", enumText: "0=否\n1=暂停"),
            F("JOG", 21, 1, "u", enumText: "0=停止\n1=点动"),
            F("控制标志", 22, 1, "bits", "bit0 低速模式 / bit1 通行权标记 / bit2 释放Mark / bit3 车载IO模式 / bit4 数据分析 / bit5 重启 / bit6 心跳",
                bitList: new List<BitDef>
                {
                    B(0, "低速模式"), B(1, "通行权标记"), B(2, "释放Mark"), B(3, "车载IO模式"),
                    B(4, "数据分析"), B(5, "小车重启"), B(6, "心跳标记")
                }),
            F("保留", 23, 1, "hex"),
            F("通行权区域", 24, 2, "u"),
            F("车载IO_1", 26, 1, "u"),
            F("车载IO_2", 27, 1, "u"),
            F("数据操作码", 28, 2, "u", enumText: "0=无\n1=读取数据\n2=写入数据"),
            F("数据内容", 30, 200, "hex", "读写帧的 200 字节数据区；普通帧没有这一段"),
            F("CRC16", -2, 2, "hex", "按实际帧长取最后 2 字节")
        }
    };

    private static FrameTemplate DownTemplate() => new()
    {
        Id = "down",
        Name = "下行帧",
        Direction = "RX",
        Match = "D5 56",
        MatchRegex = "",
        RegexMode = "header",
        LenOffset = 2,
        LenSize = 2,
        LenEndian = "be",
        LenMode = "payload",
        CrcLen = 2,
        CrcAlgo = "modbus",
        CrcEndian = "be",
        Note = "按 PLC 接收代码整理：普通帧 38 字节、分析帧 69 字节、读写帧 238/269 字节",
        Fields = new List<FieldDef>
        {
            F("帧头", 0, 1, "hex", "固定 0xD5"),
            F("命令", 1, 1, "hex", "固定 0x56"),
            F("数据长度", 2, 2, "u", "0x0020 / 0x003F / 0x00E8 / 0x0107", "字节"),
            F("序列号", 4, 2, "u"),
            F("小车ID", 6, 2, "u"),
            F("当前RFID", 8, 4, "hex"),
            F("目的地RFID", 12, 4, "hex"),
            F("小车状态", 16, 4, "bits", "32 位状态字，含义见下方位定义",
                bitList: new List<BitDef>
                {
                    B(0, "重启"), B(1, "到达工作点"), B(2, "到达停车位"), B(3, "暂停"),
                    B(4, "请求通行"), B(5, "运行中"), B(6, "光电停止"), B(7, "手动停止"),
                    B(13, "丢失位置"), B(18, "无基准"), B(19, "找到基准"), B(26, "心跳")
                }),
            F("小车警告", 20, 2, "bits", "WarningSTate 的 bit0~bit15"),
            F("小车报错", 22, 2, "bits", "ErrorSTate 的 bit0~bit15"),
            F("任务执行状态", 24, 1, "u", "取值 0~15；0x0F 表示未到达工作点", enumText: "15=未到达工作点"),
            F("运动方向", 25, 1, "u", enumText: "0=停止\n1=正向\n2=反向"),
            F("保留", 26, 4, "hex"),
            F("车载IO输入1", 30, 1, "u"),
            F("车载IO输入2", 31, 1, "u"),
            F("车载IO输出1", 32, 1, "u"),
            F("车载IO输出2", 33, 1, "u"),
            F("保留", 34, 1, "hex"),
            F("数据存储状态", 35, 1, "u", enumText: "0=无\n1=读取完成\n2=写入完成"),
            F("事件扩展数据", 36, 31, "hex", "分析帧为 36~66 字节；读写帧从这里开始是 200 字节数据区"),
            F("CRC16", -2, 2, "hex", "按实际帧长取最后 2 字节")
        }
    };
}
