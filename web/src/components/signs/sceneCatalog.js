import { PARTS_CATALOG, VEHICLE_MARK_KINDS } from '../../parts-library/catalog.js'
import { createDefaultMap, createSingleModeLineMap } from '../track-models/trackRegistry.js'
import { SINGLE_MODE_LINE_LAYOUT, SINGLE_MODE_LINE_STATIONS } from '../track-models/singleModeLineLayout.js'
import { resolveFace } from '../track-models/vehicleMounts.js'
import { defaultRackMarkers, rackMarkerError } from '../track-models/pinRackAttachments.js'
import { restoreMounts } from '../payloads/mountSettings.js'
import { createFactory } from '../factory/simulation.js'
import { gate, fork, join, halfLoop } from '../factory/layout.js'
import { markerParts, loadTargets, mechanismTargets, modelFields } from './signRegistry.js'
import { signTargets } from './signModel.js'

// 只枚举场景已有的对象和挂载配置，不创建渲染器，也不启动场景或连接设备。
function mounts(scope, cars, equipment, plugins) {
  if (!cars.length) return []
  const owner = cars[0].partId, key = scope.replace(/^part\./,'parts.')
  let rows
  try {
    const stored = (key.startsWith('parts.') ? localStorage.getItem('rgv.payloads.v2.' + key) : null) ?? localStorage.getItem('rgv.payloads.v1.' + key)
    rows = restoreMounts(JSON.parse(stored),owner,cars.map(c => c.id))
  } catch { return [] }
  return rows.flatMap(row => {
    const id = row.payloadId
    const def = plugins?.find?.(id)
    const model = equipment?.items.find(r => r.model.id === id && r.model.host === owner)?.model
    return loadTargets(row.vehicleId,resolveFace(row),id,def,model?.joints)
  })
}
function car(id, partId) { return { id, partId, kind:VEHICLE_MARK_KINDS[partId] } }
function line(id, label, cars, build) {
  return { id, label, cars, targets(equipment,plugins) {
    const map = signTargets(build(), cars.map(c=>c.id))
    for (const t of map) {
      if (t.moving) Object.assign(t, { partId:cars[0].partId, fields:modelFields(cars[0].partId) })
      if (id==='single' && t.partId==='track-straight') t.partId = 'track-pin-rack'
    }
    const stations = id==='single' ? SINGLE_MODE_LINE_STATIONS.map(s=>({ key:'work:'+s.index,id:s.id,name:s.label,station:s.label,mode:'timed',index:s.index,moving:false })) : []
    return [...map,...mounts(id,cars,equipment,plugins),...stations]
  } }
}
function partScene(part) {
  const { id, name } = part, scope = 'part.'+id
  const cars = Object.hasOwn(VEHICLE_MARK_KINDS,id) ? [{ ...car(id,id), name }] : []
  return { id:scope, label:name, part:true, cars, targets(equipment,plugins) {
    const base = {key:'part:'+id, id, name, partId:id, fields:modelFields(id), moving:false, caption:'单件 · '+name}
    const rows = [base,...mechanismTargets(base),...mounts(scope,cars,equipment,plugins)]
    if (id === 'track-pin-rack') {
      let saved
      try { saved = JSON.parse(localStorage.getItem('rgv.parts.pin-rack.mounts.v1')) } catch { /* 与单件预览一致 */ }
      for (const {kind,id,offset,side} of rackMarkerError(saved) ? defaultRackMarkers() : saved) {
        rows.push({key:'rack:'+JSON.stringify([kind,id]), id, name:id, caption:'附件 · '+id,
          partId:markerParts[kind],fields:modelFields(markerParts[kind]),kind,offset,side,mode:'timed',moving:false})
      }
    }
    return rows
  } }
}
function factoryScene() {
  const sim = createFactory()
  const cars = [...sim.ring.map(c=>car(c.id,'rgv-dual')),...[...sim.lines.flatMap(l=>l.cars),sim.rack].map(c=>car(c.id,'rgv-pin-rack')),car(sim.hoist.id,'rgv-suspended')]
  return { id:'factory', label:'智能物流工厂', cars, targets() {
    const list = []
    function register(id,name,partId,options={}) {
      const base = { key:'factory:'+id,id,name,partId,fields:modelFields(partId),mode:'timed',moving:false,caption:name+' · '+id,...options }
      list.push(base,...mechanismTargets(base))
    }
    for (const [i,line] of ['A','B'].entries()) {
      for (const j of sim.lines[i].busy.keys()) {
        const id = line+'-'+String(j+1).padStart(2,'0')
        register(id,'工位 '+id,'station')
      }
      register(line+'-SW','旋转切轨','track-rotation-'+(i?'left':'right'))
      register(line+'-TR',line+' 线切轨',i?'track-telescopic-transfer':'track-dual-transfer')
      for (const [kind,name] of Object.entries({mark:'Mark',rfid:'RFID',qrcode:'二维码',photoelectric:'光电'})) {
        register(line+'-01-'+kind,line+'-01 '+name,markerParts[kind],{kind})
      }
      for (const side of [-1,1]) {
        for (let j=-6;j<=6;j++) register([line,side,j].join('/'),'直轨','track-pin-rack')
        register(line+(side>0?'东':'西'),'端头切轨','track-end-transfer')
      }
    }
    for (const start of [0,gate+.6,fork+.501,join+.204,halfLoop+gate+.6]) register('ring-'+Math.round(start*1000),'固定轨道','rail')
    register('branch-'+Math.round((.3*Math.PI/2+.1522)*1000),'固定轨道','rail')
    for (const side of [-1,1]) register('Q/'+side,'质检直轨','track-pin-rack')
    register('H-rail','天车轨道','track-straight')
    for (const id of ['H-E','H-W']) register(id,'升降接驳台','dock')
    for (const c of cars) {
      register(c.id,c.kind==='hoist'?'倒吊天车':c.id,c.partId,{moving:true})
      if (c.kind==='dual') register(c.id+'-load',c.id+' 顶升双皮带','payload-lift-dual-belt',{detailId:c.id})
    }
    return list
  } }
}
export function sceneCatalog() {
  const dual = ['RGV-01','RGV-02'].map(id=>car(id,'rgv-dual'))
  const single = Array.from({length:SINGLE_MODE_LINE_LAYOUT.vehicleCount},(_,i)=>car('car-'+String(i+1).padStart(2,'0'),'rgv-pin-rack'))
  return [line('dual','摩擦线 · 双车闭环',dual,createDefaultMap),line('single','齿轮线',single,createSingleModeLineMap),
    factoryScene(),...PARTS_CATALOG.map(partScene)]
}
