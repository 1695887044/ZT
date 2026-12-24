using RgvCollector.Protocols;

namespace RgvCollector.Api;

/// <summary>报文文件列表中的一个文件，附带后端统计出的条数与首末时间。</summary>
public sealed class FileInfoDto
{
    public string Name { get; set; } = "";
    public long SizeBytes { get; set; }
    public long LastWriteMs { get; set; }
    public int? Lines { get; set; }
    public long? FirstTs { get; set; }
    public long? LastTs { get; set; }
    public bool IsLive { get; set; }
}

/// <summary>报文文件页左侧的一台设备：身份、在线状态与该设备全部文件。</summary>
public sealed class DeviceFileGroupDto
{
    public string DeviceKey { get; set; } = "";
    public string Name { get; set; } = "";
    public string? RemoteIp { get; set; }
    public bool Online { get; set; }
    public bool Connected { get; set; }
    public bool Bound { get; set; }
    public bool IsLocal { get; set; }
    public bool IsUnknown { get; set; }
    public string? ProtocolName { get; set; }
    public long? LastFrameAt { get; set; }
    public long FrameCount { get; set; }
    public int FileCount { get; set; }
    public long TotalBytes { get; set; }
    public bool StatsLoaded { get; set; }
    public long? FirstTs { get; set; }
    public long? LastTs { get; set; }
    public List<FileInfoDto> Files { get; set; } = new();
}

/// <summary>报文文件页顶部概览与设备列表。</summary>
public sealed class FilesOverviewDto
{
    public string RawDir { get; set; } = "";
    public double RetentionDays { get; set; }
    public double MaxStorageMBPerDevice { get; set; }
    public long TotalBytes { get; set; }
    public long DiskFreeBytes { get; set; }
    public long DiskTotalBytes { get; set; }
    public int DeviceCount { get; set; }
    public int OnlineCount { get; set; }
    public int FileCount { get; set; }
    public long? OldestTs { get; set; }
    public long? NewestTs { get; set; }
    public List<DeviceFileGroupDto> Devices { get; set; } = new();
}

/// <summary>单行解析结果：命中的帧模板与逐字段解析。</summary>
public sealed class FileParseResultDto
{
    public int Line { get; set; }
    public long? Ts { get; set; }
    public string Hex { get; set; } = "";
    public string? ProtocolId { get; set; }
    public string? ProtocolName { get; set; }
    public int FrameCount { get; set; }
    public List<ParsedFrame> Frames { get; set; } = new();
    public string? Error { get; set; }
}
