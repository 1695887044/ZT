<template>
  <div v-if="cfg" class="view-stack service-view">
    <div v-if="restartRequired" class="banner restart-notice" role="status">
      <span>监听设置已保存，重启前仍使用原地址和端口。<template v-if="!store.status?.isWindowsService">请在部署电脑按 Ctrl+C 停止程序，再运行 start.bat 并刷新页面。</template></span>
      <button v-if="store.status?.isWindowsService" class="btn small" :disabled="restarting" @click="restartService">{{ restarting ? '重启中…' : '立即重启服务' }}</button>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>基本设置</h3>
        <span class="spacer"></span>
        <button v-if="store.status?.isWindowsService" class="btn" :disabled="restarting" @click="restartService">{{ restarting ? '重启中…' : '重启服务' }}</button>
        <button class="btn primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存配置' }}</button>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="fld span2">
            <label>Windows 服务名称（sc 注册用，修改后需重新安装服务）</label>
            <input v-model="cfg.serviceName" />
          </div>
          <div class="fld">
            <label>全局设备识别方式</label>
            <select v-model="cfg.identityMode">
              <option value="field">优先按协议字段（小车ID），失败退回 IP</option>
              <option value="ip">始终按远端 IP</option>
            </select>
          </div>
          <div class="fld">
            <label>默认协议方案（未单独绑定的设备使用）</label>
            <select v-model="cfg.defaultProtocolId">
              <option v-for="p in protocols" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
        </div>
        <p class="hint-line">
          运行时目录 <code>{{ store.status?.home || '—' }}</code>，配置保存在 <code>config/</code>，原始报文在 <code>data/raw/</code>，历史帧在 <code>data/frames.db</code>，日志在 <code>logs/</code>。
        </p>
      </div>
    </div>

    <WebAccessCard v-model="cfg.web" :runtime="store.status?.web" :saved="savedWeb" :interfaces="networkInterfaces"
      :network-state="networkState" :saving="saving" @refresh="refreshInterfaces" />

    <div v-if="store.status?.plc" class="card">
      <div class="card-head">
        <h3>PLC 只读采集</h3>
        <span class="spacer"></span>
        <span class="badge" :class="store.status.plc.configError ? 'err' : store.status.plc.enabled ? 'blue' : 'muted'">
          {{ store.status.plc.configError ? '配置错误' : store.status.plc.enabled ? store.status.plc.online + ' / ' + store.status.plc.count + ' 数据正常' : '未启用' }}
        </span>
      </div>
      <div class="card-body">
        <b>{{ store.status.plc.protocols.map(p => p.displayName).join(' · ') }}</b>
        <p v-if="store.status.plc.configError" class="hint-line">{{ store.status.plc.configError }}</p>
        <p class="hint-line">在「通讯配置」中维护连接与变量，预览合并读取计划。保存后手动应用，再到「设备监控」按变量名绑定 3D 遥测字段。</p>
        <button class="btn small" @click="$emit('navigate', 'plc')">通讯配置与变量管理</button>
      </div>
    </div>

    <details class="card service-disclosure">
      <summary class="card-head">
        <div class="head-title">
          <h3>3D 遥测字段映射</h3>
          <span class="hint">全局默认 · 设备绑定弹窗可为单台设备覆盖</span>
        </div>
        <span class="spacer"></span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="disclosure-actions"><button class="btn small ghost" @click="resetTelemetry">恢复默认字段名</button></div>
        <div class="form-grid">
          <div v-for="f in TELEMETRY_FIELDS" :key="f.key" class="fld span2">
            <label>{{ f.label }}</label>
            <input v-model="cfg.telemetry[f.key]" :placeholder="TELEMETRY_DEFAULTS[f.key]" />
            <span class="fld-hint">{{ f.desc }}</span>
          </div>
        </div>
        <p class="hint-line">3D 车体与实时遥测卡片会按字段名从解析结果中取值；默认值对应内置默认协议的字段名。保存后对后续推送立即生效。</p>
      </div>
    </details>

    <div class="card">
        <div class="card-head">
          <h3>小车服务器配置</h3>
          <span class="badge" :class="store.status?.tcp?.listening ? 'ok' : 'err'" style="margin-left: auto">{{ store.status?.tcp?.listening ? 'RUNNING' : 'STOPPED' }}</span>
        </div>
        <div class="card-body">
          <div class="form-grid tcp-grid">
            <div class="fld">
              <label>监听地址</label>
              <ListenAddressPicker v-model="cfg.tcp.listenAddress" :interfaces="networkInterfaces" />
            </div>
            <div class="fld">
              <label>监听端口</label>
              <input v-model.number="cfg.tcp.port" type="number" min="1" max="65535" />
            </div>
          </div>
          <p class="hint-line">这里配置的是本采集服务监听的“小车服务器 IP / 端口”，也就是小车通信配置里要填写的服务器地址和端口；<code>0.0.0.0</code> 表示监听本机所有网卡，小车端请填写本机实际局域网 IP 加此端口。下拉可直接选择本机网卡地址，选“自定义地址…”可手动输入其他 IP。</p>
          <p class="hint-line">当前运行监听：<code>{{ store.status?.tcp?.runtimeAddress }}:{{ store.status?.tcp?.runtimePort }}</code>；修改地址或端口需重启服务。端口被占用时不会自动改用其他端口。</p>
          <p class="hint-line">在线判定：TCP 连接保持即为在线，连接断开即离线；未被控时不回传报文不会判离线。</p>
        </div>
    </div>

    <details class="card service-disclosure">
      <summary class="card-head">
        <h3>原始报文落盘策略</h3>
        <span class="hint disclosure-summary-note">每行仅记录 [时间戳] + 原始 HEX</span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="form-grid">
          <div class="fld">
            <label>落盘根目录（相对程序目录，自动追加 /raw）</label>
            <input v-model="cfg.storage.rootDir" placeholder="data" />
          </div>
          <label class="switch">
            <input type="checkbox" v-model="cfg.storage.segmentByHour" />
            <span class="track"></span>
            <span>按小时分段（关闭则按天分段）</span>
          </label>
          <div class="fld">
            <label>保留时长（天，支持小数如 0.5 = 12 小时）</label>
            <input v-model.number="cfg.storage.retentionDays" type="number" step="0.5" min="0.1" />
          </div>
          <div class="fld">
            <label>单文件大小上限（MB），超限滚动新文件</label>
            <input v-model.number="cfg.storage.maxFileSizeMB" type="number" step="1" min="1" />
          </div>
          <div class="fld span2">
            <label>每设备存储容量上限（MB），超限从最旧文件开始覆盖删除；0 = 不限制</label>
            <input v-model.number="cfg.storage.maxStorageMBPerDevice" type="number" step="1" min="0" />
          </div>
        </div>
        <p class="hint-line">
          文件名格式 <code>{设备标识}_{yyyyMMdd}_{HH}.log</code>，达到大小上限时依次滚动为 <code>_1.log</code>、<code>_2.log</code>…；超过保留时长或容量上限时自动删除 / 覆盖最旧文件（正在写入的当前文件不会被删除）。
        </p>
      </div>
    </details>

    <details class="card service-disclosure">
      <summary class="card-head">
        <h3>SQLite 最近帧历史</h3>
        <span class="hint disclosure-summary-note">控制台回看用的最近帧缓存</span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="form-grid">
          <label class="switch">
            <input type="checkbox" v-model="cfg.history.enabled" />
            <span class="track"></span>
            <span>保存最近帧历史到 SQLite</span>
          </label>
          <div class="fld">
            <label>每设备最多保留条数</label>
            <input v-model.number="cfg.history.maxFramesPerDevice" type="number" min="1" />
          </div>
          <div class="fld">
            <label>最多保留天数（支持小数）</label>
            <input v-model.number="cfg.history.maxDays" type="number" step="0.5" min="0.5" />
          </div>
        </div>
        <p class="hint-line">条数与天数双限制，哪个先达到就清理更早的记录；保存后对后续新帧立即生效。</p>
      </div>
    </details>

    <details class="card service-disclosure">
      <summary class="card-head">
        <h3>xPico 模块管理后台</h3>
        <span class="hint disclosure-summary-note">扫描、批量配置与「一键登录」共用这份凭据</span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="form-grid">
          <div class="fld">
            <label>后台用户名</label>
            <input v-model.trim="cfg.xpico.username" autocomplete="off" />
          </div>
          <div class="fld">
            <label>后台密码</label>
            <input v-model="cfg.xpico.password" type="password" autocomplete="new-password" />
          </div>
        </div>
        <p class="hint-line">
          xPico 240 出厂默认 <code>admin</code> / <code>PASSWORD</code>；改过设备密码后在这里同步一份，xPico 页面的「管理后台」「一键登录」和批量配置都会使用它。
        </p>
      </div>
    </details>

    <details class="card service-disclosure" v-if="store.status">
      <summary class="card-head">
        <h3>运行信息</h3>
        <span class="badge" :class="store.status.isWindowsService ? 'blue' : 'warn'" style="margin-left: auto">{{ store.status.isWindowsService ? 'WINDOWS SERVICE' : 'CONSOLE DEBUG' }}</span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="info-grid">
          <div class="info-item"><span class="k">运行模式</span><span class="v">{{ store.status.isWindowsService ? 'Windows 服务 · ' + store.status.serviceName : '控制台调试模式' }}</span></div>
          <div class="info-item"><span class="k">主机 / 版本</span><span class="v">{{ store.status.machineName }} · v{{ store.status.version }}</span></div>
          <div class="info-item"><span class="k">启动时间</span><span class="v">{{ fmtTime(store.status.startedAt) }}</span></div>
          <div class="info-item"><span class="k">已运行</span><span class="v">{{ fmtDuration(store.status.uptimeSeconds) }}</span></div>
          <div class="info-item">
            <span class="k">TCP 监听</span>
            <span class="v" :style="{ color: store.status.tcp.listening ? 'var(--ok)' : 'var(--err)' }">{{ store.status.tcp.listening ? '正常' : '失败' }} {{ store.status.tcp.error || '' }}</span>
          </div>
          <div class="info-item"><span class="k">在线 / 推送</span><span class="v">{{ store.status.onlineCount }} / {{ store.status.deviceCount }} 设备 · {{ store.status.wsClients }} 连接</span></div>
        </div>
      </div>
    </details>

    <details class="card service-disclosure" v-if="resourceSnapshot">
      <summary class="card-head">
        <div class="head-title">
          <h3>系统资源</h3>
          <span class="hint">随服务状态每 5 秒刷新</span>
        </div>
        <span class="badge blue disclosure-readonly">只读</span>
        <span class="disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="card-body">
        <div class="info-grid resource-grid">
          <div class="info-item"><span class="k">服务进程内存</span><span class="v">{{ fmtBytes(resourceSnapshot.process.workingSetBytes) }}</span></div>
          <div class="info-item"><span class="k">进程私有内存</span><span class="v">{{ fmtBytes(resourceSnapshot.process.privateMemoryBytes) }}</span></div>
          <div class="info-item"><span class="k">托管堆 / GC 堆</span><span class="v">{{ fmtBytes(resourceSnapshot.process.managedBytes) }} / {{ fmtBytes(resourceSnapshot.process.gcHeapBytes) }}</span></div>
          <div class="info-item"><span class="k">服务进程 CPU</span><span class="v">{{ resourceSnapshot.process.cpuPercent.toFixed(1) }}%</span></div>
          <div class="info-item"><span class="k">主机内存</span><span class="v">{{ fmtBytes(resourceSnapshot.host.usedMemoryBytes) }} / {{ fmtBytes(resourceSnapshot.host.totalMemoryBytes) }}</span></div>
          <div class="info-item"><span class="k">主机可用内存</span><span class="v">{{ fmtBytes(resourceSnapshot.host.availableMemoryBytes) }} · {{ resourceSnapshot.host.memorySource }}</span></div>
          <div class="info-item"><span class="k">CPU 核心 / 线程</span><span class="v">{{ resourceSnapshot.host.processorCount }} 核 · {{ resourceSnapshot.process.threadCount }} 线程</span></div>
          <div class="info-item"><span class="k">进程 ID / 句柄</span><span class="v">{{ resourceSnapshot.runtime.processId }} / {{ resourceSnapshot.process.handleCount ?? '—' }}</span></div>
          <div class="info-item"><span class="k">运行时</span><span class="v">{{ resourceSnapshot.runtime.framework }} · {{ resourceSnapshot.runtime.architecture }}</span></div>
          <div class="info-item"><span class="k">系统</span><span class="v">{{ resourceSnapshot.runtime.osDescription }}</span></div>
          <div v-if="diskSnapshot" class="info-item"><span class="k">程序所在磁盘</span><span class="v">{{ diskSnapshot.root }} · 已用 {{ fmtBytes(diskSnapshot.usedBytes) }}</span></div>
          <div v-if="diskSnapshot" class="info-item"><span class="k">磁盘可用 / 总量</span><span class="v">{{ fmtBytes(diskSnapshot.availableBytes) }} / {{ fmtBytes(diskSnapshot.totalBytes) }}</span></div>
        </div>
      </div>
    </details>
  </div>
  <div v-else class="card"><div class="empty">正在加载服务配置…</div></div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import WebAccessCard from '../components/WebAccessCard.vue'
