using System.Text.Json;

namespace RgvCollector;

/// <summary>运行目录约定：所有配置、数据、日志都放在 Home 目录下，便于绿色部署与迁移。</summary>
public sealed class AppPaths
{
    public string Home { get; }
    public AppPaths(string home) { Home = Path.GetFullPath(home); }

    public string ConfigDir => Path.Combine(Home, "config");
    public string DataDir => Path.Combine(Home, "data");
    public string LogDir => Path.Combine(Home, "logs");
    public string WebRoot
    {
        get
        {
            var own = Path.Combine(Home, "wwwroot");
            if (Directory.Exists(own)) return own;
            var besideExe = Path.Combine(AppContext.BaseDirectory, "wwwroot");
            return Directory.Exists(besideExe) ? besideExe : own;
        }
    }
    public string ServiceConfigFile => Path.Combine(ConfigDir, "service.json");
    public string ProtocolsFile => Path.Combine(ConfigDir, "protocols.json");
    public string TemplateDraftsFile => Path.Combine(ConfigDir, "template-drafts.json");
    public string DevicesFile => Path.Combine(ConfigDir, "devices.json");
    public string DeviceIdentitiesFile => Path.Combine(ConfigDir, "device-identities.json");
    public string DeviceProfilesFile => Path.Combine(ConfigDir, "device-profiles.json");
    public string AssistantCommandsFile => Path.Combine(ConfigDir, "assistant-commands.json");
    public string DbPath => Path.Combine(DataDir, "frames.db");

    public static AppPaths Resolve(string[] args)
    {
        string? home = null;
        foreach (var a in args)
        {
            if (a.StartsWith("--home=", StringComparison.OrdinalIgnoreCase)) home = a["--home=".Length..].Trim('"');
            else if (a.Equals("--home", StringComparison.OrdinalIgnoreCase)) { }
        }
        home ??= Environment.GetEnvironmentVariable("RGV_HOME");
        if (string.IsNullOrWhiteSpace(home)) home = AppContext.BaseDirectory;
        var paths = new AppPaths(home);
        Directory.CreateDirectory(paths.ConfigDir);
        Directory.CreateDirectory(paths.DataDir);
        Directory.CreateDirectory(paths.LogDir);
        return paths;
    }
}

public static class JsonDefaults
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static readonly JsonSerializerOptions Compact = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = false,
        PropertyNameCaseInsensitive = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
}
