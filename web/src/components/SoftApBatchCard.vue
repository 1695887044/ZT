<template>
  <div class="card">
    <div class="card-head">
      <div class="head-title">
        <h3>xPico SoftAP 批量开网</h3>
        <span class="hint">串行逐台：加入每台设备的 SoftAP → 一次写入静态 IP / 目标无线 / Host 1~4 → 重启 → 回到现场网按 MAC 核对</span>
      </div>
      <span class="spacer"></span>
      <span v-if="job" class="badge" :class="statusClass(job.status)">{{ statusText(job.status) }}</span>
      <button class="btn small" :disabled="scanning || jobRunning" @click="scanWifi">
        {{ scanning ? '扫描中…' : '扫描无线' }}
      </button>
    </div>

    <div class="card-body">
      <!-- ① 选择 SoftAP -->
      <div class="sb-sect">
        <div class="sb-sect-head">
          <b>① 选择要开网的设备（SoftAP 热点）</b>
          <span class="hint">{{ scanMessage || '扫描服务端本机的无线网卡，勾选每台 xPico 暴露的 SoftAP；扫不到可以手动添加' }}</span>
        </div>
        <div class="table-wrap">
          <table class="sb-table">
            <thead>
              <tr>
                <th style="width: 34px"></th>
                <th>SoftAP SSID</th>
                <th style="width: 120px">信号 / 加密</th>
                <th style="width: 150px">开网后 IP</th>
                <th style="width: 74px">前缀</th>
                <th style="width: 150px">网关</th>
                <th style="width: 150px">SoftAP 密码</th>
                <th style="width: 60px"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(d, i) in devices" :key="d.ssid" :class="{ picked: d.checked }">
                <td><input v-model="d.checked" type="checkbox" :disabled="jobRunning" /></td>
                <td class="mono">{{ d.ssid }}</td>
                <td class="hint">
                  {{ d.signal != null ? d.signal + '%' : '手动添加' }}<template v-if="d.auth"> · {{ d.auth }}</template>
                </td>
                <td>
                  <input v-model.trim="d.ip" :disabled="!d.checked || jobRunning" placeholder="192.168.1.188" />
                </td>
                <td>
                  <input v-model.number="d.prefix" type="number" min="8" max="30" :disabled="!d.checked || jobRunning" />
                </td>
                <td>
                  <input v-model.trim="d.gateway" :disabled="!d.checked || jobRunning" placeholder="192.168.1.1" />
                </td>
                <td>
                  <input v-model="d.passphrase" :disabled="!d.checked || jobRunning" placeholder="留空用统一密码" />
                </td>
                <td>
                  <button class="btn small ghost" :disabled="jobRunning" @click="removeDevice(i)">移除</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="!devices.length" class="empty">
          <b>还没有候选设备</b>
          <span>点右上角「扫描无线」，或手动添加 SoftAP 的 SSID</span>
        </div>

        <div class="sb-plan">
          <div class="fld">
            <label>起始 IP</label>
            <input v-model.trim="plan.startIp" placeholder="192.168.1.188" :disabled="jobRunning" />
          </div>
          <div class="fld">
            <label>前缀</label>
            <input v-model.number="plan.prefix" type="number" min="8" max="30" :disabled="jobRunning" />
          </div>
          <div class="fld">
            <label>网关</label>
            <input v-model.trim="plan.gateway" placeholder="192.168.1.1" :disabled="jobRunning" />
          </div>
          <div class="fld">
            <label>步长</label>
            <input v-model.number="plan.step" type="number" min="1" max="254" :disabled="jobRunning" />
          </div>
          <button class="btn" :disabled="jobRunning || !checkedDevices.length" @click="generatePlan">生成地址</button>
        </div>
        <p class="hint-line">
          按勾选顺序从起始 IP 起逐台分配（自动跳过网关、网络地址和广播地址），生成后在表格里逐台手改；
          提交时服务端会再校验同网段、不重复、不撞网关。
        </p>

        <div class="sb-manual">
          <input
            v-model.trim="manualSsid"
            placeholder="手动添加 SoftAP SSID（扫描列表里没有时用）"
            :disabled="jobRunning"
            @keyup.enter="addManual"
          />
          <button class="btn small" :disabled="jobRunning || !manualSsid" @click="addManual">添加</button>
        </div>
      </div>

      <!-- ② 目标无线 -->
      <div class="sb-sect">
        <div class="sb-sect-head">
          <b>② 开网后的目标无线（现场 Wi-Fi）</b>
          <span class="hint">写入 WLAN Profile 并把设备从 SoftAP 切到 Station</span>
        </div>
        <div class="form-grid">
          <div class="fld span2">
            <label>目标 SSID</label>
            <input
              v-model.trim="target.ssid"
              list="softap-target-ssids"
              placeholder="现场无线的 SSID，可从扫描结果选择"
              :disabled="jobRunning"
            />
            <datalist id="softap-target-ssids">
              <option v-for="n in networks" :key="n.ssid" :value="n.ssid"></option>
            </datalist>
          </div>
          <div class="fld span2">
            <label>目标无线密码</label>
            <input
              v-model="target.passphrase"
              type="password"
              placeholder="至少 8 位；开放网络留空"
              :disabled="jobRunning"
            />
          </div>
        </div>
      </div>

      <!-- ③ Host 1~4 -->
      <div class="sb-sect">
        <div class="sb-sect-head">
          <b>③ 隧道 Host（写入 Tunnel Connect，多选）</b>
          <span class="hint">采集服务地址与端口，例如 192.168.1.10:30000 / TCP</span>
        </div>
        <div class="sb-hosts">
          <div v-for="h in hosts" :key="h.instance" class="sb-host" :class="{ on: h.enabled }">
            <label class="sb-host-head">
              <input v-model="h.enabled" type="checkbox" :disabled="jobRunning" />
              <b>Host {{ h.instance }}</b>
            </label>
            <input v-model.trim="h.address" placeholder="服务器地址" :disabled="!h.enabled || jobRunning" />
            <input v-model.number="h.port" type="number" min="1" max="65535" placeholder="端口" :disabled="!h.enabled || jobRunning" />
            <select v-model="h.protocol" :disabled="!h.enabled || jobRunning">
              <option v-for="p in hostProtocols" :key="p" :value="p">{{ p }}</option>
            </select>
          </div>
        </div>
      </div>

      <!-- ④ 选项 / 高级 -->
      <div class="sb-sect">
        <div class="sb-sect-head">
          <b>④ 选项</b>
        </div>
        <div class="form-grid">
          <div class="fld span2">
            <label>SoftAP 统一密码</label>
            <input
              v-model="softApPass"
              type="password"
              placeholder="所有 SoftAP 共用的密码；单台可在表格里单独填"
              :disabled="jobRunning"
            />
            <small class="fld-hint">开放热点留空即可；密码至少 8 位。</small>
          </div>
          <div class="fld span2 sb-checks">
            <label class="sb-check">
              <input v-model="restoreWifi" type="checkbox" :disabled="jobRunning" />
              <span>完成后恢复本机原来的 Wi-Fi 连接</span>
            </label>
            <label class="sb-check">
              <input v-model="verify" type="checkbox" :disabled="jobRunning" />
              <span>全部写完后在现场网用 UDP 30718 按 MAC 核对</span>
            </label>
          </div>
        </div>

        <details class="sb-adv" :open="showAdvanced" @toggle="showAdvanced = $event.target.open">
          <summary>高级：手动指定 WLAN 模式字段（自动识别不到时才需要）</summary>
          <div class="form-grid sb-adv-grid">
            <div class="fld">
              <label>组名</label>
              <input v-model.trim="mode.group" placeholder="例如 WLAN" :disabled="jobRunning" />
            </div>
            <div class="fld">
              <label>组实例</label>
              <input v-model.trim="mode.groupInstance" placeholder="例如 wlan0" :disabled="jobRunning" />
            </div>
            <div class="fld">
              <label>项名</label>
              <input v-model.trim="mode.item" placeholder="例如 Mode" :disabled="jobRunning" />
            </div>
            <div class="fld">
              <label>项实例</label>
              <input v-model.trim="mode.itemInstance" placeholder="一般留空" :disabled="jobRunning" />
            </div>
            <div class="fld">
              <label>值名</label>
              <input v-model.trim="mode.valueName" placeholder="一般留空" :disabled="jobRunning" />
            </div>
            <div class="fld">
              <label>目标值（Station 的值）</label>
              <input v-model.trim="mode.targetValue" placeholder="例如 Station" :disabled="jobRunning" />
            </div>
          </div>
          <p class="hint-line">
            自动识别失败时，任务会停下来并把设备导出配置里所有 WLAN 相关项列在日志里；按那些项把「组名 / 项名 / 值名」
            和切到 Station 后的目标值填在这里，再点一次开始即可。三个必填项（组名、项名、目标值）都空表示自动识别。
          </p>
        </details>
      </div>

      <p v-if="formError" class="tone-err sb-err">{{ formError }}</p>

      <div class="btn-row" style="margin-top: 14px">
        <button class="btn primary" :disabled="starting || jobRunning" @click="startJob">
          {{ starting ? '正在启动…' : `开始批量开网（${checkedDevices.length} 台）` }}
        </button>
        <button v-if="jobRunning" class="btn danger" @click="cancelJob">取消任务</button>
        <span v-if="jobRunning" class="hint">正在串行处理，请勿关闭页面或断开网络；任务进行中不要手动切换本机 Wi-Fi…</span>
      </div>

      <!-- 任务进度 -->
      <div v-if="job" class="sb-job">
        <div class="sb-job-head">
          <b>{{ job.message || statusText(job.status) }}</b>
          <span class="spacer"></span>
          <span v-if="job.originalSsid" class="hint">本机原无线：{{ job.originalSsid }}</span>
          <span class="badge ok">成功 {{ job.okCount }}</span>
          <span v-if="job.failCount" class="badge err">失败 {{ job.failCount }}</span>
        </div>
        <p v-if="job.error" class="tone-err sb-err">{{ job.error }}</p>

        <div class="table-wrap">
          <table class="sb-table sb-job-table">
            <thead>
              <tr>
                <th style="width: 32px"></th>
                <th>SoftAP → 计划 IP</th>
                <th style="width: 110px">阶段</th>
                <th style="width: 80px">结果</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(d, i) in job.devices" :key="d.softApSsid + '|' + i">
                <tr :class="{ picked: expanded[i] }">
                  <td>
                    <button class="sb-expand" :title="expanded[i] ? '收起步骤' : '展开步骤'" @click="toggle(i)">
                      {{ expanded[i] ? '▾' : '▸' }}
                    </button>
                  </td>
                  <td class="mono">{{ d.softApSsid }} → {{ d.ipAddress }}/{{ d.prefixLength }}</td>
                  <td><span class="badge" :class="stageClass(d.stage)">{{ stageText(d.stage) }}</span></td>
                  <td>
                    <span v-if="d.success === true" class="badge ok">成功</span>
                    <span v-else-if="d.success === false" class="badge err">失败</span>
                    <span v-else class="badge muted">—</span>
                  </td>
                  <td :class="{ 'tone-err': d.success === false }">
                    {{ d.message || '' }}
                    <span v-if="d.verified === true" class="badge ok" style="margin-left: 6px">已复核</span>
                    <span v-else-if="d.verified === false" class="badge warn" style="margin-left: 6px">复核未通过</span>
                  </td>
                </tr>
                <tr v-if="expanded[i]" class="sb-steps-row">
                  <td></td>
                  <td colspan="4">
                    <div class="sb-steps">
                      <div v-for="s in d.steps" :key="s.key" class="sb-step" :class="stepClass(s.status)">
                        <span class="sb-step-ic">{{ stepIcon(s.status) }}</span>
                        <b>{{ s.title }}</b>
                        <span v-if="s.detail" class="sb-step-detail">{{ s.detail }}</span>
                        <span v-if="s.finishedAt" class="sb-step-time">{{ fmtTimeShort(s.finishedAt) }}</span>
                      </div>
                    </div>
                    <div v-if="d.macAddress" class="sb-facts">
                      <span>MAC <code>{{ d.macAddress }}</code></span>
                      <span v-if="d.productType">型号 <code>{{ d.productType }}</code></span>
                      <span v-if="d.deviceAddress">设备地址 <code>{{ d.deviceAddress }}</code></span>
                      <span v-if="d.verifiedIp">复核 IP <code>{{ d.verifiedIp }}</code></span>
                      <span v-if="d.verifiedSsid">复核 SSID <code>{{ d.verifiedSsid }}</code></span>
                      <span v-if="d.wlanModeText">WLAN 模式字段 <code>{{ d.wlanModeText }}</code></span>
                      <span v-if="d.backupFile">备份 <code>{{ d.backupFile }}</code></span>
                    </div>
                    <p v-if="d.verifyMessage" class="sb-verify">{{ d.verifyMessage }}</p>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <details v-if="job.log && job.log.length" class="sb-log">
          <summary>任务日志（{{ job.log.length }} 条）</summary>
          <pre>{{ job.log.join('\n') }}</pre>
        </details>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { get, post, fmtTimeShort } from '../api'
