<template>
  <div class="batch" data-install-batch>
    <div class="line">
      <strong>批量添加 RFID</strong>
      <button class="btn small ghost" type="button" data-batch-back @click="emit('back')">返回</button>
    </div>
    <div class="modes" aria-label="编号方式">
      <button v-for="(text, id) in modes" :key="id" type="button" :data-batch-mode="id" :aria-pressed="form.mode === id" @click="form.mode = id">{{ text }}</button>
    </div>
    <template v-if="form.mode === 'auto'">
      <label>起始编号<input v-model="form.first" maxlength="80" placeholder="例如 2C000104" data-batch-first /></label>
      <label>递增规则<select v-model="form.rule" data-batch-rule>
        <option value="hex">十六进制 · 09 → 0A</option>
        <option value="decimal">末尾十进制 · 09 → 10</option>
      </select></label>
    </template>
    <template v-if="form.mode === 'import'">
      <textarea :value="form.source" rows="3" data-batch-source aria-label="RFID 编号清单" placeholder="粘贴编号，以换行、空格或逗号分隔" @input="updateSource($event.target.value)" />
      <div class="line">
        <button class="btn small" type="button" @click="fileInput.click()">选择文件</button>
        <small>TXT / CSV / JSON · ≤ 1 MB</small>
        <input ref="fileInput" type="file" accept=".txt,.csv,.json" hidden @change="loadFile" />
      </div>
      <small>按清单顺序提取编号和备注。路径、侧别及里程统一按下方设置重新排列。</small>
    </template>
    <div class="pair">
      <label v-if="form.mode !== 'import'">张数<input v-model.number="form.count" type="number" min="1" :max="BATCH_LIMIT" step="1" data-batch-count /></label>
      <label v-else>清单张数<output>{{ plan.rows.length }} 张</output></label>
      <label>等间距 (mm)<input v-model.number="form.spacing" type="number" min="0" step="any" data-batch-spacing /></label>
    </div>
    <label v-if="paths.length > 1">路径<select v-model="form.pathId" data-batch-path>
      <option v-for="p in paths" :key="p.id" :value="p.id">{{ p.label }}</option>
    </select></label>
    <label v-if="plate.mounts.rfid.sided">安装面<select v-model="form.side" data-batch-side>
      <option value="left">左侧 · {{ plate.mounts.rfid.face }}</option><option value="right">右侧 · {{ plate.mounts.rfid.face }}</option>
    </select></label>
    <div class="start">
      <div class="line">
        <label>起点 (mm)<input v-model.number="form.startOffset" type="number" :min="limits.min" :max="plan.startRange?.max ?? limits.max" step="any" placeholder="图上选点或输入" data-batch-start @input="cancelPick" /></label>
        <button v-if="picking" class="btn small" type="button" data-batch-cancel-pick @click="cancelPick">取消选点</button>
        <button v-else-if="hasStart" class="btn small" type="button" data-batch-pick :disabled="!!setupError" @click="picking = true">重新选点</button>
      </div>
      <small v-if="plan.startRange">起点范围 {{ plan.startRange.min }}–{{ plan.startRange.max }} mm · 沿轨向终点排列</small>
      <small v-else>沿轨向终点排列 · 可安装 {{ limits.min }}–{{ limits.max }} mm</small>
      <button v-if="!hasStart && !picking" class="btn primary" type="button" data-batch-pick :disabled="!!setupError" @click="picking = true">在 3D 轨道上选起点</button>
      <b v-if="picking" role="status">点击画面中的青色区域，确定第一张卡的位置</b>
      <button v-show="locked" class="btn primary" type="button" data-batch-add :disabled="!locked || !!message" @click="confirm">加入草稿 · {{ plan.rows.length }} 张</button>
    </div>
    <p v-if="message" role="alert">{{ message }}</p>
    <p v-else-if="plan.rows.length > 1 && form.spacing < cardLength" class="warn">卡片沿轨长 {{ cardLength }} mm，当前间距可能使卡片重叠。</p>
    <div class="line summary"><b>{{ form.mode === 'custom' ? '逐张填写' : '预览' }} · {{ plan.rows.length }} 张</b><small>{{ locked ? '里程' : '距首张' }} (mm)</small></div>
    <div v-if="plan.rows.length" class="items" :key="form.mode">
      <div v-for="(row, index) in plan.rows" :key="index" class="item" :class="{ over: row.offset < limits.min || row.offset > limits.max }" data-batch-row>
        <small>{{ index + 1 }}</small>
        <input v-if="form.mode === 'custom'" v-model="form.customIds[index]" :aria-label="'第 ' + (index + 1) + ' 张编号'" :data-batch-id="index" placeholder="填写编号" maxlength="80" />
        <span v-else>{{ row.id }}</span>
        <span>{{ row.offset == null ? '—' : locked ? row.offset : '+' + Number((row.offset - limits.min).toFixed(6)) }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BATCH_LIMIT, planRfidBatch } from './rfidInstallation.js'
