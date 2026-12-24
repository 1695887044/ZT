<template>
  <div class="view-stack">
    <div class="card">
      <div class="card-head">
        <div class="head-title">
          <h3>xPico 240 模块发现</h3>
          <span class="hint">通过 UDP 30718 广播扫描局域网内的 Lantronix 模块</span>
        </div>
        <span class="spacer"></span>
        <span v-if="scanned" class="badge" :class="devices.length ? 'ok' : 'muted'">发现 {{ devices.length }} 台</span>
        <button class="btn" :disabled="reading || !selectedList.length" @click="readSelected">
          {{ reading ? '读取中…' : `读取所选配置（${selectedList.length}）` }}
        </button>
        <button class="btn primary" :disabled="scanning" @click="scan">{{ scanning ? '扫描中…' : '一键扫描' }}</button>
      </div>
      <div class="card-body" style="padding: 0">
        <div class="table-wrap">
          <table class="xp-table">
            <thead>
              <tr>
                <th style="width: 44px">
                  <input
                    class="xp-check"
                    type="checkbox"
                    :checked="allChecked"
                    :disabled="!devices.length"
                    title="全选 / 取消全选"
                    @change="toggleAll($event.target.checked)"
                  />
                </th>
                <th>IP 地址</th>
                <th>MAC 地址</th>
                <th>设备标识</th>
                <th>网卡</th>
                <th style="width: 110px">发现时间</th>
                <th style="width: 168px">管理后台</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="d in devices"
                :key="d.ipAddress + '|' + d.macAddress"
                :class="{ selected: d.checked }"
                @click="d.checked = !d.checked"
              >
                <td @click.stop>
                  <input class="xp-check" type="checkbox" v-model="d.checked" />
                </td>
                <td class="mono">
                  <a class="xp-link" :href="loginUrl(d)" target="_blank" rel="noopener"
                    title="带已保存的账号密码打开管理后台">{{ d.ipAddress }}</a>
                </td>
                <td class="mono">{{ d.macAddress }}</td>
                <td class="mono">{{ d.deviceId || '—' }}</td>
                <td>{{ d.interfaceName || '—' }}</td>
                <td class="mono">{{ fmtTimeShort(d.seenAt) }}</td>
                <td class="xp-actions" @click.stop>
                  <a class="xp-link" :href="managerUrl(d)" target="_blank" rel="noopener">打开</a>
                  <button class="xp-login" type="button" @click="openWithLogin(d)">一键登录</button>
                </td>
              </tr>
              <tr v-if="!devices.length">
                <td colspan="7">
                  <div class="empty">
                    {{ scanning ? '正在扫描局域网，请稍候…' : scanned ? '未发现 xPico 240 模块，请确认设备已上电并与本机处于同一局域网' : '点击右上角「一键扫描」发现局域网内的 xPico 240 模块' }}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p v-if="warnings.length" class="hint-line" style="padding: 0 20px 14px; margin-top: 0">部分网卡发送失败：{{ warnings.join('；') }}</p>
      <p class="hint-line" style="padding: 0 20px 14px; margin-top: 0">
        管理后台凭据：<code>{{ access.username }}</code> / <code>{{ maskedPassword }}</code>
        <button class="link-btn" type="button" @click="copyCredentials">复制账号密码</button>
        <span class="hint">——在「设置」页的「xPico 模块管理后台」中修改，扫描、批量配置与一键登录共用这份凭据</span>
      </p>
    </div>

    <div v-if="readResults.length" class="card">
      <div class="card-head">
        <h3>设备当前配置</h3>
        <span class="badge">读取 {{ readResults.length }} 台</span>
        <span class="hint" style="margin-left: 8px">来自设备导出的配置，只读展示，不写入任何内容</span>
        <span class="spacer"></span>
        <button class="btn" type="button" @click="readResults = []">清空</button>
      </div>
      <div class="card-body">
        <div v-for="r in readResults" :key="r.ipAddress" class="read-block">
          <div class="read-head">
            <b class="mono">{{ r.ipAddress }}</b>
            <span v-if="r.status && r.status.productType" class="badge blue">{{ r.status.productType }}</span>
            <span v-if="r.status && r.status.firmwareVersion" class="hint mono">固件 {{ r.status.firmwareVersion }}</span>
            <span v-if="r.status && r.status.macAddress" class="hint mono">MAC {{ r.status.macAddress }}</span>
            <span class="badge" :class="r.success ? 'ok' : 'err'">{{ r.success ? '已读取' : '失败' }}</span>
            <span class="hint read-msg">{{ r.message }}</span>
          </div>
          <template v-if="r.config">
            <div class="read-grid">
              <div><span>Line 1</span><code>{{ lineText(r.config) }}</code></div>
              <div><span>Tunnel Connect</span><code>{{ connectText(r.config) }}</code></div>
              <div><span>Tunnel Accept</span><code>{{ acceptText(r.config) }}</code></div>
            </div>
            <table v-if="r.config.hosts && r.config.hosts.length" class="read-table">
              <thead>
                <tr>
                  <th style="width: 90px">Host</th>
                  <th style="width: 170px">地址</th>
                  <th style="width: 110px">端口</th>
                  <th style="width: 110px">协议</th>
                  <th>其它参数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="h in r.config.hosts" :key="h.instance">
                  <td>Host {{ h.instance }}</td>
                  <td class="mono">{{ h.address || '—' }}</td>
                  <td class="mono">{{ h.port || '—' }}</td>
                  <td class="mono">{{ h.protocol || '—' }}</td>
                  <td class="hint">{{ extraHostValues(h) || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </template>

          <template v-if="r.status">
            <div class="read-sect">
              <div class="read-sect-head">
                <span>运行状态</span>
                <span v-for="c in healthChips(r.status)" :key="c.text" class="badge" :class="c.cls">{{ c.text }}</span>
              </div>
              <div class="kv-grid">
                <div v-for="v in deviceKv(r.status)" :key="v.key" class="kv">
                  <span>{{ v.key }}</span>
                  <code>{{ v.value || '—' }}</code>
                </div>
              </div>
            </div>

            <div class="read-sect">
              <div class="read-sect-head">
                <span>网络与无线</span>
                <span v-for="c in networkChips(r.status)" :key="c.text" class="badge" :class="c.cls">{{ c.text }}</span>
              </div>
              <div class="kv-grid">
                <div v-for="v in networkKv(r.status)" :key="v.key" class="kv">
                  <span>{{ v.key }}</span>
                  <code>{{ v.value || '—' }}</code>
                </div>
              </div>
            </div>

            <div class="read-sect">
              <div class="read-sect-head">
                <span>隧道实时连接</span>
                <span class="badge" :class="badgeForState(r.status.tunnelAcceptState)">Accept {{ r.status.tunnelAcceptState || '—' }}</span>
                <span class="badge" :class="badgeForState(r.status.tunnelConnectState)">Connect {{ r.status.tunnelConnectState || '—' }}</span>
                <span class="hint">
                  累计断开 {{ stPick(r.status, 'Tunnel', '1', 'Aggregate.Disconnects') || '0' }} 次 ·
                  丢连接 {{ stPick(r.status, 'Tunnel', '1', 'Aggregate.Dropped Connects') || '0' }} 次 ·
                  串口累计 {{ stPick(r.status, 'Tunnel', '1', 'Aggregate.Octets from Line') || '0' }} B /
                  网络累计 {{ stPick(r.status, 'Tunnel', '1', 'Aggregate.Octets from Network') || '0' }} B
                </span>
              </div>
              <table class="read-table">
                <thead>
                  <tr>
                    <th style="width: 110px">连接</th>
                    <th style="width: 190px">对端</th>
                    <th style="width: 100px">本地端口</th>
                    <th style="width: 150px">在线时长</th>
                    <th style="width: 120px">串口字节</th>
                    <th>网络字节</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(l, i) in (r.status.links || [])" :key="i">
                    <td>{{ l.hostInstance ? `Host ${l.hostInstance}` : '未对应 Host' }}</td>
                    <td class="mono">{{ (l.remoteAddress || '—') }}:{{ l.remotePort || '—' }}</td>
                    <td class="mono">{{ l.localPort || '—' }}</td>
                    <td>{{ l.uptime || '—' }}</td>
                    <td class="mono">{{ l.octetsFromLine || '—' }}</td>
                    <td class="mono">{{ l.octetsFromNetwork || '—' }}</td>
                  </tr>
                  <tr v-if="!r.status.links || !r.status.links.length">
                    <td colspan="6" class="hint">当前没有建立中的连接</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="read-sect">
              <div class="read-sect-head">
                <span>串口健康（Line 1）</span>
                <span v-for="c in serialChips(r.status)" :key="c.text" class="badge" :class="c.cls">{{ c.text }}</span>
              </div>
              <div class="kv-grid">
                <div v-for="v in serialKv(r.status)" :key="v.key" class="kv">
                  <span>{{ v.key }}</span>
                  <code>{{ v.value || '—' }}</code>
                </div>
              </div>
            </div>

            <details v-if="r.config && r.config.groups && r.config.groups.length" class="read-more">
              <summary>配置核对：导入控制 / 接口 / 无线 / 打包与断开策略 / HTTP / NTP / MQTT（{{ r.config.groups.length }} 组）</summary>
              <div v-for="g in r.config.groups" :key="`${g.name}-${g.instance || ''}`" class="cfg-group">
                <div class="cfg-group-title">
                  {{ g.name }}<span v-if="g.instance" class="hint"> · {{ g.instance }}</span>
                </div>
                <div class="kv-grid">
                  <div v-for="v in g.values" :key="v.key" class="kv">
                    <span>{{ v.key }}</span>
                    <code>{{ v.value || '—' }}</code>
                  </div>
                </div>
              </div>
            </details>
          </template>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>隧道批量配置</h3>
        <span class="badge blue">已选 {{ selectedList.length }} 台</span>
        <span class="hint" style="margin-left: 8px">Line 1 固定为 Tunnel 协议，通信协议固定为 TCP</span>
      </div>
      <div class="card-body">
        <div class="mode-switch">
          <button type="button" class="mode-btn" :class="{ active: form.mode === 'client' }" @click="form.mode = 'client'">
            <b>客户端</b>
            <span>小车主动连接服务器（Tunnel Connect）</span>
          </button>
          <button type="button" class="mode-btn" :class="{ active: form.mode === 'server' }" @click="form.mode = 'server'">
            <b>服务端</b>
            <span>小车本地监听端口等待连接（Tunnel Accept）</span>
          </button>
          <button type="button" class="mode-btn" :class="{ active: form.mode === 'host' }" @click="form.mode = 'host'">
            <b>只改指定 Host</b>
            <span>仅替换所选 Host（1~4）的地址/端口，其它配置保持原样</span>
          </button>
        </div>

        <div v-if="form.mode === 'host'" class="host-pick">
          <span class="host-pick-label">目标 Host</span>
          <button
            v-for="n in 4"
            :key="n"
            type="button"
            class="host-pick-btn"
            :class="{ active: form.hostInstance === n }"
            @click="form.hostInstance = n"
          >Host {{ n }}</button>
          <span class="hint">只覆盖该 Host 的地址/端口/协议，其余 Host 与其它配置原样保留</span>
        </div>

        <div class="form-grid" style="margin-top: 14px">
          <template v-if="form.mode !== 'server'">
            <div class="fld span2">
              <label>{{ form.mode === 'host' ? `Host ${form.hostInstance} 地址` : '服务器地址' }}</label>
              <input
                v-model.trim="form.serverHost"
                :placeholder="form.mode === 'host' ? '例如 192.168.1.112' : '例如 192.168.1.100'"
              />
            </div>
            <div class="fld">
              <label>{{ form.mode === 'host' ? `Host ${form.hostInstance} 端口` : '服务器端口' }}</label>
              <input v-model.number="form.serverPort" type="number" min="1" max="65535" />
            </div>
          </template>
          <template v-else>
            <div class="fld">
              <label>本地监听端口</label>
              <input v-model.number="form.localPort" type="number" min="1" max="65535" />
            </div>
          </template>
        </div>

        <p class="hint-line">
          <template v-if="form.mode === 'host'">
            只下发 Tunnel Connect 的 Host {{ form.hostInstance }}（地址/端口/协议），其余 Host 与 Line、Tunnel Accept 等其它配置均不改动；写入后先回读 Host {{ form.hostInstance }}，再比对整份配置确认没有误改。下发使用「设置」页保存的 xPico 凭据。
          </template>
          <template v-else>
            客户端模式会自动关闭 Tunnel Accept；服务端模式会自动关闭 Tunnel Connect 并禁用多连接。下发使用「设置」页保存的 xPico 凭据，无需每次输入。
          </template>
        </p>

        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="configuring || !selectedList.length" @click="configure">
            {{ configuring ? '下发中…' : (form.mode === 'host' ? `只改 Host ${form.hostInstance}（${selectedList.length} 台）` : `下发配置（${selectedList.length} 台）`) }}
          </button>
          <span v-if="configuring" class="hint">正在逐台下发并回读校验，请勿关闭页面…</span>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>网络参数下发（试验机）</h3>
        <span class="badge warn">高风险</span>
        <span class="hint" style="margin-left: 8px">改 IP / 网关 / SSID 会让设备换地址甚至失联，只对试验机使用</span>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="fld">
            <label>接口</label>
            <select v-model="net.iface">
              <option value="wlan0">wlan0（无线）</option>
              <option value="eth0">eth0（有线）</option>
            </select>
          </div>
          <div class="fld">
            <label>DHCP Client</label>
            <select v-model="net.dhcp">
              <option value="">不修改</option>
              <option value="Disabled">Disabled（用静态地址）</option>
              <option value="Enabled">Enabled（动态获取）</option>
            </select>
          </div>
          <div class="fld">
            <label>IP 地址</label>
            <input v-model.trim="net.ip" placeholder="留空不修改，例如 192.168.1.188" />
          </div>
          <div class="fld" style="max-width: 130px">
            <label>前缀长度</label>
            <input v-model.number="net.prefix" type="number" min="1" max="32" />
          </div>
          <div class="fld">
            <label>默认网关</label>
            <input v-model.trim="net.gateway" placeholder="留空不修改，例如 192.168.1.1" />
          </div>
          <div class="fld">
            <label>SSID</label>
            <div class="ssid-row">
              <input
                v-model.trim="net.ssid"
                list="wifi-candidates"
                placeholder="留空不动无线；可扫描后选择或直接输入"
              />
              <button type="button" class="btn ghost small" :disabled="wifiScanning" @click="scanWifi">
                {{ wifiScanning ? '扫描中…' : '扫描无线' }}
              </button>
            </div>
            <datalist id="wifi-candidates">
              <option v-for="n in wifiNetworks" :key="n.ssid" :value="n.ssid">{{ wifiOptionLabel(n) }}</option>
            </datalist>
            <small class="wifi-hint" :class="{ 'tone-err': wifi.available === false }">{{ wifiHint }}</small>
          </div>
          <div class="fld">
            <label>WPA2 密码</label>
            <input v-model="net.passphrase" type="password" placeholder="至少 8 位；选中已有 SSID 时填新密码" />
          </div>
        </div>

        <p class="hint-line">
          只写 Interface {{ net.iface }} 与对应的 WLAN Profile，其余配置（隧道 Host、Line、Tunnel Accept 等）原样带回；写入后回读校验，并比对整份配置确认没有误改。改 IP 成功后设备会换地址，需要用新地址重新扫描。当前仅用于试验机 / 模拟器验证。
        </p>

        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="netRunning || !selectedList.length" @click="configureNetwork">
            {{ netRunning ? '下发中…' : `下发网络参数（${selectedList.length} 台）` }}
          </button>
          <span v-if="netRunning" class="hint">正在导出、写入、回读并比对，请勿关闭页面…</span>
        </div>
      </div>
    </div>
    <div v-if="results.length" class="card">
      <div class="card-head">
        <h3>配置结果</h3>
        <span class="badge ok">成功 {{ successCount }}</span>
        <span v-if="failCount" class="badge err">失败 {{ failCount }}</span>
      </div>
      <div class="card-body" style="padding: 0">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th style="width: 150px">IP 地址</th>
                <th style="width: 180px">MAC 地址</th>
                <th style="width: 90px">模式</th>
                <th style="width: 90px">结果</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in results" :key="r.ipAddress + '|' + i">
                <td class="mono">{{ r.ipAddress }}</td>
                <td class="mono">{{ r.macAddress || '—' }}</td>
                <td>
                  {{
                    r.mode === 'server' ? '服务端'
                      : r.mode === 'host' ? `Host ${r.hostInstance || 4}`
                      : r.mode === 'network' ? `网络 · ${r.interface || 'wlan0'}`
                      : '客户端'
                  }}
                </td>
                <td><span class="badge" :class="r.success ? 'ok' : 'err'">{{ r.success ? '成功' : '失败' }}</span></td>
                <td :class="{ 'tone-err': !r.success }">{{ r.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <SoftApBatchCard />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { get, post, fmtTimeShort } from '../api'
import { showToast } from '../store'
import SoftApBatchCard from '../components/SoftApBatchCard.vue'

const devices = ref([])
const warnings = ref([])
const scanning = ref(false)
const scanned = ref(false)
const configuring = ref(false)
const results = ref([])
const netRunning = ref(false)

const net = ref({
  iface: 'wlan0',
  dhcp: '',
  ip: '',
  prefix: 24,
  gateway: '',
  ssid: '',
  passphrase: ''
})

const wifiScanning = ref(false)
const wifi = ref({ available: null, message: '', interfaces: [], networks: [] })
const wifiNetworks = computed(() => wifi.value.networks || [])

const wifiHint = computed(() => {
  if (wifiScanning.value) return '正在扫描服务端本机的无线网卡…'
  if (wifi.value.available === null) {
    return '服务端有无线网卡时可扫描附近网络作为候选；不在列表里可直接手输。'
  }
  if (wifi.value.available === false) {
    return wifi.value.message || '服务端没有可用的无线网卡，请手动输入 SSID'
  }
  const names = (wifi.value.interfaces || []).join('、')
  return `${wifi.value.message}${names ? `（服务端无线：${names}）` : ''}；不在列表里可直接手输。`
})

function wifiOptionLabel(n) {
  if (n.saved) return '服务端本机已保存的配置'
  const parts = []
  if (n.authentication) parts.push(n.authentication)
  if (n.signal) parts.push(`${n.signal}%`)
  return parts.join(' · ')
}

async function scanWifi() {
  if (wifiScanning.value) return
  wifiScanning.value = true
  try {
    const res = await get('/api/system/wifi')
    wifi.value = res || { available: false, message: '扫描失败', interfaces: [], networks: [] }
    const count = (wifi.value.networks || []).length
    const savedOnly = count > 0 && (wifi.value.networks || []).every(n => n.saved)
    if (wifi.value.available && count > 0) {
      showToast(savedOnly ? `扫不到附近网络，已列出服务端保存的 ${count} 个无线配置` : `扫描到 ${count} 个无线网络`, 3600)
    } else {
      showToast(wifi.value.message || '服务端没有可用的无线网卡，请手动输入 SSID', 4600)
    }
  } catch (e) {
    wifi.value = { available: false, message: '扫描失败：' + e.message, interfaces: [], networks: [] }
    showToast('扫描无线失败：' + e.message, 4200)
  } finally {
    wifiScanning.value = false
  }
}

const form = ref({
  mode: 'client',
  hostInstance: 4,
  serverHost: '',
  serverPort: 30000,
  localPort: 20001
})

const access = ref({ username: 'admin', password: 'PASSWORD' })

const maskedPassword = computed(() => '•'.repeat(Math.min((access.value.password || '').length, 12)))
const selectedList = computed(() => devices.value.filter(d => d.checked))
const allChecked = computed(() => devices.value.length > 0 && selectedList.value.length === devices.value.length)
const successCount = computed(() => results.value.filter(r => r.success).length)
const failCount = computed(() => results.value.length - successCount.value)

function toggleAll(checked) {
  for (const d of devices.value) d.checked = checked
}

async function loadAccess() {
  try {
    const cfg = await get('/api/service/config')
    const saved = cfg?.xpico || {}
    access.value = {
      username: saved.username || 'admin',
      password: saved.password ?? 'PASSWORD'
    }
  } catch {
    // 读取失败时保留出厂默认，配置下发仍可由后端凭据兜底
  }
}

function managerUrl(d) {
  return `http://${d.ipAddress}/`
}

function loginUrl(d) {
  const user = encodeURIComponent(access.value.username || 'admin')
  const pass = encodeURIComponent(access.value.password || '')
  return `http://${user}:${pass}@${d.ipAddress}/`
}

function openWithLogin(d) {
  const win = window.open(loginUrl(d), '_blank', 'noopener')
  if (!win) {
    showToast('浏览器拦截了弹出窗口，请允许本页面弹窗后重试', 4200)
    return
  }
  showToast('已带系统凭据打开管理后台；若浏览器仍弹出登录框，请直接粘贴已保存的账号密码', 4800)
}

async function copyCredentials() {
  const text = `用户名：${access.value.username}\n密码：${access.value.password}`
  try {
    await navigator.clipboard.writeText(text)
    showToast('已复制管理后台账号密码')
  } catch {
    showToast('复制失败，请在「设置」页查看或重新保存凭据')
  }
}

async function scan() {
  if (scanning.value) return
  scanning.value = true
  try {
    const res = await post('/api/xpico/scan', {})
    devices.value = (res.devices || []).map(d => ({ ...d, checked: false }))
    warnings.value = res.warnings || []
    scanned.value = true
    showToast(devices.value.length ? `发现 ${devices.value.length} 台 xPico 模块` : '未发现 xPico 模块')
  } catch (e) {
    scanned.value = true
    showToast('扫描失败：' + e.message)
  } finally {
    scanning.value = false
  }
}

const reading = ref(false)
const readResults = ref([])

async function readSelected() {
  if (reading.value) return
  const targets = selectedList.value
  if (!targets.length) { showToast('请先勾选要读取的设备'); return }
  reading.value = true
  try {
    const res = await post('/api/xpico/read', {
      devices: targets.map(d => ({ ipAddress: d.ipAddress, macAddress: d.macAddress }))
    })
    readResults.value = res.results || []
    const ok = readResults.value.filter(r => r.success).length
    showToast(`已读取 ${ok} 台设备当前配置`, 3600)
  } catch (e) {
    showToast('读取失败：' + e.message, 4200)
  } finally {
    reading.value = false
  }
}

function lineText(c) {
  return [
    c.lineProtocol && `协议 ${c.lineProtocol}`,
    c.lineState && `状态 ${c.lineState}`,
    c.lineBaudRate && `${c.lineBaudRate} bps`
  ].filter(Boolean).join(' · ') || '—'
}

function connectText(c) {
  return [
    c.connectMode && `Mode ${c.connectMode}`,
    c.connectConnections && `Connections ${c.connectConnections}`
  ].filter(Boolean).join(' · ') || '—'
}

function acceptText(c) {
  return [
    c.acceptMode && `Mode ${c.acceptMode}`,
    c.acceptLocalPort && `端口 ${c.acceptLocalPort}`,
    c.acceptProtocol,
    c.acceptMultipleConnections && `多连接 ${c.acceptMultipleConnections}`
  ].filter(Boolean).join(' · ') || '—'
}

function extraHostValues(h) {
  const skip = new Set(['address', 'port', 'protocol'])
  return (h.values || [])
    .filter(v => v.key && !skip.has(v.key.toLowerCase()) && (v.value || '').trim())
    .map(v => `${v.key} ${v.value}`)
    .join(' · ')
}

// —— 读取结果里的状态组（导出 status 的原样快照） ——
function stGroup(s, name, instance) {
  if (!s || !Array.isArray(s.groups)) return []
  const hit = s.groups.find(g => g.name === name && (instance === undefined || (g.instance || '') === instance))
  return hit ? (hit.values || []) : []
}

function stPick(s, name, instance, key) {
  if (!s) return ''
  const target = String(key).toLowerCase()
  const hit = stGroup(s, name, instance).find(v => String(v.key).toLowerCase() === target)
  return hit ? hit.value : ''
}

function numOf(text) {
  const n = Number(String(text || '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

function badgeForState(v) {
  const t = String(v || '').toLowerCase()
  if (!t) return 'muted'
  if (t.includes('active') || t.includes('waiting') || t.includes('connected')) return 'ok'
  if (t.includes('disabled') || t.includes('idle') || t.includes('stopped')) return 'muted'
  return 'warn'
}

function healthChips(s) {
  const chips = []
  const perm = String(s.permanentConfig || '').toLowerCase()
  if (perm) chips.push({ text: perm === 'saved' ? '配置已保存' : `配置未保存（${s.permanentConfig}）`, cls: perm === 'saved' ? 'ok' : 'err' })

  const clock = s.clockTime || ''
  if (clock) {
    const year = Number((String(clock).match(/(\d{4})/) || [])[1] || 0)
    chips.push({ text: `时钟 ${clock}`, cls: year && year < 2020 ? 'err' : '' })
  }

  const ntp = s.ntpLastUpdate || ''
  if (ntp) chips.push({ text: /never/i.test(ntp) ? 'NTP 未同步' : `NTP 同步于 ${ntp}`, cls: /never/i.test(ntp) ? 'warn' : 'ok' })

  const logins = s.loginFailures
  if (logins !== undefined && logins !== null && logins !== '') {
    chips.push({ text: `登录失败 ${logins} 次`, cls: String(logins) === '0' ? '' : 'err' })
  }

  if (s.uptime) chips.push({ text: `运行 ${s.uptime}`, cls: '' })
  return chips
}

const DEVICE_SKIP = new Set(['mac address', 'configuration version'])

function deviceKv(s) {
  return stGroup(s, 'Device', '').filter(v => !DEVICE_SKIP.has(String(v.key).toLowerCase()))
}

function networkKv(s) {
  const wlan = (key) => stPick(s, 'WLAN', 'wlan0', key)
  const iface = (key) => stPick(s, 'Interface', 'wlan0', key)
  const cnt = (key) => stPick(s, 'Interface Counters', 'wlan0', key)
  const enc = [wlan('Security Suite'), wlan('Encryption'), wlan('Authentication')].filter(Boolean).join(' / ')

  return [
    { key: 'SSID', value: wlan('SSID') },
    { key: '信号 / 信噪比', value: [wlan('RSSI'), wlan('SNR')].filter(Boolean).join(' · ') },
    { key: '频段 / 信道 / 速率', value: [wlan('Band'), wlan('Channel'), wlan('Current TX Rate')].filter(Boolean).join(' · ') },
    { key: '加密方式', value: enc },
    { key: 'IP / 掩码', value: iface('Current.IP Address') },
    { key: '默认网关 / DNS', value: [iface('Current.Default Gateway'), iface('Current.Primary DNS')].filter(Boolean).join(' · ') },
    { key: 'MTU / MSS', value: [iface('Current.MTU'), iface('Current.MSS')].filter(Boolean).join(' · ') },
    { key: '以太网（eth0）', value: stPick(s, 'Interface', 'eth0', 'Status') },
    { key: '无线收发字节', value: [cnt('Receive.Bytes'), cnt('Transmit.Bytes')].filter(Boolean).join(' / ') },
    { key: '接收错误 / 缓冲溢出', value: [cnt('Receive.Errors'), cnt('Receive.Out-of-buffer Errors')].filter(Boolean).join(' / ') }
  ]
}

function networkChips(s) {
  const chips = []
  const state = stPick(s, 'WLAN', 'wlan0', 'Connection State')
  if (state) chips.push({ text: `无线 ${state}`, cls: /connected/i.test(state) ? 'ok' : 'err' })

  const rssi = numOf(stPick(s, 'WLAN', 'wlan0', 'RSSI'))
  if (rssi !== null) {
    chips.push({ text: `RSSI ${rssi} dBm`, cls: rssi <= -80 ? 'err' : rssi <= -70 ? 'warn' : 'ok' })
  }

  const oob = numOf(stPick(s, 'Interface Counters', 'wlan0', 'Receive.Out-of-buffer Errors'))
  if (oob !== null && oob > 0) chips.push({ text: `接收缓冲溢出 ${oob} 次`, cls: 'warn' })

  const eth = stPick(s, 'Interface', 'eth0', 'Status')
  if (eth) chips.push({ text: `以太网 ${eth}`, cls: /link up/i.test(eth) ? 'ok' : 'muted' })
  return chips
}

function serialKv(s) {
  const pick = (key) => stPick(s, 'Line', '1', key)
  return [
    { key: '配置波特率', value: pick('Settings.Baud Rate') },
    { key: '实测波特率 / 误差', value: [pick('Actual Baud'), pick('Baud Error')].filter(Boolean).join(' · ') },
    { key: '帧格式 / 流控', value: [pick('Settings.Data Bits') && `${pick('Settings.Data Bits')} 位`, pick('Settings.Parity'), pick('Settings.Stop Bits') && `${pick('Settings.Stop Bits')} 停止位`, pick('Settings.Flow Control')].filter(Boolean).join(' · ') },
    { key: '接收 / 发送字节', value: [pick('Receiver.Bytes'), pick('Transmitter.Bytes')].filter(Boolean).join(' / ') },
    { key: '接收队列 / 溢出', value: [pick('Receiver.Queued Bytes'), pick('Receiver.Overrun Errors')].filter(Boolean).join(' / ') },
    { key: '奇偶 / 帧 / 断帧错误', value: [pick('Receiver.Parity Errors'), pick('Receiver.Framing Errors'), pick('Receiver.Breaks')].filter(Boolean).join(' / ') },
    { key: 'DTR / DSR / CTS', value: [pick('Signals.DTR Output'), pick('Signals.DSR Input'), pick('Signals.CTS Input')].filter(Boolean).join(' · ') }
  ]
}

function serialChips(s) {
  const chips = []
  const protocol = stPick(s, 'Line', '1', 'Settings.Protocol')
  const state = stPick(s, 'Line', '1', 'Settings.State')
  if (protocol || state) chips.push({ text: `${protocol || '协议 ?'} · ${state || '状态 ?'}`, cls: /tunnel/i.test(protocol) && /enabled/i.test(state) ? 'ok' : 'warn' })

  const errors = ['Receiver.Parity Errors', 'Receiver.Framing Errors', 'Receiver.Overrun Errors', 'Receiver.Breaks']
    .map(k => numOf(stPick(s, 'Line', '1', k)) || 0)
    .reduce((a, b) => a + b, 0)
  chips.push(errors > 0 ? { text: `串口错误 ${errors}`, cls: 'err' } : { text: '串口无错误', cls: 'ok' })

  const baudErr = numOf(stPick(s, 'Line', '1', 'Baud Error'))
  if (baudErr !== null) chips.push({ text: `波特率偏差 ${baudErr}%`, cls: Math.abs(baudErr) > 1 ? 'warn' : '' })

  const queued = numOf(stPick(s, 'Line', '1', 'Receiver.Queued Bytes'))
  if (queued !== null && queued > 0) chips.push({ text: `接收队列积压 ${queued} B`, cls: 'warn' })
  return chips
}

function validPort(v) {
  return Number.isInteger(v) && v >= 1 && v <= 65535
}

async function configure() {
  if (configuring.value) return
  const targets = selectedList.value
  if (!targets.length) { showToast('请先勾选要配置的设备'); return }

  const f = form.value
  if (f.mode === 'server') {
    if (!validPort(f.localPort)) { showToast('本地监听端口范围应为 1~65535'); return }
  } else {
    if (Number(f.hostInstance) < 1 || Number(f.hostInstance) > 4) { showToast('目标 Host 只能是 1~4'); return }
    if (!f.serverHost.trim()) { showToast(f.mode === 'host' ? `请填写 Host ${f.hostInstance} 地址` : '请填写服务器地址'); return }
    if (!validPort(f.serverPort)) {
      showToast((f.mode === 'host' ? `Host ${f.hostInstance} 端口` : '服务器端口') + '范围应为 1~65535'); return
    }
  }
  configuring.value = true
  try {
    const payload = {
      devices: targets.map(d => ({ ipAddress: d.ipAddress, macAddress: d.macAddress }))
    }
    if (f.mode === 'host') {
      payload.hostInstance = Number(f.hostInstance)
      payload.address = f.serverHost.trim()
      payload.port = f.serverPort
      payload.protocol = 'TCP'
    } else {
      payload.mode = f.mode
      payload.serverHost = f.mode === 'client' ? f.serverHost.trim() : undefined
      payload.serverPort = f.mode === 'client' ? f.serverPort : undefined
      payload.localPort = f.mode === 'server' ? f.localPort : undefined
    }
    const res = await post(f.mode === 'host' ? '/api/xpico/configure-host' : '/api/xpico/configure', payload)
    results.value = res.results || []
    const ok = results.value.filter(r => r.success).length
    const fail = results.value.length - ok
    showToast(fail ? `配置完成：成功 ${ok} 台，失败 ${fail} 台` : `全部 ${ok} 台配置成功`, 4200)
  } catch (e) {
    showToast('配置失败：' + e.message, 4200)
  } finally {
    configuring.value = false
  }
}

function isIPv4(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v)
  return !!m && m.slice(1).every(x => Number(x) <= 255)
}

async function configureNetwork() {
  if (netRunning.value) return
  const targets = selectedList.value
  if (!targets.length) { showToast('请先勾选要配置的设备'); return }

  const n = net.value
  const ip = (n.ip || '').trim()
  const gateway = (n.gateway || '').trim()
  const ssid = (n.ssid || '').trim()
  const passphrase = n.passphrase || ''
  const prefix = Number(n.prefix) || 24

  if (!n.dhcp && !ip && !gateway && !ssid) {
    showToast('请至少填写 DHCP、IP、默认网关或 SSID 中的一项'); return
  }
  if (ip && !isIPv4(ip)) { showToast('IP 地址格式不正确，例如 192.168.1.188'); return }
  if (prefix < 1 || prefix > 32) { showToast('前缀长度应为 1~32'); return }
  if (gateway && !isIPv4(gateway)) { showToast('默认网关格式不正确，例如 192.168.1.1'); return }
  if (ssid && ssid.length > 32) { showToast('SSID 不能超过 32 个字符'); return }
  if (passphrase && !ssid) { showToast('填写无线密码时要同时填写 SSID'); return }
  if (passphrase && passphrase.length < 8) { showToast('WPA2 密码至少 8 个字符'); return }

  const lines = [`接口 ${n.iface}`]
  if (n.dhcp) lines.push(`DHCP Client ${n.dhcp}`)
  if (ip) lines.push(`IP ${ip}/${prefix}`)
  if (gateway) lines.push(`默认网关 ${gateway}`)
  if (ssid) lines.push(`SSID ${ssid}${passphrase ? '（含新密码）' : '（只切换 SSID）'}`)
  if (!confirm(`将对 ${targets.length} 台设备下发网络参数：\n\n${lines.join('\n')}\n\n改 IP / SSID 后设备可能换地址或掉线，需要用新地址重新扫描。确认继续？`)) return

  netRunning.value = true
  try {
    const res = await post('/api/xpico/configure-network', {
      devices: targets.map(d => ({ ipAddress: d.ipAddress, macAddress: d.macAddress })),
      interface: n.iface,
      dhcpClient: n.dhcp || undefined,
      ipAddress: ip || undefined,
      prefixLength: ip ? prefix : undefined,
      defaultGateway: gateway || undefined,
      ssid: ssid || undefined,
      passphrase: passphrase || undefined
    })
    results.value = res.results || []
    const ok = results.value.filter(r => r.success).length
    const fail = results.value.length - ok
    showToast(fail ? `网络参数：成功 ${ok} 台，失败 ${fail} 台` : `网络参数已下发：${ok} 台`, 4600)
  } catch (e) {
    showToast('下发失败：' + e.message, 4200)
  } finally {
    netRunning.value = false
  }
}

onMounted(loadAccess)
</script>

<style scoped>
.xp-check {
  width: 15px;
  height: 15px;
  padding: 0;
  margin: 0;
  accent-color: var(--accent-solid);
  cursor: pointer;
  vertical-align: middle;
}
.xp-table tbody tr { cursor: pointer; }
.xp-table tbody tr.selected { background: var(--accent-soft); }
.mode-switch {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
  max-width: 1040px;
}
.host-pick {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  max-width: 1040px;
}
.host-pick-label {
  font-size: 12px;
  color: var(--muted);
}
.host-pick-btn {
  padding: 4px 12px;
  border: 1px dashed var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.host-pick-btn:hover {
  border-color: var(--accent-border);
  color: var(--text);
}
.host-pick-btn.active {
  border-style: solid;
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.mode-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-subtle);
  color: var(--text-2);
  text-align: left;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}
.mode-btn b { font-size: 13px; font-weight: 600; color: var(--text); }
.mode-btn span { font-size: 11.5px; color: var(--muted); line-height: 1.45; }
.mode-btn:hover { border-color: var(--line-strong); }
.mode-btn.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}
.mode-btn.active b { color: var(--accent-text); }

.xp-link {
  color: var(--accent-text);
  text-decoration: none;
  border-bottom: 1px dashed transparent;
}
.xp-link:hover { border-bottom-color: var(--accent-border); }
.xp-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}
.xp-login {
  padding: 2px 9px;
  font-size: 11.5px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--bg-subtle);
  color: var(--text-2);
  cursor: pointer;
}
.xp-login:hover { border-color: var(--accent-border); color: var(--accent-text); background: var(--accent-soft); }
.link-btn {
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent-text);
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.read-block {
  padding: 12px 0 0;
  border-top: 1px dashed var(--line);
}
.read-block:first-child { padding-top: 0; border-top: 0; }
.read-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 10px;
}
.read-head b { font-size: 13.5px; }
.read-msg { margin-left: auto; }
.read-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 8px 18px;
  margin-bottom: 10px;
}
.read-grid > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.read-grid span { font-size: 11.5px; color: var(--muted); }
.read-grid code {
  font-size: 12px;
  color: var(--text-2);
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 4px 8px;
  word-break: break-all;
}
.read-table { margin-top: 2px; }
.read-table th { font-size: 11.5px; color: var(--muted); font-weight: 500; }
.read-table td { font-size: 12px; }

.read-sect {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}
.read-sect-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}
.read-sect-head > span:first-child {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}
.kv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 6px 14px;
}
.kv {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
}
.kv > span { color: var(--muted); flex: 0 0 auto; }
.kv code {
  font-size: 11.5px;
  color: var(--text-2);
  background: transparent;
  border: 0;
  padding: 0;
  word-break: break-all;
}
.read-more { margin-top: 12px; }
.read-more summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--muted);
}
.cfg-group { margin-top: 10px; }
.cfg-group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 4px;
}
.ssid-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.ssid-row input { flex: 1 1 auto; min-width: 0; }
.ssid-row .btn { flex: 0 0 auto; }
.wifi-hint {
  display: block;
  margin-top: 4px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--muted);
}
</style>
