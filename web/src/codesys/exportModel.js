import { extendTarget, propertyTarget } from '../twin/propertyModels.js'
import { readDocument } from '../twin/designDocument.js'
import { lineVehicles, vehicleIds, vehiclePart, vehicleIssue } from '../components/track-models/lineConfig.js'
import { planLineRuns } from '../components/track-models/lineRoutes.js'
import { mountFaces } from '../components/track-models/vehicleMounts.js'
import { motionFields, motionRegistry, materialField } from '../motion/registry.js'
import { keepTargets, signTargets } from '../components/signs/signModel.js'
import { loadTargets, retainedMounts } from '../components/signs/signRegistry.js'
import { restoreVehicleMounts, mapVehicles } from '../components/payloads/mountSettings.js'
import { getPayloadDef } from '../components/track-models/payloadRegistry.js'
import { routeInputs } from './routeInputs.js'

const BOARD_TYPES = new Set(['field', 'number', 'lamp', 'bar', 'enum'])
const STATIC_SOURCES = new Set(['name', 'id', 'lineId', 'side', 'host', 'partId'])
const GENERIC_SOURCE_TYPES = Object.freeze({
  name: 'STRING', id: 'STRING', state: 'STRING', zone: 'STRING', load: 'BOOL',
  progress: 'LREAL', length: 'LREAL', offset: 'LREAL', lineId: 'STRING',
  side: 'STRING', host: 'STRING', value: 'LREAL', reading: 'STRING', partId: 'STRING'
})
const DRIVER_TYPES = Object.freeze({ rfid: 'UDINT', anchor: 'STRING', flag: 'BOOL', axis: 'LREAL', number: 'LREAL' })
import { planSigns } from '../components/signs/planSigns.js'
import { readEquipment } from '../equipment/model.js'
import { validateMarks } from '../components/signs/bodyMarks.js'
import { validateSigns } from '../components/signs/signDocument.js'
import { SINGLE_MODE_LINE_LAYOUT, SINGLE_MODE_LINE_STATIONS } from '../components/track-models/singleModeLineLayout.js'
import { buildRouteFromMap, createSingleModeLineMap } from '../components/track-models/trackRegistry.js'
import { equipmentTargets } from '../equipment/signs.js'
import { makePayload } from '../equipment/runtime.mjs'
import { describePlugin, fitsPlugin } from '../components/payloads/pluginHost.js'
import xyzStagePlugin from '../../../deploy/payloads/xyz-stage.payload.js'
import sideLiftPlugin from '../../../deploy/payloads/side-lift.payload.js'
const bundled = [xyzStagePlugin,sideLiftPlugin].map(describePlugin)