import { RFID_CARD_MM } from '../track-models/trackAttachments.js'

const props = defineProps({ paths: Array, currentPath: Object, side: String, installed: Array, plate: Object, validate: Function })
const cardLength = props.plate.mounts.rfid.length ?? RFID_CARD_MM.length
const emit = defineEmits(['back', 'add', 'preview'])
const modes = { auto: '自动生成', custom: '逐张填写', import: '导入清单' }
const gap = Math.min(100, Math.floor(props.currentPath.lengthMm / 6)) || 1
const form = reactive({
  mode: 'auto', first: '', count: 5, rule: 'hex', customIds: [], source: '',
  startOffset: '', spacing: gap, side: props.side || 'left', pathId: props.currentPath.id
})
const path = computed(() => props.paths.find(p => p.id === form.pathId))
const limits = computed(() => props.plate.range(path.value.lengthMm, 'rfid'))
const picking = ref(false)
const hasStart = computed(() => form.startOffset !== '')
const locked = computed(() => hasStart.value && !picking.value)
// 未选起点时只排相对里程。起始边界仅用于计算整批跨度，不写入表单和草稿。
const planAt = startOffset => planRfidBatch(props.paths, props.installed, { ...form, startOffset }, props.plate)
const layout = computed(() => planAt(limits.value.min))
const plan = computed(() => locked.value ? planAt(form.startOffset) : layout.value)
const fileInput = ref(null)
const fileStatus = ref('')
const setupError = computed(() => (form.mode === 'import' && fileStatus.value) || layout.value.error)
const message = computed(() => (form.mode === 'import' && fileStatus.value) || plan.value.error || (locked.value && props.validate(plan.value.rows)))
watch(path, () => { form.startOffset = '' })
watch(setupError, error => { if (error) cancelPick() })
watch(() => {
  if (message.value || (!picking.value && !locked.value)) return null
  return { picking: picking.value, range: plan.value.startRange, markers: plan.value.rows }
}, value => emit('preview', value))
function pickStart(offset) {
  if (!picking.value || message.value) return
  form.startOffset = offset
  cancelPick()
}
function cancelPick() { picking.value = false }
function confirm() {
  if (locked.value && !message.value) emit('add', plan.value.rows)
}
defineExpose({ pickStart, cancelPick })
let revision = 0
function updateSource(text) {
  revision++
  form.source = text
  fileStatus.value = ''
}
async function loadFile(event) {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  const current = ++revision
  fileStatus.value = '正在读取清单…'
  try {
    if (file.size > 1024 * 1024) throw new Error('文件超过 1 MB，请拆分后导入。')
    const text = await file.text()
    if (current === revision) updateSource(text)
  } catch (error) {
    if (current === revision) fileStatus.value = '无法读取文件。' + error.message
  }
}
</script>

<style scoped>
.batch { padding: 16px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.line { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
strong { font-size: 14px; color: var(--text); }
.modes { display: flex; padding: 3px; background: var(--bg-subtle); border: 1px solid var(--line); border-radius: 9px; }
.modes button { flex: 1; border-radius: 6px; font-size: 12px; padding: 7px 0; background: transparent; color: var(--text-2); border: 0; cursor: pointer; }
.modes button[aria-pressed=true] { background: var(--accent-solid); color: white; }
label { display: grid; grid-template-columns: 68px minmax(0, 1fr); align-items: center; }
input, textarea, select { min-width: 0; font-size: 12px; padding: 6px 8px; width: 100%; }
input, select { height: 32px; }
textarea { resize: vertical; }
input[hidden] { display: none; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.pair label { grid-template-columns: minmax(0, 1fr); gap: 4px; }
output { display: flex; align-items: center; height: 32px; font-weight: 600; }
.start { padding: 10px; display: grid; gap: 7px; background: var(--accent-soft); border: 1px solid var(--accent-border); border-radius: 9px; }
.start label { grid-template-columns: 60px minmax(0,1fr); flex: 1; min-width: 0; }
.start b { color: var(--accent-text); line-height: 1.6; }
small { font-size: 11px; color: var(--muted); line-height: 1.5; }
.summary { padding-top: 12px; border-top: 1px solid var(--line); }
.items { max-height: clamp(110px, 21vh, 230px); overflow-y: auto; }
.item { display: grid; grid-template-columns: 26px minmax(0,1fr) auto; align-items: center; gap: 6px; font: 12px var(--font-mono); padding: 5px 4px; }
.item:nth-child(odd) { background: var(--bg-subtle); }
.item span { overflow-wrap: anywhere; }
.item input { height: 27px; }
p, .over { color: var(--err-text); margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.warn { color: var(--warn-text); }
</style>
