<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { editingId, editingName, projectUrl } from '../platform/projects.js'
import { request } from '../api.js'
import { payloadSources } from '../components/payloads/payloadData.js'
import { usePayloadRead } from '../components/signs/signPlc.js'
import { caseSource, isSample } from './caseReplay.js'
import { bindingKey, driverNames, emptyMotion, slots, validateMotion, maxDelay, lineDelay, withLineDelay } from './registry.js'
import { groupMotionTargets } from './groups.js'
const props=defineProps({targets:Array, indexes:Map, config:Object, configureOnly:Boolean})
const emit=defineEmits(['close','apply'])
const dialog=ref(), selected=ref(props.targets[0]?.id), draft=ref(JSON.parse(JSON.stringify(props.config||emptyMotion())))
const busy=ref(false), problem=ref(''), warning=ref(''), sources=shallowRef([])
const project=editingId.value
watch(draft,()=>{problem.value=''}, {deep:true})
const choices=computed(()=>groupMotionTargets(props.targets))
const chosen=computed(()=>choices.value.find(t=>t.id===selected.value))
const chosenDelay = computed({
  get: () => lineDelay(draft.value, chosen.value?.lineId),
  set: seconds => { draft.value = withLineDelay(draft.value, chosen.value.lineId, seconds) }
})
const fields=computed(()=>chosen.value?.groups.flatMap(g=>g.fields)||[])
const isBound=t=>t.groups.some(g=>g.fields.some(f=>draft.value.bindings[f.id]))
const legacyCargo=computed(()=>chosen.value?.vehicle && bindingKey(chosen.value,'cargo'))
function moveCargo(field) {
  const entries=draft.value.bindings, old=legacyCargo.value
  if (!entries[old] || entries[field.id]) return
  entries[field.id]=entries[old]
  delete entries[old]
}
const known=computed(()=>new Set(props.targets.flatMap(t=>t.fields.map(f=>bindingKey(t,f.key)))))
const dangling=computed(()=>Object.keys(draft.value.bindings).filter(id=>!known.value.has(id)))
const names={value:'来源设备',home:'起点到位',end:'终点到位',forward:'正向动作',reverse:'反向动作'}
const tags=computed(()=>props.indexes?.get(chosen.value?.vehicle))
const hasCase=Object.values(draft.value.bindings).some(b=>Object.values(b.points).some(isSample))
const read=usePayloadRead(()=>!props.configureOnly && fields.value.some(f=>Object.values(draft.value.bindings[f.id]?.points||{}).some(p=>!isSample(p)))?'car':'')
let controller
async function refresh(){
  controller?.abort(); controller=new AbortController()
  const {signal}=controller
  busy.value=true
  const [cars,protocols,plc]=await Promise.allSettled(['/api/devices','/api/protocols','/api/plc/config'].map(url=>request(projectUrl(url,project),{signal})))
  if (signal.aborted) return
  const ok=Array.isArray(cars.value)&&Array.isArray(protocols.value?.profiles)
  sources.value=payloadSources(ok?cars.value:[],protocols.value,plc.value?.config)
  if (hasCase) sources.value=[caseSource,...sources.value]
  warning.value=!ok||!plc.value?.config?'部分点表不可用，已保存的引用仍保留。':!sources.value.length?'当前项目暂无设备，请先配置通讯或使用手动调试。':''
  busy.value=false
}
onMounted(()=>{dialog.value.showModal();refresh()})
onBeforeUnmount(()=>controller?.abort())
function change(f,mode) {
  const entries=draft.value.bindings
  if (!mode) delete entries[f.id]
  else entries[f.id]={mode,points:{},...(mode==='axis'?{min:'',max:''}:mode==='switch'?{outSec:1,backSec:1}:{})}
  problem.value=''
}
function sourceIndex(p){return p?sources.value.findIndex(d=>Object.entries(d.source).every(([k,v])=>p[k]===v)):-1}
function variables(p){return sources.value[sourceIndex(p)]?.points||[]}
function pointIndex(p){return variables(p).findIndex(v=>v.variable===p.variable && v.bit===p.bit)}
function selectDevice(points,k,i){
  if (i<0) delete points[k]
  else points[k]={...sources.value[i].source,variable:''}
}
function selectPoint(points,k,i){
  const p=points[k], v=variables(p)[i]
  delete p.bit
  p.variable=v?.variable||''
  if(v?.bit!=null)p.bit=v.bit
}
function preview(p) {
  if (isSample(p)) return '仅用于「案例回放」'
  const v=read(p)
  return v.status || String(v.value)+(v.unit?' '+v.unit:'')
}
function apply(){
  try{
    if (editingId.value!==project) throw Error('项目已变更，请关闭后重新打开。')
    for(const t of props.targets) for(const f of t.fields){
      const b=draft.value.bindings[bindingKey(t,f.key)]
      if (b) try { validateMotion({delay:0,bindings:{[bindingKey(t,f.key)]:b}}) }
      catch(e){selected.value=t.payload?'vehicle:'+t.payload:t.id;throw Error(t.label+' · '+f.label+' — '+e.message)}
    }
    emit('apply',JSON.parse(JSON.stringify(validateMotion(draft.value,{allowLegacyCargo:true}))))
  }catch(e){problem.value=e.message}
}
</script>
<template>
  <dialog ref="dialog" class="motion-dialog" aria-label="运行属性" @cancel.prevent="emit('close')">
    <header><div><strong>运行属性</strong> <span> {{ editingName }} · 只读</span></div><button type="button" class="btn small ghost" @click="emit('close')">取消</button></header>
    <section class="choices">
      <label>部件实例<select v-model="selected" data-motion-target><option v-for="t of choices" :key="t.id" :value="t.id" :class="{ 'tone-err': t.issue }">{{ isBound(t)?'● ':'' }}{{ t.label }}{{ t.issue ? ' · 暂不运行' : '' }}</option></select></label>
      <label v-if="!configureOnly && chosen?.lineId" :title="chosen.lineId + ' · 同线部件共用'">{{chosen.lineId}} 线路延时（秒）<input v-model.number="chosenDelay" data-motion-delay type="number" min="0" :max="maxDelay" step="0.1"></label>
      <button type="button" class="btn small" :disabled="busy" @click="refresh">{{ busy?'读取中…':'刷新点表' }}</button>
    </section>
    <main>
      <p v-if="warning">{{ warning }}</p>
      <p v-if="hasCase">本地模拟点位只用于案例回放。现场直播需要另选当前项目的设备和变量。</p>
      <p v-if="!chosen">先在地图中添加部件。</p>
      <p v-if="chosen?.partId==='rgv-suspended'">下放高度从完全收起处计，起点为 0 mm，终点为最大行程。行程和速度使用数值变量。</p>
      <p v-if="chosen?.partId==='track-lift'">上位对应起点，下位对应终点，可用相反的读数标定方向。</p>
      <p v-if="chosen?.issue" class="tone-err" role="alert">{{ chosen.issue }}，保留配置，暂不参与运行。</p>
      <p v-else-if="tags">{{ chosen.ready ? '当前线路有 '+tags.sorted.length+' 个可定位卡点。只需绑定当前卡号，方向由读卡顺序确定。':'小车需要可运行线路，切轨可独立调试。' }} 每辆车选择独立的读卡设备或变量。卡号只在本车所属线路内查找，允许跨线同号。</p>
      <section v-for="group of chosen?.groups" :key="group.title" class="motion-group" :aria-label="group.title || undefined">
        <h3 v-if="group.title">{{ group.title }} <small>{{ group.target?.payloadName }}</small></h3>
        <p v-if="!group.target">{{ chosen.payloadHint || '未安装负载，暂无可绑定的负载属性。' }}</p>
        <p v-else-if="group.target.partId.startsWith('plugin:')">插件动作在「负载插件」中绑定。</p>
        <p v-if="!group.target?.vehicle && legacyCargo && draft.bindings[legacyCargo]">旧版载货点位已暂停，原变量为 {{ draft.bindings[legacyCargo].points.value.variable }}。</p>
      <section v-for="f of group.fields" :key="f.id" class="motion-attr" :data-motion-field="f.key">
        <button v-if="f.key==='cargo' && draft.bindings[legacyCargo] && !draft.bindings[f.id]" type="button" class="btn small ghost" @click="moveCargo(f)">将旧版载货点位移到此负载</button>
        <div class="attribute-title"><b>{{ f.label }} <small>{{ f.unit }}</small></b>
          <select :aria-label="f.label+'驱动方式'" :value="draft.bindings[f.id]?.mode||''" @change="change(f,$event.target.value)">
            <option value="">不绑定</option>
            <template v-if="f.driver==='axis'"><option value="axis">连续位置</option><option value="switch">开关量</option></template>
            <option v-else :value="f.driver">{{ driverNames[f.driver] }}</option>
          </select>
        </div>
        <template v-for="b in [draft.bindings[f.id]]" :key="b?.mode">
          <template v-if="b">
            <div v-for="k of slots(b.mode)" :key="k" class="point" :data-slot="k">
              <label>{{ names[k] }}<select :value="sourceIndex(b.points[k])" :aria-label="names[k]+'设备'" @change="selectDevice(b.points,k,+$event.target.value)">
                <option value="-1">{{ b.points[k]?.deviceId && sourceIndex(b.points[k])<0?(busy?'读取中 · ':'未找到 · ')+b.points[k].deviceId:'选择设备' }}</option>
                <option v-for="(s,i) in sources" :key="i" :value="i">{{ s.label }}</option>
              </select></label>
              <label>变量 / 状态位<select :disabled="sourceIndex(b.points[k])<0" :value="pointIndex(b.points[k])" :aria-label="names[k]+'点位'" @change="selectPoint(b.points,k,+$event.target.value)">
                <option value="-1">{{ b.points[k]?.variable&&pointIndex(b.points[k])<0?(busy?'读取中 · ':'缺少 · ')+b.points[k].variable:'选择变量' }}</option>
                <option v-for="(v,i) in variables(b.points[k])" :key="i" :value="i">{{ v.label }}</option>
              </select></label>
              <button type="button" class="btn small ghost" v-if="b.points[k]" @click="delete b.points[k]">清除</button>
              <div v-if="b.points[k]?.variable" class="sample"><span v-if="!configureOnly">当前读数　{{ preview(b.points[k]) }}</span>
                <label v-if="b.mode==='switch'||b.mode==='flag'"><input type="checkbox" v-model="b.points[k].invert">低电平有效</label>
                <label v-if="b.mode==='rfid' && b.points[k].kind==='car'"><input type="checkbox" v-model="b.points[k].hex">保留十六进制卡号及前导零（去掉 0x）</label>
              </div>
            </div>
            <div v-if="b.mode==='axis'" class="calibration"><label>起点读数（0%）<input type="number" step="any" v-model.number="b.min"></label><label>终点读数（100%）<input type="number" step="any" v-model.number="b.max"></label></div>
            <template v-if="b.mode==='switch'">
              <div class="calibration"><label>正向估算（秒）<input type="number" min="0.01" step="any" v-model.number="b.outSec"></label><label>反向估算（秒）<input type="number" min="0.01" step="any" v-model.number="b.backSec"></label></div>
              <p>按现场选择可用信号。仅有端位时，延时画面可根据离开和到达时刻估算行程。计时不会确认到位。</p>
            </template>
          </template>
        </template>
      </section>
      </section>
      <div v-if="dangling.length" class="sample">{{ dangling.length }} 项缺少对应部件或属性，已暂停使用<button class="btn small" @click="dangling.forEach(id=>delete draft.bindings[id])">清理无对应部件的绑定</button></div>
    </main>
    <footer><span v-if="problem" class="error" role="alert">{{ problem }}</span><span v-else-if="configureOnly">只保存变量引用。单件预览使用手动值，应用后请保存方案。</span><span v-else>应用后请保存方案。0 秒显示最新确认值，最多延时 {{ maxDelay }} 秒。</span><button class="btn primary" data-motion-apply @click="apply">应用配置</button></footer>
  </dialog>
