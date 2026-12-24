<script setup>
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch } from 'vue'
import { request, fmtTimeShort } from '../api.js'
import { editingId, running } from '../platform/projects.js'
import { sourceKey, sourceLabel, sourceNotice, sourceReadings } from './vehicleSource.js'
import { activeLineId, editLines, editSigns, editVehicleLinks } from '../components/map-editor/mapDocumentStore.js'
import { DEFAULT_VEHICLE_LINKS, driveName, initialVehicleId, lineVehicles, nextVehicleId, plateName, vehicleIds, vehicleIssue, vehicleOptions, vehiclePart } from '../components/track-models/lineConfig.js'
import { VEHICLE_MARK_KINDS } from '../parts-library/catalog.js'
import { faceKeys } from '../components/signs/bodyMarks.js'
import { retainedMounts } from '../components/signs/signRegistry.js'
import SignReference from '../components/signs/SignReference.vue'
import BodyMarkReference from '../components/signs/BodyMarkReference.vue'
import PayloadDialog from '../components/payloads/PayloadDialog.vue'
import PropertyManager from './PropertyManager.vue'
import { motionFields } from '../motion/registry.js'
import VehicleLinksDialog from './VehicleLinksDialog.vue'
import { current, motion, payloads } from './editorSession.js'

const VehicleMarkPreview = defineAsyncComponent(() => import('../components/signs/VehicleMarkPreview.vue'))
const props = defineProps({ editor: Object, cars: Array, plugins: Object, builtinPayloads: Function })
const emit = defineEmits(['motion'])
const lineId = ref(activeLineId.value)
const line = computed(() => editLines.value.find(item => item.id === lineId.value) || editLines.value[0])
const linking = ref(false)
const links = computed(() => editVehicleLinks.value ?? DEFAULT_VEHICLE_LINKS)
const options = computed(() => vehicleOptions(line.value.plateId, links.value))
const initial = computed(() => initialVehicleId(line.value.plateId, links.value))
const issueFor = car => car.partId === '' ? '' : vehicleIssue(car, line.value.plateId, links.value)
const lineOptions = computed(() => editLines.value.map(item => ({ ...item,
  blocked: lineVehicles(item).filter(car => vehicleIssue(car, item.plateId, links.value)).length
})))
const dialog = ref(null), draft = ref([]), preview = ref(null), inspecting = ref(null)
const entries = computed(() => lineVehicles(line.value))
const byVehicle = computed(() => {
  const indexes = new Map()
  props.plugins.vehicleIds.forEach((id, i) => {
    if (!indexes.has(id)) indexes.set(id, [])
    indexes.get(id).push(i)
  })
  return indexes
})
const rows = computed(() => entries.value.map(car => ({
  id: car.id, part: vehiclePart(car, line.value.plateId), legacy: !car.partId,
  issue: issueFor(car), slots: byVehicle.value.get(car.id) || [], deviceKey: car.liveSource?.deviceKey || ''
})))
const blocked = computed(() => rows.value.filter(row => row.issue).length)
const otherIds = computed(() => vehicleIds(editLines.value.filter(item => item.id !== line.value.id)))
const editing = ref(false), sources = shallowRef(new Map()), sourceError = ref('')
const sourceFor = key => sources.value.get(sourceKey(key))
const projectId = computed(() => current.value?.projectId || editingId.value)
const needsStates = computed(() => editing.value || rows.value.some(row => row.deviceKey))
// 仅在编辑来源或显示已关联车辆时订阅读数。切换项目立即清空，并取消旧任务的在途请求。
watch([needsStates, projectId, () => running.value?.run], ([needed, id, run], _, cleanup) => {
  sources.value = new Map()
  sourceError.value = ''
  if (!needed) return
  if (!run || running.value.projectId !== id) {
    sourceError.value = '当前工程未在后台采集，已暂停读取现场状态。'
    return
  }
  const controller = new AbortController()
  let timer
  cleanup(() => { controller.abort(); clearTimeout(timer) })
  async function read() {
    try {
      const list = await request('/api/vehicle-states?project=' + encodeURIComponent(id), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]), headers: { 'X-Rgv-Run': run }
      })
      if (controller.signal.aborted) return
      sources.value = new Map(list.map(s => [sourceKey(s.deviceKey), s]))
      sourceError.value = list.length ? '' : '当前采集项目还没有小车上报。'
    } catch (e) {
      if (controller.signal.aborted) return
      sources.value = new Map()
      sourceError.value = '现场状态暂不可用，' + e.message
    }
    timer = setTimeout(read, 1500)
  }
  read()
}, { immediate: true })
const clean = computed(() => draft.value.map(car => ({ id: car.id.trim(), partId: car.partId,
  ...(car.deviceKey && { liveSource: { deviceKey: car.deviceKey } }) })))
