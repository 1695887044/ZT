<template>
  <section class="marker-fields" data-map-markers>
    <div class="marker-head"><b>轨道安装附件</b><span>{{ plate.name }}</span></div>
    <p class="marker-help">点击添加进入 3D 安装。可批量导入 RFID / 二维码、修改编号和精确里程。</p>
    <p v-if="!paths.length" class="marker-error">当前模块没有可标记的中心线路径，暂不能添加点位。</p>
    <div v-for="kind in kinds" :key="kind.id" class="marker-kind">
      <div class="marker-kind-head">
        <strong>{{ kind.label }} <small>{{ markers[kind.id].length }} · {{ plate.mounts[kind.id].face }}</small></strong>
        <div class="marker-kind-actions">
          <button v-if="kind.id === 'rfid' || kind.id === 'qrcode'" class="btn small ghost" type="button" :data-rfid-batch-toggle="kind.id === 'rfid' ? '' : undefined" :data-qrcode-batch-toggle="kind.id === 'qrcode' ? '' : undefined" :disabled="!paths.length" :aria-expanded="rfidImportOpen && importKind === kind.id" @click="toggleTagImport(kind.id)">批量导入</button>
          <button class="btn small ghost" type="button" :data-add-marker="kind.id" :disabled="!paths.length" @click="emit('install', kind.id)">＋ 3D 添加</button>
        </div>
      </div>
      <div v-if="kind.id === importKind && rfidImportOpen" class="rfid-import" :data-rfid-batch-import="kind.id === 'rfid' ? '' : undefined" :data-qrcode-batch-import="kind.id === 'qrcode' ? '' : undefined">
        <p class="marker-help">粘贴一串{{ importLabel }}，支持换行、逗号、分号、空格分隔；编号按原文保存，保留前导零和长编号。也可选择 TXT / CSV / JSON 文件。</p>
        <label>{{ importLabel }} 编号串<textarea v-model="rfidText" rows="4" :aria-label="importKind === 'rfid' ? 'RFID 批量内容' : '二维码 批量内容'" placeholder="000001, 000002, 000003" /></label>
        <label class="rfid-file">选择本地文件<input type="file" accept=".txt,.csv,.json,text/plain,text/csv,application/json" :aria-label="importKind === 'rfid' ? 'RFID 导入文件' : '二维码 导入文件'" @change="readRfidFile" /></label>
        <label>缺省路径
          <select v-model="rfidPath" :aria-label="importLabel + ' 导入路径'">
            <option v-for="path in paths" :key="path.id" :value="path.id">{{ path.id }} · {{ path.label }}</option>
          </select>
        </label>
        <div class="rfid-position-grid">
          <label>起始里程（mm）<input v-model="rfidStart" type="number" :min="importLimits.min" :max="importLimits.max" step="1" :aria-label="importLabel + ' 起始里程'" /></label>
          <label>间距（mm）<input v-model="rfidSpacing" type="number" min="0" step="1" :aria-label="importLabel + ' 布点间距'" /></label>
        </div>
        <p class="marker-help">仅有编号时，按上述起点与间距依次布点，导入后仍可逐项调整。路径范围 {{ importLimits.min }}–{{ importLimits.max }} mm。</p>
        <details class="rfid-format-help">
          <summary>带准确里程的导入格式</summary>
          <p>CSV 首行用 id,offset,pathId,label（后两列可省略）；JSON 可用编号字符串数组，或对象数组。长编号请始终加引号。</p>
          <pre>id,offset,pathId,label
