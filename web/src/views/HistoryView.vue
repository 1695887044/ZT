<template>
  <div class="view-stack">
    <section class="card">
      <div class="card-head">
        <div class="head-title">
          <h3>历史帧查询</h3>
          <span class="hint">手动查询快照 · 不自动刷新 · 150ms 高频上报也不会冲掉阅读内容</span>
        </div>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="fld">
            <label>设备</label>
            <select v-model="deviceFilter">
              <option value="">全部设备</option>
              <option v-for="d in deviceOptions" :key="d.key" :value="d.key">
                {{ d.label }}{{ d.label !== d.key ? `（${d.key}）` : '' }}
              </option>
            </select>
          </div>
          <div class="fld">
            <label>帧模板</label>
            <select v-model="templateFilter">
              <option value="">全部模板</option>
              <option v-for="t in templateOptions" :key="t.id" :value="t.id">{{ t.name }}（{{ t.id }}）</option>
            </select>
          </div>
          <div class="fld">
            <label>方向</label>
            <select v-model="directionFilter">
              <option value="">全部方向</option>
              <option value="TX">上行（TX）</option>
              <option value="RX">下行（RX）</option>
            </select>
          </div>
          <div class="fld">
            <label>关键字</label>
            <input v-model.trim="keywordInput" placeholder="HEX / 字段 / 小车ID" @keyup.enter="runQuery(true)" />
          </div>
          <div class="fld span2">
            <label>开始时间</label>
            <DateTimeField v-model="timeFrom" placeholder="不限（点击选择开始时间）" />
          </div>
          <div class="fld span2">
            <label>结束时间</label>
            <DateTimeField v-model="timeTo" placeholder="不限（点击选择结束时间）" />
          </div>
        </div>
        <div class="history-toolbar">
          <label class="history-check">
            <input v-model="onlyError" type="checkbox" />
            <span>只看异常 / CRC 失败</span>
          </label>
          <span class="hint" role="status">{{ pending ? '筛选尚未生效，请先查询。清空操作已禁用。' : '列表为查询时的静态快照' }}</span>
          <span class="spacer"></span>
          <button class="btn" :disabled="loading || clearing" @click="resetQuery">重置</button>
          <button class="btn primary" :disabled="loading || clearing" @click="runQuery(true)">{{ loading ? '查询中…' : '查询' }}</button>
        </div>
      </div>
    </section>

    <div class="history-columns">
      <section class="card history-records-card">
        <div class="card-head">
          <div class="head-title">
            <h3>帧记录 · {{ appliedDevice || '全部设备' }}</h3>
            <span class="hint">SQLite 持久化 · 共 {{ total }} 条 · 新帧不会自动插入</span>
          </div>
          <span class="spacer"></span>
          <span class="kbd-hint">↑ / ↓ 切换帧</span>
          <span class="count-chip">{{ total }}</span>
          <button class="btn small danger" :disabled="!canClear" :title="canClear ? '包括所有时间、方向和模板的记录' : '请先查询具体设备并等待查询完成'" @click="clearHistory">
            {{ clearing ? '清空中…' : '清空' + (appliedDevice || '该设备') + '全部历史' }}
          </button>
        </div>
        <div class="table-wrap">
          <div class="history-scroll-hint">左右滑动可查看全部列</div>
          <div ref="listRef" class="history-list" @mouseleave="onListLeave" @scroll.passive="onListScroll">
            <table class="history-table">
              <colgroup>
                <col style="width: 96px" /><col style="width: 52px" /><col style="width: 76px" />
                <col style="width: 44px" /><col style="width: 40px" /><col style="width: 52px" />
                <col /><col style="width: 84px" />
              </colgroup>
              <thead><tr><th>时间</th><th>设备</th><th>模板</th><th>方向</th><th>长度</th><th>CRC</th><th>报文</th><th>异常 / 说明</th></tr></thead>
              <tbody>
                <tr v-if="topSpacerH > 0" class="v-spacer" :style="{ height: topSpacerH + 'px' }"><td colspan="8"></td></tr>
                <tr v-for="f in visibleFrames" :key="f.id" class="frame-row" :class="{ selected: f.id === selectedId }" @click="pickFrame(f)" @mouseenter="onRowEnter(f)">
                  <td><div class="mono hist-time" :title="fmtTime(f.timestamp)">{{ fmtClockMs(f.timestamp) }}</div><div class="hist-date">{{ fmtDate(f.timestamp) }}</div></td>
                  <td class="hist-device" :title="f.deviceKey || ''">{{ deviceLabel(f.deviceKey) }}</td>
                  <td class="hist-tpl" :title="f.templateName || f.templateId">{{ f.templateName || '未匹配' }}</td>
                  <td><span v-if="f.direction" class="badge blue">{{ f.direction }}</span><span v-else class="hint">—</span></td>
                  <td class="mono">{{ f.length }}</td>
                  <td><span v-if="f.crcStatus" class="badge" :class="f.crcStatus === 'ok' ? 'ok' : 'err'">{{ f.crcStatus === 'ok' ? 'PASS' : 'FAIL' }}</span><span v-else class="hint">—</span></td>
                  <td class="hist-raw mono" :title="f.rawHex || ''">{{ shortRaw(f.rawHex) }}</td>
                  <td class="hist-err" :class="{ bad: hasError(f) }" :title="hasError(f) ? errText(f) : ''">{{ errText(f) }}</td>
                </tr>
                <tr v-if="bottomSpacerH > 0" class="v-spacer" :style="{ height: bottomSpacerH + 'px' }"><td colspan="8"></td></tr>
                <tr v-if="!frames.length"><td colspan="8"><div class="empty" style="padding: 24px">{{ loading ? '正在加载历史帧…' : '没有符合条件的历史帧，可调整筛选条件后重新查询' }}</div></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div v-if="frames.length" class="history-foot">
          <span v-if="loadingMore">正在加载后续帧…</span>
          <span v-else-if="frames.length < total">已加载 {{ frames.length }} / {{ total }} 条 · 继续下滑自动加载</span>
          <span v-else>已全部加载 {{ frames.length }} 条</span>
        </div>
      </section>
      <section class="card history-detail-card">
        <div class="card-head">
          <div class="head-title">
            <h3>帧解析详情</h3>
            <span v-if="detailMeta" class="hint">#{{ detailMeta.id }} · {{ detailMeta.templateName || '未匹配模板' }} · {{ previewing ? '悬浮预览 · 点击固定' : '静态快照，不会自动刷新' }}</span>
          </div>
          <span class="spacer"></span>
          <span v-if="detailMeta?.direction" class="badge blue">{{ detailMeta.direction }}</span>
          <button v-if="selectedId" class="btn small" :disabled="!selectedFrame?.rawHex || previewing || detailLoading || loading || clearing" @click="debugFrame">带入解析调试</button>
        </div>
        <div class="card-body history-detail-body">
          <div v-if="!displayFrame && detailLoading" class="empty">
            <span>正在加载帧详情…</span>
          </div>
          <FrameView v-else-if="displayFrame" :frame="displayFrame" />
          <div v-else class="empty">
            <div class="empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 5h16v14H4z" />
                <path d="M8 10h8" />
                <path d="M8 14h5" />
              </svg>
            </div>
            <b>未选择帧记录</b>
            <span>点选左侧任意一条报文，这里显示它的完整字段解析。</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import FrameView from '../components/FrameView.vue'
