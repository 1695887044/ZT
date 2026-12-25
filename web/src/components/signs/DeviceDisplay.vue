<script setup>
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { FACES, emptyMarks, exportMark, saveMarkTemplate, faceKeys, validateMarks } from './bodyMarks.js'
import { groups, searchText, targetName, targetType, vehicleKey } from './displayReferences.js'
import { layoutLabels, linkTemplate } from './planSigns.js'
import { signModes } from './signRegistry.js'
import BodyMarkReference from './BodyMarkReference.vue'
import SignReference from './SignReference.vue'
const SignDesigner = defineAsyncComponent(() => import('./SignDesigner.vue'))
const BodyMarkDesigner = defineAsyncComponent(() => import('./BodyMarkDesigner.vue'))
const props = defineProps({ signs:Object, marks:Object, cars:Array, targets:Array, scope:String, scene:String,
  focus:Object, saveSigns:Function, saveMarks:Function })
const group = ref(''), query = ref(''), selected = ref(''), design = ref(''), error = ref(''), status = ref('')
const batchMode = ref(false), batch = ref(''), checked = ref(new Set())
const face = ref('mainFront'), batchType = ref('signs')
const limit = ref(80), list = ref()
const names = computed(() => layoutLabels(props.signs.templates))
const marks = computed(() => props.marks || emptyMarks())
const vehicleMap = computed(() => new Map(props.cars.map(c => [vehicleKey(c.id, props.scene), c])))
const types = computed(() => [...new Set(props.targets.map(targetType))])
const matches = computed(() => props.targets.filter(t => (!group.value || targetType(t) === group.value)
  && (!query.value || searchText(t).includes(query.value.toLowerCase()))))
const current = computed(() => matches.value.find(t => t.key === selected.value))
const car = computed(() => vehicleMap.value.get(current.value?.key))
const localFaces = computed(() => marks.value.faces.filter(f => f.vehicle === car.value?.id && !f.templateId))
const focus = computed(() => props.focus.key === current.value?.key ? props.focus : {})
const boardId = ref('')
const marking = computed(() => batchType.value === 'marks')
const templates = computed(() => marking.value ? marks.value.templates || [] : props.signs.templates)
const available = computed(() => {
  if (!marking.value) return matches.value.filter(t => !t.dormant)
  const occupied = new Set(marks.value.faces.filter(f => f.face === face.value).map(f => f.vehicle))
  return matches.value.filter(t => {
    const c = vehicleMap.value.get(t.key)
    return c && faceKeys(c.kind).includes(face.value) && !occupied.has(c.id)
  })
})
const options = computed(() => batchMode.value ? available.value : matches.value)
const chosen = computed(() => available.value.filter(t => checked.value.has(t.key)))
const all = computed(() => !!chosen.value.length && chosen.value.length === available.value.length)
function resetBatch() {
  checked.value.clear()
  batch.value = ''
  limit.value = 80
}
function select(key) {
  selected.value = key
  error.value = status.value = ''
}
watch([group, query], () => {
  resetBatch()
  select(matches.value[0]?.key || '')
})
watch([batchType, face, batchMode], resetBatch)
watch(() => props.focus, async f => {
  batchMode.value = false
  query.value = group.value = ''
  await nextTick()
  select(f.key || props.targets[0]?.key || '')
  const index = props.targets.findIndex(t => t.key === selected.value)
  limit.value = Math.max(80,index+1)
  await nextTick()
  const row = list.value?.querySelector('[aria-pressed=true]')
  if (row && f.key) list.value.scrollTop = row.offsetTop
}, { immediate:true })
function openSigns(id) {
  error.value = status.value = ''
  boardId.value = id || ''
  design.value = 'signs'
}
function apply(doc, type, message = '') {
  try {
    if (type === 'marks') props.saveMarks(doc)
    else props.saveSigns(doc)
    error.value = design.value = ''
    status.value = message
    if (batchMode.value) checked.value.clear()
  } catch (e) { error.value = e.message }
}
function attach() {
  error.value = status.value = ''
  try {
    if (marking.value) {
      const faces = chosen.value.map(t => ({ vehicle:vehicleMap.value.get(t.key).id, face:face.value, templateId:batch.value }))
      const doc = validateMarks({ ...marks.value, faces:[...marks.value.faces, ...faces] }, props.cars)
      apply(doc, 'marks', '已为 ' + faces.length + ' 个空白面引用标识。')
    } else {
      const doc = linkTemplate(props.signs, chosen.value, batch.value)
      if (doc === props.signs) { error.value = '选中设备均已引用此模板。'; return }
      apply(doc, 'signs', '已新增 ' + (doc.boards.length - props.signs.boards.length) + ' 块信息牌，已跳过重复引用。')
    }
  } catch (e) { error.value = e.message }
}
function reuse(f) {
  const name = window.prompt('保存为新的车身标识模板，当前面仍保留单独设计。', f.vehicle + ' ' + FACES[f.face])
  if (name === null) return
  try {
    apply(saveMarkTemplate(marks.value, props.cars, undefined, name, exportMark(marks.value, f.vehicle, f.face)), 'marks', '已保存模板「' + name.trim() + '」。')
  } catch (e) { error.value = e.message }
}
</script>