import { showToast } from '../store'

const hostProtocols = ['TCP', 'TCP AES', 'TLS']

const scanning = ref(false)
const scanMessage = ref('')
const networks = ref([])

/** 候选/计划表：每行一台设备的 SoftAP 与开网后的地址。 */
const devices = ref([])
const manualSsid = ref('')

/** 方式 B：起始 IP + 前缀 + 网关 + 步长 → 表格逐台预览、可手改。 */
const plan = ref({ startIp: '', prefix: 24, gateway: '', step: 1 })

const target = ref({ ssid: '', passphrase: '' })
const hosts = ref([
  { instance: 1, enabled: true, address: '', port: 30000, protocol: 'TCP' },
  { instance: 2, enabled: false, address: '', port: 30000, protocol: 'TCP' },
  { instance: 3, enabled: false, address: '', port: 30000, protocol: 'TCP' },
  { instance: 4, enabled: false, address: '', port: 30000, protocol: 'TCP' }
])

const softApPass = ref('')
const restoreWifi = ref(true)
const verify = ref(true)

const showAdvanced = ref(false)
const mode = ref({ group: '', groupInstance: '', item: '', itemInstance: '', valueName: '', targetValue: '' })

const formError = ref('')
const starting = ref(false)
const job = ref(null)
const expanded = ref({})

