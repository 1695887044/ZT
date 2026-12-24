<template>
  <dialog ref="dialog" class="payload-dialog" aria-labelledby="payload-heading" @cancel.prevent="close">
    <form @submit.prevent="save">
      <header>
        <div><h3 id="payload-heading">{{ host.previewName ? '负载变量绑定' : '安装板负载插件' }}</h3><small>{{ inDesign ? '应用后请保存方案' : '按安装面保存到当前浏览器' }} · 仅驱动三维动画</small></div>
        <button v-if="!offline" type="button" class="btn small ghost" :disabled="loading" @click="reload">{{ loading ? '读取中…' : '刷新目录' }}</button>
      </header>
      <section>
        <p v-if="host.faces[index].anchor === 'side-mount'" class="guide">升降从低位向上计 0–1000 mm。面对工作面，左、右夹爪分别外伸 0–120 mm（示意），两组同步开合。升降或开合读数失效时整套机构暂停，外伸读数缺失时该侧保持。</p>
        <p v-else-if="host.previewName" class="guide">{{ offline ? '离线版仅支持手动预览。' : '手动输入可预览姿态，也可绑定小车上报或 PLC 只读变量。' }}设置仅用于当前车型的单件预览。</p>
        <p v-else class="guide">在部署电脑的「公共设置 → 插件管理」导入签名包，再刷新目录。</p>
        <p v-for="error in errors" :key="error" class="warn" role="alert">{{ error }}</p>
        <p v-if="failures[index]" class="warn" role="alert">{{ failures[index] }}</p>
        <p class="mount-label">{{ host.faces[index].label }}（{{ host.faces[index].normal }}） · {{ host.faces[index].widthMm }} × {{ host.faces[index].lengthMm }} mm</p>
        <div class="pair">
          <label v-if="host.previewName">当前小车<input :value="host.previewName" readonly /></label>
          <label v-else>演示小车<select v-model="index" aria-label="演示小车" @change="selectCar">
            <option v-for="(id,i) in host.vehicleIds.slice(0,count)" :key="i" :value="i">{{ id }}{{ host.faces[i].anchor === 'side-mount' ? ' · ' + host.faces[i].label : '' }}</option>
          </select></label>
          <label>负载模型<select v-model="modelId" aria-label="负载模型">
            <option v-if="!host.previewName" value="none">无外挂负载</option>
            <option v-if="builtin" :value="builtin.id">{{ builtin.name }}（内置）</option>
            <option v-if="missing" :value="modelId" disabled>未找到 · {{ modelId }}</option>
            <option v-for="d in definitions" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select></label>
        </div>
        <p v-if="!definitions.length && !loading && !errors.length" class="warn">当前目录没有可用插件。</p>
        <template v-if="def && draft">
          <p v-if="def.guide" class="guide">{{ def.guide }}</p>
          <div class="source-title"><b>数据源</b><button v-if="!offline" type="button" class="btn small ghost" :disabled="reading" @click="loadSources">{{ reading ? '读取中…' : '刷新变量' }}</button></div>
          <select aria-label="负载数据源" :value="sourceIndex" @change="selectSource(Number($event.target.value))">
            <option value="-1">手动预览 · 本地输入</option>
            <option v-if="sourceIndex === -2" value="-2" disabled>未找到 · {{ draft.source.deviceId }} {{ draft.source.templateId }}</option>
            <option v-for="(d,i) in sources" :key="i" :value="i">{{ d.source.kind === 'car' ? '小车' : 'PLC' }} · {{ d.label }}</option>
          </select>
          <p v-if="sourceError" class="warn">{{ sourceError }}</p>
          <p v-if="!offline && !reading && !sources.length" class="guide">暂无通讯变量。可先手动预览，或在设备监控确认小车已上报数据后刷新变量。</p>
          <div class="mapping heads"><span>模型变量</span><span>{{ manual ? '预览值' : '通讯变量' }}</span><span>当前值</span></div>
          <div v-for="f in def.fields" :key="f.key" class="mapping">
            <div><b>{{ f.label }}</b> <small>{{ f.unit }}{{ f.optional ? ' 可选' : '' }}</small><code>{{ f.key }}</code></div>
            <template v-if="manual">
              <select v-if="f.type === 'boolean'" v-model="draft.fields[f.key].value" :aria-label="f.key">
                <option :value="false">{{ f.key === 'grip' ? '张开' : f.key === 'cargo' ? '无料' : '关' }}</option>
                <option :value="true">{{ f.key === 'grip' ? '闭合' : f.key === 'cargo' ? '有料' : '开' }}</option>
              </select>
              <input v-else-if="f.type === 'number'" v-model.number="draft.fields[f.key].value" type="number" step="any" :aria-label="f.key" />
              <input v-else v-model="draft.fields[f.key].value" :aria-label="f.key" />
            </template>
            <select v-else :aria-label="f.key" :value="pointIndex(f.key)" @change="selectPoint(f.key,Number($event.target.value))">
              <option value="-1">未绑定</option>
              <option v-if="pointIndex(f.key) === -2" value="-2" disabled>未找到 · {{ draft.fields[f.key]?.variable }}</option>
              <option v-for="(p,i) in points" :key="i" :value="i">{{ p.label }}</option>
            </select>
            <output :data-reading="f.key" :class="{ warn: packet.issues[f.key] && !f.optional }">{{ packet.issues[f.key] || formatPlcValue(packet.data[f.key]) }}</output>
          </div>
          <p v-if="!manual" class="guide">必需变量无有效读数时暂停负载动画。请核对单位，系统沿用通讯配置中的换算。</p>
        </template>
      </section>
      <footer>
        <small>{{ def?.file || '仅安装管理员审核过的插件' }}</small>
        <button class="btn ghost" type="button" @click="close">取消</button>
        <button class="btn primary" type="submit" :disabled="loading || missing || (def && !draft)">{{ inDesign ? '应用到方案' : '保存并应用' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<script setup>
import { editingId, projectUrl } from '../../platform/projects.js'
const editorProject = editingId.value
const scoped = path => projectUrl(path, editorProject)

import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { request } from '../../api.js'
import { formatPlcValue } from '../../store.js'
import { usePayloadRead } from '../signs/signPlc.js'
import { getPayloadDef } from '../track-models/payloadRegistry.js'
import { makePacket, manualConfig, matchFields, payloadSources } from './payloadData.js'

const props = defineProps({ host: Object, count: Number, inDesign: Boolean })
const { host } = props
const offline = location.protocol === 'file:'
const { errors, failures, loading, editing, choices } = host
const dialog = ref(null), index = ref(editing.value), modelId = ref(choices.value[index.value]), draft = ref(null)
const sources = shallowRef([]), reading = ref(false), sourceError = ref('')
const definitions = computed(() => host.pluginsFor(index.value))
const builtin = computed(() => !host.previewName && choices.value[index.value] !== 'none' && getPayloadDef(choices.value[index.value]))
const def = computed(() => host.find(modelId.value, index.value))
const missing = computed(() => !def.value && !getPayloadDef(modelId.value))
const manual = computed(() => draft.value?.source.kind === 'manual')
const sourceIndex = computed(() => {
  if (manual.value) return -1
  const s = draft.value.source
  const i = sources.value.findIndex(({ source: t }) => t.kind === s.kind && t.deviceId === s.deviceId && t.protocolId === s.protocolId && t.templateId === s.templateId)
  return i < 0 ? -2 : i
})
const points = computed(() => sources.value[sourceIndex.value]?.points || [])
const read = usePayloadRead(() => manual.value ? '' : draft.value?.source.kind)
const packet = computed(() => makePacket(host.vehicleIds[index.value], def.value.fields, draft.value, read))
function selectCar() {
  modelId.value = choices.value[index.value]
  selectModel()
}
function selectModel() {
  draft.value = def.value ? JSON.parse(JSON.stringify(host.config(index.value, def.value))) : null
}
watch(def, selectModel, { immediate: true })
function selectSource(i) {
  draft.value = i < 0 ? manualConfig(def.value.fields) : matchFields(def.value.fields, sources.value[i])
}
function pointIndex(key) {
  const link = draft.value.fields[key]
  if (!link) return -1
  const i = points.value.findIndex(p => p.variable === link.variable && p.bit === link.bit)
  return i < 0 ? -2 : i
}
function selectPoint(key, i) {
  const point = points.value[i]
  if (!point) delete draft.value.fields[key]
  else draft.value.fields[key] = { variable: point.variable, bit: point.bit }
}
let controller
async function loadSources() {
  controller?.abort()
  controller = new AbortController()
  const { signal } = controller
  reading.value = true
  const [cars, protocols, plc] = await Promise.allSettled(['/api/devices','/api/protocols','/api/plc/config'].map(url => request(scoped(url), { signal })))
  if (signal.aborted) return
  const hasCars = Array.isArray(cars.value) && Array.isArray(protocols.value?.profiles)
  sourceError.value = !hasCars || !plc.value?.config ? '部分通讯配置无法读取，请检查采集服务。' : ''
  sources.value = payloadSources(hasCars ? cars.value : [], protocols.value, plc.value?.config)
  reading.value = false
}
function reload() { host.refresh(); loadSources() }
function close() { editing.value = -1 }
function save() {
  if (host.apply(index.value, modelId.value, draft.value)) close()
}
onMounted(() => { dialog.value.showModal(); if (!offline) loadSources() })
onBeforeUnmount(() => { controller?.abort(); dialog.value?.close() })
</script>

<style scoped>
.payload-dialog { padding: 0; border: 1px solid var(--line); border-radius: 16px; background: var(--surface); color: var(--text); width: min(640px, 94vw); margin: auto; box-shadow: var(--shadow-lg); font-size: 13px; }
.payload-dialog::backdrop { background: rgb(10 20 37 / 46%); }
form { display: flex; flex-direction: column; max-height: 88dvh; }
header, footer, .source-title { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
header, footer { padding: 16px 22px; border-bottom: 1px solid var(--line); }
h3 { margin: 0 0 4px; font-size: 17px; }
section { padding: 16px 22px; overflow-y: auto; }
footer { border-top: 1px solid var(--line); border-bottom: 0; }
footer small { margin-right: auto; overflow-wrap: anywhere; }
small, .guide, .heads, code { color: var(--muted); font-size: 12px; }
p { margin: 0 0 12px; line-height: 1.6; overflow-wrap: anywhere; }
.warn { color: var(--warn-text); }
.mount-label { color: var(--accent-text); font-weight: 600; }
.pair { display: grid; grid-template-columns: 2fr 3fr; gap: 12px; }
label { display: grid; gap: 6px; min-width: 0; }
.source-title { margin: 16px 0 6px; }
select, input { min-width: 0; width: 100%; padding-left: 9px; font: inherit; }
.mapping { display: grid; grid-template-columns: 1.4fr 2fr 1fr; gap: 10px; border-bottom: 1px solid var(--line); padding: 10px 0; align-items: center; overflow-wrap: anywhere; }
.mapping code { display: block; width: fit-content; max-width: 100%; margin-top: 3px; }
.mapping output { text-align: right; font-variant-numeric: tabular-nums; }
.heads { margin-top: 12px; }
.heads span:last-child { text-align: right; }
select + p, .mapping + p { margin: 12px 0 0; }
@media (max-width: 540px) {
  header, footer, section { padding: 12px; }
  .pair { grid-template-columns: 1fr; }
  .mapping { grid-template-columns: 1fr 1.25fr; gap: 6px; }
  .mapping output { grid-column: 1 / -1; }
  .heads, footer small { display: none; }
  footer { justify-content: flex-end; }
}
</style>
