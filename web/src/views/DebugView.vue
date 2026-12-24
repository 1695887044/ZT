<template>
  <div class="view-stack">
    <div class="card">
      <div class="card-head">
        <h3>手动报文解析调试</h3>
        <span class="hint" style="margin-left: auto">粘贴 HEX 或带 TX/RX、时间戳的日志文本，选择协议方案后解析</span>
      </div>
      <div class="card-body" style="display: flex; flex-direction: column; gap: 12px">
        <div v-if="source" class="btn-row history-source">
          <span>历史帧 #{{ source.id }} · {{ source.device }} · {{ source.time }}{{ text === source.rawHex ? '' : ' · 内容已更改' }}</span>
          <span class="hint">{{ protocolHint }}</span>
          <button class="btn small" @click="emit('navigate', 'history')">返回报文历史</button>
        </div>
        <div class="form-grid">
          <div class="fld span2">
            <label>协议方案</label>
            <select v-model="protocolId">
              <option value="" disabled>请选择协议方案</option>
              <option v-for="p in protocols" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
          <div class="fld span2" style="justify-content: flex-end">
            <div class="btn-row" style="justify-content: flex-end">
              <button class="chip" @click="fill(UP_FRAME)">上行示例 C5 56</button>
              <button class="chip" @click="fill(DOWN_FRAME)">下行示例 D5 56</button>
              <button class="chip" @click="fill(SAMPLE_TEXT)">TX/RX 日志</button>
              <button class="chip" @click="text = ''">清空</button>
            </div>
          </div>
        </div>
        <textarea v-model="text" rows="7" spellcheck="false" class="term-area" placeholder="粘贴报文，例如：&#10;D5 56 00 3F 00 36 00 01 ...&#10;或&#10;TX  [12-14-14h:33m:9s:852]&#10;C5 56 00 1A ..."></textarea>
        <div class="btn-row">
          <button class="btn primary" :disabled="parsing || !protocolId" @click="parse">{{ parsing ? '解析中…' : '解析报文' }}</button>
          <span v-if="summary" class="badge blue">{{ summary }}</span>
        </div>
      </div>
    </div>

    <template v-if="frames.length">
      <section class="card debug-filters">
        <div class="card-head"><h3>结果筛选</h3><span class="hint">仅筛选本次本地解析结果，点击「筛选」后生效</span></div>
        <div class="card-body">
          <div class="form-grid">
            <div class="fld">
              <label>设备标识</label>
              <select v-model="deviceFilter">
                <option value="">全部设备标识</option>
                <option v-for="device in deviceOptions" :key="device" :value="device">{{ device }}</option>
              </select>
            </div>
            <div class="fld">
              <label>帧模板</label>
              <select v-model="templateFilter">
                <option value="">全部模板</option>
                <option v-for="item in templateOptions" :key="item.id" :value="item.id">{{ item.name }}（{{ item.id }}）</option>
              </select>
            </div>
            <div class="fld">
              <label>方向</label>
              <select v-model="directionFilter">
                <option value="">全部方向</option>
                <option v-for="direction in directionOptions" :key="direction" :value="direction">{{ direction }}</option>
              </select>
            </div>
            <div class="fld">
              <label>关键词</label>
              <input v-model.trim="keywordInput" placeholder="HEX / 字段 / 设备标识 / 异常 / 模板" @keyup.enter="applyFilters" />
            </div>
          </div>
          <div class="debug-toolbar">
            <label class="debug-check"><input v-model="onlyError" type="checkbox" /><span>只看异常 / CRC 失败</span></label>
            <span class="hint">筛选后保留原始序号</span>
            <span class="spacer"></span>
            <button class="btn" @click="resetFilters">重置</button>
            <button class="btn primary" @click="applyFilters">筛选</button>
          </div>
        </div>
      </section>

      <div class="debug-columns">
        <section class="card debug-records-card">
          <div class="card-head">
            <div class="head-title">
              <h3>帧记录</h3>
              <span class="hint">{{ filteredRows.length }} / {{ frames.length }} 帧 · 悬停预览，点击固定</span>
            </div>
          </div>
          <div ref="listRef" class="debug-list" @mouseleave="onListLeave" @scroll.passive="onListScroll">
            <table class="debug-table">
              <colgroup>
                <col style="width: 56px" /><col style="width: 112px" /><col style="width: 88px" />
                <col style="width: 104px" /><col style="width: 54px" /><col style="width: 52px" />
                <col style="width: 62px" /><col /><col style="width: 152px" />
              </colgroup>
              <thead><tr><th>序号</th><th :title="PARSE_TIME_HINT">解析时间</th><th>设备标识</th><th>模板</th><th>方向</th><th>长度</th><th>CRC</th><th>报文</th><th>异常说明</th></tr></thead>
              <tbody @mouseleave="onListLeave">
                <tr v-if="topSpacerH > 0" class="debug-spacer" :style="{ height: topSpacerH + 'px' }" aria-hidden="true"><td colspan="9"></td></tr>
                <tr
                  v-for="row in visibleRows" :key="row.index"
                  class="debug-row" :class="{ 'debug-selected': selectedRow?.index === row.index }"
                  tabindex="0" :aria-label="`选择第 ${row.index + 1} 帧`"
                  @click="pickFrame(row)" @mouseenter="onRowEnter(row)"
                  @keydown.enter.prevent="pickFrame(row)" @keydown.space.prevent="pickFrame(row)"
                >
                  <td class="mono" :title="String(row.index + 1)">{{ row.index + 1 }}</td>
                  <td :title="`${parseTimeText(row.frame)} · ${PARSE_TIME_HINT}`">
                    <div class="mono debug-time">{{ parseTimeText(row.frame).split(' ')[1] || '—' }}</div>
                    <div class="debug-date">{{ parseTimeText(row.frame).split(' ')[0] }}</div>
                  </td>
                  <td class="mono" :title="row.frame.deviceIdText || '—'">{{ row.frame.deviceIdText || '—' }}</td>
                  <td :title="[row.frame.templateName, row.frame.templateId].filter(Boolean).join(' · ')">{{ row.frame.templateName || row.frame.templateId || '未匹配' }}</td>
                  <td :title="row.frame.direction || '—'"><span v-if="row.frame.direction" class="badge blue">{{ row.frame.direction }}</span><span v-else class="hint">—</span></td>
                  <td class="mono" :title="`${row.frame.length} B`">{{ row.frame.length }}</td>
                  <td :title="row.frame.crcStatus || '未启用 CRC 校验'">
                    <span v-if="row.frame.crcStatus" class="badge" :class="row.frame.crcStatus === 'ok' ? 'ok' : 'err'">{{ row.frame.crcStatus === 'ok' ? 'PASS' : 'FAIL' }}</span>
                    <span v-else class="hint">—</span>
                  </td>
                  <td class="mono debug-raw" :title="row.frame.rawHex || ''">{{ row.frame.rawHex || '—' }}</td>
                  <td class="debug-error" :class="{ 'debug-bad': hasError(row.frame) }" :title="errText(row.frame)">{{ errText(row.frame) }}</td>
                </tr>
                <tr v-if="bottomSpacerH > 0" class="debug-spacer" :style="{ height: bottomSpacerH + 'px' }" aria-hidden="true"><td colspan="9"></td></tr>
                <tr v-if="!filteredRows.length"><td colspan="9"><div class="debug-empty">没有符合条件的解析结果，请调整筛选条件</div></td></tr>
              </tbody>
            </table>
          </div>
        </section>
        <section class="card debug-detail-card">
          <div class="card-head">
            <div class="head-title">
              <h3>帧解析详情</h3>
              <span v-if="displayRow" class="hint">序号 {{ displayRow.index + 1 }} · {{ previewing ? '悬浮预览 · 点击固定' : '已选帧' }}</span>
              <span class="hint">支持复制 HEX；位明细可展开</span>
            </div>
          </div>
          <div ref="detailRef" class="card-body debug-detail-body">
            <div v-if="displayRow" class="hint debug-time-hint" :title="PARSE_TIME_HINT">时间为本次解析时间，非原始日志时间</div>
            <FrameView v-if="displayRow" :frame="displayRow.frame" />
            <div v-else class="debug-empty">从帧记录中选择一条，查看完整字段解析</div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FrameView from '../components/FrameView.vue'
