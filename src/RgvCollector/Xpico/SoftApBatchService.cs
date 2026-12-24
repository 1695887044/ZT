using System.Net;
using System.Net.Sockets;
using System.Text;
using RgvCollector.SystemInfo;
using XpicoModule;

namespace RgvCollector.Xpico;

/// <summary>
/// 「SoftAP 批量开网」：串行逐台把 xPico 240 从 SoftAP 状态加入现场无线，并一次写入
/// wlan0 静态地址、目标 WLAN Profile、WLAN 模式切换（SoftAP → Station）与 Tunnel/Host 1~4。
///
/// 每台流程：加入 SoftAP → 定位设备地址 → 读取配置（识别 WLAN 模式字段）→ 备份原配置 →
/// 一次写入 → 保存并重启 → 离开 SoftAP。全部完成后恢复本机原来的 Wi-Fi，再在现场网
/// 用 UDP 30718 按 MAC 核对 + HTTP 复核 IP/SSID。
///
/// 只保留当前（最近一次）任务；同一时间只允许一个任务在运行。
/// </summary>
public sealed class SoftApBatchService
{
    private const int MaxDevices = 64;
    private const int DeviceTimeoutMinutes = 3;
    private const int MaxLogLines = 400;

    private readonly AppPaths _paths;
    private readonly IWifiLinkService _wifi;
    private readonly XpicoProvisioningService _provisioning = new();
    private readonly XpicoDiscoveryService _discovery = new();

    private readonly object _gate = new();
    private SoftApBatchJobState? _job;
    private CancellationTokenSource? _cts;
    private Task? _runTask;

    public SoftApBatchService(AppPaths paths, IWifiLinkService wifi)
    {
        _paths = paths ?? throw new ArgumentNullException(nameof(paths));
        _wifi = wifi ?? throw new ArgumentNullException(nameof(wifi));
    }

    /// <summary>当前（最近一次）任务；没有任务时为 null。</summary>
    public SoftApBatchJobState? Current
    {
        get { lock (_gate) return _job; }
    }

    public SoftApBatchJobState? Get(string id)
    {
        lock (_gate)
        {
            return _job != null && string.Equals(_job.Id, id, StringComparison.OrdinalIgnoreCase) ? _job : null;
        }
    }

    /// <summary>校验请求并启动任务（后台串行执行）。返回 (是否启动, 错误说明, 任务快照)。</summary>
    public (bool Ok, string Error, SoftApBatchJobState? Job) Start(SoftApBatchJobRequest? req, XpicoCredentials credentials)
    {
        if (req == null) return (false, "请求体不能为空", null);
        if (credentials == null || string.IsNullOrWhiteSpace(credentials.Username)) return (false, "请先填写设备用户名", null);

        var error = Validate(req, out var plans, out var hosts, out var modeOverride);
        if (error != null) return (false, error, null);

        var job = new SoftApBatchJobState
        {
            Id = "job-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N")[..4],
            Status = "running",
            Stage = "init",
            Message = "任务已创建",
            TargetSsid = req.TargetSsid.Trim(),
            StartedAt = NowMs(),
        };
        foreach (var p in plans)
        {
            job.Devices.Add(new SoftApBatchDeviceState
            {
                SoftApSsid = p.Ssid,
                IpAddress = p.IpAddress,
                PrefixLength = p.PrefixLength,
                DefaultGateway = p.Gateway,
                Steps = NewSteps(),
            });
        }

        lock (_gate)
        {
            if (_job is { Status: "running" })
                return (false, "已有批量开网任务在运行，请等待完成或先取消", null);

            _job = job;
            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _runTask = Task.Run(() => RunAsync(job, req, credentials, plans, hosts, modeOverride, token));
        }