</template>
<style scoped>
.motion-group{display:grid;gap:8px;min-width:0}.motion-group h3{margin:3px 0 0;font-size:14px;overflow-wrap:anywhere}.motion-group small{font-weight:400}
.motion-dialog{width:min(690px,96vw);max-height:90dvh;box-sizing:border-box;padding:0;border:1px solid var(--line);border-radius:14px;background:var(--surface);color:var(--text);font-size:13px;margin:auto}
.motion-dialog[open]{display:flex;flex-direction:column}.motion-dialog::backdrop{background:#101c3266}
header,footer,.attribute-title,.sample{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}header,footer,main,.choices{padding:14px 20px}header strong{font-size:17px;margin-right:10px}footer,.choices{border-top:1px solid var(--line)}footer span{flex:1;min-width:160px}header span,footer span,p,small,.sample{color:var(--muted);font-size:12px;line-height:1.65}.error{color:var(--err-text)}
main{overflow:auto;min-height:100px;background:var(--bg);display:grid;gap:10px}p{margin:0}.choices,.point,.calibration{display:grid;grid-template-columns:minmax(0,1fr) 134px auto;gap:9px;align-items:end}.point{grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto}.calibration{grid-template-columns:1fr 1fr}.motion-attr{background:var(--surface);border-radius:9px;padding:12px;border:1px solid var(--line);display:grid;gap:10px}.attribute-title select{width:135px}.sample{grid-column:1/-1;overflow-wrap:anywhere}.sample label{display:flex;align-items:center;gap:6px}label{display:grid;gap:5px;min-width:0}input[type=number],select{min-width:0;width:100%;box-sizing:border-box;height:33px;font-size:13px}
@media(max-width:540px){.choices{grid-template-columns:1fr auto}.choices label:first-child,.point label{grid-column:1/-1}.point{grid-template-columns:1fr}.choices,header,main,footer{padding:10px 12px}.motion-attr{padding:10px}.calibration{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
</style>