const copy = value => JSON.parse(JSON.stringify(value))
const check = (ok, message) => { if (!ok) throw new Error(message) }
const hash = value => {
  let n = 2166136261
  for (const c of String(value)) n = Math.imul(n ^ c.charCodeAt(0), 16777619)
  return (n >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

function legalName(value) {
  const words = String(value).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'value'
  const prefix = /^[A-Za-z_]/.test(words) ? words : 'V_' + words
  return prefix.replace(/_+/g, '_').slice(0, 60)
}

function driverType(field) {
  if (field?.iecType && ['BOOL', 'INT', 'DINT', 'REAL', 'LREAL', 'STRING'].includes(field.iecType)) return field.iecType
  if (field?.type === 'boolean') return 'BOOL'
  if (field?.type === 'number') return 'LREAL'
  const type = DRIVER_TYPES[field?.driver]
  return type || 'STRING'
}

function sourceType(target, source, item) {
  if (source === 'tag' || source === 'currentRfid') return 'UDINT'
  if (item.type === 'lamp') return 'BOOL'
  if (item.type === 'number' || item.type === 'bar') return 'LREAL'
  let field
  try { field = motionFields(target.partId).find(row => row.key === source) } catch { /* generic board field */ }
  if (field) return driverType(field)
  return GENERIC_SOURCE_TYPES[source] || 'STRING'
}

function makeVariableId(targetKey, fieldKey) {
  return `${targetKey}/${fieldKey}`
}

function variableRows(document, plugins, gear) {
  const lines = document.lines
  const cars = vehicleIds(lines)
  const mounts = restoreVehicleMounts(document.payloads, mapVehicles(lines)).map(({ bindings, ...row }) => row)
  const definitions = new Map(), propertyKeys = new Map(), visuals = [], models = []
  const {slots,uses} = gear || {slots:new Map(),uses:new Map()}
  const plans = gear ? [{line:lines[0], items:document.instances, route:gear.route}] :
    planLineRuns(document.instances, lines, document.vehicleLinks)
  const routes = plans.map(p => routeInputs(p, gear?.stations))
  const planByLine = new Map(plans.map(plan => [plan.line.id, plan]))
  const routeByLine = new Map(plans.map(plan => [plan.line.id, plan.route]))
  const devices = document.equipment?.items || []
  const signs = planSigns(document.signs, document.equipment?.signs)
  const attached = new Map()
  const signModules = gear ? document.instances.map(m=>({...m,plateId:'pin-rack'})) : document.instances
  const activeTargets = signTargets(signModules, cars, lines)
  if (gear) activeTargets.push(...gear.stations.map(s=>({...s,station:s.name,mode:'timed',moving:false,caption:s.name})))
  const defs = new Map(), usedPlugins = new Map(), deviceAliases = new Map()
  const installed = new Map([...bundled, ...plugins].map(def => [def.id,def]))
  const payloadFields = new Map()
  for (const row of mounts) {
    if (row.payloadId === 'none') continue
    const face = mountFaces(row.modelId).find(f => f.plateId === row.plateId && f.faceId === row.faceId)
    const load = devices.find(d => d.kind==='load' && d.model.id===row.payloadId)?.model
    let def = installed.get(row.payloadId)
    if (load) {
      def = { ...describePlugin(makePayload(load)), host:load.host }
      def.fields = def.fields.filter(f=>f.key!=='cycleDemo')
      defs.set(load.id,{ id:load.id,name:load.name,host:load.host,fields:def.fields,doc:load })
    } else if (def && !bundled.some(b=>b.id===def.id)) {
      const {id,name,anchor,fields,mechanisms,hostIds}=def
      usedPlugins.set(id, {id,name,anchor,fields,mechanisms,hostIds})
    }
    check(def || getPayloadDef(row.payloadId), row.vehicleId+' 缺少负载模型 '+row.payloadId+'，请安装插件或重新选择负载。')
    check(!def || fitsPlugin(face,def), row.vehicleId+' 的安装面与 '+row.payloadId+' 不匹配。')
    const targets = loadTargets(row.vehicleId, face, row.payloadId, def, load?.joints)
    check(targets.length, row.vehicleId+' 的负载缺少有效安装面。')
    activeTargets.push(...targets)
    const root=targets[0].key
    if (def) payloadFields.set(root, [...def.fields.filter(f=>f.key!=='cargo'), materialField])
    if (load) {
      if (!attached.has(load.id)) attached.set(load.id,[])
      attached.get(load.id).push(root)
    }
  }
  // 设备设计器的牌面和属性跟随装车实例。复制到多辆车时各自独立。
  const deviceRows=[]
  const boardIds=new Set(signs.boards.map(b=>b.id))
  const templateBoards = signs.boards
  const mappedBoards = new Map()
  for (const item of devices) {
    const {model,kind} = item
    const group = equipmentTargets([item])
    const mountsForDevice=attached.get(model.id) || []
    if (!mountsForDevice.length) {
      if (kind==='load' && !signs.boards.some(b=>group.some(t=>t.key===b.target)) &&
        !document.motion?.properties?.instances.some(t=>t.id===group[0].key)) continue
      deviceRows.push(item)
      activeTargets.push(...group)
      continue
    }
    for (const root of mountsForDevice) {
      deviceAliases.set(root,group[0])
      for (const t of group) {
        const key = t.owner ? 'sub:'+JSON.stringify([root,t.subId]) : root
        if (!activeTargets.some(target=>target.key===key)) {
          activeTargets.push({...t,key,owner:root,mountedOn:root})
        }
        if (!mappedBoards.has(t.key)) mappedBoards.set(t.key,[])
        mappedBoards.get(t.key).push(key)
      }
    }
  }
  signs.boards = templateBoards.flatMap(board => {
    const keys=mappedBoards.get(board.target)
    if (!keys) return [board]
    return keys.map((target,i)=>{
      let id=board.id
      if (i) {
        id='mounted-'+hash(JSON.stringify([board.id,target]))
        while(boardIds.has(id)) id+='x'
        boardIds.add(id)
      }
      return {...board,id,target}
    })
  })
  const targets = activeTargets
  const targetsByKey = new Map(targets.map(target => [target.key, target]))
  const exportWarnings = plans.filter(p=>!p.route || p.state==='局部闭环').map(p=>
    p.line.name+'：'+p.state+'。'+(p.route?'车辆只沿已连通的闭环移动。':'该线仅显示轨道，请检查端口和轨长。'))
  const instances = document.motion?.properties?.instances || []
  for (const target of activeTargets) {
    // 专用演示只复用实际装载的机构，不能因车号相同而带入当前地图的车型和属性。
    if (gear && !target.payloadId) continue
    const owner = propertyTarget(target)
    if (!owner) continue
    const owners=gear ? [] : [owner]
    if (deviceAliases.has(target.key)) owners.push(propertyTarget(deviceAliases.get(target.key)))
    const fields=[]
    for (const obj of owners) {
      const ref=JSON.stringify([obj.id,obj.partId])
      if (!propertyKeys.has(ref)) propertyKeys.set(ref,[])
      propertyKeys.get(ref).push(target.key)
      const instance=instances.find(r=>r.id===obj.id && r.partId===obj.partId)
      const extras=extendTarget(document.motion,{...obj,fields:[]}).fields
      for (const f of extras) {
        const previous=fields.find(row=>row.key===f.key)
        if (previous) {
          check(!f.custom || ['iecType','unit','initial','min','max','label'].every(k=>previous[k]===f[k]),
            target.name+' 的设备属性与负载属性冲突，请核对 '+f.key)
          continue
        }
        fields.push({...f,scope:!f.custom?'通用属性':instance?.fields.some(row=>'custom_'+row.key===f.key)?'非标定制属性':'型号属性',
          modelName:instance?.name || target.name})
      }
      if (instance?.visual) {
        const {model,axes}=instance.visual
        const data=JSON.stringify(model)
        let index=models.findIndex(m=>m.id===model.id && JSON.stringify(m)===data)
        if (index<0) index=models.push(model)-1
        visuals.push({target:target.key,index,axes,name:instance.name || model.name})
      }
    }
    definitions.set(target.key,fields)
  }

  function routeOrigin(route) {
    if (!route) return null
    if (route.origin) return { x: route.origin.x, y: route.origin.y || 0, z: route.origin.z }
    const first = route.segments?.find(segment => segment.kind !== 'jump')
    return first ? { x: first.x0, y: first.y0 || 0, z: first.z0 } : null
  }
  function routeHeading(route) {
    if (!route) return null
    if (Number.isFinite(route.heading)) return route.heading
    const first = route.segments?.find(segment => segment.kind !== 'jump')
    return first ? Math.atan2(first.dx, first.dz) : null
  }

  function add(id, label, iecType, unit, description, use = '3D 动画', required = false) {
    const previous = slots.get(id)
    if (previous) {
      check(previous.iecType === iecType, `语义字段 ${id} 被声明为互相冲突的类型 ${previous.iecType} / ${iecType}。`)
      if (unit && previous.unit && unit !== previous.unit) throw new Error(`语义字段 ${id} 的单位不一致。`)
      if (unit && !previous.unit) previous.unit = unit
      if (!previous.description && description) previous.description = description
      previous.required ||= required
    } else {
      slots.set(id, { id, label, iecType, unit: unit || '', description: description || '', required })
    }
    const list = uses.get(id) || new Set()
    list.add(use)
    uses.set(id, list)
    return id
  }

  // 每个可映射属性按实体只声明一次。子机构与信息牌共享宿主的运动槽位。
  for (const target of targets) {
    if (target.owner || (gear && !target.payloadId)) continue
    for (const f of definitions.get(target.key) || []) {
      const {scope,group,initial,min,max,modelName}=f
      const id=add(makeVariableId(target.key,f.key), f.label, f.iecType, f.unit, target.name+' · '+f.label, scope)
      Object.assign(slots.get(id), {scope,group,initial,min,max,modelName,fieldKey:f.custom?f.key.slice(7):f.key})
    }
    let fields = payloadFields.get(target.key) || []
    if (target.equipmentId) {
      const item=devices.find(row=>row.model.id===target.equipmentId)
      fields=Object.entries(target.fields).map(([key,label])=>{
        const j=item.model.joints.find(j=>j.id===key)
        return {key,label,unit:j ? (j.kind==='slide'?'mm':'°') : ({speed:'mm/s',mass:'kg'}[key] || ''),
          iecType:({station:'STRING',count:'DINT',slot:'STRING',held:'STRING'})[key] || 'LREAL'}
      })
    } else if (Object.hasOwn(motionRegistry,target.partId)) fields=motionFields(target.partId)
    for (const field of fields) {
      if (field.driver === 'anchor') continue
      const key = target.moving && field.key === 'tag' ? 'currentRfid' : field.key
      const id=add(makeVariableId(target.key,key), field.label, driverType(field), field.unit, target.name+' · '+field.label)
      const joint=defs.get(target.payloadId)?.doc.joints.find(j=>j.id===key)
      Object.assign(slots.get(id),{ scope:'型号属性',fieldKey:key,modelName:target.name,...(joint && {min:joint.lo,max:joint.hi}) })
    }
    if (target.key.startsWith('module:') && fields.some(field => field.driver === 'axis' || field.key === 'roll')) {
      add(makeVariableId(target.key, 'animationProgress'), '动画行程比例', 'LREAL', '0..1',
        target.name+' 的前端归一化运动位置，0 为原位，1 为目标位。')
    }
  }

  // Position is the renderer's stable motion input. Current RFID remains a separate
  // semantic field for station/status boards and can also be used by the PLC project.
  if (!gear) for (const line of lines) for (const car of lineVehicles(line)) {
    const issue = vehicleIssue(car,line.plateId,document.vehicleLinks)
    check(!issue, car.id+' 无法运行，'+issue)
    const id = 'vehicle:'+car.id
    add(makeVariableId(id, 'routePositionMm'), '路线位置', 'LREAL', 'mm', `${car.id} 沿所属线路的累计里程；零点和方向见导出说明。`,
      '3D 动画', routeByLine.get(line.id) != null)
    add(makeVariableId(id, 'speedMmPerSec'), '运行速度', 'LREAL', 'mm/s', `${car.id} 运行速度，正负号表示线路方向。`)
    if (vehiclePart(car, line.plateId).id === 'rgv-dual') {
      add(makeVariableId(id, 'cargo'), '车载物料', 'BOOL', '', `${car.id} 是否显示车载货物；PLC 为 true 时显示。`)
    }
  }

  // Keep the configured motion shape and ranges, but never copy device IDs,
  // protocol IDs, point names, bit addresses, or credentials into the export.
  const motion = []
  for (const [rawKey, binding] of Object.entries(document.motion?.bindings || {})) {
    const [target,partId,fieldKey] = JSON.parse(rawKey)
    for (const key of propertyKeys.get(JSON.stringify([target,partId])) || []) {
      const slotId = makeVariableId(key, fieldKey === 'tag' && key.startsWith('vehicle:') ? 'currentRfid' : fieldKey)
      if (!slots.has(slotId)) continue
      uses.get(slotId).add('运行属性')
      const config = { slotId, target:key, fieldKey, mode: binding.mode }
      for (const k of ['min','max','outSec','backSec']) if (Number.isFinite(binding[k])) config[k] = binding[k]
      motion.push(config)
    }
  }
  const templates = new Map(signs.templates.map(template => [template.id, template]))
  const boards = signs.boards.filter(board => {
    const template = templates.get(board.templateId)
    const target = targetsByKey.get(board.target)
    if (!template || !target) { exportWarnings.push(`信息板 ${board.id} 引用的模板或对象不存在，已跳过。`); return false }
    return true
  }).map(board => {
    const template = templates.get(board.templateId)
    const target = targetsByKey.get(board.target)
    const boundByItem = new Map((board.bindings || []).map(binding => [binding.id, binding]))
    const items = template.items.map(item => {
      if (!BOARD_TYPES.has(item.type)) return { ...copy(item), variableId: null }
      const binding = boundByItem.get(item.id)
      const source = binding?.source || item.source
      const slot = binding?.plc || (item.slot && !binding)
      const joint = target.owner && source==='value' && target.field && slots.has(makeVariableId(target.owner,target.field))
      const fieldKey = joint ? target.field : target.moving && source === 'tag' ? 'currentRfid' : source
      const key = !slot && target.owner && slots.has(makeVariableId(target.owner,fieldKey)) ? target.owner : board.target
      const variableKey = binding?.plc ? makeVariableId(board.target, 'slot_'+hash(JSON.stringify(binding.plc)))
        : slot ? makeVariableId(board.target, 'slot_'+hash(JSON.stringify([template.id,item.id])))
        : makeVariableId(key,fieldKey)
      const existing = slots.get(variableKey)
      check(slot || !source.startsWith('custom_') || existing, target.name+' 信息板 '+board.id+' 引用了已删除属性 '+source+'，请重新绑定。')
      const variableId = slot || !STATIC_SOURCES.has(source)
        ? add(variableKey, item.text || target.fields?.[source] || source,
          existing?.iecType || (binding?.plc?.bit!=null ? 'BOOL' : sourceType(target, slot?'':source, item)),
          existing ? existing.unit : binding?.unit ?? item.unit,
          (target.caption || target.name)+' · '+(item.text || source), '信息板 '+board.id)
        : null
      return {
        ...copy(item), variableId,
        // Display configuration is retained; concrete PLC references are intentionally omitted.
        binding: binding ? { ...(binding.source ? { source: binding.source } : {}),
          ...(binding.unit !== undefined ? { unit: binding.unit } : {}),
          ...(binding.decimals !== undefined ? { decimals: binding.decimals } : {}) } : null
      }
    })
    return { id: board.id, target: board.target, mode: board.mode, enabled: board.enabled,
      seconds: board.seconds, x: board.x, y: board.y, popup: board.popup, ...(board.distanceMm ? { distanceMm: board.distanceMm } : {}),
      targetName: target.name, targetValues: { name: target.name, id: target.id, lineId: target.lineId,
        side: target.side, host: target.host, partId: target.partId },
      template: { id: template.id, name: template.name, width: template.width, height: template.height,
        background: template.background, opacity: template.opacity, items } }
  })

  const rows = [...slots.values()].map(row => ({ ...row, baseName: legalName(row.id) }))
  const baseCounts = new Map()
  for (const row of rows) baseCounts.set(row.baseName.toLowerCase(), (baseCounts.get(row.baseName.toLowerCase()) || 0) + 1)
  const usedNames=new Set()
  const namedRows = rows.map(({ baseName, ...row }) => {
    let variableName = baseCounts.get(baseName.toLowerCase()) > 1
      ? `${baseName.slice(0, 50).replace(/_+$/,'')}_${hash(row.id)}`
      : baseName
    for (let i=1;usedNames.has(variableName.toLowerCase());i++) variableName=baseName.slice(0,48)+'_'+hash(row.id+'#'+i)
    usedNames.add(variableName.toLowerCase())
    return { ...row, variableName, callback: 'set_' + variableName,
      direction: 'PLC → WebVisu（只读）', required: !!row.required,
      usedBy: [...(uses.get(row.id) || [])].sort().join('；'),
      defaultValue: row.defaultValue ?? (row.iecType === 'BOOL' ? 'FALSE' : row.iecType === 'STRING' ? '' : '0.0') }
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'))

  const vehicleRows = gear?.vehicleRows || lines.flatMap(line => lineVehicles(line).map(car => ({
    id: car.id, lineId: line.id, lineName: line.name, plateId: line.plateId,
    partId: vehiclePart(car, line.plateId).id,
    routeKind: routeByLine.get(line.id)?.rack ? 'straight-shuttle' : routeByLine.get(line.id) ? 'closed-loop' : null,
    routeLengthMm: routeByLine.get(line.id)?.length ?? null,
    routeOrigin: routeOrigin(routeByLine.get(line.id)),
    routeHeadingRad: routeHeading(routeByLine.get(line.id)),
    routeState: planByLine.get(line.id)?.state || '未知'
  })))

  return { variables: namedRows, boards, motion, routes, vehicles: vehicleRows, targets, mounts, defs:[...defs.values()], plugins:[...usedPlugins.values()], visuals, models, deviceRows, exportWarnings }
}

// 每次打包使用四段数字。毫秒分段均在 16 位范围，避免同日反复安装命中旧控件。
let previousVersionTime = 0
export function nextControlVersion() {
  const now = previousVersionTime = Math.max(Date.now(),previousVersionTime+1)
  return [1,Math.floor(now / 86400000),Math.floor(now % 86400000 / 2000),now % 2000].join('.')
}

export function createWebVisuExport({ name = 'RGV WebVisu', document: rawDocument, plugins = [], version }) {
  check(rawDocument && typeof rawDocument === 'object', '没有可导出的方案数据。')
  const document = readDocument(rawDocument)
  // readDocument 已复制线路。离线控件只接收语义槽位，不能携带采集项目中的设备键。
  for (const line of document.lines) for (const car of lineVehicles(line)) delete car.liveSource
  return assembleExport(document,name,version,plugins)
}

function assembleExport(document,name,version,plugins,gear) {
  const generated = variableRows(document,plugins,gear)
  const boardReferences = generated.boards.flatMap(board => board.template.items
    .filter(item => item.variableId).map(item => ({ boardId: board.id, target: board.target,
      itemId: item.id, variableId: item.variableId })))
  const scene = {
    map: { modules: copy(document.instances), lines: copy(document.lines),
      ...(document.vehicleLinks ? { vehicleLinks: copy(document.vehicleLinks) } : {}) },
    ...(gear && {gearLine:gear.layout}),
    routes: generated.routes,
    vehicles: generated.vehicles,
    payloads: { selected:Object.fromEntries(generated.mounts.map(m=>[m.vehicleId,m.payloadId])), mounts:generated.mounts, defs:generated.defs, plugins:generated.plugins },
    visuals: generated.visuals, models: generated.models, equipment:generated.deviceRows,
    targets: copy(generated.targets),
    bodyMarks: document.signs.bodyMarks ? copy(document.signs.bodyMarks) : null,
    boards: generated.boards,
    motion: generated.motion,
    boardReferences
  }
  return { format: 'rgv-webvisu-export', version: 1, controlVersion: version || nextControlVersion(), name: String(name).slice(0, 80),
    coordinates: { unit: 'mm', x: 'east', y: 'up', z: 'south', heading: 'radians about +Y' },
    scene, warnings:generated.exportWarnings, variables: generated.variables }
}



// 专用齿轮线仅沿用已确认的演示布局，不改变通用地图的板型适配规则。
export function gearLineMap() {
  const vehicles=Array.from({length:SINGLE_MODE_LINE_LAYOUT.vehicleCount},(_,i)=>({
    id:'RGV-'+String(i+1).padStart(2,'0'),partId:'rgv-pin-rack',driveType:'pin-rack'
  }))
  return {lines:[{id:'L01',name:'齿轮线 · 双直轨往返',plateId:'pin-rack',vehicles}],
    modules:createSingleModeLineMap().map(m=>({...m,lineId:'L01',gearLine:true}))}
}

export function createGearLineExport({ name = '齿轮线 11 车 · 双直轨往返', version, selected={}, equipment, motion, plugins=[], signs, bodyMarks } = {}) {
  const layout = SINGLE_MODE_LINE_LAYOUT
  const {modules,lines}=gearLineMap()
  const vehicles=vehicleIds(lines)
  const route=buildRouteFromMap(modules)
  check(route && route.jumps.length===2,'齿轮线演示路线不完整')
  const stations = SINGLE_MODE_LINE_STATIONS.map(s => ({ key: 'work:' + s.index, id: s.id, index: s.index, name: s.label, x: s.x, z: s.z, routeS: s.routeS }))
  const slots = new Map(), uses = new Map()
  function add(id, label, iecType, unit, description, use, required = false, defaultValue) {
    const prev = slots.get(id)
    if (prev) {
      check(prev.iecType === iecType, '字段类型冲突：' + id)
      if (unit && prev.unit && unit !== prev.unit) throw new Error('单位冲突：' + id)
      prev.required ||= required
    } else slots.set(id, { id, label, iecType, unit: unit || '', description: description || '', required, defaultValue })
    const list = uses.get(id) || new Set(); list.add(use); uses.set(id, list)
    return id
  }
  const vehicleRows = vehicles.map((id, i) => {
    add('vehicle:' + id + '/routePositionMm', '路线里程', 'LREAL', 'mm', id + ' 沿闭环路线的累计里程（0..' + route.length + ' mm）', '3D 动画', true, '0.0')
    add('vehicle:' + id + '/currentRfid', '当前 RFID', 'UDINT', '', id + ' 当前读到的 32 位 RFID 卡号（十进制，内部按 8 位十六进制显示）', '3D 动画', false, '0')
    add('vehicle:' + id + '/state', '运行状态', 'STRING', '', id + ' 状态文字（沿轨行驶 / 载车横移中 / 排队让行）', '3D 动画', false, '')
    add('vehicle:' + id + '/progress', '环线进度', 'LREAL', '%', id + ' 环线进度 0..100', '3D 动画', false, '0.0')
    add('vehicle:' + id + '/cargo', '载货', 'BOOL', '', id + ' 是否显示货件', '3D 动画', false, 'FALSE')
    return { id, lineId: 'L01', lineName: layout.name || '齿轮线 · 双直轨往返', plateId: 'pin-rack', partId: 'rgv-pin-rack',
      routeKind: 'gear-line', routeLengthMm: route.length, routeOrigin: { x: layout.longRailStartX, y: 0, z: layout.upperRailZ }, routeHeadingRad: Math.PI / 2, routeState: '闭环' }
  })
  for (const m of modules) {
    add('module:' + m.id + '/animationProgress', '切轨横移进度', 'LREAL', '0..1', (m.name || m.id) + ' 横移进度 0=1号位,1=2号位', '3D 动画', false, '0.0')
    add('module:' + m.id + '/position', '切轨横移位置', 'LREAL', 'mm', (m.name || m.id) + ' 横移位置 0..' + layout.gaugeMm + ' mm', '3D 动画', false, '0.0')
    add('module:' + m.id + '/state', '切轨状态', 'STRING', '', (m.name || m.id) + ' 横移状态文字', '3D 动画', false, '')
  }
  for (const s of stations) {
    add(s.key + '/state', '工位状态', 'STRING', '', s.name + ' 状态（待命 / 呼叫中 / 已响应）', '信息板 工位', false, '')
    add(s.key + '/value', '工位位置', 'LREAL', 'mm', s.name + ' X 坐标', '信息板 工位', false, '0.0')
  }
  const carItems = [
    { id: 'c1', type: 'field', x: 12, y: 8, w: 200, h: 22, text: '', source: 'name', color: '#81caff', font: 16, bold: true, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 'c2', type: 'line', x: 12, y: 32, w: 196, h: 3, text: '', source: 'name', color: '#496078', font: 12, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 'c3', type: 'text', x: 12, y: 38, w: 44, h: 22, text: '状态', source: 'name', color: '#aec1da', font: 13, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 'c4', type: 'field', x: 58, y: 38, w: 150, h: 22, text: '', source: 'state', color: '#f1f6ff', font: 13, bold: false, align: 'right', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 'c5', type: 'text', x: 12, y: 64, w: 44, h: 22, text: '里程', source: 'name', color: '#aec1da', font: 13, bold: false, align: 'left', unit: 'mm', decimals: 0, choices: '', max: 100 },
    { id: 'c6', type: 'number', x: 58, y: 64, w: 150, h: 22, text: '', source: 'routePositionMm', color: '#f1f6ff', font: 13, bold: false, align: 'right', unit: ' mm', decimals: 0, choices: '', max: 100 },
    { id: 'c7', type: 'text', x: 12, y: 86, w: 44, h: 22, text: '卡号', source: 'name', color: '#aec1da', font: 13, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 'c8', type: 'field', x: 58, y: 86, w: 150, h: 22, text: '', source: 'currentRfid', color: '#7dd3fc', font: 13, bold: true, align: 'right', unit: '', decimals: 0, choices: '', max: 100 }
  ]
  const stationItems = [
    { id: 's1', type: 'field', x: 12, y: 8, w: 180, h: 22, text: '', source: 'name', color: '#34d399', font: 15, bold: true, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 's2', type: 'line', x: 12, y: 32, w: 176, h: 3, text: '', source: 'name', color: '#496078', font: 12, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 's3', type: 'text', x: 12, y: 38, w: 44, h: 22, text: '状态', source: 'name', color: '#aec1da', font: 13, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 's4', type: 'field', x: 58, y: 38, w: 130, h: 22, text: '', source: 'state', color: '#f1f6ff', font: 13, bold: true, align: 'right', unit: '', decimals: 0, choices: '', max: 100 }
  ]
  const transferItems = [
    { id: 't1', type: 'field', x: 12, y: 8, w: 170, h: 22, text: '', source: 'name', color: '#f59e0b', font: 15, bold: true, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 't2', type: 'line', x: 12, y: 32, w: 166, h: 3, text: '', source: 'name', color: '#496078', font: 12, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 't3', type: 'text', x: 12, y: 38, w: 52, h: 22, text: '状态', source: 'name', color: '#aec1da', font: 13, bold: false, align: 'left', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 't4', type: 'field', x: 66, y: 38, w: 118, h: 22, text: '', source: 'state', color: '#f1f6ff', font: 13, bold: false, align: 'right', unit: '', decimals: 0, choices: '', max: 100 },
    { id: 't5', type: 'field', x: 66, y: 66, w: 118, h: 22, text: '', source: 'animationProgress', color: '#7dd3fc', font: 13, bold: false, align: 'right', unit: '', decimals: 2, choices: '', max: 1 }
  ]
  const templates = [
    { id: 'car', name: '小车运行', width: 224, height: 116, background: '#122238', opacity: 95, items: carItems },
    { id: 'station', name: '工位状态', width: 200, height: 70, background: '#0f2a24', opacity: 95, items: stationItems },
    { id: 'transfer', name: '切轨状态', width: 194, height: 86, background: '#2a1d0a', opacity: 95, items: transferItems }
  ]
  const boards = []
  vehicles.forEach((id, i) => boards.push({ id: 'car-' + id, target: 'vehicle:' + id, templateId: 'car', enabled: true, mode: 'timed', seconds: 30, x: 0, y: 0 }))
  stations.forEach(s => boards.push({ id: 'station-' + s.id, target: s.key, templateId: 'station', enabled: true, mode: 'timed', seconds: 30, x: 0, y: 0 }))
  for (const m of modules.filter(m => m.moduleId === 'end-transfer')) boards.push({ id: 'transfer-' + m.id, target: 'module:' + m.id, templateId: 'transfer', enabled: true, mode: 'always', x: 0, y: 0 })
  const wanted=new Set(vehicles.map(id=>selected[id]))
  const items=equipment?.items.filter(i=>i.kind==='load' && wanted.has(i.model.id)) || []
  const attached=items.length ? readEquipment({ version:1,mode:'rule',items,
    ...(equipment.signs && {signs:keepTargets(equipment.signs,equipmentTargets(items))}) }) : undefined
  const source={lines,instances:modules,payloads:{selected},equipment:attached,motion,
    signs:{templates,boards}}
  if (signs?.boards?.length) {
    const custom=validateSigns(signs,[...signTargets(modules,vehicles,lines),...stations,
      ...retainedMounts(signs.boards,lines,vehicles)])
    const keys=new Set(custom.boards.map(b=>b.target))
    source.signs=planSigns({templates,boards:boards.filter(b=>!keys.has(b.target))},custom)
  }
  if (bodyMarks) source.signs.bodyMarks=validateMarks(bodyMarks,vehicles.map(id=>({id,kind:'gear'})))
  return assembleExport(source,name,version,plugins,{slots,uses,vehicleRows,stations,route,
    layout:{routeLengthMm:route.length,gaugeMm:layout.gaugeMm,pitch:layout.gaugeMm,
      transferLengthMm:layout.transferLengthMm,vehicleLengthMm:layout.vehicleLengthMm,stations,
      transfers:route.jumps.map(j=>({id:modules[j.instanceIndex].id,routePositionMm:j.s}))}})
}
