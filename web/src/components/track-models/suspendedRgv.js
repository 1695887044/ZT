import { createMounts, LIFT_BOARD } from './vehicleMounts.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { createRgvVehicle } from './rgvVehicle.js'
import { createMarkMount } from './bodyMarkMount.js'
import { HOIST_FIELDS, hoistSettings } from './hoistSettings.js'

// 尺寸均为 mm。收起时安装板上表面贴住底盖，两者从 hoist-base 向下量取。
const CASE_BOTTOM = 132
export const HOIST = Object.freeze({
  ...LIFT_BOARD,
  retractedGap: CASE_BOTTOM, travel: HOIST_FIELDS.travel.default, caseBottom: CASE_BOTTOM,
  drumX: 69, drumY: -37, drumRadius: 22, beltZ: 182, beltWidth: 6,
  clampWidth: 21, clampLength: 29, clampHeight: 8
})

function groupAt(parent, name, x = 0, y = 0, z = 0) {
  const group = new THREE.Group()
  group.name = name
  group.position.set(x * MM, y * MM, z * MM)
  parent.add(group)
  return group
}

function mesh(parent, geometry, material, x, y, z) {
  const obj = new THREE.Mesh(geometry, material)
  obj.position.set(x * MM, y * MM, z * MM)
  obj.castShadow = obj.receiveShadow = true
  parent.add(obj)
  return obj
}

function box(parent, material, w, h, d, x, y, z, radius = 0) {
  const geo = radius ? new RoundedBoxGeometry(w * MM, h * MM, d * MM, 2, radius * MM)
    : new THREE.BoxGeometry(w * MM, h * MM, d * MM)
  return mesh(parent, geo, material, x, y, z)
}

function cylinderZ(parent, material, radius, depth, x, y, z, segments = 40) {
  const obj = mesh(parent, new THREE.CylinderGeometry(radius * MM, radius * MM, depth * MM, segments), material, x, y, z)
  obj.rotation.x = Math.PI / 2
  return obj
}

function materials() {
  const finish = (color, metalness = 0.48, roughness = 0.36) => new THREE.MeshStandardMaterial({ color, metalness, roughness })
  return {
    plate: finish(0x202126, 0.2, 0.39), steel: finish(0x94a3b3, 0.62),
    edge: finish(0xe3ebef, 0.58), frame: finish(0x424e5c), motor: finish(0x245879, 0.38),
    seal: finish(0x141d28, 0.15, 0.62), belt: finish(0xffffff, 0, 0.88),
    amber: finish(0xf5a42a, 0.22), paint: finish(0xdfded9, 0.16, 0.48),
    white: finish(0xf6f5ee, 0.09, 0.48), trim: finish(0xb7b9b9, 0.38, 0.36),
    underbody: finish(0xb8bdc2, 0.24, 0.43), green: new THREE.MeshBasicMaterial({ color: 0x68ffad, toneMapped: false }),
    blue: new THREE.MeshBasicMaterial({ color: 0x547dfa, toneMapped: false })
  }
}

// 各外立面采用同一局部坐标，X 向右，Y 向上，Z 向观察者。
function faceAt(parent, side, name, offset) {
  const face = groupAt(parent, name, side * offset)
  face.rotation.y = side * Math.PI / 2
  return face
}

function glow(parent, width, height, x, y, z, color) {
  const w = width + 32, h = height + 32
  const canvas = document.createElement('canvas')
  canvas.width = w * 5
  canvas.height = h * 5
  const ctx = canvas.getContext('2d')
  ctx.scale(5, 5)
  ctx.fillStyle = color
  for (let i = 15; i > 0; i--) {
    ctx.globalAlpha = (16 - i) * 0.008
    ctx.beginPath()
    ctx.roundRect(16 - i, 16 - i, width + i * 2, height + i * 2, 3 + i)
    ctx.fill()
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })
  const halo = mesh(parent, new THREE.PlaneGeometry(w * MM, h * MM), mat, x, y, z)
  halo.name = 'lamp-halo'
  halo.castShadow = halo.receiveShadow = false
}

