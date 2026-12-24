using System.Text;
using XpicoSimulator;

Console.OutputEncoding = Encoding.UTF8;

var options = new XpicoSimulatorOptions();
for (var index = 0; index < args.Length; index++)
{
    var key = args[index];
    switch (key)
    {
        case "--http-port":
            options.HttpPort = int.Parse(NextValue(args, ref index, key));
            break;
        case "--ldp-port":
            options.LdpPort = int.Parse(NextValue(args, ref index, key));
            break;
        case "--mac":
            options.MacAddress = NextValue(args, ref index, key);
            break;
        case "--device-id":
            options.DeviceId = NextValue(args, ref index, key);
            break;
        case "--username":
            options.Username = NextValue(args, ref index, key);
            break;
        case "--password":
            options.Password = NextValue(args, ref index, key);
            break;
        case "--no-ldp":
            options.EnableLdp = false;
            break;
        case "--help":
        case "-h":
            PrintHelp();
            return;
        default:
            Console.Error.WriteLine($"未知参数：{key}");
            PrintHelp();
            Environment.ExitCode = 2;
            return;
    }
}

await using var host = await XpicoSimulatorHost.StartAsync(options);
Console.WriteLine("xPico 240 离线模拟器已启动");
Console.WriteLine($"  Web API : {host.BaseUri}");
Console.WriteLine($"  LDP     : udp {options.LdpBindAddress}:{options.LdpPort}（{(options.EnableLdp ? "已启用" : "已禁用")}）");
Console.WriteLine($"  设备    : MAC {options.MacAddress}，DeviceId {options.DeviceId}");
Console.WriteLine($"  登录    : {options.Username} / {(string.IsNullOrEmpty(options.Password) ? "(空)" : new string('*', options.Password.Length))}");
Console.WriteLine("  初始配置: Tunnel Accept Mode=Always, Local Port=20001, Protocol=TCP；Tunnel Connect Mode=Disable");
Console.WriteLine("按 Ctrl+C 退出...");

var exit = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
Console.CancelKeyPress += (_, e) =>
{
    e.Cancel = true;
    exit.TrySetResult();
};
AppDomain.CurrentDomain.ProcessExit += (_, _) => exit.TrySetResult();
await exit.Task;

static string NextValue(string[] values, ref int index, string key)
{
    if (index + 1 >= values.Length)
        throw new ArgumentException($"参数 {key} 缺少取值");
    return values[++index];
}

static void PrintHelp()
{
    Console.WriteLine("""
用法：XpicoSimulator [选项]
  --http-port <端口>     Web API 监听端口，默认 18080
  --ldp-port <端口>      LDP 发现 UDP 端口，默认 30718
  --mac <MAC>            模拟设备 MAC，默认 00-80-A3-12-34-56
  --device-id <两字符>   发现应答中的设备代号，默认 X2
  --username <用户名>    默认 admin
  --password <密码>      默认 PASSWORD
  --no-ldp               不启用 UDP 发现应答
""");
}
