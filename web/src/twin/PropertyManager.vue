<script setup>
import { computed, ref, nextTick } from 'vue'
import { downloadText } from '../api.js'
import { motion } from './editorSession.js'
import { propertyDraft, propertyTemplate, applyTemplate, PROPERTY_MODULES, PROPERTY_TYPES } from './propertyModels.js'

const props = defineProps({ target:Object, editor:Object, caption:String })
const dialog=ref(), fileInput=ref(), list=ref(), draft=ref(), scope=ref('instance'), moduleIndex=ref(0)
const error=ref(''), note=ref(''), templateName=ref('')
const tabs = [['instance','仅此设备'],['model','项目同型号'],['base','继承属性']]
const rows=computed(()=>draft.value[scope.value])
const saved=computed(()=>motion.value?.properties?.instances.find(i=>i.id===props.target.id && i.partId===props.target.partId))
let original, owner
function open() {
  owner=props.target
  draft.value=propertyDraft(motion.value,owner)
  original=new Set([...draft.value.model,...draft.value.instance].map(f=>f.key))
  templateName.value=draft.value.name
  scope.value='instance'
  error.value=note.value=''
  dialog.value.showModal()
}
function add(fields) {
  error.value=note.value=''
  const used=new Set([...draft.value.base,...draft.value.instance,...draft.value.model].map(f=>f.key.toLowerCase()))
  let suffix=''
  for (let i=2;fields.some(f=>f.key && used.has((f.key+suffix).toLowerCase()));i++) suffix='_'+i
  for (const f of fields) rows.value.push({...f,fresh:true,key:f.key ? f.key+suffix : '',group:f.group+suffix})
  nextTick(()=>{list.value.scrollTop=list.value.scrollHeight})
}
function change(f) {
  f.initial=f.type==='BOOL'?false:f.type==='STRING'?'':0
  delete f.min
  delete f.max
}
function save() {
  try {
    if (props.target.id!==owner.id || props.target.partId!==owner.partId) throw Error('设备已变更，请重新打开。')
    if (props.editor.applyProperties(owner,draft.value)) dialog.value.close()
  } catch(e) { error.value=e.message }
}
function download() {
  try {
    const model=propertyTemplate(draft.value,owner,templateName.value)
    downloadText(model.name.replace(/[<>:"/\\|?*]/g,'_')+'.properties.json', JSON.stringify(model,null,2))
    note.value='已下载属性型号，可在其他项目的相同基础型号中导入。'
    error.value=''
  } catch(e) {error.value=e.message}
}
async function load(e) {
  const file=e.target.files[0], current=draft.value
  e.target.value=''
  if (!file) return
  try {
    if (file.size>1024*1024) throw Error('请选择小于 1 MB 的属性型号文件')
    const parsed=JSON.parse(await file.text())
    if (current!==draft.value || !dialog.value.open) return
    draft.value=applyTemplate(current,owner,parsed)
    templateName.value=draft.value.name
    scope.value='instance'
    note.value='已合并至此设备，点击应用属性后生效。'
    error.value=''
  } catch(e) {error.value=e instanceof SyntaxError?'无法解析属性型号文件':e.message}
}
</script>
<template>
  <button type="button" class="btn small ghost" data-properties :title="target.label" @click="open">{{caption || '属性管理'}}<span v-if="saved?.name"> · {{saved.name}}</span></button>
  <dialog ref="dialog" aria-label="设备属性管理" class="prop-dialog" @close="draft=null">
    <form v-if="draft" @submit.prevent="save">
      <header><div><strong>{{target.label}}</strong>　<small>{{target.partId}}</small></div><button type="button" class="btn small ghost" @click="dialog.close()">取消</button></header>
      <nav><button v-for="[key,title] of tabs" :key="key" type="button" class="btn small" :class="{primary:scope===key}" :data-scope="key" @click="scope=key;error=''">{{title}} · {{draft[key].length}}</button></nav>
      <p v-if="scope==='base'">来自基础设备和标准型号，只读。运行属性可绑定反馈变量。</p>
      <p v-else-if="scope==='model'">保存方案后同步到本项目各方案，包括以后新增的同型号设备。每台设备单独绑定点位。</p>
      <p v-else>仅此实例使用。初始值用于仿真，现场离线时读数未知。添加模块只增加字段，不改变机械结构。</p>
      <div v-if="scope!=='base'" class="bar">
        <button type="button" class="btn small" data-add-field @click="add([{key:'',label:'',unit:'',type:'REAL',initial:0,group:''}])">＋ 添加属性</button>
        <select v-model="moduleIndex" aria-label="模块类型"><option v-for="(m,i) in PROPERTY_MODULES" :key="m.name" :value="i">{{m.name}}</option></select>
        <button type="button" class="btn small" data-add-module @click="add(PROPERTY_MODULES[moduleIndex].fields)">添加模块</button>
      </div>
      <section ref="list">
        <p v-if="!rows.length" class="empty">暂无扩展属性，可逐个添加或选用功能模块。</p>
        <template v-for="(f,i) in rows" :key="scope+i">
          <div v-if="scope==='base'" class="base"><span>{{f.label}}</span><code>{{f.key}}</code><small>{{f.type}} {{f.unit}}</small></div>
          <div v-else class="entry">
            <label>名称<input v-model.trim="f.label" maxlength="40" placeholder="电池电量" data-field-label></label>
            <label>标识<input v-model.trim="f.key" maxlength="48" placeholder="battery" data-field-key :disabled="original.has(f.key) && !f.fresh"></label>
            <label>数据类型<select v-model="f.type" :disabled="original.has(f.key) && !f.fresh" @change="change(f)"><option v-for="t in PROPERTY_TYPES" :key="t">{{t}}</option></select></label>
            <label>单位<input v-model.trim="f.unit" maxlength="16" placeholder="%" /></label>
            <label>分组<input v-model.trim="f.group" maxlength="40" placeholder="自定义" /></label>
            <label>仿真初始值<select v-if="f.type==='BOOL'" v-model="f.initial"><option :value="false">FALSE</option><option :value="true">TRUE</option></select>
              <input v-else-if="f.type==='STRING'" v-model="f.initial" maxlength="255">
              <input v-else v-model.number="f.initial" type="number" step="any">
            </label>
            <template v-if="!['BOOL','STRING'].includes(f.type)">
              <label>最小值<input v-model.number="f.min" type="number" step="any" placeholder="可选"></label>
              <label>最大值<input v-model.number="f.max" type="number" step="any" placeholder="可选"></label>
            </template>
            <button type="button" class="btn small ghost remove" @click="rows.splice(i,1)">移除</button>
          </div>
        </template>
      </section>
      <details>
        <summary>另存为自定义型号 / 导入型号</summary>
        <p>导出本设备的全部扩展字段和仿真初始值，不含设备编号和点位。导入时须基础型号一致。</p>
        <div class="bar"><input v-model="templateName" aria-label="自定义型号名称" placeholder="自定义型号名称" maxlength="60">
          <button class="btn small" type="button" @click="download">下载型号</button>
          <button class="btn small" type="button" @click="fileInput.click()">导入型号</button>
          <input type="file" hidden ref="fileInput" accept=".json" @change="load">
        </div>
      </details>
      <footer><span v-if="error" role="alert">{{error}}</span><small v-else>{{note || '应用后可撤销，请记得保存方案。'}}</small>
        <button type="submit" class="btn primary" data-apply-properties>应用属性</button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
.prop-dialog { width:min(820px,95vw); max-width:95vw; max-height:94dvh; border-radius:16px; border:1px solid var(--line); color:var(--text); background:var(--surface); padding:0; box-shadow:var(--shadow-lg); font-size:13px; overflow-wrap:anywhere }
.prop-dialog::backdrop { background:rgb(15 23 42 / 40%) }
form { display:flex; flex-direction:column; max-height:92dvh; padding:18px; gap:12px; box-sizing:border-box }
header,nav,.bar,footer,.base { display:flex; flex-wrap:wrap; align-items:center; gap:8px }
header,footer { justify-content:space-between }
header strong { font-size:16px }
small,p,label { color:var(--text-2); font-size:12px }
p { margin:0; line-height:1.6 }
section { overflow:auto; min-height:90px; max-height:48dvh; border-block:1px solid var(--line) }
.empty { padding:32px 6px; text-align:center }
.entry { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)) auto; align-items:end; padding:12px 0; gap:8px }
.entry+.entry,.base+.base { border-top:1px solid var(--line) }
.base { display:grid; grid-template-columns:1fr 1fr 1fr; padding:9px 0 }
label { display:grid; gap:4px; min-width:0 }
input,select { min-width:0; max-width:100%; padding:6px; border-radius:6px; border:1px solid var(--line); background:var(--surface); color:var(--text); box-sizing:border-box }
input:disabled,select:disabled { opacity:.7 }
.remove { grid-column:5; grid-row:1 }
summary { cursor:pointer; color:var(--accent-text) }
details p { margin:8px 0 }
[role=alert],.remove { color:var(--err-text) }
@media(max-width:640px) {
  form { padding:12px; gap:8px }
  .entry { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .remove { grid-column:2; grid-row:auto }
  .base { grid-template-columns:1fr 1fr }
  nav { gap:4px }
  nav .btn { padding:5px }
}
</style>