let timer = null

const checkedDevices = computed(() => devices.value.filter((d) => d.checked))
const jobRunning = computed(() => !!job.value && job.value.status === 'running')

/* ───────────── 扫描与候选 ───────────── */

async function scanWifi() {
  scanning.value = true
  try {
    const res = await get('/api/system/wifi')
    networks.value = res.networks || []
    mergeNetworks(networks.value)
    if (res.available === false) {
      scanMessage.value = res.message || '服务端没有可用的无线网卡，可手动添加 SoftAP SSID'
    } else {
      scanMessage.value = `扫描到 ${networks.value.length} 个无线网络（勾选要开网的 SoftAP）`
    }
  } catch (e) {
    scanMessage.value = '扫描失败：' + e.message
    showToast('扫描无线失败：' + e.message, 4200)
  } finally {
    scanning.value = false
  }
}

function mergeNetworks(list) {
  const existing = new Map(devices.value.map((d) => [d.ssid, d]))
  for (const n of list) {
    const hit = existing.get(n.ssid)
    if (hit) {
      hit.signal = n.signalPercent
      hit.auth = n.authentication || ''
      continue
    }
    const row = {
      ssid: n.ssid,
      checked: false,
      ip: '',
      prefix: Number(plan.value.prefix) || 24,
      gateway: '',
      passphrase: '',
      signal: n.signalPercent,
      auth: n.authentication || ''
    }
    devices.value.push(row)
    existing.set(n.ssid, row)
  }
}

