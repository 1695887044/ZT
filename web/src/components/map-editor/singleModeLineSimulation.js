// 独立「单模线」纯拓扑/节拍仿真。
// 这是演示用的闭环跟驰 + 端头切轨独占模型，不代表现场机械可行性、安全联锁或真实 PLC 节拍。
import {
  SINGLE_MODE_LINE_LAYOUT,
  SINGLE_MODE_LINE_STATIONS,
  singleModeAdjacentTravelSeconds
} from '../track-models/singleModeLineLayout.js'

const EPS = 1e-6
const CAR_TONES = ['#38bdf8', '#22c55e', '#f59e0b', '#a78bfa', '#fb7185', '#14b8a6', '#eab308', '#60a5fa', '#f97316', '#c084fc', '#34d399']

function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

function positiveMod(value, total) {
  let result = value % total
  if (result < 0) result += total
  return result
}

function forwardDistance(fromS, toS, total) {
  return positiveMod(toS - fromS, total)
}

/**
 * 创建一个可重复、确定性的单模线仿真。
 * 车辆以等相位起步；可选预热只用于消除起步瞬态，预热后时间/统计归零。
 */
export function createSingleModeSimulation({
  route,
  instances = [],
  layout = SINGLE_MODE_LINE_LAYOUT,
  vehicleCount = layout.vehicleCount,
  speed = layout.speedMmPerSec,
  shiftSeconds = layout.shiftSeconds,
  resetSeconds = layout.resetSeconds,
  carLength = layout.vehicleLengthMm,
  minGap = layout.minGapMm,
  startOffset = null,
  warmupSeconds = layout.warmupSeconds ?? 0
} = {}) {
  if (!route || !(route.length > 0)) throw new Error('单模线仿真需要一条闭合路线。')
  const total = route.length
  const count = Math.max(1, Math.floor(vehicleCount))
  const spacing = total / count
  const minCenterGap = carLength + minGap
  const guardDistance = layout.transferLengthMm / 2 + carLength / 2 + 0.5
  const stations = SINGLE_MODE_LINE_STATIONS

  const transfers = route.jumps.map((jump, transferIndex) => ({
    transferIndex,
    jumpIndex: transferIndex,
    instanceId: instances[jump.instanceIndex]?.id ?? null,
    jumpS: jump.s,
    from: jump.bridge?.from ?? 0,
    to: jump.bridge?.to ?? 1,
    progress: jump.bridge?.from ?? 0,
    mode: 'ready',
    owner: null,
    timer: 0,
    shiftsCompleted: 0,
    resetCompleted: 0
  }))

  // 稳态时间相位：每辆车在环线上相差 T/11 秒（含横移等待），而不是按空间等间距，
  // 否则 11 辆车会在某一处累积成 5 秒以上的车头空档。以下把“周期时间”映射回弧长 s。
  const cycleDuration = total / speed + transfers.length * shiftSeconds
  const orderedJumps = route.jumps
    .map((jump, index) => ({ s: jump.s, index }))
    .sort((a, b) => a.s - b.s)
  const dwellWindows = []
  {
    let cursorS = 0
    let cursorTime = 0
    for (const item of orderedJumps) {
      cursorTime += Math.max(0, item.s - cursorS) / speed
      dwellWindows.push({ start: cursorTime, end: cursorTime + shiftSeconds })
      cursorTime += shiftSeconds
      cursorS = item.s
    }
  }
  function sAtCycleTime(uRaw) {
    let u = positiveMod(uRaw, cycleDuration)
    let cursorS = 0
    let cursorTime = 0
    for (const item of orderedJumps) {
      const travelTime = Math.max(0, item.s - cursorS) / speed
      if (u < cursorTime + travelTime - EPS) return cursorS + (u - cursorTime) * speed
      cursorTime += travelTime
      if (u < cursorTime + shiftSeconds - EPS) return item.s
      cursorTime += shiftSeconds
      cursorS = item.s
    }
    return Math.min(total - EPS, cursorS + Math.max(0, u - cursorTime) * speed)
  }
  let steadyPhase = null
  if (startOffset == null && dwellWindows.length && count > 0) {
    const slot = cycleDuration / count
    for (let candidate = 0; candidate < slot; candidate += 0.01) {
      let clear = true
      for (let index = 0; index < count && clear; index++) {
        const u = candidate + index * slot
        for (const window of dwellWindows) {
          if (u >= window.start - 0.05 && u <= window.end + 0.05) { clear = false; break }
        }
      }
      if (clear) { steadyPhase = candidate; break }
    }
  }
  const slotDuration = cycleDuration / count

  const sim = {
    route,
    instances,
    layout,
    stations,
    time: 0,
    routeLength: total,
    speed,
    shiftSeconds,
    resetSeconds,
    carLength,
    minGap,
    minCenterGap,
    guardDistance,
    spacing,
    transfers,
    cars: Array.from({ length: count }, (_, index) => ({
      index,
      id: `car-${String(index + 1).padStart(2, '0')}`,
      tone: CAR_TONES[index % CAR_TONES.length],
      s: steadyPhase != null
        ? positiveMod(sAtCycleTime(steadyPhase + index * slotDuration), total)
        : positiveMod((startOffset ?? 0) + index * spacing, total),
      state: 'running',
      reservedTransfer: null,
      shuttle: null,
      stoppedFor: null,
      lapsCompleted: 0,
      lapStartTime: 0,
      lastWrapTime: null,
      lastLapSeconds: null,
      totalWaitSeconds: 0
    })),
    lapTimes: [],
    stationPassTimes: stations.map(() => []),
    stationHeadways: [],
    maxStationHeadwaySeconds: null,
    requests: [],
    activeRequest: null,
    lastCompletedRequest: null
  }

  if (warmupSeconds > 0) {
    const warmupElapsed = sim.time + warmupSeconds
    let remaining = warmupSeconds
    while (remaining > EPS) {
      const step = Math.min(remaining, 1 / 60)
      advance(sim, step, false)
      remaining -= step
    }
    sim.time = 0
    sim.lapTimes = []
    sim.stationPassTimes = stations.map(() => [])
    sim.stationHeadways = []
    sim.maxStationHeadwaySeconds = null
    for (const transfer of sim.transfers) {
      transfer.shiftsCompleted = 0
      transfer.resetCompleted = 0
    }
    for (const car of sim.cars) {
      car.lapsCompleted = 0
      // 预热结束时车可能在一圈的中途；把上次过线时刻平移到负时间，下一次过线仍能测出完整一圈。
      car.lapStartTime = (car.lastWrapTime ?? 0) - warmupElapsed
      car.lastLapSeconds = null
      car.totalWaitSeconds = 0
    }
  }
  return sim
}