import { get, post, fmtTime } from '../api'
import { store, showToast } from '../store'
import { UP_FRAME, DOWN_FRAME, SAMPLE_TEXT } from '../samples'
import { parseSummary, sourceProfile } from '../collector/frameReview.js'

const props = defineProps({ source: { type: Object, default: null } })
const emit = defineEmits(['navigate'])
const protocols = ref([])
const protocolHint = ref('')
const protocolId = ref('')
const text = ref(props.source?.rawHex || SAMPLE_TEXT)
const parsing = ref(false)
const frames = ref([])
const summary = ref('')
const ROW_H = 32
const HEADER_H = 28
const OVERSCAN = 8
const HOVER_DELAY_MS = 110
const SCROLL_IDLE_MS = 180
const PARSE_TIME_HINT = '后端统一记录本次解析时间，并非从原始日志提取的时间'
const selectedRow = ref(null)
const hoverRow = ref(null)
const listRef = ref(null)
const detailRef = ref(null)
const scrollTop = ref(0)
const viewportH = ref(600)
const deviceFilter = ref('')
const templateFilter = ref('')
const directionFilter = ref('')
const keywordInput = ref('')
const onlyError = ref(false)
const appliedFilters = ref(emptyFilters())
let hoverTimer = 0
let clearTimer = 0
let scrollTimer = 0
let scrollRaf = 0
let listScrolling = false
let resizeObserver = null