function addManual() {
  const ssid = manualSsid.value.trim()
  if (!ssid) return
  if (devices.value.some((d) => d.ssid === ssid)) {
    showToast('列表里已经有 ' + ssid)
    return
  }
  devices.value.push({
    ssid,
    checked: true,
    ip: '',
    prefix: Number(plan.value.prefix) || 24,
    gateway: '',
    passphrase: '',
    signal: null,
    auth: ''
  })
  manualSsid.value = ''
}

function removeDevice(index) {
  devices.value.splice(index, 1)
}

/* ───────────── 地址生成（方式 B） ───────────── */

function ipToInt(text) {
  const parts = String(text || '').trim().split('.')
  if (parts.length !== 4) return null
  let v = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n > 255) return null
    v = v * 256 + n
  }
  return v >>> 0
}

function intToIp(v) {
  const n = v >>> 0
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}

function generatePlan() {
  const checked = checkedDevices.value
  if (!checked.length) {
    showToast('请先勾选要开网的设备')
    return
  }
  const start = ipToInt(plan.value.startIp)
  if (start === null) {
    showToast('起始 IP 不是合法的 IPv4 地址')
    return
  }
  const prefix = Number(plan.value.prefix)
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
    showToast('前缀长度需要 8~30')
    return
  }
  const step = Number(plan.value.step)
  if (!Number.isInteger(step) || step < 1 || step > 254) {
    showToast('步长需要 1~254')
    return
  }
  const gw = ipToInt(plan.value.gateway)
  if (gw === null) {
    showToast('网关不是合法的 IPv4 地址')
    return
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  const network = (start & mask) >>> 0
  if (network !== ((gw & mask) >>> 0)) {
    showToast('起始 IP 与网关不在同一网段')
    return
  }
  const broadcast = (network | (~mask >>> 0)) >>> 0

  let current = start
  for (const d of checked) {
    // 跳过网关、网络地址、广播地址
    for (let guard = 0; guard < 600; guard++) {
      const c = current >>> 0
      if (c !== gw && c !== network && c !== broadcast) break
      current = (c + step) >>> 0
    }
    const c = current >>> 0
    if ((c & mask) >>> 0 !== network || c === broadcast) {
      showToast('地址超出网段，请减少台数或调整步长')
      return
    }
    d.ip = intToIp(c)
    d.prefix = prefix
    d.gateway = intToIp(gw)
    current = (c + step) >>> 0
  }

  showToast(`已为 ${checked.length} 台生成地址，可逐台手改`)
}

