import { getModule, localToWorld, resolveParams } from '../components/track-models/trackRegistry.js'
import { pathSegments, physicalRailPaths, sampleAttachment } from '../components/track-models/trackAttachmentPlacement.js'
import { markerKey } from '../components/signs/signModel.js'
import { lineVehicles, vehiclePart, vehicleIssue } from '../components/track-models/lineConfig.js'
import { getPayloadDef } from '../components/track-models/payloadRegistry.js'
import { acceptsPayload, mountFaces } from '../components/track-models/vehicleMounts.js'
import { materialField, motionFields, payloadParts } from './registry.js'

// 同一型号在不同线路、不同设备上的绑定各自独立，重命名显示文本不会改变来源。
export function targetsFor(plans,payloads = {}) {
  const rows=[]
  const add=(id,partId,label,more)=>rows.push({id,partId,label,fields:motionFields(partId),...more})
  for (const {line,items,route,vehicleLinks} of plans) {
    for (const entry of lineVehicles(line)) {
      const vehicle=entry.id, part=vehiclePart(entry,line.plateId), model=part.id
      const issue=vehicleIssue(entry,line.plateId,vehicleLinks)
      const label=vehicle+' · '+line.name+' · '+part.name
      const choice=Object.hasOwn(payloads,vehicle) ? payloads[vehicle] : null
      const car={ vehicle,lineId:line.id, ready:!!route && !issue, issue }
      if (choice && choice!=='none') car.payloadHint=route?'负载尚未加载，请在试运行中检查装配。':'线路可运行后可配置负载。'
      add('vehicle:'+vehicle,model,label,car)
      if (issue || !route || !choice || choice==='none') continue
      const builtin=typeof choice==='string' && Object.hasOwn(payloadParts,choice)
      if (!builtin && (!Array.isArray(choice.fields) || choice.anchor!=='payloadMount')) continue
      const def=builtin ? getPayloadDef(choice) : choice
      if (!acceptsPayload(mountFaces(model)[0],def.id,def.anchor ?? 'payloadMount')) continue
      const partId=builtin ? payloadParts[choice] : 'plugin:'+def.id
      // 插件动作仍由独立的负载变量面板管理，运行属性只额外绑定物料反馈。
      rows.push({ id:'payload:'+vehicle,partId,label:label+' · '+def.name,payload:vehicle,lineId:line.id,
        payloadName:def.name,payloadId:def.id,fields:builtin ? motionFields(partId) : [materialField] })
    }
    for (const item of items) {
      const id=item.moduleId==='rot90_single'?'rot90':item.moduleId==='straight' && line.plateId==='pin-rack'?'pin-rack':item.moduleId
      const name=item.name||item.moduleId
      add('module:'+item.id,'track-'+id,name.endsWith(' '+item.id)?name:name+' · '+item.id,{ module:item.id, lineId:line.id })
      for (const marker of item.markers?.photoelectric || []) {
        add(markerKey(item,'photoelectric',marker),'attachment-sensor',marker.id+' · '+item.id,{ sensor:item.id, lineId:line.id })
      }
    }
  }
  return rows
}

// 同线车辆共用只读卡表，采样历史仍按各车的变量或手动绑定键独立保存。
export function indexesFor(plans) {
  const indexes=new Map()
  for (const plan of plans) {
    const index=tagMap(plan)
    for (const car of lineVehicles(plan.line)) {
      const {id}=car
      if (indexes.has(id)) throw Error('小车编号重复：'+id)
      indexes.set(id,vehicleIssue(car,plan.line.plateId,plan.vehicleLinks) ? { route:null, tags:new Map(), sorted:[] } : index)
    }
  }
  return indexes
}