import DateTimeField from '../components/DateTimeField.vue'
import { get, del, fmtTime } from '../api'
import { store, showToast } from '../store'
import { clearTarget, pendingQuery } from '../collector/frameReview.js'

const emit = defineEmits(['navigate'])

const PAGE_SIZE = 300
const RAW_PREVIEW_MAX = 56
const HOVER_DELAY_MS = 110
const SCROLL_IDLE_MS = 180
const ROW_H = 32
const OVERSCAN = 8
const LOAD_MORE_AHEAD = 360
let hoverTimer = 0
let clearTimer = 0
let scrollTimer = 0
let scrollRaf = 0
let listScrolling = false
let querySeq = 0
let lastLoadErrAt = 0

const frames = ref([])
const total = ref(0)
const loading = ref(false)
const clearing = ref(false)
const deviceKeys = ref([])
const templateOptions = ref([])
const selectedId = ref(0)
const selectedSummary = ref(null)
const selectedFrame = ref(null)
const hoverId = ref(0)
const hoverFrame = ref(null)
const detailLoading = ref(false)
const detailCache = new Map()
const pendingDetails = new Map()
const listRef = ref(null)
const scrollTop = ref(0)
const viewportH = ref(600)
const loadingMore = ref(false)

// 表格虚拟化：只渲染滚动视口附近的行，滚动到底部附近时自动加载下一页
const visibleRange = computed(() => {
  const rowCount = frames.value.length
  if (!rowCount) return { start: 0, end: 0 }
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN)
  const end = Math.min(rowCount, Math.ceil((scrollTop.value + viewportH.value) / ROW_H) + OVERSCAN)
  return { start, end: Math.max(start, end) }
})
const visibleFrames = computed(() => {
  const { start, end } = visibleRange.value
  return frames.value.slice(start, end)
})
const topSpacerH = computed(() => visibleRange.value.start * ROW_H)
const bottomSpacerH = computed(() => Math.max(0, frames.value.length - visibleRange.value.end) * ROW_H)

