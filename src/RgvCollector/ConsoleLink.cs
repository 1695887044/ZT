using System.Runtime.InteropServices;

namespace RgvCollector;

/// <summary>在控制台窗口输出可点击、高亮的地址（OSC 8 超链接 + ANSI 亮青色加粗；Windows Terminal 及支持 VT 的终端）。</summary>
public static class ConsoleLink
{
    private const int StdOutputHandle = -11;
    private const uint EnableVirtualTerminalProcessing = 0x0004;

    /// <summary>控制台运行时打印一行高亮的 Web 控制台地址；服务模式或输出被重定向时不打印。</summary>
    public static void PrintWebConsole(int port)
    {
        try
        {
            if (Console.IsOutputRedirected || Console.IsErrorRedirected) return;
            EnableVt();
            var url = $"http://127.0.0.1:{port}/";
            Console.WriteLine();
            Console.WriteLine(Hyperlink(url, $"Web 控制台：{url}"));
            Console.WriteLine();
        }
        catch
        {
            // 控制台不可用（无窗口/句柄无效）时忽略，不影响启动
        }
    }

    /// <summary>生成 OSC 8 超链接 + 亮青色加粗的文本；终端不支持超链接时仍显示地址文本。</summary>
    public static string Hyperlink(string url, string text)
    {
        const string esc = "\u001b";
        return $"{esc}]8;;{url}{esc}\\{esc}[1;4;96m{text}{esc}[0m{esc}]8;;{esc}\\";
    }

    private static void EnableVt()
    {
        if (!OperatingSystem.IsWindows()) return;
        var handle = GetStdHandle(StdOutputHandle);
        if (handle == IntPtr.Zero || handle == new IntPtr(-1)) return;
        if (GetConsoleMode(handle, out var mode))
            SetConsoleMode(handle, mode | EnableVirtualTerminalProcessing);
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GetStdHandle(int nStdHandle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);
}
