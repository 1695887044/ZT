<template>
  <dialog ref="dialog" class="install" aria-labelledby="install-title" @cancel.prevent="escape" @keydown="onKey">
    <header>
      <div class="identity">
        <strong id="install-title">3D 安装附件<small v-if="changes" role="status" data-install-changes>{{ changes }}</small></strong>
        <span>{{ instance.name || def.name }} · {{ plate.name }}</span>
      </div>
      <button class="btn small ghost" type="button" data-install-cancel @click="requestClose">取消</button>
      <button class="btn small primary" data-install-apply type="button" :disabled="!canApply" @click="apply">应用并返回地图</button>
    </header>
    <div class="workspace">
      <div class="stage">
        <canvas ref="canvas" aria-label="轨道附件三维安装画布" />
        <svg v-if="preview?.picking && guide" class="batch-guide" data-batch-guide aria-hidden="true">
          <polyline :points="guide.line.map(p => p.x + ',' + p.y).join(' ')" />
          <circle v-for="(p, i) in [guide.line[0], guide.line.at(-1)]" :key="i" :cx="p.x" :cy="p.y" r="6" />
          <g v-if="guide.points.length">
            <circle v-for="(p, i) in guide.points" :key="i" :cx="p.x" :cy="p.y" :r="i ? 5 : 9" />
          </g>
        </svg>
        <RfidLabels ref="labels" editing :passive="!!pending || !!error || batch" @grab="grabLabel" @select="selectLabel" />
        <div class="views" aria-label="相机视角">
          <button v-for="(name, id) in views" :key="id" type="button" :data-install-view="id" @click="stage?.view(id)">{{ name }}</button>
          <button v-if="selected && !batch" type="button" data-install-view="close" :disabled="!!error" @click="stage?.view('close')">看近景</button>
        </div>
        <span v-for="(pos, i) in ends" :key="i" class="endpoint" :style="{ left: pos.x + 'px', top: pos.y + 'px' }">{{ i ? '终点' : '起点' }} · {{ i ? mm(visiblePath.lengthMm) : 0 }} mm</span>
        <div v-if="failure" class="fallback" role="alert">{{ failure }}</div>
        <div v-else class="caption">
          <b v-if="preview">{{ preview.picking ? '选择起点' : '放置预览' }} · {{ preview.markers.length }} 张 RFID<span v-if="batchStart != null"> · 首张 {{ batchStart }} mm<span v-if="preview.markers.length > 1"> → 末张 {{ batchEnd }} mm</span></span></b>
          <b v-else-if="batch">批量添加 RFID</b>
          <b v-else-if="multiple">已选 {{ selection.length }} 张 RFID · 拖动任意选中项同步移动</b>
          <b v-else-if="selected">{{ kinds[selected.kind].name }} · {{ face(selected) }} · {{ mm(selected.marker.offset) }} mm</b>
          <span v-if="preview?.picking">移动鼠标预览整批位置，点击青色区域选定起点 · Esc 取消选点</span>
          <span v-else-if="preview">核对位置后点击「加入草稿」，也可以重新选点</span>
          <span v-else-if="batch">设置编号、张数和间距后，在轨道上选起点或输入里程</span>
          <span v-else-if="pending">点击轨道的高亮带安装，或在右侧输入里程</span>
          <span v-else-if="rfids.length">Ctrl 点击编号或卡片多选，拖动调整里程</span>
          <span v-else>{{ selected ? '拖动附件调整里程，拖动空白处旋转视角' : '选择附件开始安装，拖动空白处旋转，滚轮缩放' }}</span>
        </div>
      </div>
      <aside v-if="batch" aria-label="批量添加 RFID">
        <RfidBatchPanel ref="batchPanel" :installed="rows" :validate="validateBatch" :plate="plate" :paths="paths" :current-path="path" :side="selected?.marker.side"
          @back="batch = false" @preview="preview = $event" @add="addBatch" />
      </aside>
      <aside v-else aria-label="安装工具">
        <section>
          <div class="line"><h3>添加附件</h3>
            <button type="button" class="btn small" data-install-batch-open :disabled="!!failure || (!!error && !pending)" @click="batch = true">批量添加 RFID</button>
          </div>
          <div class="palette">
            <button v-for="(item, kind) in kinds" :key="kind" type="button" :data-install-kind="kind"
              :aria-pressed="pending?.kind === kind" :disabled="!!failure || (!!error && !pending)" @click="begin(kind)">
              <svg viewBox="0 0 56 36" fill="none" aria-hidden="true">
                <path d="M11 6h34v5H31v14h14v5H11v-5h14V11H11z" fill="currentColor" opacity=".43" />
                <rect v-if="kind === 'mark'" x="15" y="1" width="26" height="5" rx="1" :fill="item.color" />
                <rect v-else-if="kind === 'rfid'" x="20" y="12" width="5" height="12" rx="1" :fill="item.color" />
                <g v-else-if="kind === 'qrcode'"><rect x="17" y="12" width="12" height="12" rx="1" fill="white"/><path d="M19 14h3v3h-3zM24 14h3v3h-3zM19 19h3v3h-3zM24 19h1v1h2v2h-3z" fill="#0f172a"/></g>
                <g v-else :fill="item.color"><path d="M10 17h15v3H10z"/><rect x="1" y="13" width="12" height="11" rx="2"/><circle cx="5" cy="18" r="2" fill="white"/></g>
              </svg>
              <b>{{ item.name }}</b><small>{{ plate.mounts[kind].face }}</small>
            </button>
          </div>
        </section>
        <section v-if="multiple" class="editor" data-rfid-group>
          <div class="line"><h3>已选 {{ selection.length }} 张 RFID</h3>
            <button type="button" class="btn small ghost" data-group-clear @click="selection = []">取消选择</button>
          </div>
          <label>移动 (mm)<input v-model.number="delta" type="number" step="any" data-group-distance placeholder="正数往终点，负数往起点" @keydown.enter.prevent="shiftGroup" /></label>
          <small>可移动 {{ range.min }} 至 {{ range.max }} mm，超出时整组停在边界。</small>
          <button type="button" class="btn primary" data-group-move :disabled="!Number.isFinite(delta) || !delta" @click="shiftGroup">整组移动</button>
          <small v-if="feedback" role="status">{{ feedback }}</small>
        </section>
        <section v-else-if="selected" class="editor" :key="selected.key">
          <div class="line"><h3>{{ pending ? '待安装' : '调整附件' }} · {{ kinds[selected.kind].name }}</h3>
            <button v-if="pending" type="button" class="btn small ghost" @click="abandon">取消放置</button>
            <button v-else class="btn small danger" type="button" data-install-delete @click="remove">删除</button>
          </div>
          <div v-if="selected.marker.anchor === 'rail-underside'" class="line">
            <small>旧地图 · 轨底支架</small>
            <button type="button" class="btn small" @click="selected.marker.anchor = plate.mounts.photoelectric.anchor; orient()">改为侧装</button>
          </div>
          <div v-if="plate.mounts[selected.kind].sided" class="line">
            <span>面向路径终点</span>
            <div class="sides">
              <button v-for="(name, side) in sides" :key="side" :aria-pressed="(selected.marker.side || 'left') === side" type="button" :data-install-side="side" @click="setSide(side)">{{ name }}</button>
            </div>
          </div>
          <label>编号<input v-model="selected.marker.id" maxlength="80" data-install-id /></label>
          <label v-if="paths.length > 1">路径
            <select :value="path.id" data-install-path @change="changePath($event.target.value)">
              <option v-for="p in paths" :key="p.id" :value="p.id">{{ p.label }}</option>
            </select>
          </label>
          <label>里程 (mm)<input v-model.number="selected.marker.offset" data-install-offset type="number" :min="limits.min" :max="limits.max" step="any" /></label>
          <input class="distance" aria-label="沿轨调整安装位置" type="range" :min="limits.min" :max="limits.max" step="any" :value="selected.marker.offset" @input="move(Number(Number($event.target.value).toFixed(1)))" />
          <div class="line range"><small>起点 {{ mm(limits.min) }}</small><small>{{ mm(limits.max) }} mm</small></div>
          <p v-if="error" role="alert">{{ error }}</p>
          <button v-if="pending" class="btn primary" type="button" data-install-confirm :disabled="!!error" @click="install">按此位置安装</button>
        </section>
        <section class="list">
          <div class="line"><h3>{{ changes ? '安装草稿' : '已安装' }} · {{ rows.length }}</h3>
            <button v-if="rfids.length > 1" class="btn small ghost" type="button" data-group-all :disabled="!!pending || !!error" @click="selection = rfids.slice(); orient()">全选 RFID</button>
            <small v-else>按里程排序</small>
          </div>
          <small v-if="rfids.length > 1">按里程排序 · Ctrl 点击可多选 RFID</small>
          <p v-if="!rows.length" class="empty">安装后，可在这里选中附件并调整位置。</p>
          <button v-for="row in sorted" :key="row.key" type="button" :data-installed-id="row.marker.id" :aria-pressed="selectedKeys.has(row.key)"
            :disabled="!!pending || !!error" @click="choose(row, $event)">
            <i :style="{ background: kinds[row.kind].color }" />
            <span>{{ row.marker.id }}<small>{{ kinds[row.kind].name }} · {{ face(row) }}</small></span>
            <span>{{ row.marker.offset }} mm</span>
          </button>
        </section>
      </aside>
    </div>
    <DraftExitDialog ref="exitDialog" title="安装草稿尚未应用" :detail="changes + '。放弃后，本次安装修改将丢失。'"
      :can-apply="canApply" blocked-hint="请继续编辑，先完成放置或修正错误，再应用到地图。" @apply="apply" @discard="emit('close')" />
  </dialog>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { getModule, MAP_MARKER_KINDS, mapMarkerPaths, normalizeMapMarkers, validateMapMarkers } from '../track-models/trackRegistry.js'
