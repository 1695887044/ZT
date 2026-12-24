<script setup>
import { computed, defineAsyncComponent, ref, shallowRef } from 'vue'
import { FACES, emptyMarks, exportMark, pruneMarks, saveMarkTemplate } from './bodyMarks.js'
import MarkGraphic from './MarkGraphic.vue'
import BodyMarkReference from './BodyMarkReference.vue'
const BodyMarkDesigner = defineAsyncComponent(() => import('./BodyMarkDesigner.vue'))
const props = defineProps({ cars: Array, doc: Object, scope: String, scene: String, save: Function })
const doc = computed(() => props.doc || emptyMarks())
const templates = computed(() => doc.value.templates || [])
const design = shallowRef(null), error = ref(''), query = ref('')
const models = { dual:'双头', single:'单头', gear:'齿轮单头', side:'侧挂式', hoist:'倒吊式' }
const matches = computed(() => props.cars.filter(c => [c.name,c.id,c.lineId,models[c.kind]].join(' ').toLowerCase().includes(query.value.toLowerCase())))
const uses = id => doc.value.faces.filter(f => f.templateId === id).length
function editTemplate(t, from) {
  error.value = ''
  const car = props.cars.find(c => c.id === from?.vehicle) || props.cars[0]
  const items = t?.items || from?.items
  const data = items ? pruneMarks({ images:doc.value.images, faces:[{vehicle:car.id,face:'mainFront',items}] }) : emptyMarks()
  design.value = { template:true, id:t?.id, name:t?.name || (from ? from.vehicle+' '+FACES[from.face] : ''), cars:[car], data, car }
}
function editVehicle(car) {
  error.value = ''
  design.value = { car, cars:props.cars, data:doc.value }
}
function save(data, name) {
  try {
    const draft = design.value
    const next = draft?.template ? saveMarkTemplate(doc.value, props.cars, draft.id, name, exportMark(data,draft.car.id,'mainFront')) : data
    props.save(next)
    error.value = ''
    design.value = null
  } catch (e) { error.value = e.message }
}
function remove(t) {
  if (uses(t.id) || !window.confirm('确定删除未引用的模板「'+t.name+'」吗？')) return
  save(pruneMarks({ ...doc.value, templates:templates.value.filter(v => v.id !== t.id) }))
}
</script>
<template>
  <div class="mark-manager">
    <div class="bar">
      <strong>标识模板 <small>{{ templates.length }}</small></strong>
      <button type="button" class="btn primary small" data-new-mark-template @click="editTemplate()">＋ 新建模板</button>
    </div>
    <p v-if="!templates.length">上传 Logo 或添加文字后，多辆车可以引用同一模板。需要独立车号时，可单独设计某一面。</p>
    <div v-else class="cards">
      <article v-for="t in templates" :key="t.id">
        <div class="graphic"><MarkGraphic :items="t.items" :images="doc.images" /></div>
        <strong>{{ t.name }}</strong>
        <div class="bar"><small>{{ uses(t.id) }} 个面引用</small>
          <button type="button" class="link" :data-edit-mark-template="t.id" @click="editTemplate(t)">编辑</button>
          <button v-if="!uses(t.id)" type="button" class="link" @click="remove(t)">删除</button>
        </div>
      </article>
    </div>
    <div class="bar section"><strong>车辆与安装面 <small>{{ cars.length }}</small></strong>
      <input type="search" v-model.trim="query" placeholder="搜索车号或车型" aria-label="搜索标识车辆" />
    </div>
    <p v-if="!design && error" role="alert">{{ error }}</p>
    <div class="vehicle" v-for="car in matches" :key="car.id" :data-mark-car="car.id">
      <div><strong>{{ car.name || car.id }}</strong><small>{{ [car.lineId,models[car.kind]].filter(Boolean).join(' · ') }}</small></div>
      <BodyMarkReference expanded :doc="doc" :vehicle="car.id" :cars="cars" @apply="save" />
      <div class="actions"><button type="button" class="btn small" :data-design-marks="car.id" @click="editVehicle(car)">单独设计</button>
        <template v-for="f in doc.faces.filter(f=>f.vehicle===car.id && !f.templateId)" :key="f.face">
          <button type="button" class="link" :data-reuse-mark="f.face" @click="editTemplate(null,f)">{{ FACES[f.face] }}存为模板</button>
        </template>
      </div>
    </div>
    <p v-if="!matches.length">未找到匹配的车辆。</p>
    <BodyMarkDesigner v-if="design" :cars="design.cars" :initial="design.car.id" :scope="scope" :doc="design.data" :map-mode="!scene"
      :template-mode="design.template" :template-name="design.name" :other-names="templates.filter(t=>t.id!==design.id).map(t=>t.name)"
      :uses="design.id ? uses(design.id) : 0" :save-error="error" @close="design=null;error=''" @apply="save" />
  </div>
</template>
<style scoped>
.mark-manager { container-type:inline-size }
.bar { display:flex; align-items:center; gap:12px; flex-wrap:wrap }
.bar>:first-child { margin-right:auto }
strong { font-size:14px; color:var(--text) }
small,p { color:var(--muted); font-size:12px; font-weight:400; line-height:1.65 }
strong small { margin-left:6px }
.cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(208px,100%),1fr)); gap:12px; margin-top:12px }
article { padding:12px; border:1px solid var(--line); border-radius:10px; overflow-wrap:anywhere }
.graphic { background:#f7f9fc; padding:10px; border-radius:6px; margin-bottom:8px }
article .bar { margin-top:4px }
.link { font:inherit; font-size:12px; border:0; padding:3px; color:var(--accent-text); cursor:pointer; background:none }
.link:hover { text-decoration:underline }
.section { margin-top:20px; padding:12px; background:var(--bg-subtle); border-radius:9px }
input { max-width:100%; color:var(--text); background:var(--bg-card); font:inherit; padding:8px; border:1px solid var(--line); border-radius:7px }
.vehicle { display:grid; grid-template-columns:minmax(106px,1fr) minmax(0,4fr) minmax(104px,auto); gap:16px; align-items:center; padding:15px 10px; border-bottom:1px solid var(--line) }
.vehicle small { display:block }
.actions { display:grid; gap:4px; justify-items:end }
[role=alert] { color:var(--err-text) }
@container(max-width:690px) { .vehicle { grid-template-columns:1fr auto; padding:12px 0; gap:8px }.actions { grid-area:1/2 }.vehicle :deep(.mark-ref) { grid-column:1/-1 } }
</style>
