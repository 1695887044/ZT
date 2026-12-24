import { bindLineModules, lineOf, normalizeLines, newLine, plateOf } from './lineConfig.js'
import { RGV_SINGLE_HEAD_DIMENSIONS } from './rgvSingleHeadVehicle.js'
import { buildPortIndex, buildRouteFromMap, createDefaultMap, nextInstanceId } from './trackRegistry.js'

// 仅演示直轨往返。相邻轨的销齿开口必须同向，车头全程保持朝向。
export const RACK_CAR_LENGTH = RGV_SINGLE_HEAD_DIMENSIONS.plate.lengthMm
export function rackShuttleRoute(items) {
  if (!items.length || items.some(item => item.moduleId !== 'straight' || plateOf(item) !== 'pin-rack')) return null
  const { entries, links, free } = buildPortIndex(items)
  const start = free.find(e => e.portId === 'in')
  if (!start || free.length !== 2) return null
  const byKey = new Map(entries.map(entry => [entry.key, entry]))
  const steps = []
  let entry = start, length = 0
  while (entry && steps.length < items.length) {
    if (entry.portId !== 'in') return null
    const exit = byKey.get(entry.instance.id + ':out')
    if (!exit || Math.abs(exit.dir.dirX + start.dir.dirX) > 1e-6 || Math.abs(exit.dir.dirZ + start.dir.dirZ) > 1e-6) return null
    const startS = length
    length += Math.hypot(exit.world.x - entry.world.x, exit.world.z - entry.world.z)
    steps.push({ instanceId: entry.instance.id, instanceIndex: entry.instanceIndex, startS, endS: length })
    entry = byKey.get(links.get(exit.key))
  }
  if (entry || steps.length !== items.length || length <= RACK_CAR_LENGTH) return null
  return { rack: true, length, origin: start.world, heading: Math.atan2(-start.dir.dirX, -start.dir.dirZ),
    steps, marks: {}, jumps: [], margin: RACK_CAR_LENGTH / 2 }
}

export function rackPose(route, distance, index = 0, count = 1, spacing = 0) {
  const { heading, origin, length, margin } = route
  // 同线销齿车保持先后次序整队往返。首车和末车分别控制两端净空。
  const span = length - 2 * margin - (count - 1) * spacing
  const phase = distance % (2 * span)
  const s = phase < span ? margin + index * spacing + phase
    : length - margin - (count - index - 1) * spacing - (phase - span)
  return { s, x: origin.x + Math.sin(heading) * s, y: origin.y, z: origin.z + Math.cos(heading) * s, heading }
}

export function planLineRuns(instances, config, vehicleLinks) {
  const lines = normalizeLines(config)
  const bound = bindLineModules(instances.map(item => ({ ...item, lineId: lineOf(item) })), lines)
  return lines.map(line => {
    const items = bound.filter(item => item.lineId === line.id)
    const rack = line.plateId === 'pin-rack'
    const route = rack ? rackShuttleRoute(items) : buildRouteFromMap(items)
    const state = !items.length ? '空线路' : rack ? (route ? '直轨往返' : '检查同向连接及轨长')
      : !route ? '未形成闭环' : new Set(route.steps.map(s => s.instanceId)).size < items.length ? '局部闭环' : '闭环'
    return { line, items, route, state, vehicleLinks }
  })
}

// 两条线路共用世界坐标，实例 ID 在整张图内唯一，示例不写入用户存档。
export function createLineExample() {
  const loop = newLine([], 'friction', '主线')
  const rack = newLine([loop], 'pin-rack', '装配线')
  const lines = [loop, rack]
  const items = createDefaultMap().map(item => ({ ...item, lineId: loop.id }))
  for (let i = 0; i < 2; i++) {
    items.push({ id: nextInstanceId(items), name: '销齿直轨 ' + (i + 1), lineId: rack.id, moduleId: 'straight',
      params: { length: 1800 }, x: 780 + 1800 * i, y: 0, z: 3570, rot: Math.PI / 2, station: null,
      ...(i === 0 ? { markers: {
        rfid: [{ id: 'RF-01', offset: 240, side: 'left' }], qrcode: [{ id: 'QR-01', offset: 600, side: 'left' }],
        mark: [{ id: 'MK-01', offset: 960, side: 'right' }], photoelectric: [{ id: 'PE-01', offset: 1440, side: 'right' }]
      } } : {}) })
  }
  return { lines, instances: bindLineModules(items, lines) }
}