const removed = computed(() => rows.value.filter(row => !clean.value.some(car => car.id === row.id)).map(row => row.id))
const error = computed(() => {
  const all = new Set(otherIds.value)
  for (const {id, partId} of clean.value) {
    if (!id) return '请输入小车编号'
    if (all.has(id)) return '小车编号「' + id + '」重复，每辆车只能归属一条线路。'
    if (!partId) return '默认车型未关联，请为 ' + id + ' 选择小车型号。'
    all.add(id)
  }
  return ''
})
// 仅在实际会清理旧配置时要求确认。车号相同的整车信息牌和仍有效的标识面保留。
const losses = computed(() => {
  const changes = []
  for (const { id, part } of rows.value) {
    const next = clean.value.find(c => c.id === id)
    if (!next?.partId || next.partId === part.id) continue
    const lost = [], saved = payloads.value
    if (saved.mounts?.some(m => m.vehicleId === id && (m.payloadId !== 'none' || Object.keys(m.bindings).length)) ||
      (Object.hasOwn(saved.selected ?? {}, id) && saved.selected[id] !== 'none') ||
      Object.keys(saved.bindings ?? {}).some(k => k.slice(0,k.lastIndexOf('/')) === id)) lost.push('负载及其绑定')
    if (Object.keys(motion.value?.bindings ?? {}).some(key => ['vehicle:' + id, 'payload:' + id].includes(JSON.parse(key)[0]))) lost.push('运行绑定')
    const faces = faceKeys(VEHICLE_MARK_KINDS[next.partId])
    if (editSigns.value.bodyMarks?.faces.some(f => f.vehicle === id && !faces.includes(f.face))) lost.push('副头标识')
    if (retainedMounts(editSigns.value.boards, [line.value]).some(t => t.vehicleId === id)) lost.push('负载信息牌')
    if (motion.value?.properties?.instances.some(i => i.id==='vehicle:'+id || i.id==='payload:'+id)) lost.push('实例属性')
    if (lost.length) changes.push(id + ' 换型将清除原车型的' + lost.join('、') + '。')
  }
  return changes
})
function copyRows() { return rows.value.map(row => ({ id: row.id, partId: row.part.id, deviceKey: row.deviceKey })) }
function add() {
  const id = nextVehicleId([...vehicleIds(editLines.value), ...clean.value.map(c => c.id)])
  draft.value.push({ id, partId: initial.value, deviceKey: '' })
  nextTick(() => dialog.value?.querySelectorAll('[data-vehicle-id]').item(draft.value.length - 1)?.select())
}
function edit(adding) {
  editing.value = true
  draft.value = copyRows()
  if (adding) add()
  dialog.value.showModal()
}
function submit() {
  if (error.value || !clean.value.length) return
  if (props.editor.saveVehicles(line.value.id, clean.value)) dialog.value.close()
}
function changeModel(row, event) {
  draft.value = copyRows()
  draft.value.find(c => c.id === row.id).partId = event.target.value
  if (losses.value.length) {
    editing.value = true
    event.target.value = row.part.id
    dialog.value.showModal()
  } else if (!props.editor.saveVehicles(line.value.id, clean.value)) event.target.value = row.part.id
}
function choose(i, event) {
  if (!props.plugins.apply(i, event.target.value)) event.target.value = props.plugins.choices.value[i]
}
function inspect(row) {
  inspecting.value = row
  preview.value.showModal()
}
</script>

