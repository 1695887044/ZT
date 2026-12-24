<script setup>
import { computed, ref, watch } from 'vue'
import { RACK_MOUNTS, rackMountRange, rackMarkerError } from '../components/track-models/pinRackAttachments.js'

const props = defineProps({ markers: { type: Array, required: true } })
const emit = defineEmits(['preview', 'focus', 'save', 'cancel'])
const rows = ref(props.markers.map(item => ({ ...item })))
const index = ref(Math.max(0, rows.value.findIndex(row => row.kind === 'photoelectric')))
const selected = computed(() => rows.value[index.value])
const mount = computed(() => RACK_MOUNTS[selected.value?.kind])
const limits = computed(() => rackMountRange(selected.value.kind))
const feedback = ref('')
const error = computed(() => rackMarkerError(rows.value))
watch(rows, () => {
  feedback.value = ''
  if (!error.value) emit('preview', rows.value)
}, { deep: true })

function add(kind) {
  if (error.value) return
  const side = selected.value?.side || 'left'
  const length = RACK_MOUNTS[kind].length
  const same = rows.value.filter(row => row.side === side && RACK_MOUNTS[row.kind].anchor === RACK_MOUNTS[kind].anchor).sort((a, b) => a.offset - b.offset)
  const { min, max } = rackMountRange(kind)
  let offset = min
  for (const row of same) {
    const spacing = (length + RACK_MOUNTS[row.kind].length) / 2
    if (row.offset >= offset + spacing) break
    offset = row.offset + spacing
  }
  if (offset > max) {
    feedback.value = '这一侧没有足够的连续空间，请先调整已有附件的位置。'
    return
  }
  let n = 1
  const prefix = { mark: 'Mark-', qrcode: 'QR-', rfid: 'RFID-', photoelectric: 'PE-' }[kind]
  while (rows.value.some(row => row.id.trim() === prefix + String(n).padStart(2, '0'))) n++
  rows.value.push({ id: prefix + String(n).padStart(2, '0'), kind, offset, side })
  index.value = rows.value.length - 1
}
function remove() {
  rows.value.splice(index.value, 1)
  index.value = Math.max(0, index.value - 1)
}
</script>

<template>
  <section class="rack-editor" aria-label="安装属性">
    <div class="line">
      <strong>安装属性</strong>
      <button v-for="(spec, kind) in RACK_MOUNTS" :key="kind" :data-add-rack="kind" type="button" class="btn small" :disabled="!!error" @click="add(kind)">＋ {{ spec.label }}</button>
    </div>
    <div v-if="selected" class="fields">
      <label>已装附件<select v-model="index" data-rack-list @change="feedback = ''">
        <option v-for="(row, i) in rows" :key="i" :value="i">{{ RACK_MOUNTS[row.kind].label }} · {{ row.id }} · {{ row.offset }} mm</option>
      </select></label>
      <label>编号<input v-model.trim="selected.id" data-rack-id maxlength="80" /></label>
      <label>安装侧<select v-model="selected.side" data-rack-side><option value="left">左侧</option><option value="right">右侧</option></select></label>
      <label>中心里程 (mm)<input v-model.number="selected.offset" data-rack-offset type="number" :min="limits.min" :max="limits.max" step="any" /></label>
    </div>
    <template v-if="selected">
      <div class="line">
        <span>{{ mount.face }}{{ mount.thickness ? ' · 支架厚 ' + mount.thickness + ' mm' : '' }}</span>
        <input v-model.number="selected.offset" class="slider" type="range" aria-label="沿轨移动" :min="limits.min" :max="limits.max" step="0.5" />
        <button type="button" data-rack-focus class="btn small" :disabled="!!error" @click="emit('focus', selected)">查看近景</button>
        <button type="button" class="btn small" data-rack-remove @click="remove">移除</button>
      </div>
    </template>
    <div class="line">
      <span v-if="error || feedback" class="message" role="alert">{{ error || feedback }}</span>
      <span v-else>从轨道起点量到附件中心，面向终点区分左右。仅保存在本机浏览器。</span>
      <button type="button" class="btn small" data-rack-cancel @click="emit('cancel')">取消</button>
      <button type="button" class="btn small primary" data-rack-save :disabled="!!error" @click="emit('save', rows)">保存安装</button>
    </div>
  </section>
</template>

<style scoped>
.rack-editor { display:grid; gap:12px; background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:14px; font-size:12px; color:var(--text-2) }
.line { display:flex; align-items:center; flex-wrap:wrap; gap:8px }
.line strong { margin-right:auto; font-size:14px; color:var(--text) }
.fields { display:grid; grid-template-columns:2fr 1.2fr 1fr 1.2fr; gap:10px }
.fields label { display:grid; min-width:0; gap:4px }
.fields input,.fields select { min-width:0; width:100% }
.slider { flex:1; min-width:90px; width:120px; padding:0; accent-color:var(--accent) }
.line:last-child span { margin-right:auto }
.message { color:var(--err-text) }
@media(max-width:960px){ .fields { grid-template-columns:1fr 1fr } }
</style>