import { createAttachmentStage } from './attachmentStage.js'
import RfidBatchPanel from './RfidBatchPanel.vue'
import DraftExitDialog from '../DraftExitDialog.vue'
import RfidLabels from './RfidLabels.vue'
import { moveTogether, travelRange } from './rfidInstallation.js'

const props = defineProps({ instance: { type: Object, required: true }, initialKey: String, initialKind: String, lineItems: Array })
const emit = defineEmits(['close', 'apply'])
const def = getModule(props.instance.moduleId, props.instance.plateId)
const plate = def.railPlate
const kinds = {
  mark: { name: 'Mark', color: '#a855f7' },
  rfid: { name: 'RFID', color: '#2563eb' },
  qrcode: { name: '二维码', color: '#475569' },
  photoelectric: { name: '传感器', color: '#059669' }
}
const views = { overview: '全景', top: '上方', left: '左侧', right: '右侧' }
const sides = { left: '左侧', right: '右侧' }
const dialog = ref(null)
const exitDialog = ref(null)
const canvas = ref(null)
const failure = ref('')
const ends = ref([])
const paths = mapMarkerPaths(props.instance)
const initial = normalizeMapMarkers(props.instance)
let counter = 0
const rows = ref(MAP_MARKER_KINDS.flatMap(kind => initial[kind].map(marker => ({ kind, marker: { ...marker }, key: ++counter }))))
const initialRows = new Map(rows.value.map(row => [row.key, JSON.stringify(row.marker)]))
const changes = computed(() => {
  const modified = rows.value.filter(row => initialRows.get(row.key) !== JSON.stringify(row.marker))
  const deleted = initialRows.size - rows.value.filter(row => initialRows.has(row.key)).length
  if (!modified.length && !deleted) return ''
  if (!deleted && modified.every(row => row.kind === 'rfid')) return modified.length + ' 张待应用'
  return (modified.length + deleted) + ' 项修改待应用'
})
const sorted = computed(() => [...rows.value].sort((a, b) => a.marker.offset - b.marker.offset))
const pending = ref(null)
const labels = ref(null)
const batch = ref(false)
const batchPanel = ref(null)
const preview = shallowRef(null)
const guide = shallowRef(null)
const batchStart = computed(() => preview.value?.picking ? guide.value?.start : preview.value?.markers[0].offset)
const batchEnd = computed(() => Number((batchStart.value + preview.value.markers.at(-1).offset - preview.value.markers[0].offset).toFixed(6)))
watch(batch, enabled => { if (!enabled) preview.value = null })
const delta = ref('')
const feedback = ref('')
const rfids = computed(() => rows.value.filter(row => row.kind === 'rfid'))
const selection = ref(rows.value.filter(row => props.initialKey === [props.instance.id, row.kind, row.marker.id].join(':')))
const selected = computed(() => pending.value || selection.value.at(-1))
const selectedKeys = computed(() => new Set(pending.value ? [pending.value.key] : selection.value.map(row => row.key)))
const multiple = computed(() => selection.value.length > 1)
const range = computed(() => travelRange(selection.value, paths, plate))
watch(selection, () => { delta.value = ''; feedback.value = '' })
const path = computed(() => paths.find(p => p.id === selected.value?.marker.pathId) || paths[0])
const visiblePath = computed(() => paths.find(p => p.id === preview.value?.markers[0].pathId) || (batch.value ? paths[0] : path.value))
const limits = computed(() => plate.range(path.value.lengthMm, selected.value?.kind))
function validateRows(extra) {
  const data = Object.fromEntries(MAP_MARKER_KINDS.map(k => [k, []]))
  for (const { kind, marker } of rows.value) data[kind].push(marker)
  for (const { kind, marker } of extra) data[kind].push(marker)
  return validateMapMarkers(props.instance, data, props.lineItems)
}
const draft = computed(() => validateRows(pending.value ? [pending.value] : []))
const validateBatch = markers => validateRows(markers.map(marker => ({ kind: 'rfid', marker }))).error
const error = computed(() => {
  if (!draft.value.error) return ''
  if (draft.value.error.includes('重叠') || draft.value.error.startsWith('线路 ')) return draft.value.error
  if (draft.value.error.includes('offset') || draft.value.error.includes('里程')) return '请输入 ' + limits.value.min + ' 至 ' + limits.value.max + ' mm 之间的里程。'
  return draft.value.error.includes('重复') ? '该编号已使用，请换一个编号。' : '请填写附件编号。'
})
let stage
const mm = value => Number(Number(value).toFixed(1))
function face({ kind, marker }) {
  const mount = plate.mounts[kind]
  if (!mount.sided) return mount.face
  const side = sides[marker.side || 'left']
  if (plate.id === 'pin-rack') return side + ' · ' + mount.face
  return side + (mount.anchor === 'rail-web' ? '腹板' : marker.anchor === 'rail-underside' ? '底装支架' : '支架')
}
function sync() {
  if (stage && (batch.value || !error.value)) {
    if (batch.value) stage.sync(rows.value, null, false, new Set(), preview.value)
    else stage.sync(rows.value, selected.value, !!pending.value, selectedKeys.value)
  }
}
watch([rows, selection, pending, batch], sync, { deep: true })
watch(preview, () => { guide.value = null; if (batch.value) sync() })
function orient() {
  nextTick(() => {
    const row = selected.value
    if (row) stage?.view(plate.mounts[row.kind].anchor === 'rail-top' ? 'top' : row.marker.side || 'left')
  })
}
function begin(kind) {
  const ids = new Set(rows.value.map(row => row.marker.id.trim()))
  if (kind === 'rfid') {
    for (const other of props.lineItems || []) {
      if (other.id !== props.instance.id) for (const card of other.markers?.rfid || []) ids.add(card.id)
    }
  }
  let n = 1
  while (ids.has(kind + '-' + n)) n++
  const mount = plate.mounts[kind]
  const marker = { id: kind + '-' + n, anchor: mount.anchor, pathId: path.value.id, offset: Number((path.value.lengthMm / 2).toFixed(6)), label: '' }
  if (mount.sided) marker.side = selected.value?.marker.side || 'left'
  pending.value = { kind, key: ++counter, marker }
  selection.value = []
  orient()
}
function changePath(id) {
  selected.value.marker.pathId = id
  move(selected.value.marker.offset)
  orient()
}
function setSide(side) {
  selected.value.marker.side = side
  orient()
}
function moveGroup(distance) {
  const moved = moveTogether(selection.value, paths, distance, plate)
  // 各板型沿用地图校验规则，碰到同侧不能重叠的附件时保留上一次有效位置。
  const issue = draft.value.error
  if (issue) {
    moveTogether(selection.value, paths, -moved, plate)
    feedback.value = issue
    return null
  }
  feedback.value = ''
  return moved
}
function move(offset) {
  if (multiple.value) {
    moveGroup(offset - selected.value.marker.offset)
  } else if (selected.value) selected.value.marker.offset = Math.max(limits.value.min, Math.min(offset, limits.value.max))
}
function install() {
  if (!pending.value || error.value) return
  rows.value.push(pending.value)
  selection.value = [pending.value]
  pending.value = null
}
function addBatch(markers) {
  const added = markers.map(marker => ({ kind: 'rfid', marker: { ...marker }, key: ++counter }))
  pending.value = null
  rows.value.push(...added)
  selection.value = added
  batch.value = false
  orient()
}
function shiftGroup() {
  if (!Number.isFinite(delta.value) || !delta.value || !multiple.value) return
  const moved = moveGroup(delta.value)
  if (moved === null) return
  feedback.value = '实际移动 ' + moved + ' mm' + (moved === delta.value ? '' : '，已到达边界')
}
function select(row, toggle = false, dragging = false) {
  if (pending.value || batch.value || error.value || !row) return
  const group = selection.value
  if (toggle && row.kind === 'rfid') {
    selection.value = group.includes(row) ? group.filter(item => item !== row) : [...group.filter(item => item.kind === 'rfid'), row]
  } else if (dragging && group.includes(row)) {
    // 按下已选项时先保留整组，用指针下的卡片作为拖动基准。松开且未拖动才改为单选。
    if (selected.value !== row) selection.value = [...group.filter(item => item !== row), row]
  } else selection.value = [row]
}
function choose(row, event) {
  const toggle = (event.ctrlKey || event.metaKey) && row.kind === 'rfid'
  select(row, toggle)
  if (!toggle) orient()
}
function grabLabel(key, event) { stage?.down(event, key) }
function selectLabel(key, event) { select(rows.value.find(row => row.key === key), event.ctrlKey || event.metaKey) }
function abandon() {
  pending.value = null
  selection.value = []
}
function remove() {
  rows.value = rows.value.filter(row => row !== selected.value)
  selection.value = []
}
const canApply = computed(() => !batch.value && !pending.value && !error.value && !failure.value)
function requestClose() {
  if (changes.value) exitDialog.value.showModal()
  else emit('close')
}
function escape() {
  if (preview.value?.picking) batchPanel.value.cancelPick()
  else if (batch.value) batch.value = false
  else if (pending.value) abandon()
  else requestClose()
}
function onKey(event) {
  if (batch.value || multiple.value || event.key !== 'Delete' || event.target.closest('input,select,textarea') || !selected.value) return
  if (pending.value) abandon()
  else remove()
}
function apply() {
  if (!canApply.value) return
  const { markers } = draft.value
  const changed = JSON.stringify(markers || {}) !== JSON.stringify(validateMapMarkers(props.instance).markers || {})
  if (changed) emit('apply', { markers, label: '3D 安装附件' })
  emit('close')
}
onMounted(() => {
  dialog.value.showModal()
  try {
    stage = createAttachmentStage(canvas.value, props.instance, {
      select, move, install, invalid: () => batch.value || !!error.value,
      batchGuide: value => { guide.value = value },
      pickStart: offset => batchPanel.value?.pickStart(offset),
      labels: value => { ends.value = value },
      rfidLabels: (camera, targets, endpoints) => labels.value?.update(camera, targets, endpoints)
    })
    sync()
    if (props.initialKind) begin(props.initialKind)
    else if (selected.value) orient()
  } catch (cause) {
    failure.value = '无法打开 3D 视图，请检查浏览器的 WebGL 支持。'
    console.error(cause)
  }
})
onBeforeUnmount(() => {
  stage?.dispose()
  stage = null
  dialog.value?.close()
})
</script>

