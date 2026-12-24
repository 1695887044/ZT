// 整线布局（纯数值，单位 mm；世界坐标 +X 东、+Z 南、Y 向上）。
//
// 依据：`docs/RGV-3D演示项目记忆.md` 与 t1 复算结论。
//   · R1 右手分岔：公共口朝西进、A 口朝东直出、B 口朝南分岔；
//     一件完整 R300 固定弯把 B 口（向南）接到 z = 972.2 的平行线，出口朝东。
//   · T1 载车平移：两条平行轨的中心距与横移行程都取 972.2，上位线 z = 0、下位线 z = 972.2。
//   · R2 反向合流：同一套三端口件反过来用，A/B 口进、公共口出，并入 z = 2700 的回程。
// 布局排序按任务要求：P 取货 → R1 分岔 → 支线镜像弯 → T1 载车平移 → A/B 卸货工位
//   → R2 反向合流 → 外环回程。
import { curvePorts } from './curveTrack.js'
import { rotationPorts } from './rotationTrack.js'

export const MM = 1 / 180
export const R = 300            // 弯轨圆弧半径
export const T = 220            // 弯轨两端直段
export const HALF_FLANGE = 54   // 翼缘半宽
export const CENTER = 67        // 弯轨端面内收量 (300 + 54 − 220) / 2
export const PITCH = 972.2      // T1 中心距 = 横移行程 = 双线间距

export const X_PICKUP = -550
export const X_R1 = 600
export const X_T1 = 2200
export const X_STATION = 3150
export const X_R2 = 3600
export const X_EAST = 4700
export const X_WEST = -800
export const X_WEST_EDGE = -1320
export const Z_LANE_UP = 0
export const Z_LANE_LOW = PITCH
export const Z_RETURN = 2700
export const T1_LENGTH = 860
export const T1_OPENING = 600
export const LANE_WEST = X_T1 - T1_LENGTH / 2   // 1770
export const LANE_EAST = X_T1 + T1_LENGTH / 2   // 2630
export const BRIDGE_HALF = (T1_OPENING - 4) / 2 // 活动轨半长（596 / 2 = 298）
export const TRANSFER_APPROACH_X = LANE_WEST - 10   // 上桥前的停车位

// 端面坐标（全部由 R/T 与端口表推出，避免手算误差）
export const R1_B = { x: X_R1 + 300, z: 452.2 }             // (900, 452.2)  B 口朝南
export const C1_EXIT_X = X_R1 + 300 + (R + T)               // 1420 镜像弯出口端面
export const C3_ENTRY_X = X_R2 - 220                        // 3380 下位东转入口端面
export const C3_EXIT = { x: X_R2 + 300, z: Z_LANE_LOW + (R + T) }   // (3900, 1492.2)
export const R2_B = { x: X_R2 + 300, z: Z_RETURN - 452.2 }  // (3900, 2247.8) B 口朝北
export const R2_A = { x: X_R2 + 501, z: Z_RETURN }          // (4101, 2700)
export const R2_COMMON = { x: X_R2 - 204, z: Z_RETURN }     // (3396, 2700)
export const NE_ENTRY_X = X_EAST - 520                      // 4180
export const EAST_LOW = R + T                               // 520 东北角出口
export const EAST_HIGH = Z_RETURN - (R + T)                 // 2180 东南角入口

// ---------- 路径构建：直线 + 90° 圆弧 ----------
// 右转：圆心在行进方向右侧，圆弧参数角 da = +π/2；
// 左转：圆心在左侧，da = −π/2。两者都用 (cx + r·cosθ, cz + r·sinθ) 采样。
class PathBuilder {
  constructor(x, z, dx, dz) {
    this.x = x
    this.z = z
    this.dx = dx
    this.dz = dz
    this.segments = []
    this.marks = {}
    this.total = 0
  }

  mark(name) {
    this.marks[name] = { s: this.total, x: this.x, z: this.z }
    return this
  }

