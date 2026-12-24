<template>
  <section class="flow-editor">
    <header>
      <div class="status">
        <b>动作流程 · {{ flow.length }} 步</b>
        <span role="status">{{ statusText }}{{ state.status!=='idle'?' · '+state.elapsed.toFixed(1)+' s':'' }}</span>
      </div>
      <div class="tools">
        <button v-if="state.status==='running'" class="btn small primary" @click="emit('pause')">暂停</button>
        <button v-else class="btn small primary" :disabled="!flow.length" @click="emit('run')">{{ state.status==='paused'?'继续':'运行流程' }}</button>
        <button class="btn small" :disabled="!flow.length || state.status==='running'" @click="emit('step')">单步</button>
        <button class="btn small" title="恢复仿真初始姿态，保留已编辑的步骤" @click="emit('reset')">仿真复位</button>
      </div>
      <div v-if="removed" class="undo tools" role="status">
        <span>已删除第 {{ removed.index+1 }} 步 · {{ FLOW_NAMES[removed.action.type] }} · {{ describe(removed.action) }}</span>
        <button class="btn small" :disabled="locked" @click="undoRemove">撤销</button>
      </div>
      <div v-if="state.error || error" class="problem" role="alert">{{ state.error || error }}</div>
      <div v-if="!locked" class="tools">
        <select v-model="addType" aria-label="新增动作类型">
          <option v-for="kind in FLOW_TYPES" :key="kind" :value="kind" :disabled="!resources.available[kind]">{{ FLOW_NAMES[kind] }}</option>
        </select>
        <button class="btn small" :disabled="flow.length>=FLOW_LIMITS.steps" @click="insert">＋ 添加步骤</button>
        <button v-if="flow.length" class="link" @click="clear">清空</button>
      </div>
      <small v-if="locked">运行时可以暂停、单步。仿真复位后可编辑。</small>
      <small v-else-if="!flow.length">添加步骤后可逐个试运行。抓放需要背负机构、物料和目标料位，输送需要多料位动力台。</small>
      <small v-else>点击步骤修改参数。并行组等所有分支完成后进入下一步。</small>
    </header>
    <ol ref="list" aria-label="动作步骤">
      <li v-for="(action,i) in flow" :key="i" :class="{selected:expanded===i && !locked, current:i===state.index && state.status!=='idle', finished:i<state.index}">
        <button class="step-title" :aria-expanded="!locked && expanded===i" :disabled="locked" :title="describe(action)" @click="toggle(i)">
          <span class="badge">{{ i<state.index?'✓':i+1 }}</span>
          <span class="label"><b>{{ FLOW_NAMES[action.type] }}</b><span>{{ describe(action) }}</span>
            <strong v-if="hasTimeoutRisk(action)" class="timeout-risk">延时超过超时</strong>
          </span>
          <span class="chevron" v-if="!locked">{{ expanded===i?'⌃':'⌄' }}</span>
        </button>
        <div v-if="!locked && expanded===i" class="fields" :key="revision">
          <div class="tools ordering">
            <button class="link" :disabled="i===0" @click="move(i,-1)">↑ 上移</button>
            <button class="link" :disabled="i===flow.length-1" @click="move(i,1)">↓ 下移</button>
            <button class="link" :disabled="flow.length>=FLOW_LIMITS.steps" @click="copy(i)">复制</button>
            <button class="link danger" @click="remove(i)">删除</button>
          </div>
          <FlowFields :action="action" :resources="resources" @change="patch(i,$event)" />
          <template v-if="action.type==='parallel'">
            <section v-for="(child,k) in action.actions" :key="k" class="branch">
              <div class="status"><b>分支 {{ k+1 }}</b><button class="link danger" @click="removeBranch(i,k)">移除</button></div>
              <FlowFields :action="child" :resources="resources" nested @change="patch(i,$event,k)" />
            </section>
            <button class="btn small" :disabled="action.actions.length>=FLOW_LIMITS.parallel" @click="addBranch(i)">＋ 添加分支</button>
          </template>
        </div>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { CONDITIONS, conflictingWait, FLOW_LIMITS, FLOW_NAMES, FLOW_TYPES, validateFlow } from './flow.js'
import FlowFields from './FlowFields.vue'

