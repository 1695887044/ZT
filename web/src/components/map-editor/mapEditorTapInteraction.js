import {
  TAP_STATION_CLEARANCE_MM,
  localDirToWorld,
  normalizeTaps,
  worldToLocalPoint
} from '../track-models/trackRegistry.js'

// 仅用于二维编辑界面的命中/吸附计算；支线是否合法由注册表的
// previewTapBranch/tapCandidateRanges/tapSlotCheck 决定，界面不复制那套规则。
export const TAP_TOOL_ID = 'tap-branch'
export const TAP_TOOL_ENTRY = Object.freeze({
  id: TAP_TOOL_ID,
  uiKind: 'T 形支线',
  tone: '#0ea5e9',
  icon: 'tap'
})

const EPS = 1e-9

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value))
}

function round3(value) {
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? 0 : rounded
}

/** 直轨局部 +Z（整数 z）在俯视世界 X/Z 平面的位置；不含高度差。 */
export function tapRailPointWorld(instance, z) {
  const axis = localDirToWorld(instance, { dirX: 0, dirZ: 1 })
  const x = Number((instance.x + axis.dirX * z).toFixed(6))
  const worldZ = Number((instance.z + axis.dirZ * z).toFixed(6))
  return {
    x: Object.is(x, -0) ? 0 : x,
    z: Object.is(worldZ, -0) ? 0 : worldZ
  }
}

/** 在候选直轨的合法区间里找到包含 z 的区间；端点闭区间。 */
export function tapRangeHit(candidate, z, zTolerance = 0) {
  let best = null
  for (let index = 0; index < (candidate?.ranges?.length || 0); index += 1) {
    const range = candidate.ranges[index]
    const outside = z < range.lo ? range.lo - z : (z > range.hi ? z - range.hi : 0)
    if (outside <= zTolerance + EPS && (!best || outside < best.outside)) {
      best = { index, range, outside, z: clamp(z, range.lo, range.hi) }
    }
  }
  return best
}

/**
 * 在连续合法区段按下时选择初始 T 坐标：靠近刻度（屏幕距离）吸附刻度，
 * 其余位置保留连续坐标；这样区段处处可起笔，又不会把几十个刻度变成独立小靶。
 */
export function snapTapStartZ(candidate, range, rawZ, { scale = 1, tickSnapPx = 8 } = {}) {
  const z = clamp(rawZ, range.lo, range.hi)
  let tick = null
  let tickPx = Infinity
  for (const value of candidate?.ticks || []) {
    if (value < range.lo - EPS || value > range.hi + EPS) continue
    const px = Math.abs(value - z) * scale
    if (px < tickPx) {
      tickPx = px
      tick = value
    }
  }
  if (tick !== null && tickPx <= tickSnapPx + EPS) {
    return { z: tick, tickSnapped: true }
  }
  return { z: round3(z), tickSnapped: false }
}

/**
 * 拖动中决定直轨中段目标（不含端口；端口由界面先按屏幕近邻判断）。
 * 指针必须贴近某条可接驳直轨的连续合法区段才命中；命中后优先取起点的
 * 垂线足（如 m3 中段 → m5 中段自动得到 972.2 mm 垂直支线），垂足不合法才
 * 退回指针在主轨方向的投影。返回值只供预览，不修改实例。
 */
export function findTapCandidateTarget({
  instances,
  candidates,
  pointerWorld,
  originWorld,
  excludeInstanceId = null,
  scale = 1,
  hitHalfPx = 18,
  edgeTolerancePx = 6
}) {
  let best = null
  for (const candidate of candidates || []) {
    if (!candidate?.ranges?.length || candidate.instanceId === excludeInstanceId) continue
    const instance = instances.find((item) => item.id === candidate.instanceId)
    if (!instance) continue
    const pointerLocal = worldToLocalPoint(instance, pointerWorld)
    const perpPx = Math.abs(pointerLocal.x) * scale
    if (perpPx > hitHalfPx + EPS) continue
    const pointerHit = tapRangeHit(candidate, pointerLocal.z, edgeTolerancePx / Math.max(scale, 1e-6))
    if (!pointerHit) continue

    const footLocal = worldToLocalPoint(instance, originWorld)
    const footHit = tapRangeHit(candidate, footLocal.z, 1e-6)
    const chosen = footHit || pointerHit
    const z = round3(clamp(chosen.z, chosen.range.lo, chosen.range.hi))
    const world = tapRailPointWorld(instance, z)
    const result = {
      raw: { type: 'tap', instanceId: candidate.instanceId, z },
      instanceId: candidate.instanceId,
      z,
      rangeIndex: chosen.index,
      world,
      footSnapped: !!footHit,
      perpPx,
      label: `${instance.name || instance.id} · T @ ${Number(z.toFixed(1))} mm`
    }
    if (!best || perpPx < best.perpPx - EPS) best = result
  }
  return best
}

/**
 * 工位与已有（或空）T 接驳口的安全净距检查；界面在改工位前调用，防止静默覆盖 T。
 * 返回冲突的 tap（没有冲突返回 null）。
 */
export function tapBlockingStationOffset(instance, offset, clearance = TAP_STATION_CLEARANCE_MM) {
  if (!Number.isFinite(Number(offset))) return null
  return normalizeTaps(instance).find((tap) => Math.abs(Number(offset) - tap.z) < clearance - EPS) || null
}