/* ───────────── 启动 / 轮询 / 取消 ───────────── */

function buildRequest() {
  const checked = checkedDevices.value
  const enabledHosts = hosts.value.filter((h) => h.enabled)
  const m = mode.value
  const modeFilled =
    showAdvanced.value &&
    !!(m.group.trim() || m.groupInstance.trim() || m.item.trim() || m.itemInstance.trim() || m.valueName.trim() || m.targetValue.trim())

  return {
    devices: checked.map((d) => ({
      softApSsid: d.ssid,
      softApPassphrase: d.passphrase || '',
      ipAddress: d.ip.trim(),
      prefixLength: Number(d.prefix),
      defaultGateway: d.gateway.trim()
    })),
    targetSsid: target.value.ssid.trim(),
    targetPassphrase: target.value.passphrase || '',
    hosts: enabledHosts.map((h) => ({
      instance: h.instance,
      address: h.address.trim(),
      port: Number(h.port),
      protocol: h.protocol
    })),
    softApPassphrase: softApPass.value || '',
    wlanMode: modeFilled
      ? {
          group: m.group.trim(),
          groupInstance: m.groupInstance.trim(),
          item: m.item.trim(),
          itemInstance: m.itemInstance.trim(),
          valueName: m.valueName.trim(),
          targetValue: m.targetValue.trim()
        }
      : null,
    restoreWifi: restoreWifi.value,
    verify: verify.value
  }
}

