import { signSpec } from '../src/components/signs/signRegistry.js'
// 从现有工厂、部件库和地图内核导出纯数据。新增部件须显式声明接入级别。
import { readdirSync, readFileSync } from 'node:fs'
import { blockSpec, rails as mapTracks } from '../src/components/map-editor/cad/blocks.js'
import { layoutLimits } from '../src/components/map-editor/cad/layoutChecks.js'
import { PARTS_CATALOG, VEHICLE_MARK_KINDS } from '../src/parts-library/catalog.js'
import { DEFAULT_FLIP_TRACK_LENGTH_MM, PARTS_MIN_TRACK_LENGTH_MM, RGV_VEHICLE_LENGTH_MM } from '../src/parts-library/partSpecs.js'
import { getModule, getTrackSymbol, mapMarkerPaths, resolveParams, TAP_JOIN_TOLERANCE_MM, TAP_DIR_TOLERANCE } from '../src/components/track-models/trackRegistry.js'
import { PLATES, normalizeVehicleLinks, vehicleModels } from '../src/components/track-models/lineConfig.js'
import { CURVE_RADIUS, CURVE_TANGENT } from '../src/components/track-models/curveTrack.js'
import { rotationPorts } from '../src/components/track-models/rotationTrack.js'
import { MM, RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { PIN_RACK } from '../src/components/track-models/pinRackTrack.js'
import { HOIST } from '../src/components/track-models/suspendedRgv.js'
import { HOIST_FIELDS } from '../src/components/track-models/hoistSettings.js'
import { mountingPlates } from '../src/components/track-models/vehicleMounts.js'
import { SIDE_RGV } from '../src/components/track-models/sideRgvDimensions.js'
import { PIN_DRIVE } from '../src/components/track-models/rgvPinRackVehicle.js'
import { RGV_SINGLE_HEAD_DIMENSIONS } from '../src/components/track-models/rgvSingleHeadVehicle.js'
import { PAYLOAD_LIST, PAYLOAD_MOUNT_Y, LIFT_MIN, LIFT_MAX } from '../src/components/track-models/payloadRegistry.js'
import { RFID_CARD_MM, QRCODE_CARD_MM, DIFFUSE_SENSOR_MM, MARK_PLATE_MM } from '../src/components/track-models/trackAttachments.js'
import { createBoard } from '../src/components/signs/signModel.js'
import { MARK_AREA, faceKeys } from '../src/components/signs/bodyMarks.js'

export const CATALOG_SPEC = 'rgv.parts/v1'
export const PROJECT_SPEC = 'rgv.project/v1'
const mm = value => Number((value / MM).toFixed(6))
const fixed = (label, value, unit = 'mm') => ({ type: 'number', role: 'fixed', label, unit, value })
const dimensions = values => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fixed(key, value)]))
const sign = moving => {
  const { mode, seconds, templateId } = createBoard({ boards: [] }, { moving }, moving ? 'car' : 'track')
  return { mode, seconds, templateId, y: moving ? 70 : 132 }
}
const single = RGV_SINGLE_HEAD_DIMENSIONS.plate
const deck = (length, width) => dimensions({ deckLength: length, deckWidth: width, mountY: mm(PAYLOAD_MOUNT_Y) })

// 明确列出每个可生成的型号。不能从名称、截图、工厂是否存在推断适配性。
const previewTracks = {
  'track-flip': {
    source: 'flipTrack.js', parameters: {
      railLengthMm: { type: 'number', role: 'preview', label: '单件轨长', unit: 'mm', default: DEFAULT_FLIP_TRACK_LENGTH_MM, min: PARTS_MIN_TRACK_LENGTH_MM },
      roll: fixed('原位翻转幅度', 180, '°') },
    actions: ['flip-forward', 'flip-reverse', 'reset'], rule: '单轨与车货绕 Z 轴同组翻转，原位回转。'
  },
  'track-servo-three-way': {
    source: 'servoThreeWayTrack.js', parameters: { angle: fixed('单侧转角', 90, '°'), radius: fixed('弧轨半径', mm(CURVE_RADIUS)) },
    actions: ['to-left', 'to-center', 'to-right'], rule: '左右换向先回中位。'
  },
  'track-telescopic-transfer': {
    source: 'telescopicTransferTrack.js', parameters: dimensions({ length: 600, servoTravel: 200, cylinderTravel: 200 }),
    actions: ['servo-out', 'cylinder-out', 'retract'], rule: '伺服先带两轨横移，气缸再推主轨。可先收气缸、先收伺服或同时收回。'
  }
}
const vehicles = {
  'rgv-dual': { source: 'rgvVehicle.js', parameters: deck(RGV_VEHICLE_LENGTH_MM, 216) },
  'rgv-single-head': { source: 'rgvSingleHeadVehicle.js', parameters: deck(single.lengthMm, single.widthMm) },
  'rgv-pin-rack': { source: 'rgvPinRackVehicle.js',
    parameters: { ...deck(single.lengthMm, single.widthMm), teeth: fixed('驱动齿数', PIN_DRIVE.teeth, 'count'), pitch: fixed('销距', PIN_RACK.pitch) } },
  'rgv-suspended': { source: 'suspendedRgv.js', parameters: {
    ...dimensions(HOIST), ...Object.fromEntries(Object.entries(HOIST_FIELDS).map(([key, spec]) =>
      [key, { type: 'number', role: 'instance', ...spec }]))
  } },
  'rgv-side-mounted': { source: 'sideMountedRgv.js', anchor: 'side-mount',
    parameters: { ...dimensions(SIDE_RGV), mountX: fixed('A 侧板外表面 X（示意）', SIDE_RGV.width / 2),
      mountBX: fixed('B 侧板外表面 X（示意）', -SIDE_RGV.width / 2) } }
}
const payloads = {
  'payload-pallet': { id: 'pallet', parameters: dimensions({ length: mm(1.24), width: mm(0.98) }) },
  'payload-three-axis': { id: 'three_axis', parameters: { axisCount: fixed('正交轴数', 3, 'count') } },
  'payload-lift-dual-belt': { id: 'lift_dual_belt', parameters: dimensions({ liftMin: mm(LIFT_MIN), liftMax: mm(LIFT_MAX) }) }
}
const attachments = { rfid: RFID_CARD_MM, qrcode: QRCODE_CARD_MM, mark: MARK_PLATE_MM, photoelectric: DIFFUSE_SENSOR_MM }

