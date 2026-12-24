import { extendTarget, propertyTarget } from '../twin/propertyModels.js'
import { readDocument } from '../twin/designDocument.js'
import { lineVehicles, vehicleIds, vehiclePart } from '../components/track-models/lineConfig.js'
import { planLineRuns } from '../components/track-models/lineRoutes.js'
import { mountFaces } from '../components/track-models/vehicleMounts.js'
import { motionFields } from '../motion/registry.js'
import { signTargets } from '../components/signs/signModel.js'
import { loadTargets, retainedMounts } from '../components/signs/signRegistry.js'
import { restoreVehicleMounts, mapVehicles } from '../components/payloads/mountSettings.js'
import { getPayloadDef } from '../components/track-models/payloadRegistry.js'

const BOARD_TYPES = new Set(['field', 'number', 'lamp', 'bar', 'enum'])
const STATIC_SOURCES = new Set(['name', 'id', 'lineId', 'side', 'host', 'partId'])
const GENERIC_SOURCE_TYPES = Object.freeze({
  name: 'STRING', id: 'STRING', state: 'STRING', zone: 'STRING', load: 'BOOL',
  progress: 'LREAL', length: 'LREAL', offset: 'LREAL', lineId: 'STRING',
  side: 'STRING', host: 'STRING', value: 'LREAL', reading: 'STRING', partId: 'STRING'
})
const DRIVER_TYPES = Object.freeze({ rfid: 'UDINT', anchor: 'STRING', flag: 'BOOL', axis: 'LREAL', number: 'LREAL' })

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
  check(type, `字段 ${field?.key || '未知'} 的变量类型尚未定义（${field?.driver || '无驱动类型'}）。`)
  return type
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

