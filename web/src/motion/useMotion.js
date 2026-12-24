import { computed, ref, shallowRef, watch } from 'vue'
import { editingId, isRunning, running, collectionError } from '../platform/projects.js'
import { observeMotion } from '../components/signs/signPlc.js'
import { liveFeedback, makeHistory, pointKey, evaluate } from './timeline.js'
import { checkOccupancy, locate, indexesFor, targetsFor } from './route.js'
import { bindingKey, emptyMotion, maxDelay } from './registry.js'
import { casePeriod, createCaseReplay, isSample } from './caseReplay.js'

import { extendTarget, validPropertyValue } from '../twin/propertyModels.js'

export function useMotion({plans, config, payload, signs, source, equipmentTargets}) {
  const targets=computed(()=>[...targetsFor(plans.value,payload.value),...(equipmentTargets?.value || [])]
    .map(t=>extendTarget(config.value,t)))
  const indexes=computed(()=>indexesFor(plans.value))
  // 所有画面读取同一份线路属性。零延时线路和实时报警直接取最新采样。
  const delays=computed(()=>new Map(plans.value.filter(p=>p.line.liveDelay>0).map(p=>[p.line.id,p.line.liveDelay*1000])))
  const history=makeHistory(), refs=new Map(), issues=new Map()
  const status=ref(''), report=shallowRef([]), playback=ref(null), epoch=ref(0)
  const fields=computed(()=>targets.value.flatMap(target=>target.fields.map(f=>{
    const key=bindingKey(target,f.key)
    return { target, f, key, binding:config.value?.bindings[key] }
  })))
  const bound=computed(()=>fields.value.filter(x=>x.binding && !x.target.issue))
  const isLiveBinding = row => !Object.values(row.binding.points).some(isSample)
  const live=shallowRef(liveFeedback([]))
  const manualSelection=ref('')
  watch([source,editingId],([mode,id],[,previousId])=>{
    if (!mode || id!==previousId) manualSelection.value=''
  })
  const hasCase=computed(()=>bound.value.some(x=>Object.values(x.binding.points).some(isSample)))
  const casePaused=ref(false), caseTime=ref(0), receivedTag=ref('')
  let replay, clock, lastFrame
  let session, started, get, tick=0, sampled=0
  function clear() {
    history.clear(); issues.clear(); session=null; playback.value=null; report.value=[]; epoch.value++
    if (source.value==='live') live.value=liveFeedback(bound.value.filter(isLiveBinding),history,0,live.value)
    replay=null; casePaused.value=false; caseTime.value=0; receivedTag.value=''
    get=null; started=null; tick=0; sampled=0
  }
  watch(()=>config.value?.delay,()=>{
    if (source.value==='case') { epoch.value++; report.value=[]; playback.value=null }
  },{flush:'sync'})
  function record(p) {
    const id=pointKey(p), sample=get(p)
    if (sample.status || sample.value==null || !Number.isFinite(sample.updatedAt)) {
      issues.set(id,sample.status||'等待采样'); history.drop(id)
    } else {
      issues.delete(id); history.append(id,sample.updatedAt,sample.value)
    }
  }
  function register(p) {
    if (!p?.deviceId || !p.variable || isSample(p)) return
    const id=pointKey(p)
    if (refs.has(id)) return
    refs.set(id,p)
    if (get) record(p)
  }
  function onData(key,s,read) {
    if (!key || session!==s) clear()
    if (!s || s.project!==editingId.value || s.run!==running.value?.run) {
      status.value=s?'等待匹配当前采集任务':'等待只读连接'
      return
    }
    session=s; get=read
    started ??= Date.now()+s.offset
    for (const p of refs.values()) if (!key || (p.kind==='car'?p.deviceId:'plc:'+p.deviceId)===key) record(p)
  }
  function seekCase(seconds=0, pause=true) {
    if (source.value!=='case') return
    clear()
    casePaused.value=pause
    lastFrame=performance.now(); clock=(seconds+(config.value?.delay??0))*1000
    started=-Infinity; tick=-Infinity
    replay=createCaseReplay(history)
  }
  watch([source,editingId,()=>source.value==='live'?running.value?.run:null,()=>source.value==='live' && isRunning.value,
    ()=>source.value==='live' && collectionError.value],([mode,id],[previous,previousId],cleanup)=>{
    if (mode!==previous || id!==previousId) live.value=liveFeedback([])
    clear(); refs.clear(); status.value=''
    if (!mode) return
    if (mode==='case') { seekCase(0,false); return }
    if (mode==='manual') { started=Date.now(); return }
    if (hasCase.value && bound.value.every(x=>Object.values(x.binding.points).some(isSample))) {
      status.value='本方案使用模拟点位，请选择「案例回放」。'; return
    }
    if (!isRunning.value || collectionError.value || !running.value?.run) {
      status.value=collectionError.value || '本项目未在采集，未读取其他项目数据'; return
    }
    for (const {binding:b} of bound.value) Object.values(b.points).forEach(register)
    for (const board of signs.value.boards) for (const item of board.bindings||[]) register(item.plc)
    cleanup(observeMotion(onData))
  },{flush:'sync'})
  function manual(target,f,value) {
    if (source.value!=='manual') return
    const id=bindingKey(target,f.key)
    history.append(id,Date.now(),value)
  }
  function readAt(p,lineId) {
    if (source.value!=='live') return {status:'未开启直播'}
    register(p)
    // 报警规则读取最新采样，画面与负载按所属线路取历史值。
    const delay=delays.value.get(lineId) ?? 0
    const id=pointKey(p),time=playback.value==null ? null : playback.value-delay
    if (!get || time==null || time<started || issues.has(id)) return { status:issues.get(id)||status.value||'正在缓冲' }
    return history.read(p,time)
  }
  function rowsAt(time, delayed=false) {
    const manualMode=source.value==='manual'
    const result=[]
    for (const item of manualMode?fields.value:bound.value) {
      const {target,f,binding,key}=item
      const t=delayed ? time-(delays.value.get(target.lineId) ?? 0) : time
      let sample
      if (manualMode) {
        const row=history.around(key,t)
        if (!row.left && !f.custom) continue
        const v=row.left?.value ?? f.initial
        sample={...row,value:v,status:'手动 '+(f.driver==='axis'?Math.round(100*v)+'%':f.driver==='flag'?v?'有效':'无效':v)}
      } else {
        const failure=Object.values(binding.points).map(p=>isSample(p)!==!!replay ?
          (replay?'回放不读取现场点位':'模拟点位仅供案例回放') : issues.get(pointKey(p))).find(Boolean)
        sample=failure?{status:failure}:t>=started?evaluate(binding,history,t):{status:'缓冲中'}
      }
      if (f.iecType && sample.value!=null && !validPropertyValue(f,sample.value)) sample={status:'读数类型或范围无效'}
      if (target.ready===false && !f.iecType) sample={status:target.issue || '线路不可运行'}
      else if (f.driver==='rfid' && sample.left) sample=locate(indexes.value.get(target.vehicle),sample,t)
      else if (target.payload && f.key==='cargo' && sample.value!=null) {
        sample.status=(manualMode?'手动 ':'')+(sample.value?'有料':'无料')
      }
      result.push({...item,...sample})
    }
    checkOccupancy(result)
    return result
  }
  function frame() {
    if (replay) {
      const current=performance.now()
      if (!casePaused.value) clock+=current-lastFrame
      lastFrame=current
      replay(clock)
    }
    const now=replay?clock:Date.now()+(session?.offset||0)
    const t=source.value==='live' ? now : now-(config.value?.delay??0)*1000
    if (started==null) return []
    if (get && now-sampled>=200) {
      sampled=now
      for (const p of refs.values()) record(p)
    }
    const isLive=source.value==='live'
    playback.value=now
    const result=rowsAt(t,isLive)
    status.value=result.some(row=>row.status==='缓冲中') ? '部分反馈正在缓冲' : ''
    if (now-tick>=120) {
      tick=now
      if (source.value==='live') {
        const current=delays.value.size ? rowsAt(now) : result
        live.value=liveFeedback(current.filter(isLiveBinding),history,now,live.value)
      }
      if (replay) {
        caseTime.value=((t%casePeriod+casePeriod)%casePeriod)/1000
        const tag=bound.value.find(x=>x.f.driver==='rfid' && isSample(x.binding.points.value) && x.binding.points.value.variable==='主线当前卡号')
        receivedTag.value=tag ? history.read(tag.binding.points.value,now).value : ''
      }
      report.value=result.map(r=>({ id:r.key,label:r.target.label+' · '+r.f.label,status:r.status,valid:r.value!=null,value:r.value,
        position:r.tag && r.value!=null ? (r.estimate ? '估算里程' : r.tag.module+' · 卡点里程')+' '+Math.round(r.value)+' mm' : '' }))
    }
    return result
  }
  function setDelay(seconds) {
    if (source.value!=='case' || !Number.isFinite(seconds) || seconds<0 || seconds>maxDelay) return
    config.value={...(config.value||emptyMotion()),delay:seconds}
    tick=-Infinity
  }
  return { targets,indexes,status,live,report,readAt,frame,manual,manualSelection,epoch,setDelay,bound,hasCase,casePaused,caseTime,receivedTag,seekCase }
}