  lineTo(x, z) {
    const dx = x - this.x
    const dz = z - this.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-9) return this
    const ux = dx / len
    const uz = dz / len
    this.segments.push({ kind: 'line', x0: this.x, z0: this.z, dx: ux, dz: uz, len, s0: this.total })
    this.total += len
    this.x = x
    this.z = z
    this.dx = ux
    this.dz = uz
    return this
  }

  arc(turn) {
    const sign = turn === 'left' ? -1 : 1
    // right(d) = (−dz, dx)，left(d) = −right(d)
    const cx = this.x + sign * -this.dz * R
    const cz = this.z + sign * this.dx * R
    const a0 = Math.atan2(this.z - cz, this.x - cx)
    const da = sign * Math.PI / 2
    const a1 = a0 + da
    const ex = cx + R * Math.cos(a1)
    const ez = cz + R * Math.sin(a1)
    const len = R * Math.abs(da)
    this.segments.push({ kind: 'arc', cx, cz, r: R, a0, da, x0: this.x, z0: this.z, x1: ex, z1: ez, len, s0: this.total })
    this.total += len
    this.dx = da > 0 ? -Math.sin(a1) : Math.sin(a1)
    this.dz = da > 0 ? Math.cos(a1) : -Math.cos(a1)
    this.x = ex
    this.z = ez
    return this
  }

  // 载车横移：路径长度不增加，只把后续起点换到另一条平行线。
  transfer(name, zNew) {
    this.marks[name] = { s: this.total, x: this.x, z: this.z, zTo: zNew }
    this.z = zNew
    return this
  }

  // R1 分支弧（三端口件内部）：分支点 → 绕圆心 90° → B 口直段。
  rotationBranch(centerX, centerZ, outX, outZ) {
    const a0 = Math.atan2(this.z - centerZ, this.x - centerX)
    const da = Math.PI / 2
    const a1 = a0 + da
    const ex = centerX + R * Math.cos(a1)
    const ez = centerZ + R * Math.sin(a1)
    this.segments.push({ kind: 'arc', cx: centerX, cz: centerZ, r: R, a0, da, x0: this.x, z0: this.z, x1: ex, z1: ez, len: R * Math.PI / 2, s0: this.total })
    this.total += R * Math.PI / 2
    this.dx = outX
    this.dz = outZ
    this.x = ex
    this.z = ez
    return this
  }
}

function finish(p) {
  return { segments: p.segments, marks: p.marks, length: p.total }
}

// 回程西段：外环顺时针的西南角、西边、西北角，终点回到北线 (−800, 0)。
function appendReturn(p) {
  p.lineTo(X_WEST, Z_RETURN)
  p.lineTo(X_WEST - T, Z_RETURN)            // (−1020, 2700) 西南角入口切点
  p.arc('right')
  p.lineTo(X_WEST_EDGE, Z_RETURN - R)       // (−1320, 2400) 出口切点
  p.lineTo(X_WEST_EDGE, Z_RETURN - R - T)   // (−1320, 2180) 出口面
  p.lineTo(X_WEST_EDGE, R + T)              // 西边到 (−1320, 520) 入口面
  p.lineTo(X_WEST_EDGE, R)                  // (−1320, 300) 入口切点
  p.arc('right')
  p.lineTo(X_WEST_EDGE + R, 0)              // (−1020, 0) 出口切点
  p.lineTo(X_WEST, 0)                       // (−800, 0) 出口面，回到北线
  return p
}

/**
 * 01 号车路线（外环顺时针 + 支线）：P → R1 直行 → T1 上位载车横移下位
 * → 卸货站 A（下位）→ 东转南下 → R2 分支汇入 → 回程 → P。
 */
export function buildRoute01() {
  const p = new PathBuilder(X_WEST, Z_LANE_UP, 1, 0)
  p.lineTo(X_PICKUP, Z_LANE_UP).mark('pickup')
  p.lineTo(X_R1 - 204, Z_LANE_UP).mark('r1In')
  p.lineTo(X_R1 + 501, Z_LANE_UP).mark('r1Out')      // A 口直出
  p.lineTo(TRANSFER_APPROACH_X, Z_LANE_UP).mark('approach')
  p.lineTo(X_T1, Z_LANE_UP).mark('board')
  p.transfer('xfer', Z_LANE_LOW)
  p.lineTo(X_STATION, Z_LANE_LOW).mark('station')
  p.lineTo(X_R2 - 220, Z_LANE_LOW).mark('c3In')      // 3380
  p.lineTo(X_R2 - 220 + T, Z_LANE_LOW)               // 3600 入口切点
  p.arc('right')                                     // 东 → 南
  p.lineTo(X_R2 + 300, Z_LANE_LOW + R + T)           // (3900, 1492.2) 出口面
  p.lineTo(X_R2 + 300, Z_RETURN - 452.2).mark('r2In') // R2 B 口 (3900, 2247.8)
  p.lineTo(X_R2 + 300, Z_RETURN - 300)               // R2 分支入口切点 (3900, 2400)
  p.arc('right')                                     // 南 → 西
  p.lineTo(X_R2 - 204, Z_RETURN).mark('r2Out')       // 公共口 (3396, 2700)
  appendReturn(p)
  p.mark('lapEnd')
  return finish(p)
}