const displayFrame = computed(() => hoverFrame.value || selectedFrame.value)
const detailMeta = computed(() => displayFrame.value || selectedSummary.value)
const previewing = computed(() => !!hoverFrame.value && hoverFrame.value.id !== selectedId.value)

function fetchDetail(id) {
  const cached = detailCache.get(id)
  if (cached) return Promise.resolve(cached)
  const inflight = pendingDetails.get(id)
  if (inflight) return inflight
  const p = get(`/api/frames/${id}`)
    .then((full) => {
      detailCache.set(id, full)
      return full
    })
    .finally(() => pendingDetails.delete(id))
  pendingDetails.set(id, p)
  return p
}

const deviceFilter = ref('')
const templateFilter = ref('')
const directionFilter = ref('')
const keywordInput = ref('')
const timeFrom = ref('')
const timeTo = ref('')
const onlyError = ref(false)
const appliedFilters = ref(emptyFilters())
const queryFailed = ref(false)
const formFilters = computed(() => ({
  deviceKey: deviceFilter.value, templateId: templateFilter.value, direction: directionFilter.value,
  keyword: keywordInput.value.trim(), onlyError: onlyError.value,
  fromMs: parseTimeValue(timeFrom.value, false), toMs: parseTimeValue(timeTo.value, true)
}))
const pending = computed(() => pendingQuery(formFilters.value, appliedFilters.value, queryFailed.value))
const appliedDevice = computed(() => deviceTitle(appliedFilters.value.deviceKey))
const clearKey = computed(() => clearTarget(appliedFilters.value, pending.value, loading.value || loadingMore.value || clearing.value))
const canClear = computed(() => !!clearKey.value)

function deviceTitle(key) {
  if (!key) return ''
  const name = deviceLabel(key)
  return (name === key ? '设备' : name) + '（ID ' + key + '）'
}

function debugFrame() {
  const f = selectedFrame.value
  if (!f?.rawHex || f.id !== selectedId.value || previewing.value) return
  emit('navigate', 'debug', { rawHex: f.rawHex, protocolId: f.protocolId, templateId: f.templateId,
    device: deviceTitle(f.deviceKey), time: fmtTime(f.timestamp), id: f.id })
}

function emptyFilters() {
  return { deviceKey: '', templateId: '', direction: '', keyword: '', onlyError: false, fromMs: null, toMs: null }
}

function parseTimeValue(value, endOfRange) {
  if (!value) return null
  const ms = new Date(value).getTime()
  if (Number.isNaN(ms)) return null
  if (!endOfRange) return ms
  const timePart = String(value).split('T')[1] || ''
  return ms + (timePart.split(':').length <= 2 ? 59999 : 999)
}

const deviceOptions = computed(() => {
  const map = new Map()
  for (const d of store.devices || []) {
    if (d.key) map.set(d.key, d.name || d.key)
  }
  for (const b of store.bindings || []) {
    if (b.key) map.set(b.key, b.name || map.get(b.key) || b.key)
  }
  for (const k of deviceKeys.value) {
    if (k && !map.has(k)) map.set(k, k)
  }
  return [...map.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => String(a.key).localeCompare(String(b.key), undefined, { numeric: true }))
})

function deviceLabel(key) {
  if (!key) return '—'
  const hit = deviceOptions.value.find(d => d.key === key)
  return hit ? hit.label : key
}