// 使用本地原始序号关联选择与预览，不修改解析结果的真实 id。
const rows = computed(() => frames.value.map((frame, index) => ({ frame, index })))
const deviceOptions = computed(() => [...new Set(frames.value.map(f => f.deviceIdText).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
const templateOptions = computed(() => {
  const options = new Map()
  for (const frame of frames.value) {
    if (frame.templateId && !options.has(frame.templateId)) options.set(frame.templateId, frame.templateName || frame.templateId)
  }
  return [...options].map(([id, name]) => ({ id, name }))
})
const directionOptions = computed(() => [...new Set(frames.value.map(f => f.direction).filter(Boolean))])
const filteredRows = computed(() => {
  const filters = appliedFilters.value
  return rows.value.filter(({ frame }) => {
    if (filters.deviceIdText && frame.deviceIdText !== filters.deviceIdText) return false
    if (filters.templateId && frame.templateId !== filters.templateId) return false
    if (filters.direction && frame.direction !== filters.direction) return false
    if (filters.onlyError && !hasError(frame)) return false
    if (!filters.keyword) return true
    const searchText = [
      frame.rawHex, frame.deviceIdText, frame.templateId, frame.templateName, errText(frame),
      ...(frame.fields || []).flatMap(field => [field.name, field.main, field.sub, field.note])
    ].join('\n').toLowerCase()
    return searchText.includes(filters.keyword)
  })
})
const visibleRange = computed(() => {
  const count = filteredRows.value.length
  const offset = Math.max(0, scrollTop.value - HEADER_H)
  const start = Math.min(count, Math.max(0, Math.floor(offset / ROW_H) - OVERSCAN))
  const end = Math.min(count, Math.ceil((offset + viewportH.value) / ROW_H) + OVERSCAN)
  return { start, end: Math.max(start, end) }
})
const visibleRows = computed(() => filteredRows.value.slice(visibleRange.value.start, visibleRange.value.end))
const topSpacerH = computed(() => visibleRange.value.start * ROW_H)
const bottomSpacerH = computed(() => (filteredRows.value.length - visibleRange.value.end) * ROW_H)
const displayRow = computed(() => hoverRow.value || selectedRow.value)
const previewing = computed(() => hoverRow.value !== null && hoverRow.value.index !== selectedRow.value?.index)

function emptyFilters() {
  return { deviceIdText: '', templateId: '', direction: '', keyword: '', onlyError: false }
}

function hasError(frame) {
  return !!((frame.crcStatus && frame.crcStatus !== 'ok') || frame.errors?.length)
}

function errText(frame) {
  if (frame.errors?.length) return frame.errors.join('；')
  return frame.crcStatus && frame.crcStatus !== 'ok' ? 'CRC 校验失败' : '—'
}

function parseTimeText(frame) {
  return frame.timeText || fmtTime(frame.timestamp)
}

async function applyFilters() {
  stopHoverTimers()
  hoverRow.value = null
  appliedFilters.value = {
    deviceIdText: deviceFilter.value,
    templateId: templateFilter.value,
    direction: directionFilter.value,
    keyword: keywordInput.value.trim().toLowerCase(),
    onlyError: onlyError.value
  }
  selectedRow.value = filteredRows.value[0] || null
  scrollTop.value = 0
  await nextTick()
  if (listRef.value) {
    listRef.value.scrollTop = 0
    listRef.value.scrollLeft = 0
  }
  if (detailRef.value) {
    detailRef.value.scrollTop = 0
    detailRef.value.scrollLeft = 0
  }
  syncViewport()
}

function resetFilters() {
  deviceFilter.value = ''
  templateFilter.value = ''
  directionFilter.value = ''
  keywordInput.value = ''
  onlyError.value = false
  return applyFilters()
}

function pickFrame(row) {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  selectedRow.value = row
  hoverRow.value = null
}

function onRowEnter(row) {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  if (listScrolling) return
  hoverTimer = setTimeout(() => {
    if (!listScrolling) hoverRow.value = row.index === selectedRow.value?.index ? null : row
  }, HOVER_DELAY_MS)
}

function onListLeave() {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  clearTimer = setTimeout(() => { hoverRow.value = null }, 90)
}

function syncViewport() {
  const el = listRef.value
  if (!el) return
  viewportH.value = el.clientHeight || viewportH.value
  scrollTop.value = el.scrollTop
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
  })
}

function stopHoverTimers() {
  clearTimeout(hoverTimer)
  clearTimeout(clearTimer)
  clearTimeout(scrollTimer)
  if (scrollRaf) cancelAnimationFrame(scrollRaf)
  scrollRaf = 0
  listScrolling = false
}

watch(listRef, el => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!el) return
  resizeObserver = new ResizeObserver(syncViewport)
  resizeObserver.observe(el)
  syncViewport()
}, { flush: 'post' })