<style scoped>
.install { width: min(1240px, 96vw); height: min(800px, 92dvh); padding: 0; border: 1px solid var(--line); border-radius: 15px; margin: auto; background: var(--bg-elev); color: var(--text); box-shadow: 0 24px 100px #02061755; overflow: hidden; }
.install[open] { display: flex; flex-direction: column; }
.install::backdrop { background: #0f172a86; backdrop-filter: blur(3px); }
.identity small { color: var(--warn-text); display: block; margin-top: 2px; }
header, .identity, .line, .views, .sides { display: flex; align-items: center; gap: 8px; }
header { padding: 14px 18px; border-bottom: 1px solid var(--line); }
.identity { min-width: 0; flex: 1; gap: 14px; }
.identity strong { font-size: 16px; white-space: nowrap; }
.identity span { font-size: 12px; border-left: 1px solid var(--line-strong); padding-left: 14px; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.workspace { min-height: 0; flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 310px; grid-template-rows: minmax(0, 1fr); }
.stage { min-height: 0; position: relative; overflow: hidden; background: radial-gradient(ellipse at 50% 40%, #2b4159, #111f32 85%); color: #f8fafc; }
canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
canvas:active { cursor: grabbing; }
.batch-guide { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.batch-guide polyline { fill: none; stroke: #14ead3; stroke-width: 15; stroke-linecap: round; stroke-linejoin: round; opacity: .72; }
.batch-guide circle { fill: #134e4a; stroke: #99fff3; stroke-width: 2; }
.batch-guide g circle { fill: #fcd34d; stroke: #422006; }
.batch-guide g circle:first-child { fill: #f59e0b; stroke: white; stroke-width: 3; }
.views, .caption, .fallback { position: absolute; left: 50%; transform: translateX(-50%); background: #0b182bd9; border: 1px solid #ffffff29; border-radius: 10px; z-index: 1; }
.views { top: 18px; padding: 4px; gap: 2px; }
.views button { font-size: 12px; color: #e3edf9; background: transparent; padding: 7px 14px; border: 0; border-radius: 6px; white-space: nowrap; }
.views button[data-install-view=close] { color: #5eead4; border-left: 1px solid #ffffff29; }
.views button:hover, .views button:focus-visible { background: #ffffff24; }
.caption, .fallback { bottom: 18px; padding: 9px 16px; text-align: center; width: max-content; max-width: 94%; display: grid; gap: 4px; pointer-events: none; color: #c8d8ee; font-size: 12px; }
.caption b { color: #f8fafc; font-size: 13px; font-variant-numeric: tabular-nums; }
.endpoint { position: absolute; pointer-events: none; transform: translate(-50%, 0); margin-top: 52px; padding: 2px 6px; border-radius: 4px; font: 11px var(--font-mono); color: #e2edff; white-space: nowrap; background: #0b182bd9; }
aside { overflow-y: auto; min-width: 0; font-size: 12px; color: var(--text-2); }
section { padding: 16px; }
section + section { border-top: 1px solid var(--line); }
h3 { margin: 0; font-size: 13px; color: var(--text); }
small, .empty { font-size: 11px; color: var(--muted); }
.line { justify-content: space-between; }
.palette { display: grid; gap: 6px; grid-template-columns: repeat(2, minmax(0,1fr)); margin-top: 12px; }
.palette button, .sides button, .list button { font-size: 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg-subtle); color: var(--text-2); }
.palette button { display: grid; justify-items: center; gap: 3px; padding: 8px 0 9px; }
.palette svg { width: 51px; height: 34px; }
button { cursor: pointer; }
button:disabled { cursor: default; opacity: .58; }
aside button[aria-pressed=true], aside button[aria-pressed]:enabled:hover { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
.sides { gap: 4px; }
.sides button { padding: 5px 14px; border-radius: 6px; }
.editor { display: grid; gap: 10px; }
.editor label { display: grid; grid-template-columns: 70px minmax(0, 1fr); align-items: center; }
.editor input, .editor select { min-width: 0; width: 100%; font-size: 12px; height: 31px; padding: 3px 8px; }
.editor .distance { margin: 0; height: 18px; padding: 0; accent-color: var(--accent); cursor: ew-resize; }
.range { margin-top: -8px; }
.editor p { color: var(--err-text); margin: 0; }
[data-install-batch-open] { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 600; }
.list .line + small { margin-top: 6px; }
.list button[data-installed-id] { margin-top: 7px; padding: 9px; display: flex; align-items: center; gap: 9px; width: 100%; text-align: left; }
.list i { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.list button span:first-of-type { overflow-wrap: anywhere; flex: 1; }
.list small { display: block; margin-top: 2px; }
@media (max-width: 780px) {
  .install { width: 97vw; height: 96dvh; max-height: 96dvh; max-width: 97vw; }
  .workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: 47% minmax(0, 1fr); }
  .identity span { display: none; }
  .identity strong { font-size: 14px; }
  header { padding: 10px; gap: 5px; }
  section { padding: 10px 14px; }
  .views { top: 8px; }
  .views button { padding: 6px 9px; }
  .caption { bottom: 8px; padding: 6px 9px; font-size: 11px; }
  .endpoint { margin-top: 32px; font-size: 10px; }
}
</style>