import ListenAddressPicker from '../components/ListenAddressPicker.vue'
import { get, put, post, fmtTime, fmtDuration, fmtBytes } from '../api'
import { store, showToast } from '../store'

const cfg = ref(null)
const networkInterfaces = ref([])
const networkState = ref('loading')
const savedWeb = ref(null)
const protocols = ref([])
const saving = ref(false)
const restarting = ref(false)
const restartRequired = ref(false)
watch(() => store.status, s => { if (s) restartRequired.value = s.restartRequired })
const resourceSnapshot = computed(() => store.status?.resources?.snapshot || null)
const diskSnapshot = computed(() => store.status?.resources?.disk || null)
const TELEMETRY_DEFAULTS = {
  statusField: '小车状态',
  directionField: '运动方向',
  currentRfidField: '当前RFID',
  targetRfidField: '目的地RFID',
  speedField: '速度',
  warningField: '小车警告',
  errorField: '小车报错',
  taskStatusField: '任务执行状态'
}
const TELEMETRY_FIELDS = [
  { key: 'statusField', label: '小车状态字段', desc: '位域字段：运行中 / 暂停 / 到达 / 丢失位置等状态位' },
  { key: 'directionField', label: '运动方向字段', desc: '枚举字段：0=停止，1=正向，2=反向' },
  { key: 'currentRfidField', label: '当前 RFID 字段', desc: '小车当前所在站点 / RFID' },
  { key: 'targetRfidField', label: '目的地 RFID 字段', desc: '任务目的地 RFID' },
  { key: 'speedField', label: '速度字段', desc: '上行帧速度值，用于驱动车轮滚动与遥测显示' },
  { key: 'warningField', label: '告警字段', desc: '位域 / 数值字段，非 0 视为告警' },
  { key: 'errorField', label: '报错字段', desc: '位域 / 数值字段，非 0 视为故障' },
  { key: 'taskStatusField', label: '任务执行状态字段', desc: '任务状态枚举或数值' }
]