<template>
  <div class="display">
    <div class="bar">
      <strong>设备显示</strong>
      <select v-model="group" aria-label="设备类型" data-sign-group>
        <option value="">全部类型</option>
        <option v-for="k of types" :key="k" :value="k">{{ groups[k] || '装配' }}</option>
      </select>
      <input v-model.trim="query" type="search" aria-label="搜索设备" placeholder="搜索编号、设备、线路或机构" />
      <button class="btn small" data-batch-mode :aria-pressed="batchMode" @click="batchMode=!batchMode;error=status=''">{{ batchMode ? '返回单台配置' : '批量引用' }}</button>
    </div>
    <p v-if="error && !design" role="alert">{{ error }}</p>
    <p v-if="status" role="status">{{ status }}</p>
    <div class="layout">
      <aside>
        <div class="heading">
          <label v-if="batchMode"><input type="checkbox" aria-label="全选筛选结果" :checked="all" :indeterminate="!!chosen.length && !all"
            :disabled="!available.length" @change="checked=new Set(all ? [] : available.map(t=>t.key))" /> 全选筛选结果</label>
          <span v-else>选择设备</span><small>{{ options.length }} 项</small>
        </div>
        <div ref="list" class="items">
          <template v-for="t in options.slice(0,limit)" :key="t.key">
            <label v-if="batchMode"><input type="checkbox" :value="t.key" v-model="checked" />{{ targetName(t) }}</label>
            <button v-else :aria-pressed="selected===t.key" :data-display-target="t.key" @click="select(t.key)">
              <small>{{ groups[targetType(t)] || '装配' }}</small>{{ targetName(t) }}
            </button>
          </template>
          <p v-if="!options.length">没有匹配的设备。</p>
          <button v-if="options.length>limit" @click="limit+=80">显示更多（剩余 {{ options.length-limit }}）</button>
        </div>
      </aside>
      <section v-if="batchMode" class="batch">
        <strong>批量引用 · 已选 {{ chosen.length }} 台</strong>
        <label>引用类型<select v-model="batchType" aria-label="批量引用类型">
          <option value="signs">信息牌</option><option v-if="vehicleMap.size" value="marks">车身标识</option>
        </select></label>
        <label v-if="marking">安装面<select v-model="face" aria-label="批量安装面">
          <option v-for="(name,key) in FACES" :key="key" :value="key">{{ name }}</option>
        </select></label>
        <label>模板<select v-model="batch" data-sign-batch aria-label="批量引用模板">
          <option value="" disabled>选择模板</option>
          <option v-for="t in templates" :key="t.id" :value="t.id">{{ marking ? t.name : names.get(t.id) }}</option>
        </select></label>
        <p>{{ marking ? '只列出具备该安装面且该面为空的车辆，保留已有设计。' : '自动跳过已引用此模板的设备。变量和显示策略由各设备单独配置。' }}</p>
        <button class="btn small primary" :disabled="!chosen.length || !templates.some(t=>t.id===batch)" data-batch-apply @click="attach">批量引用（{{ chosen.length }}）</button>
      </section>
      <section v-else-if="current" :key="current.key" :data-display-device="current.key">
        <div class="heading"><strong>{{ targetName(current) }}</strong><small>{{ [current.lineId,current.partId].filter(Boolean).join(' · ') }}</small></div>
        <h3>信息牌</h3>
        <p v-if="current.dormant">此装配未加载，保留原有配置。</p>
        <SignReference :doc="signs" :target="current" v-slot="{boards,remove}" @apply="apply($event,'signs')">
          <div class="board" v-for="b in boards" :key="b.id" :class="{focus:focus.board===b.id}" :data-display-board="b.id">
            <div>{{ names.get(b.templateId) }} <small>{{ b.id }}</small>
              <small>{{ b.enabled ? signModes[b.mode] : '停用' }} · {{ b.bindings?.length || 0 }} 项绑定</small>
            </div>
            <div class="bar">
              <button class="btn small" :data-design-signs="current.key" @click="openSigns(b.id)">配置与绑定</button>
              <button class="btn small ghost" :data-unlink-sign="b.id" @click="remove(b)">解除引用</button>
            </div>
          </div>
          <button v-if="!boards.length && !current.dormant" class="btn small" :data-design-signs="current.key" @click="openSigns()">配置信息牌</button>
        </SignReference>
        <template v-if="car">
          <h3>车身标识</h3>
          <BodyMarkReference expanded :doc="marks" :vehicle="car.id" :cars="props.cars" :focus-face="focus.face" @apply="apply($event,'marks')" />
          <p v-if="!marks.templates?.length">可先在「车身标识模板」中新建模板，或为本车单独设计。</p>
          <div class="actions">
            <button class="btn small" :data-design-marks="car.id" @click="design='marks';error=status=''">单独设计</button>
            <button v-for="f in localFaces" :key="f.face" class="btn small ghost" :data-reuse-mark="f.face" @click="reuse(f)">{{ FACES[f.face] }}存为模板</button>
          </div>
        </template>
      </section>
      <section v-else><p>{{ selected ? '未找到原设备，请重新选择。' : '请选择要配置的设备。' }}</p></section>
    </div>
    <SignDesigner v-if="design==='signs' && current" :doc="signs" :targets="targets" :initial="current.key" :initial-board="boardId"
      :scope="scope" :map-mode="!scene" :save-error="error" @close="design=error=''" @apply="apply($event,'signs')" />
    <BodyMarkDesigner v-if="design==='marks' && car" :doc="marks" :cars="props.cars" :initial="car.id" :initial-face="focus.face"
      :scope="scope" :map-mode="!scene" :save-error="error" @close="design=error=''" @apply="apply($event,'marks')" />
  </div>