// 同一张卡可能仍是前车的最后读数。冲突时冻结画面，不能用单个在桥开关推断多车归属。
export function checkOccupancy(rows) {
  const bridges=new Set(rows.filter(r=>r.target.module && r.f.key==='onboard' && r.value===true).map(r=>r.target.module))
  const claims=new Map()
  for (const row of rows) {
    if (!row.tag || row.value==null) continue
    const onBridge=bridges.has(row.tag.module)
    if (onBridge) row.status='在桥 · '+row.tag.id
    const key=JSON.stringify([row.target.lineId,onBridge ? row.tag.module : row.value])
    const previous=claims.get(key)
    if (!previous) { claims.set(key,row); continue }
    const status=(onBridge?'在桥车辆不明确 · ':'同线多车位置冲突 · ')+row.tag.id+'，等待下一次读卡'
    for (const conflict of [previous,row]) {
      conflict.status=status
      conflict.value=undefined
    }
  }
}
// 卡点从安装路径变换到同一实例的行车轨迹，拒绝错支路、重名卡和未经过的轨段。
function project(route,item,p) {
  const candidates=[]
  for (const step of route.steps.filter(s=>s.instanceId===item.id)) {
    if (route.rack) {
      const s=step.startS+p.offset
      if (s>=route.margin && s<=route.length-route.margin) candidates.push(s)
      continue
    }
    for (const seg of route.segments) {
      if (seg.kind==='jump' || seg.s0 < step.startS || seg.s0 >= step.endS) continue
      const x=p.x-seg.x0,y=p.y-seg.y0,z=p.z-seg.z0
      const u=Math.max(0,Math.min(seg.len,x*seg.dx+y*seg.dy+z*seg.dz))
      if (Math.hypot(x-u*seg.dx,y-u*seg.dy,z-u*seg.dz)<0.1) candidates.push(seg.s0+u)
    }
  }
  return candidates.length && Math.max(...candidates)-Math.min(...candidates)<0.2 ? candidates[0] : null
}
export function tagMap({route,items}) {
  const tags=new Map(), sorted=[]
  if (!route) return { tags, sorted, route }
  for (const item of items) {
    const def=getModule(item.moduleId,item.plateId)
    const paths=physicalRailPaths(def,resolveParams(def,item.params))
    for (const m of item.markers?.rfid||[]) {
      const path=paths.find(p=>p.id===m.pathId) || (!m.pathId && paths.length===1 ? paths[0] : null)
      const local=path && sampleAttachment(pathSegments(path),m.offset)
      const s=local ? project(route,item,{...localToWorld(item,local),offset:m.offset}) : null
      const tag={id:m.id, s, module:item.id, key:markerKey(item,'rfid',m)}
      if (tags.has(m.id)) tags.set(m.id,null)
      else tags.set(m.id,tag)
      if (s!=null) sorted.push(tag)
    }
  }
  sorted.sort((a,b)=>a.s-b.s)
  return { tags,sorted,route }
}
export function locate(index, sample, t) {
  if (!index) return {status:'小车未归属线路'}
  if (!index.route) return {status:'线路不可运行'}
  if (sample?.left?.value==null || !String(sample.left.value).trim()) return {status:'等待有效卡号'}
  const {tags,sorted,route}=index, {left,right}=sample
  const id=String(left.value).trim(), a=tags.get(id)
  if (!a || a.s==null) return { status:!tags.has(id)?'未知卡 '+id:!a?'卡号重复 '+id:'卡点不在可运行轨迹 '+id }
  const hold=status=>({ value:a.s,tag:a,status })
  if (!right || t===left.t) return hold('读卡 '+id)
  const b=tags.get(String(right.value).trim())
  if (!b || b.s==null || right.t<=left.t) return hold('保持 '+id+' · 待确认')
  let delta=b.s-a.s
  if (route.rack && Math.abs(sorted.indexOf(a)-sorted.indexOf(b))!==1) return hold('跳卡 · 保持 '+id)
  if (!route.rack) {
    const step=sorted.indexOf(b)-sorted.indexOf(a), n=sorted.length
    if (n<3 || ![1,n-1].includes(Math.abs(step))) return hold('路径不唯一 · 保持 '+id)
    if (Math.abs(step)===n-1) delta-=Math.sign(delta)*route.length
    const between=s=>((s-a.s)*Math.sign(delta)+route.length)%route.length<=Math.abs(delta)
    if (route.jumps.some(j=>between(j.s)) || route.steps.some(s=>s.variantId?.startsWith('tap-') && (between(s.startS)||between(s.endS)||a.module===s.instanceId))) return hold('换轨待确认 · '+id)
  }
  const s=a.s+delta*(t-left.t)/(right.t-left.t)
  return { value:route.rack?s:(s+route.length)%route.length, tag:a, estimate:true, status:id+' → '+b.id+' · 估算' }
}
