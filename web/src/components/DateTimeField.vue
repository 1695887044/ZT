<template>
  <div ref="rootRef" class="dt-root">
    <button
      type="button"
      class="dt-trigger"
      :class="{ open, 'is-empty': !modelValue }"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="dt-text">{{ modelValue ? displayText : placeholder }}</span>
      <svg class="dt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M3 10h18M8 3v4M16 3v4" stroke-linecap="round" />
      </svg>
    </button>

    <div v-if="open" class="dt-panel" role="dialog" aria-label="选择日期时间">
      <div class="dt-head">
        <button type="button" class="dt-nav" title="上一年" @click="shiftMonth(-12)">«</button>
        <button type="button" class="dt-nav" title="上一月" @click="shiftMonth(-1)">‹</button>
        <span class="dt-title">{{ viewYear }}年{{ pad2(viewMonth + 1) }}月</span>
        <button type="button" class="dt-nav" title="下一月" @click="shiftMonth(1)">›</button>
        <button type="button" class="dt-nav" title="下一年" @click="shiftMonth(12)">»</button>
      </div>

      <div class="dt-weekdays">
        <span v-for="w in WEEKDAYS" :key="w">{{ w }}</span>
      </div>

      <div class="dt-days">
        <button
          v-for="cell in calendarDays"
          :key="cell.key"
          type="button"
          class="dt-day"
          :class="{ muted: !cell.inMonth, today: isToday(cell), selected: isSelectedDate(cell) }"
          @click="selectDate(cell)"
        >
          {{ cell.day }}
        </button>
      </div>

      <div class="dt-time-row">
        <span class="dt-time-label">时间</span>
        <select v-model.number="hour" class="dt-time-select" aria-label="时" @change="applyTime">
          <option v-for="h in HOURS" :key="h" :value="h">{{ pad2(h) }}</option>
        </select>
        <span class="dt-colon">:</span>
        <select v-model.number="minute" class="dt-time-select" aria-label="分" @change="applyTime">
          <option v-for="m in SIXTIES" :key="m" :value="m">{{ pad2(m) }}</option>
        </select>
        <span class="dt-colon">:</span>
        <select v-model.number="second" class="dt-time-select" aria-label="秒" @change="applyTime">
          <option v-for="s in SIXTIES" :key="s" :value="s">{{ pad2(s) }}</option>
        </select>
      </div>

      <div class="dt-foot">
        <button type="button" class="dt-link" @click="clearValue">清除</button>
        <span class="spacer"></span>
        <button type="button" class="btn small" @click="setToday">今天</button>
        <button type="button" class="btn small" @click="setNow">现在</button>
        <button type="button" class="btn small primary" @click="close">确定</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '不限（点击选择）' }
})
const emit = defineEmits(['update:modelValue'])

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const SIXTIES = Array.from({ length: 60 }, (_, i) => i)

const rootRef = ref(null)
const open = ref(false)
const viewYear = ref(new Date().getFullYear())
const viewMonth = ref(new Date().getMonth())
const hour = ref(0)
const minute = ref(0)
const second = ref(0)

function pad2(n) {
  return String(n).padStart(2, '0')
}

function parseValue(value) {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(value))
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0))
    if (!Number.isNaN(d.getTime())) return d
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const displayText = computed(() => {
  const d = parseValue(props.modelValue)
  if (!d) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
})

const calendarDays = computed(() => {
  const first = new Date(viewYear.value, viewMonth.value, 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(viewYear.value, viewMonth.value, 1 - offset)
  const cells = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    cells.push({
      key: `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`,
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      inMonth: d.getMonth() === viewMonth.value && d.getFullYear() === viewYear.value
    })
  }
  return cells
})

function syncFromModel() {
  const parsed = parseValue(props.modelValue)
  const base = parsed || new Date()
  viewYear.value = base.getFullYear()
  viewMonth.value = base.getMonth()
  hour.value = parsed ? base.getHours() : 0
  minute.value = parsed ? base.getMinutes() : 0
  second.value = parsed ? base.getSeconds() : 0
}