000001,100,through,入口
000002,300,through,工位</pre>
        </details>
        <div class="marker-kind-actions">
          <button class="btn small" type="button" data-rfid-preview @click="previewRfidImport">预览解析</button>
          <button class="btn small primary" type="button" data-rfid-commit :disabled="!rfidPreview?.ok" @click="commitRfidImport">追加导入{{ rfidPreview?.ok ? ` ${rfidPreview.count} 个` : '' }}</button>
        </div>
        <div v-if="rfidPreview?.ok" class="rfid-preview" role="status">
          <b>{{ rfidPreview.format }} · 待追加 {{ rfidPreview.count }} 个{{ importLabel }}</b>
          <p v-if="rfidPreview.generatedCount">其中 {{ rfidPreview.generatedCount }} 个按起始里程与间距布点，请核对。</p>
          <ul><li v-for="item in rfidPreview.additions.slice(0, 5)" :key="item.id">{{ item.id }} · {{ item.pathId }} · {{ item.offset }} mm</li></ul>
          <small v-if="rfidPreview.count > 5">仅预览前 5 个；一次导入全部 {{ rfidPreview.count }} 个。</small>
        </div>
        <p v-if="rfidPreview && !rfidPreview.ok" class="marker-error" role="alert">{{ rfidPreview.error }}</p>
        <p v-if="rfidStatus" class="rfid-success" role="status">{{ rfidStatus }}</p>
      </div>
      <p v-if="!markers[kind.id].length" class="marker-empty">尚未配置{{ kind.label }}点位</p>
      <div v-for="(marker, index) in markers[kind.id].slice(0, visibleCounts[kind.id])" :key="marker.id" class="marker-row" :data-marker-id="marker.id">
        <label>编号<input :value="marker.id" maxlength="80" @change="changeMarker(kind.id, index, 'id', $event)" /></label>
        <label>路径
          <select :value="marker.pathId" @change="changeMarker(kind.id, index, 'pathId', $event)">
            <option v-for="path in paths" :key="path.id" :value="path.id">{{ path.id }} · {{ path.label }}</option>
          </select>
        </label>
        <label>沿轨里程（mm）<input type="number" v-bind="limits[kind.id][marker.pathId]" step="any" :value="marker.offset" @change="changeMarker(kind.id, index, 'offset', $event)" /></label>
        <small class="marker-range">路径范围 {{ limits[kind.id][marker.pathId].min }}–{{ limits[kind.id][marker.pathId].max }} mm</small>
        <small class="marker-range" v-if="plate.mounts[kind.id].sided">{{ marker.side === 'right' ? '右侧' : '左侧' }} · {{ marker.anchor === 'rail-underside' ? '旧图底装' : plate.mounts[kind.id].face }}</small>
        <label>备注<input :value="marker.label" maxlength="160" placeholder="可留空" @change="changeMarker(kind.id, index, 'label', $event)" /></label>
        <div class="marker-kind-actions">
          <SignReference :target="{ key: markerKey(instance,kind.id,marker), id: marker.id, mode: 'timed' }" />
          <button class="btn small danger" type="button" :data-remove-marker="marker.id" @click="removeMarker(kind.id, index)">删除点位</button>
        </div>
      </div>
      <button v-if="markers[kind.id].length > visibleCounts[kind.id]" class="btn small ghost marker-show-more" type="button" @click="visibleCounts[kind.id] += 20">再显示 20 个（还有 {{ markers[kind.id].length - visibleCounts[kind.id] }} 个）</button>
    </div>
    <p v-if="error || markerCheck.error" class="marker-error" role="alert">{{ error || markerCheck.error }}</p>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { MAP_MARKER_KINDS, getModule, mapMarkerPaths, validateMapMarkers } from '../track-models/trackRegistry.js'
import { prepareRfidBatchImport } from './mapEditorRfidImport.js'
import SignReference from '../signs/SignReference.vue'
import { markerKey } from '../signs/signModel.js'

const props = defineProps({ instance: { type: Object, required: true }, lineItems: Array })
const emit = defineEmits(['change', 'install'])
const kinds = [
  { id: 'rfid', label: 'RFID' },
  { id: 'qrcode', label: '二维码' },
  { id: 'mark', label: 'Mark' },
  { id: 'photoelectric', label: '光电' }
]
const error = ref('')
const paths = computed(() => mapMarkerPaths(props.instance))
const plate = computed(() => getModule(props.instance.moduleId, props.instance.plateId).railPlate)
const limits = computed(() => Object.fromEntries(MAP_MARKER_KINDS.map(kind => [kind,
  Object.fromEntries(paths.value.map(path => [path.id, plate.value.range(path.lengthMm, kind)]))
])))
const markerCheck = computed(() => validateMapMarkers(props.instance))
const markers = computed(() => markerCheck.value.markers || Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, []])))
const visibleCounts = reactive(Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, 20])))
const rfidImportOpen = ref(false)
const importKind = ref('rfid')
const importLabel = computed(() => importKind.value === 'qrcode' ? '二维码' : 'RFID')
const rfidText = ref('')
const rfidPath = ref('')
const importLimits = computed(() => limits.value[importKind.value][rfidPath.value] || { min: 0, max: 0 })
const rfidStart = ref('0')
const rfidSpacing = ref('100')
const rfidPreview = ref(null)
const rfidStatus = ref('')
let fileReadRevision = 0
function toggleTagImport(kind) {
  const show = !rfidImportOpen.value || importKind.value !== kind
  importKind.value = kind
  if (Number(rfidStart.value) < importLimits.value.min) rfidStart.value = String(importLimits.value.min)
  rfidImportOpen.value = show
  rfidPreview.value = null
  rfidStatus.value = ''
  rfidText.value = ''
  error.value = ''
  fileReadRevision++
}
watch(() => props.instance.id, () => {
  error.value = ''
  rfidText.value = ''
  rfidPreview.value = null
  rfidStatus.value = ''
  fileReadRevision++
  for (const kind of MAP_MARKER_KINDS) visibleCounts[kind] = 20
})
watch(paths, (value) => {
  if (!value.some((path) => path.id === rfidPath.value)) rfidPath.value = value[0]?.id || ''
  rfidPreview.value = null
}, { immediate: true })
watch([rfidText, rfidPath, rfidStart, rfidSpacing], () => {
  rfidPreview.value = null
  rfidStatus.value = ''
})
watch(() => props.instance.markers, () => { rfidPreview.value = null }, { deep: true })

