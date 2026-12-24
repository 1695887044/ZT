import { Box3, Vector3 } from 'three'
import { MM } from '../track-models/railProfile.js'
import { LIFT_MIN } from '../track-models/payloadRegistry.js'
import { SIDE_RGV } from '../track-models/sideRgvDimensions.js'
import { mechanismTargets, modelFields, loadTargets, markerParts } from './signRegistry.js'

const anchors=new WeakMap()
// 附件原点是轨道基准点，放大单件后可能已在视野外。只缓存相对中心，随宿主重算世界位置。
export function attachmentCenter(group) {
  let local=anchors.get(group)
  if (!local) {
    group.updateWorldMatrix(true,true)
    const bounds=new Box3().setFromObject(group)
    local=group.worldToLocal(bounds.getCenter(new Vector3()))
    anchors.set(group,local)
  }
  return group.localToWorld(local.clone())
}
const round = v => Math.round(v*100)/100
// 只查找已声明机构的实体挂点。同名子件必须限定宿主，如两套侧挂负载和左右夹爪。
export function mechanismNode(group,id) {
  if (!id) return group
  const node=name=>group.getObjectByName(name)
  if (id==='left' || id==='right') return node(id+'-extension')?.getObjectByName('work-station')
  const names={ outer:'side-mast', middle:'side-middle', inner:'side-inner', lift:'payload-lift-platform',
    belt:'belt-surface', crate:'payload-pallet-crate', hoist:'hoist-platform', servo:'dual-transfer-carriage',
    bridge:'moving-rail',rotor:'rot90-rotor',platform:'lift-moving-assembly',guideA:'A-guide',guideB:'B-guide',
    roll:'single-flipping-i-rail',vehicle:'original-dual-head-flip-vehicle',
    cylinder:'main-rail', main:'main-rail', aux:'aux-rail', x:'payload-three-axis-x',y:'payload-three-axis-y',z:'payload-three-axis-z' }
  if (Object.hasOwn(names,id)) return node(names[id])
}
function sideValues(group) {
  const y=id=>mechanismNode(group,id).position.y
  const outer=y('outer'),middle=y('middle'),inner=y('inner')
  const closure=round(100*(59-Math.abs(group.getObjectByName('side-jaw').position.x))/SIDE_RGV.jawTravel)
  return { outer:round(outer),middle:round(middle),inner:round(inner),height:round(outer+middle+inner),closure,
    grip:closure===100,leftReach:round(mechanismNode(group,'left').position.z),rightReach:round(mechanismNode(group,'right').position.z) }
}
export function payloadSign(target, payload, extra={}) {
  if (!payload || (target.payloadId && target.payloadId!==payload.type)) return
  const {subId}=target, root=payload.group
  const group=payload.signNode?.(subId) || mechanismNode(root,subId)
  if (!group) return
  const values={state:'已安装',host:target.vehicleId}
  if (payload.axes) for (const [k,v] of Object.entries(payload.axes)) values[k]=round(v/MM)
  if (payload.getLiftHeight) Object.assign(values,{lift:round((payload.getLiftHeight()-LIFT_MIN)/MM),belt:payload.getBeltDir()})
  if (payload.isCargoVisible) values.cargo=payload.isCargoVisible()
  if (payload.readings) {
    const data=payload.readings()
    if (!data) values.state='暂无有效读数'
    else if (payload.type==='side-lift') Object.assign(values,sideValues(root))
    else for (const {key} of payload.def.fields) if (Object.hasOwn(data,key)) values[key]=data[key]
  }
  Object.assign(values,extra)
  if (payload.type==='pallet') values.value=values.cargo
  if (payload.type==='side-lift') values.value=values.height
  if (payload.type==='lift_dual_belt') values.value=values.lift
  if (subId==='left' || subId==='right') values.state=values.closure==null?'无数据':values.closure===100?'已闭合':values.closure===0?'已张开':'开合中'
  const pick=subId==='belt' ? root.getObjectsByProperty('name','belt-surface') : subId==='gripper' ? payload.signNode?.('jaws') : undefined
  return {group,values,pick}
}
// 用各工厂的同一行程换算显示值。两块导向板共用行程，升降方向相反。
export function trackValues(partId,params,p) {
  if (!Number.isFinite(p)) return {}
  const values={progress:round(p*100)}
  if (partId==='track-lift' && Number.isFinite(params?.travel)) values.position=round(params.travel*p)
  if (partId==='track-rot90') values.position=round(90*p)
  if (partId==='track-rotation-left' || partId==='track-rotation-right') {
    values.guideA=round(100*(1-p))
    values.guideB=values.progress
  }
  if (Number.isFinite(params?.pitch)) values.position=round(params.pitch*p)
  return values
}
export function previewTargets(view,part) {
  if (!view) return []
  const {id,name}=part
  const base={key:'part:'+id, id,name,partId:id,fields:modelFields(id),moving:false,caption:'单件 · '+name}
  const targets=[base,...mechanismTargets(base)]
  const car=view.signVehicle
  for (const face of car?.mountFaces || []) {
    const p=car.getPayload(face)
    if (p) targets.push(...loadTargets(id,face,p.type,p.def))
  }
  if (id==='track-pin-rack') for (const obj of view.root.getObjectByName('rack-attachments').children) {
    const {attachmentKind:kind,attachmentId,side,offset}=obj.userData
    targets.push({key:'rack:'+JSON.stringify([kind,attachmentId]),id:attachmentId,name:attachmentId,caption:'附件 · '+attachmentId,
      partId:markerParts[kind],fields:modelFields(markerParts[kind]),kind,offset,side,mode:'timed',moving:false})
  }
  return targets
}
export function previewSign(view,t) {
  if (!view) return
  const car=view.signVehicle
  if (t.payloadId) return payloadSign(t,car?.getPayload(t.face))
  if (view.signPayload) return payloadSign(t,view.signPayload,{state:view.getStatus().text})
  if (t.partId.startsWith('attachment-') && !t.kind) {
    const group=view.root.children[0]
    return {group,point:attachmentCenter(group),values:{state:'单件预览'}}
  }
  if (t.kind) {
    const group=view.root.getObjectByName('rack-attachments')?.children.find(o=>o.userData.attachmentId===t.id && o.userData.attachmentKind===t.kind)
    return {group,point:group && attachmentCenter(group),values:{state:'已安装',value:t.offset}}
  }
  const root=car?.car || car?.group || view.root
  const group=mechanismNode(root,t.subId)
  const s=view.getStatus()
  const progress=view.id==='track-flip'?s.progress/100:s.progress
  const values={state:s.text,...trackValues(t.partId,view.signParams,progress),length:view.signParams?.length,
    ...car?.getHoist?.(),...view.signValues?.()}
  for (const k of Object.keys(values)) if (typeof values[k]==='number') values[k]=round(values[k])
  return { group, values }
}

// 动画和牌面消费同一帧的反馈。无样本时保留未知，绝不把断线映射成关闭。
export function frameReadings(rows) {
  const result=new Map()
  for (const {target,f,value,tag} of rows) {
    if (!result.has(target.id)) result.set(target.id,{})
    const data=result.get(target.id)
    if (f.key==='tag') data.tag=value==null ? null : tag?.id
    else if (f.driver==='axis') {
      if (target.payload) {
        // 有效轴按模型实际位姿换算，失效轴不显示冻结的末次值。
        if (value==null) data[f.key]=null
      } else data.progress=value==null ? null : round(value*100)
    }
    else data[f.key]=value ?? null
  }
  return result
}
export function markerValues(t,feedback,zone) {
  const detected=feedback?.detected
  const sensor=t.kind==='photoelectric'
  return {state:sensor ? detected==null?'检测未知':detected?'已检测':'未检测' : '已安装',
    detected,zone,offset:t.offset,value:sensor ? detected : t.offset}
}