function resetTelemetry() {
  if (!cfg.value) return
  cfg.value.telemetry = { ...TELEMETRY_DEFAULTS }
}

async function refreshInterfaces() {
  networkState.value = 'loading'
  try {
    networkInterfaces.value = await get('/api/system/network-interfaces')
    networkState.value = 'ready'
  } catch {
    networkInterfaces.value = []
    networkState.value = 'error'
  }
}

async function load() {
  try {
    const [c, doc] = await Promise.all([get('/api/service/config'), get('/api/protocols')])
    if (!c.telemetry) c.telemetry = { ...TELEMETRY_DEFAULTS }
    else c.telemetry = { ...TELEMETRY_DEFAULTS, ...c.telemetry }
    if (!c.xpico) c.xpico = { username: 'admin', password: 'PASSWORD' }
    savedWeb.value = { ...c.web }
    cfg.value = c
    protocols.value = doc.profiles || []
    restartRequired.value = !!store.status?.restartRequired
    await refreshInterfaces()
  } catch (e) {
    showToast('加载服务配置失败：' + e.message)
  }
}

async function save() {
  if (!cfg.value) return
  const { port, allowLan, listenAddress } = cfg.value.web
  if (!Number.isInteger(port) || port < 1 || port > 65535) return showToast('Web 端口应为 1 到 65535 的整数')
  if (port === cfg.value.tcp.port) return showToast('请为 Web 和小车 TCP 选择不同端口')
  if (allowLan && !savedWeb.value.allowLan && !confirm('开启后，内网设备无需登录就能查看数据和修改配置。请确认当前连接的网络均可信。保存并重启后生效，继续吗？')) return
  if (!allowLan && listenAddress !== savedWeb.value.listenAddress && ['0.0.0.0', '::', '[::]', '*', '+'].includes(listenAddress) && !confirm('所有网卡监听可能允许公网访问免登录控制台。确认使用此高级设置吗？')) return
  saving.value = true
  try {
    const res = await put('/api/service/config', cfg.value)
    cfg.value = res.config
    savedWeb.value = { ...res.config.web }
    restartRequired.value = !!res.restartRequired
    showToast(res.restartRequired ? '配置已保存，重启后使用新的监听设置' : '配置已保存并即时生效')
  } catch (e) {
    showToast('保存失败：' + e.message)
  } finally {
    saving.value = false
  }
}