function buildHead(face, m, sign) {
  const head = groupAt(face, 'suspended-head', sign * 124, 0, -29)
  box(head, m.white, 166, 117, 48, 0, 72, 0, 3)
  box(head, m.white, 167, 4, 48.5, 0, 130, 0, 1.3)
  box(head, m.trim, 163, 1, 1, 0, 127.8, 23.7)
  // 两只白色走行罩下沿的小灯窗。现场照片仅右侧亮蓝灯。
  box(head, m.trim, 91, 13, 2.2, 0, 34, 24, 1)
  box(head, sign > 0 ? m.blue : m.underbody, 87, 10, 1.8, 0, 34, 24.7, 0.8)
  if (sign > 0) glow(head, 87, 10, 0, 34, 25.8, '#416cff')
}

function buildShell(base, m) {
  const shell = groupAt(base, 'suspended-housing')
  const bottom = HOIST.caseBottom
  // 左右折边面板覆盖背板，前后端盖与底盖围住卷筒，皮带穿过四个独立出带口。
  for (const side of [-1, 1]) {
    const face = faceAt(shell, side, 'housing-side', 117)
    for (const sign of [-1, 1]) buildHead(face, m, sign)
    box(face, m.paint, 466, 145, 8, 0, -58, -4, 3.5)
    box(face, m.paint, 463, 4, 45, 0, 12, -24, 1.5)
    box(face, m.trim, 439, 1.5, 2.5, 0, -128, -0.8, 0.6)
    for (const sign of [-1, 1]) {
      box(face, m.trim, 1.3, 136, 0.7, sign * 218, -58, -0.15)
      for (const y of [-109, -6]) cylinderZ(face, m.trim, 2.5, 1.1, sign * 225, y, 0, 12)
    }
    box(face, m.trim, 18, 96, 3.2, 12, -56, 0, 1.6)
    box(face, m.green, 13, 90, 3.4, 12, -56, 1, 1.7).name = 'housing-status-light'
    glow(face, 13, 90, 12, -56, 2.9, '#36ff92')
    const end = groupAt(shell, 'housing-end', 0, -58, side * 231)
    end.rotation.y = side > 0 ? 0 : Math.PI
    box(end, m.paint, 222, 144, 7, 0, 0, 0, 3)
    box(end, m.trim, 184, 109, 3, 0, -1, 3, 1.4)
    box(end, m.paint, 181, 106, 3, 0, -1, 3.5, 1.4)
    for (const x of [-82, 82]) {
      for (const y of [-45, 43]) cylinderZ(end, m.steel, 2.3, 1.8, x, y, 5, 12)
    }
  }
  // 平底盖内开四个收纳槽，夹座四周各留 2 mm，顶部距出带导向框 1 mm。
  const depth = HOIST.clampHeight + 1
  const halfX = HOIST.clampWidth / 2 + 2, halfZ = HOIST.clampLength / 2 + 2
  const panel = new THREE.Shape()
  panel.moveTo(-112, -230).lineTo(112, -230).lineTo(112, 230).lineTo(-112, 230).closePath()
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (HOIST.drumX + HOIST.drumRadius), z = sz * HOIST.beltZ
      const slot = new THREE.Path()
      slot.moveTo(x - halfX, z - halfZ).lineTo(x + halfX, z - halfZ)
        .lineTo(x + halfX, z + halfZ).lineTo(x - halfX, z + halfZ).closePath()
      panel.holes.push(slot)
      const guide = groupAt(shell, 'hoist-guide', x, -bottom + depth + 2, z)
      for (const s of [-1, 1]) {
        box(guide, m.frame, 11, 4, 36, s * 8.5, 0, 0, 1)
        box(guide, m.frame, 6, 4, 11, 0, 0, s * 12.5, 1)
      }
    }
  }
  const floor = new THREE.ExtrudeGeometry(panel, { depth, bevelEnabled: false })
  mesh(shell, floor.rotateX(-Math.PI / 2).scale(MM, MM, MM), m.underbody, 0, -bottom, 0).name = 'hoist-bottom'
  return shell
}

function addPlateLights(platform, m) {
  const face = faceAt(platform, -1, 'plate-indicators', HOIST.plateWidth / 2)
  const red = new THREE.MeshStandardMaterial({ color: 0xbc3437, roughness: 0.31 })
  for (const [i, lens] of [m.steel, m.green, red].entries()) {
    const x = 149 + 27 * i, y = -HOIST.plateThickness / 2
    cylinderZ(face, m.seal, 8, 4, x, y, 1)
    cylinderZ(face, m.steel, 6.3, 2, x, y, 3)
    cylinderZ(face, lens, 5.3, 2.4, x, y, 4)
  }
}

