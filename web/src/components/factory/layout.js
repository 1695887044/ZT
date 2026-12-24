// 工厂世界坐标用米，Z 向前，车头局部 +Z。轨长与车位均以轨道中心线弧长计算。
export const PI = Math.PI
export const halfX = 11,
  halfZ = 3.4,
  radius = 1.3,
  tangent = halfX - radius
const straight = 2 * tangent,
  side = 2 * (halfZ - radius),
  corner = (radius * PI) / 2
export const halfLoop = straight + 2 * corner + side,
  loop = 2 * halfLoop
export const fork = tangent - 1.4,
  join = tangent + 8.2
export const gate = tangent - 3.1,
  inspect = straight + corner + 0.85,
  source = inspect + halfLoop
export const railY = 0.71,
  highY = 3.46,
  highZ = 0.74,
  gearZ = 6.04
export const east = 13.2,
  west = -13.2
export const bayX = (i) => -6.75 + 1.5 * i
export const gearHalf = 7.455,
  gearSpan = 2 * gearHalf,
  shift = 1.05,
  gearCycle = 2 * (gearSpan + shift)
export const gearGate = gearSpan + shift + gearHalf + 3.1
export const mod = (x, n) => ((x % n) + n) % n
export const sat = (t) => Math.max(0, Math.min(1, t))
export const smooth = (t) => sat(t) ** 2 * (3 - 2 * sat(t))
export const gap = (x, y, n = loop) => mod(y - x, n)
const pose = (x, z, yaw) => ({ x, z, yaw })
export function ringAt(s) {
  s = mod(s, loop)
  if (s >= halfLoop) {
    const p = ringAt(s - halfLoop)
    return pose(-p.x, -p.z, p.yaw - PI)
  }
  if (s < straight) return pose(s - tangent, -halfZ, PI / 2)
  s -= straight
  if (s < corner)
    return pose(
      tangent + radius * Math.sin(s / radius),
      radius - halfZ - radius * Math.cos(s / radius),
      PI / 2 - s / radius
    )
  s -= corner
  if (s < side) return pose(halfX, radius - halfZ + s, 0)
  const a = (s - side) / radius
  return pose(tangent + radius * Math.cos(a), halfZ - radius + radius * Math.sin(a), -a)
}
// 分岔件的 B 口在 (300,452.2) mm，接直线及第二个 R300 弧，出口反向镜像。
const arc = (0.3 * PI) / 2,
  leg = 0.95
export const turn = 2 * arc + leg,
  branch = 2 * turn + join - fork - 1.2
export function branchAt(s) {
  if (s > branch / 2) {
    const p = branchAt(branch - s)
    return pose(fork + join - 2 * tangent - p.x, p.z, PI - p.yaw)
  }
  const x = fork - tangent
  if (s < arc)
    return pose(x + 0.3 * Math.sin(s / 0.3), -halfZ + 0.3 * (1 - Math.cos(s / 0.3)), PI / 2 - s / 0.3)
  if (s < arc + leg) return pose(x + 0.3, -halfZ + 0.3 + s - arc, 0)
  if (s < turn) {
    const a = (s - arc - leg) / 0.3
    return pose(x + 0.6 - 0.3 * Math.cos(a), -halfZ + leg + 0.3 + 0.3 * Math.sin(a), a)
  }
  return pose(x + 0.6 + s - turn, -halfZ + leg + 0.6, PI / 2)
}
export function gearAt(s, sign) {
  const d = s % (gearSpan + shift),
    returning = s >= gearSpan + shift
  const k = sign * (returning ? -1 : 1)
  return pose(
    k * (Math.min(d, gearSpan) - gearHalf),
    -sign * gearZ + k * 0.125 * (2 * smooth((d - gearSpan) / shift) - 1),
    (sign * PI) / 2
  )
}
export function mainAt(car) {
  const p = car.b == null ? ringAt(car.s) : branchAt(car.b)
  if (car.dock) p.z -= car.dock.sign * car.dock.offset
  return p
}

// 以两根轮轴的连线放置车体。R300 转弯时中心要内移，避免机械地将车体中心贴在圆弧上。
export function axlePose(car, switches, wheelbase = 0.2376) {
  const incoming = switches[0].owner === car && switches[0].target && car.s <= fork
  const outgoing = switches[1].owner === car && switches[1].target && car.s >= join
  const b = car.b ?? (incoming ? car.s - fork : outgoing ? branch + car.s - join : null)
  const sample = (d) => {
    if (b == null) return ringAt(car.s + d)
    if (b + d < 0) return ringAt(fork + b + d)
    if (b + d > branch) return ringAt(join + b + d - branch)
    return branchAt(b + d)
  }
  let half = wheelbase / 2,
    front,
    rear
  for (let i = 0; i < 5; i++) {
    front = sample(half)
    rear = sample(-half)
    const error = wheelbase - Math.hypot(front.x - rear.x, front.z - rear.z)
    if (Math.abs(error) < 1e-7) break
    half += error / 2
  }
  const yaw = Math.atan2(front.x - rear.x, front.z - rear.z)
  const p = pose((front.x + rear.x) / 2, (front.z + rear.z) / 2, yaw)
  if (car.dock) p.z -= car.dock.sign * car.dock.offset
  p.front = mod(front.yaw - yaw + PI, 2 * PI) - PI
  p.rear = mod(rear.yaw - yaw + PI, 2 * PI) - PI
  return p
}