</template>

<style scoped>
.display { container-type:inline-size; min-width:0 }
.bar,.heading,.actions,.board { display:flex; align-items:center; flex-wrap:wrap; gap:10px }
.display>.bar { margin-bottom:14px }
.bar strong { margin-right:auto }
strong { color:var(--text); font-size:15px }
select,input[type=search] { box-sizing:border-box; padding:7px 9px; max-width:100%; font:inherit; color:var(--text); background:var(--bg-card); border:1px solid var(--line-strong); border-radius:7px }
input[type=search] { width:240px }
input[type=checkbox] { accent-color:var(--accent); margin:0 }
.layout { display:grid; grid-template-columns:minmax(215px,30%) minmax(0,1fr); border:1px solid var(--line); border-radius:10px; overflow:hidden }
aside { border-right:1px solid var(--line); min-width:0 }
.heading { justify-content:space-between; padding:14px; background:var(--bg-subtle) }
.items { overflow:auto; max-height:min(56vh,590px); position:relative }
.items button,.items label,.heading label { display:flex; gap:9px; align-items:center; cursor:pointer }
.items button,.items label { width:100%; padding:12px 14px; box-sizing:border-box; border:none; border-bottom:1px solid var(--line); background:none; color:inherit; font:inherit; text-align:left; overflow-wrap:anywhere }
.items small { flex:0 0 48px }
.items button:hover,.items label:hover { background:var(--bg-subtle) }
.items button[aria-pressed=true] { background:var(--accent-soft); color:var(--accent-text); box-shadow:inset 3px 0 var(--accent) }
section { padding:18px; min-width:0 }
section .heading { margin:-18px -18px 14px }
h3 { font-size:14px; color:var(--text); margin:18px 0 12px }
h3:not(:first-of-type) { border-top:1px solid var(--line); padding-top:18px }
small,p { font-size:12px; color:var(--muted); line-height:1.55 }
.items p { padding:0 14px }
.board { flex:1 0 100%; min-width:0; box-sizing:border-box; justify-content:space-between; padding:10px; border:1px solid var(--line); border-radius:7px; margin-top:10px }
.board small { margin-left:7px }
.board.focus { border-color:var(--accent); background:var(--accent-soft) }
.actions { margin-top:14px }
.batch label { display:grid; gap:6px; max-width:340px; margin-top:16px; grid-template-columns:minmax(0,1fr) }
[role=alert] { color:var(--err-text) }
[role=status] { color:var(--accent-text) }
@container(max-width:660px) {
  .layout { grid-template-columns:minmax(0,1fr) }
  aside { border:0; border-bottom:1px solid var(--line) }
  .items { max-height:155px }
  .display>.bar input[type=search] { order:1; width:100% }
  .board small { display:block; margin:2px 0 0 }
}
</style>
