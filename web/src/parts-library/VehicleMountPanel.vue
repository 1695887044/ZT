<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import { equipment } from '../twin/editorSession.js'
import { SIDE_ID, mountFaces } from '../components/track-models/vehicleMounts.js'
import { SIDE_PLUGIN } from '../components/track-models/sideMountedRgv.js'
import { previewLoads } from './previewPayloads.js'
import { describePlugin } from '../components/payloads/pluginHost.js'
import xyzStage from '../../../deploy/payloads/xyz-stage.payload.js'
import { usePayloads } from '../components/payloads/usePayloads.js'
import PayloadDialog from '../components/payloads/PayloadDialog.vue'

const props = defineProps({
  vehicle: { type: Object, required: true }, selected: { type: Number, default: 0 },
  faces: Array, mount: { type: Function, required: true }
})
const emit = defineEmits(['select'])
// 父级按型号重建面板。只针对当前预览车读取存档，避免改动线路、方案或别的车型。
const modelId = props.vehicle.id
const specs = mountFaces(modelId)
const side = modelId === SIDE_ID
const offline = location.protocol === 'file:'
const bundled = side ? SIDE_PLUGIN : specs.some(f => f.payloadIds.includes(xyzStage.id))
  ? { ...describePlugin(xyzStage), file: 'xyz-stage.payload.js', version: 'bundled' } : null
const host = usePayloads({
  scope: 'parts.' + modelId, vehicleIds: [modelId], modelId, previewName: props.vehicle.name,
  count: () => specs.length, bundled, equipment, previewLoads, mount: sync
})
const { editing, storageError, packets, choices, errors, failures, loading } = host
const choice = computed(() => choices.value[props.selected])
const plugins = computed(() => host.pluginsFor(props.selected))
const available = computed(() => plugins.value.length > 0)
const plugin = computed(() => plugins.value.find(d => d.id === choice.value))
const missing = computed(() => !plugin.value && choice.value !== 'none')
const hint = computed(() => {
  if (!available.value) return '负载适配待现场确认，当前面保留空闲。'
  if (missing.value) return '未找到已保存的插件，可刷新插件目录或重新选择。'
  if (choice.value === 'none') return '当前面空闲，选装负载后可绑定变量。'
  if (!plugin.value.fields.length) return '此负载没有可绑定的变量。'
  if (failures.value[props.selected]) return ''
  const packet = packets[props.selected].value
  const cargo = packet?.data.cargo
  const material = typeof cargo === 'boolean' ? (cargo ? ' · 有料' : ' · 无料') : ''
  return host.status(props.selected) + material
})

// 主动换装须先通过模型校验再存档。后续只读数据变化仅更新对应面的实例。
let ready = false
const applied = []
function sync(i) {
  if (!ready) return
  const id = choices.value[i], packet = packets[i].value
  const def = host.find(id, i) ?? null
  if (applied[i]?.def === def && applied[i].packet === packet && !failures.value[i]) return
  props.mount(modelId, packet, def, i)
  applied[i] = { def, packet }
}
function restore(i) {
  try { sync(i) } catch (err) { failures.value[i] = '无法装载。' + err.message }
}
function choose(event) {
  if (!host.apply(props.selected, event.target.value)) event.target.value = choice.value
}
packets.forEach((packet, i) => watch([packet, () => host.find(choices.value[i], i)], () => restore(i)))
onMounted(async () => {
  ready = true
  await nextTick()
  if (!ready) return
  packets.forEach((_, i) => restore(i))
  if (!offline && choices.value.some((id,i) => id !== 'none' && !host.find(id,i))) host.refresh()
})
onBeforeUnmount(() => { ready = false })
</script>