const props = defineProps({ items:Array, flow:{type:Array,default:()=>[]}, state:{type:Object,required:true} })
const emit = defineEmits(['change','run','pause','step','reset'])
const expanded = ref(-1), error = ref(''), addType = ref('move'), revision = ref(0), list = ref(null)
const locked = computed(() => ['running','paused'].includes(props.state.status))
const removed = shallowRef(null)
const hasTimeoutRisk = action => conflictingWait(action) || action.actions?.some(conflictingWait)
watch(() => props.items, () => { removed.value=null })
const statusText = computed(() => {
  const { status,index } = props.state
  const title = { idle:'待运行', running:'运行中', paused:'已暂停', done:'已完成', error:'已停止' }[status]
  return ['running','paused','error'].includes(status) ? '第 ' + (index+1) + ' 步 · ' + title : title
})
const resources = computed(() => {
  const axes=[], arms=[], materials=[], slots=[]
  for (const row of props.items) {
    const { id,name,joints } = row.model
    const label = name+' · '+id.slice(-4)
    if (row.kind==='load') arms.push({id,label})
    if (row.kind==='material') materials.push({id,label})
    for (const axis of joints) axes.push({model:id,axis,key:id+'/'+axis.id,label:name+' / '+axis.name+' · '+id.slice(-4)+' '+axis.id})
    for (const slot of row.slots || []) slots.push({id:slot.id,label:name+' / '+slot.name+' · '+slot.id.slice(-4),power:row.drive!=='fixed' && row.slots.length>=2})
  }
  const powered = slots.filter(s=>s.power)
  const available = { move:axes.length, wait:true, condition:slots.length, pick:arms.length && materials.length,
    release:slots.length && materials.length, convey:powered.length && materials.length, parallel:true }
  return { axes, arms, materials, slots, powered, available }
})
watch(resources, r => { if (!r.available[addType.value]) addType.value='wait' }, {immediate:true})
watch(() => props.state.status, status => {
  if (status==='running') { error.value=''; expanded.value=-1 }
})
function reveal(i) {
  nextTick(() => {
    const row = list.value?.children[i]
    if (!row) return
    const parent=list.value, bounds=parent.getBoundingClientRect(), item=row.getBoundingClientRect()
    if (item.top<bounds.top || item.height>bounds.height) parent.scrollTop+=item.top-bounds.top
    else if (item.bottom>bounds.bottom) parent.scrollTop+=item.bottom-bounds.bottom
  })
}
watch(() => props.state.index, i => reveal(Math.min(i,props.flow.length-1)))
function describe(a) {
  const { axes,arms,materials,slots }=resources.value
  const label = (arr,id) => arr.find(r=>r.id===id)?.label || ''
  if (a.type==='move') {
    const axis = axes.find(v=>v.model===a.model && v.axis.id===a.joint)?.axis
    return axis?.name+' → '+a.to+' '+(axis?.kind==='slide'?'mm':'°')
  }
  if (a.type==='wait') return a.seconds+' 秒'
  if (a.type==='condition') return CONDITIONS[a.condition]+' · '+label(slots,a.slot)
  if (a.type==='parallel') return a.actions.map(b=>FLOW_NAMES[b.type]).join(' + ')
  if (a.type==='pick') return label(arms,a.model)+' → '+label(materials,a.material)
  return label(slots,a.slot)
}
function blank(type, siblings=[]) {
  const { axes,arms,materials,slots,powered } = resources.value
  const base = { type, timeout:10 }
  const unused = (arr,key) => (arr.find(r=>!siblings.some(s=>s.type!=='condition' && s[key]===r.id)) || arr[0])?.id
  const material = unused(materials,'material')
  if (type==='move') {
    const { model,axis } = axes.find(a=>!siblings.some(s=>s.model===a.model && s.joint===a.axis.id)) || axes[0]
    return { ...base, model, joint:axis.id, to:axis.hi || axis.lo, speed:axis.kind==='slide'?100:45 }
  }
  if (type==='wait') return { ...base, seconds:1 }
  if (type==='pick') return { ...base, model:unused(arms,'model'), material }
  if (type==='release') return { ...base, material, slot:unused(slots,'slot') }
  if (type==='convey') return { ...base, material, slot:unused(powered,'slot') }
  if (type==='condition') return { ...base, condition:'occupied', slot:slots[0].id }
  const first = blank(axes.length?'move':'wait')
  return { ...base, actions:[first,blank(axes.length>1?'move':'wait',[first])] }
}
function toggle(i) {
  error.value=''
  expanded.value=expanded.value===i?-1:i
  if (expanded.value===i) reveal(i)
}
function change(fn, selected, scroll=false) {
  if (locked.value) return
  try {
    const next = JSON.parse(JSON.stringify(props.flow))
    fn(next)
    const valid = validateFlow(next,props.items)
    emit('change',valid)
    error.value=''
    expanded.value=selected
    if (scroll) reveal(selected)
    return true
  } catch(e) { error.value=e.message; revision.value++ }
}
function patch(i, edit, branch) {
  change(next => {
    const group = next[i]
    const old = branch===undefined ? group : group.actions[branch]
    const updated = edit.type ? blank(edit.type,group.actions) : {...old,...edit}
    if (branch===undefined) next[i]=updated
    else group.actions[branch]=updated
  },i)
}
function insert() { change(next=>next.push(blank(addType.value)),props.flow.length,true) }
function remove(index) {
  const action=props.flow[index]
  if (change(next=>next.splice(index,1),-1)) removed.value={index,action}
}
function undoRemove() {
  if (!removed.value) return
  const {index,action}=removed.value
  // 只插回被删步骤，保留删除前后对其他动作的调整。
  if (change(next=>next.splice(index,0,action),index,true)) removed.value=null
}
function clear() {
  if (confirm('清空当前草稿的全部动作步骤？') && change(next=>next.splice(0),-1)) removed.value=null
}
function move(i,by) { change(next=>next.splice(i+by,0,next.splice(i,1)[0]),i+by,true) }
function copy(i) { change(next=>next.splice(i+1,0,next[i]),i+1,true) }
function addBranch(i) { change(next=>next[i].actions.push(blank('wait')),i) }
function removeBranch(i,k) {
  change(next=>{
    const actions = next[i].actions
    actions.splice(k,1)
    if (actions.length===1) next[i]=actions[0]
  },i)
}
</script>