function buildDrive(parent, m) {
  const { drumY, drumX, beltZ } = HOIST
  const drive = groupAt(parent, 'hoist-drive', 0, drumY, 0)
  // 电机接横向减速箱，箱体两侧各伸出一根贯通前后的同步轴。
  const motor = groupAt(drive, 'hoist-motor')
  box(motor, m.steel, 56, 10, 90, 0, 32, 18, 2)
  cylinderZ(motor, m.motor, 27, 96, 0, 0, 15)
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8
    box(motor, m.motor, 3, 5, 80, -28 * Math.sin(angle), 28 * Math.cos(angle), 15, 1).rotation.z = angle
  }
  cylinderZ(motor, m.edge, 30, 7, 0, 0, -33)
  cylinderZ(motor, m.seal, 28, 4, 0, 0, 64)
  cylinderZ(motor, m.frame, 27, 12, 0, 0, 72)
  cylinderZ(motor, m.steel, 20, 2, 0, 0, 79)
  cylinderZ(motor, m.seal, 14, 3, 0, 0, 80)
  box(drive, m.frame, 158, 60, 45, 0, 2, -59, 5).name = 'hoist-gearbox'
  box(drive, m.steel, 168, 7, 54, 0, 33.5, -59, 2)
  box(drive, m.steel, 147, 4, 38, 0, -28, -59, 2)
  for (const sx of [-1, 1]) {
    const x = sx * drumX
    cylinderZ(drive, m.steel, 8, 2 * (beltZ + 36), x, 0, 0).name = 'hoist-shaft'
    for (const sz of [-1, 1]) {
      cylinderZ(drive, m.steel, 15, 8, x, 0, -59 + sz * 26)
      cylinderZ(drive, m.amber, 11, 6, x, 0, -59 + sz * 33)
      for (const offset of [-26, 26]) {
        const z = sz * beltZ + offset
        box(drive, m.steel, 46, 8, 18, x, 33, z, 2)
        box(drive, m.frame, 34, 45, 11, x, 9, z, 4)
        cylinderZ(drive, m.edge, 13, 14, x, 0, z)
        cylinderZ(drive, m.seal, 10, 16, x, 0, z)
      }
      cylinderZ(drive, m.steel, 10, 6, x, 0, sz * (beltZ + 36), 6)
    }
  }
}

// 安装板为单块倒角铝板，长圆孔与定位孔均贯穿板厚，底面保持平整。
function plateGeometry() {
  const { plateWidth, plateLength, plateThickness } = HOIST
  const x = plateWidth / 2 - 1, z = plateLength / 2 - 1, r = 12
  const shape = new THREE.Shape()
  shape.moveTo(-x + r, -z)
  shape.lineTo(x - r, -z).quadraticCurveTo(x, -z, x, -z + r)
  shape.lineTo(x, z - r).quadraticCurveTo(x, z, x - r, z)
  shape.lineTo(-x + r, z).quadraticCurveTo(-x, z, -x, z - r)
  shape.lineTo(-x, -z + r).quadraticCurveTo(-x, -z, -x + r, -z)
  for (const sx of [-1, 1]) {
    for (const center of [-94, 0, 94]) {
      const hole = new THREE.Path()
      hole.absarc(sx * 84, center + 10, 6, 0, Math.PI, false)
      hole.absarc(sx * 84, center - 10, 6, Math.PI, Math.PI * 2, false)
      hole.closePath()
      shape.holes.push(hole)
    }
    for (const sz of [-1, 1]) {
      const hole = new THREE.Path()
      hole.absarc(sx * 46, sz * 180, 6, 0, Math.PI * 2)
      shape.holes.push(hole)
    }
  }
  return new THREE.ExtrudeGeometry(shape, {
    depth: plateThickness - 2, bevelThickness: 1, bevelSize: 1, bevelSegments: 3, curveSegments: 12
  }).rotateX(-Math.PI / 2).translate(0, 1 - plateThickness, 0).scale(MM, MM, MM)
}

