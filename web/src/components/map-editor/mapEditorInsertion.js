import {
  MAP_MARKER_KINDS,
  TAP_EDGE_CLEARANCE_MM,
  buildPortIndex,
  getModule,
  localToWorld,
  nextInstanceId,
  normalizeTaps,
  validateMapMarkers,
  worldToLocalPoint
} from '../track-models/trackRegistry.js'
import { resolveEditorPlacement } from './mapEditorPlacement.js'

const MIN_STRAIGHT_LENGTH_MM = 200
const EPSILON = 1e-6
const PICK_HALF_WIDTH_MM = 90

function reject(instances, code, message) {
  return { ok: false, status: 'rejected', code, message, instances }
}

function fmt(value) {
  const rounded = Number(value.toFixed(3))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function emptyMarkers() {
  return Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, []]))
}

function hasMarkers(markers) {
  return MAP_MARKER_KINDS.some((kind) => markers[kind].length > 0)
}

function nextReservedId(reserved) {
  const id = nextInstanceId(reserved)
  reserved.push({ id })
  return id
}

function setLink(links, a, b) {
  links.set(a, b)
  links.set(b, a)
}

function linksEqual(actual, expected) {
  if (actual.size !== expected.size) return false
  for (const [key, peer] of expected) {
    if (actual.get(key) !== peer) return false
  }
  return true
}

/**
 * Preview and commit plan for inserting a translation track into a straight.
 * The selected straight's center line is preserved as translation line A.
 * Existing endpoint links stay on A, while B remains available for later work.
 */