async function restartService() {
  if (restarting.value) return
  if (!confirm('确定重启服务吗？重启期间小车连接会短暂断开，Web 页面会暂时无法访问。')) return
  restarting.value = true
  try {
    const res = await post('/api/service/restart', {})
    showToast(res.message || '已触发重启')
    if (res.manual) restarting.value = false
    else setTimeout(() => { restarting.value = false }, 3000)
  } catch (e) {
    restarting.value = false
    showToast('重启失败：' + e.message)
  }
}

onMounted(load)
</script>

<style scoped>
.restart-notice { flex-wrap: wrap; line-height: 1.65; }
@media(min-width:681px) { .tcp-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.service-view :deep(.hint-line code) { white-space: normal; overflow-wrap: anywhere; }
.service-view :deep(.info-item) { min-width: 0; overflow-wrap: anywhere; }
.service-disclosure > summary { list-style: none; cursor: pointer; user-select: none; }
.service-disclosure > summary::-webkit-details-marker { display: none; }
.service-disclosure:not([open]) > summary { border-bottom: 0; }
.service-disclosure > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -3px; }
.disclosure-chevron { flex: none; width: 8px; height: 8px; margin-left: 12px; border-right: 1.5px solid var(--muted); border-bottom: 1.5px solid var(--muted); transform: rotate(45deg); transition: transform 0.16s ease; }
.service-disclosure[open] > summary .disclosure-chevron { transform: rotate(225deg); }
.disclosure-summary-note { margin-left: auto; text-align: right; }
.disclosure-readonly { margin-left: auto; }
.disclosure-actions { display: flex; justify-content: flex-end; margin-bottom: 12px; }
@media (max-width: 680px) {
  .disclosure-summary-note { max-width: 48%; white-space: normal; }
  .service-disclosure .head-title { min-width: 0; }
}
</style>