function buildSuspension(base, platform, m, sx, sz) {
  const { drumX, drumY, drumRadius, beltZ, beltWidth, clampHeight } = HOIST
  const x = sx * (drumX + drumRadius), z = sz * beltZ
  const drum = groupAt(base, 'hoist-drum', sx * drumX, drumY, z)
  cylinderZ(drum, m.belt, drumRadius, beltWidth + 2, 0, 0, 0)
  for (const side of [-1, 1]) {
    const lip = side * (beltWidth / 2 + 3)
    cylinderZ(drum, m.amber, 26, 4, 0, 0, lip)
    cylinderZ(drum, m.steel, 19, 2, 0, 0, lip + side * 2)
    // 轮缘标记跟随卷筒旋转，可观察收放方向。
    box(drum, m.seal, 5, 10, 1, 0, 20, lip + side * 2.3)
  }
  // 从外侧切线出带，原点固定在卷筒中心高度，仅改变垂直段长度。
  const belt = groupAt(base, 'hoist-belt', x, drumY, z)
  box(belt, m.belt, 1.8, 1, beltWidth, 0, -0.5, 0)
  const clamp = groupAt(platform, 'hoist-clamp', x, 0, z)
  box(clamp, m.plate, HOIST.clampWidth, 3, HOIST.clampLength, 0, 1.5, 0, 1)
  box(clamp, m.frame, 9, clampHeight - 3, 17, 0, (clampHeight + 3) / 2, 0, 1)
  for (const side of [-1, 1]) {
    mesh(clamp, new THREE.CylinderGeometry(2.2 * MM, 2.2 * MM, 1.6 * MM, 6), m.steel, 0, 3.8, side * 11)
  }
  return { belt, drum, sx }
}

/** 常态倒吊。沿轨移动时移动 group，升降时仅调整垂直带段、卷筒和安装板。 */
export function createSuspendedRgv(profile = RAIL_PROFILE, params = {}) {
  let settings = hoistSettings(params)
  const vehicle = createRgvVehicle(profile, { cargo: false, customCovers: true })
  const group = new THREE.Group()
  group.name = 'suspended-rgv'
  vehicle.group.position.y = 2 * profile.webY
  vehicle.group.rotation.z = Math.PI
  group.add(vehicle.group)
  // 背板已朝下，恢复机构的局部 +Y 朝上和 +Z 朝车头，未来箱体可直接正向安装。
  const base = groupAt(vehicle.payloadMount, 'hoist-base')
  base.rotation.z = -Math.PI
  const m = materials()
  buildDrive(base, m)
  const shell = buildShell(base, m)
  // 走行罩外面距中心 117 - 29 + 24 mm，避开下方灯窗。
  const marks = createMarkMount(base, 112, 124, 83)
  const platform = groupAt(base, 'hoist-platform')
  const plate = mesh(platform, plateGeometry(), m.plate, 0, 0, 0)
  plate.name = 'hoist-mounting-plate'
  addPlateLights(platform, m)
  // 箱体以自身顶面中心对齐此挂点，向 -Y 延伸。当前留空。
  const payloadMount = groupAt(platform, 'suspended-payload-mount', 0, -HOIST.plateThickness, 0)
  const mounts = createMounts('rgv-suspended', () => ({ plate, node: payloadMount }))
  const corners = []
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) corners.push(buildSuspension(base, platform, m, sx, sz))
  }
  function setDropMm(value) {
    if (!Number.isFinite(value)) throw new TypeError('下放量必须为有限数值')
    const drop = THREE.MathUtils.clamp(value, 0, settings.travel)
    settings.hoist = drop
    const gap = HOIST.retractedGap + drop
    platform.position.y = -gap * MM
    for (const { belt, drum, sx } of corners) {
      belt.scale.y = gap + HOIST.drumY - HOIST.clampHeight
      drum.rotation.z = -sx * drop / HOIST.drumRadius
    }
  }
  function setHoist(values) {
    settings = hoistSettings({ ...settings, ...values })
    setDropMm(settings.hoist)
  }
  setDropMm(settings.hoist)
  function dispose() {
    mounts.clearPayloads()
    marks.clear()
    shell.traverse((obj) => obj.material?.map?.dispose())
    vehicle.dispose()
  }
  return { group, payloadMount, ...mounts, setDropMm, setHoist, getHoist: () => ({ ...settings }), setBodyMarks: marks.setBodyMarks, dispose }
}