onBeforeUnmount(() => {
  stopHoverTimers()
  resizeObserver?.disconnect()
})

function fill(v) {
  text.value = v
}

watch([text, protocolId], () => {
  frames.value = []
  summary.value = ''
})

async function parse() {
  if (!protocolId.value || parsing.value) return
  if (!text.value.trim()) { showToast('请先粘贴或载入报文内容'); return }
  parsing.value = true
  try {
    const request = { protocolId: protocolId.value, text: text.value }
    const res = await post('/api/parse', request)
    if (request.text !== text.value || request.protocolId !== protocolId.value) return
    frames.value = res.frames || []
    await resetFilters()
    summary.value = parseSummary(res.protocolName, frames.value)
  } catch (e) {
    showToast('解析失败：' + e.message)
  } finally {
    parsing.value = false
  }
}

onMounted(async () => {
  try {
    const doc = await get('/api/protocols')
    protocols.value = doc.profiles || []
    const source = props.source
    if (source) {
      const profile = sourceProfile(source, protocols.value)
      if (profile) {
        protocolId.value = profile.id
        protocolHint.value = (source.protocolId ? '采集协议 · ' : '按历史模板推断 · ') + profile.name
      } else {
        protocolHint.value = '无法唯一确定采集协议，请手动选择'
      }
    } else {
      protocolId.value = protocols.value.some(p => p.id === doc.activeProfile) ? doc.activeProfile : (protocols.value[0]?.id || '')
    }
    const map = {}
    for (const p of protocols.value) map[p.id] = p.name
    store.protocolNames = map
    if (source && protocolId.value) await parse()
  } catch (e) { showToast('加载协议失败：' + e.message) }
})
</script>

<style scoped>
.history-source, .btn-row .badge { flex-wrap: wrap; white-space: normal; height: auto; overflow-wrap: anywhere; }
.debug-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 14px;
  height: clamp(480px, calc(100vh - 400px), 760px);
}
.debug-records-card,
.debug-detail-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
.debug-records-card > .card-head,
.debug-detail-card > .card-head { flex: 0 0 auto; flex-wrap: wrap; }
.debug-columns .head-title { overflow-wrap: anywhere; }
.debug-list,
.debug-detail-body { flex: 1; min-height: 0; overflow: auto; }
.debug-toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
.debug-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-2); cursor: pointer; }
.debug-check input { width: 15px; height: 15px; padding: 0; accent-color: var(--accent-solid); }
.debug-table { min-width: 980px; table-layout: fixed; }
.debug-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  box-sizing: border-box;
  height: 28px;
  padding: 0 10px;
  font-size: 11px;
}
.debug-table .debug-row { height: 32px; cursor: pointer; }
.debug-table .debug-row td {
  box-sizing: border-box;
  height: 32px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.debug-row:hover td { background: var(--bg-hover); }
.debug-row.debug-selected td { background: var(--accent-soft); }
.debug-row.debug-selected td:first-child { box-shadow: inset 2px 0 0 var(--accent); }
.debug-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.debug-table .debug-spacer td { padding: 0; border: 0; line-height: 0; }
.debug-table .badge { height: 17px; padding: 0 6px; border-radius: 4px; font-size: 10px; }
.debug-time { font-size: 11px; line-height: 1.25; color: var(--text); }
.debug-date { font-size: 9.5px; line-height: 1.15; color: var(--muted-2); }
.debug-table .debug-raw { font-size: 10.5px; color: var(--raw-text); }
.debug-table .debug-error { color: var(--muted); }
.debug-table .debug-error.debug-bad { color: var(--err-text); }
.debug-time-hint { margin-bottom: 10px; }
.debug-empty { padding: 28px; text-align: center; color: var(--muted); }
@media (max-width: 1180px) {
  .debug-columns { grid-template-columns: minmax(0, 1fr); height: auto; }
  .debug-records-card { height: 440px; }
  .debug-detail-card { height: 520px; }
}
@media (max-width: 760px) {
  .debug-records-card { height: 380px; }
  .debug-detail-card { height: 480px; }
}
</style>

