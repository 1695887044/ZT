<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import SignFace from './SignFace.vue'
import ReferenceTable from './ReferenceTable.vue'
import { layoutLabels } from './planSigns.js'
import { referenceCounts, signReferences } from './displayReferences.js'
const SignDesigner = defineAsyncComponent(() => import('./SignDesigner.vue'))
const props = defineProps({ doc:Object, targets:Array, scope:String, scene:String, save:Function })
const linked = ref(''), design = ref(), error = ref('')
const names = computed(() => layoutLabels(props.doc.templates))
const rows = computed(() => signReferences(props.doc, props.targets))
const counts = computed(() => referenceCounts(rows.value))
watch(names, labels => { if (!labels.has(linked.value)) linked.value = '' })
function apply(doc) {
  try {
    props.save(doc)
    error.value = ''
    design.value = null
  } catch (e) { error.value = e.message }
}
function edit(id, preset=false) { error.value = ''; design.value = { id, preset } }
function remove(t) {
  if (counts.value.has(t.id) || props.doc.templates.length === 1) return
  if (window.confirm('确定删除未引用的模板「'+t.name+'」吗？')) {
    apply({ ...props.doc, templates:props.doc.templates.filter(row => row.id !== t.id) })
  }
}
const sample = {name:'设备名称',id:'01',state:'仿真预览',progress:68,zone:'工作区',load:1,value:120,reading:'120 mm'}
const scale = t => Math.min(156/t.width,78/t.height)
</script>
<template>
  <div class="manager">
    <div class="bar">
      <strong>信息牌模板 <small>{{ doc.templates.length }}</small></strong>
      <button v-if="!names.has('model-info')" class="btn small" data-model-template @click="edit(undefined,true)">＋ 模型与机构模板</button>
      <button class="btn small primary" data-new-sign-template @click="edit()">＋ 新建模板</button>
    </div>
    <div class="gallery">
      <article v-for="t in doc.templates" :key="t.id" :class="{active:linked===t.id}">
        <button class="preview" type="button" :aria-label="'编辑模板 '+names.get(t.id)" :data-edit-sign-template="t.id" @click="edit(t.id)">
          <span class="sample" :style="{width:t.width*scale(t)+'px',height:t.height*scale(t)+'px'}" aria-hidden="true">
            <SignFace :layout="t" :values="sample" :active="false" :style="{transform:'scale('+scale(t)+')',transformOrigin:'top left'}" />
          </span>
        </button>
        <div class="bar caption"><strong :title="names.get(t.id)">{{ names.get(t.id) }}</strong><button class="link" @click="edit(t.id)">编辑</button></div>
        <div class="bar">
          <button class="link count" :aria-pressed="linked===t.id" @click="linked=linked===t.id?'':t.id">{{ counts.get(t.id)||0 }} 块引用{{ linked===t.id ? ' · 取消筛选' : '' }}</button>
          <button v-if="!counts.has(t.id) && doc.templates.length>1" class="link" @click="remove(t)">删除</button>
        </div>
      </article>
    </div>
    <p v-if="error && !design" role="alert">{{ error }}</p>
    <ReferenceTable :rows="rows" :linked="linked" :name="names.get(linked)" :scene="scene" @reset="linked=''" />
    <SignDesigner v-if="design" :doc="doc" :targets="targets" template-mode :template-id="design.id" :preset="design.preset"
      :scope="scope" :map-mode="!scene" :save-error="error" @close="design=null;error=''" @apply="apply" />
  </div>
</template>
<style scoped>
.manager { container-type:inline-size; min-width:0 }
.bar { display:flex; align-items:center; gap:10px; flex-wrap:wrap }
.bar>strong:first-child { margin-right:auto }
small,.count { color:var(--muted); font-size:12px; font-weight:400 }
strong { font-size:14px; color:var(--text); overflow-wrap:anywhere }
strong small { margin-left:5px }
.gallery { display:flex; gap:12px; overflow-x:auto; padding:12px 1px 16px; margin-bottom:7px }
article { border:1px solid var(--line); border-radius:10px; padding:9px 10px; flex:0 0 min(190px,99%); min-width:0; box-sizing:border-box }
article:hover,.active { border-color:var(--accent) }
.preview { height:94px; width:100%; border:0; background:var(--bg-subtle); padding:0; cursor:pointer; border-radius:6px; display:grid; place-content:center; overflow:hidden }
.sample { display:block; text-align:left; pointer-events:none }
.caption { margin:8px 0 2px; flex-wrap:nowrap }
.caption strong { font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.link { font:inherit; font-size:12px; background:none; border:0; padding:2px 0; color:var(--accent-text); cursor:pointer; flex-shrink:0 }
.count { margin-right:auto; color:var(--muted) }
.link:hover,.count[aria-pressed=true] { color:var(--accent-text); text-decoration:underline }
[role=alert] { color:var(--err-text) }
</style>
