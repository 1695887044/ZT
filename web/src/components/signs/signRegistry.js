// 只登记有独立含义的机构，几何层级和显示名称不参与寻址。
import { motionRegistry, payloadParts } from '../../motion/registry.js'
import { acceptsPayload, mountFaces } from '../track-models/vehicleMounts.js'
import { lineVehicles, vehiclePart } from '../track-models/lineConfig.js'

export const signModes = { timed:'点击后限时', always:'常驻', hover:'悬停', near:'近距离' }
export const markerParts = { rfid:'attachment-rfid', qrcode:'attachment-qrcode', mark:'attachment-mark', photoelectric:'attachment-sensor' }
const builtin = payloadParts
const sub = (id,name,field) => ({id,name,field})
const axes = prefix => ['x','y','z'].map(k => sub(k,k.toUpperCase()+' 轴',prefix ? prefix+k.toUpperCase() : k))
const guidePair = [sub('guideA','A 导向板','guideA'),sub('guideB','B 导向板','guideB')]
const bridge = [sub('bridge','横移机构','position')]
const children = {
  'track-rotation-left':guidePair, 'track-rotation-right':guidePair,
  'track-rot90':[sub('rotor','旋转机构','position')],
  'track-translation':bridge, 'track-end-transfer':bridge,
  'track-lift':[sub('platform','升降机构','position')],
  'track-flip':[sub('roll','翻转机构','roll'),sub('vehicle','随轨小车','vehicleZ')],
  'side-lift': [sub('outer','一级升降','outer'),sub('middle','二级升降','middle'),sub('inner','三级升降','inner'),
    sub('left','左夹爪','leftReach'),sub('right','右夹爪','rightReach')],
  'xyz-stage': [...axes('axis'),sub('gripper','夹爪','grip')],
  'payload-three-axis': axes(), 'payload-pallet':[sub('crate','料箱','cargo')],
  'payload-lift-dual-belt':[sub('lift','顶升平台','lift'),sub('belt','双皮带','belt')],
  'rgv-suspended':[sub('hoist','升降机构','hoist')],
  'track-telescopic-transfer':[sub('servo','伺服横移','servo'),sub('cylinder','气缸扩距','cylinder')],
  'track-dual-transfer':[sub('main','主轨','progress'),sub('aux','副轨','progress')]
}
export function mechanisms(id) { return Object.hasOwn(children,id) ? children[id] : [] }
export function signSpec(id) {
  return { multiple:true, modes:Object.keys(signModes), mechanisms:mechanisms(id) }
}
export function modelFields(id, extra=[]) {
  const fields=Object.fromEntries([...(Object.hasOwn(motionRegistry,id) ? motionRegistry[id] : []), ...extra]
    .filter(f=>f.key!=='id' && f.key!=='cycleDemo').map(f=>[f.key,f.label+(f.unit?' ('+f.unit+')':'')]))
  if (id==='track-rotation-left' || id==='track-rotation-right') Object.assign(fields,{guideA:'A 板升起 (%)',guideB:'B 板升起 (%)'})
  if (id==='track-flip') fields.vehicleZ='随轨车位移 (mm)'
  if (id==='side-lift') Object.assign(fields,{outer:'一级行程 (mm)',middle:'二级行程 (mm)',inner:'三级行程 (mm)',closure:'夹爪闭合度 (%)'})
  return fields
}
export function mechanismTargets(base, list=mechanisms(base.partId)) {
  return list.map(({id,name,field})=>({ ...base, key:'sub:'+JSON.stringify([base.key,id]), id, name,
    caption:(base.caption || base.name)+' / '+name, owner:base.key, subId:id, field, moving:false, mode:'timed' }))
}
export function stationKey(item) { return 'station:'+JSON.stringify([item.id,item.station.key]) }
export function trackPart(item) {
  const id=item.moduleId
  return 'track-'+(id==='rot90_single'?'rot90':id==='straight' && item.plateId==='pin-rack'?'pin-rack':id)
}
export function loadTargets(vehicleId, face, payloadId, def, joints=[]) {
  if (!face || typeof payloadId!=='string' || !payloadId || payloadId==='none' || !acceptsPayload(face,payloadId,def?.anchor ?? face.anchor)) return []
  const partId=Object.hasOwn(builtin,payloadId) ? builtin[payloadId] : payloadId
  const key='mount:'+JSON.stringify([vehicleId,face.modelId,face.plateId,face.faceId,payloadId])
  const name=def?.name || ({ pallet:'标准托盘',three_axis:'三轴机构',lift_dual_belt:'顶升双皮带' })[payloadId] || payloadId
  const base={key,id:payloadId,name,vehicleId,partId,face,payloadId,mode:'timed',moving:false,
    caption:vehicleId+' / '+face.label+' / '+name, fields:{...modelFields(partId,def?.fields),cargo:'有无物料'}}
  const parts=joints.length ? joints.map(j=>sub(j.id,j.name,j.id)) : mechanisms(partId).length ? mechanisms(partId) : def?.mechanisms ?? []
  const subs=mechanismTargets(base,parts)
  const prefix=face.plateId==='side-a'?'A 侧':face.plateId==='side-b'?'B 侧':vehicleId
  for (const t of subs) t.name=prefix+' · '+t.name
  return [base,...subs]
}
export function mountedTargets(plugins, equipment) {
  return plugins.vehicleIds.flatMap((id,i)=>{
    const payloadId=plugins.choices.value[i], def=plugins.find(payloadId,i)
    const model=def?.host && equipment?.items.find(item=>item.model.id===payloadId)?.model
    return loadTargets(id,plugins.faces[i],payloadId,def,model?.joints)
  })
}
// 地图不携带装配。保留原车、原面和原型号的配置，未装载时不渲染或订阅。
export function retainedMounts(boards,lines,cars) {
  const models=new Map(lines ? lines.flatMap(l=>lineVehicles(l).map(c=>[c.id,vehiclePart(c,l.plateId).id])) : cars.map(id=>[id,'rgv-dual']))
  const found=new Map()
  for (const b of boards || []) {
    const key=b?.target
    if (typeof key!=='string' || !(key.startsWith('mount:') || key.startsWith('sub:'))) continue
    try {
      const [root,child]=key.startsWith('sub:') ? JSON.parse(key.slice(4)) : [key]
      if (!root.startsWith('mount:')) continue
      const [vehicle,model,plate,side,id]=JSON.parse(root.slice(6))
      if (models.get(vehicle)!==model) continue
      const face=mountFaces(model).find(f=>f.plateId===plate && f.faceId===side)
      const joints=/^load-[a-f0-9]{12}$/.test(id) && /^axis[1-9][0-9]{0,7}$/.test(child) ? [{id:child,name:child}] : []
      // 目录外插件仅保留显式前缀的引用，没装入该插件或缺少对应节点时不激活。
      if (!Object.hasOwn(builtin,id) && !mechanisms(id).length && /^plugin-[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(child)) {
        joints.push({id:child,name:child})
      }
      const t=loadTargets(vehicle,face,id,null,joints).find(t=>t.key===key)
      if (t) found.set(key,t)
    } catch { /* 非法引用不加入可用目标，由文档校验拒绝 */ }
  }
  return [...found.values()]
}
export function withDormant(targets,saved) {
  const keys=new Set(targets.map(t=>t.key))
  return [...targets,...saved.filter(t=>!keys.has(t.key)).map(t=>({...t,dormant:true,caption:'未装载 · '+t.caption}))]
}