// 图纸协议的可识别范围独立于部件库和地图。扩展时同时增加专用图层/图块的解析与正反例。
const cadParts = {
  'track-straight': { layer: 'RGV_{line}_RAIL', entity: 'LINE', plate: 'FRICTION' },
  'track-pin-rack': { layer: 'RGV_{line}_RAIL', entity: 'LINE', plate: 'PIN-RACK' },
  'track-end-transfer': { layer: 'RGV_{line}_END', entity: 'LINE', plate: 'FRICTION' },
  'attachment-rfid': { layer: 'RGV_{line}_POINT', entity: 'INSERT', block: 'RGV_RFID' },
  'rgv-dual': { layer: 'RGV_INFO', entity: 'INSERT', block: 'RGV_LINE', drive: 'FRICTION' },
  'rgv-pin-rack': { layer: 'RGV_INFO', entity: 'INSERT', block: 'RGV_LINE', drive: 'PIN-RACK' }
}

export function trackSymbolDisplay(moduleId) {
  const symbol = getTrackSymbol(moduleId)
  if (!symbol) return undefined
  const { family, variant } = symbol
  return { family: family.id, key: variant.key, label: variant.short }
}

function track(part) {
  const plateId = part.railPlate.id
  const compatibility = { plateIds: [plateId] }
  if (Object.hasOwn(previewTracks, part.id)) {
    const { source, parameters, actions, rule } = previewTracks[part.id]
    return { source, parameters, compatibility, connections: { type: 'standalone', actions, rule } }
  }
  const moduleId = mapTracks[part.id]
  const def = getModule(moduleId, plateId)
  if (!def || (part.moduleId && def.id !== part.moduleId)) throw Error(part.id + ' 缺少匹配的工程轨道定义')
  const params = resolveParams(def, {})
  const parameters = Object.fromEntries(Object.entries(def.params).map(([key, spec]) =>
    [key, { type: 'number', role: 'drawing', ...spec }]))
  if (plateId === 'friction') parameters.flangeWidth = fixed('翼缘宽度', mm(RAIL_PROFILE.flangeWidth))
  if (plateId === 'pin-rack') Object.assign(parameters, dimensions({ pinPitch: PIN_RACK.pitch, pinDiameter: PIN_RACK.diameter }))
  if (def.kind === 'curve') Object.assign(parameters, dimensions({ radius: mm(CURVE_RADIUS), tangent: mm(CURVE_TANGENT) }))
  if (moduleId === 'rotation-left' || moduleId === 'rotation-right') {
    parameters.radius = fixed('分支半径', rotationPorts(def.hand).arc.radius)
    compatibility.excludedPlateIds = ['pin-rack']
  }
  const ports = def.ports(params)
  const paths = def.paths(params).map(({ points, ...path }) => path)
  const installationPaths = mapMarkerPaths({ moduleId, plateId, params })
  const symbol = trackSymbolDisplay(moduleId)
  return {
    source: 'trackRegistry.js', capability: 'map', parameters, compatibility,
    connections: { type: 'rail', moduleId, entryPort: def.entryPort ?? ports[0].id,
      ports, paths, installationPaths, actions: def.actions, interlocks: def.interlocks,
      ...(moduleId === 'translation' ? { minLengthMinusOpeningMm: 20 } : {}) },
    display: { color: def.tone, sign: def.actions.length ? sign(false) : null, ...(symbol ? { symbol } : {}) }
  }
}