/**
 * 02 号车路线（外环顺时针 + 直行段）：P → R1 右手分岔 → 支线镜像弯 → T1 下位载车横移上位
 * → 卸货站 B（上位）→ 东边 → 回程经 R2 直通（A 口 → 公共口）→ P。
 */
export function buildRoute02() {
  const p = new PathBuilder(X_WEST, Z_LANE_UP, 1, 0)
  p.lineTo(X_PICKUP, Z_LANE_UP).mark('pickup')
  p.lineTo(X_R1 - 204, Z_LANE_UP).mark('r1In')
  p.lineTo(X_R1, Z_LANE_UP)                          // 分支点 (600, 0)
  p.rotationBranch(X_R1, R, 0, 1)                    // 绕 (600, 300) 右转 → (900, 300)
  p.lineTo(X_R1 + 300, 452.2).mark('r1Out')          // B 口端面 (900, 452.2)
  p.lineTo(X_R1 + 300, 452.2 + T)                    // 镜像弯入口切点 (900, 672.2)
  p.arc('left')                                      // 南 → 东
  p.lineTo(C1_EXIT_X, Z_LANE_LOW)                     // 出口面 (1420, 972.2)
  p.lineTo(TRANSFER_APPROACH_X, Z_LANE_LOW).mark('approach')
  p.lineTo(X_T1, Z_LANE_LOW).mark('board')
  p.transfer('xfer', Z_LANE_UP)
  p.lineTo(X_STATION, Z_LANE_UP).mark('station')
  p.lineTo(X_EAST - 520, Z_LANE_UP).mark('neIn')     // 4180 东北角入口面
  p.lineTo(X_EAST - 520 + T, Z_LANE_UP)              // 4400 入口切点
  p.arc('right')                                     // 东 → 南
  p.lineTo(X_EAST, EAST_LOW)                         // (4700, 520) 出口面
  p.lineTo(X_EAST, Z_RETURN - 520).mark('seIn')      // 4700, 2180 东南角入口面
  p.lineTo(X_EAST, Z_RETURN - 520 + T)               // 4700, 2400 入口切点
  p.arc('right')                                     // 南 → 西
  p.lineTo(X_EAST - 520, Z_RETURN)                   // (4180, 2700) 出口面
  p.lineTo(X_R2 + 501, Z_RETURN).mark('r2In')        // R2 A 口 (4101, 2700)
  p.lineTo(X_R2 - 204, Z_RETURN).mark('r2Out')       // 公共口 (3396, 2700)
  appendReturn(p)
  p.mark('lapEnd')
  return finish(p)
}

/** 按弧长采样：返回位置与切向（单位向量）。 */
export function sampleRoute(route, s) {
  const total = route.length
  let u = s % total
  if (u < 0) u += total
  for (const seg of route.segments) {
    if (u > seg.len && seg.len > 0) {
      u -= seg.len
      continue
    }
    if (seg.kind === 'line') {
      return { x: seg.x0 + seg.dx * u, z: seg.z0 + seg.dz * u, dx: seg.dx, dz: seg.dz }
    }
    const a = seg.a0 + (u / seg.r) * Math.sign(seg.da)
    const dx = seg.da > 0 ? -Math.sin(a) : Math.sin(a)
    const dz = seg.da > 0 ? Math.cos(a) : -Math.cos(a)
    return { x: seg.cx + seg.r * Math.cos(a), z: seg.cz + seg.r * Math.sin(a), dx, dz }
  }
  const last = route.segments[route.segments.length - 1]
  return { x: last.x1 ?? last.cx, z: last.z1 ?? last.cz, dx: last.dx ?? 1, dz: last.dz ?? 0 }
}

/** 把目标标记换算成不小于当前 s 的行程（环线首尾相接）。 */
export function advanceTo(route, sNow, markName) {
  const target = route.marks[markName].s
  const total = route.length
  let s = target
  while (s < sNow - 1e-6) s += total
  return s
}

