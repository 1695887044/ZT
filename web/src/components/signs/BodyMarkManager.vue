<script setup>
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { emptyMarks, exportMark, pruneMarks, saveMarkTemplate } from './bodyMarks.js'
import { markReferences, referenceCounts } from './displayReferences.js'
import MarkGraphic from './MarkGraphic.vue'
import ReferenceTable from './ReferenceTable.vue'
const BodyMarkDesigner = defineAsyncComponent(() => import('./BodyMarkDesigner.vue'))
const props = defineProps({ cars:Array, doc:Object, scope:String, scene:String, save:Function })
const doc = computed(() => props.doc || emptyMarks())
const templates = computed(() => doc.value.templates || [])
const rows = computed(() => markReferences(doc.value, props.cars, props.scene))
const counts = computed(() => referenceCounts(rows.value))
const uses = id => counts.value.get(id) || 0
const design = shallowRef(null), error = ref(''), linked = ref('')
const active = computed(() => templates.value.find(t => t.id === linked.value))
watch(active, t => { if (!t) linked.value = '' })
// 编辑模板不依赖方案是否已有车辆，预览车不会写入文档。
const sample = { id:'示例车', kind:'dual' }
function editTemplate(t, duplicate = false) {
  error.value = ''
  const data = t ? pruneMarks({ images:doc.value.images, faces:[{vehicle:sample.id,face:'mainFront',items:t.items}] }) : emptyMarks()
  design.value = { id:duplicate ? undefined : t?.id, name:duplicate ? t.name.slice(0,44)+' 副本' : t?.name || '', data }
}
function save(data, name) {
  try {
    const next = design.value ? saveMarkTemplate(doc.value, props.cars, design.value.id, name, exportMark(data,sample.id,'mainFront')) : data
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
      <strong>车身标识模板 <small>{{ templates.length }}</small></strong>
      <button type="button" class="btn primary small" data-new-mark-template @click="editTemplate()">＋ 新建模板</button>
    </div>
    <p v-if="!templates.length">新建模板，添加 Logo、文字或色块。保存后可在设备显示中按车头和朝向引用。</p>
    <div v-else class="cards">
      <article v-for="t in templates" :key="t.id" :class="{active:linked===t.id}">
        <div class="graphic"><MarkGraphic :items="t.items" :images="doc.images" /></div>
        <strong>{{ t.name }}</strong>
        <div class="bar"><button type="button" class="link count" :aria-pressed="linked===t.id" @click="linked=linked===t.id?'':t.id">{{ uses(t.id) }} 个面引用</button>
          <button type="button" class="link" :data-edit-mark-template="t.id" @click="editTemplate(t)">编辑</button>
          <button class="link" @click="editTemplate(t,true)">复制</button>
          <button v-if="!uses(t.id)" type="button" class="link" @click="remove(t)">删除</button>
        </div>
      </article>
    </div>
    <p v-if="!design && error" role="alert">{{ error }}</p>
    <ReferenceTable :rows="rows" :linked="linked" :name="active?.name" :scene="scene" @reset="linked=''" />
    <BodyMarkDesigner v-if="design" :cars="[sample]" :initial="sample.id" :scope="scope" :doc="design.data" :map-mode="!scene"
      template-mode :template-name="design.name" :other-names="templates.filter(t=>t.id!==design.id).map(t=>t.name)"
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
.active { border-color:var(--accent) }
.count { color:var(--muted) }
.count[aria-pressed=true] { color:var(--accent-text); text-decoration:underline }
[role=alert] { color:var(--err-text) }
</style>