<template>
  <div class="vehicle-manager">
    <div class="tools">
      <select aria-label="管理线路" :value="line.id" @change="lineId = $event.target.value">
        <option v-for="item in lineOptions" :key="item.id" :value="item.id" :class="{ issue: item.blocked }">{{ item.name }}{{ item.blocked ? ' · ' + item.blocked + ' 辆需核对' : '' }}</option>
      </select>
      <div class="summary">{{ plateName(line.plateId) }} · {{ driveName(line.plateId) }} · {{ rows.length }} 辆车
        <span v-if="blocked" class="issue" role="status">{{ blocked }} 辆暂不参与运行</span>
        <small data-link-summary>{{ links.manyToMany ? '多对多' : '一对多' }} · 已关联 {{ links.byPlate[line.plateId].length }} 款车型，{{ options.filter(p => !p.status).length }} 款适配</small>
      </div>
      <button class="btn small" data-edit-links @click="linking = true">轨道与车型关联</button>
      <button class="btn small" data-open-motion @click="emit('motion')">运行属性</button>
      <button class="btn small" data-edit-vehicles @click="edit(false)">编辑小车</button>
      <button class="btn small primary" data-add-vehicle @click="edit(true)">＋ 添加小车</button>
    </div>
    <div class="columns legend" aria-hidden="true">
      <span>车号</span><span>小车型号 · 部件库</span><span>线路适配</span><span>负载装配</span><span>显示引用</span>
    </div>
    <div v-for="row in rows" :key="row.id" class="columns record" :class="{ mismatch: !!row.issue }" :data-car="row.id" :data-model="row.part.id">
      <div class="identity"><strong>{{ row.id }}</strong><small>{{ driveName(row.part.vehicle.driveType) }}</small></div>
      <div class="model">
        <span class="mobile-label">小车型号 · 部件库</span>
        <div class="pair">
          <select :aria-label="row.id + ' 小车型号'" data-vehicle-model :value="row.part.id" @change="changeModel(row, $event)">
            <option v-for="part in options" :key="part.id" :value="part.id" :class="{ issue: part.status }">{{ part.name }}{{ part.status ? ' · ' + part.status : '' }}</option>
          </select>
          <button type="button" class="link" :aria-label="row.id + ' 预览车型'" @click="inspect(row)">预览</button>
        </div>
        <small v-if="row.legacy">旧方案未指定型号，沿用原驱动默认车型</small>
        <small v-else-if="row.part.id === initial">{{ plateName(line.plateId) }}默认车型</small>
      </div>
      <div v-if="row.issue" class="issue" role="alert" data-vehicle-issue>
        <b><span aria-hidden="true">!</span>{{ !row.part.vehicle.driveType ? '适配待确认' : row.part.vehicle.driveType !== line.plateId ? '车头不适配' : '车型未关联' }}</b>
        <small>{{ row.issue }}，本车不参与运行。</small>
      </div>
      <div v-else class="match"><span aria-hidden="true">✓</span> 适配本线</div>
      <div class="loads">
        <span class="mobile-label">负载装配</span>
        <div v-for="i in row.slots" :key="i" class="pair">
          <span v-if="row.slots.length > 1">{{ plugins.faces[i].label.split(' · ')[0] }}</span>
          <select :aria-label="row.id + (row.slots.length > 1 ? ' ' + plugins.faces[i].label : '') + ' 负载装配'" :value="plugins.choices.value[i]" @change="choose(i,$event)">
            <option v-for="p in [...builtinPayloads(i), ...plugins.pluginsFor(i)]" :key="p.id" :value="p.id">{{ p.name }}</option>
            <option v-if="!builtinPayloads(i).some(p => p.id === plugins.choices.value[i]) && !plugins.find(plugins.choices.value[i],i)" :value="plugins.choices.value[i]" disabled>待复核 · {{ plugins.choices.value[i] }}</option>
          </select>
          <button v-if="plugins.find(plugins.choices.value[i], i)" class="link" @click="plugins.editing.value = i">绑定变量</button>
          <span v-if="plugins.failures.value[i]" role="alert">{{ plugins.failures.value[i] }}</span>
        </div>
      </div>
      <div class="refs">
        <PropertyManager :editor="editor" :target="{id:'vehicle:'+row.id,partId:row.part.id,label:row.id,fields:motionFields(row.part.id)}" />
        <SignReference :target="{ key:'vehicle:'+row.id, id:row.id, moving:true }" />
        <BodyMarkReference v-if="editSigns.bodyMarks?.templates?.length" :vehicle="row.id" :cars="cars" :doc="editSigns.bodyMarks" @apply="editor.applyBodyMarks($event)" />
      </div>
      <div v-if="row.deviceKey" class="field-state" data-vehicle-state>
        <b>现场 · 只读</b> {{ sourceFor(row.deviceKey) ? sourceLabel(sourceFor(row.deviceKey)) : row.deviceKey }}
        <small v-if="sourceError || sourceNotice(row.part.id, sourceFor(row.deviceKey))" class="review" data-source-notice>
          {{ sourceError || sourceNotice(row.part.id, sourceFor(row.deviceKey)) }}
        </small>
        <small v-if="sourceReadings(sourceFor(row.deviceKey))">
          {{ fmtTimeShort(sourceFor(row.deviceKey).observedAt) }} · {{ sourceReadings(sourceFor(row.deviceKey)) }}
        </small>
      </div>
    </div>
    <p v-if="plugins.storageError.value || plugins.errors.value.length" role="alert">{{ plugins.storageError.value || plugins.errors.value.join(' · ') }}</p>
    <PayloadDialog v-if="plugins.editing.value >= 0" :host="plugins" :count="plugins.vehicleIds.length" :in-design="!!current" />
    <VehicleLinksDialog v-if="linking" @apply="editor.saveVehicleLinks($event)" @close="linking = false" />
    <dialog ref="dialog" class="vehicle-edit" aria-label="编辑本线小车" @close="editing = false">
      <form @submit.prevent="submit">
        <header><strong>{{ line.name }} · {{ draft.length }} 辆车</strong><button type="button" class="btn small" @click="add">＋ 添加小车</button></header>
        <p v-if="sourceError" role="status">{{ sourceError }} 已有来源可保留或解除。</p>
        <div class="draft-list">
          <div v-for="(car,i) in draft" :key="i" class="draft-row" :class="{ mismatch: !!issueFor(car) }">
            <label>车号<input v-model="car.id" maxlength="64" :aria-label="'小车编号 ' + (i+1)" data-vehicle-id required /></label>
            <label>小车型号 · 部件库<select v-model="car.partId" :aria-label="'小车型号 ' + (i+1)" data-draft-model>
              <option v-if="!car.partId" value="" disabled>请选择小车型号</option>
              <option v-for="part in options" :key="part.id" :value="part.id" :class="{ issue: part.status }">{{ part.name }}{{ part.status ? ' · ' + part.status : '' }}</option>
            </select></label>
            <button type="button" :disabled="draft.length===1" class="btn small ghost" data-remove-vehicle @click="draft.splice(i,1)">移除</button>
            <label class="source-picker">现场设备 · 只读状态源
              <select v-model="car.deviceKey" :aria-label="'现场设备 ' + (i+1)" data-live-source>
                <option value="">不关联现场设备</option>
                <option v-if="car.deviceKey && !sourceFor(car.deviceKey)" :value="car.deviceKey">{{ car.deviceKey }} · 暂无状态</option>
                <option v-for="s in sources.values()" :key="s.deviceKey"
                  :value="sourceFor(car.deviceKey) === s ? car.deviceKey : s.deviceKey"
                  :disabled="s.reviewStatus === 'retired'">{{ sourceLabel(s) }}</option>
              </select>
            </label>
            <small v-if="car.deviceKey && !sourceError && sourceNotice(car.partId, sourceFor(car.deviceKey))" class="review" data-draft-notice>
              {{ sourceNotice(car.partId, sourceFor(car.deviceKey)) }}
            </small>
            <small v-if="issueFor(car)" class="issue" role="alert">{{ issueFor(car) }}。可保存，本车暂不参与运行。</small>
          </div>
        </div>
        <p v-if="error" role="alert">{{ error }}</p>
        <template v-else-if="removed.length || losses.length">
          <p v-if="removed.length" role="alert">改号或移除将清除 {{ removed.join('、') }} 的实例属性、负载、车身标识、信息牌和变量绑定。</p>
          <p v-for="item in losses" :key="item" role="alert">{{ item }}</p>
          <p>可通过「撤销」恢复此次变更前的配置。</p>
        </template>
        <p v-else>每条线路至少保留一辆车，车号在整张地图内唯一。当前为{{ plateName(line.plateId) }}。</p>
        <footer><button type="button" class="btn" @click="dialog.close()">取消</button>
          <button data-save-vehicles class="btn primary" :disabled="!!error">{{ removed.length || losses.length ? '确认变更并清理' : '保存小车' }}</button></footer>
      </form>
    </dialog>
    <dialog ref="preview" class="vehicle-preview" aria-label="车型预览" @close="inspecting = null">
      <template v-if="inspecting">
        <header><strong>{{ inspecting.id }} · {{ inspecting.part.name }}</strong><button type="button" class="btn small" @click="preview.close()">关闭</button></header>
        <p>部件库 → 小车 · {{ inspecting.part.id }}</p>
        <div class="stage">
          <VehicleMarkPreview overview :car="cars.find(c => c.id === inspecting.id)" :doc="editSigns.bodyMarks" />
        </div>
        <p>{{ inspecting.part.tagline }} · {{ inspecting.part.specs[0] }}</p>
        <div :class="inspecting.issue ? 'issue' : 'match'">{{ inspecting.issue || '适配' + plateName(line.plateId) }} · 仅预览车体，可拖动旋转、滚轮缩放</div>
      </template>
    </dialog>
  </div>
