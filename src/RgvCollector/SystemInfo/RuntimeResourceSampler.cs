using System.Diagnostics;
using System.Runtime.InteropServices;

namespace RgvCollector.SystemInfo;

public sealed class RuntimeResourceSampler
{
    private readonly object _gate = new();
    private readonly Process _process = Process.GetCurrentProcess();
    private TimeSpan _lastCpu;
    private long _lastTick;

    public RuntimeResourceSampler()
    {
        _lastCpu = _process.TotalProcessorTime;
        _lastTick = Environment.TickCount64;
    }

    public object Snapshot()
    {
        lock (_gate)
        {
            _process.Refresh();
            var nowTick = Environment.TickCount64;
            var nowCpu = _process.TotalProcessorTime;
            var elapsedMs = Math.Max(1, nowTick - _lastTick);
            var cpuMs = Math.Max(0, (nowCpu - _lastCpu).TotalMilliseconds);
            var cpuPercent = Math.Clamp(cpuMs / (elapsedMs * Math.Max(1, Environment.ProcessorCount)) * 100d, 0, 100);
            _lastTick = nowTick;
            _lastCpu = nowCpu;

            var memory = ReadMemory();
            return new
            {
                process = new
                {
                    workingSetBytes = _process.WorkingSet64,
                    privateMemoryBytes = _process.PrivateMemorySize64,
                    managedBytes = GC.GetTotalMemory(false),
                    gcHeapBytes = GC.GetGCMemoryInfo().HeapSizeBytes,
                    cpuPercent = Math.Round(cpuPercent, 1),
                    threadCount = _process.Threads.Count,
                    handleCount = TryGetHandleCount()
                },
                host = new
                {
                    totalMemoryBytes = memory.Total,
                    availableMemoryBytes = memory.Available,
                    usedMemoryBytes = memory.Total > 0 ? Math.Max(0, memory.Total - memory.Available) : 0,
                    memorySource = memory.Source,
                    processorCount = Environment.ProcessorCount
                },
                runtime = new
                {
                    framework = RuntimeInformation.FrameworkDescription,
                    osDescription = RuntimeInformation.OSDescription,
                    architecture = RuntimeInformation.OSArchitecture.ToString(),
                    processId = Environment.ProcessId
                }
            };
        }
    }

    private int? TryGetHandleCount()
    {
        try { return _process.HandleCount; }
        catch { return null; }
    }

    private static (long Total, long Available, string Source) ReadMemory()
    {
        if (OperatingSystem.IsWindows())
        {
            var status = new MemoryStatusEx { Length = (uint)Marshal.SizeOf<MemoryStatusEx>() };
            if (GlobalMemoryStatusEx(ref status))
                return ((long)status.TotalPhys, (long)status.AvailPhys, "Windows");
        }

        var gc = GC.GetGCMemoryInfo();
        var total = gc.TotalAvailableMemoryBytes;
        return (total, Math.Max(0, total - GC.GetTotalMemory(false)), "运行时估算");
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GlobalMemoryStatusEx(ref MemoryStatusEx lpBuffer);

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatusEx
    {
        public uint Length;
        public uint MemoryLoad;
        public ulong TotalPhys;
        public ulong AvailPhys;
        public ulong TotalPageFile;
        public ulong AvailPageFile;
        public ulong TotalVirtual;
        public ulong AvailVirtual;
        public ulong AvailExtendedVirtual;
    }
}
