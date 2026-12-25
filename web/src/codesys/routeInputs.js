import { stationWorld } from '../components/track-models/trackRegistry.js'
import { stationKey } from '../components/signs/signRegistry.js'

// jump.instanceIndex 是线路内的序号。混排多条线路时不能用它索引整张地图。
export function routeInputs({ line, items, route }, gearStations) {
  const stations = []
  if (gearStations) {
    for (const { key, id, routeS } of gearStations) stations.push({ key, id, routePositionMm: routeS })
  } else if (route) {
    for (const item of items) {
      const station = stationWorld(item)
      if (!station) continue
      const { key: id, world } = station
      const step = route.steps.find(s => s.instanceId === item.id)
      const s = route.rack
        ? step && (step.startS + step.endS) / 2 + Number(item.station.offset || 0)
        : route.stationMarks.find(m => m.key === id &&
          Math.hypot(m.x-world.x, m.y-world.y, m.z-world.z) < 0.001)?.s
      if (Number.isFinite(s)) stations.push({ key: stationKey(item), id, routePositionMm: s })
    }
  }
  const transfers = (route?.jumps || []).map(j => ({
    id: items[j.instanceIndex].id, routePositionMm: j.s,
    fromProgress: j.bridge.from, toProgress: j.bridge.to,
    from: { x: j.x, y: j.y, z: j.z }, to: { y: 0, ...j.to }
  }))
  return { lineId: line.id, lengthMm: route?.length ?? null, stations, transfers }
}

// PLC 在停车里程保持车辆位置，横移时只更新承载轨。反向通过时进轨端是 1。
export function transferAt(inputs, s) {
  return inputs?.transfers.find(t => {
    const d = Math.abs(t.routePositionMm - s)
    return Math.min(d, inputs.lengthMm - d) < 0.5
  })
}

export function transferPoint(transfer, progress) {
  const { from, to, fromProgress, toProgress } = transfer
  const t = (progress - fromProgress) / (toProgress - fromProgress)
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    z: from.z + (to.z - from.z) * t
  }
}