function releaseTransferIfClear(sim, car) {
  if (car.reservedTransfer == null) return
  const transfer = sim.transfers[car.reservedTransfer]
  if (!transfer || transfer.owner !== car.index) return
  if (transfer.mode === 'shifting') return
  const traveled = forwardDistance(transfer.jumpS, car.s, sim.routeLength)
  // 出口净空距离大于入口 guardDistance；限定在半圈以内，避免把“刚回到跳点”误判为已离开。
  if (traveled >= sim.guardDistance - EPS && traveled < sim.routeLength / 2) {
    transfer.owner = null
    transfer.mode = 'returning'
    transfer.timer = 0
    car.reservedTransfer = null
  }
}

function recordProgress(sim, car, oldS, newS, newTime) {
  const total = sim.routeLength
  for (let index = 0; index < sim.stations.length; index++) {
    const station = sim.stations[index]
    const passed = newS >= oldS
      ? oldS < station.routeS - EPS && station.routeS <= newS + EPS
      : (station.routeS > oldS + EPS || station.routeS <= newS + EPS)
    if (!passed) continue
    const times = sim.stationPassTimes[index]
    const previous = times[times.length - 1]
    times.push(newTime)
    if (previous != null) {
      const gap = newTime - previous
      sim.stationHeadways.push({ stationIndex: index, gapSeconds: gap, time: newTime })
      sim.maxStationHeadwaySeconds = Math.max(sim.maxStationHeadwaySeconds ?? 0, gap)
    }
    for (const request of sim.requests) {
      if (request.completed || request.assignedCarIndex !== car.index || request.stationIndex !== index) continue
      request.completed = true
      request.completedAt = newTime
        request.responseSeconds = Math.max(0, newTime - request.requestedAt)
        sim.lastCompletedRequest = request
        if (sim.activeRequest && sim.activeRequest.id === request.id) sim.activeRequest = null
    }
  }
  if (oldS + (newS >= oldS ? newS - oldS : total - oldS + newS) >= total - EPS) {
    // 调用方仅在发生环绕时传入 newTime 的环绕标记，由 advanceCar 处理圈时。
  }
}