function fmtClockMs(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

function fmtDate(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function hasError(f) {
  return (f.crcStatus && f.crcStatus !== 'ok') || (f.errors && f.errors.length > 0)
}

function errText(f) {
  const errs = f.errors || []
  if (errs.length) return errs.join('；')
  if (f.crcStatus && f.crcStatus !== 'ok') return 'CRC 校验失败'
  return '—'
}

function shortRaw(hex) {
  const text = hex || ''
  if (!text) return '—'
  return text.length > RAW_PREVIEW_MAX ? text.slice(0, RAW_PREVIEW_MAX).trimEnd() + '…' : text
}

function buildQuery(filters, offset, limit) {
  const p = new URLSearchParams()
  if (filters.deviceKey) p.set('deviceKey', filters.deviceKey)
  if (filters.templateId) p.set('templateId', filters.templateId)
  if (filters.direction) p.set('direction', filters.direction)
  if (filters.keyword) p.set('keyword', filters.keyword)
  if (filters.onlyError) p.set('onlyError', 'true')
  if (filters.fromMs != null) p.set('from', String(filters.fromMs))
  if (filters.toMs != null) p.set('to', String(filters.toMs))
  p.set('limit', String(limit))
  p.set('offset', String(offset))
  p.set('summary', 'true')
  return p.toString()
}

function clearSelection() {
  stopHoverTimers()
  selectedId.value = 0
  selectedSummary.value = null
  selectedFrame.value = null
  hoverId.value = 0
  hoverFrame.value = null
  detailLoading.value = false
  detailCache.clear()
}

async function runQuery(reset = true) {
  if (loading.value || clearing.value) return
  const filters = formFilters.value
  const { fromMs, toMs } = filters
  if (fromMs != null && toMs != null && fromMs > toMs) {
    showToast('开始时间不能晚于结束时间')
    return
  }
  const seq = ++querySeq
  loading.value = true
  try {
    const res = await get('/api/frames?' + buildQuery(filters, 0, PAGE_SIZE))
    if (seq !== querySeq) return
    if (reset) clearSelection()
    appliedFilters.value = filters
    queryFailed.value = false
    frames.value = res.items || []
    total.value = res.total || 0
    lastLoadErrAt = 0
    scrollTop.value = 0
    if (listRef.value) listRef.value.scrollTop = 0
    await nextTick()
    syncViewport()
  } catch (e) {
    if (seq === querySeq) {
      queryFailed.value = true
      showToast('查询历史帧失败：' + e.message)
    }
  } finally {
    if (seq === querySeq) loading.value = false
  }
}

async function loadMore() {
  if (loading.value || clearing.value || loadingMore.value || frames.value.length >= total.value) return
  const seq = querySeq
  loadingMore.value = true
  try {
    const res = await get('/api/frames?' + buildQuery(appliedFilters.value, frames.value.length, PAGE_SIZE))
    if (seq !== querySeq) return
    const more = res.items || []
    const seen = new Set(frames.value.map(f => f.id))
    frames.value = frames.value.concat(more.filter(f => !seen.has(f.id)))
    total.value = res.total || 0
    lastLoadErrAt = 0
  } catch (e) {
    if (seq === querySeq) {
      lastLoadErrAt = Date.now()
      showToast('加载更多失败：' + e.message)
    }
  } finally {
    loadingMore.value = false
  }
}

function syncViewport() {
  const el = listRef.value
  if (!el) return
  viewportH.value = el.clientHeight || viewportH.value
  scrollTop.value = el.scrollTop
}

function maybeLoadMore() {
  const el = listRef.value
  if (!el || loading.value || loadingMore.value || frames.value.length >= total.value) return
  if (Date.now() - lastLoadErrAt < 2000) return
  const remaining = el.scrollHeight - el.scrollTop - el.clientHeight
  if (remaining <= LOAD_MORE_AHEAD) loadMore()
}

function resetQuery() {
  deviceFilter.value = ''
  templateFilter.value = ''
  directionFilter.value = ''
  keywordInput.value = ''
  timeFrom.value = ''
  timeTo.value = ''
  onlyError.value = false
  runQuery(true)
}

async function pickFrame(f) {
  if (!f?.id) return
  clearTimeout(hoverTimer)
  selectedId.value = f.id
  selectedSummary.value = f
  hoverId.value = 0
  hoverFrame.value = null
  const currentId = f.id
  const cached = detailCache.get(currentId)
  if (cached) {
    selectedFrame.value = cached
    detailLoading.value = false
    return
  }
  if (selectedFrame.value?.id === currentId) return
  selectedFrame.value = null
  detailLoading.value = true
  try {
    const full = await fetchDetail(currentId)
    if (selectedId.value === currentId) {
      selectedFrame.value = full
    }
  } catch (e) {
    if (selectedId.value === currentId) showToast('加载帧详情失败：' + e.message)
  } finally {
    if (selectedId.value === currentId) detailLoading.value = false
  }
}

// 键盘切换：↑ / ↓ 移动选中帧；滚到列表外自动滚动；已加载到底但还有更多时自动加载下一页
async function ensureRowVisible(index) {
  const el = listRef.value
  if (!el) return
  const rowTop = index * ROW_H
  const rowBottom = rowTop + ROW_H
  const top = el.scrollTop
  const viewH = el.clientHeight || viewportH.value
  if (rowTop < top) el.scrollTop = rowTop
  else if (rowBottom > top + viewH) el.scrollTop = rowBottom - viewH
  syncViewport()
  await nextTick()
}

async function moveSelection(delta) {
  if (loading.value) return
  const list = frames.value
  if (!list.length) return
  let idx = list.findIndex(f => f.id === selectedId.value)
  if (idx < 0) idx = delta > 0 ? -1 : list.length
  let target = idx + delta
  if (target < 0) target = 0
  if (target >= list.length) {
    if (list.length < total.value && !loadingMore.value) {
      await loadMore()
      if (target >= frames.value.length) target = frames.value.length - 1
    } else {
      target = list.length - 1
    }
  }
  const f = frames.value[target]
  if (!f) return
  await ensureRowVisible(target)
  if (f.id !== selectedId.value) await pickFrame(f)
}

function onHistoryKeydown(e) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
  const t = e.target
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
  if (document.querySelector('.modal-mask')) return
  if (!frames.value.length) return
  e.preventDefault()
  moveSelection(e.key === 'ArrowDown' ? 1 : -1)
}

async function previewFrame(frame) {
  if (!frame?.id || listScrolling) return
  if (frame.id === selectedId.value) {
    hoverId.value = 0
    hoverFrame.value = null
    return
  }
  hoverId.value = frame.id
  const cached = detailCache.get(frame.id)
  if (cached) {
    hoverFrame.value = cached
    return
  }
  try {
    const full = await fetchDetail(frame.id)
    if (hoverId.value === frame.id && selectedId.value !== frame.id && !listScrolling) hoverFrame.value = full
  } catch {
    // 预览加载失败时保留当前内容，避免解析栏闪空
  }
}

function clearPreview() {
  hoverId.value = 0
  hoverFrame.value = null
}

function stopHoverTimers() {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  clearTimeout(scrollTimer)
  if (scrollRaf) {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = 0
  }
  listScrolling = false
}

// 悬停防抖：快速划过或滚轮滚动时不让右侧解析区跟着闪
function onRowEnter(frame) {
  if (!frame?.id) return
  clearTimeout(clearTimer)
  clearTimeout(hoverTimer)
  if (listScrolling) return
  hoverTimer = setTimeout(() => previewFrame(frame), HOVER_DELAY_MS)
}

function onListLeave() {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  clearTimer = setTimeout(clearPreview, 90)
}

function onListScroll() {
  listScrolling = true
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => { listScrolling = false }, SCROLL_IDLE_MS)
  if (scrollRaf) return
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0
    syncViewport()
    maybeLoadMore()
  })
}