function validateForm() {
  const checked = checkedDevices.value
  if (!checked.length) return '请至少勾选一台设备（SoftAP 热点）'
  if (checked.some((d) => ipToInt(d.ip) === null)) return '有设备的开网后 IP 没填或不合法（可点「生成地址」）'
  if (checked.some((d) => ipToInt(d.gateway) === null)) return '有设备的网关没填或不合法（可点「生成地址」）'
  if (checked.some((d) => !(Number(d.prefix) >= 8 && Number(d.prefix) <= 30))) return '前缀长度需要 8~30'
  if (!target.value.ssid.trim()) return '请填写开网后的目标无线 SSID'
  const enabledHosts = hosts.value.filter((h) => h.enabled)
  if (!enabledHosts.length) return '请至少勾选一个 Host（1~4）'
  if (enabledHosts.some((h) => !h.address.trim())) return '勾选的 Host 需要填写服务器地址'
  if (enabledHosts.some((h) => !(Number(h.port) >= 1 && Number(h.port) <= 65535))) return 'Host 端口需要在 1~65535'
  if (softApPass.value && softApPass.value.length < 8) return 'SoftAP 统一密码至少 8 位（开放热点请留空）'
  if (target.value.passphrase && target.value.passphrase.length < 8) return '目标无线密码至少 8 位（开放网络请留空）'
  return ''
}

async function startJob() {
  formError.value = validateForm()
  if (formError.value) return

  starting.value = true
  try {
    const res = await post('/api/xpico/softap/jobs', buildRequest())
    job.value = res.job
    expanded.value = {}
    startPolling()
    showToast('任务已启动：串行逐台处理，请勿关闭页面', 4200)
  } catch (e) {
    formError.value = e.message
    showToast('启动失败：' + e.message, 4200)
  } finally {
    starting.value = false
  }
}

async function cancelJob() {
  if (!job.value) return
  try {
    const res = await post(`/api/xpico/softap/jobs/${encodeURIComponent(job.value.id)}/cancel`, {})
    if (res && res.job) job.value = res.job
    showToast('已请求取消：当前步骤结束后停止，并恢复本机无线')
  } catch (e) {
    showToast('取消失败：' + e.message, 4200)
  }
}

function startPolling() {
  stopPolling()
  timer = setInterval(poll, 1500)
}

function stopPolling() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

async function poll() {
  try {
    const res = await get('/api/xpico/softap/jobs/current')
    job.value = res.job || null
    if (!job.value || job.value.status !== 'running') stopPolling()
  } catch (e) {
    // 单次轮询失败不打断，下一次继续
  }
}

/* ───────────── 显示辅助 ───────────── */

function statusText(s) {
  return { running: '运行中', completed: '已完成', cancelled: '已取消', failed: '失败' }[s] || s
}

function statusClass(s) {
  return s === 'completed' ? 'ok' : s === 'failed' ? 'err' : s === 'cancelled' ? 'warn' : 'blue'
}

function stageText(s) {
  return (
    {
      pending: '等待',
      joining: '加入 SoftAP',
      preparing: '读取配置',
      writing: '写入中',
      done: '完成',
      failed: '失败',
      cancelled: '已取消'
    }[s] || s
  )
}

function stageClass(s) {
  return s === 'done' ? 'ok' : s === 'failed' ? 'err' : s === 'cancelled' ? 'warn' : s === 'pending' ? 'muted' : 'blue'
}

function stepIcon(s) {
  return s === 'ok' ? '✓' : s === 'fail' ? '✕' : s === 'running' ? '…' : s === 'skip' ? '–' : '·'
}

function stepClass(s) {
  return s === 'ok' ? 'st-ok' : s === 'fail' ? 'st-fail' : s === 'running' ? 'st-run' : 'st-idle'
}

function toggle(i) {
  expanded.value = { ...expanded.value, [i]: !expanded.value[i] }
}

onMounted(async () => {
  try {
    const res = await get('/api/xpico/softap/jobs/current')
    job.value = res.job || null
    if (job.value && job.value.status === 'running') startPolling()
  } catch (e) {
    // 首次读取失败（例如旧版服务端没有这个接口）时静默
  }
})

