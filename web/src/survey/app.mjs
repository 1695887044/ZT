import {types, SPEED, count, maxOffset, round, straightRange, isFree, isReview, makeSegment, eventPlan, collect, stopSegment, exampleLine, adjust, resizeSegment, sorted, neighbors, distribute, overlap, isUnsupported, draft} from './survey.mjs'
import { SurveyScene, previewSize } from './scene.mjs'
import { Labels } from './labels.mjs'
import { bindInteraction } from './interaction.mjs'
import { icon, putIcons } from './icons.mjs'

// 同一份交互同时供独立单页和平台的隔离视图使用。每次挂载只拥有自己的渲染器、事件和草稿。
export function mountSurvey(root, {resume,onChange,onClose}={}) {
const $=id=>root.getElementById(id)
const scope=root.host??document.body
const lifecycle=new AbortController()
let disposed=false
const text=(id,value)=>{const el=$(id);if(el.textContent!==value)el.textContent=value}
const pressed=(id,bool)=>$(id).setAttribute('aria-pressed',String(bool))
const fmt=n=>Math.abs(n-Math.round(n))<.0001?String(Math.round(n)):n.toFixed(1)
const asMeters=n=>+(n/1000).toFixed(3)+' m'
const typeName=p=>p?.kind==='mark'?'Mark':'RFID'
const pointName=p=>typeName(p)+' '+p.label
const options=(el,items,value)=>{el.replaceChildren(...items.map(([id,label])=>new Option(label,id)));if(value!=null)el.value=value}
let segments=[],selected=null,pointId=null,example=true,running=null,raf=0,showLabels=true,lastChoice=['straight','straight']
let undo=[],redo=[],message='已停车',startedAt=performance.now()
const chosen=()=>segments.find(s=>s.id===selected)
const point=()=>chosen()?.points.find(p=>p.id===pointId)
const mixed=()=>$('scope').value==='all'
const size=previewSize()
putIcons(root)
let view
try{view=new SurveyScene($('map'))}catch(err){
  $('renderError').hidden=false
  text('renderError','三维视图未能初始化。请在支持 WebGL 2 的 Edge 或 Chrome 中打开本地文件。')
  $('forward').disabled=true
  throw err
}
const labels=new Labels($('labels'),$('leaders'),$('scale'))
function feedback(value='',warn=false){text('editMessage',value);$('editMessage').classList.toggle('warn',warn)}
function draw(){
  view.draw(selected);labels.draw(view,selected,pointId,mixed(),showLabels,!!running)
  pressed('top',view.pitch>1.568);pressed('three',view.pitch<=1.568)
  pressed('focus',view.mode==='part');pressed('fit',view.mode==='all');pressed('locate',view.mode==='point')
  pressed('showLabels',showLabels)
}
function frame(mode,orient=true){view.frame(mode,selected,pointId,orient);draw()}
function updateSummary(){
  const active=running?.s??chosen()
  const collected=example?[]:segments
  text('segmentsCount',collected.length+' 段');text('totalDistance',asMeters(collected.reduce((a,s)=>a+s.lengthMm,0)))
  text('rfidCount',(example?0:count(active,'rfid'))+' 张');text('markCount',(example?0:count(active,'mark'))+' 个')
  text('lastUid',example?'—':active?.points.findLast(p=>p.kind==='rfid')?.label??'—')
  text('status',running?'前进读卡中':message)
  text('subStatus',example?'示例可试调，首次前进从零采集':running?active.name+' · '+Math.round(active.collectedMm)+' mm · '+(SPEED/1000).toFixed(2)+' m/s':active?'正在查看 '+active.id+' · '+active.name:'点击前进选择轨道')
  const records=segments[0]?.source
  $('forward').disabled=!!running||!!records;$('stop').disabled=!running;$('export').disabled=example||!!running||!segments.length;$('reset').disabled=!!running
  $('forward').title=records?'当前为读卡记录复核。重置后可开始模拟前进。':''
  root.querySelector('.vehicle').textContent=records?.vehicle??'RGV-01'
  root.querySelector('.offline').textContent=records?'记录复核':'本地仿真'
  scope.classList.toggle('running',!!running)
  onChange?.({running:!!running,example,count:example?0:segments.length,source:records?.kind})
}
function updateTrack(){
  const s=running?.s??chosen(),list=running?[...segments,s]:segments
  options($('segment'),list.map(t=>[t.id,(example?'示例 ':'')+t.id+' · '+t.name]),s?.id)
  $('segment').disabled=!!running||!list.length
  const edit=s&&isFree(s)&&!running
  $('editLength').disabled=!edit
  $('editLength').title=edit?'修改轨段长度':'按部件规格显示，长度固定'
  $('editLength').innerHTML=s?fmt(s.lengthMm)+' mm'+(edit?icon('pencil'):''):'—'
  const notes=[]
  if(s?.mode==='trapezoid')notes.push('梯形切轨位置示意，端口待核对')
  else if(s?.mode==='servo')notes.push('伺服单件预览，端口待核对')
  else if(s&&isReview(s))notes.push('长度不在标准直轨范围内，待复核')
  if(s?.partial)notes.push('已采 '+Math.round(s.collectedMm)+' mm，剩余路段待复核')
  const prev=segments[segments.findIndex(t=>t===s)-1]
  if(prev&&(prev.partial||isReview(prev)))notes.push('与上段连接待复核')
  $('note').hidden=!notes.length;text('note',notes.join(' · '))
}
function reviewMessage(s,p){
  if(!p)return ''
  if(overlap(s,p))return '同面附件有重叠，请核对点位。'
  if(isUnsupported(s,p))return '该处是切轨开放导向区，仅标记采集点，安装面待核。'
  if(s.points.some(q=>overlap(s,q)))return '本段有同面附件重叠，请核对。'
  if(s.points.some(q=>isUnsupported(s,q)))return '导向区内的点位仅作参考。'
  return ''
}
function updateActions(){
  const s=chosen(),p=point(),disabled=!!running||!p
  $('undo').disabled=!!running||!undo.length;$('redo').disabled=!!running||!redo.length
  $('restorePoint').disabled=disabled||p.offsetMm===p.estimateMm
  $('even').disabled=disabled||count(s,p.kind)<3
  $('even').title=p?'固定本段首尾，仅均分 '+typeName(p)+'，其他类型保持原位。至少需要三个同类点位。':'需要三个同类点位'
  $('locate').disabled=disabled
}
function updateFields(){
  const s=chosen(),p=point()
  if(!p||running)return
  const {prev,next}=neighbors(s,p,mixed(),segments),label=mixed()?'点':p.kind==='mark'?' Mark':'卡'
  text('prevText','距前'+label+(prev?.segmentId?' · '+prev.segmentId:''));text('nextText','距后'+label+(next?.segmentId?' · '+next.segmentId:''))
  for(const [id,n,other] of [['position',p.offsetMm,null],['prev',prev?p.offsetMm-prev.offsetMm:null,prev],['next',next?next.offsetMm-p.offsetMm:null,next]]){
    const input=$(id)
    input.value=n??'';input.disabled=n===null;input.max=id==='position'?maxOffset(s):id==='prev'&&prev?maxOffset(s)-prev.offsetMm:next?.offsetMm??maxOffset(s);input.placeholder='—'
    input.title=other?'相邻点 '+pointName(other)+'，修改仅移动当前点':n===null?'本段没有相邻点':'距本段起点的沿轨距离'
    input.dataset.original=input.value
  }
  text('estimate','原始估算 '+p.estimateMm+' mm · '+(s.source?'首卡后 ':'触发 ')+p.elapsedS.toFixed(2)+' s · '+(p.offsetMm!==p.estimateMm?'已微调':'使用估算')+' · '+(p.kind==='mark'?'Mark 顶槽':'RFID 右侧腹板')+(p.report?' · 原始 mark '+p.report.mark+' / dist '+p.report.dist:''))
  const problem=reviewMessage(s,p)
  feedback(problem,!!problem)
  updateActions()
}
function updateDock(){
  const s=running?.s??chosen(),p=point()
  const editing=!!p&&!running
  $('editor').hidden=!editing;root.querySelector('.editActions').hidden=!!running
  text('dockTitle',running?'正在采集':'点位微调')
  text('detail',s?s.id+' · '+count(s,'rfid')+' 张 RFID · '+count(s,'mark')+' 个 Mark':'')
  feedback();updateActions()
  if(!editing){
    text('estimate',running?'随时点击停车结束本段。示例段末会自动停车。':s?'本段未采到 RFID 或 Mark，轨段已保留。':'点击前进开始采集。')
    return
  }
  const ordered=sorted(s)
  options($('pointSelect'),ordered.map(q=>[q.id,pointName(q)]),pointId)
  $('before').disabled=p===ordered[0];$('after').disabled=p===ordered.at(-1)
  updateFields()
}
function refresh(){updateSummary();updateTrack();updateDock()}
function rebuild(mode='part'){
  refresh();view.setSegments(running?[...segments,running.s]:segments)
  view.updateTravel(running?.s);frame(mode)
}
function select(id,pid=null,focus=false){
  if(running)return
  const s=segments.find(t=>t.id===id)
  if(!s)return
  const same=selected===id
  selected=id
  pointId=pid??(same&&point()?pointId:s.points.find(p=>p.kind==='rfid')?.id??s.points[0]?.id??null)
  refresh()
  if(focus)frame('part')
  else if(view.mode==='point')frame('point')
  else draw()
}
function selectPoint(id){
  select(selected,id)
  const part=view.parts.find(t=>t.s.id===selected),p=point()
  if(p&&part){const q=view.screen(part,p.offsetMm,p);if(q.x<18||q.x>view.width-40||q.y<80||q.y>view.height-42)frame('point')}
}
function reset(){
  cancelGesture();undo=[];redo=[];running=null;example=true;segments=exampleLine()
  selected=segments[0].id;pointId=segments[0].points[1].id;lastChoice=['straight','straight']
  message='已停车';$('scope').value='same';showLabels=true;startedAt=performance.now();rebuild('all')
}
function snapshot(s){return {id:s.id,selected:pointId,length:s.lengthMm,offsets:s.points.map(p=>p.offsetMm)}}
function remember(state){
  undo.push(state);if(undo.length>100)undo.shift();redo=[]
}
function edited(before,label){
  const s=chosen(),resize=before.length!==s.lengthMm
  if(resize||s.points.some((p,i)=>before.offsets[i]!==p.offsetMm))remember(before)
  if(resize)rebuild('all')
  else{view.syncPoints();updateDock();if(view.mode==='point')frame('point',false);else draw()}
  if(!reviewMessage(s,point())) feedback(label)
}
function edit(change,label){
  const s=chosen();if(!s||running)return
  const before=snapshot(s)
  try{change(s);edited(before,label)}catch(error){updateDock();feedback(error.message,true)}
}
function history(source,target){
  if(!source.length||running)return
  const state=source.pop(),s=segments.find(t=>t.id===state.id)
  const changedSegment=selected!==s.id,resize=state.length!==s.lengthMm
  selected=state.id;pointId=state.selected;target.push(snapshot(s));s.lengthMm=state.length
  s.points.forEach((p,i)=>p.offsetMm=state.offsets[i])
  if(resize)rebuild('all')
  else{view.syncPoints();refresh();if(changedSegment)frame('part');else if(view.mode==='point')frame('point',false);else draw()}
  if(!reviewMessage(s,point()))feedback(source===undo?'已撤销调整。':'已重做调整。')
}
function routes(){
  const t=types[$('type').value]
  options($('route'),t.options,t.options.find(r=>r[0]===lastChoice[1])?.[0])
  $('routeField').hidden=t.options.length===1
  text('trackHint',t.hint+(example?' 确认后将从空白线路开始采集。':''))
}
function launch(){
  if(running||segments[0]?.source)return
  cancelGesture()
  if(example){segments=[];example=false;undo=[];redo=[];startedAt=performance.now()}
  const mode=$('type').value,route=$('route').value,serial=segments.length+1
  const s=makeSegment(serial,mode,route,size)
  lastChoice=[mode,route];running={s,events:eventPlan(s,serial)};selected=s.id;pointId=null
  rebuild('part')
  running.start=performance.now();s.startedAtElapsedMs=Math.round(running.start-startedAt)
  raf=requestAnimationFrame(tick)
}
function advance(now){
  const {s,events,start}=running
  const before=s.points.length
  collect(s,events,Math.max(0,now-start)/1000)
  if(before!==s.points.length){view.syncPoints();updateDock()}
  return s.collectedMm>=s.lengthMm-1e-6
}
function tick(now){
  if(!running)return
  if(advance(now)){finish(true);return}
  updateSummary();view.updateTravel(running.s);draw();raf=requestAnimationFrame(tick)
}
function finish(auto=false){
  if(!running)return
  cancelAnimationFrame(raf);cancelGesture()
  const {s}=running
  if(!auto)advance(performance.now())
  running=null
  if(stopSegment(s,auto)){
    segments.push(s);message=s.stopReason+' · 已生成 '+s.id
  }else message='已停车 · 无位移'
  const active=segments.at(-1)
  selected=active?.id??null;pointId=active?.points.filter(p=>p.kind==='rfid')[1]?.id??active?.points[0]?.id??null
  rebuild('part')
}
const cancelGesture=bindInteraction($('mapPanel'),view,labels,{
  draw,running:()=>!!running,pick:(id,pid)=>select(id,pid),
  drag(g,mm){
    g.before??=snapshot(g.part.s);g.point.offsetMm=mm
    view.syncPoints();updateFields();draw()
  },
  endDrag(g,commit){
    if(!g.before)return
    if(!commit){g.point.offsetMm=g.base;view.syncPoints();updateDock();draw();return}
    edited(g.before,'已保存拖动位置。')
  },
  gap(id,field){select(selected,id);$(field).focus();$(field).select();feedback('修改间距后按回车，仅移动选中点。')}
})
options($('type'),Object.entries(types).map(([id,t])=>[id,t.name]))
$('forward').onclick=()=>{
  if(running)return
  cancelGesture();$('type').value=lastChoice[0];routes();$('route').value=lastChoice[1]
  $('trackDialog').showModal();$('type').focus()
}
$('stop').onclick=()=>finish(false)
$('type').onchange=routes
$('cancel').onclick=()=>$('trackDialog').close()
$('trackForm').onsubmit=e=>{e.preventDefault();$('trackDialog').close();launch()}
$('segment').onchange=e=>select(e.target.value,null,true)
$('editLength').onclick=()=>{
  const s=chosen();if(running||!s||!isFree(s))return
  $('length').value=Math.round(s.lengthMm);$('length').max=straightRange.max
  text('lengthTitle',s.id+' · 调整轨段长度')
  text('lengthHint','原始估算 '+Math.round(s.estimatedLengthMm)+' mm。起点和点位里程不变，后续轨段跟随末端移动。'+(s.mode==='straight'?' 小于 '+straightRange.min+' mm 的记录标为待复核。':''))
  $('lengthError').hidden=true;$('lengthDialog').showModal();$('length').select()
}
$('cancelLength').onclick=()=>$('lengthDialog').close()
$('lengthForm').onsubmit=e=>{
  e.preventDefault();const s=chosen(),before=snapshot(s)
  try{resizeSegment(s,$('length').valueAsNumber)}catch(error){$('lengthError').hidden=false;text('lengthError',error.message);return}
  $('lengthDialog').close();edited(before,'已更新长度和后续轨段的位置。')
}
$('pointSelect').onchange=e=>selectPoint(e.target.value)
for(const [id,step] of [['before',-1],['after',1]])$(id).onclick=()=>{
  const list=sorted(chosen()),p=list[list.indexOf(point())+step];if(p)selectPoint(p.id)
}
$('scope').onchange=()=>{updateDock();draw()}
for(const id of ['position','prev','next']){
  const field=$(id)
  field.addEventListener('change',()=>{
    if(field.dataset.original===field.value||running||!point())return
    const value=field.valueAsNumber
    edit(s=>adjust(s,point(),id,value,mixed(),segments),'已更新点位和相邻间距。')
  })
  field.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();field.blur()}
    if(e.key==='Escape'){field.value=field.dataset.original;field.blur()}
  })
}
$('restorePoint').onclick=()=>edit(s=>adjust(s,point(),'position',point().estimateMm),'已恢复该点的原始估算。')
$('even').onclick=()=>edit(s=>distribute(s,point().kind),'本段 '+typeName(point())+' 已等距排列，首尾保持不动。')
$('undo').onclick=()=>history(undo,redo);$('redo').onclick=()=>history(redo,undo)
$('fit').onclick=()=>frame('all');$('focus').onclick=()=>frame('part');$('locate').onclick=()=>frame('point')
$('top').onclick=()=>{if(!view.parts.length)return;view.orient(view.mode==='all'?view.parts[0]:view.parts.find(p=>p.s.id===selected)??view.parts[0],true);frame(view.mode==='free'?'part':view.mode,false)}
$('three').onclick=()=>frame(view.mode==='free'?'part':view.mode)
$('zoomIn').onclick=()=>{view.zoom(1.35);draw()};$('zoomOut').onclick=()=>{view.zoom(1/1.35);draw()}
$('showLabels').onclick=()=>{showLabels=!showLabels;draw()}
$('reset').onclick=()=>{if(!running)$('resetDialog').showModal()}
$('cancelReset').onclick=()=>$('resetDialog').close()
$('confirmReset').onclick=()=>{$('resetDialog').close();reset()}
$('export').onclick=()=>{
  if(running||example||!segments.length)return
  const url=URL.createObjectURL(new Blob([JSON.stringify(draft(segments),null,2)],{type:'application/json'}))
  const link=document.createElement('a');link.href=url;link.download='RFID巡线建图3D草稿.json';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||document.querySelector('dialog[open]')||root.querySelector('dialog[open]'))return
  if(e.key==='Escape'){if(running)finish();else cancelGesture();return}
  if(running||['INPUT','SELECT','TEXTAREA'].includes(e.composedPath()[0]?.tagName))return
  if(root.host&&e.target!==root.host&&e.target!==document.body)return
  if(e.ctrlKey||e.metaKey){
    const k=e.key.toLowerCase()
    if(k==='z'||k==='y'){e.preventDefault();if(k==='y'||e.shiftKey)history(redo,undo);else history(undo,redo)}
  }else if(point()&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();const by=(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1)
    edit(s=>adjust(s,point(),'position',point().offsetMm+by),'已沿轨移动 '+by+' mm。')
  }
},{signal:lifecycle.signal})
function selectTail(label){
  const last=segments.at(-1)
  example=false;message=label;selected=last?.id??null;pointId=last?.points[0]?.id??null
  lastChoice=last?[last.mode,last.route]:['straight','straight']
  rebuild('part')
}
if(resume?.segments?.length){
  segments=resume.segments;undo=resume.undo;redo=resume.redo
  startedAt=resume.startedAt;showLabels=resume.showLabels;$('scope').value=resume.scope
  selectTail('已恢复巡线草稿')
  if(resume.selected)select(resume.selected,resume.pointId,true)
}else reset()
const observer=new ResizeObserver(()=>{if(!disposed){view.resize();frame(view.mode,false)}})
observer.observe($('mapPanel'))
return {
  get segments(){return example?[]:segments},
  get previewSize(){return size},
  appendRecord(segment){
    if(running)throw Error('请先停车。')
    if(example){segments=[];undo=[];redo=[]}
    segments.push(segment);selectTail('已加入读卡记录')
  },
  removeTail(){
    if(example||running||!segments.length)return
    const last=segments.pop()
    undo=undo.filter(snapshot=>snapshot.id!==last.id);redo=[]
    if(segments.length)selectTail('已撤回 '+last.id)
    else reset()
  },
  destroy(){
    if(disposed)return
    disposed=true;observer.disconnect();lifecycle.abort();cancelGesture()
    if(running)finish()
    cancelAnimationFrame(raf)
    onClose?.(example?null:{segments,undo,redo,selected,pointId,startedAt,showLabels,scope:$('scope').value})
    view.destroy()
  }
}
}
