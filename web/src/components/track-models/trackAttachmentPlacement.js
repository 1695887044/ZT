import { MM, RAIL_PROFILE } from './railProfile.js'
import { createTrackAttachment } from './trackAttachments.js'
import { createRackAttachment } from './pinRackAttachments.js'
import { FRICTION_PLATE, PIN_RACK_PLATE } from './railPlates.js'
export { ATTACHMENT_ANCHORS } from './railPlates.js'
export const WEB_FACE = Math.max(RAIL_PROFILE.webWidth / 2, RAIL_PROFILE.webSlotOffset + RAIL_PROFILE.webSlotWidth / 2)
export const TOP_FACE = Math.max(RAIL_PROFILE.topFlangeY + RAIL_PROFILE.flangeThickness / 2, RAIL_PROFILE.topSlotY + RAIL_PROFILE.flangeSlotThickness / 2)

export function createMapAttachment(kind, marker, plate = FRICTION_PLATE) {
  if (plate === PIN_RACK_PLATE) return createRackAttachment({ ...marker, kind })
  return createTrackAttachment(kind, { ...marker, anchor: marker.anchor || plate.mounts[kind].anchor })
}

/** 里程只累计实体轨段，横移跳点不产生可吸附的连线。 */
export function pathSegments(path) {
  const jumps = new Set((path.jumps || []).map((jump) => jump.index))
  const segments = []
  let distance = 0
  for (let index = 0; index < path.points.length - 1; index++) {
    if (jumps.has(index)) continue
    const a = path.points[index]
    const b = path.points[index + 1]
    const length = Math.hypot(b.x - a.x, (b.y || 0) - (a.y || 0), b.z - a.z)
    if (length < 1e-8) continue // 圆弧切点与相邻直段端点可能仅有浮点误差。
    segments.push({ a, b, length, start: distance, end: distance + length, yaw: Math.atan2(b.x - a.x, b.z - a.z) })
    distance += length
  }
  return { segments, length: distance }
}

// 只有连续通行路径才能兼作安装线。带横移、折返的机构由 railPaths 提供实体轨。
export function physicalRailPaths(def, params) {
  return def.railPaths?.(params) ?? def.paths(params).filter(path => !path.jumps?.length)
}

export function attachmentPaths(runtime) {
  return new Map(physicalRailPaths(runtime.def, runtime.params).map((path) => [path.id, pathSegments(path)]))
}

export function sampleAttachment(path, offset) {
  const segment = path.segments.find((part) => offset <= part.end) || path.segments.at(-1)
  if (!segment) return null
  const { a, b, yaw, start, length } = segment
  const t = Math.max(0, Math.min(1, (offset - start) / length))
  return {
    x: a.x + t * (b.x - a.x),
    y: (a.y || 0) + t * ((b.y || 0) - (a.y || 0)),
    z: a.z + t * (b.z - a.z), yaw
  }
}

export function attachmentProgress(moduleId, marker, point) {
  if (moduleId === 'translation') return point.x > 0 ? 1 : 0
  return marker.pathId === 'b' ? 1 : 0
}

/** 安装窗口和整图预览共用局部坐标。活动段附件跟随型材，固定短段挂在模块上。 */
export function mountTrackAttachment(runtime, obj, marker, point) {
  const { x, y, z, yaw } = point
  const { group, def } = runtime
  // 销齿轨工厂已在根节点完成毫米缩放。保留右侧附件绕 Y 轴的原始旋转。
  if (def.railPlate === PIN_RACK_PLATE) {
    obj.position.set(x, y, z)
    if (obj.parent !== group) group.add(obj)
    return
  }
  let parent = group
  obj.position.set(x * MM, y * MM, z * MM)
  obj.rotation.y = yaw
  // 左弯型材在根节点做了镜像，路径已是左弯坐标。抵消父级镜像，文字与左右侧也保持正向。
  obj.scale.x = group.scale.x
  if (group.scale.x === -1) {
    obj.position.x *= -1
    obj.rotation.y *= -1
  }
  if (def.id === 'dual-transfer') {
    parent = marker.pathId === 'aux' ? runtime.auxRail : runtime.mainRail
    obj.position.x = 0
  } else if (def.id === 'end-transfer' || (def.id === 'translation' && Math.abs(z) <= runtime.opening / 2)) {
    parent = group.getObjectByName('moving-rail')
    obj.position.x = 0
  } else if (def.id === 'rot90_single') {
    parent = group.getObjectByName('rot90-rotor')
    // 从该路径接通时的位姿换回转台零位，随后跟随转台。
    if (marker.pathId === 'b') {
      obj.position.set(-z * MM, y * MM, 0)
      obj.rotation.y -= Math.PI / 2
    }
  } else if (def.id === 'lift') {
    parent = group.getObjectByName('lift-moving-rail')
  }
  if (obj.parent !== parent) parent.add(obj)
}
