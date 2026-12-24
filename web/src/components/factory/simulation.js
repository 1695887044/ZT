// 纯前端离散事件 + 固定小步长跟驰。每只料箱只有一个载体，交接时转移同一对象。
import { HOIST_FIELDS } from '../track-models/hoistSettings.js'
import {
  gap,
  mod,
  sat,
  smooth,
  halfLoop,
  loop,
  gate,
  fork,
  join,
  branch,
  turn,
  source,
  inspect,
  gearHalf,
  gearSpan,
  shift,
  gearCycle,
  gearGate,
  bayX,
  east,
  west
} from './layout.js'

const number = (n) => String(n).padStart(2, '0')
const series = (n, create) => Array.from({ length: n }, (_, i) => create(i))
const record = (s, text) => {
  s.log.unshift({ time: s.time, text })
  s.log.length = Math.min(6, s.log.length)
}
const job = (s, line, station, done = false) => ({
  id: 'BOX-' + String(++s.serial).padStart(4, '0'),
  line,
  station,
  done,
  urgent: false
})
const lineName = (b) => b.line + number(b.station + 1)
export const flags = { full: 'A07 满料', blocked: '质检满位', fault: 'R03 故障', lock: 'A 切轨未到位' }
export function createFactory() {
  const s = {
    time: 0,
    serial: 85,
    log: [],
    flags: {},
    urgent: false,
    next: 0,
    shipped: 0,
    returned: 0,
    processed: 0,
    switches: [fork, join].map((at) => ({ at, owner: null, mode: 0, target: 0 })),
    qc: [],
    empty: [],
    hoist: { id: 'H01', x: east, drop: 0, t: 0, box: null },
    rack: { id: 'Q01', z: -1.25, t: 0, box: null },
    ring: [],
    lines: [],
    lastBox: '',
    lastReturned: ''
  }
  const load = [
    job(s, 'A', 6),
    job(s, 'A', 0, true),
    job(s, 'B', 5, true),
    job(s, 'B', 4, true),
    job(s, 'A', 8, true),
    job(s, 'B', 2),
    null,
    null
  ]
  s.ring = [
    gate - 1.9,
    fork - 0.91,
    join,
    join,
    inspect - 2.3,
    halfLoop + gate - 2.2,
    halfLoop + gate + 7,
    source - 0.9
  ].map((p, i) => ({
    id: 'R' + number(i + 1),
    s: p,
    b: i === 2 ? branch - turn - 1.85 : i === 3 ? branch - turn - 0.3 : null,
    box: load[i],
    speed: 0,
    dock: null,
    wait: 0,
    action: '',
    state: '行驶',
    meters: 0
  }))
  for (const [i, name] of ['A', 'B'].entries()) {
    const line = {
      name,
      sign: i ? -1 : 1,
      gate: gate + i * halfLoop,
      offset: 0,
      servo: 0,
      cylinder: 0,
      owner: null,
      t: 0,
      phase: '主轨接通',
      feed: [],
      out: [job(s, name, i + 3, true)],
      bridges: [0, 1],
      busy: Array(10).fill(0),
      cars: []
    }
    line.cars = series(11, (k) => ({
      id: name + number(k + 1),
      s: mod(0.8 + i * 0.65 + (k * gearCycle) / 11, gearCycle),
      wait: 0,
      box: k % 3 === 0 ? job(s, name, k % 10, k >= 5) : null,
      state: '循环',
      speed: 1.05
    }))
    s.lines.push(line)
  }
  s.qc.push(job(s, 'B', 4, true))
  s.empty.push(job(s, 'A', 2, true))
  record(s, '两条生产线已就绪，R01 正在配送 BOX-0086')
  return s
}
export function event(s, key) {
  if (key === 'restore') {
    s.flags = {}
    record(s, '解除异常，恢复派车与分流')
    return
  }
  if (key === 'urgent') {
    if (s.flags.full || s.urgent) return
    s.urgent = true
    record(s, 'A07 紧急叫料，等待优先派车')
    return
  }
  if (!Object.hasOwn(flags, key)) return
  s.flags[key] = !s.flags[key]
  record(s, (s.flags[key] ? '触发 · ' : '解除 · ') + flags[key])
}
const stopped = (s, c) => s.flags.fault && c.id === 'R03'
const held = (s, b) => s.flags.full && b?.line === 'A' && b.station === 6 && !b.done
export const inBuffer = (s) => s.ring.filter((c) => c.b != null).length
const congestion = (s) => s.flags.blocked || s.qc.length >= 2
function priority(s) {
  if (!s.urgent || s.flags.full) return
  const first = s.ring
    .filter(
      (c) => !stopped(s, c) && !c.dock && !c.wait && c.b == null && c.box && !c.box.done && !c.box.urgent
    )
    .sort((a, b) => gap(a.s, gate) - gap(b.s, gate))[0]
  if (!first) return
  // 已装载的原料可以改派至 A07，绝不改派成品。
  Object.assign(first.box, { line: 'A', station: 6, urgent: true })
  s.urgent = false
  record(s, first.id + ' 优先配送 ' + first.box.id + ' 至 A07')
}
function gearStep(s, l, dt) {
  // 前进及倒行保持同一车头朝向。端头横移有独立行程，车尾离开后空载复位。
  for (const c of l.cars) {
    c.speed = 0
    if (c.wait > 0) {
      c.wait = Math.max(0, c.wait - dt)
      continue
    }
    const b = c.box
    const toGate = gap(c.s, gearGate, gearCycle)
    const target = b && !b.done ? gearHalf + bayX(b.station) : null
    let dist = dt * 1.05
    for (const other of l.cars) if (other !== c) dist = Math.min(dist, gap(c.s, other.s, gearCycle) - 0.51)
    if (dist <= 1e-8) {
      c.state = '等候'
      continue
    }
    if (target != null && !held(s, b) && gap(c.s, target, gearCycle) <= dist) {
      c.s = target
      c.wait = 1.1
      c.state = lineName(b) + ' 加工'
      b.done = true
      l.busy[b.station] = s.time + 1.1
      s.processed++
      record(s, b.id + ' 已送达 ' + lineName(b) + ' 加工')
      continue
    }
    if (toGate <= dist && (b?.done || (!b && l.feed.length))) {
      if (b?.done && l.out.length < 4) {
        l.out.push(b)
        c.box = null
      }
      if (!c.box) {
        const i = l.feed.findIndex((v) => !held(s, v))
        if (i >= 0) c.box = l.feed.splice(i, 1)[0]
      }
      if (c.box !== b) {
        c.s = gearGate
        c.state = '接驳'
        c.wait = 0.85
        continue
      }
    }
    // 同一时间只允许一辆车占用端头活动轨，包含车长和空轨回移时间。
    for (const t of [gearSpan, gearCycle - shift]) {
      const d = gap(c.s, t, gearCycle)
      if (d <= 0.36 + dist && l.cars.some((v) => v !== c && gap(t, v.s, gearCycle) < shift + 0.67))
        dist = Math.max(0, d - 0.36)
    }
    c.s = mod(c.s + dist, gearCycle)
    c.speed = dist / dt
    c.state =
      c.s % (gearSpan + shift) >= gearSpan
        ? '端头横移'
        : dist < 1e-6
          ? '等待端轨'
          : c.s > gearSpan
            ? '倒行'
            : '前进'
  }
  for (const [i, t] of [gearSpan, gearCycle - shift].entries()) {
    const d = Math.min(...l.cars.map((c) => gap(t, c.s, gearCycle)))
    const u = smooth(d / shift) * (1 - smooth((d - shift - 0.36) / 0.3))
    l.bridges[i] = i ? 1 - u : u
  }
}
function dockStep(s, l, dt) {
  const c = l.owner
  if (!c || stopped(s, c)) return
  const two = l.name === 'B',
    out = two ? 2.2 : 1.1,
    end = out + 3.5
  const clear = !s.ring.some(
    (v) => v !== c && v.b == null && Math.min(gap(v.s, l.gate), gap(l.gate, v.s)) < 0.93
  )
  const old = l.t
  if (old < end) l.t = Math.min(old + dt, end)
  else if (clear || old > end) l.t += dt
  const t = l.t
  l.servo = smooth(t / 1.1) * (1 - smooth((t - end - (two ? 1.1 : 0)) / 1.1))
  l.cylinder = two ? smooth((t - 1.1) / 1.1) * (1 - smooth((t - end) / 1.1)) : 0
  l.offset = 0.78 * l.servo + 0.54 * l.cylinder
  l.phase =
    t < 1.1 ? '载车横移' : t < out ? '气缸伸出' : t < end ? '副轨通行' : t === end ? '等待主线净空' : '回位'
  c.state = l.name + ' · ' + l.phase
  c.lift = smooth((t - out) / 0.45) * (1 - smooth((t - end + 0.45) / 0.45))
  c.belt = 0
  if (t >= out + 0.45 && t < out + 1.65 && c.box && !c.box.done && !held(s, c.box)) c.belt = 1
  if (old < out + 1.65 && t >= out + 1.65 && c.box && !c.box.done && !held(s, c.box)) {
    const b = c.box
    if (b.urgent) l.feed.unshift(b)
    else l.feed.push(b)
    record(s, c.id + ' → ' + lineName(b) + ' 交料 ' + b.id)
    c.box = null
  }
  if (old < out + 1.8 && t >= out + 1.8 && !c.box && l.out.length) {
    c.box = l.out.shift()
    record(s, c.id + ' 接回成品 ' + c.box.id)
  }
  if (c.box?.done && t >= out + 1.8 && t < out + 3) c.belt = -1

  if (t >= end + out) {
    c.dock = null
    l.owner = null
    l.phase = '主轨接通'
    l.t = 0
    c.lift = 0
    c.belt = 0
  }
}