// ---------- 部件摆放表（渲染用）----------
/** 弯轨摆放：端面点 + 进入方向 → 部件坐标与绕 Y 旋转角。 */
export function placeCurve(hand, entryX, entryZ, dirX, dirZ) {
  const ports = curvePorts(hand)
  const rot = Math.atan2(dirX, dirZ)
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  // three.js 的 Ry(rot)：(x, z) → (x·cos + z·sin, −x·sin + z·cos)
  const lx = ports.entry.x * cos + ports.entry.z * sin
  const lz = -ports.entry.x * sin + ports.entry.z * cos
  return { x: entryX - lx, z: entryZ - lz, rot, hand, ports }
}

export const STRAIGHTS = [
  { name: '北线西段', x0: X_WEST, z0: 0, x1: X_R1 - 204, z1: 0 },
  { name: '北线中段', x0: X_R1 + 501, z0: 0, x1: LANE_WEST, z1: 0 },
  { name: '北线东段', x0: LANE_EAST, z0: 0, x1: X_EAST - 520, z1: 0 },
  { name: '下位西段', x0: C1_EXIT_X, z0: Z_LANE_LOW, x1: LANE_WEST, z1: Z_LANE_LOW },
  { name: '下位东段', x0: LANE_EAST, z0: Z_LANE_LOW, x1: X_R2 - 220, z1: Z_LANE_LOW },
  { name: '回程西段', x0: X_WEST, z0: Z_RETURN, x1: X_R2 - 204, z1: Z_RETURN },
  { name: '回程东段', x0: X_R2 + 501, z0: Z_RETURN, x1: X_EAST - 520, z1: Z_RETURN },
  { name: '东边', x0: X_EAST, z0: EAST_LOW, x1: X_EAST, z1: EAST_HIGH },
  { name: '西边', x0: X_WEST_EDGE, z0: R + T, x1: X_WEST_EDGE, z1: EAST_HIGH },
  { name: '支线下行', x0: X_R2 + 300, z0: C3_EXIT.z, x1: X_R2 + 300, z1: Z_RETURN - 452.2 }
]

export const CURVES = [
  { name: 'C1 支线镜像弯', hand: 'left', entryX: X_R1 + 300, entryZ: 452.2, dirX: 0, dirZ: 1 },
  { name: 'C3 下位东转', hand: 'right', entryX: X_R2 - 220, entryZ: Z_LANE_LOW, dirX: 1, dirZ: 0 },
  { name: '东北角', hand: 'right', entryX: X_EAST - 520, entryZ: 0, dirX: 1, dirZ: 0 },
  { name: '东南角', hand: 'right', entryX: X_EAST, entryZ: Z_RETURN - 520, dirX: 0, dirZ: 1 },
  { name: '西南角', hand: 'right', entryX: X_WEST, entryZ: Z_RETURN, dirX: -1, dirZ: 0 },
  { name: '西北角', hand: 'right', entryX: X_WEST_EDGE, entryZ: R + T, dirX: 0, dirZ: -1 }
].map(c => ({ ...c, ...placeCurve(c.hand, c.entryX, c.entryZ, c.dirX, c.dirZ) }))

export const ROTATIONS = [
  { name: 'R1 右手分岔', hand: 'right', x: X_R1, z: 0, rot: 0, ports: rotationPorts('right') },
  { name: 'R2 反向合流', hand: 'left', x: X_R2, z: Z_RETURN, rot: -Math.PI / 2, ports: rotationPorts('left') }
]

export const TRANSLATION = { name: 'T1 载车平移', x: X_T1, z: Z_LANE_LOW / 2, rot: Math.PI / 2, pitch: PITCH }

// 工位与标签
export const STATIONS = [
  { key: 'P', label: 'P 取货', x: X_PICKUP, z: Z_LANE_UP, tone: '#0ea5e9' },
  { key: 'A', label: 'A 卸货', x: X_STATION, z: Z_LANE_LOW, tone: '#f59e0b' },
  { key: 'B', label: 'B 卸货', x: X_STATION, z: Z_LANE_UP, tone: '#10b981' }
]

export const LAYOUT_BOUNDS = {
  minX: X_WEST_EDGE - HALF_FLANGE,
  maxX: X_EAST + HALF_FLANGE,
  minZ: Z_LANE_UP - HALF_FLANGE - 220,
  maxZ: Z_RETURN + HALF_FLANGE
}