function beginShift(sim, car, transfer) {
  const jump = sim.route.jumps[transfer.jumpIndex]
  const before = sampleMapRouteLocal(sim.route, jump.s - 0.01)
  car.state = 'shifting'
  car.s = transfer.jumpS
  car.stoppedFor = null
  car.shuttle = {
    transferIndex: transfer.transferIndex,
    t: 0,
    from: transfer.from,
    to: transfer.to,
    heading: Math.atan2(before.dx, before.dz)
  }
  transfer.mode = 'shifting'
  transfer.owner = car.index
  transfer.timer = 0
  transfer.progress = transfer.from
}

function advanceCar(sim, car, h, newTime) {
  const total = sim.routeLength
  let remaining = sim.speed * h
  if (remaining <= EPS) return

  // 先找环线上最近的前车（按 s 的前向距离），保持最小中心距，不跨车。
  let gapAhead = Infinity
  for (const other of sim.cars) {
    if (other.index === car.index) continue
    const distance = forwardDistance(car.s, other.s, total)
    if (distance > EPS && distance < gapAhead) gapAhead = distance
  }
  let allowed = Number.isFinite(gapAhead) ? Math.max(0, gapAhead - sim.minCenterGap) : remaining
  let move = Math.min(remaining, allowed)
  let blocked = false

  // 找前方最近且尚未驶过的端头切轨。驶出后 reservedTransfer 仍指向它，直到越过出口净空才释放。
  let nextTransfer = null
  let distanceToJump = Infinity
  for (const transfer of sim.transfers) {
    const distance = forwardDistance(car.s, transfer.jumpS, total)
    if (distance <= EPS && car.reservedTransfer === transfer.transferIndex) continue
    if (distance < distanceToJump) {
      distanceToJump = distance
      nextTransfer = transfer
    }
  }

  if (nextTransfer) {
    const transfer = nextTransfer
    if (car.reservedTransfer === transfer.transferIndex) {
      if (distanceToJump <= move + EPS && distanceToJump <= remaining + EPS) {
        beginShift(sim, car, transfer)
        return
      }
      move = Math.min(move, distanceToJump)
    } else if (distanceToJump > EPS) {
      // 等相位起步时可能有车恰好位于入口 guard 内；此时同样必须先预约，绝不无预约闯入独占区。
      const toGuard = Math.max(0, distanceToJump - sim.guardDistance)
      if (toGuard <= EPS || move >= toGuard - EPS) {
        const ready = transfer.mode === 'ready' && transfer.owner === null && Math.abs(transfer.progress - transfer.from) < EPS
        if (ready) {
          transfer.owner = car.index
          transfer.mode = 'occupied'
          transfer.timer = 0
          car.reservedTransfer = transfer.transferIndex
          if (distanceToJump <= move + EPS && distanceToJump <= remaining + EPS) {
            beginShift(sim, car, transfer)
            return
          }
          move = Math.min(move, distanceToJump)
        } else {
          move = Math.min(move, toGuard)
          blocked = true
        }
      }
    }
  }

  if (move < -EPS) move = 0
  if (blocked) car.stoppedFor = nextTransfer.transferIndex
  else car.stoppedFor = null
  if (car.stoppedFor != null) car.totalWaitSeconds += h
  if (move <= EPS) return
  move = Math.max(0, Math.min(move, remaining))

  const oldS = car.s
  const rawS = oldS + move
  const wrapped = rawS >= total - EPS
  const newS = wrapped ? rawS - total : rawS
  car.s = newS
  recordProgress(sim, car, oldS, newS, newTime)
  if (wrapped) {
    car.lapsCompleted += 1
    car.lastLapSeconds = newTime - car.lapStartTime
    car.lapStartTime = newTime
    car.lastWrapTime = newTime
    sim.lapTimes.push(car.lastLapSeconds)
  }
  releaseTransferIfClear(sim, car)
}

