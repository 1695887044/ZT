<template>
  <section class="survey-view" aria-label="巡线建图" data-survey-view>
    <div ref="host" class="surface"></div>
    <Teleport v-if="tools" :to="tools">
      <button data-map-binding title="进入独立的地图绑卡界面（选地图、绑线路、设起点，无需车辆连接）" @click="emit('mapbind')">地图绑卡</button>
      <button v-if="source" :disabled="status.running" data-open-reports @click="openReports">读卡记录 · {{ source.rows.length }}</button>
      <button v-if="status.count" data-remove-tail :disabled="status.running" @click="open('tail')">撤回末段</button>
      <button data-return-editor :disabled="status.running" @click="emit('back')">返回地图</button>
      <button data-survey-apply :disabled="status.running || !status.count || saving" @click="openApply">加入编辑图</button>
    </Teleport>
    <ProjectDialog v-if="dialog === 'map'" title="将巡线结果加入编辑图" action="确认加入" :error="error" @close="close" @submit="apply">
      <p>{{ current?.name || '临时地图' }} · {{ status.count }} 段轨道，{{ totals.rfid }} 张 RFID，{{ totals.mark }} 个 Mark</p>
      <label>接入位置
        <select v-model="target" data-survey-target @change="error=''">
          <option value="">请选择空线路、空闲端口或独立新线</option>
          <option v-for="dest in choices" :key="dest.key" :value="dest.key">{{ dest.label }}</option>
        </select>
      </label>
      <p v-if="!choices.length">当前没有适用的摩擦板线路或车型，请在地图编辑中核对车型关联及可用端口。</p>
      <p v-else-if="destination?.create">将新建独立仿真线和所示车辆，与原图沿 Z 方向分开放置。巡线页的预览车不加入工程。</p>
      <p v-else-if="destination">沿用 {{ destination.line.name }} 的车辆与配置。{{ destination.port ? '第一段沿所选端口向外接续。' : '从空线起点开始。' }}</p>
      <p>原图保留，可在地图编辑中整步撤销。确认后仍需手动保存方案。请先核对估算长度、走向与附件位置。</p>
      <label class="inline"><input v-model="checked" data-confirm-spec type="checkbox">已核对摩擦板、右腹板 RFID、顶槽 Mark 和本次轨型规格</label>
    </ProjectDialog>
    <ProjectDialog v-if="dialog === 'tail'" title="撤回最后一段？" action="撤回末段" danger @close="close" @submit="removeTail">
      <p>仅从巡线草稿移除 {{ tailLabel }} 及本段点位。已加入编辑图的轨道保持原样。</p>
    </ProjectDialog>
    <ProjectDialog v-if="dialog === 'records' && source" title="按读取记录复核一段轨道" action="加入巡线草稿" :error="error" @close="close" @submit="useReports">
      <p>{{ source.kind==='live'?'采集回报':'本地模拟记录' }} · {{ source.vehicle }} · 共 {{ source.rows.length }} 条。仅使用当前车已有记录，不发送指令。</p>
      <div class="cols">
        <label>轨道类型<select v-model="settings.mode" data-record-mode @change="resetDirection"><option v-for="(t,id) in types" :value="id" :key="id">{{ t.name }}</option></select></label>
        <label>方向或位置<select v-model="settings.route" data-record-route><option v-for="opt in types[settings.mode].options" :value="opt[0]" :key="opt[0]">{{ opt[1] }}</option></select></label>
      </div>
      <div class="cols">
        <label>起始记录（序号）<input v-model.number="settings.first" data-first-row type="number" min="1" :max="source.rows.length" required></label>
        <label>结束记录（序号）<input v-model.number="settings.last" data-last-row type="number" min="1" :max="source.rows.length" required></label>
      </div>
      <p>{{ source.rows[settings.first-1]?.rfid || '—' }} → {{ source.rows[settings.last-1]?.rfid || '—' }} · {{ types[settings.mode].hint }}</p>
      <div class="cols">
        <label>估算速度（mm/s）<input v-model.number="settings.speed" data-record-speed type="number" min="0.001" step="any" required></label>
        <label>首卡距起点（mm）<input v-model.number="settings.offset" data-record-offset type="number" min="0" required></label>
      </div>
      <label v-if="isFree(settings)">本段长度（mm）<input v-model.number="settings.length" data-record-length type="number" min="1" :max="straightRange.max" required></label>
      <label>Mark 对应方式<select v-model="settings.markMode" data-record-mark required>
        <option value="">请选择光电记录规则</option><option value="raw">只保留原始 mark 值</option><option value="coincident">每条非零 mark 在同卡位置放一个 Mark</option>
      </select></label>
      <p>用首卡位置加回报时间差乘速度估算。采集回报时间会有延迟，dist 原值保留，不推断单位。请在三维图中核对光电位置。</p>
      <label class="inline"><input v-model="checked" type="checkbox" data-confirm-reports>已核对本段入口、出口和读取区间</label>
    </ProjectDialog>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import { editLines, editMap, editVehicleLinks, activeLineId } from '../components/map-editor/mapDocumentStore.js'
