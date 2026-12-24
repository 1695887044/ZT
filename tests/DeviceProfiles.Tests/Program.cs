using RgvCollector;
using RgvCollector.Config;
using RgvCollector.Devices;
using RgvCollector.Data;
using RgvCollector.Plc;
using RgvCollector.Protocols;
using RgvCollector.Realtime;
using RgvCollector.Storage;
using Microsoft.Extensions.Logging.Abstractions;

static void Check(bool ok, string label)
{
    if (!ok) throw new Exception(label);
    Console.WriteLine("PASS " + label);
}
static void Reject<T>(Action action, string label) where T : Exception
{
    try { action(); } catch (T) { Check(true, label); return; }
    throw new Exception(label);
}

var home = Directory.CreateDirectory(Path.GetFullPath(Path.Combine(".build-tmp", "profiles-" + Guid.NewGuid().ToString("N"))));
try
{
    var paths = new AppPaths(home.FullName);
    var config = new ConfigStore(paths);
    const string mac = "02:11:22:33:44:55";
    const string uuid = "cd0ae416-3d20-4c51-9331-008cf0788faf";
    config.ObserveDevice("A", "10.0.0.2", 100);
    config.ObserveDevice("B", "10.0.0.3", 101);
    Check(config.Profiles.All(p => p.ReviewStatus == "pending" && p.ModelId == null), "两车待认领");
    var a = new DeviceProfileEdit("一号车", "rgv-dual", "SN01", uuid, [mac, "021122334455"], ["升降"], null, 0);
    var b = new DeviceProfileEdit("二号车", "rgv-single-head", "", "", [], [], null, 0);
    var saved = config.SaveProfile("A", a);
    Check(saved.Macs.Single() == "02-11-22-33-44-55" && config.FindKeyByMac(mac) == "A", "MAC 规范化去重与归属");
    Reject<ProfileConflict>(() => config.SaveProfile("A", a), "旧窗口覆盖");
    Reject<ArgumentException>(() => config.SaveProfile("B", b with { ModelId = "无效" }), "未知车型");
    Reject<ArgumentException>(() => config.SaveProfile("B", b with { Macs = [mac + "ff"] }), "超长 MAC");
    Reject<ProfileConflict>(() => config.SaveProfile("B", b with { Macs = [mac] }), "重复 MAC");
    Reject<ProfileConflict>(() => config.SaveProfile("B", b with { HardwareUuid = uuid.ToUpperInvariant() }), "重复 UUID");
    Reject<ProfileConflict>(() => config.SaveProfile("B", b with { SerialNumber = "sn01" }), "重复序列号");
    Check(!config.LearnMac("B", mac) && config.LearnMac("B", "021122334456"), "手工 MAC 与自动学习互斥");
    Reject<ProfileConflict>(() => config.ResolveHardware(uuid, "", "021122334456", "", ""), "UUID 与已学习 MAC 冲突");
    Reject<ProfileConflict>(() => config.ResolveHardware("", "SN01", "", "B", ""), "序列号与协议身份冲突");
    config.SaveProfile("B", b);
    config.ObserveDevice("A", "10.0.0.9", 105);
    var restored = new ConfigStore(paths);
    Check(restored.FindProfile("A") is { LastIp: "10.0.0.9", ModelId: "rgv-dual" } &&
        restored.FindProfile("B")?.ModelId == "rgv-single-head" && restored.ResolveHardware(uuid, "", "", "", "") == "A",
        "换 IP、重启与两车车型恢复");
    Check(new ConfigStore(new AppPaths(Path.Combine(home.FullName, "other")), restored).Profiles.Count == 0, "项目隔离");
    Parallel.For(0, 12, i => restored.ObserveDevice("car-" + i, "127.0.0.1", 110));
    Check(new ConfigStore(paths).Profiles.Count == 14, "并发保存不丢设备");
    using (File.Open(paths.DeviceProfilesFile, FileMode.Open, FileAccess.Read, FileShare.Read))
    {
        try
        {
            restored.SaveProfile("A", a with { DisplayName = "失败", ExpectedUpdatedAt = null });
            throw new Exception("文件占用时不应替换成功");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Check(true, "文件占用时拒绝替换"); }
    }
    Check(restored.FindProfile("A")?.DisplayName == "一号车" && new ConfigStore(paths).Profiles.Count == 14 &&
        !Directory.EnumerateFiles(paths.ConfigDir, "*.tmp").Any(), "写失败保留旧值且清理临时文件");

    using var hub = new RealtimeHub(NullLogger<RealtimeHub>.Instance);
    using var repo = new FrameRepository(paths, restored, NullLogger<FrameRepository>.Instance);
    using var raw = new RawFileService(restored, NullLogger<RawFileService>.Instance);
    var protocols = new ProtocolStore(paths, NullLogger<ProtocolStore>.Instance);
    var plc = new PlcMonitor(paths, restored, hub, [], NullLogger<PlcMonitor>.Instance);
    var devices = new DeviceManager(restored, protocols, repo, raw, hub, plc, NullLogger<DeviceManager>.Instance);
    var template = new FrameTemplate { Id = "test", Direction = "RX", Fields = [
        new FieldDef { Name = "小车ID", Type = "u", Size = 1 },
        new FieldDef { Name = "序列号", Offset = 1, Type = "u", Size = 1 }
    ] };
    void Frame(ConnectionContext c, byte id, byte seq) =>
        devices.HandleFrames(c, [new FrameParser.RawFrame { Template = template, Bytes = [id, seq] }], 1000 + seq);
    var first = new ConnectionContext { Id = 1, Mac = "02-11-22-33-44-57", RemoteIp = "10.0.0.10" };
    Frame(first, 7, 1);
    Frame(first, 7, 2);
    Check(restored.FindProfile("7") is { SerialNumber: "", ReviewStatus: "pending" } &&
        restored.FindKeyByMac(first.Mac) == "7", "自动发现，报文序号不充当硬件序列号");
    devices.OnDisconnected(first, 1010);
    var second = new ConnectionContext { Id = 2, Mac = first.Mac, DeviceKey = restored.FindKeyByMac(first.Mac), RemoteIp = "10.0.0.11" };
    devices.OnConnected(second, 1011);
    Frame(second, 8, 12);
    Check(restored.FindProfile("7")?.LastIp == second.RemoteIp && restored.FindKeyByAlias("8") == "7", "换 IP 和协议别名后认回同车");
    var other = new ConnectionContext { Id = 3, Mac = "02-11-22-33-44-58", RemoteIp = "10.0.0.12" };
    Frame(other, 7, 13);
    Frame(second, 8, 14);
    Check(devices.GetSnapshot("7")?.IdentityConflict.Length > 0 && restored.FindKeyByMac(other.Mac) == "", "并发冲突不自动合并，正常帧不掩盖冲突");
    devices.OnDisconnected(other, 1015);
    devices.OnDisconnected(second, 1016);
    var swapped = new ConnectionContext { Id = 8, Mac = other.Mac, RemoteIp = second.RemoteIp };
    Frame(swapped, 7, 17);
    Check(devices.GetSnapshot("7")?.IdentityConflict.Length > 0 && restored.FindKeyByMac(swapped.Mac) == "",
        "前车离线后新 MAC 复用车号也不自动并入");
    restored.SaveProfile("7", b with { Macs = [swapped.Mac] });
    Frame(swapped, 7, 18);
    Check(devices.GetSnapshot("7")?.IdentityConflict == "" && restored.FindKeyByMac(swapped.Mac) == "7",
        "人工核实补充 MAC 后恢复");
    devices.OnDisconnected(swapped, 1019);
    devices.RemoveOfflineDevices();
    Check(devices.GetSnapshot("7") == null && new ConfigStore(paths).FindProfile("7") != null, "清理离线保留档案");
    restored.Service.IdentityMode = "ip";
    var ipOnly = new ConnectionContext { Id = 4, RemoteIp = first.RemoteIp };
    Frame(ipOnly, 1, 17);
    var temporaryKey = devices.GetSnapshot(first.RemoteIp)?.ProfileKey;
    var overlap = new ConnectionContext { Id = 9, RemoteIp = first.RemoteIp };
    Frame(overlap, 2, 17);
    Frame(overlap, 2, 18);
    Check(devices.GetSnapshot(first.RemoteIp)?.IdentityConflict.Length > 0, "同时出现多个纯 IP 连接不能混用读数");
    devices.OnDisconnected(overlap, 1018);
    devices.OnDisconnected(ipOnly, 1018);
    const string registered = "02-11-22-33-44-59";
    restored.SaveProfile(temporaryKey!, b with { Macs = [registered] });
    var recognized = new ConnectionContext { Id = 10, RemoteIp = "10.0.0.99", Mac = registered, DeviceKey = restored.FindKeyByMac(registered) };
    devices.OnConnected(recognized, 1019);
    Frame(recognized, 1, 19);
    var entries = System.Text.Json.JsonSerializer.SerializeToElement(VehicleSemanticProjection.Profiles(restored, devices), JsonDefaults.Options);
    var migrated = entries.EnumerateArray().Single(p => p.GetProperty("deviceKey").GetString() == temporaryKey);
    Check(migrated.GetProperty("online").GetBoolean() && migrated.GetProperty("remoteIp").GetString() == recognized.RemoteIp,
        "纯 IP 档案补录 MAC 后换地址重连，旧离线监控记录不干扰新读数");
    devices.OnDisconnected(recognized, 1020);
    Frame(new ConnectionContext { Id = 5, RemoteIp = first.RemoteIp }, 2, 19);
    Check(temporaryKey?.StartsWith("dev-") == true && devices.GetSnapshot(first.RemoteIp)?.ProfileKey != temporaryKey,
        "仅 IP 的新连接不能继承前车档案");
    template.Fields[1].Name = "设备序列号";
    var bySerial = new ConnectionContext { Id = 6, RemoteIp = "10.0.0.21" };
    Frame(bySerial, 1, 42);
    devices.OnDisconnected(bySerial, 1100);
    var replacementIp = new ConnectionContext { Id = 7, RemoteIp = "10.0.0.22" };
    Frame(replacementIp, 1, 42);
    Check(bySerial.DeviceKey != null && replacementIp.DeviceKey == bySerial.DeviceKey &&
        restored.FindProfile(bySerial.DeviceKey)?.LastIp == replacementIp.RemoteIp, "无 MAC 时按明确的设备序列号认回");
    Frame(replacementIp, 1, 43);
    Check(devices.GetSnapshot(bySerial.DeviceKey!)?.IdentityConflict.Length > 0 &&
        restored.FindProfile(bySerial.DeviceKey!)?.SerialNumber == "42", "同连接硬件序列号变化不改原档案");
    restored.ObserveDevice("C", "10.0.0.4", 100);
    restored.ObserveDevice("C", "10.0.0.4", 110, serial: "NEW");
    Reject<ProfileConflict>(() => restored.SaveProfile("C", b), "旧表单不能清空刚上报的硬件身份");
    File.WriteAllText(paths.DeviceProfilesFile, "{");
    var damaged = new ConfigStore(paths);
    Reject<IOException>(() => damaged.ObserveDevice("new", "127.0.0.1", 120), "档案损坏时阻止自动覆盖");
    Check(damaged.ProfileLoadError != null && File.ReadAllText(paths.DeviceProfilesFile) == "{", "损坏的原件保留供人工恢复");
}
finally { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); home.Delete(true); }