function sameDay(a, cell) {
  return a.getFullYear() === cell.year && a.getMonth() === cell.month && a.getDate() === cell.day
}

function isSelectedDate(cell) {
  const d = parseValue(props.modelValue)
  return !!d && sameDay(d, cell)
}

function isToday(cell) {
  return sameDay(new Date(), cell)
}

function makeValue(y, m, d) {
  return `${y}-${pad2(m + 1)}-${pad2(d)}T${pad2(hour.value)}:${pad2(minute.value)}:${pad2(second.value)}`
}

function shiftMonth(delta) {
  const d = new Date(viewYear.value, viewMonth.value + delta, 1)
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
}

function selectDate(cell) {
  viewYear.value = cell.year
  viewMonth.value = cell.month
  emit('update:modelValue', makeValue(cell.year, cell.month, cell.day))
}

function applyTime() {
  const base = parseValue(props.modelValue) || new Date()
  emit('update:modelValue', makeValue(base.getFullYear(), base.getMonth(), base.getDate()))
}

function setToday() {
  const now = new Date()
  viewYear.value = now.getFullYear()
  viewMonth.value = now.getMonth()
  emit('update:modelValue', makeValue(now.getFullYear(), now.getMonth(), now.getDate()))
}

function setNow() {
  const now = new Date()
  viewYear.value = now.getFullYear()
  viewMonth.value = now.getMonth()
  hour.value = now.getHours()
  minute.value = now.getMinutes()
  second.value = now.getSeconds()
  emit('update:modelValue', makeValue(now.getFullYear(), now.getMonth(), now.getDate()))
}

function clearValue() {
  emit('update:modelValue', '')
  close()
}

function close() {
  open.value = false
}

function toggle() {
  if (open.value) {
    close()
    return
  }
  syncFromModel()
  open.value = true
}

function onDocPointerDown(e) {
  if (!open.value) return
  if (rootRef.value && !rootRef.value.contains(e.target)) close()
}

function onDocKeydown(e) {
  if (e.key === 'Escape' && open.value) close()
}

watch(() => props.modelValue, () => {
  if (open.value) syncFromModel()
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onDocKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKeydown)
})
</script>

<style scoped>
.dt-root {
  position: relative;
  width: 100%;
}
.dt-trigger {
  width: 100%;
  height: 34px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.dt-trigger:hover { border-color: var(--line-strong); }
.dt-trigger:focus-visible,
.dt-trigger.open {
  outline: none;
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.dt-trigger.is-empty .dt-text { color: var(--muted-2); }
.dt-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
.dt-icon {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  color: var(--muted);
}
.dt-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 80;
  width: 304px;
  max-width: calc(100vw - 24px);
  padding: 12px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow-lg);
}
.dt-head {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
}
.dt-nav {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-family: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.dt-nav:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.dt-title {
  flex: 1;
  text-align: center;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dt-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  margin-bottom: 4px;
}
.dt-weekdays span {
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: var(--muted);
}
.dt-days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  row-gap: 2px;
}
.dt-day {
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.dt-day:hover { background: var(--bg-hover); }
.dt-day.muted { color: var(--muted-2); }
.dt-day.today {
  box-shadow: inset 0 0 0 1px var(--accent-border);
  color: var(--accent-text);
  font-weight: 600;
}
.dt-day.selected {
  background: var(--accent-solid);
  color: #ffffff;
  font-weight: 600;
}
.dt-day.selected.today { box-shadow: none; }
.dt-time-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line-2);
}
.dt-time-label {
  margin-right: auto;
  font-size: 11.5px;
  color: var(--muted);
}
.dt-time-select {
  width: 52px;
  height: 28px;
  padding: 0 4px 0 6px;
  border-radius: 6px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  appearance: auto;
  cursor: pointer;
}
.dt-time-select:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.dt-colon {
  color: var(--muted);
  font-size: 12px;
}
.dt-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
}
.dt-link {
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--accent-text);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dt-link:hover { text-decoration: underline; }
</style>
