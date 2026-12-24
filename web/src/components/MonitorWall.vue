<template>
  <div class="mwall" role="dialog" aria-modal="true" aria-label="全屏多车监控">
    <header class="mwall-head">
      <div class="mwall-title">
        <span class="mwall-kicker">MULTI-VEHICLE WALL</span>
        <h2>全屏监控</h2>
        <span class="mwall-sub">在线 <b>{{ cars.length }}</b> 台 · 实时 3D 车体 + 遥测状态</span>
      </div>
      <span class="spacer"></span>
      <div class="mwall-head-actions">
        <label class="mwall-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M20 20l-4.2-4.2" />
          </svg>
          <input v-model.trim="query" type="search" placeholder="搜索车号 / IP" aria-label="搜索小车" />
        </label>
        <div class="mwall-seg" role="group" aria-label="每页显示数量">
          <button
            v-for="n in pageSizeOptions"
            :key="n"
            type="button"
            class="mwall-seg-btn"
            :class="{ on: pageSize === n }"
            @click="setPageSize(n)"
          >{{ n }} 台</button>
        </div>
        <button
          class="btn small ghost mwall-toggle"
          type="button"
          :class="{ on: autoRotate }"
          :aria-pressed="autoRotate"
          title="开启后 3D 车体自动缓慢旋转；拖拽时暂停，松手后恢复"
          @click="autoRotate = !autoRotate"
        >
          <span class="mwall-toggle-dot"></span>{{ autoRotate ? '自动旋转开' : '自动旋转关' }}
        </button>
        <button class="btn small ghost" type="button" :disabled="!cars.length" @click="refreshAll">刷新</button>
        <button class="btn small" type="button" @click="toggleFullscreen">{{ nativeFull ? '退出全屏' : '浏览器全屏' }}</button>
        <button class="btn small primary" type="button" @click="close">退出监控 <span class="mwall-key">Esc</span></button>
      </div>
    </header>

    <template v-if="cars.length">
      <!-- 全部在线小车状态总览：点击跳转到对应页并高亮 -->
      <div class="mwall-overview" aria-label="在线小车总览">
        <span class="mwall-overview-k">在线 {{ cars.length }} 台</span>
        <div class="mwall-overview-list">
          <button
            v-for="c in cars"
            :key="'ov-' + c.device.key"
            type="button"
            class="mwall-ov-pill"
            :class="['tone-' + c.stateInfo.tone, { active: highlightKey === c.device.key, 'has-warn': c.stateInfo.tone === 'warn' || c.stateInfo.tone === 'err' }]"
            :title="`${c.device.name || c.device.key} · ${c.stateInfo.title}`"
            @click="jumpTo(c.device.key)"
          >
            <i></i><span>{{ c.device.name || c.device.key }}</span>
          </button>
        </div>
      </div>

      <div class="mwall-body">
        <div class="mwall-grid" :class="['cols-' + cols, { dense: cols === 3 }]" :style="gridStyle">
          <article
            v-for="(c, si) in slots"
            :key="'slot-' + si"
            v-show="!!c.device.key"
            class="mwall-card"
            :class="['tone-' + c.stateInfo.tone, { 'is-focus-target': highlightKey === c.device.key }]"
          >
            <div class="mwall-card-head">
              <span class="status-dot" :class="{ on: c.online }"></span>
              <b class="mwall-name" :title="c.device.name || c.device.key">{{ c.device.name || c.device.key }}</b>
              <span class="mwall-ip mono">{{ c.device.remoteIp && c.device.remoteIp !== '—' ? c.device.remoteIp : '未连接' }}</span>
              <span class="badge blue">{{ c.protocolName }}</span>
              <span class="mwall-ago" title="最后上报时间">{{ c.lastAgo }}</span>
              <button class="mwall-expand" type="button" title="放大查看" @click="focusKey = c.device.key">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9 4H4v5 M15 4h5v5 M9 20H4v-5 M15 20h5v-5" />
                </svg>
              </button>
            </div>

            <div class="mwall-stage-wrap">
              <AgvScene :state="c.agvState" :title="c.device.name || c.device.key" :auto-rotate="autoRotate" :paused="!c.device.key" compact />
              <span class="mwall-stage-tip">拖拽旋转 · 双击复位</span>
            </div>

            <div class="mwall-status">
              <div class="mwall-state" :class="c.stateInfo.tone">
                <span class="mwall-state-dot"></span>
                <b>{{ c.stateInfo.title }}</b>
                <small :title="c.stateInfo.detail">{{ c.stateInfo.detail }}</small>
              </div>

              <div v-if="cols === 3" class="mwall-kv" aria-label="关键遥测">
                <template v-if="c.displayResults.length">
                  <span
                    v-for="m in c.displayResults"
                    :key="m.id || m.label"
                    class="mwall-kv-i"
                    :class="[m.tone ? 'tone-' + m.tone : '', { 'has-error': !!m.error, muted: !m.found }]"
                    :title="m.label + '：' + m.valueText + (m.ruleText || m.hint ? ' · ' + (m.ruleText || m.hint) : '')"
                  >
                    <em>{{ m.label }}</em>
                    <b :class="{ 'small-val': m.mono }">{{ m.valueText }}</b>
                  </span>
                </template>
                <span v-else class="mwall-kv-empty">未配置展示属性</span>
              </div>

              <div v-if="cols !== 3 && c.displayResults.length" class="mwall-metrics">
                <div
                  v-for="m in c.displayResults"
                  :key="m.id || m.label"
                  class="mwall-metric"
                  :class="[m.tone ? 'tone-' + m.tone : '', { 'has-error': !!m.error, muted: !m.found }]"
                  :title="m.valueText + (m.ruleText || m.hint ? ' · ' + (m.ruleText || m.hint) : '')"
                >
                  <span>{{ m.label }}</span>
                  <b :class="{ 'small-val': m.mono }">{{ m.valueText }}</b>
                </div>
              </div>
              <div v-else-if="cols !== 3" class="mwall-metrics empty-metric">未配置展示属性</div>

              <div v-if="c.statusChips.length" class="mwall-chips" aria-label="小车状态位">
                <span
                  v-for="b in c.statusChips"
                  :key="b.index"
                  class="state-chip"
                  :class="{ on: b.value === 1 }"
                ><i></i>{{ b.name }}</span>
              </div>
            </div>
          </article>
        </div>

        <footer v-if="totalPages > 1" class="mwall-pager">
          <span class="mwall-pager-info">
            第 <b>{{ page + 1 }}</b> / {{ totalPages }} 页 · 每页 {{ pageSize }} 台 · 共 {{ filteredCars.length }} 台
          </span>
          <span class="spacer"></span>
          <button class="btn small ghost" type="button" :disabled="page <= 0" @click="page = 0">首页</button>
          <button class="btn small" type="button" :disabled="page <= 0" @click="page--">上一页</button>
          <div class="mwall-pager-nums">
            <button
              v-for="p in totalPages"
              :key="'p-' + p"
              type="button"
              class="mwall-page-num"
              :class="{ on: page === p - 1 }"
              :aria-current="page === p - 1 ? 'page' : undefined"
              @click="page = p - 1"
            >{{ p }}</button>
          </div>
          <button class="btn small" type="button" :disabled="page >= totalPages - 1" @click="page++">下一页</button>
          <button class="btn small ghost" type="button" :disabled="page >= totalPages - 1" @click="page = totalPages - 1">末页</button>
        </footer>
      </div>

      <div v-if="!filteredCars.length" class="mwall-nofilter">
        <b>没有匹配「{{ query }}」的在线小车</b>
        <button class="btn small ghost" type="button" @click="query = ''">清除搜索</button>
      </div>
    </template>

    <div v-else class="mwall-empty">
      <div class="mwall-empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 9h11v7H2z" />
          <path d="M13 12h3.6l3.4 3.2V16h-7" />
          <circle cx="6" cy="18.4" r="1.7" />
          <circle cx="17" cy="18.4" r="1.7" />
        </svg>
      </div>
      <b>当前没有在线小车</b>
      <span>小车连接并上报报文后会自动出现在监控墙中；离线设备不会占用画面。</span>
      <button class="btn small" type="button" @click="close">返回设备监控</button>
    </div>

    <!-- 单台车焦点大图 -->
    <Teleport to="body">
      <div v-if="focusCar" class="mwall-focus" role="dialog" aria-modal="true" :aria-label="(focusCar.device.name || focusCar.device.key) + ' 详情'">
        <div class="mwall-focus-card" :class="'tone-' + focusCar.stateInfo.tone">
          <header class="mwall-focus-head">
            <span class="status-dot" :class="{ on: focusCar.online }"></span>
            <b class="mwall-focus-name">{{ focusCar.device.name || focusCar.device.key }}</b>
            <span class="mwall-ip mono">{{ focusCar.device.remoteIp && focusCar.device.remoteIp !== '—' ? focusCar.device.remoteIp : '未连接' }}</span>
            <span class="badge blue">{{ focusCar.protocolName }}</span>
            <span class="mwall-ago">{{ focusCar.lastAgo }}</span>
            <span class="spacer"></span>
            <button class="btn small" type="button" @click="focusKey = ''">关闭 <span class="mwall-key">Esc</span></button>
          </header>
          <div class="mwall-focus-body">
            <div class="mwall-focus-stage">
              <AgvScene :state="focusCar.agvState" :title="focusCar.device.name || focusCar.device.key" :auto-rotate="autoRotate" compact />
              <span class="mwall-stage-tip">拖拽旋转 · 双击复位</span>
            </div>
            <div class="mwall-focus-side">
              <div class="mwall-state" :class="focusCar.stateInfo.tone">
                <span class="mwall-state-dot"></span>
                <b>{{ focusCar.stateInfo.title }}</b>
                <small>{{ focusCar.stateInfo.detail }}</small>
              </div>
              <div class="mwall-focus-k">实时遥测</div>
              <div v-if="focusCar.displayResults.length" class="mwall-focus-metrics">
                <div
                  v-for="m in focusCar.displayResults"
                  :key="m.id || m.label"
                  class="mwall-metric"
                  :class="[m.tone ? 'tone-' + m.tone : '', { 'has-error': !!m.error, muted: !m.found }]"
                  :title="m.valueText + (m.ruleText || m.hint ? ' · ' + (m.ruleText || m.hint) : '')"
                >
                  <span>{{ m.label }}</span>
                  <b :class="{ 'small-val': m.mono }">{{ m.valueText }}</b>
                  <small v-if="m.ruleText || m.hint">{{ m.ruleText || m.hint }}</small>
                </div>
              </div>
              <div v-else class="hint">未配置展示属性</div>
              <div class="mwall-focus-k">小车状态位</div>
              <div v-if="focusCar.statusChips.length" class="state-chips">
                <span
                  v-for="b in focusCar.statusChips"
                  :key="b.index"
                  class="state-chip"
                  :class="{ on: b.value === 1 }"
                ><i></i>{{ b.name }}</span>
              </div>
              <div v-else class="hint">当前协议未返回状态位定义</div>
              <div class="mwall-focus-foot">
                累计报文 <b>{{ focusCar.device.frameCount ?? '—' }}</b> 条 · 状态 {{ focusCar.motion }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import AgvScene from './AgvScene.vue'
import { evaluateDisplayItems, evaluateLamp } from '../monitorDisplay'
import { buildCarView, computeMotion, computeRawTelemetry, computeStateInfo, computeStatusChips, resolveMapping } from '../monitorModel'
import { get } from '../api'
import { store } from '../store'

const props = defineProps({
  devices: { type: Array, default: () => [] },
  protocols: { type: Array, default: () => [] },
  defaultProtocolId: { type: String, default: '' },
  globalTelemetry: { type: Object, default: () => ({}) },
  globalDisplayItems: { type: Array, default: () => [] },
  globalLampRules: { type: Array, default: () => [] }
})
const emit = defineEmits(['close'])

const nativeFull = ref(false)
const query = ref('')
const autoRotate = ref(true)
const page = ref(0)
const pageSize = ref(9)
const pageSizeOptions = [4, 6, 9]
const focusKey = ref('')
const highlightKey = ref('')
let tickTimer = null
let highlightTimer = null

/// 节流快照：30 台车 × 600 帧若在每次帧推送时重算，主线程会被响应式读取吃满。
/// 每 400ms 从 store 的原始对象取一次数据，页面渲染只依赖这份快照。
const snap = shallowRef({ list: [], now: Date.now() })
const SNAP_MS = 400

function refreshSnap() {
  const rawStore = toRaw(store)
  const framesMap = rawStore.samples || {}
  const bindings = rawStore.bindings || []
  const now = Date.now()
  const list = []
  for (const d of props.devices || []) {
    if (!d || !d.online) continue
    const frames = framesMap[d.key] || []
    const binding = bindings.find(b => b.key === d.key) || null
    const mapping = resolveMapping(props.globalTelemetry, binding)
    const raw = computeRawTelemetry(frames, mapping)
    const motion = computeMotion(raw, true)
    list.push({
      device: d,
      frames,
      binding,
      stateInfo: computeStateInfo(raw, motion, !frames.length),
      protocolName: protocolOf(d),
      lastAgo: fmtAgo(d.lastFrameAt, now)
    })
  }
  list.sort((a, b) => String(a.device.key).localeCompare(String(b.device.key), undefined, { numeric: true }))
  snap.value = { list, now }
}

function fullView(car) {
  const d = car.device
  const view = buildCarView(d, car.frames, {
    globalTelemetry: props.globalTelemetry,
    globalDisplayItems: props.globalDisplayItems,
    globalLampRules: props.globalLampRules,
    binding: car.binding,
    evaluateDisplayItems,
    evaluateLamp
  })
  view.protocolName = car.protocolName
  view.lastAgo = car.lastAgo
  view.statusChips = computeStatusChips(view.raw.statusBits)
  return view
}

/// 在线设备轻量状态（总览条 / 搜索 / 分页用，不做展示属性求值）
const cars = computed(() => snap.value.list)

const filteredCars = computed(() => {
  const q = query.value.toLowerCase()
  if (!q) return cars.value
  return cars.value.filter((c) => {
    const name = String(c.device.name || '')
    const key = String(c.device.key || '')
    const ip = String(c.device.remoteIp || '')
    return name.toLowerCase().includes(q) || key.toLowerCase().includes(q) || ip.toLowerCase().includes(q)
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredCars.value.length / pageSize.value)))

/// 只有当前页的 6~9 台车做完整遥测/展示属性求值
const pagedCars = computed(() => {
  const start = page.value * pageSize.value
  return filteredCars.value.slice(start, start + pageSize.value).map(fullView)
})

/// 空槽位占位：保持 3D 实例数量稳定，翻页只换数据不重建 WebGL 上下文
const EMPTY_CAR = Object.freeze({
  device: { key: '', name: '', remoteIp: '', online: false },
  online: false,
  agvState: { online: false, connected: false, motion: 'offline', direction: 0, running: false, speed: null },
  stateInfo: { tone: 'muted', title: '', detail: '' },
  displayResults: [],
  statusChips: [],
  protocolName: '',
  lastAgo: ''
})

/// 固定 pageSize 个槽位，前 n 个是当前页的车，其余为空槽（隐藏）。
/// 这样上下页切换时 AgvScene 实例原地复用，避免反复销毁/新建 WebGL 上下文
/// （浏览器同时活跃上下文超过上限会丢弃最旧的，导致单车 3D 视图环境贴图失效变黑）。
const slots = computed(() => {
  const list = pagedCars.value
  const out = new Array(pageSize.value)
  for (let i = 0; i < pageSize.value; i++) out[i] = list[i] || EMPTY_CAR
  return out
})

const cols = computed(() => {
  const n = Math.min(pageSize.value, Math.max(1, pagedCars.value.length))
  if (n <= 1) return 1
  if (n <= 4) return 2
  return 3
})

/// 每页的行数按当前页实际台数算，行高铺满视口，保证 9 台（3×3）一屏放下
const gridStyle = computed(() => {
  const n = Math.max(1, pagedCars.value.length)
  const rows = Math.max(1, Math.ceil(n / cols.value))
  return { gridTemplateRows: `repeat(${rows}, minmax(160px, 1fr))` }
})

const focusCar = computed(() => {
  if (!focusKey.value) return null
  const car = cars.value.find(c => c.device.key === focusKey.value)
  return car ? fullView(car) : null
})

watch([filteredCars, pageSize], () => {
  if (page.value > totalPages.value - 1) page.value = totalPages.value - 1
  if (page.value < 0) page.value = 0
})

watch(focusKey, (k) => {
  if (k && !cars.value.some(c => c.device.key === k)) focusKey.value = ''
})

function setPageSize(n) {
  pageSize.value = n
  page.value = 0
}

function jumpTo(key) {
  const idx = filteredCars.value.findIndex(c => c.device.key === key)
  if (idx < 0) {
    query.value = ''
  }
  const list = filteredCars.value
  const i = list.findIndex(c => c.device.key === key)
  if (i >= 0) page.value = Math.floor(i / pageSize.value)
  highlightKey.value = key
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { highlightKey.value = '' }, 2200)
}

function protocolOf(d) {
  if (d.boundProtocolId && store.protocolNames[d.boundProtocolId]) return store.protocolNames[d.boundProtocolId]
  if (d.protocolId && store.protocolNames[d.protocolId]) return store.protocolNames[d.protocolId]
  if (d.protocolName) return d.protocolName
  const p = props.protocols.find(x => x.id === props.defaultProtocolId)
  return p?.name || store.protocolNames[props.defaultProtocolId] || '默认协议'
}

function fmtAgo(ts, now) {
  if (!ts) return '—'
  const s = Math.max(0, Math.floor(((now || Date.now()) - ts) / 1000))
  if (s < 2) return '刚刚'
  if (s < 60) return `${s} 秒前`
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  return '较早'
}

function refreshAll() {
  // 重新拉取设备快照，弥补长连接期间可能错过的设备状态事件
  get('/api/devices').then((list) => {
    if (Array.isArray(list)) {
      for (const d of list) {
        if (d.plc) continue // PLC 的在线状态与读数由同一条实时快照同步更新
        const idx = store.devices.findIndex(x => x.key === d.key)
        if (idx >= 0) store.devices[idx] = d
        else store.devices.push(d)
      }
    }
  }).catch(() => { })
}

function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen?.()
  } catch { /* 浏览器不支持时忽略，页面仍为覆盖全屏布局 */ }
}

function onFullscreenChange() {
  nativeFull.value = !!document.fullscreenElement
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    if (focusKey.value) { focusKey.value = ''; return }
    if (!document.fullscreenElement) close()
    return
  }
  if (focusKey.value) return
  if (e.key === 'ArrowRight' && page.value < totalPages.value - 1) page.value++
  else if (e.key === 'ArrowLeft' && page.value > 0) page.value--
}

function close() {
  emit('close')
}

onMounted(() => {
  refreshSnap()
  tickTimer = setInterval(refreshSnap, SNAP_MS)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  if (tickTimer) clearInterval(tickTimer)
  if (highlightTimer) clearTimeout(highlightTimer)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  window.removeEventListener('keydown', onKeydown)
  if (document.fullscreenElement) {
    try { document.exitFullscreen() } catch { }
  }
})
</script>
