import { isDeepStrictEqual } from 'node:util'
import { checkLayout } from '../src/components/map-editor/cad/layoutChecks.js'
import { getModule, parseMap, serializeMap, worldPorts, buildPortIndex, placeModuleAtPort,
  validateMapMarkers, mapMarkerPaths } from '../src/components/track-models/trackRegistry.js'
import { normalizeLines, lineVehicles, vehicleIds, driveName } from '../src/components/track-models/lineConfig.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { planTraffic } from '../src/components/track-models/lineTraffic.js'
import { resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'
import { signTargets, starterTemplates, createBoard } from '../src/components/signs/signModel.js'
import { DEFAULT_SPEED, drawingProject, readFile } from '../src/twin/designDocument.js'
import { PROJECT_SPEC } from './catalog.mjs'
import { check, checkCatalog, checkInput } from './validate.mjs'

function readTrack(raw, line, stations, use, evidence) {
  const { id, params, station } = raw
  const part = use(raw, 'track')
  const { moduleId } = part.connections
  const { plateId, id: lineId } = line
  const def = getModule(moduleId, plateId)
  const field = id + '.params'
  for (const key of Object.keys(params)) {
    check(part.parameters[key]?.role === 'drawing', id + ' 不接受参数 ' + key, field + '.' + key, raw.evidence)
  }
  for (const [key, spec] of Object.entries(part.parameters)) {
    if (spec.role === 'drawing') check(Object.hasOwn(params, key), id + ' 缺少' + spec.label + '（' + spec.unit + '）', field + '.' + key, raw.evidence)
  }
  const resolved = resolveEditorPlacement(def, params)
  check(resolved.ok, id + ' ' + resolved.message, field, raw.evidence)
  const item = { id, name: part.name + ' ' + id, moduleId, lineId, plateId, params: resolved.params, station: null }
  if (station) {
    evidence(station.evidence)
    check(moduleId === 'straight' && plateId === 'friction' && Math.abs(station.offset) < params.length / 2,
      id + ' 工位须在摩擦板直轨两端之间，沿局部 +Z 从轨心量取', id + '.station', station.evidence)
    check(!stations.has(station.key), lineId + ' 工位重复 ' + station.key, id + '.station', station.evidence)
    stations.add(station.key)
    item.station = { key: station.key, offset: station.offset }
  }
  const paths = mapMarkerPaths(item)
  const markers = {}
  for (const a of raw.attachments ?? []) {
    const { kind, mounts } = use(a, 'attachment', id).connections
    const mount = mounts.find(m => m.plateId === plateId)
    check(paths.some(p => p.id === a.pathId), id + ' 无此实体安装路径 ' + a.pathId, a.id + '.pathId', a.evidence)
    check(mount.sided === Object.hasOwn(a, 'side'), a.id + (mount.sided ? ' 须标明左右侧' : ' 该安装面不分左右'), a.id + '.side', a.evidence)
    const marker = { id: a.id, pathId: a.pathId, offset: a.offset, anchor: mount.anchor, ...(a.side && { side: a.side }) }
    markers[kind] ??= []
    check(!markers[kind].some(m => m.pathId === marker.pathId && m.side === marker.side && m.offset === marker.offset),
      a.id + ' 安装点重复', a.id + '.offset', a.evidence)
    markers[kind].push(marker)
  }
  const { error, markers: normalized } = validateMapMarkers(item, markers)
  check(!error, id + ' ' + error, id + '.attachments', raw.evidence)
  if (normalized) item.markers = normalized
  return item
}

// 每条线路只给首件位姿。其余位姿沿显式端口对求解，闭合边留给回读核验。
function assemble(line, items) {
  const owners = new Map()
  for (const item of items) {
    const def = getModule(item.moduleId, item.plateId)
    for (const p of def.ports(item.params)) owners.set(item.id + ':' + p.id, item)
  }
  const peers = new Map()
  const claim = (key, peer) => {
    check(owners.has(key), '端口不存在或跨线 ' + key, line.id + '.links', line.evidence)
    check(!peers.has(key), '端口重复使用 ' + key, line.id + '.links', line.evidence)
    peers.set(key, peer)
  }
  for (const [a, b] of line.links) {
    claim(a, b)
    claim(b, a)
    check(owners.get(a) !== owners.get(b), '禁止同件自连 ' + a, line.id + '.links', line.evidence)
  }
  for (const key of line.openPorts) claim(key, null)
  for (const key of owners.keys()) check(peers.has(key), '未说明连接或开放的端口 ' + key, line.id + '.openPorts', line.evidence)
  const { x, y, z, yawDeg } = line.origin
  Object.assign(items[0], { x, y, z, rot: yawDeg * Math.PI / 180 })
  const queue = [items[0]]
  for (const item of queue) {
    for (const port of worldPorts(item)) {
      const key = peers.get(item.id + ':' + port.id)
      const other = owners.get(key)
      if (!other || other.rot !== undefined) continue
      const entry = key.split(':')[1]
      const pose = placeModuleAtPort(other.moduleId, other.params, port.world, port.dir, entry)
      check(pose?.entryPortId === entry, '无法按指定端口吸附 ' + key, line.id + '.links', line.evidence)
      Object.assign(other, { x: pose.x, y: pose.y, z: pose.z, rot: pose.rot })
      queue.push(other)
    }
  }
  check(queue.length === items.length, line.id + ' 存在孤立轨段', line.id + '.links', line.evidence)
  for (const item of items) check([item.x, item.y, item.z, item.rot].every(Number.isFinite), '位姿无效 ' + item.id, line.id + '.origin', line.evidence)
}

function buildSigns(items, lines, policies) {
  const signs = { templates: [], boards: [] }
  const targets = signTargets(items, vehicleIds(lines))
  for (const target of targets) {
    const rule = policies.get(target.key)
    if (!rule) continue
    const board = createBoard(signs, target, rule.templateId)
    signs.boards.push({ ...board, ...rule })
  }
  signs.templates = starterTemplates().filter(t => signs.boards.some(b => b.templateId === t.id))
  return signs
}

function verify(map, doc) {
  const read = parseMap(JSON.stringify(map))
  check(!read.error, read.error, 'map')
  const roundTrip = serializeMap(read.instances, { lines: read.lines, signs: read.signs })
  check(isDeepStrictEqual(map, roundTrip), '地图、附件或信息牌回读不一致', 'map')
  const index = buildPortIndex(read.instances)
  const plans = planLineRuns(read.instances, read.lines)
  return doc.lines.map(line => {
    for (const [a, b] of line.links) {
      check(index.links.get(a) === b && index.links.get(b) === a, '端口未按图对接 ' + a + ' ↔ ' + b,
        line.id + '.links', line.evidence)
    }
    for (const key of line.openPorts) check(!index.links.has(key), '开放端口被意外连接 ' + key, line.id + '.openPorts', line.evidence)
    const plan = plans.find(p => p.line.id === line.id)
    const { route, state } = plan
    const covered = new Set(route?.steps.map(step => step.instanceId))
    check(route && Number.isFinite(route.length) && route.length > 0 && line.tracks.every(t => covered.has(t.id)),
      line.id + ' 路线不能覆盖全部轨段（' + state + '）', line.id + '.links', line.evidence)
    const { trialError } = planTraffic(plan)
    check(!trialError, line.id + ' ' + trialError, line.id + '.vehicles', line.evidence)
    return { id: line.id, state, lengthMm: Number(route.length.toFixed(6)), order: route.steps.map(s => s.instanceId),
      links: line.links, openPorts: line.openPorts }
  })
}

export function compileProject(doc) {
  checkInput(doc)
  if (doc.status === 'review') return doc
  const catalog = checkCatalog()
  const parts = new Map(catalog.parts.map(part => [part.id, part]))
  const sheets = new Set()
  for (const sheet of doc.drawings) {
    check(sheet.project === doc.project && sheet.revision === doc.revision, sheet.id + ' 的项目或版次不一致', 'drawings')
    check(!sheets.has(sheet.id), '图号重复 ' + sheet.id, 'drawings')
    sheets.add(sheet.id)
  }
  const evidence = ref => check(sheets.has(ref.sheet), '找不到依据图纸 ' + ref.sheet, 'evidence.sheet', ref)
  const inventory = [], items = [], policies = new Map()
  const ids = new Set(), rfidIds = new Set()
  for (const line of doc.lines) {
    evidence(line.evidence)
    const lineTags = new Set()
    function use(raw, category, hostId) {
      const { id, partId } = raw
      const ref = raw.evidence ?? line.evidence
      evidence(ref)
      const part = parts.get(partId)
      check(part?.category === category, '未知部件或类别不符 ' + partId, id + '.partId', ref)
      check(part.capability === 'map', partId + ' 未接入地图生成', id + '.partId', ref)
      check(!part.compatibility.excludedPlateIds?.includes(line.plateId), partId + ' 禁止用于 ' + line.plateId, id + '.partId', ref)
      check(part.compatibility.plateIds.includes(line.plateId), partId + ' 不适配 ' + line.plateId, id + '.partId', ref)
      const key = category + ':' + id
      if (part.connections.kind === 'rfid') {
        check(!ids.has(key) && !lineTags.has(id), line.id + ' RFID 编号重复 ' + id, id, ref)
        lineTags.add(id)
        rfidIds.add(key)
      } else {
        check(!ids.has(key) && !rfidIds.has(key), '实例编号重复 ' + id, id, ref)
        ids.add(key)
      }
      inventory.push({ id, partId, lineId: line.id, ...(hostId && { hostId }), evidence: ref })
      if (part.display.sign) policies.set((category === 'vehicle' ? 'vehicle:' : 'module:') + id, part.display.sign)
      return part
    }
    for (const car of lineVehicles(line)) {
      const vehicle = use(car, 'vehicle')
      check(vehicle.compatibility.driveType === car.driveType, '车型和驱动类型不一致，应为' + driveName(vehicle.compatibility.driveType), car.id + '.driveType', line.evidence)
    }
    const stations = new Set()
    const batch = line.tracks.map(raw => readTrack(raw, line, stations, use, evidence))
    assemble(line, batch)
    items.push(...batch)
  }
  // 工程生成必须先经过图纸、车型、驱动与板型校验。手动选型的待复核状态不能用于自动建图。
  const lines = normalizeLines(doc.lines)
  const signs = buildSigns(items, lines, policies)
  const map = serializeMap(items, { lines, signs })
  const routes = verify(map, doc)
  checkLayout(items)
  const project = drawingProject(doc, map)
  const restored = readFile(JSON.stringify(project), 'rgv-project', 'project.json')
  check(isDeepStrictEqual(restored.designs[0].document.map, map), '项目管理回读地图不一致', 'project')
  return { status: 'generated', project, map, report: { project: doc.project, revision: doc.revision,
    projectSpec: doc.spec, catalogSpec: catalog.spec, scope: catalog.scope, drawings: doc.drawings,
    simulationSpeedMmPerSec: DEFAULT_SPEED,
    routes, inventory, signTargets: signs.boards.map(b => b.target),
    unverified: ['图纸原件与识图读数', '现场尺寸、净空和碰撞', '机械承载与安全联锁'] } }
}

export function reviewIssue(error) {
  const ref = error.evidence
  const field = error.field || 'project'
  return { spec: PROJECT_SPEC, status: 'review', issues: [{ field, source: ref ? ref.sheet + ' ' + ref.location : '工程输入',
    reason: error.message, question: '请核对 ' + field + ' 对应的标注或连接，并提供确认值。' }] }
}
