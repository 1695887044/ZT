import { mechanismTargets } from '../components/signs/signRegistry.js'
import { emptySigns, keepTargets, nextId } from '../components/signs/signModel.js'
import { validateSigns } from '../components/signs/signDocument.js'

// 单件和装车后的负载分属不同场景，运动副沿用同一轴 ID。
export function equipmentTargets(items) {
  return items.flatMap(({model,kind,slots,drive})=>{
    const {id,name,joints}=model
    const fields=Object.fromEntries(joints.map(j=>[j.id,j.name+(j.kind==='slide'?' (mm)':' (°)')]))
    if (kind==='dock') Object.assign(fields,{station:'停车位置',count:'占用料位数',speed:'设定速度 (mm/s)'})
    if (kind==='material') Object.assign(fields,{mass:'质量 (kg)',slot:'当前料位',held:'抓取设备'})
    const base={key:'equipment:'+id,id,name,equipmentId:id,moving:false,fields,
      partId:'equipment-'+(drive?'dock-'+drive:kind),caption:name+' · '+id.slice(-6)}
    const children=joints.map(j=>({id:j.id,name:j.name,field:j.id}))
    if (kind==='load') children.push({id:'grip',name:'抓取点',field:'material'})
    if (kind==='dock') {
      if (drive!=='fixed') children.push({id:'drive',name:drive==='belt'?'皮带':'滚筒',field:'speed'})
      for (const slot of slots) children.push({id:slot.id,name:slot.name,field:'material'})
    }
    const subs=mechanismTargets(base,children)
    for (const t of subs) if (t.field==='material') t.fields={...fields,material:'物料编号',occupied:'占用'}
    return [base,...subs]
  })
}
export function resolveEquipmentSign(t,row,sim) {
  if (!row) return
  const {rig,item}=row, {equipmentId:id,subId}=t
  const values={...rig.jointValues(),state:'已装配'}
  let group=rig.group, point
  if (item.kind==='material') {
    const b=sim.boxes.get(id)
    Object.assign(values,{mass:item.mass,slot:sim.slots.get(b.slot)?.name,held:b.held || null,
      state:b.held?'已抓取':b.moving?'输送中':b.slot?'已入位':'未占料位',value:b.id})
  } else if (item.kind==='dock') {
    const moving=[...sim.boxes.values()].some(b=>b.moving?.dock===item)
    const count=item.slots.filter(s=>sim.occupant(s.id)).length
    Object.assign(values,{station:item.station,speed:item.drive==='fixed'?null:item.speed,count,
      state:moving?'输送中':count?'有料':'空闲',value:count})
    if (subId==='drive') group=row.conveyor
    else if (sim.slots.has(subId)) {
      group=sim.slots.get(subId).node
      const b=sim.occupant(subId)
      Object.assign(values,{material:b?.id,occupied:!!b,state:b?'占用':'空闲'})
    }
  } else {
    const b=[...sim.boxes.values()].find(b=>b.held===id)
    Object.assign(values,{material:b?.id,occupied:!!b,state:b?'已抓取':'空闲',value:b?.id})
    if (subId==='grip') group=sim.grips.get(id)
  }
  if (subId && rig.groups[subId]) {
    group=rig.groups[subId]
    const j=item.model.joints.find(j=>j.id===subId)
    values.state=j.kind==='slide'?'移动副 · mm':'转动副 · °'
    values[subId]=Math.round(values[subId]*100)/100
    // STEP 零位常在远处，使用该刚体自己的几何中心作为引线落点。
    const m=group.children.find(o=>o.isMesh && o.geometry.boundingBox)
    if (m) point=m.localToWorld(m.geometry.boundingBox.getCenter(m.position.clone()))
  }
  return {group,point,values}
}
// 单设备导出携带布局和规则，避免复制设备时沿用原现场点位。
export function itemSigns(item,doc) {
  if (!doc) return
  const {boards,templates}=keepTargets(doc,equipmentTargets([item]))
  if (!boards.length) return
  return {boards:boards.map(b=>({...b,bindings:b.bindings?.filter(v=>!v.plc)})),
    templates:templates.filter(t=>boards.some(b=>b.templateId===t.id))}
}
export function importItemSigns(next,oldItem,newItem,raw) {
  const from=equipmentTargets([oldItem]), to=equipmentTargets([newItem])
  const valid=validateSigns(raw,from)
  const local=itemSigns(oldItem,valid)
  if (!local) return
  const dest=next.signs ??= emptySigns()
  for (const template of local.templates) {
    const id=nextId(dest.templates,'import')
    dest.templates.push({...template,id})
    for (const b of local.boards.filter(b=>b.templateId===template.id)) {
      const index=from.findIndex(t=>t.key===b.target)
      dest.boards.push({...b,id:nextId(dest.boards,'b'),target:to[index].key,templateId:id})
    }
  }
}