function advance(sim, h, record) {
  const newTime = sim.time + h

  // 空载切轨先回位；只有 progress 精确回到起点才允许再次预约。
  for (const transfer of sim.transfers) {
    if (transfer.owner !== null || transfer.mode !== 'returning') continue
    transfer.timer += h
    const p = Math.min(1, transfer.timer / Math.max(EPS, sim.resetSeconds))
    transfer.progress = transfer.to + (transfer.from - transfer.to) * smoothstep(p)
    if (p >= 1 - EPS) {
      transfer.progress = transfer.from
      transfer.mode = 'ready'
      transfer.timer = 0
      transfer.resetCompleted += 1
    }
  }

  // 正在横移的载车保持独占，按 smoothstep 从 bridge.from 到 bridge.to。
  for (const car of sim.cars) {
    if (car.state !== 'shifting' || !car.shuttle) continue
    const transfer = sim.transfers[car.shuttle.transferIndex]
    car.shuttle.t = Math.min(1, car.shuttle.t + h / Math.max(EPS, sim.shiftSeconds))
    transfer.timer = car.shuttle.t * sim.shiftSeconds
    const e = smoothstep(car.shuttle.t)
    transfer.progress = car.shuttle.from + (car.shuttle.to - car.shuttle.from) * e
    if (car.shuttle.t >= 1 - EPS) {
      transfer.progress = car.shuttle.to
      transfer.mode = 'occupied'
      transfer.owner = car.index
      transfer.shiftsCompleted += 1
      car.state = 'running'
      car.s = transfer.jumpS
      car.shuttle = null
    }
  }

  // 从 s 最大的车开始推进，队列前车先走，后车随后按新的安全间距约束。
  const order = [...sim.cars].sort((a, b) => b.s - a.s)
  for (const car of order) {
    if (car.state === 'running') advanceCar(sim, car, h, newTime)
  }
  sim.time = newTime
  if (!record) return
}

/** 推进仿真 dt 秒；内部固定子步 ≤ 1/60 s，避免大 dt 穿透跟驰/独占判断。 */
export function stepSingleModeSimulation(sim, dt) {
  if (!sim || !(dt > 0)) return sim
  let remaining = Math.min(Number(dt) || 0, 30)
  while (remaining > EPS) {
    const step = Math.min(remaining, 1 / 60)
    advance(sim, step, true)
    remaining -= step
  }
  return sim
}

function sampleMapRouteLocal(route, s) {
  // 与 trackRegistry.sampleMapRoute 相同的最小采样实现，避免纯仿真反向依赖注册表形成环。
  const total = route.length
  let u = s % total
  if (u < 0) u += total
  let segment = null
  for (const candidate of route.segments) {
    if (candidate.kind !== 'line') continue
    if (u >= candidate.s0 - EPS && u <= candidate.s0 + candidate.len + EPS) segment = candidate
  }
  if (!segment) {
    for (let i = route.segments.length - 1; i >= 0; i--) {
      if (route.segments[i].kind === 'line') { segment = route.segments[i]; break }
    }
  }
  if (!segment) return { x: 0, z: 0, dx: 1, dz: 0 }
  const local = Math.max(0, Math.min(segment.len, u - segment.s0))
  return { x: segment.x0 + segment.dx * local, z: segment.z0 + segment.dz * local, dx: segment.dx, dz: segment.dz }
}

