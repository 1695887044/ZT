using System.Collections.Immutable;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace RgvCollector.Config;

public sealed record DeviceProfile(string DeviceKey)
{
    public string DisplayName { get; init; } = "";
    public string? ModelId { get; init; }
    public string SerialNumber { get; init; } = "";
    public string HardwareUuid { get; init; } = "";
    public ImmutableArray<string> Macs { get; init; } = [];
    public ImmutableArray<string> Capabilities { get; init; } = [];
    public string ReviewStatus { get; init; } = "pending";
    public string LastIp { get; init; } = "";
    public long FirstSeenAt { get; init; }
    public long LastSeenAt { get; init; }
    public long UpdatedAt { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DeviceProfileEdit(string? DisplayName, string? ModelId, string? SerialNumber,
    string? HardwareUuid, string[]? Macs, string[]? Capabilities, string? ReviewStatus, long? ExpectedUpdatedAt);

public sealed class ProfileConflict(string message) : Exception(message);

// 与身份学习共用项目锁，避免保存手工档案时另一个连接抢先学走 MAC。
public sealed partial class ConfigStore
{
    private sealed record DeviceProfileDocument(DeviceProfile[] Profiles);
    private volatile DeviceProfileDocument _profiles = new([]);
    private static readonly StringComparer KeyComparer = StringComparer.OrdinalIgnoreCase;
    public IReadOnlyList<DeviceProfile> Profiles => _profiles.Profiles;
    public string? ProfileLoadError { get; private set; }
    public DeviceProfile? FindProfile(string key) => Profiles.FirstOrDefault(p => KeyComparer.Equals(p.DeviceKey, key));

    private void LoadProfiles()
    {
        try
        {
            var doc = JsonSerializer.Deserialize<DeviceProfileDocument>(File.ReadAllText(_paths.DeviceProfilesFile), JsonDefaults.Options);
            if (doc?.Profiles == null) throw new InvalidDataException();
            var keys = new HashSet<string>(KeyComparer);
            var uuids = new HashSet<string>(KeyComparer);
            var serials = new HashSet<string>(KeyComparer);
            var macs = new HashSet<string>(KeyComparer);
            foreach (var p in doc.Profiles)
            {
                if (p == null || string.IsNullOrWhiteSpace(p.DeviceKey) || !keys.Add(p.DeviceKey) ||
                    p.DisplayName == null || p.LastIp == null || p.Macs.IsDefault || p.Capabilities.IsDefault ||
                    p.HardwareUuid != Uuid(p.HardwareUuid) || p.SerialNumber != Text(p.SerialNumber) ||
                    p.HardwareUuid.Length > 0 && !uuids.Add(p.HardwareUuid) ||
                    p.SerialNumber.Length > 0 && !serials.Add(p.SerialNumber))
                    throw new InvalidDataException();
                ValidateModel(p.ModelId ?? "", p.ReviewStatus);
                foreach (var mac in p.Macs)
                {
                    if (string.IsNullOrEmpty(mac) || mac != MacAddress.Normalize(mac) || !macs.Add(mac))
                        throw new InvalidDataException();
                    CheckOwner(p.DeviceKey, FindIdentityByMac(_identities, mac)?.Key, "MAC");
                }
            }
            _profiles = doc;
        }
        catch (FileNotFoundException) { } // 初次运行
        catch (Exception ex) when (ex is IOException or InvalidDataException or JsonException or UnauthorizedAccessException
            or ArgumentException or ProfileConflict)
        {
            // 损坏的档案不可当作新文件覆盖。原始采集和监控仍可运行。
            ProfileLoadError = "设备档案无法读取，请检查 device-profiles.json，修复后重启采集服务。";
        }
    }

    private DeviceProfile Persist(DeviceProfile profile)
    {
        if (ProfileLoadError != null) throw new IOException(ProfileLoadError);
        var list = Profiles.ToList();
        var index = list.FindIndex(p => KeyComparer.Equals(p.DeviceKey, profile.DeviceKey));
        if (index < 0) list.Add(profile);
        else list[index] = profile;
        var doc = new DeviceProfileDocument(list.ToArray());
        var path = _paths.DeviceProfilesFile;
        var tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(tmp, JsonSerializer.Serialize(doc, JsonDefaults.Options));
            File.Move(tmp, path, overwrite: true);
            _profiles = doc;
            return profile;
        }
        finally { if (File.Exists(tmp)) File.Delete(tmp); }
    }

    private static string Uuid(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        if (!Guid.TryParse(value, out var id) || id == Guid.Empty) throw new ArgumentException("硬件 UUID 格式无效。");
        return id.ToString("D");
    }

    private static string Text(string? value)
    {
        var s = value?.Trim() ?? "";
        if (s.Length > 128 || s.Any(char.IsControl)) throw new ArgumentException("档案字段限 128 个字符，不能包含控制字符。");
        return s;
    }

    private static void CheckOwner(string key, string? owner, string field)
    {
        if (!string.IsNullOrEmpty(owner) && !KeyComparer.Equals(key, owner))
            throw new ProfileConflict($"{field} 已归属设备 {owner}，请复核。");
    }

    // 协议明确提供的硬件字段和已登记的别名必须指向同一台设备。
    public string ResolveHardware(string uuid, string serial, string mac, string alias, string connectedKey)
    {
        var key = "";
        void Match(string? owner, string field)
        {
            if (string.IsNullOrEmpty(owner)) return;
            if (key.Length == 0) key = owner;
            else CheckOwner(key, owner, field);
        }
        if (uuid.Length > 0)
        {
            var normalized = Uuid(uuid);
            Match(Profiles.FirstOrDefault(p => p.HardwareUuid == normalized)?.DeviceKey, "UUID");
        }
        if (serial.Length > 0)
            Match(Profiles.FirstOrDefault(p => KeyComparer.Equals(p.SerialNumber, serial))?.DeviceKey, "序列号");
        Match(FindKeyByMac(mac), "MAC");
        Match(FindKeyByAlias(alias), "协议身份");
        Match(connectedKey, "当前连接");
        return key;
    }

    // 解析与写入之间可能有人编辑档案。在同一把锁内重新校验归属，再学习别名。
    internal void ObserveFrame(string key, string ip, long now, string uuid, string serial, string mac, string alias)
    {
        if (ProfileLoadError != null) throw new ProfileConflict(ProfileLoadError);
        lock (_lock)
        {
            ResolveHardware(uuid, serial, mac, alias, key);
            var old = FindProfile(key);
            if (mac.Length > 0 && FindKeyByMac(mac).Length == 0 &&
                (old?.Macs.Length > 0 || Identities.Any(i => KeyComparer.Equals(i.Key, key) && i.Macs.Count > 0)) &&
                !(uuid.Length > 0 && Uuid(uuid) == old?.HardwareUuid ||
                  serial.Length > 0 && KeyComparer.Equals(serial, old?.SerialNumber)))
                throw new ProfileConflict($"设备 {key} 已有登记的 MAC。请核实新网卡 {mac} 后，在档案中补充 MAC。");
            ObserveDevice(key, ip, now, uuid, serial);
            if (mac.Length > 0) LearnMac(key, mac);
            if (alias.Length > 0) LearnAlias(key, alias);
        }
    }

    private static long NextVersion(DeviceProfile old) =>
        Math.Max(old.UpdatedAt + 1, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    // 仅首次发现、身份补全、地址变化、断开及每分钟检查点落盘。实时上报时间由运行快照补齐。
    public void ObserveDevice(string key, string ip, long now, string uuid = "", string serial = "", bool flush = false)
    {
        lock (_lock)
        {
            var old = FindProfile(key) ?? new DeviceProfile(key) { FirstSeenAt = now, DisplayName = FindBinding(key)?.Name ?? "" };
            var id = uuid.Length == 0 ? old.HardwareUuid : Uuid(uuid);
            var sn = serial.Length == 0 ? old.SerialNumber : Text(serial);
            if (old.HardwareUuid.Length > 0 && id != old.HardwareUuid ||
                old.SerialNumber.Length > 0 && !KeyComparer.Equals(sn, old.SerialNumber))
                throw new ProfileConflict($"设备 {key} 上报的 UUID 或序列号与档案不符。");
            if (old.LastIp == ip && old.HardwareUuid == id && old.SerialNumber == sn &&
                now - old.LastSeenAt < 60000 && !flush) return;
            ResolveHardware(id, sn, "", "", key);
            Persist(old with
            {
                LastIp = ip, LastSeenAt = Math.Max(now, old.LastSeenAt), HardwareUuid = id, SerialNumber = sn,
                UpdatedAt = old.HardwareUuid != id || old.SerialNumber != sn ? NextVersion(old) : old.UpdatedAt
            });
        }
    }

    private static void ValidateModel(string model, string status)
    {
        if (model is not ("" or "rgv-dual" or "rgv-single-head" or "rgv-pin-rack" or "rgv-suspended" or "rgv-side-mounted"))
            throw new ArgumentException("未知小车型号。");
        if (status is not ("pending" or "confirmed" or "retired") || status == "confirmed" && model == "")
            throw new ArgumentException("确认档案需要选择有效车型。");
    }

    public DeviceProfile SaveProfile(string key, DeviceProfileEdit edit)
    {
        lock (_lock)
        {
            var old = FindProfile(key) ?? throw new KeyNotFoundException("请先选择已发现的设备。");
            if (edit.ExpectedUpdatedAt is long version && version != old.UpdatedAt)
                throw new ProfileConflict("档案已更新，请重新打开并核对。");
            var model = Text(edit.ModelId);
            var status = edit.ReviewStatus ?? (model == "" ? "pending" : "confirmed");
            ValidateModel(model, status);
            var uuid = Uuid(edit.HardwareUuid ?? old.HardwareUuid);
            var serial = Text(edit.SerialNumber ?? old.SerialNumber);
            ResolveHardware(uuid, serial, "", "", key);
            var macs = (edit.Macs ?? [.. old.Macs]).Select(MacAddress.Normalize).Distinct().ToImmutableArray();
            if (macs.Length > 32 || macs.Any(m => m is "" or "00-00-00-00-00-00" or "FF-FF-FF-FF-FF-FF"))
                throw new ArgumentException("MAC 无效或超过 32 个。");
            foreach (var mac in macs) CheckOwner(key, FindKeyByMac(mac), "MAC " + mac);
            var capabilities = (edit.Capabilities ?? [.. old.Capabilities]).Select(Text).Where(x => x != "")
                .Distinct(KeyComparer).ToImmutableArray();
            if (capabilities.Length > 64) throw new ArgumentException("设备能力最多 64 项。");
            return Persist(old with
            {
                DisplayName = Text(edit.DisplayName ?? old.DisplayName), ModelId = model == "" ? null : model,
                HardwareUuid = uuid, SerialNumber = serial, Macs = macs, Capabilities = capabilities, ReviewStatus = status,
                UpdatedAt = NextVersion(old)
            });
        }
    }
}
