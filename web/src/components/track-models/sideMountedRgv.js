import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM, RAIL_PROFILE, runwayY } from './railProfile.js'
import { createMarkMount } from './bodyMarkMount.js'

import { createPluginInstance, describePlugin } from '../payloads/pluginHost.js'
import { makePacket } from '../payloads/payloadData.js'
import liftPlugin, { createSideKit } from '../../../../deploy/payloads/side-lift.payload.js'
import { SIDE_RGV } from './sideRgvDimensions.js'
import { createMounts, mountFaces, SIDE_ID } from './vehicleMounts.js'

export { SIDE_RGV, SIDE_ID }
export const SIDE_PLUGIN = { ...describePlugin(liftPlugin), file: 'side-lift.payload.js', version: 'bundled' }
export const SIDE_FACES = Object.freeze(mountFaces(SIDE_ID))
export const SIDE_PLATE = SIDE_FACES[0]
export function sidePacket(height, grip, leftReach = 0, rightReach = 0) {
  return makePacket(SIDE_ID, SIDE_PLUGIN.fields, {
    source: { kind: 'manual' }, fields: {
      height: { value: height }, grip: { value: grip }, leftReach: { value: leftReach }, rightReach: { value: rightReach }
    }
  })
}
const sides = [-1, 1]
const quarterTurn = Math.PI / 2

function buildShell(car, { m, group, box, pin, bolt }) {
  const { length: l, width: w, height: h } = SIDE_RGV
  const shell = group(car, 'side-housing')
  // 四周折边，端部保留贯穿的工字轨通道。车壳与轨道截面均以腹板中心为基准。
  for (const sign of sides) {
    box(shell, m.pearl, w, 12, l, 0, sign * (h / 2 - 6), 0, 3)
    box(shell, m.gun, w - 5, 3, l - 3, 0, sign * (h / 2 - 13.5), 0, 1)
    box(shell, m.dark, w - 25, 20, l - 16, 0, sign * 76, 0, 3)
    const face = group(shell, 'side-cover', sign * w / 2)
    face.rotation.y = sign * quarterTurn
    const cheek = (l - 1 - SIDE_RGV.plateWidth) / 2
    for (const end of sides) box(face, m.pearl, cheek, h - 30, 10, end * (SIDE_RGV.plateWidth + cheek) / 2, 0, -5, 4.5)
    for (const s of sides) {
      box(face, m.titanium, l - 10, 1.5, 1.5, 0, s * 86, -0.55, 0.7)
      box(face, m.bright, l - 12, 0.8, 1, 0, s * 84.6, -0.2, 0.4)
    }
    box(face, m.dark, l - 20, 145, 39, 0, 0, -29.5, 4)
    for (const end of sides) {
      box(face, m.gun, 1.1, 172, 0.4, end * 223, 0, 0)
      for (const y of [-73, 73]) bolt(face, end * 213, y, 0, 3.4)
      const u = end * 160
      box(face, m.titanium, 88, 21.5, 3.6, u, -32, 0.6, 1.8)
      box(face, m.bright, 85, 19, 3, u, -32, 1.2, 1.4)
      box(face, m.rubber, 80, 15, 3, u, -32, 2, 1.4)
      box(face, end === 1 ? m.blue : m.gun, 75, 11.5, 3, u, -32, 2.8, 1.5)
      if (end === 1) {
        box(face, m.ice, 68, 4, 2, u, -32, 3.6, 1).name = 'blue-status-strip'
        for (let i = -3; i <= 3; i++) {
          box(face, m.lip, 5.4, 16, 3.6, u + 8*i, -66, -1.3, 1.8)
          box(face, m.rubber, 3.9, 14.7, 3.5, u + 8*i, -65.8, -1.05, 1.7)
        }
      }
    }
    const end = group(shell, 'rail-opening', 0, 0, sign * l / 2)
    if (sign < 0) end.rotation.y = Math.PI
    for (const s of sides) {
      box(end, m.lip, 46, 174, 9, s * 85, 0, -4.6, 2)
      box(end, m.gun, 20, 95, 2, s * 86, 0, 0.35, 1)
      box(end, m.enamel, 17, 92, 2, s * 86, 0, 0.68, 1)
      box(end, m.gun, 5, 135, 10, s * 62, 0, -5, 1.6)
      box(end, m.lip, 124, 21, 9, 0, s * 76.5, -4.6, 2)
      box(end, m.gun, 124, 5, 10, 0, s * 65, -5, 1)
      for (const y of [-70, 0, 70]) bolt(end, s * 91, y, 0, 3.4)
      for (const x of [-45, 45]) bolt(end, x, s * 77, 0, 2.6)
    }
  }
  box(shell, m.titanium, 194, 4, 452, 0, -104, 0, 2)
  box(shell, m.dark, 181, 3, 439, 0, -107, 0, 1.5)
  for (const x of [-62, -48, 48, 62]) box(shell, m.rubber, 3, 1, 420, x, -108.6, 0)
  const radius = 34
  const y = radius + (runwayY(RAIL_PROFILE) - RAIL_PROFILE.webY) / MM
  const wheels = []
  for (const side of sides) for (const z of [-149, 149]) {
    const wheel = group(car, 'side-wheel', side * 37, y, z)
    pin(wheel, m.gun, radius, 23, 0, 0, 0, 'x')
    pin(wheel, m.alloy, 26, 25, 0, 0, 0, 'x')
    pin(wheel, m.dark, 12, 56, side * 7, 0, 0, 'x')
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * i / 3
      pin(wheel, m.dark, 3, 26, 0, 20 * Math.sin(a), 20 * Math.cos(a), 'x')
    }
    wheels.push(wheel)
  }
  return { shell, wheels, radius }
}