<template>
  <section class="mounts" aria-label="安装板与负载" :data-mount-vehicle="modelId">
    <div class="header">
      <strong>安装板与负载</strong>
      <span>单件预览 · 每面最多一件</span>
      <button v-if="available && !offline" type="button" class="refresh" :disabled="loading" @click="host.refresh">
        {{ loading ? '读取中…' : '刷新插件' }}
      </button>
    </div>
    <div class="row">
      <div class="plates" role="group" aria-label="安装板和安装面">
        <button v-for="(face, i) in host.faces" :key="face.plateId + '/' + face.faceId" type="button" class="plate"
          :data-plate="face.plateId" :data-face="face.faceId" :aria-pressed="i === selected" @click="emit('select', i)">
          <span class="title"><i></i>{{ face.label }} <small>{{ face.normal }}</small></span>
          <span class="state">{{ face.widthMm }} × {{ face.lengthMm }} mm
            <b v-if="faces?.[i]?.lift">{{ Math.round(faces[i].lift.height) }} mm</b>
            <b v-else-if="host.faces.length > 1">{{ choices[i] === 'none' ? '空闲' : '已装' }}</b>
          </span>
          <span v-if="faces?.[i]?.warning" class="warn">请检查读数</span>
        </button>
      </div>
      <div class="tools">
        <label>负载<select aria-label="当前安装面负载" :value="choice" :disabled="!available || loading" @change="choose">
          <option value="none">空闲 · 不装负载</option>
          <option v-if="missing" :value="choice" disabled>未找到 · {{ choice }}</option>
          <option v-for="d in plugins" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select></label>
        <button type="button" class="bind" data-bind-payload :data-side-binding="side ? '' : null"
          :disabled="!plugin?.fields.length || loading" @click="editing = selected">变量绑定</button>
      </div>
    </div>
    <div v-if="hint" class="note" :class="{ warn: missing || (plugin && !packets[selected].value?.ready) }" role="status">{{ hint }}</div>
    <div v-if="failures[selected]" role="alert">{{ failures[selected] }}</div>
    <div v-if="storageError" role="alert">{{ storageError }}</div>
    <div v-for="err in errors" :key="err" role="alert">{{ err }}</div>
  </section>
  <PayloadDialog v-if="editing >= 0" :host="host" :count="host.faces.length" />
</template>

<style scoped>
.mounts { flex: 1 0 100%; min-width: 0; box-sizing: border-box; padding: 12px 14px; display: grid; gap: 9px; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; font-size: 13px; container-type: inline-size; }
.header, .row, .tools, label, .title, .state { display: flex; align-items: center; gap: 8px; }
.header strong { font-size: 14px; color: var(--text); }
.header span, .state, small, .note { font-size: 12px; color: var(--muted); font-weight: 400; }
.refresh { background: none; border: 0; color: var(--accent-text); font: inherit; margin-left: auto; cursor: pointer; padding: 2px 0; }
.plates { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; flex: 1; }
.plate, .bind, select { border-radius: 8px; border: 1px solid var(--line-strong); color: var(--text-2); background: var(--surface); padding: 8px 12px; font: inherit; cursor: pointer; }
.plate { display: flex; text-align: left; gap: 4px 12px; flex-wrap: wrap; justify-content: space-between; align-items: center; min-height: 48px; }
.plate[aria-pressed=true], .plate:hover, .bind:enabled:hover { border-color: var(--accent-border); color: var(--accent-text); background: var(--accent-soft); }
.title { gap: 6px; font-weight: 650; }
.title i { height: 9px; width: 9px; border: 1px solid currentColor; border-radius: 50%; }
[aria-pressed=true] i { background: var(--accent); border-color: var(--accent); }
.state { font-variant-numeric: tabular-nums; flex-wrap: wrap; gap: 3px 8px; }
.state b { color: var(--text); }
.warn, [role=alert] { color: var(--warn-text); overflow-wrap: anywhere; }
.tools, label { min-width: 0; }
label { flex: 1; }
select { width: 190px; min-width: 0; min-height: 36px; appearance: auto; text-overflow: ellipsis; }
.bind { min-height: 36px; font-weight: 600; }
.bind:enabled { color: var(--accent-text); border-color: var(--accent-border); }
button:disabled, select:disabled { cursor: default; opacity: .65; }
@container (max-width: 755px) {
  .row { display: grid; grid-template-columns: minmax(0,1fr); }
  .plate { padding: 7px 9px; }
  label { display: grid; grid-template-columns: auto minmax(0,1fr); }
  select { width: 100%; padding-inline: 6px; }
}
@container (max-width: 420px) {
  .header span { display: none; }
  .title { gap: 4px; font-size: 12px; }
  .bind { padding-inline: 8px; }
}
</style>