        return (true, "", job);
    }

    /// <summary>取消正在运行的任务（取消会在当前步骤结束后生效，本机无线会在收尾时恢复）。</summary>
    public (bool Ok, string Error, SoftApBatchJobState? Job) Cancel(string id)
    {
        lock (_gate)
        {
            if (_job == null || !string.Equals(_job.Id, id, StringComparison.OrdinalIgnoreCase))
                return (false, "没有找到该任务", null);
            if (_job.Status != "running") return (true, "", _job);

            _job.Message = "正在取消…";
            try { _cts?.Cancel(); }
            catch (ObjectDisposedException) { }
            return (true, "", _job);
        }
    }

    // ───────────────────────────── 主流程 ─────────────────────────────

    private async Task RunAsync(
        SoftApBatchJobState job,
        SoftApBatchJobRequest req,
        XpicoCredentials credentials,
        List<DevicePlan> plans,
        List<XpicoBatchHost> hosts,
        XpicoWlanModeField? modeOverride,
        CancellationToken ct)
    {
        var warnings = new List<string>();
        string? originalSsid = null;
        string? originalProfile = null;
        var siteProfileManual = false;
        var currentIndex = -1;

        try
        {
            /* 1. 记录本机当前无线连接；批量期间把它设为手动，避免 Windows 自动漫游回现场网络 */
            job.Stage = "backup-wifi";
            job.Message = "记录本机当前无线连接";
            try
            {
                var state = await _wifi.GetStateAsync(ct).ConfigureAwait(false);
                if (state.Connected && !string.IsNullOrWhiteSpace(state.Ssid))
                {
                    originalSsid = state.Ssid;
                    originalProfile = string.IsNullOrWhiteSpace(state.Profile) ? state.Ssid : state.Profile;
                    job.OriginalSsid = originalSsid;
                    job.OriginalProfile = originalProfile;
                    job.OriginalInterface = state.Interface;
                    Log(job, $"本机当前无线：{originalSsid}（配置档 {originalProfile}，接口 {state.Interface}）");
                    if (req.RestoreWifi)
                    {
                        await _wifi.SetConnectionModeAsync(originalProfile, auto: false, ct).ConfigureAwait(false);
                        siteProfileManual = true;
                    }
                }
                else
                {
                    Log(job, "本机当前没有连接无线网络；批量期间直接用无线网卡加入各台设备的 SoftAP");
                }
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ex)
            {
                Log(job, "读取本机无线状态失败：" + ex.Message);
            }

            /* 2. 串行逐台处理 */
            job.Stage = "processing";
            for (var i = 0; i < job.Devices.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                currentIndex = i;
                var d = job.Devices[i];
                d.StartedAt = NowMs();
                d.Stage = "joining";
                job.Message = $"正在处理第 {i + 1}/{job.Devices.Count} 台：{d.SoftApSsid}";
                Log(job, $"[{i + 1}/{job.Devices.Count}] 开始处理 {d.SoftApSsid} → {d.IpAddress}/{d.PrefixLength}");

                using var deviceCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                deviceCts.CancelAfter(TimeSpan.FromMinutes(DeviceTimeoutMinutes));
                try
                {
                    await ProcessDeviceAsync(job, d, i, req, credentials, plans[i], hosts, modeOverride, deviceCts.Token)
                        .ConfigureAwait(false);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    d.Stage = "cancelled";
                    d.Message = "已取消";
                    d.FinishedAt ??= NowMs();
                    throw;
                }
                catch (OperationCanceledException)
                {
                    Fail(d, $"处理超时（{DeviceTimeoutMinutes} 分钟）：设备可能已切换地址并重启，请以现场网复核结果为准");
                }
                catch (StopJobException ex)
                {
                    Fail(d, ex.Message);
                    job.Status = "failed";
                    job.Error = ex.Message;
                    Log(job, "任务中止：" + ex.Message);
                    // 后面还有设备要处理，先离开这台设备的 SoftAP 再退出
                    await TryLeaveSoftApAsync(job, d, i, CancellationToken.None).ConfigureAwait(false);
                    break;
                }
                catch (Exception ex)
                {
                    Fail(d, "处理失败：" + ex.Message);
                }

                if (d.Success == true)
                {
                    d.Stage = "done";
                    job.OkCount++;
                }
                else if (d.Stage != "cancelled" && d.Stage != "failed")
                {
                    d.Stage = "failed";
                    job.FailCount++;
                }
                else if (d.Stage == "failed")
                {
                    job.FailCount++;
                }

                d.FinishedAt ??= NowMs();
                Log(job, d.Success == true
                    ? $"[{i + 1}/{job.Devices.Count}] 完成：{d.SoftApSsid} → {d.IpAddress}"
                    : $"[{i + 1}/{job.Devices.Count}] 失败：{d.SoftApSsid}：{d.Message}");

                /* 离开这台设备的 SoftAP（断开 + 删除临时配置档） */
                await TryLeaveSoftApAsync(job, d, i, ct).ConfigureAwait(false);
            }

            /* 3. 恢复本机原来的 Wi-Fi */
            job.Stage = "restoring";
            if (originalSsid != null && originalProfile != null && req.RestoreWifi)
            {
                job.Message = "恢复本机原来的无线连接：" + originalSsid;
                try
                {
                    try { await _wifi.DisconnectAsync(ct).ConfigureAwait(false); }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception) { }

                    await _wifi.SetConnectionModeAsync(originalProfile, auto: true, ct).ConfigureAwait(false);
                    siteProfileManual = false;
                    var restored = await _wifi.ConnectAsync(originalSsid, originalProfile, 25, ct).ConfigureAwait(false);
                    Log(job, restored
                        ? $"已恢复无线连接：{originalSsid}"
                        : $"未能恢复无线连接 {originalSsid}，请在系统里手动连接");
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception ex)
                {
                    Log(job, "恢复无线连接失败：" + ex.Message);
                }
            }

            /* 4. 现场网核对：UDP 30718 按 MAC 发现 + HTTP 读取 IP/SSID */
            if (req.Verify && job.Devices.Any(d => d.MacAddress != null))
            {
                job.Stage = "verifying";
                job.Message = "在现场网核对设备（UDP 30718 按 MAC 发现 + HTTP 读取）";
                IReadOnlyList<XpicoDeviceInfo> found = Array.Empty<XpicoDeviceInfo>();
                try
                {
                    found = await _discovery.ScanAsync(new XpicoScanOptions { Warning = warnings.Add }, ct).ConfigureAwait(false);
                    foreach (var w in warnings.Distinct())
                        Log(job, "发现提示：" + w);
                    Log(job, $"UDP 30718 发现到 {found.Count} 个 Lantronix 模块");
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception ex)
                {
                    Log(job, "UDP 30718 发现失败：" + ex.Message);
                }

                foreach (var d in job.Devices)
                {
                    ct.ThrowIfCancellationRequested();
                    if (d.MacAddress == null) continue;

                    var step = Step(d, "verify", "现场网复核");
                    step.Status = "running";
                    step.StartedAt = NowMs();
                    try
                    {
                        await VerifyDeviceAsync(job, d, found, credentials, ct).ConfigureAwait(false);
                        step.Status = d.Verified == true ? "ok" : "fail";
                    }
                    catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                    catch (Exception ex)
                    {
                        d.Verified = false;
                        d.VerifyMessage = "复核失败：" + ex.Message;
                        step.Status = "fail";
                    }

                    step.Detail = d.VerifyMessage;
                    step.FinishedAt = NowMs();
                    Log(job, $"复核 {d.SoftApSsid}（MAC {d.MacAddress}）：{d.VerifyMessage}");
                }
            }

            job.Stage = "done";
            if (job.Status != "failed")
            {
                job.Status = "completed";
                job.Message = job.FailCount == 0
                    ? $"全部完成：{job.OkCount} 台成功"
                    : $"完成：{job.OkCount} 台成功，{job.FailCount} 台失败";
                if (job.OkCount == 0) job.Status = "failed";
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            job.Status = "cancelled";
            job.Stage = "done";
            job.Message = $"已取消：{job.OkCount} 台成功，{job.FailCount} 台失败";
            Log(job, "任务已取消");

            // 收尾：断开当前 SoftAP 并删掉临时配置档
            if (currentIndex >= 0 && currentIndex < job.Devices.Count)
            {
                await TryLeaveSoftApAsync(job, job.Devices[currentIndex], currentIndex, CancellationToken.None)
                    .ConfigureAwait(false);
            }
        }
        catch (Exception ex)
        {
            job.Status = "failed";
            job.Stage = "done";
            job.Error = ex.Message;
            job.Message = "任务失败：" + ex.Message;
            Log(job, "任务异常：" + ex);
        }
        finally
        {
            job.FinishedAt = NowMs();

            // 无论成功、失败还是取消：之前把现场配置档设为手动的，这里恢复自动
            if (siteProfileManual && originalProfile != null)
            {
                try { await _wifi.SetConnectionModeAsync(originalProfile, auto: true, CancellationToken.None).ConfigureAwait(false); }
                catch (Exception) { }
            }

            lock (_gate)
            {
                try { _cts?.Dispose(); }
                catch (Exception) { }
                _cts = null;
            }
        }
    }

    // ───────────────────────────── 单台处理 ─────────────────────────────

    private async Task ProcessDeviceAsync(
        SoftApBatchJobState job,
        SoftApBatchDeviceState d,
        int index,
        SoftApBatchJobRequest req,
        XpicoCredentials credentials,
        DevicePlan plan,
        List<XpicoBatchHost> hosts,
        XpicoWlanModeField? modeOverride,
        CancellationToken ct)
    {
        var profileName = TempProfileName(job.Id, index);

        /* 加入 SoftAP */
        var join = Step(d, "join", "加入 SoftAP");
        join.Status = "running";
        join.StartedAt = NowMs();

        bool profileOk;
        string profileOutput;
        try
        {
            (profileOk, profileOutput) = await _wifi.AddProfileAsync(profileName, plan.Ssid, plan.Passphrase, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            profileOk = false;
            profileOutput = ex.Message;
        }

        if (!profileOk)
        {
            join.Status = "fail";
            join.Detail = "写入临时无线配置档失败：" + Shorten(profileOutput);
            join.FinishedAt = NowMs();
            Fail(d, join.Detail);
            return;
        }

        bool joined;
        try
        {
            joined = await _wifi.ConnectAsync(plan.Ssid, profileName, 25, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            join.Status = "fail";
            join.Detail = "连接 SoftAP 失败：" + Shorten(ex.Message);
            join.FinishedAt = NowMs();
            Fail(d, $"未能加入 SoftAP「{plan.Ssid}」：{join.Detail}");
            return;
        }

        if (!joined)
        {
            var st = await _wifi.GetStateAsync(ct).ConfigureAwait(false);
            join.Status = "fail";
            join.Detail = $"25 秒内没有连上 SoftAP（当前状态：{st.State ?? "未知"}，SSID：{st.Ssid ?? "无"}）";
            join.FinishedAt = NowMs();
            Fail(d, $"未能加入 SoftAP「{plan.Ssid}」：{join.Detail}");
            return;
        }

        join.Status = "ok";
        join.Detail = $"已连接 {plan.Ssid}";
        join.FinishedAt = NowMs();
        Log(job, $"已加入 SoftAP {plan.Ssid}");

        /* 定位设备地址：优先用本机无线网卡默认网关，拿不到则 UDP 30718 发现 */
        var locate = Step(d, "locate", "定位设备地址");
        locate.Status = "running";
        locate.StartedAt = NowMs();

        var state = await _wifi.GetStateAsync(ct).ConfigureAwait(false);
        var gateway = _wifi.GetGatewayIPv4(state.Interface);
        var deviceAddress = gateway;
        var fromGateway = gateway != null;
        if (deviceAddress == null)
        {
            try
            {
                var ldpWarnings = new List<string>();
                var found = await _discovery.ScanAsync(new XpicoScanOptions { Warning = ldpWarnings.Add }, ct).ConfigureAwait(false);
                var candidate = found.FirstOrDefault(x => string.Equals(x.InterfaceName, state.Interface, StringComparison.OrdinalIgnoreCase) && x.InSameSubnet)
                                ?? found.FirstOrDefault(x => x.InSameSubnet)
                                ?? found.FirstOrDefault();
                deviceAddress = candidate?.IpAddress;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex)
            {
                Log(job, "UDP 30718 发现失败：" + ex.Message);
            }
        }

        if (deviceAddress == null)
        {
            locate.Status = "fail";
            locate.Detail = "本机无线没有默认网关，UDP 30718 也没有应答";
            locate.FinishedAt = NowMs();
            Fail(d, $"已连上 SoftAP「{plan.Ssid}」但找不到设备地址：{locate.Detail}");
            return;
        }

        d.DeviceAddress = deviceAddress;
        locate.Status = "ok";
        locate.Detail = fromGateway ? $"默认网关 {deviceAddress}" : $"UDP 30718 发现 {deviceAddress}";
        locate.FinishedAt = NowMs();

        var baseUri = new Uri($"http://{deviceAddress}/");

        /* 读取设备配置（只读） */
        d.Stage = "preparing";
        var prepare = Step(d, "prepare", "读取设备配置");
        prepare.Status = "running";
        prepare.StartedAt = NowMs();

        var prep = await _provisioning.PrepareBatchAsync(baseUri, credentials, ct).ConfigureAwait(false);
        if (!prep.Success)
        {
            prepare.Status = "fail";
            prepare.Detail = prep.Message;
            prepare.FinishedAt = NowMs();
            Fail(d, "读取设备失败：" + prep.Message);
            return;
        }

        d.MacAddress = prep.MacAddress;
        d.ProductType = prep.ProductType;

        /* WLAN 模式字段：页面手动指定优先，否则用自动识别的；都没有就不猜，直接停 */
        XpicoWlanModeField? mode = modeOverride != null
            ? new XpicoWlanModeField(modeOverride.Group, modeOverride.GroupInstance, modeOverride.Item,
                modeOverride.ItemInstance, modeOverride.ValueName, "", modeOverride.TargetValue)
            : prep.WlanMode;

        if (mode == null)
        {
            prepare.Status = "fail";
            prepare.FinishedAt = NowMs();
            var values = prep.WlanValues is { Count: > 0 }
                ? string.Join("；", prep.WlanValues.Take(30))
                : "（配置里没有任何 WLAN 相关项）";
            var message = "设备配置里识别不到 WLAN 模式字段，无法自动把设备从 SoftAP 切到 Station。"
                          + "请按设备导出的配置，在「WLAN 模式字段」里手动填写组/项/值名与目标值后重跑。"
                          + "当前 WLAN 相关配置项：" + values;
            prepare.Detail = message;
            throw new StopJobException(message);
        }

        d.WlanModeText = $"{mode.Group}[{mode.GroupInstance}] {mode.Item}[{mode.ItemInstance}]/{mode.ValueName}";
        prepare.Status = "ok";
        prepare.FinishedAt = NowMs();
        prepare.Detail = mode.NeedsChange
            ? $"{d.WlanModeText}：{mode.CurrentValue} → {mode.TargetValue}"
            : $"{d.WlanModeText}：已是 {mode.CurrentValue}";

        /* 备份原配置（写入前的最后一道保险） */
        var backup = Step(d, "backup", "备份原配置");
        backup.Status = "running";
        backup.StartedAt = NowMs();
        try
        {
            var dir = Path.Combine(_paths.DataDir, "xpico-backups", job.Id);
            Directory.CreateDirectory(dir);
            var file = Path.Combine(dir, SafeFileName(d.MacAddress ?? plan.Ssid) + ".xml");
            await File.WriteAllTextAsync(file, prep.ConfigXml ?? "", new UTF8Encoding(false), ct).ConfigureAwait(false);
            d.BackupFile = file;
            backup.Status = "ok";
            backup.Detail = file;
            backup.FinishedAt = NowMs();
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            backup.Status = "fail";
            backup.Detail = ex.Message;
            backup.FinishedAt = NowMs();
            Fail(d, "备份设备原配置失败，未写入任何配置：" + ex.Message);
            return;
        }

        /* 一次写入：Interface wlan0 + WLAN Profile + WLAN 模式 + Line/Tunnel/Host 1~4，保存、回读、重启 */
        d.Stage = "writing";
        var write = Step(d, "write", "一次写入开网配置");
        write.Status = "running";
        write.StartedAt = NowMs();

        var batch = new XpicoBatchConfig
        {
            DhcpClient = "Disabled",
            IpAddress = $"{plan.IpAddress}/{plan.PrefixLength}",
            DefaultGateway = plan.Gateway,
            Ssid = req.TargetSsid.Trim(),
            Passphrase = string.IsNullOrEmpty(req.TargetPassphrase) ? null : req.TargetPassphrase,
            Hosts = hosts,
            TunnelClientMode = true,
            WlanMode = mode,
        };

        var result = await _provisioning.ConfigureBatchAsync(baseUri, batch, credentials, verify: true, reboot: true, ct)
            .ConfigureAwait(false);

        write.Status = result.Success ? "ok" : "fail";
        write.Detail = result.Message;
        write.FinishedAt = NowMs();

        var reboot = Step(d, "reboot", "重启设备");
        reboot.StartedAt = write.FinishedAt;
        reboot.Status = !result.Success ? "skip" : result.Rebooted ? "ok" : "fail";
        reboot.Detail = !result.Success ? "未执行" : result.Rebooted ? "已发送重启指令" : "重启未确认（配置已保存）";
        reboot.FinishedAt = NowMs();

        d.Success = result.Success;
        d.Message = result.Message;

        if (result.ChangedKeys is { Count: > 0 })
            Log(job, $"写入的配置项：{string.Join(", ", result.ChangedKeys.Take(40))}");
    }

    private async Task TryLeaveSoftApAsync(SoftApBatchJobState job, SoftApBatchDeviceState d, int index, CancellationToken ct)
    {
        var leave = Step(d, "leave", "离开 SoftAP");
        leave.Status = "running";
        leave.StartedAt = NowMs();
        try
        {
            await _wifi.DisconnectAsync(ct).ConfigureAwait(false);
            await _wifi.DeleteProfileAsync(TempProfileName(job.Id, index), ct).ConfigureAwait(false);
            leave.Status = "ok";
            leave.Detail = "已断开并删除临时无线配置档";
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            leave.Status = "skip";
            leave.Detail = "已取消";
        }
        catch (Exception ex)
        {
            leave.Status = "fail";
            leave.Detail = ex.Message;
            Log(job, "清理临时无线配置失败：" + ex.Message);
        }

        leave.FinishedAt = NowMs();
    }

    private async Task VerifyDeviceAsync(
        SoftApBatchJobState job,
        SoftApBatchDeviceState d,
        IReadOnlyList<XpicoDeviceInfo> found,
        XpicoCredentials credentials,
        CancellationToken ct)
    {
        var match = found.FirstOrDefault(f => SameMac(f.MacAddress, d.MacAddress));
        if (match == null)
        {
            d.Verified = false;
            d.VerifyMessage = $"UDP 30718 没有发现 MAC {d.MacAddress}（设备可能还没连上现场网络，或不在同一广播域）";
            return;
        }

        d.VerifiedIp = match.IpAddress;
        var ipMatches = string.Equals(match.IpAddress, d.IpAddress, StringComparison.OrdinalIgnoreCase);
        var ipText = $"UDP 30718 发现 {match.IpAddress}（MAC {match.MacAddress}）"
                     + (ipMatches ? "，IP 与计划一致" : $"，但与计划 IP {d.IpAddress} 不一致");

        XpicoReadResult read;
        try
        {
            read = await _provisioning.ReadDeviceAsync(new Uri($"http://{match.IpAddress}/"), credentials, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            read = new XpicoReadResult(false, "HTTP 读取失败：" + ex.Message, null, null, ex.Message);
        }

        if (read.Success)
        {
            d.VerifiedSsid = read.Status?.WlanSsid;
            var ssidMatches = string.Equals(d.VerifiedSsid, job.TargetSsid, StringComparison.OrdinalIgnoreCase);
            d.Verified = ipMatches && ssidMatches;
            d.VerifyMessage = ipText
                              + (d.VerifiedSsid != null ? $"；设备无线 SSID：{d.VerifiedSsid}" : "；设备状态里没有读到无线 SSID")
                              + (d.VerifiedSsid != null && !ssidMatches ? $"，与目标 {job.TargetSsid} 不一致" : "");
        }
        else
        {
            // 发现到了但 HTTP 读不到（不在同一网段、端口被占等）：只按 UDP + IP 给结论，并说明原因
            d.Verified = ipMatches;
            d.VerifyMessage = ipText + "；HTTP 读取失败：" + read.Message;
        }
    }

    // ───────────────────────────── 校验 ─────────────────────────────

    private static string? Validate(
        SoftApBatchJobRequest req,
        out List<DevicePlan> plans,
        out List<XpicoBatchHost> hosts,
        out XpicoWlanModeField? modeOverride)
    {
        plans = new List<DevicePlan>();
        hosts = new List<XpicoBatchHost>();
        modeOverride = null;

        var devices = req.Devices ?? new List<SoftApBatchDeviceRequest>();
        if (devices.Count == 0) return "请至少选择一台要开网的设备（SoftAP 热点）";
        if (devices.Count > MaxDevices) return $"一次最多处理 {MaxDevices} 台设备";

        var targetSsid = (req.TargetSsid ?? "").Trim();
        if (targetSsid.Length == 0) return "请填写开网后的目标无线 SSID";
        if (targetSsid.Length > 32) return "目标无线 SSID 不能超过 32 个字符";
        if (targetSsid.Contains('"')) return "目标无线 SSID 不能包含双引号";
        if (!string.IsNullOrEmpty(req.TargetPassphrase) && req.TargetPassphrase.Length < 8)
            return "目标无线密码至少 8 位（开放网络请留空）";

        var seenSsid = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenIp = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        for (var i = 0; i < devices.Count; i++)
        {
            var d = devices[i];
            var no = i + 1;

            var ssid = (d.SoftApSsid ?? "").Trim();
            if (ssid.Length == 0) return $"第 {no} 台：缺少 SoftAP SSID";
            if (ssid.Length > 32) return $"第 {no} 台：SoftAP SSID 不能超过 32 个字符";
            if (ssid.Contains('"')) return $"第 {no} 台：SoftAP SSID 不能包含双引号";
            if (string.Equals(ssid, targetSsid, StringComparison.OrdinalIgnoreCase))
                return $"第 {no} 台：SoftAP SSID 与目标无线 SSID 相同，开网后会连到自己";
            if (!seenSsid.Add(ssid)) return $"第 {no} 台：SoftAP SSID「{ssid}」重复";

            var pass = string.IsNullOrEmpty(d.SoftApPassphrase) ? req.SoftApPassphrase : d.SoftApPassphrase;
            if (!string.IsNullOrEmpty(pass) && pass.Length < 8) return $"第 {no} 台：SoftAP 密码至少 8 位（开放热点请留空）";

            if (!TryParseIPv4(d.IpAddress, out var ip)) return $"第 {no} 台：IP「{d.IpAddress}」不是合法的 IPv4 地址";
            if (d.PrefixLength < 8 || d.PrefixLength > 30)
                return $"第 {no} 台：前缀长度 /{d.PrefixLength} 不支持（允许 8~30）";
            if (!TryParseIPv4(d.DefaultGateway, out var gw)) return $"第 {no} 台：网关「{d.DefaultGateway}」不是合法的 IPv4 地址";

            var mask = MaskOf(d.PrefixLength);
            var ipValue = ToUInt(ip);
            var gwValue = ToUInt(gw);
            var network = ipValue & mask;
            var broadcast = ipValue | ~mask;

            if ((ipValue & mask) != (gwValue & mask))
                return $"第 {no} 台：IP {d.IpAddress} 与网关 {d.DefaultGateway} 不在同一网段（/{d.PrefixLength}）";
            if (ipValue == gwValue) return $"第 {no} 台：IP {d.IpAddress} 不能与网关相同";
            if (ipValue == network) return $"第 {no} 台：IP {d.IpAddress} 是网络地址，不能分配给设备";
            if (ipValue == broadcast) return $"第 {no} 台：IP {d.IpAddress} 是广播地址，不能分配给设备";
            if (gwValue == network || gwValue == broadcast)
                return $"第 {no} 台：网关 {d.DefaultGateway} 不能是网络地址或广播地址";

            var ipText = ip.ToString();
            if (!seenIp.Add(ipText)) return $"第 {no} 台：IP {ipText} 与其他设备重复";

            plans.Add(new DevicePlan(ssid, string.IsNullOrEmpty(pass) ? null : pass, ipText, d.PrefixLength, gw.ToString()));
        }

        var hostList = req.Hosts ?? new List<SoftApBatchHostRequest>();
        if (hostList.Count == 0) return "请至少勾选一个 Host（Tunnel Connect 的 Host 1~4）";

        var seenHost = new HashSet<int>();
        foreach (var h in hostList)
        {
            if (h.Instance < XpicoConfigBuilder.MinHostInstance || h.Instance > XpicoConfigBuilder.MaxHostInstance)
                return $"Host 实例号 {h.Instance} 超出范围（{XpicoConfigBuilder.MinHostInstance}~{XpicoConfigBuilder.MaxHostInstance}）";
            if (!seenHost.Add(h.Instance)) return $"Host {h.Instance} 重复勾选";

            var addr = (h.Address ?? "").Trim();
            if (addr.Length == 0) return $"Host {h.Instance}：缺少服务器地址";
            if (addr.Length > 50) return $"Host {h.Instance}：服务器地址过长（最多 50 个字符）";
            if (h.Port < 1 || h.Port > 65535) return $"Host {h.Instance}：端口 {h.Port} 超出范围（1~65535）";

            var proto = XpicoTunnelConfig.NormalizeProtocol(h.Protocol);
            if (!XpicoTunnelConfig.SupportedProtocols.Contains(proto, StringComparer.OrdinalIgnoreCase))
                return $"Host {h.Instance}：协议「{h.Protocol}」不支持（可选 {string.Join(" / ", XpicoTunnelConfig.SupportedProtocols)}）";

            hosts.Add(new XpicoBatchHost(h.Instance, addr, h.Port, proto));
        }

        hosts = hosts.OrderBy(h => h.Instance).ToList();

        if (req.WlanMode != null)
        {
            var m = req.WlanMode;
            if (string.IsNullOrWhiteSpace(m.Group)) return "WLAN 模式字段：组名不能为空";
            if (string.IsNullOrWhiteSpace(m.Item)) return "WLAN 模式字段：项名不能为空";
            if (string.IsNullOrWhiteSpace(m.TargetValue)) return "WLAN 模式字段：目标值不能为空";

            modeOverride = new XpicoWlanModeField(
                m.Group.Trim(),
                (m.GroupInstance ?? "").Trim(),
                m.Item.Trim(),
                (m.ItemInstance ?? "").Trim(),
                (m.ValueName ?? "").Trim(),
                "",
                m.TargetValue.Trim());
        }

        return null;
    }

    // ───────────────────────────── 小工具 ─────────────────────────────

    private static List<SoftApBatchStep> NewSteps() =>
    [
        new() { Key = "join", Title = "加入 SoftAP" },
        new() { Key = "locate", Title = "定位设备地址" },
        new() { Key = "prepare", Title = "读取设备配置" },
        new() { Key = "backup", Title = "备份原配置" },
        new() { Key = "write", Title = "一次写入开网配置" },
        new() { Key = "reboot", Title = "重启设备" },
        new() { Key = "leave", Title = "离开 SoftAP" },
        new() { Key = "verify", Title = "现场网复核" },
    ];

    private static SoftApBatchStep Step(SoftApBatchDeviceState d, string key, string title)
    {
        var step = d.Steps.FirstOrDefault(s => s.Key == key);
        if (step == null)
        {
            step = new SoftApBatchStep { Key = key, Title = title };
            d.Steps.Add(step);
        }

        return step;
    }

    private static void Fail(SoftApBatchDeviceState d, string message)
    {
        d.Success = false;
        d.Stage = "failed";
        d.Message = message;
        d.FinishedAt ??= NowMs();
    }

    private static void Log(SoftApBatchJobState job, string text)
    {
        // 用「换新列表」代替原地 Add：接口线程序列化旧列表时不会遇到集合被修改
        var next = new List<string>(job.Log) { DateTime.Now.ToString("HH:mm:ss") + " " + text };
        if (next.Count > MaxLogLines) next.RemoveRange(0, next.Count - MaxLogLines);
        job.Log = next;
    }

    private static string TempProfileName(string jobId, int index) => $"rgv-xpico-softap-{jobId}-{index + 1}";

    private static long NowMs() => DateTimeOffset.Now.ToUnixTimeMilliseconds();

    private static bool SameMac(string? a, string? b)
    {
        static string Norm(string? s) => new string((s ?? "").Where(c => c != ':' && c != '-' && c != ' ').ToArray()).ToUpperInvariant();
        var na = Norm(a);
        return na.Length > 0 && string.Equals(na, Norm(b), StringComparison.Ordinal);
    }

    private static string SafeFileName(string text)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var chars = text.Trim().Select(c => invalid.Contains(c) || c == ':' ? '_' : c).ToArray();
        var name = new string(chars);
        return name.Length == 0 ? "device" : name;
    }

    private static string Shorten(string? text, int max = 160)
    {
        var s = (text ?? "").Trim().Replace("\r", " ").Replace("\n", " ");
        return s.Length <= max ? s : s[..max] + "…";
    }

    private static bool TryParseIPv4(string? text, out IPAddress address)
    {
        address = IPAddress.None;
        if (string.IsNullOrWhiteSpace(text)) return false;
        if (!IPAddress.TryParse(text.Trim(), out var parsed)) return false;
        if (parsed.AddressFamily != AddressFamily.InterNetwork) return false;
        address = parsed;
        return true;
    }

    private static uint ToUInt(IPAddress address)
    {
        var b = address.GetAddressBytes();
        return (uint)b[0] << 24 | (uint)b[1] << 16 | (uint)b[2] << 8 | b[3];
    }

    private static uint MaskOf(int prefixLength) => prefixLength <= 0 ? 0u : 0xFFFFFFFFu << (32 - prefixLength);

    /// <summary>一台设备的开网计划（含 SoftAP 密码，只在后台流程里用，不进入任务快照）。</summary>
    private sealed record DevicePlan(string Ssid, string? Passphrase, string IpAddress, int PrefixLength, string Gateway);

    /// <summary>需要整任务中止的失败（例如识别不到 WLAN 模式字段，继续跑后面的设备也没有意义）。</summary>
    private sealed class StopJobException : Exception
    {
        public StopJobException(string message) : base(message) { }
    }
}
