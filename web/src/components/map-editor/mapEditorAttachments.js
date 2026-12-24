import { worldPaths } from '../track-models/trackRegistry.js'

export { ATTACHMENT_ANCHORS } from '../track-models/trackAttachmentPlacement.js'

import { pathSegments } from '../track-models/trackAttachmentPlacement.js'

// 沿同一安装面按里程分组。图卡在二维画布约宽 18 px，放大到不重叠时自动拆开。
export function groupRfidGlyphs(glyphs) {
  const lanes = new Map(), groups = [], byKey = new Map()
  for (const item of glyphs) {
    if (item.kind !== 'rfid') continue
    const key = JSON.stringify([item.instanceId, item.marker.pathId, item.marker.side || 'left'])
    if (!lanes.has(key)) lanes.set(key, [])
    lanes.get(key).push(item)
  }
  for (const lane of lanes.values()) {
    let group = []
    for (const item of lane.sort((a, b) => a.marker.offset - b.marker.offset)) {
      const prev = group.at(-1)
      if (prev && Math.hypot(item.x - prev.x, item.z - prev.z) >= 18) group = []
      group.push(item)
      if (group.length === 2) {
        groups.push(group)
        byKey.set(prev.key, group)
      }
      if (group.length >= 2) byKey.set(item.key, group)
    }
  }
  return { groups, byKey }
}

// SVG 覆盖次序与离指针最近的对象可能不同。跨轨或同里程的歧义也须显式选择。
export function pickAttachmentGlyph(glyphs, groups, target, x, z) {
  const distance = item => Math.hypot(item.x - x, item.z - z)
  const hits = glyphs.filter(item => item.key === target.key || distance(item) <= 43 * 0.29)
    .sort((a, b) => distance(a) - distance(b))
  const nearest = hits[0] || target
  const choices = new Set(groups.byKey.get(nearest.key) || [nearest])
  for (const item of hits) {
    if (distance(item) - distance(nearest) > 1.5) break
    if (choices.has(item)) continue
    for (const member of groups.byKey.get(item.key) || [item]) choices.add(member)
  }
  return { nearest, choices: [...choices].sort((a, b) => a.marker.offset - b.marker.offset) }
}

export function attachmentWorldPoint(instance, marker, laneMm = 0) {
  const path = worldPaths(instance, { physical: true }).find((item) => item.id === marker?.pathId)
  if (!path) return null
  const geometry = pathSegments(path)
  if (!geometry.segments.length) return null
  const target = Math.max(0, Math.min(geometry.length, Number(marker.offset) || 0))
  const segment = geometry.segments.find((item) => target <= item.end) || geometry.segments.at(-1)
  const t = Math.max(0, Math.min(1, (target - segment.start) / segment.length))
  const dx = Math.sin(segment.yaw)
  const dz = Math.cos(segment.yaw)
  return {
    x: segment.a.x + (segment.b.x - segment.a.x) * t - dz * laneMm,
    z: segment.a.z + (segment.b.z - segment.a.z) * t + dx * laneMm,
    tangentX: dx,
    tangentZ: dz,
    angle: Math.atan2(dz, dx)
  }
}

/** Project a world pointer onto a route path and return its cumulative along-track offset. */
export function projectAttachmentOffset(instance, pathId, point, laneMm = 0) {
  const path = worldPaths(instance, { physical: true }).find((item) => item.id === pathId)
  if (!path) return null
  const { segments } = pathSegments(path)
  let best = null
  for (const segment of segments) {
    const dx = Math.sin(segment.yaw)
    const dz = Math.cos(segment.yaw)
    const span = Math.hypot(segment.b.x - segment.a.x, segment.b.z - segment.a.z)
    if (!span) continue
    // Remove the visual lane displacement before projecting onto the centerline.
    const px = point.x + dz * laneMm
    const pz = point.z - dx * laneMm
    const t = Math.max(0, Math.min(1, ((px - segment.a.x) * dx + (pz - segment.a.z) * dz) / span))
    const x = segment.a.x + dx * span * t
    const z = segment.a.z + dz * span * t
    const distance = Math.hypot(px - x, pz - z)
    if (!best || distance < best.distance) best = { offset: segment.start + t * segment.length, distance }
  }
  return best
}
