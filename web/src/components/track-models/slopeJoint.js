import * as THREE from 'three'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { addSweptRail } from './curveTrack.js'
import { buildPortIndex, worldToLocalPoint } from './trackRegistry.js'

// 在平轨局部坐标中仅连接两个端面。每个高度的缝宽不同，型材和槽线都沿直边补齐。
function makeWedge(flat, ramp, materials) {
  const side = flat.port.dirZ
  const origin = worldToLocalPoint(flat.instance, ramp.world)
  const sin = ramp.dir.dirY
  const cos = Math.hypot(ramp.dir.dirX, ramp.dir.dirZ)
  const level = { x: 0, z: 0, nx: 1, nz: 0 }
  const tilted = {
    x: origin.x * MM, y: origin.y * MM, z: (origin.z - flat.port.z) * MM,
    nx: 1, nz: 0, up: new THREE.Vector3(0, cos, side * sin)
  }
  const group = new THREE.Group()
  group.name = 'slope-joint-' + flat.portId
  group.position.z = flat.port.z * MM
  // 直轨翼缘的端部有倒圆，沿各自直轨覆盖这段退让量，腹板和槽线仍止于端面。
  const r = RAIL_PROFILE.flangeRadius
  const flanges = [
    { ...level, z: -side * r }, level, tilted,
    { ...tilted, y: tilted.y - sin * r, z: tilted.z + side * cos * r }
  ]
  if (side < 0) flanges.reverse()
  addSweptRail(group, RAIL_PROFILE, flanges.slice(1, 3), materials.rail, materials.groove, null, flanges)
  // 两根轨道已有端盖，补块只画侧面，避免共面闪烁。
  for (const { geometry } of group.children) {
    const sides = geometry.groups.find(g => g.materialIndex === 1)
    geometry.setDrawRange(sides.start, sides.count)
  }
  return group
}

/** 按平轨实例挂载补缝件。只影响整图渲染，不向地图或走行线插入轨段。 */
export function createSlopeJoints(instances, materials) {
  const joints = new Map()
  if (!instances.some(item => item.moduleId === 'straight' && item.params?.slopeDeg)) return joints
  const { entries, links } = buildPortIndex(instances)
  const ports = new Map(entries.filter(e => !e.tap && e.instance.moduleId === 'straight'
    && e.instance.plateId !== 'pin-rack').map(e => [e.key, e]))
  for (const ramp of ports.values()) {
    // 工字截面位于端口基准点上方，仅坡顶张开，坡脚已经交叠。
    if (ramp.dir.dirY <= 0) continue
    const flat = ports.get(links.get(ramp.key))
    if (!flat || flat.dir.dirY !== 0) continue
    const cross = flat.dir.dirX * ramp.dir.dirZ - flat.dir.dirZ * ramp.dir.dirX
    if (Math.abs(cross) > 1e-6) continue
    const id = flat.instance.id
    if (!joints.has(id)) joints.set(id, [])
    joints.get(id).push(makeWedge(flat, ramp, materials))
  }
  return joints
}