function describe(part) {
  if (part.category === 'track') return track(part)
  if (part.category === 'vehicle' && Object.hasOwn(vehicles, part.id)) {
    const { source, parameters, anchor } = vehicles[part.id]
    const { driveType: drive, lineMode, plateIds } = part.vehicle
    const map = lineMode === 'map'
    const kind = VEHICLE_MARK_KINDS[part.id]
    const bodyMarks = { faces: faceKeys(kind), widthMm: MARK_AREA.widthMm, heightMm: MARK_AREA.heightMm,
      origin: 'top-left', orientation: 'outside', independent: true, defaultBlank: true }
    return { source, parameters, capability: map ? 'map' : 'preview',
      connections: { type: 'vehicle', anchor: anchor ?? (drive === 'pin-rack' ? 'upper-rack' : drive ? 'runway' : 'suspended'), forward: '+Z',
        plates: mountingPlates(part.id) },
      compatibility: { plateIds: [...plateIds], driveType: drive }, display: { sign: map ? sign(true) : null, bodyMarks } }
  }
  if (part.category === 'payload' && Object.hasOwn(payloads, part.id)) {
    const { id, parameters } = payloads[part.id]
    return { source: 'payloadRegistry.js', parameters: { ...parameters, mountY: fixed('背板挂点高度', mm(PAYLOAD_MOUNT_Y)) },
      connections: { type: 'payload', payloadId: id, anchor: 'payloadMount', actions: PAYLOAD_LIST.find(p => p.id === id).actions },
      compatibility: { hostIds: ['rgv-dual'] } }
  }
  const kind = part.attachmentKind
  if (part.category === 'attachment' && Object.hasOwn(attachments, kind)) {
    const mounts = PLATES.filter(plate => plate.mounts[kind]).map(plate => {
      const { min, max } = plate.range(1000, kind)
      return { plateId: plate.id, ...plate.mounts[kind], startMarginMm: min, endMarginMm: 1000 - max }
    })
    const geometry = dimensions(attachments[kind])
    if (kind === 'rfid' || kind === 'qrcode') {
      for (const spec of Object.values(geometry)) spec.plateId = 'friction'
    }
    return { source: 'trackAttachments.js', capability: 'map', parameters: {
      ...geometry, offset: { type: 'number', role: 'drawing', label: '沿实体轨的安装里程', unit: 'mm', min: 0 }
    }, connections: { type: 'mount', kind, mounts }, compatibility: { plateIds: mounts.map(m => m.plateId) },
    display: { label: kind === 'rfid' ? { field: 'id', fontPx: 14, leader: true } : null } }
  }
  throw Error(part.id + ' 未声明工程规则')
}

import { equipmentRules } from './equipment.mjs'
import { payloadPolicy } from './payload-policy.mjs'
import { motionFields } from '../src/motion/registry.js'

export function buildCatalog() {
  const parts = PARTS_CATALOG.map(part => {
    const { display, capability = 'preview', source, ...rules } = describe(part)
    return { id: part.id, name: part.name, category: part.category, capability,
      source: 'web/src/components/track-models/' + source, ...rules,
      display: { previewId: part.id, badge: part.badge, map2d: capability === 'map' && part.category !== 'vehicle',
        map3d: capability === 'map', sign: null, ...display } }
  })
  // 离线规则只读仓库内的声明文件，不加载插件模块、现场目录或通讯绑定。
  const plugins = new URL('./plugins/', import.meta.url)
  for (const file of readdirSync(plugins).filter(f => f.endsWith('.json')).sort()) {
    parts.push(JSON.parse(readFileSync(new URL(file, plugins), 'utf8')))
  }
  for (const part of parts) {
    part.motion = motionFields(part.id, part.connections.fields)
    part.display.boards = signSpec(part.id)
  }
  return {
    equipmentDesigner: equipmentRules(),
    payloadPolicy: structuredClone(payloadPolicy),
    spec: CATALOG_SPEC, projectSpec: PROJECT_SPEC, scope: 'frontend-simulation',
    coordinates: { x: 'east', y: 'up', z: 'south', length: 'mm', yaw: 'deg', mapRotation: 'rad', mmPerSceneUnit: 1 / MM },
    join: { sameLine: true, samePlate: true, maxGapMm: TAP_JOIN_TOLERANCE_MM, maxOutwardDot: TAP_DIR_TOLERANCE, maxPeers: 1 },
    vehicleLinks: { defaults: normalizeVehicleLinks(),
      lineModes: Object.fromEntries(vehicleModels.map(p => [p.id, p.vehicle.lineMode])),
      requiresConfirmedFit: true, onMismatch: 'keep-and-block' },
    lines: PLATES.map(plate => ({ plateId: plate.id, driveType: plate.id, minVehicles: 1,
      vehicleIdScope: 'map', rfidIdScope: 'line',
      ...(plate.id === 'pin-rack' ? { route: 'straight-shuttle', horizontal: true, oppositePortIds: true, sameFaceOverlap: false }
        : { route: 'closed-loop' }) })),
    layoutLimits,
    drawings: { 'RGV-CAD-1': { parts: cadParts, stations: ['RGV_P', 'RGV_A'], horizontalOnly: true, carSeparator: ',' },
      'RGV-CAD-2': structuredClone(blockSpec) },
    defaultsAreEvidence: false, unknownCompatibility: 'review', portGeometry: 'local-at-default-params', parts
  }
}