onActivated(() => {
  window.addEventListener('keydown', onHistoryKeydown)
  if (listRef.value) listRef.value.scrollTop = scrollTop.value
})
onDeactivated(() => {
  clearPreview()
  stopHoverTimers()
  window.removeEventListener('keydown', onHistoryKeydown)
})
onBeforeUnmount(() => {
  querySeq++
  stopHoverTimers()
  window.removeEventListener('keydown', onHistoryKeydown)
})

async function clearHistory() {
  const key = clearKey.value
  if (!key) return
  if (!confirm('确定清空' + appliedDevice.value + '的全部历史帧吗？包括当前时间、模板、方向、关键字和异常筛选之外的记录。原始报文文件会保留。')) return
  clearing.value = true
  try {
    const res = await del(`/api/frames?deviceKey=${encodeURIComponent(key)}`)
    showToast(`已清空历史帧 ${res?.deleted ?? 0} 条`)
    clearSelection()
    frames.value = []
    total.value = 0
    clearing.value = false
    if (!pending.value) await runQuery(true)
  } catch (e) {
    showToast('清空失败：' + e.message)
  } finally {
    clearing.value = false
  }
}

async function loadDeviceKeys() {
  try {
    const list = await get('/api/frames/devices')
    deviceKeys.value = Array.isArray(list) ? list : []
  } catch { }
}

