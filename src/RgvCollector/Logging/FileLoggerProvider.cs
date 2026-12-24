using System.Text;

namespace RgvCollector.Logging;

/// <summary>极简文件日志：按天写入 logs/service-yyyyMMdd.log，服务模式下便于排查。</summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    private readonly string _dir;
    private readonly object _lock = new();

    public FileLoggerProvider(string dir)
    {
        _dir = dir;
        Directory.CreateDirectory(dir);
    }

    public ILogger CreateLogger(string categoryName) => new FileLogger(this, categoryName);

    public void Dispose() { }

    private void WriteLine(string line)
    {
        lock (_lock)
        {
            try
            {
                var path = Path.Combine(_dir, $"service-{DateTime.Now:yyyyMMdd}.log");
                File.AppendAllText(path, line + Environment.NewLine, Encoding.UTF8);
            }
            catch { }
        }
    }

    private sealed class FileLogger : ILogger
    {
        private readonly FileLoggerProvider _provider;
        private readonly string _category;

        public FileLogger(FileLoggerProvider provider, string category)
        {
            _provider = provider;
            _category = category;
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel)
        {
            if (logLevel < LogLevel.Information) return false;
            if (_category.StartsWith("Microsoft", StringComparison.OrdinalIgnoreCase) && logLevel < LogLevel.Warning) return false;
            return true;
        }

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            var sb = new StringBuilder();
            sb.Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff"));
            sb.Append(" [").Append(ShortLevel(logLevel)).Append("] ");
            var dot = _category.LastIndexOf('.');
            sb.Append(dot >= 0 ? _category[(dot + 1)..] : _category).Append(": ");
            sb.Append(formatter(state, exception));
            if (exception != null) sb.Append(" | ").Append(exception);
            _provider.WriteLine(sb.ToString());
        }

        private static string ShortLevel(LogLevel level) => level switch
        {
            LogLevel.Trace => "TRC",
            LogLevel.Debug => "DBG",
            LogLevel.Information => "INF",
            LogLevel.Warning => "WRN",
            LogLevel.Error => "ERR",
            LogLevel.Critical => "CRT",
            _ => "INF"
        };
    }
}
