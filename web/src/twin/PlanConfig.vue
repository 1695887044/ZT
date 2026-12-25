<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { editHistory, editSigns } from '../components/map-editor/mapDocumentStore.js'
import { readScene, saveScene, sceneLibrary } from '../components/signs/sceneStorage.js'
import { allSigns, applyPlanSigns, deviceTargets } from './planSignSession.js'
import PropertyManager from './PropertyManager.vue'
import { propertySigns } from './propertyModels.js'
import { equipment, motion } from './editorSession.js'
import VehicleManager from './VehicleManager.vue'
const DeviceDisplay = defineAsyncComponent(() => import('../components/signs/DeviceDisplay.vue'))
const SignManager = defineAsyncComponent(() => import('../components/signs/SignManager.vue'))
const BodyMarkManager = defineAsyncComponent(() => import('../components/signs/BodyMarkManager.vue'))
const props = defineProps({ section:String, editor:Object, motionTargets:Array, targets:Array, cars:Array, plugins:Object, builtinPayloads:Function })
const emit = defineEmits(['motion', 'back', 'scope-change'])
// 定位链接只选择范围、对象和实例，不执行任何写入。
const vehicles = props.section === 'vehicles'
const marks = props.section === 'marks'
const readLocation = () => new URLSearchParams(location.hash.split('?')[1])
const route = shallowRef(readLocation())
const display = computed(() => vehicles && route.value.has('display'))
const list = computed(() => vehicles && !display.value)
const scope = ref(display.value && route.value.get('scope') || 'plan')
function syncDisplay() {
  if (!location.hash.startsWith('#/vehicles')) return
  route.value = readLocation()
  scope.value = route.value.get('scope') || 'plan'
}
if (vehicles) {
  window.addEventListener('hashchange', syncDisplay)
  onBeforeUnmount(() => window.removeEventListener('hashchange', syncDisplay))
}
const focus = computed(() => display.value && scope.value === (route.value.get('scope') || 'plan')
  ? { key:route.value.get('display'), board:route.value.get('board'), face:route.value.get('face') } : {})