export function planTranslationInsertion(instances, straightId, worldPoint, draft = {}, allInstances = instances) {
  const originalIndex = instances.findIndex((instance) => instance.id === straightId)
  if (originalIndex < 0) return reject(instances, 'not-found', '没有找到要插入的直轨，地图未改动。')

  const original = instances[originalIndex]
  if (original.moduleId !== 'straight') return reject(instances, 'not-straight', '平移切轨只能插入工字直轨中段。')

  const straightDef = getModule('straight', original.plateId)
  const transferDef = getModule('translation', original.plateId)
  if (!straightDef || !transferDef) return reject(instances, 'unsupported-line', '当前线路板型不支持插入平移切轨。')

  const slopeDeg = Number(original.params?.slopeDeg) || 0
  if (Math.abs(slopeDeg) > EPSILON) return reject(instances, 'sloped-straight', '当前直轨带坡度，平移切轨只能插入水平直轨。')

  const placement = resolveEditorPlacement(transferDef, draft)
  if (!placement.ok) return reject(instances, 'invalid-parameters', placement.message)
  const params = placement.params
  const originalLength = Number(original.params?.length)
  if (!Number.isFinite(originalLength) || originalLength < MIN_STRAIGHT_LENGTH_MM) {
    return reject(instances, 'invalid-straight-length', '所选直轨长度无效，地图未改动。')
  }
  if (!worldPoint || !Number.isFinite(Number(worldPoint.x)) || !Number.isFinite(Number(worldPoint.z))) {
    return reject(instances, 'invalid-position', '没有读取到直轨上的有效插入位置。')
  }

  const localPoint = worldToLocalPoint(original, worldPoint)
  if (Math.abs(localPoint.x) > PICK_HALF_WIDTH_MM) {
    return reject(instances, 'off-rail', '请把插入点放在直轨中心线附近。')
  }

  const oldHalf = originalLength / 2
  const moduleHalf = params.length / 2
  const centerZ = localPoint.z
  if (centerZ < -oldHalf - EPSILON || centerZ > oldHalf + EPSILON) {
    return reject(instances, 'outside-straight', '插入点超出所选直轨范围。')
  }
  const startZ = centerZ - moduleHalf
  const endZ = centerZ + moduleHalf
  if (startZ < -oldHalf - EPSILON || endZ > oldHalf + EPSILON) {
    return reject(instances, 'switch-too-long', `切轨总长 ${fmt(params.length)} mm 超出当前插入位置可用长度；请调整切轨长度或位置。`)
  }

  const beforeLength = Math.abs(startZ + oldHalf) <= EPSILON ? 0 : startZ + oldHalf
  const afterLength = Math.abs(oldHalf - endZ) <= EPSILON ? 0 : oldHalf - endZ
  for (const [label, length] of [['前段', beforeLength], ['后段', afterLength]]) {
    if (length > EPSILON && length < MIN_STRAIGHT_LENGTH_MM - EPSILON) {
      return reject(instances, 'split-too-short', `切轨放置后直轨${label}仅 ${fmt(length)} mm，小于直轨最小长度 ${MIN_STRAIGHT_LENGTH_MM} mm；请调整切轨长度或位置。`)
    }
  }

  const sourceTaps = normalizeTaps(original)
  for (const tap of sourceTaps) {
    if (tap.z >= startZ - EPSILON && tap.z <= endZ + EPSILON) {
      return reject(instances, 'tap-in-switch', `直轨中段 T 接点 ${tap.portId} 落在切轨范围内；请先移动或断开该接点。`)
    }
    const clearance = Math.max(startZ - tap.z, tap.z - endZ)
    if (clearance < TAP_EDGE_CLEARANCE_MM - EPSILON) {
      return reject(instances, 'tap-clearance', `T 接点 ${tap.portId} 距新端口仅 ${fmt(clearance)} mm，至少需要 ${TAP_EDGE_CLEARANCE_MM} mm。请调整插入位置或切轨长度。`)
    }
  }

  const station = original.station ? { ...original.station } : null
  const stationZ = station ? Number(station.offset) || 0 : null
  if (station && stationZ >= startZ - EPSILON && stationZ <= endZ + EPSILON) {
    return reject(instances, 'station-in-switch', `工位「${station.key}」位于切轨范围内；请先移动工位。`)
  }

  const markerBuckets = {
    before: emptyMarkers(),
    transfer: emptyMarkers(),
    after: emptyMarkers()
  }
  for (const kind of MAP_MARKER_KINDS) {
    for (const marker of original.markers?.[kind] || []) {
      if ((marker.pathId || 'through') !== 'through') {
        return reject(instances, 'unsupported-marker-path', `直轨点位「${marker.id}」使用了未知路径，无法安全插入。`)
      }
      const offset = Number(marker.offset)
      if (!Number.isFinite(offset) || offset < -EPSILON || offset > originalLength + EPSILON) {
        return reject(instances, 'invalid-marker', `直轨点位「${marker.id}」里程无效，地图未改动。`)
      }
      const z = offset - oldHalf
      if (z < startZ - EPSILON) {
        markerBuckets.before[kind].push({ ...marker, pathId: 'through', offset })
      } else if (z > endZ + EPSILON) {
        markerBuckets.after[kind].push({ ...marker, pathId: 'through', offset: z - endZ })
      } else {
        markerBuckets.transfer[kind].push({ ...marker, pathId: 'a-through', offset: z - startZ })
      }
    }
  }

  const prefixCenter = beforeLength > EPSILON ? (-oldHalf + startZ) / 2 : null
  const suffixCenter = afterLength > EPSILON ? (endZ + oldHalf) / 2 : null
  const prefixTaps = sourceTaps.filter((tap) => tap.z < startZ - EPSILON)
  const suffixTaps = sourceTaps.filter((tap) => tap.z > endZ + EPSILON)

  // 几何与连接只看本线，轨段编号在整张图中唯一。
  const reserved = [...allInstances]
  let prefixId = null
  let suffixId = null
  let transferId = null
  if (beforeLength > EPSILON) prefixId = original.id
  if (beforeLength <= EPSILON && afterLength > EPSILON) suffixId = original.id
  if (beforeLength <= EPSILON && afterLength <= EPSILON) transferId = original.id
  else {
    transferId = nextReservedId(reserved)
    if (beforeLength > EPSILON && afterLength > EPSILON) suffixId = nextReservedId(reserved)
  }

  const originalName = String(original.name || original.id)
  const makeStraightPiece = (side, id, length, center, markerGroup, taps) => {
    const position = localToWorld(original, { x: 0, y: 0, z: center })
    const pieceStation = station && (side === 'before' ? stationZ < startZ : stationZ > endZ)
      ? { ...station, offset: stationZ - center }
      : null
    const pieceMarkers = markerBuckets[markerGroup]
    const pieceTaps = taps.map((tap) => ({ ...tap, z: tap.z - center }))
    const piece = {
      ...original,
      id,
      name: beforeLength > EPSILON && afterLength > EPSILON
        ? originalName + (side === 'before' ? ' · 前段' : ' · 后段')
        : original.name,
      params: { ...original.params, length },
      x: position.x,
      y: original.y || 0,
      z: position.z,
      rot: original.rot || 0,
      station: pieceStation,
      taps: pieceTaps.length ? pieceTaps : undefined,
      markers: hasMarkers(pieceMarkers) ? pieceMarkers : undefined
    }
    return piece
  }

  const prefix = beforeLength > EPSILON
    ? makeStraightPiece('before', prefixId, beforeLength, prefixCenter, 'before', prefixTaps)
    : null
  const suffix = afterLength > EPSILON
    ? makeStraightPiece('after', suffixId, afterLength, suffixCenter, 'after', suffixTaps)
    : null
  const transferPosition = localToWorld(original, { x: params.pitch / 2, y: 0, z: centerZ })
  const transfer = {
    ...original,
    id: transferId,
    moduleId: 'translation',
    name: transferDef.name,
    params,
    x: transferPosition.x,
    y: original.y || 0,
    z: transferPosition.z,
    rot: original.rot || 0,
    station: null,
    taps: undefined,
    markers: hasMarkers(markerBuckets.transfer) ? markerBuckets.transfer : undefined
  }

  const pieces = [prefix, transfer, suffix].filter(Boolean)
  const next = instances.slice()
  next.splice(originalIndex, 1, ...pieces)

  for (const piece of pieces) {
    const validation = validateMapMarkers(piece, piece.markers, next)
    if (validation.error) return reject(instances, 'marker-validation', `插入会使附件无效：${validation.error}`)
  }

  const endpointMap = new Map([
    [`${original.id}:in`, prefix ? `${prefix.id}:in` : `${transfer.id}:a-rear`],
    [`${original.id}:out`, suffix ? `${suffix.id}:out` : `${transfer.id}:a-front`]
  ])
  for (const tap of sourceTaps) {
    if (tap.z < startZ - EPSILON && prefix) endpointMap.set(`${original.id}:${tap.portId}`, `${prefix.id}:${tap.portId}`)
    else if (tap.z > endZ + EPSILON && suffix) endpointMap.set(`${original.id}:${tap.portId}`, `${suffix.id}:${tap.portId}`)
  }

  const beforePorts = buildPortIndex(instances)
  const afterPorts = buildPortIndex(next)
  const expectedLinks = new Map()
  for (const [key, peer] of beforePorts.links) {
    setLink(expectedLinks, endpointMap.get(key) || key, endpointMap.get(peer) || peer)
  }
  if (prefix) setLink(expectedLinks, `${prefix.id}:out`, `${transfer.id}:a-rear`)
  if (suffix) setLink(expectedLinks, `${transfer.id}:a-front`, `${suffix.id}:in`)
  if (!linksEqual(afterPorts.links, expectedLinks)) {
    return reject(instances, 'connection-conflict', '插入会改变原有端口连接，或 B 线端口会自动接到其它轨道；地图未改动。请先调整相邻轨道。')
  }

  return {
    ok: true,
    status: 'ready',
    code: 'ready',
    instances: next,
    pieces,
    prefix,
    transfer,
    suffix,
    beforeLength,
    afterLength,
    message: `平移切轨预览：前段 ${fmt(beforeLength)} mm，切轨 ${fmt(params.length)} mm，后段 ${fmt(afterLength)} mm；A 线接通，B 线两端留空。`
  }
}