</template>
<style scoped>
.vehicle-manager { container-type:inline-size; line-height:1.5 }
.tools, .pair, header, footer { display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-width:0 }
.tools { padding:12px; background:var(--bg-subtle); border-radius:10px; margin-bottom:8px }
.summary { flex:1 1 220px; min-width:0 }
.summary .issue { display:inline-block; margin-left:8px; font-weight:600 }
.columns { display:grid; grid-template-columns:minmax(95px,.7fr) minmax(242px,1.65fr) minmax(136px,1.15fr) minmax(155px,1.2fr) minmax(136px,1fr); gap:12px; padding:16px 14px; align-items:center }
.columns > *, label, form { min-width:0 }
.legend { padding-block:10px; font-weight:500; color:var(--muted); font-size:12px; border-bottom:1px solid var(--line) }
.record { border-bottom:1px solid var(--line) }
.identity strong, header strong { color:var(--text); font-size:14px }
small, label, p, .mobile-label { display:block; font-size:12px; color:var(--muted); margin:4px 0 0 }
.mobile-label { display:none }
input,select { box-sizing:border-box; min-width:0; max-width:100%; border:1px solid var(--input-border); border-radius:7px; background-color:var(--input-bg); padding:7px 8px; font:inherit; color:var(--text); height:35px }
select { padding-right:26px; cursor:pointer; text-overflow:ellipsis }
select:focus-visible, input:focus-visible, button:focus-visible { outline:2px solid var(--accent); outline-offset:2px }
.tools select { max-width:min(250px,100%) }
.pair { gap:8px }
.pair select { flex:1 1 90px; width:0 }
.refs { display:grid; gap:6px }
.loads .pair + .pair { margin-top:6px }
.loads .pair span { font-size:12px }
.link { background:none; border:0; padding:4px 0; font:inherit; color:var(--accent-text); cursor:pointer }
.link:hover { text-decoration:underline }
.match { color:var(--ok-text); font-weight:500 }
.match span, .issue b span { display:inline-grid; place-content:center; font-size:12px; width:17px; height:17px; border-radius:50%; background:var(--ok-soft); margin-right:4px }
.mismatch { border-radius:9px; background:var(--err-soft); box-shadow:inset 3px 0 var(--err-text); border-color:var(--err-border) }
.mismatch .identity strong, .issue, .issue small, p[role=alert] { color:var(--err-text) }
.issue b span { background:var(--err-text); color:var(--surface) }
.mismatch .model select, .draft-row.mismatch select { border-color:var(--err-text); color:var(--err-text) }
option:not(.issue) { color:var(--text) }
dialog { box-sizing:border-box; width:min(630px,95vw); max-width:95vw; border:1px solid var(--line); border-radius:14px; padding:20px; color:var(--text); background:var(--surface); box-shadow:var(--shadow-lg); overflow-wrap:anywhere }
dialog::backdrop { background:rgb(15 23 42 / 40%) }
header { justify-content:space-between }
footer { justify-content:flex-end; padding-top:8px }
form, .draft-list { display:grid; gap:10px; grid-template-columns:minmax(0,1fr) }
.draft-list { overflow-y:auto; max-height:50dvh }
.draft-row { display:grid; grid-template-columns:minmax(100px,.8fr) minmax(180px,1.3fr) auto; gap:8px; align-items:end; background-color:var(--bg-subtle); padding:10px; border-radius:8px }
.draft-row.mismatch { background-color:var(--err-soft) }
.draft-row small { grid-column:1/-1 }
.source-picker,.field-state { grid-column:1/-1; min-width:0 }
.field-state { background:var(--bg-subtle); border-radius:7px; padding:8px 12px; font-size:12px; overflow-wrap:anywhere }
.field-state b { margin-right:8px; color:var(--accent-text) }
.review { color:var(--warn-text) }
label select,label input { width:100%; margin-top:4px; font-size:13px }
.stage { position:relative; height:clamp(180px,38vh,340px); margin:14px 0; border-radius:10px; overflow:hidden }
.vehicle-preview p { margin:6px 0 }
@container (max-width:900px) {
  .legend { display:none }
  .record { grid-template-columns:minmax(0,1fr) auto; gap:8px 18px }
  .identity { grid-area:1 / 1 }
  .refs,.model,.loads,.record > .issue,.record > .match { grid-column:1/-1 }
  .pair { max-width:420px }
  .mobile-label { display:block; margin:2px 0 4px }
  .tools { gap:7px; padding:9px }
}
@media(max-width:590px){
  dialog { padding:12px }
  .draft-row { grid-template-columns:minmax(0,1fr) auto }
  .draft-row label:nth-child(2) { grid-area:2 / 1 / 3 / -1 }
  .draft-row button { grid-area:1 / 2 }
}
</style>
