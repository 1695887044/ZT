import { lineVehicles, vehicleIssue, vehiclePart } from './lineConfig.js'
import { rackPose } from './lineRoutes.js'
import { getModule, resolveParams, sampleMapRoute } from './trackRegistry.js'
import { mountingPlates } from './vehicleMounts.js'

// 仅供前端试运行。车距按模型顶板加 100 mm 示意间隔，切轨再以轮组完整离轨为准。
export const WHEEL_SPAN = 118.8
export const SHUTTLE_SEC = 2.2
const RETURN_SEC = 0.45
function wrap(s, total) {
  const value = s % total
  return value < 0 ? value + total : value
}
const ease = t => t * t * (3 - 2 * t)
const inside = (visit, s, total) => wrap(s - visit.entry, total) <= visit.width

// 单车头只有一个居中轮轴。端头桥横移后倒行，保持车头朝向，不能套双头车的前后两点法。
const reversePoints = new WeakMap()
export function singleHeadPose(route, s) {
  let points = reversePoints.get(route)
  if (!points) {
    points = route.jumps.filter(j => {
      const a = sampleMapRoute(route, j.s - 0.01), b = sampleMapRoute(route, j.s + 0.01)
      return a.dx * b.dx + a.dz * b.dz < 0
    }).map(j => j.s)
    reversePoints.set(route, points)
  }
  const u = wrap(s, route.length), p = sampleMapRoute(route, u)
  let direction = 1
  for (const point of points) if (point <= u) direction *= -1
  return { ...p, direction, heading: Math.atan2(p.dx * direction, p.dz * direction),
    pitch: Math.atan2(p.dy * direction, Math.hypot(p.dx, p.dz)) }
}

// 使用同一组路径步骤计算初始间隔、桥前停车点和离桥释放点。直通也需对准活动轨。
export function planTraffic(plan) {
  const { line, route, items } = plan
  const vehicles = [], blocked = []
  for (const car of lineVehicles(line)) {
    const reason = vehicleIssue(car, line.plateId, plan.vehicleLinks)
    const partId = vehiclePart(car, line.plateId).id
    if (reason) blocked.push({ id: car.id, partId, reason })
    else vehicles.push({ ...car, partId })
  }
  const count = vehicles.length
  const visits = []
  if (!count) return { ...plan, vehicles, blocked, visits, spacing: 0, trialError: '没有适配本线的小车，请在小车管理中核对型号' }
  const longest = Math.max(...vehicles.map(car => mountingPlates(car.partId)[0].lengthMm))
  let spacing = longest + 100, trialError = ''
  if (route) {
    for (const step of route.steps) {
      const item = items[step.instanceIndex]
      if (!['translation', 'dual-transfer', 'end-transfer'].includes(item.moduleId)) continue
      const params = resolveParams(getModule(item.moduleId), item.params)
      const inset = item.moduleId === 'translation' ? (params.length - Math.min(params.opening, params.length - 20)) / 2 : 0
      const start = step.startS + inset, end = step.endS - inset
      const jump = route.jumps.find(j => j.instanceIndex === step.instanceIndex && j.s >= start && j.s <= end)
      if (jump && Math.min(jump.s - start, end - jump.s) < WHEEL_SPAN) {
        trialError = step.instanceId + ' 横移停车点无法容纳前后轮组，请检查轨长及 Mark 位置'
      }
      const from = jump?.bridge.from ?? (['b-through', 'branch-through'].includes(step.variantId) ? 1 : 0)
      const entry = start - WHEEL_SPAN, width = end + WHEEL_SPAN - entry
      visits.push({ id: step.instanceId, entry, width, jump, from })
      spacing = Math.max(spacing, width + 1)
    }
    const required = route.rack ? 2 * route.margin + (count - 1) * spacing : count * spacing
    if (count > 1 && required >= route.length) {
      trialError = '车距不足，' + count + ' 辆车试运行需要轨长大于 ' + Number(required.toFixed(1)) + ' mm'
    }
  }
  return { ...plan, vehicles, blocked, spacing, visits, trialError }
}

function positionRack(fleet) {
  const { route, cars, distance, spacing } = fleet
  cars.forEach((car, i) => {
    car.pose = rackPose(route, distance, i, cars.length, spacing)
    car.s = car.pose.s
  })
}