<style scoped>
.flow-editor { min-width:0; color:var(--text-2); font-size:12px }
header { display:grid; gap:9px; min-width:0; padding:0 0 10px; background:var(--surface) }
.status,.tools { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0 }
.status,.ordering { justify-content:space-between }
.status span { color:var(--accent-text); font-variant-numeric:tabular-nums }
.tools select { flex:1; min-width:85px; font-size:12px; height:30px; padding:4px 20px 4px 6px }
small { font-size:11px; line-height:1.6; color:var(--muted) }
.problem { color:var(--err-text); overflow-wrap:anywhere }
.undo { padding:6px 8px; background:var(--accent-soft); border-radius:6px }
.undo span { flex:1; min-width:100px; overflow-wrap:anywhere }
.timeout-risk { color:var(--warn-text); font-size:11px }
button { cursor:pointer }
.link { border:none; background:transparent; color:var(--accent-text); padding:4px 0; font:inherit }
.link.danger { color:var(--err-text) }
button:disabled { cursor:default }
.link:disabled { color:var(--muted); opacity:.6 }
ol { list-style:none; margin:0; padding:0; display:grid; gap:5px; grid-template-columns:minmax(0,1fr) }
li { border:1px solid var(--line); border-radius:7px; min-width:0; overflow:hidden }
li.selected,li.current { border-color:var(--accent-border) }
.step-title { display:flex; align-items:center; width:100%; min-width:0; gap:8px; padding:8px; background:var(--surface); text-align:left; color:inherit; border:none; font:inherit }
.step-title:focus-visible { outline:2px solid var(--accent); outline-offset:-2px }
.step-title:hover,.selected .step-title,.current .step-title { background:var(--accent-soft) }
.badge { display:grid; place-items:center; flex:0 0 24px; height:24px; border-radius:50%; background:var(--bg); font-variant-numeric:tabular-nums }
.selected .badge,.current .badge { background:var(--accent); color:white }
.finished .badge { background:var(--ok-soft); color:var(--ok-text) }
.label { display:grid; flex:1; gap:3px; min-width:0 }
.label span { color:var(--muted); overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:11px }
.chevron { margin-left:auto; font-size:15px; color:var(--muted) }
.fields,.branch { display:grid; gap:9px; padding:9px; min-width:0 }
.branch { border:1px solid var(--line); border-radius:5px; background:var(--bg-subtle) }
</style>