// 两侧沿各自的局部 +Z 向外伸缩。只绕 Y 旋转，不镜像夹具或对调左右变量。
function sideLift(mounts, face) {
  let packet = sidePacket(0, false), failure = ''
  let outer, middle, inner, tool, jaw, left, right
  const current = () => mounts.getPayload(face)
  function setPlugin(def) {
    if (def === null) {
      mounts.unmountPayload({ face })
      outer = middle = inner = tool = jaw = left = right = null
      failure = ''
      return
    }
    if (def && def === current()?.def) return
    if (def?.id !== SIDE_PLUGIN.id || def.anchor !== face.anchor) throw Error('需要侧挂升降双夹爪插件')
    let error = ''
    const next = createPluginInstance(def, SIDE_ID, face, () => packet, message => {
      error = message
      if (current()?.def === def) failure = message
    })
    if (!next) throw Error(error)
    try {
      const nodes = ['side-mast', 'side-middle', 'side-inner', 'side-end-tool', 'side-jaw', 'left-extension', 'right-extension'].map(name => next.group.getObjectByName(name))
      if (nodes.some(node => !node) || nodes.slice(-2).some(base => !base.getObjectByName('work-station'))) {
        throw Error('侧挂插件缺少立柱、末端或夹爪节点')
      }
      next.update(0)
      if (error) throw Error(error)
      mounts.mountPayload(next, { face })
      failure = ''
      ;[outer, middle, inner, tool, jaw, left, right] = nodes
    } catch (e) { next.dispose(); throw e }
  }
  setPlugin(SIDE_PLUGIN)
  return {
    face, setPlugin, get mount() { return current()?.group }, get tool() { return tool },
    get height() { return outer ? outer.position.y + middle.position.y + inner.position.y : 0 },
    get stages() { return [outer, middle, inner].map(stage => stage.position.y) },
    get leftReach() { return left.getObjectByName('work-station').position.z },
    get rightReach() { return right.getObjectByName('work-station').position.z },
    get closure() { return (59 - Math.abs(jaw.position.x)) / SIDE_RGV.jawTravel },
    get failure() { return failure },
    get moving() { return !!current()?.isMoving() },
    setPacket(next) { packet = next; current()?.update(0) },
    update(dt) { current()?.update(dt) }
  }
}

export function createSideMountedRgv() {
  const car = new THREE.Group()
  car.name = 'side-mounted-rgv'
  car.position.y = RAIL_PROFILE.webY
  const kit = createSideKit(THREE, RoundedBoxGeometry)
  const frame = kit.group(car, 'side-rgv-mm')
  frame.scale.setScalar(MM)
  const { shell, wheels, radius } = buildShell(frame, kit)
  const mounts = createMounts(SIDE_ID, spec => {
    const sign = spec.normal === '+X' ? 1 : -1
    const panel = kit.group(frame, spec.plateId, sign * SIDE_RGV.width / 2)
    panel.rotation.y = sign * quarterTurn
    const plate = kit.box(panel, kit.m.titanium, spec.widthMm, spec.lengthMm, 10, 0, 0, -5, 3)
    plate.name = 'side-mounting-plate'
    for (const x of [-80, 80]) for (const y of [-76, -38, 0, 38, 76]) {
      kit.pin(panel, kit.m.dark, 4.4, 1, x, y, -0.45)
      kit.pin(panel, kit.m.rubber, 2.7, 1, x, y, -0.4)
    }
    // 安装面随板运动。退出车壳的毫米坐标，插件自行完成一次单位换算。
    const node = kit.group(panel, spec.plateId + '-outer')
    node.scale.setScalar(1 / MM)
    return { plate, node }
  })
  kit.finish()
  const marks = createMarkMount(car, SIDE_RGV.width / 2, 157, 38)
  const lifts = mounts.mountFaces.map(face => sideLift(mounts, face))
  return {
    car, shell, lifts, mountFaces: mounts.mountFaces, getPayload: mounts.getPayload,
    update(dt) { for (const lift of lifts) lift.update(dt) },
    setBodyMarks: marks.setBodyMarks,
    releasePayload() { marks.clear(); mounts.clearPayloads() },
    setTravel(mm) {
      if (!Number.isFinite(mm) || Math.abs(mm) > SIDE_RGV.excursion) throw new RangeError('超出演示轨道的行车范围')
      car.position.z = mm * MM
      for (const wheel of wheels) wheel.rotation.x = mm / radius
    }
  }
}
