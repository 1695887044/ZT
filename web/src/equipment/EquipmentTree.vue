<template>
  <aside class="tree" aria-label="设备与零件" :class="{ expanded }">
    <div class="compact-tree">
      <select aria-label="当前设备" :value="model?.id || ''" :disabled="!model" @change="emit('choose',$event.target.value)">
        <option v-if="!model" value="">暂无设备</option>
        <option v-for="r in items" :key="r.model.id" :value="r.model.id">{{ r.model.name }}</option>
      </select>
      <select v-if="model" aria-label="当前零件" :value="index" @change="emit('choose',model.id,Number($event.target.value))">
        <option value="-1">整台设备</option>
        <option v-for="(p,i) in model.parts" :key="i" :value="i">{{ i+1 }} · {{ p.name }}</option>
      </select>
      <button class="btn small" :aria-expanded="expanded" @click="expanded=!expanded">设备工具<Icon name="down" /></button>
    </div>
    <section class="devices">
      <div class="heading"><h3>设备列表 <small>{{ items.length }}</small></h3><button class="example" @click="emit('example')">交接示例</button></div>
      <div class="create" role="group" aria-label="添加设备">
        <button v-for="(name,kind) in kinds" :key="kind" class="btn small" @click="emit('add',kind)">＋ {{ name }}</button>
      </div>
      <div class="entries" ref="devices">
        <button v-for="r in items" :key="r.model.id" class="entry" :class="{active:model?.id===r.model.id}"
          :aria-pressed="model?.id===r.model.id" :title="r.model.name+' · '+r.model.id" @click="emit('choose',r.model.id)">
          <Icon :name="r.kind" />
          <span><b>{{ r.model.name }}</b><small>{{ r.kind==='dock' ? drives[r.drive]+' · 工位 '+r.station : kinds[r.kind]+' · '+r.model.id.slice(-6) }}</small></span>
        </button>
        <small v-if="!model" class="empty">请添加或打开设备</small>
      </div>
    </section>
    <section v-if="model" class="parts">
      <div class="heading">
        <h3>零件 <small>{{ model.parts.length }}</small></h3>
        <div class="create" role="group" aria-label="添加零件">
          <button class="btn small" @click="emit('append','box')">＋ 方体</button>
          <button class="btn small" @click="emit('append','cylinder')">＋ 圆柱</button>
        </div>
      </div>
      <div class="entries" ref="parts">
        <button v-for="(p,i) in model.parts" :key="i" class="entry part" :class="{active:index===i}" :aria-pressed="index===i"
          :title="(i+1)+' · '+p.name" @click="emit('choose',model.id,i)">
          <Icon :name="p.primitive || 'file'" /><span>{{ p.name }}</span><small aria-hidden="true">{{ String(i+1).padStart(2,'0') }}</small>
        </button>
      </div>
    </section>
    <div class="files" role="group" aria-label="设备文件">
      <button class="btn small" @click="emit('open')"><Icon name="open" />打开设备</button>
      <button class="btn small" :disabled="!model" @click="emit('export')"><Icon name="export" />导出设备</button>
      <select v-model="stepMode" aria-label="STEP 导入方式" :disabled="busy || !model">
        <option value="append">追加零件</option><option value="replace">替换零件</option>
      </select>
      <button class="btn small" :disabled="!model || busy" @click="emit('step')">{{ busy ? '解析中…' : '导入 STEP' }}</button>
    </div>
  </aside>
</template>
<script setup>
import { ref, watch } from 'vue'
import { drives, kinds } from './model.js'
import Icon from './DesignerIcon.vue'