async function loadProtocols() {
  try {
    const doc = await get('/api/protocols')
    const map = new Map()
    for (const p of doc.profiles || []) {
      for (const t of p.templates || []) {
        if (t?.id && !map.has(t.id)) map.set(t.id, t.name || t.id)
      }
    }
    templateOptions.value = [...map.entries()].map(([id, name]) => ({ id, name }))
  } catch { }
}

onMounted(async () => {
  await Promise.all([loadDeviceKeys(), loadProtocols()])
  if (store.pendingHistoryDevice) {
    deviceFilter.value = store.pendingHistoryDevice
    store.pendingHistoryDevice = ''
  }
  await runQuery(true)
})
</script>

<style scoped>
.history-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 14px;
  align-items: stretch;
  height: clamp(480px, calc(100vh - 400px), 760px);
}
.history-records-card,
.history-detail-card {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.history-records-card > .card-head,
.history-detail-card > .card-head,
.history-foot { flex: 0 0 auto; }
.history-records-card > .card-head, .history-detail-card > .card-head { flex-wrap: wrap; }
.history-columns .head-title, .history-columns .btn { overflow-wrap: anywhere; white-space: normal; }
.history-records-card .table-wrap { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.history-list { flex: 1; min-height: 0; overflow: auto; }
.history-scroll-hint { display: none; }
.kbd-hint {
  font-size: 11.5px;
  color: var(--muted);
  border: 1px dashed var(--line, rgba(148, 163, 184, 0.45));
  border-radius: 6px;
  padding: 1px 7px;
  white-space: nowrap;
}

@media (max-width: 860px) {
  .history-scroll-hint {
    display: block;
    flex: 0 0 auto;
    padding: 4px 12px 6px;
    font-size: 11.5px;
    color: var(--muted-2);
  }
}
.history-detail-body { flex: 1; min-height: 0; overflow: auto; }
.frame-row { cursor: pointer; }
.frame-row:hover td { background: var(--bg-hover); }
.frame-row.selected td { background: var(--accent-soft); }
.history-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.history-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
}
.history-check input {
  width: 15px;
  height: 15px;
  padding: 0;
  accent-color: var(--accent-solid);
}
.history-table {
  width: 100%;
  min-width: 560px;
  table-layout: fixed;
}
.history-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 5px 8px;
  font-size: 11px;
}
.history-table tbody tr.frame-row { height: 32px; }
.history-table tbody tr.v-spacer td { padding: 0; border: 0; line-height: 0; }
.history-table tbody td {
  padding: 0 8px;
  font-size: 12px;
  line-height: 1.3;
  vertical-align: middle;
}
.history-table .badge {
  height: 17px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10px;
}
.hist-time { font-size: 11px; line-height: 1.25; color: var(--text); white-space: nowrap; }
.hist-date { margin-top: 0; font-size: 9.5px; line-height: 1.15; color: var(--muted-2); white-space: nowrap; }
.hist-device, .hist-tpl {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hist-raw {
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--raw-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hist-err {
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hist-err.bad { color: var(--err-text); }
.history-foot {
  padding: 5px 12px;
  border-top: 1px solid var(--line-2);
  text-align: center;
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 1180px) {
  .history-columns { grid-template-columns: minmax(0, 1fr); height: auto; }
  .history-records-card { height: 440px; }
  .history-detail-card { height: 520px; }
}
@media (max-width: 760px) {
  .history-records-card { height: 380px; }
  .history-detail-card { height: 480px; }
  .history-columns .card-head { flex-wrap: wrap; }
}
</style>
