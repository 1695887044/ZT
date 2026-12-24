<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import SignFace from './SignFace.vue'
import SignReference from './SignReference.vue'
import { layoutLabels, linkTemplate } from './planSigns.js'
const SignDesigner = defineAsyncComponent(() => import('./SignDesigner.vue'))
const props = defineProps({ doc:Object, targets:Array, scope:String, scene:String, save:Function })
const filter = ref(''), group = ref(''), linked = ref(''), design = ref(), error = ref('')
const selected = ref(new Set()), batch = ref(''), limit = ref(80)
const groups = { vehicle:'小车', module:'轨道', station:'工位', marker:'附件', mount:'负载', sub:'机构', equipment:'通用设备', part:'单件', factory:'工厂', work:'工位', rack:'附件' }
const type = t => t.equipmentId ? 'equipment' : t.key.split(':')[0]
const title = t => t.caption || (t.moving || t.name === t.id ? t.id : t.name + ' · ' + t.id)
const types = computed(() => [...new Set(props.targets.map(type))])
const names = computed(() => layoutLabels(props.doc.templates))
const counts = computed(() => {
  const result = new Map()
  for (const b of props.doc.boards) result.set(b.templateId, (result.get(b.templateId) || 0) + 1)
  return result
})
const assigned = computed(() => {
  const result = new Map()
  for (const b of props.doc.boards) {
    if (!result.has(b.target)) result.set(b.target,new Set())
    result.get(b.target).add(b.templateId)
  }
  return result
})
const matches = computed(() => props.targets.filter(t => {
  if (group.value && type(t)!==group.value) return false
  const list = assigned.value.get(t.key)
  if (linked.value === 'none/' ? list : linked.value && !list?.has(linked.value)) return false
  return !filter.value || [title(t),t.id,t.partId,t.lineId,t.kind,t.equipmentId].join(' ').toLowerCase().includes(filter.value.toLowerCase())
}))
const available = computed(() => matches.value.filter(t=>!t.dormant))
const chosen = computed(() => available.value.filter(t=>selected.value.has(t.key)))
const all = computed(() => !!available.value.length && chosen.value.length === available.value.length)
watch([filter,group,linked], () => { selected.value.clear(); limit.value = 80 })
watch(names, labels => {
  if (linked.value !== 'none/' && !labels.has(linked.value)) linked.value = ''
  if (!labels.has(batch.value)) batch.value = ''
})
function toggleAll() { selected.value = new Set(all.value ? [] : available.value.map(t=>t.key)) }
function apply(doc) {
  try {
    props.save(doc)
    error.value = ''
    design.value = null
    selected.value.clear()
    batch.value = ''
  } catch (e) { error.value = e.message }
}
function attach() {
  const next = linkTemplate(props.doc, chosen.value, batch.value)
  if (next === props.doc) { error.value='选中对象已引用此模板。'; return }
  apply(next)
}
function edit(config) { error.value=''; design.value=config }
const sample = {name:'设备名称',id:'01',state:'仿真预览',progress:68,zone:'工作区',load:1,value:120,reading:'120 mm'}
const scale = t => Math.min(156/t.width,78/t.height)
</script>
<template>
  <div class="manager">
    <div class="bar">
      <strong>信息牌模板 <small>{{ doc.templates.length }}</small></strong>
      <button class="btn small primary" data-new-sign-template @click="edit({ template:true })">＋ 新建模板</button>
    </div>
    <div class="gallery">
      <article v-for="t in doc.templates" :key="t.id" :class="{active:linked===t.id}">
        <button class="preview" type="button" :aria-label="'编辑模板 '+names.get(t.id)" :data-edit-sign-template="t.id" @click="edit({ template:true,id:t.id })">
          <span class="sample" :style="{width:t.width*scale(t)+'px',height:t.height*scale(t)+'px'}" aria-hidden="true">
            <SignFace :layout="t" :values="sample" :active="false" :style="{transform:'scale('+scale(t)+')',transformOrigin:'top left'}" />
          </span>
        </button>
        <div class="bar caption"><strong :title="names.get(t.id)">{{ names.get(t.id) }}</strong><button class="link" @click="edit({template:true,id:t.id})">编辑</button></div>
        <button class="link count" :aria-pressed="linked===t.id" @click="linked=linked===t.id?'':t.id">{{ counts.get(t.id)||0 }} 块引用{{ linked===t.id ? ' · 取消筛选' : '' }}</button>
      </article>
    </div>
    <div class="bar list-head">
      <strong>对象引用 <small>{{ matches.length }} / {{ targets.length }}</small></strong>
      <select v-model="group" aria-label="对象类型" data-sign-group><option value="">全部类型</option><option v-for="k in types" :key="k" :value="k">{{ groups[k] || k }}</option></select>
      <select v-model="linked" aria-label="按模板筛选"><option value="">全部模板</option><option value="none/">未引用</option>
        <option v-for="t in doc.templates" :key="t.id" :value="t.id">{{ names.get(t.id) }}</option>
      </select>
      <input type="search" v-model.trim="filter" placeholder="搜索名称或编号" aria-label="搜索信息牌对象" />
    </div>
    <div v-if="matches.length" class="bar batch">
      <label><input type="checkbox" :checked="all" :indeterminate="chosen.length > 0 && !all" @change="toggleAll" :disabled="!available.length" /> 全选筛选结果</label>
      <template v-if="chosen.length">
        <select v-model="batch" data-sign-batch aria-label="批量引用模板"><option disabled value="">选择模板</option>
          <option v-for="t in doc.templates" :key="t.id" :value="t.id">{{ names.get(t.id) }}</option>
        </select>
        <button class="btn small primary" :disabled="!batch" data-batch-apply @click="attach">批量引用（{{ chosen.length }}）</button>
      </template>
      <small v-else>可多选引用。布局随模板更新，变量按对象绑定。</small>
    </div>
    <p v-if="error && !design" role="alert">{{ error }}</p>
    <div v-for="t in matches.slice(0,limit)" :key="t.key" :data-sign-row="t.key" class="record">
      <label><input type="checkbox" :value="t.key" v-model="selected" :disabled="t.dormant" :aria-label="'选择 '+title(t)" />
        <span class="kind">{{ groups[type(t)] || '装配' }}</span><strong>{{ title(t) }}</strong>
      </label>
      <SignReference :target="t" :doc="doc" @apply="apply" />
      <button class="btn small" :data-design-signs="t.key" @click="edit({target:t.key})">{{ assigned.has(t.key) ? '配置与绑定' : '配置' }}</button>
    </div>
    <p v-if="!matches.length">未找到匹配的对象，请调整筛选条件。</p>
    <button class="btn small more" v-if="matches.length>limit" @click="limit+=80">显示更多（剩余 {{ matches.length-limit }}）</button>
    <SignDesigner v-if="design" :doc="doc" :targets="targets" :initial="design.target" :template-mode="design.template" :template-id="design.id"
      :scope="scope" :map-mode="!scene" :save-error="error" @close="design=null;error=''" @apply="apply" />
  </div>