const props=defineProps({items:Array,model:Object,index:Number,busy:Boolean})
const emit=defineEmits(['choose','add','append','example','open','export','step'])
const stepMode=defineModel('stepMode', {type:String,required:true})
const expanded=ref(false), devices=ref(), parts=ref()
// 只移动清单自己的滚动条，三维点选或导入大量零件时画布保持在原位。
function reveal(list) {
  const row=list?.querySelector('.active')
  if (!row) return
  const bounds=list.getBoundingClientRect(), rect=row.getBoundingClientRect()
  if (rect.top<bounds.top) list.scrollTop+=rect.top-bounds.top
  if (rect.bottom>bounds.bottom) list.scrollTop+=rect.bottom-bounds.bottom
}
watch(()=>props.model?.id,()=>{
  reveal(devices.value)
  if (parts.value) parts.value.scrollTop=0
},{flush:'post'})
watch(()=>props.index,()=>reveal(parts.value),{flush:'post'})
</script>
<style scoped>
.tree,section { display:flex; flex-direction:column; min-height:0; min-width:0 }
.tree { border-right:1px solid var(--line); background:var(--surface) }
.devices { max-height:46%; min-height:135px; padding-bottom:9px }
.parts { flex:1; border-top:1px solid var(--line); padding-bottom:8px }
.heading,.create,.entry,h3 { display:flex; align-items:center; gap:6px; min-width:0 }
.heading { justify-content:space-between; padding:0 13px; min-height:46px; gap:4px }
h3 { font-size:14px; font-weight:650; color:var(--text); margin:0; white-space:nowrap }
small { font-size:11.5px; color:var(--muted); font-variant-numeric:tabular-nums; font-weight:400 }
h3 small { background:var(--bg-hover); padding:0 6px; border-radius:5px; line-height:18px }
.entry,.example { border:0; background:transparent; font-size:13px; text-align:left }
.example { color:var(--accent-text); padding:5px 0; font-size:12px }
.example:hover { text-decoration:underline }
.devices .create { margin:0 10px 8px }
.create { gap:4px }
.create .btn { padding:0 4px; flex:auto; border-radius:6px }
.parts .create .btn { height:26px; color:var(--muted); border-color:transparent }
.parts .create .btn:hover { color:var(--accent-text); background:var(--accent-soft) }
.entries { overflow:auto; scrollbar-width:thin; padding:0 8px; min-height:0; overscroll-behavior:contain }
.entry { width:100%; gap:10px; padding:7px 10px; border-radius:6px; margin:1px 0; min-height:32px }
.entry svg { flex:none; color:var(--muted) }
.devices .entry svg { width:18px; height:18px }
.entry span,.entry b,.entry small { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.entry b { font-weight:550; line-height:20px }
.entry small { line-height:17px }
.entry:hover { background:var(--bg-hover) }
.active,.active:hover { background:var(--accent-soft); color:var(--accent-text); box-shadow:inset 3px 0 var(--accent) }
.active svg { color:inherit }
.part small { margin-left:auto; flex:none }
.empty { display:block; padding:7px }
.files { margin-top:auto; padding:12px; border-top:1px solid var(--line); display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px }
.files .btn { padding-inline:3px; gap:5px; height:30px }
select { font-size:12px; height:30px; padding:0 21px 0 8px; width:100% }
.compact-tree { display:none }
@container studio (max-width:922px) {
  .tree { display:block; grid-column:1/-1; border:0; border-bottom:1px solid var(--line) }
  .compact-tree { display:flex; gap:6px; align-items:center; padding:7px 10px }
  .compact-tree select { flex:1; max-width:300px }
  .compact-tree .btn { margin-left:auto; height:30px }
  .expanded .compact-tree svg { transform:rotate(180deg) }
  .tree:not(.expanded) :is(section,.files),.entries { display:none }
  section.devices,.parts { display:flex; flex-direction:row; align-items:center; max-height:none; min-height:0; padding:0 10px 7px; gap:8px; border:0; flex-wrap:wrap }
  .heading { min-height:0; padding:0; flex-wrap:wrap; gap:12px }
  .devices .heading h3 { display:none }
  .devices .create { margin:0 }
  .files { grid-template-columns:repeat(auto-fit,minmax(118px,1fr)); padding:8px 10px }
}
@container studio (max-width:410px) {
  .compact-tree { padding:6px; gap:4px }
  .compact-tree .btn { padding-inline:5px; gap:2px }
  .devices .create { width:100% }
}
</style>