import { editingId } from '../platform/projects.js'
import { current, saving } from '../twin/editorSession.js'
import ProjectDialog from '../twin/ProjectDialog.vue'
import { draftKey, restoreDraft, storeDraft, getReadings } from '../survey/session.js'
import { destinations, prepareSurvey, reviewSurvey } from '../survey/integration.mjs'
import { recordSegment } from '../survey/records.mjs'
import { types, isFree, straightRange, count, SPEED } from '../survey/survey.mjs'
import { mountSurvey } from '../survey/app.mjs'
import markup from '../survey/template.html?raw'
import styles from '../survey/style.css?inline'
import platformStyles from '../survey/platform.css?inline'

const props=defineProps({editor:{type:Object,required:true}})
const emit=defineEmits(['back','mapbind'])
const host=ref(null),tools=shallowRef(null),status=reactive({running:false,count:0})
const dialog=ref(''),error=ref(''),checked=ref(false),target=ref(''),tailLabel=ref('')
const totals=reactive({rfid:0,mark:0})
const key=draftKey(editingId.value,current.value)
const {data:source,open:fromReader}=getReadings(editingId.value)
const settings=reactive({mode:'straight',route:'straight',first:1,last:source?.rows.length,
  speed:source?.kind==='demo'?SPEED:'',offset:source?.kind==='demo'?100:'',length:source?.kind==='demo'?2500:'',markMode:''})
const context=()=>({items:editMap.value,lines:editLines.value,links:editVehicleLinks.value,projectId:editingId.value})
const choices=computed(()=>destinations(context()))
const destination=computed(()=>choices.value.find(t=>t.key===target.value))
let runtime
function close(){dialog.value='';error.value='';checked.value=false}
function open(name){
  close();dialog.value=name
  if(name==='tail'){
    const last=runtime.segments.at(-1)
    tailLabel.value=last.id+' '+last.name
  }
}
function removeTail(){runtime.removeTail();close()}
function openApply(){
  open('map')
  target.value=choices.value.find(c=>!c.port&&!c.create&&c.line.id===activeLineId.value)?.key??''
  for(const k of ['rfid','mark'])totals[k]=runtime.segments.reduce((sum,s)=>sum+count(s,k),0)
  try{reviewSurvey(runtime.segments)}catch(e){error.value=e.message}
}
function apply(){
  try{
    if(saving.value||draftKey(editingId.value,current.value)!==key)throw Error('当前方案正在保存或已切换，请返回地图核对。')
    const plan=prepareSurvey(runtime.segments,context(),target.value)
    if(!checked.value)throw Error('请先核对轨型规格和附件安装位置。')
    if(!props.editor.appendSurvey(plan))throw Error(props.editor.notice||'编辑图未接收这些轨段。')
    close();emit('back')
  }catch(e){error.value=e.message}
}
function resetDirection(){settings.route=types[settings.mode].options[0][0]}
function openReports(){open('records')}
function useReports(){
  try{
    if(!checked.value)throw Error('请先核对本段范围。')
    const segment=recordSegment(source,settings,runtime.segments,runtime.previewSize)
    runtime.appendRecord(segment)
    if(settings.last<source.rows.length){settings.first=settings.last+1;settings.last=source.rows.length}
    close()
  }catch(e){error.value=e.message}
}
onMounted(()=>{
  // 离线页与平台共用同一组件逻辑与模型。影子 DOM 隔离控件样式、ID 和键盘事件。
  const root=host.value.attachShadow({mode:'open'})
  const style=document.createElement('style')
  style.textContent=styles.replaceAll(':root',':host').replaceAll('body.running',':host(.running)').replace(/@media\s*\(max-width:/g,'@container (max-width:')+platformStyles
  const template=document.createElement('template');template.innerHTML=markup
  root.append(style,template.content.cloneNode(true))
  runtime=mountSurvey(root,{resume:restoreDraft(key),onChange:state=>Object.assign(status,state),onClose:data=>storeDraft(key,data)})
  tools.value=root.querySelector('.tools')
  if(fromReader&&source)openReports()
})
onBeforeUnmount(()=>{runtime?.destroy()})
</script>
<style scoped>
.survey-view,.surface{display:block;min-width:0;width:100%}.surface{container-type:inline-size;overflow:clip;border-radius:10px}
.cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.inline.inline{display:flex;gap:8px;align-items:center;line-height:1.55}.inline.inline input{width:16px;min-height:16px;flex:none}
@media(max-width:440px){.cols{gap:6px}.cols label{font-size:12px}}
</style>