async function readRfidFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  const revision = ++fileReadRevision
  try {
    if (file.size > 1024 * 1024) throw new Error('文件超过 1 MB，请拆分后导入。')
    const text = await file.text()
    if (revision !== fileReadRevision) return
    rfidText.value = text
    rfidPreview.value = null
    error.value = ''
  } catch (cause) {
    if (revision === fileReadRevision) error.value = `文件读取失败：${cause.message}`
  } finally { event.target.value = '' }
}

function candidateRfidImport() {
  return prepareRfidBatchImport(props.instance, rfidText.value, { pathId: rfidPath.value, startOffset: rfidStart.value, spacing: rfidSpacing.value, kind: importKind.value, lineItems: props.lineItems })
}

function previewRfidImport() {
  rfidStatus.value = ''
  error.value = ''
  rfidPreview.value = candidateRfidImport()
}

function commitRfidImport() {
  if (!rfidPreview.value?.ok) return
  const result = candidateRfidImport()
  if (!result.ok) { rfidPreview.value = result; return }
  // 沿用父编辑器一次 commit，整批追加可通过一次撤销恢复。
  emit('change', { markers: result.markers, label: `批量导入 ${result.count} 个${importLabel.value}点位` })
  rfidPreview.value = null
  rfidStatus.value = `已追加 ${result.count} 个${importLabel.value}；可逐项编辑，Ctrl+Z 可整批撤销。`
}

function copyMarkers() {
  return Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, markers.value[kind].map((item) => ({ ...item }))]))
}

function submit(next, label, event, previousValue) {
  const result = validateMapMarkers(props.instance, next, props.lineItems)
  if (result.error) {
    error.value = result.error
    if (event) event.target.value = previousValue
    return
  }
  error.value = ''
  emit('change', { markers: result.markers, label })
}

function changeMarker(kind, index, key, event) {
  const next = copyMarkers()
  const marker = next[kind][index]
  const previousValue = marker[key]
  marker[key] = event.target.value
  submit(next, '修改轨道点位', event, previousValue)
}

function removeMarker(kind, index) {
  const next = copyMarkers()
  next[kind].splice(index, 1)
  submit(next, '删除轨道点位')
}
</script>

<style scoped>
.marker-fields { border-top: 1px solid var(--line); padding-top: 12px; margin-top: 8px; min-width: 0; }
.marker-head, .marker-kind-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.marker-head { flex-wrap: wrap; }
.marker-head b { font-size: 12px; }
.marker-head span, .marker-range { font-size: 10px; color: var(--muted); }
.marker-help, .marker-empty { font-size: 11px; line-height: 1.6; color: var(--text-2); margin: 6px 0 10px; }
.marker-kind { border: 1px solid var(--line); border-radius: 8px; padding: 8px; margin-top: 8px; background: var(--bg-subtle); }
.marker-kind-head strong { font-size: 11px; }
.marker-kind-head small { color: var(--muted); margin-left: 3px; }
.marker-empty { color: var(--muted); margin: 5px 0 0; }
.marker-row { display: grid; gap: 6px; padding-top: 9px; margin-top: 8px; border-top: 1px solid var(--line); }
.marker-row label { display: grid; gap: 4px; color: var(--text-2); font-size: 10px; }
.marker-row input, .marker-row select { box-sizing: border-box; width: 100%; min-width: 0; height: 29px; padding: 4px 7px; font-size: 11px; }
.marker-row button { justify-self: end; }
.marker-error { color: var(--err-text); font-size: 11px; line-height: 1.6; margin: 8px 0 0; }
.marker-kind-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
.rfid-import { display: grid; gap: 8px; padding-top: 8px; }
.rfid-import label { display: grid; gap: 4px; color: var(--text-2); font-size: 10px; }
.rfid-import input, .rfid-import select, .rfid-import textarea { box-sizing: border-box; width: 100%; min-width: 0; padding: 5px 7px; font: inherit; font-size: 11px; }
.rfid-import textarea { resize: vertical; min-height: 88px; font-family: var(--font-mono); }
.rfid-position-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }
.rfid-import .marker-help { margin: 0; font-size: 10px; }
.rfid-format-help { font-size: 10px; line-height: 1.6; color: var(--text-2); }
.rfid-format-help pre { padding: 6px; overflow-x: auto; background: var(--bg-elev); }
.rfid-preview { padding: 7px; border: 1px solid var(--accent-border); border-radius: 6px; background: var(--accent-soft); font-size: 10px; line-height: 1.6; overflow-wrap: anywhere; }
.rfid-preview p { margin: 4px 0; }
.rfid-preview ul { margin: 4px 0; padding-left: 16px; }
.rfid-success { color: var(--ok-text); font-size: 11px; line-height: 1.6; margin: 0; }
.marker-show-more { margin-top: 8px; }
</style>