onUnmounted(stopPolling)
</script>

<style scoped>
.sb-sect {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
.sb-sect:first-child {
  padding-top: 0;
  border-top: 0;
}
.sb-sect-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.sb-sect-head b {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.sb-table input[type='checkbox'] {
  width: 15px;
  height: 15px;
  padding: 0;
  accent-color: var(--accent-solid);
}
.sb-table th {
  font-size: 11.5px;
  color: var(--muted);
  font-weight: 500;
  white-space: nowrap;
}
.sb-table td {
  vertical-align: middle;
}
.sb-table td input:not([type='checkbox']) {
  height: 30px;
  padding: 0 8px;
  font-size: 12px;
  min-width: 0;
  width: 100%;
}
.sb-table tr.picked {
  background: var(--accent-soft);
}
.sb-table td.hint {
  font-size: 11.5px;
}

.sb-plan {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg-subtle);
}
.sb-plan .fld {
  width: 150px;
}
.sb-plan .fld:nth-child(2),
.sb-plan .fld:nth-child(4) {
  width: 84px;
}

.sb-manual {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  max-width: 520px;
}
.sb-manual input {
  flex: 1 1 auto;
  min-width: 0;
}

.sb-hosts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.sb-host {
  display: grid;
  grid-template-columns: 92px minmax(0, 1.6fr) 92px 96px;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--bg-subtle);
  opacity: 0.72;
}
.sb-host.on {
  opacity: 1;
  border-color: var(--accent-border);
  background: var(--accent-soft);
}
.sb-host input:not([type='checkbox']),
.sb-host select {
  height: 30px;
  padding: 0 8px;
  font-size: 12px;
  min-width: 0;
  width: 100%;
}
.sb-host-head {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 12.5px;
}
.sb-host-head input {
  width: 15px;
  height: 15px;
  padding: 0;
  accent-color: var(--accent-solid);
}

.sb-checks {
  justify-content: center;
  gap: 8px;
}
.sb-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-2);
  cursor: pointer;
}
.sb-check input {
  width: 15px;
  height: 15px;
  padding: 0;
  accent-color: var(--accent-solid);
}

.sb-adv {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg-subtle);
}
.sb-adv summary {
  cursor: pointer;
  font-size: 12.5px;
  color: var(--text-2);
  font-weight: 500;
}
.sb-adv-grid {
  margin-top: 12px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.sb-err {
  margin: 10px 0 0;
  font-size: 12.5px;
}

.sb-job {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.sb-job-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.sb-job-head b {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.sb-expand {
  width: 24px;
  height: 24px;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: 13px;
  padding: 0;
  border-radius: 6px;
}
.sb-expand:hover {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.sb-steps-row td {
  padding: 8px 10px 12px;
  background: var(--bg-subtle);
}
.sb-steps {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sb-step {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}
.sb-step b {
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
}
.sb-step-ic {
  width: 14px;
  text-align: center;
  flex: 0 0 auto;
}
.sb-step-detail {
  min-width: 0;
  word-break: break-all;
}
.sb-step-time {
  margin-left: auto;
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--muted-2);
  font-variant-numeric: tabular-nums;
}
.sb-step.st-ok .sb-step-ic {
  color: var(--ok-text);
}
.sb-step.st-fail .sb-step-ic,
.sb-step.st-fail b {
  color: var(--err-text);
}
.sb-step.st-run .sb-step-ic,
.sb-step.st-run b {
  color: var(--accent-text);
}
.sb-step.st-idle {
  opacity: 0.55;
}

.sb-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--muted);
}
.sb-facts code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-2);
  word-break: break-all;
}
.sb-verify {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.6;
}

.sb-log {
  margin-top: 12px;
}
.sb-log summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--muted);
}
.sb-log pre {
  margin: 8px 0 0;
  padding: 10px 12px;
  max-height: 260px;
  overflow: auto;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--bg-subtle);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-all;
}

@media (max-width: 1100px) {
  .sb-hosts {
    grid-template-columns: 1fr;
  }
  .sb-adv-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