function variableRows(document) {
  const lines = document.lines
  const cars = vehicleIds(lines)
  const mounts = restoreVehicleMounts(document.payloads, mapVehicles(lines)).map(({ bindings, ...row }) => row)
  const activeTargets = signTargets(document.instances, cars, lines)
  for (const row of mounts) {
    if (row.payloadId === 'none') continue
    check(getPayloadDef(row.payloadId), `负载 ${row.payloadId} 尚无自包含导出资源，请先补齐此负载的离线导出支持。`)
    const face = mountFaces(row.modelId).find(f => f.plateId === row.plateId && f.faceId === row.faceId)
    activeTargets.push(...loadTargets(row.vehicleId, face, row.payloadId, null))
  }
  const keys = new Set(activeTargets.map(t => t.key))
  const targets = [...activeTargets, ...retainedMounts(document.signs.boards, lines, cars)
    .filter(t => !keys.has(t.key)).map(t => ({ ...t, dormant: true }))]
  const targetsByKey = new Map(targets.map(target => [target.key, target]))
  const definitions = new Map(), propertyKeys = new Map()
  for (const target of activeTargets) {
    const owner = propertyTarget(target)
    if (!owner) continue
    propertyKeys.set(JSON.stringify([owner.id,owner.partId]),target.key)
    definitions.set(target.key,extendTarget(document.motion,{...owner,fields:[]}).fields)
  }
  const slots = new Map()
  const uses = new Map()
  const plans = planLineRuns(document.instances, lines, document.vehicleLinks)
  const planByLine = new Map(plans.map(plan => [plan.line.id, plan]))
  const routeByLine = new Map(plans.map(plan => [plan.line.id, plan.route]))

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

  // Include motion-affecting fields for entities in the exported project (skip static map install IDs).
  for (const target of targets) {
    if (target.dormant) continue
    for (const f of definitions.get(target.key) || []) {
      if (f.custom) add(makeVariableId(target.key,f.key), f.label, f.iecType, f.unit, target.name+' · '+f.label, '扩展属性')
    }
    let fields
    try { fields = motionFields(target.partId) } catch { fields = [] }
    for (const field of fields) {
      if (field.driver === 'anchor') continue
      const key = target.moving && field.key === 'tag' ? 'currentRfid' : field.key
      add(makeVariableId(target.key, key), field.label, driverType(field), field.unit, `${target.name} · ${field.label}`)
    }
    if (target.key.startsWith('module:') && fields.some(field => field.driver === 'axis' || field.key === 'roll')) {
      add(makeVariableId(target.key, 'animationProgress'), '动画行程比例', 'LREAL', '0..1',
        `${target.name} 的前端归一化运动位置；0 为原位，1 为目标位。`)
    }
  }

  // Position is the renderer's stable motion input. Current RFID remains a separate
  // semantic field for station/status boards and can also be used by the PLC project.
  for (const line of lines) for (const car of lineVehicles(line)) {
    const id = `vehicle:${car.id}`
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
    let tuple
    try { tuple = JSON.parse(rawKey) } catch { throw new Error('运行属性引用无法解析，暂不能导出。') }
    check(Array.isArray(tuple) && tuple.length === 3, '运行属性引用格式无效。')
    const [target, partId, fieldKey] = tuple
    const mapped = propertyKeys.get(JSON.stringify([target,partId]))
    const targetInfo = targetsByKey.get(mapped || target)
    const declared = extendTarget(document.motion,{id:target,partId,fields:[]}).fields.find(f=>f.key===fieldKey)
    if (declared && !mapped && !target.startsWith('equipment:')) continue
    const field = declared || motionFields(partId).find(row => row.key === fieldKey)
    check(field, `运行属性 ${target}/${fieldKey} 未在部件目录中声明。`)
    if (declared) {
      add(makeVariableId(mapped || target,fieldKey), field.label, field.iecType, field.unit, target+' · '+field.label, '运行属性')
      continue
    }
    const slotId = makeVariableId(target, fieldKey === 'tag' && target.startsWith('vehicle:') ? 'currentRfid' : fieldKey)
    const config = { slotId, target, fieldKey, mode: binding.mode }
    for (const key of ['min', 'max', 'outSec', 'backSec']) if (Number.isFinite(binding[key])) config[key] = binding[key]
    motion.push(config)
    add(slotId, targetInfo?.name ? `${targetInfo.name} · ${field.label}` : field.label,
      driverType(field), field.unit, `${target} · ${field.label}`, '运行属性')
  }

  const templates = new Map(document.signs.templates.map(template => [template.id, template]))
  const boards = document.signs.boards.map(board => {
    const template = templates.get(board.templateId)
    const target = targetsByKey.get(board.target)
    check(template && target, `信息板 ${board.id} 的模板或对象不存在。`)
    const boundByItem = new Map((board.bindings || []).map(binding => [binding.id, binding]))
    const items = template.items.map(item => {
      if (!BOARD_TYPES.has(item.type)) return { ...copy(item), variableId: null }
      const binding = boundByItem.get(item.id)
      const source = binding?.source || item.source
      const mustExport = !!(item.slot || binding || !STATIC_SOURCES.has(source))
      // 不同自定义绑定不能因模板默认 source 相同而合并。同一来源仍共享中性槽位。
      const fieldKey = target.moving && source === 'tag' ? 'currentRfid' : source
      const variableKey = binding?.plc ? makeVariableId(board.target, `slot_${hash(JSON.stringify(binding.plc))}`)
        : item.slot && !binding ? `${board.target}/slot_${template.id}_${item.id}`
        : makeVariableId(board.target, fieldKey)
      const declared = !binding?.plc && (!item.slot || binding) && definitions.get(board.target)?.find(f=>f.key===source)
      const staleCustom = !binding?.plc && source?.startsWith('custom_') && !declared && (!item.slot || binding)
      const variableId = mustExport && !staleCustom
        ? add(variableKey, item.text || target.fields?.[source] || source,
          declared?.iecType || sourceType(target, source, item), declared ? declared.unit : binding?.unit ?? item.unit,
          `${target.caption || target.name} · ${item.text || source}`, `信息板 ${board.id}`)
        : null
      return {
        ...copy(item), variableId, ...(staleCustom ? { source: 'name', variableId: null } : {}),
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
  for (const row of rows) baseCounts.set(row.baseName, (baseCounts.get(row.baseName) || 0) + 1)
  const namedRows = rows.map(({ baseName, ...row }) => {
    const variableName = baseCounts.get(baseName) > 1
      ? `${baseName.slice(0, 50)}_${hash(row.id)}`
      : baseName
    return { ...row, variableName, callback: 'set_' + variableName,
      direction: 'PLC → WebVisu（只读）', required: !!row.required,
      usedBy: [...(uses.get(row.id) || [])].sort().join('；'),
      defaultValue: row.iecType === 'BOOL' ? 'FALSE' : row.iecType === 'STRING' ? '' : '0.0' }
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'))

  const vehicleRows = lines.flatMap(line => lineVehicles(line).map(car => ({
    id: car.id, lineId: line.id, lineName: line.name, plateId: line.plateId,
    partId: vehiclePart(car, line.plateId).id,
    routeKind: routeByLine.get(line.id)?.rack ? 'straight-shuttle' : routeByLine.get(line.id) ? 'closed-loop' : null,
    routeLengthMm: routeByLine.get(line.id)?.length ?? null,
    routeOrigin: routeOrigin(routeByLine.get(line.id)),
    routeHeadingRad: routeHeading(routeByLine.get(line.id)),
    routeState: planByLine.get(line.id)?.state || '未知'
  })))

  return { variables: namedRows, boards, motion, vehicles: vehicleRows, targets, mounts }
}

export function nextControlVersion() {
  // CODESYS treats (company, name, version) as the install key and does not overwrite an existing version.
  // Use year/month/day-revision so each export installs cleanly; callers may override via options.version.
  const now = new Date()
  const y = String(now.getFullYear()).slice(-2)
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `1.${y}${m}${d}.0`
}

export function createWebVisuExport({ name = 'RGV WebVisu', document: rawDocument, version }) {
  check(rawDocument && typeof rawDocument === 'object', '没有可导出的方案数据。')
  const document = readDocument(rawDocument)
  // readDocument 已复制线路。离线控件只接收语义槽位，不能携带采集项目中的设备键。
  for (const line of document.lines) for (const car of lineVehicles(line)) delete car.liveSource
  const generated = variableRows(document)
  const boardReferences = generated.boards.flatMap(board => board.template.items
    .filter(item => item.variableId).map(item => ({ boardId: board.id, target: board.target,
      itemId: item.id, variableId: item.variableId })))
  const scene = {
    map: { modules: copy(document.instances), lines: copy(document.lines),
      ...(document.vehicleLinks ? { vehicleLinks: copy(document.vehicleLinks) } : {}) },
    vehicles: generated.vehicles,
    payloads: { selected: copy(document.payloads.selected || {}), mounts: generated.mounts },
    targets: copy(generated.targets),
    bodyMarks: document.signs.bodyMarks ? copy(document.signs.bodyMarks) : null,
    boards: generated.boards,
    motion: generated.motion,
    boardReferences
  }
  return { format: 'rgv-webvisu-export', version: 1, controlVersion: version || nextControlVersion(), name: String(name).slice(0, 80),
    coordinates: { unit: 'mm', x: 'east', y: 'up', z: 'south', heading: 'radians about +Y' },
    scene, variables: generated.variables }
}



// 11 辆齿轮车 · 双直轨往返（内置单模线）的离线导出。
// 该方案来自 SingleModeLineView 的固定布局：两段长轨 + 两端端头切轨，10 个工位，11 辆车。
import { SINGLE_MODE_LINE_LAYOUT, SINGLE_MODE_LINE_STATIONS } from '../components/track-models/singleModeLineLayout.js'
import { createSingleModeLineMap } from '../components/track-models/trackRegistry.js'

export function createGearLineExport({ name = '齿轮线 11 车 · 双直轨往返', version } = {}) {
  const layout = SINGLE_MODE_LINE_LAYOUT
  const vehicles = Array.from({ length: layout.vehicleCount }, (_, i) => 'RGV-' + String(i + 1).padStart(2, '0'))
  const modules = createSingleModeLineMap().map(m => ({ ...m, lineId: 'L01', gearLine: true }))
  const stations = SINGLE_MODE_LINE_STATIONS.map(s => ({ key: 'work:' + s.index, id: s.id, index: s.index, name: s.label, x: s.x, z: s.z }))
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
    add('vehicle:' + id + '/routePositionMm', '路线里程', 'LREAL', 'mm', id + ' 沿闭环路线的累计里程（0..' + 15420 + ' mm）', '3D 动画', true, '0.0')
    add('vehicle:' + id + '/currentRfid', '当前 RFID', 'UDINT', '', id + ' 当前读到的 32 位 RFID 卡号（十进制，内部按 8 位十六进制显示）', '3D 动画', false, '0')
    add('vehicle:' + id + '/state', '运行状态', 'STRING', '', id + ' 状态文字（沿轨行驶 / 载车横移中 / 排队让行）', '3D 动画', false, '')
    add('vehicle:' + id + '/progress', '环线进度', 'LREAL', '%', id + ' 环线进度 0..100', '3D 动画', false, '0.0')
    add('vehicle:' + id + '/cargo', '载货', 'BOOL', '', id + ' 是否显示货件', '3D 动画', false, 'FALSE')
    return { id, lineId: 'L01', lineName: layout.name || '齿轮线 · 双直轨往返', plateId: 'pin-rack', partId: 'rgv-pin-rack',
      routeKind: 'gear-line', routeLengthMm: 15420, routeOrigin: { x: layout.longRailStartX, y: 0, z: layout.upperRailZ }, routeHeadingRad: Math.PI / 2, routeState: '闭环' }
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
  const rows = [...slots.values()].map(row => {
    const baseName = legalName(row.id)
    return { ...row, baseName, variableName: baseName, callback: 'set_' + baseName,
      direction: 'PLC → WebVisu（只读）', required: !!row.required, usedBy: [...(uses.get(row.id) || [])].sort().join('；'),
      defaultValue: row.defaultValue ?? (row.iecType === 'BOOL' ? 'FALSE' : row.iecType === 'STRING' ? '' : '0.0') }
  })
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
  const targets = [
    ...vehicles.map((id, i) => ({ key: 'vehicle:' + id, id, name: id, partId: 'rgv-pin-rack', moving: true, mode: 'timed', caption: id + ' · 齿轮车' })),
    ...stations.map(s => ({ key: s.key, id: s.id, name: s.name, station: s.name, index: s.index, moving: false, mode: 'timed', caption: s.name })),
    ...modules.filter(m => m.moduleId === 'end-transfer').map(m => ({ key: 'module:' + m.id, id: m.id, name: m.name, partId: 'track-end-transfer', moving: false, mode: 'always', caption: m.name }))
  ]
  const exportedBoards = boards.map(b => {
    const tpl = templates.find(t => t.id === b.templateId)
    const target = targets.find(t => t.key === b.target)
    return { ...b, targetName: target.name, targetValues: { name: target.name, id: target.id },
      template: { ...tpl, items: tpl.items.map(it => {
        if (it.source === 'name') return { ...it, variableId: null }
        const vid = b.target + '/' + it.source
        if (slots.has(vid)) return { ...it, variableId: add(vid, slots.get(vid).label, slots.get(vid).iecType, slots.get(vid).unit, slots.get(vid).description, '信息板 ' + b.id) }
        return { ...it, variableId: null }
      }) } }
  })
  const finalRows = [...slots.values()].map(row => {
    const baseName = legalName(row.id)
    return { ...row, baseName, variableName: baseName, callback: 'set_' + baseName,
      direction: 'PLC → WebVisu（只读）', required: !!row.required, usedBy: [...(uses.get(row.id) || [])].sort().join('；'),
      defaultValue: row.defaultValue ?? (row.iecType === 'BOOL' ? 'FALSE' : row.iecType === 'STRING' ? '' : '0.0') }
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'))
  const boardReferences = exportedBoards.flatMap(board => board.template.items.filter(it => it.variableId).map(it => ({ boardId: board.id, target: board.target, itemId: it.id, variableId: it.variableId })))
  const scene = {
    map: { modules, lines: [{ id: 'L01', name: '齿轮线 · 双直轨往返', plateId: 'pin-rack', vehicles: vehicles.map(id => ({ id, partId: 'rgv-pin-rack', driveType: 'pin-rack' })) }] },
    gearLine: { routeLengthMm: 15420, gaugeMm: layout.gaugeMm, pitch: layout.gaugeMm, transferLengthMm: layout.transferLengthMm, vehicleLengthMm: layout.vehicleLengthMm,
      stations: stations.map(s => ({ key: s.key, id: s.id, index: s.index, name: s.name, x: s.x, z: s.z })) },
    vehicles: vehicleRows, payloads: { selected: {}, mounts: vehicles.map(id => ({ vehicleId: id, modelId: 'rgv-pin-rack', plateId: 'deck', faceId: 'top', payloadId: 'none' })) },
    targets, bodyMarks: null, boards: exportedBoards, motion: [], boardReferences
  }
  return { format: 'rgv-webvisu-export', version: 1, controlVersion: version || nextControlVersion(), name: String(name).slice(0, 80),
    coordinates: { unit: 'mm', x: 'east', y: 'up', z: 'south', heading: 'radians about +Y' }, scene, variables: finalRows }
}
