using Microsoft.Win32;
using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.ServiceProcess;
using System.Text.Json;
using static Rgv.Offline.Package;

namespace Rgv.Offline;

// 只管理与本目录匹配的进程或已注册服务。保持服务账户、注册参数及原启动方式。
internal sealed class Collector : IDisposable
{
    private readonly string root, exe, serviceName;
    private readonly HttpClient http;
    private ServiceController? service;
    private Process? process;
    private readonly bool sameService;
    internal bool Running { get; private set; }
    internal string Mode => service != null ? "Windows 服务" : Running ? "免安装" : "已停机";
    internal string? OtherRaw { get; }
    internal string ServiceName => serviceName;
    internal bool RegisteredHere => sameService;
    internal bool PortableInSession
    {
        get
        {
            using var self = Process.GetCurrentProcess();
            return process is { HasExited: false } && process.SessionId == self.SessionId;
        }
    }
    internal static bool Same(string a,string b) => string.Equals(Path.TrimEndingDirectorySeparator(Path.GetFullPath(a)),
        Path.TrimEndingDirectorySeparator(Path.GetFullPath(b)),StringComparison.OrdinalIgnoreCase);
    private record Listener(int Port, string? ListenAddress, bool AllowLan);
    private record Storage(string? RootDir);
    private record Config(Listener Web, Listener Tcp, string? ServiceName, Storage? Storage);
    private record Status(string Home, string Version, bool IsWindowsService, string ServiceName, int ProcessId, TcpState Tcp, bool RestartRequired);
    private record TcpState(bool Listening, int RuntimePort);
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
    private readonly int tcpPort;
    private Status? StatusOf() => JsonSerializer.Deserialize<Status>(http.GetStringAsync("api/status").GetAwaiter().GetResult(), Options);
    internal Collector(string path)
    {
        root = path;
        exe = Path.Combine(root, Exe);
        var cfg = JsonSerializer.Deserialize<Config>(File.ReadAllText(Path.Combine(root,"config/service.json")), Options)!;
        serviceName = cfg.ServiceName ?? "RgvCollector";
        Require(serviceName.Length is > 0 and <= 256 && serviceName.IndexOfAny(['/', '\\']) < 0,"服务名无效。");
        using var key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\"+serviceName);
        var image = (key?.GetValue("ImagePath") as string)?.Trim();
        sameService = image != null && (image.Equals(exe,StringComparison.OrdinalIgnoreCase) || image.Equals("\"" + exe + "\"",StringComparison.OrdinalIgnoreCase));
        if (cfg.Storage?.RootDir is { Length: >0 } storage && !Same(Path.Combine(root,storage),Path.Combine(root,"data")))
            OtherRaw = Path.GetFullPath(Path.Combine(root,storage,"raw"));
        var address = cfg.Web.AllowLan ? null : cfg.Web.ListenAddress;
        Require(address is null or "" or "localhost" or "127.0.0.1" or "0.0.0.0" or "*" or "+" or "::" or "::1" or "[::]",
            "自动检查要求 Web 监听本机回环，请先核对监听配置。");
        var host = address is "::" or "::1" or "[::]" ? "[::1]" : "127.0.0.1";
        tcpPort = cfg.Tcp.Port;
        http = new HttpClient(new HttpClientHandler { AllowAutoRedirect=false, UseProxy=false }) {
            BaseAddress=new Uri($"http://{host}:{cfg.Web.Port}/"),Timeout=TimeSpan.FromSeconds(4)
        };
        Status? status;
        try { status = StatusOf(); }
        catch (HttpRequestException e) when (e.InnerException is System.Net.Sockets.SocketException { SocketErrorCode:System.Net.Sockets.SocketError.ConnectionRefused })
        {
            if (sameService)
            {
                using var sc = new ServiceController(serviceName);
                Require(sc.Status == ServiceControllerStatus.Stopped, "服务仍在运行，无法连接其本机接口。");
            }
            EnsureStopped();
            return;
        }
        if (status == null || !Same(status.Home,root) || status.RestartRequired) throw new InvalidOperationException("运行目录不匹配或监听设置待重启，请先核对服务配置。");
        Running = true;
        if (status.IsWindowsService)
        {
            Require(sameService && status.ServiceName == serviceName, "服务路径或名称与当前目录不匹配，请从部署电脑核对注册参数。");
            service = new ServiceController(serviceName);
            Require(service.Status == ServiceControllerStatus.Running,"服务尚未就绪。");
        }
        else if (status.ProcessId > 0)
        {
            process = Process.GetProcessById(status.ProcessId);
            Require(Same(process.MainModule!.FileName,exe),"运行进程与所选程序目录不匹配。");
        }
    }
    private void EnsureStopped()
    {
        using var check = File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
    }
    internal void Stop()
    {
        if (service != null)
        {
            service.Refresh();
            if (service.Status != ServiceControllerStatus.Stopped && service.Status != ServiceControllerStatus.StopPending) service.Stop(false);
            service.WaitForStatus(ServiceControllerStatus.Stopped,TimeSpan.FromSeconds(45));
        }
        else if (process is {HasExited:false})
        {
            if (!EventWaitHandle.TryOpenExisting(@"Local\RgvCollector.Stop."+process.Id,out var signal))
                throw new InvalidOperationException("请在原控制台按 Ctrl+C 正常停止旧版后重试。");
            using (signal) signal.Set();
            Require(process.WaitForExit(45000),"等待采集程序退出超时。");
        }
        else Require(!Running || process != null || launching,"旧版免安装程序需先按 Ctrl+C 正常停止，再重新打开升级工具。");
        EnsureStopped();
    }
    // 仅用于管理员明确确认后启动本目录已注册、已停机的 Windows 服务。
    internal void StartRegistered()
    {
        Require(!Running && sameService, "仅可启动已停止且注册路径一致的采集服务。");
        service = new ServiceController(serviceName);
        Require(service.Status == ServiceControllerStatus.Stopped, "服务状态已变化，请重新确认。");
        Running = true;
        Start();
    }
    private bool launching;
    internal void Start()
    {
        if (!Running) return;
        if (service != null)
        {
            service.Start();
            service.WaitForStatus(ServiceControllerStatus.Running,TimeSpan.FromSeconds(45));
        }
        else
        {
            launching = true;
            process?.Dispose();
            process = null;
            // 独立控制台，不继承升级工具持有的文件、锁和管道句柄。
            const uint newConsole = 0x10, noWindow = 0x08000000;
            var flags = Console.IsOutputRedirected && Environment.GetCommandLineArgs().Length > 1 ? noWindow : newConsole;
            var startup = new StartupInfo { Size=Marshal.SizeOf<StartupInfo>() };
            var command = new StringBuilder($"\"{exe}\" \"--home={root}\"");
            if (!CreateProcessW(exe,command,0,0,false,flags,0,root,ref startup,out var child))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            try { process = Process.GetProcessById(child.Id); }
            finally
            {
                CloseHandle(child.Thread);
                CloseHandle(child.Handle);
            }
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        public int Size;
        public nint Reserved, Desktop, Title;
        public int X, Y, Width, Height, Columns, Rows, Attributes, Flags;
        public short Show, ReservedSize;
        public nint ReservedBytes, Input, Output, Error;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct ChildInfo { public nint Handle, Thread; public int Id, ThreadId; }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)]
    private static extern bool CreateProcessW(string executable, StringBuilder command, nint processSecurity, nint threadSecurity,
        bool inherit, uint flags, nint environment, string directory, ref StartupInfo startup, out ChildInfo child);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(nint handle);
    internal void Healthy(string version, string indexHash)
    {
        if (!Running) return;
        string error = "服务未响应";
        var timer = Stopwatch.StartNew();
        do
        {
            if (process?.HasExited == true) throw new InvalidOperationException("采集程序启动后退出，请检查 logs。");
            try
            {
                var status = StatusOf();
                Require(status != null && Same(status.Home,root) && status.Version == version && status.IsWindowsService == (service != null) &&
                    (process == null || process.Id == status.ProcessId) && status.Tcp.Listening && status.Tcp.RuntimePort == tcpPort,
                    "版本、进程、目录或 TCP 监听未通过检查。");
                var index = http.GetByteArrayAsync("index.html").GetAwaiter().GetResult();
                Require(Hash(index) == indexHash,"网页入口校验失败。");
                using var projects = JsonDocument.Parse(http.GetStringAsync("api/twin/projects").GetAwaiter().GetResult());
                Require(projects.RootElement.ValueKind == JsonValueKind.Array,"项目库读取失败。");
                using var collection = JsonDocument.Parse(http.GetStringAsync("api/collection").GetAwaiter().GetResult());
                Require(!collection.RootElement.TryGetProperty("error",out var e) || string.IsNullOrEmpty(e.GetString()),"当前采集配置加载失败。");
                return;
            }
            catch (Exception ex) { error = ex.Message; }
            Thread.Sleep(400);
        } while (timer.Elapsed.TotalSeconds < 25);
        throw new InvalidOperationException("健康检查失败，" + error);
    }
    public void Dispose() { http.Dispose(); service?.Dispose(); process?.Dispose(); }
}