const scenes = shallowRef([]), signRecord = shallowRef(), markRecord = shallowRef()
const problem = ref(''), status = ref(''), loadError = ref('')
const scene = computed(() => scenes.value.find(s => s.id === scope.value))
const isPlan = computed(() => scope.value === 'plan')
const title = computed(() => scene.value?.label || '当前方案')
const targets = computed(() => isPlan.value ? [...props.targets, ...propertySigns(deviceTargets.value,motion.value)] : signRecord.value?.targets || [])
const otherTargets=computed(()=>(props.motionTargets || []).filter(t=>!t.vehicle))
const selected=ref('')
const propertyTarget=computed(()=>otherTargets.value.find(t=>t.id===selected.value) || otherTargets.value[0])
const cars = computed(() => isPlan.value ? props.cars : scene.value?.cars || [])
const signs = computed(() => isPlan.value ? allSigns.value : sceneLibrary(signRecord.value))
const body = computed(() => isPlan.value ? editSigns.value.bodyMarks : markRecord.value?.doc)
const options = computed(() => scenes.value.filter(s => !marks || s.cars.length))
watch(list, async hidden => {
  if (hidden || scenes.value.length) return
  try {
    const { sceneCatalog } = await import('../components/signs/sceneCatalog.js')
    scenes.value = sceneCatalog()
  } catch { loadError.value = '未能读取演示与单件目录，请刷新后重试。' }
}, { immediate:true })
watch(isPlan, value => emit('scope-change', value), { immediate:true })
watch([scope, scenes], () => {
  problem.value = status.value = ''
  signRecord.value = markRecord.value = undefined
  if (isPlan.value) return
  if (!scene.value) {
    problem.value = scenes.value.length ? '未找到此场景，请重新选择配置范围。' : '正在读取场景…'
    return
  }
  try {
    if (!marks) signRecord.value = readScene(scope.value, 'signs', scene.value.targets(equipment.value, props.plugins))
    if (marks || display.value && cars.value.length) markRecord.value = readScene(scope.value, 'marks', cars.value)
  } catch { problem.value = '场景配置无法读取，已保留原存档。请选择其他场景或检查本机数据。' }
}, { immediate:true })
function saveLocal(record, next) {
  record.value = saveScene(record.value, next)
  status.value = '已保存到当前浏览器。'
}
function saveMarks(next) {
  if (isPlan.value) props.editor.applyBodyMarks(next)
  else saveLocal(markRecord, next)
}
function saveSigns(next) {
  if (!isPlan.value) return saveLocal(signRecord, next)
  applyPlanSigns(next)
  props.editor.showNotice('信息牌已应用，请保存方案。')
}
</script>
<template>
  <section class="plan-config" :data-config="section">
    <div class="tools">
      <button class="btn small" @click="emit('back')">← 返回地图</button>
      <nav v-if="vehicles" aria-label="设备配置">
        <a href="#/vehicles" :aria-current="list ? 'page' : undefined">小车列表</a>
        <a href="#/vehicles?display=" data-open-display :aria-current="display ? 'page' : undefined">设备显示</a>
      </nav>
      <label v-if="!list">配置范围
        <select v-model="scope" data-design-scope aria-label="配置范围">
          <option value="plan">当前方案</option>
          <optgroup label="本机演示"><option v-for="s of options.filter(s=>!s.part)" :key="s.id" :value="s.id">{{ s.label }}</option></optgroup>
          <optgroup label="单件预览"><option v-for="s of options.filter(s=>s.part)" :key="s.id" :value="s.id">{{ s.label }}</option></optgroup>
        </select>
      </label>
      <template v-if="isPlan">
        <button class="btn small ghost" :disabled="!editHistory.past.length" @click="editor.undo($event)">撤销</button>
        <button class="btn small ghost" :disabled="!editHistory.future.length" @click="editor.redo($event)">重做</button>
      </template>
      <span role="status">{{ isPlan ? editor.notice : status || '应用后保存在当前浏览器，独立于方案。' }}</span>
    </div>
    <p v-if="loadError" role="alert">{{ loadError }}</p>
    <div class="tools" v-if="list && propertyTarget">
      <label>负载、轨道与设备
        <select :value="propertyTarget.id" aria-label="属性对象" style="max-width:min(300px, 70vw)" @change="selected=$event.target.value">
          <option v-for="t in otherTargets" :key="t.id" :value="t.id">{{t.label}}</option>
        </select>
      </label>
      <PropertyManager :key="propertyTarget.id" :target="propertyTarget" :editor="editor" caption="设备属性" />
    </div>
    <VehicleManager v-if="list" :editor="editor" :plugins="plugins" :cars="cars" :builtin-payloads="builtinPayloads" @motion="emit('motion')" />
    <p v-else-if="problem" role="alert">{{ problem }}</p>
    <DeviceDisplay v-else-if="display" :key="scope" :signs="signs" :marks="body" :cars="cars" :targets="targets"
      :scope="title" :scene="scene?.id" :focus="focus" :save-signs="saveSigns" :save-marks="saveMarks" />
    <BodyMarkManager v-else-if="marks" :key="scope" :cars="cars" :scope="title" :scene="scene?.id" :doc="body" :save="saveMarks" />
    <SignManager v-else :key="scope" :doc="signs" :targets="targets" :scope="title" :scene="scene?.id" :save="saveSigns" />
  </section>
</template>
<style scoped>
.plan-config { padding:16px 22px 24px; color:var(--text-2); font-size:13px; overflow-wrap:anywhere; min-width:0 }
.tools { display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding-bottom:14px; margin-bottom:17px; border-bottom:1px solid var(--line) }
nav { display:flex; gap:2px; padding:3px; background:var(--bg-subtle); border:1px solid var(--line); border-radius:9px }
nav a { text-decoration:none; color:var(--text-2); padding:6px 12px; border-radius:6px; white-space:nowrap }
nav a[aria-current],nav a:hover { background:var(--bg-card); color:var(--accent-text); box-shadow:0 1px 3px #08152b16 }
.tools span { font-size:12px; color:var(--muted); margin-left:auto }
.tools label { display:flex; align-items:center; flex-wrap:wrap; gap:8px; max-width:100% }
.tools select { padding:7px 8px; border:1px solid var(--line); border-radius:7px; font:inherit; background:var(--bg-card); color:var(--text); max-width:min(280px,100%); min-width:0 }
[role=alert] { color:var(--err-text) }
@media(max-width:680px){.plan-config {padding:10px}.tools label {flex:1 1 100%;order:-1}.tools select {flex:1}.tools span {margin-left:0}}
</style>