/** 返回当前每辆车的世界位置、朝向与状态（不修改仿真）。 */
export function sampleSingleModeVehicles(sim) {
  return sim.cars.map((car) => {
    if (car.state === 'shifting' && car.shuttle) {
      const transfer = sim.transfers[car.shuttle.transferIndex]
      const jump = sim.route.jumps[transfer.jumpIndex]
      const e = smoothstep(car.shuttle.t)
      return {
        index: car.index,
        id: car.id,
        tone: car.tone,
        x: jump.x + (jump.to.x - jump.x) * e,
        z: jump.z + (jump.to.z - jump.z) * e,
        heading: car.shuttle.heading,
        state: 'shifting',
        transferInstanceId: transfer.instanceId,
        transferProgress: transfer.progress,
        stopLabel: transfer.progress < 0.5 ? '1 号位' : '2 号位',
        s: car.s,
        lapsCompleted: car.lapsCompleted,
        lastLapSeconds: car.lastLapSeconds,
        waiting: false
      }
    }
    const p = sampleMapRouteLocal(sim.route, car.s)
    const transfer = car.reservedTransfer != null ? sim.transfers[car.reservedTransfer] : null
    return {
      index: car.index,
      id: car.id,
      tone: car.tone,
      x: p.x,
      z: p.z,
      heading: Math.atan2(p.dx, p.dz),
      state: car.stoppedFor != null ? 'waiting' : 'running',
      transferInstanceId: transfer?.instanceId ?? null,
      transferProgress: transfer?.progress ?? null,
      stopLabel: transfer ? (transfer.progress < 0.5 ? '1 号位' : '2 号位') : null,
      s: car.s,
      lapsCompleted: car.lapsCompleted,
      lastLapSeconds: car.lastLapSeconds,
      waiting: car.stoppedFor != null
    }
  })
}

/** 主动请求工位服务：选择环线上最近的一辆在线车，不打断正在横移的独占车辆。 */
export function requestSingleModeStation(sim, stationIndex) {
  const station = sim.stations[stationIndex]
  if (!station) return null
  let assigned = null
  let bestDistance = Infinity
  for (const car of sim.cars) {
    const distance = forwardDistance(car.s, station.routeS, sim.routeLength)
    if (distance < bestDistance) {
      bestDistance = distance
      assigned = car
    }
  }
  const request = {
    id: sim.requests.length + 1,
    stationIndex,
    stationId: station.id,
    requestedAt: sim.time,
    assignedCarIndex: assigned.index,
    assignedCarId: assigned.id,
    distanceMm: bestDistance,
    completed: false,
    completedAt: null,
    responseSeconds: null
  }
  sim.requests.push(request)
  sim.activeRequest = request
  return request
}

/** 汇总实时/理论节拍；返回的是仿真时间口径，不是现场实测节拍。 */
export function computeSingleModeMetrics(sim) {
  const layout = sim.layout
  const theoreticalLapSeconds = sim.routeLength / sim.speed + sim.transfers.length * sim.shiftSeconds
  const theoreticalStationHeadwaySeconds = theoreticalLapSeconds / sim.cars.length
  const completed = sim.requests.filter((request) => request.completed)
  const responses = completed.map((request) => request.responseSeconds)
  const adjacent = singleModeAdjacentTravelSeconds()
  const maxAdjacentStationSeconds = Math.max(...adjacent.map((item) => item.seconds))
  const maxAnyStationTravelSeconds = (Math.max(...layout.stationX) - Math.min(...layout.stationX)) / sim.speed
  const lastLap = sim.lapTimes.length ? sim.lapTimes[sim.lapTimes.length - 1] : null
  return {
    onlineCount: sim.cars.length,
    vehicleCount: sim.cars.length,
    routeLengthMm: sim.routeLength,
    theoreticalLapSeconds,
    lastLapSeconds: lastLap,
    maxLapSeconds: sim.lapTimes.length ? Math.max(...sim.lapTimes) : null,
    theoreticalStationHeadwaySeconds,
    maxStationHeadwaySeconds: sim.stationHeadways.length
      ? sim.maxStationHeadwaySeconds
      : theoreticalStationHeadwaySeconds,
    maxAdjacentStationSeconds,
    maxAnyStationTravelSeconds,
    requestsCompleted: completed.length,
    lastResponseSeconds: completed.length ? responses[responses.length - 1] : null,
    maxResponseSeconds: completed.length ? Math.max(...responses) : null,
    activeRequest: sim.activeRequest ? { ...sim.activeRequest } : null,
    transfers: sim.transfers.map((transfer) => ({
      instanceId: transfer.instanceId,
      progress: transfer.progress,
      mode: transfer.mode,
      ownerCarId: transfer.owner == null ? null : sim.cars[transfer.owner]?.id ?? null,
      shiftsCompleted: transfer.shiftsCompleted
    }))
  }
}
