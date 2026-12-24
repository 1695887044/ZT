using RgvCollector.Config;
using RgvCollector.Protocols;

namespace RgvCollector.Devices;

internal sealed record VehicleSample(DeviceSnapshot Device, ParsedFrame[] Frames);

public static class VehicleSemanticProjection
{
    // 与设备监控的实时样本窗口一致。连接存活不意味着遥测有效。
    private const long FreshMs = 3000;

    private static IEnumerable<(DeviceProfile Profile, VehicleSample? Sample)> Rows(ConfigStore config, DeviceManager devices)
    {
        var samples = devices.VehicleSamples();
        foreach (var profile in config.Profiles)
            yield return (profile, samples.GetValueOrDefault(profile.DeviceKey));
    }

    private static string Name(DeviceProfile p, DeviceSnapshot? d)
        => p.DisplayName.Length > 0 ? p.DisplayName : d?.Name ?? p.DeviceKey;

    public static IEnumerable<object> Profiles(ConfigStore config, DeviceManager devices)
    {
        foreach (var (p, sample) in Rows(config, devices))
        {
            var d = sample?.Device;
            var learned = config.Identities.FirstOrDefault(i => StringComparer.OrdinalIgnoreCase.Equals(i.Key, p.DeviceKey));
            yield return new
            {
                p.DeviceKey, p.DisplayName, name = Name(p, d), p.ModelId, p.ReviewStatus, p.SerialNumber, p.HardwareUuid,
                p.Macs, learnedMacs = learned?.Macs ?? [], aliases = learned?.Ids ?? [],
                p.Capabilities, p.FirstSeenAt, p.UpdatedAt, p.LastIp,
                lastSeenAt = Math.Max(p.LastSeenAt, d?.LastFrameAt ?? 0),
                runtimeKey = d?.Key, remoteIp = d?.RemoteIp, mac = d?.Mac, protocolId = d?.ProtocolId,
                online = d?.Online == true, connected = d?.Connected == true, identityConflict = d?.IdentityConflict ?? ""
            };
        }
    }

    private static string? Label(ParsedField? field)
    {
        if (field == null) return null;
        var names = field.Bits?.Where(b => b.Value != 0).Select(b => b.Name).ToArray();
        return names is { Length: > 0 } ? string.Join("、", names) : field.Main;
    }

    private static string[] Alarms(ParsedField? field)
    {
        if (field == null || field.Num == 0 || field.Main == "0") return [];
        var names = field.Bits?.Where(b => b.Value != 0).Select(b => b.Name).ToArray();
        return names is { Length: > 0 } ? names : [field.Main];
    }

    public static IEnumerable<object> States(ConfigStore config, DeviceManager devices)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var defaults = config.Service.Telemetry;
        foreach (var (p, sample) in Rows(config, devices))
        {
            var d = sample?.Device;
            var online = d?.Online == true;
            var conflict = !string.IsNullOrEmpty(d?.IdentityConflict);
            var mapping = config.FindBinding(d?.Key ?? p.DeviceKey)?.Telemetry;
            var reference = online ? now : d?.LastFrameAt ?? now;
            var frames = sample?.Frames.Where(f => reference - f.Timestamp < FreshMs).ToArray() ?? [];
            ParsedField? Field(string? custom, string fallback)
            {
                if (conflict || p.ReviewStatus == "retired") return null;
                var name = string.IsNullOrWhiteSpace(custom) ? fallback : custom;
                foreach (var frame in frames)
                {
                    var field = frame.Fields.FirstOrDefault(f => !f.Missing && StringComparer.OrdinalIgnoreCase.Equals(f.Name, name));
                    if (field != null) return field;
                }
                return null;
            }
            var status = Field(mapping?.StatusField, defaults.StatusField);
            var task = Field(mapping?.TaskStatusField, defaults.TaskStatusField);
            var direction = Field(mapping?.DirectionField, defaults.DirectionField);
            var speed = Field(mapping?.SpeedField, defaults.SpeedField)?.Num;
            if (speed.HasValue && !double.IsFinite(speed.Value)) speed = null;
            var current = Field(mapping?.CurrentRfidField, defaults.CurrentRfidField);
            var target = Field(mapping?.TargetRfidField, defaults.TargetRfidField);
            var warning = Field(mapping?.WarningField, defaults.WarningField);
            var error = Field(mapping?.ErrorField, defaults.ErrorField);
            var hasData = status != null || task != null || direction != null || speed != null || current != null ||
                target != null || warning != null || error != null;
            var quality = !online ? "offline" : conflict || !hasData ? "stale" :
                p.ReviewStatus == "pending" ? "pending" : "good";
            var warnings = Alarms(warning).ToList();
            if (p.ReviewStatus == "pending") warnings.Add("车型待确认");
            if (p.ReviewStatus == "retired") warnings.Add("设备已停用");
            if (conflict) warnings.Add("设备身份冲突，请在采集区复核");
            yield return new
            {
                p.DeviceKey, displayName = Name(p, d), p.ReviewStatus,
                modelId = p.ReviewStatus == "confirmed" ? p.ModelId : null,
                online, quality, observedAt = d?.LastFrameAt, identityConflict = conflict,
                status = Label(status), taskStatus = Label(task), direction = Label(direction), speed,
                currentRfid = current?.Main, targetRfid = target?.Main, warnings, errors = Alarms(error), p.Capabilities
            };
        }
    }
}