// 切轨完全对接后才能通过，锁保持到最后一根车轴驶出。
function switchGuard(s, c, sw, d, dist) {
  if (d > 1.12 || (sw.owner === c && sw.mode === sw.target)) return dist
  if (!sw.owner) {
    sw.owner = c
    sw.target = Number(
      sw.at === fork ? !!c.box?.done && (congestion(s) || s.time < 10) && inBuffer(s) < 4 : c.b != null
    )
    sw.release = c.meters + d + 1.08
  }
  if (sw.owner !== c || sw.mode !== sw.target) {
    c.state = sw.owner === c ? '切轨对接' : '等待让行'
    return Math.min(dist, Math.max(0, d - 0.88))
  }
  return dist
}
function mainStep(s, c, dt) {
  if (stopped(s, c)) {
    c.state = '故障停车'
    c.speed = 0
    return
  }
  if (c.dock) return
  if (c.wait > 0) {
    c.speed = 0
    c.wait = Math.max(0, c.wait - dt)
    if (c.wait === 0 && c.action === 'unload') {
      s.qc.push(c.box)
      c.box = null
      c.action = ''
    }
    return
  }
  c.state =
    c.b != null ? '缓存支线' : c.box?.done ? '前往质检' : c.box ? '配送 ' + lineName(c.box) : '空车回流'
  const onBranch = c.b != null
  let max = dt * 1.55,
    room = 20
  for (const v of s.ring) {
    if (c === v || onBranch !== (v.b != null) || v.dock?.servo === 1) continue
    const d = onBranch ? v.b - c.b : gap(c.s, v.s)
    if (d > 0) room = Math.min(room, d - (onBranch ? 1.85 : 0.92))
  }
  if (room <= 1e-8) c.state = '跟车等候'
  if (onBranch) {
    if (congestion(s) && c.b <= branch - turn - 0.3) {
      room = Math.min(room, branch - turn - 0.3 - c.b)
      if (room < 1e-6) c.state = '缓存待检'
    }
    max = switchGuard(s, c, s.switches[1], branch - c.b, max)
    if (branch - c.b < 1.1) for (const v of s.ring) if (v.b == null && gap(join, v.s) < 1) max = 0
  } else {
    for (const l of s.lines) {
      const d = gap(c.s, l.gate)
      if (
        (l.owner && (l.servo < 1 || l.t >= (l.name === 'A' ? 4.6 : 5.7))) ||
        (l.name === 'A' && s.flags.lock && !l.owner)
      ) {
        if (!l.owner || l.servo < 1 || d >= 0.95999) room = Math.min(room, d - 0.96)
        if (d < 1.4) c.state = '等待 ' + l.name + ' 切轨'
      }
    }
    for (const sw of s.switches) max = switchGuard(s, c, sw, gap(c.s, sw.at), max)
  }
  // 恒定减速度制约停车距离，剩余净空限制步长。
  const velocity = Math.min(c.speed + 2.1 * dt, Math.sqrt(4.6 * Math.max(0, room)), 1.55)
  let dist = Math.max(0, Math.min(max, velocity * dt, room))
  if (!onBranch) {
    for (const l of s.lines) {
      const d = gap(c.s, l.gate)
      if (
        !l.owner &&
        d > 0 &&
        d <= dist &&
        ((!c.box && l.out.length) ||
          (c.box?.line === l.name && !c.box.done && !held(s, c.box) && l.feed.length < 4))
      ) {
        l.owner = c
        c.dock = l
        l.phase = '停车锁定'
        c.s = l.gate
        c.meters += d
        c.speed = 0
        return
      }
    }
    const pickup = gap(c.s, source),
      drop = gap(c.s, inspect)
    if (!c.box && pickup > 0 && pickup <= dist) {
      const n = s.next++,
        urgent = s.urgent && !s.flags.full
      c.box = job(s, urgent ? 'A' : n % 2 ? 'B' : 'A', urgent ? 6 : Math.floor(n / 2) % 10)
      if (urgent) {
        s.urgent = false
        c.box.urgent = true
      }
      c.state = '原料装车'
      c.wait = 1.4
      dist = pickup
      record(s, c.id + ' 取料 ' + c.box.id + ' → ' + lineName(c.box))
    } else if (c.box?.done && drop > 0 && drop <= dist && !congestion(s)) {
      c.action = 'unload'
      c.state = '质检交料'
      c.wait = 1.35
      dist = drop
    }
  }
  c.speed = dist / dt
  c.meters += dist
  if (onBranch) {
    c.b += dist
    if (c.b >= branch) {
      c.s = join + c.b - branch
      c.b = null
      record(s, c.id + ' 汇入主环')
    }
  } else if (s.switches[0].owner === c && s.switches[0].target && gap(c.s, fork) <= dist) {
    c.b = dist - gap(c.s, fork)
    c.s = fork
    record(s, c.id + ' 驶入缓存支线')
  } else c.s = mod(c.s + dist, loop)
}
function packStep(s, dt) {
  const q = s.rack,
    h = s.hoist
  if (!q.t && s.qc.length && !s.flags.blocked && s.empty.length < 3) {
    q.box = s.qc.shift()
    q.t = dt
  }
  if (q.t) {
    q.t += dt
    q.z = -1.25 + 1.99 * (smooth((q.t - 1) / 2.6) - smooth((q.t - 4.6) / 2.6))
    if (q.t >= 4.3 && q.box) {
      s.shipped++
      s.lastBox = q.box.id
      s.empty.push(q.box)
      record(s, q.box.id + ' 包装入库')
      q.box = null
    }
    if (q.t >= 7.2) q.t = 0
  }
  q.state =
    q.t === 0
      ? s.empty.length >= 3
        ? '回箱位满'
        : '等候质检'
      : q.t < 1
        ? '检测'
        : q.t < 3.6
          ? '成品短驳'
          : q.t < 4.6
            ? '装箱'
            : '返回'
  if (!h.t && s.empty.length) h.t = dt
  if (h.t) {
    h.t += dt
    const t = h.t
    h.drop = HOIST_FIELDS.travel.default * (smooth(t) - smooth(t - 1.25) + smooth(t - 10.5) - smooth(t - 11.75))
    h.x = east + (west - east) * (smooth((t - 2.25) / 8.25) - smooth((t - 12.75) / 8.25))
    if (t >= 1.1 && t < 2 && !h.box) h.box = s.empty.shift()
    if (t >= 11.6 && h.box) {
      s.returned++
      s.lastReturned = h.box.id
      record(s, h.box.id + ' 空箱回库')
      h.box = null
    }
    if (t >= 21) h.t = 0
  }
  h.state = !h.t
    ? '空闲'
    : h.t < 2.25
      ? '下放取箱'
      : h.t < 10.5
        ? '空箱回送'
        : h.t < 12.75
          ? '下放交箱'
          : '空载返回'
}
export function advance(s, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  while (seconds > 1e-9) {
    const dt = Math.min(seconds, 1 / 50)
    seconds -= dt
    s.time += dt
    priority(s)
    for (const l of s.lines) {
      gearStep(s, l, dt)
      dockStep(s, l, dt)
    }
    for (const sw of s.switches) {
      if (sw.owner && sw.owner.meters >= sw.release) sw.owner = null
      sw.mode = sat(sw.mode + Math.sign(sw.target - sw.mode) * dt * 2)
    }
    for (const c of s.ring) mainStep(s, c, dt)
    packStep(s, dt)
  }
}