export function createLineTraffic(plan, cars) {
  const { route, visits, trialError } = plan
  if (!route || trialError) throw Error(trialError || '线路未通')
  if (cars.length !== plan.vehicles.length || cars.some((car,i) => car.vehicleId !== plan.vehicles[i].id)) throw Error('试运行小车与本线适配清单不一致')
  const bridges = new Map(visits.map(visit => [visit.id, { progress: visit.from, owner: null, returning: false }]))
  const fleet = { ...plan, cars, bridges, distance: 0 }
  const start = route.marks.P ? route.marks.P.s + 10 : 0
  cars.forEach((car, index) => {
    car.s = wrap(start + route.length * index / cars.length, route.length)
    car.shuttle = null
    car.waiting = ''
    car.travelled = 0
    for (const visit of visits) {
      if (!inside(visit, car.s, route.length)) continue
      const bridge = bridges.get(visit.id)
      bridge.visit = visit
      bridge.owner = car.vehicleId
      const after = visit.jump && wrap(car.s - visit.entry, route.length) >= visit.jump.s - visit.entry
      bridge.progress = after ? visit.jump.bridge.to : visit.from
    }
  })
  if (route.rack) positionRack(fleet)
  return fleet
}

// 一帧内各车共用前车上一帧位置。前车停车横移时，后车最多行至间距边界。
export function advanceLineTraffic(fleet, dt, speed) {
  const { cars, route, visits, bridges, spacing } = fleet
  if (route.rack) {
    fleet.distance += speed * dt
    positionRack(fleet)
    return
  }
  const total = route.length
  for (const bridge of bridges.values()) {
    if (!bridge.returning) continue
    bridge.time = Math.min(1, bridge.time + dt / RETURN_SEC)
    const { from, to } = bridge.visit.jump.bridge
    bridge.progress = to + (from - to) * ease(bridge.time)
    bridge.returning = bridge.time < 1
  }
  const previous = cars.map(car => car.s)
  cars.forEach((car, i) => {
    car.travelled = 0
    car.waiting = ''
    if (car.shuttle) {
      const { visit } = car.shuttle
      const { from, to } = visit.jump.bridge
      const t = Math.min(1, car.shuttle.t + dt / SHUTTLE_SEC)
      car.shuttle.t = t
      car.shuttle.progress = ease(t)
      bridges.get(visit.id).progress = from + (to - from) * car.shuttle.progress
      if (t >= 1) car.shuttle = null
      return
    }
    let d = speed * dt
    if (cars.length > 1) {
      const space = wrap(previous[(i + 1) % cars.length] - car.s, total) - spacing
      if (space < d) {
        d = Math.max(0, space)
        car.waiting = '等待前车'
      }
    }
    let transfer = null
    for (const visit of visits) {
      const bridge = bridges.get(visit.id)
      const approach = wrap(visit.entry - car.s, total)
      if ((bridge.returning || bridge.owner && (bridge.owner !== car.vehicleId || bridge.visit !== visit)) && approach <= d + 0.5) {
        d = Math.max(0, approach - 0.5)
        car.waiting = '等待切轨 ' + visit.id
      }
      if (!visit.jump) continue
      const toStop = wrap(visit.jump.s - car.s, total)
      if (toStop > 0 && toStop <= d + 1e-8) {
        d = toStop
        transfer = visit
      }
    }
    car.travelled = d
    car.s = (car.s + d) % total
    for (const visit of visits) {
      if (!inside(visit, car.s, total)) continue
      const bridge = bridges.get(visit.id)
      if (bridge.owner === null && !bridge.returning) {
        bridge.owner = car.vehicleId
        bridge.visit = visit
        bridge.progress = visit.from
      }
    }
    if (transfer && Math.abs(car.s - transfer.jump.s) < 1e-8) {
      car.s = transfer.jump.s
      car.waiting = ''
      car.shuttle = { visit: transfer, bridge: transfer.jump.bridge, t: 0, progress: 0 }
    }
  })
  for (const bridge of bridges.values()) {
    if (!bridge.owner) continue
    const owner = cars.find(car => car.vehicleId === bridge.owner)
    if (inside(bridge.visit, owner.s, total)) continue
    bridge.owner = null
    bridge.returning = !!bridge.visit.jump
    bridge.time = 0
  }
}