</template>
<style scoped>
.manager { container-type:inline-size; min-width:0 }
.bar,.record label,.batch label { display:flex; align-items:center; gap:10px }
.bar { flex-wrap:wrap }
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
.count { color:var(--muted) }
.link:hover,.count[aria-pressed=true] { color:var(--accent-text); text-decoration:underline }
.list-head { padding:11px 12px; border-radius:9px; background:var(--bg-subtle) }
input[type=search],select { height:33px; box-sizing:border-box; max-width:min(215px,100%); min-width:0; padding:5px 8px; color:var(--text); background:var(--bg-card); border:1px solid var(--line); border-radius:7px; font:inherit }
.batch { min-height:44px; padding:3px 12px; font-size:12px; border-bottom:1px solid var(--line) }
.batch small { margin-left:auto }
input[type=checkbox] { width:15px; height:15px; margin:0; accent-color:var(--accent); flex-shrink:0 }
.record { display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) 92px; align-items:center; gap:12px; padding:11px 12px; border-bottom:1px solid var(--line) }
.record strong { font-size:13px; font-weight:550 }
.record:hover { background:var(--bg-subtle) }
.record .btn { justify-self:end }
.kind { min-width:50px; color:var(--muted); font-size:12px }
.more { display:block; margin:14px auto }
[role=alert] { color:var(--err-text) }
@container(max-width:680px){.record { grid-template-columns:minmax(0,1fr) auto; gap:7px; padding:11px 0 }.record .btn { grid-area:1/2 }.record :deep(.sign-ref) { grid-column:1/-1; margin-left:25px }.list-head strong {width:100%}.list-head input { width:100%; max-width:none }.batch { padding:8px 0 }.batch small {margin:0}.record label{gap:6px}.kind {min-width:0; flex-shrink:0}}
</style>
