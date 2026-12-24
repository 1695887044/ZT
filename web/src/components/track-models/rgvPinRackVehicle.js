import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM } from './railProfile.js'
import { PIN_RACK } from './pinRackTrack.js'
import { createRgvSingleHeadVehicle } from './rgvSingleHeadVehicle.js'

// 示意装配尺寸，mm。车身局部 +Z 沿轨，+X 是齿条开口侧。上排工作，保留下排。
const teeth = 10
const pitchRadius = teeth * PIN_RACK.pitch / (2 * Math.PI)
const railY = 57
const gearY = railY + PIN_RACK.baseHeight / 2 + PIN_RACK.plate + PIN_RACK.gap / 2
const gearX = PIN_RACK.pinX + pitchRadius
export const PIN_DRIVE = Object.freeze({ teeth, pitchRadius, railY, gearX, gearY, thickness: 10 })

// 取一侧齿槽的径向轮廓，再镜像、环排。圆销随相对行程 s 在齿轮坐标系中扫过，
// 将销半径外扩 0.3 mm 求包络，给齿面留出示意间隙。只在加载时计算一次。
function toothProfile() {
  const tip = pitchRadius + 3.6
  const clearance = PIN_RACK.diameter / 2 + 0.3
  const radii = []
  for (let i = 0; i <= 32; i++) {
    const a = Math.PI / teeth * i / 32
    let radius = tip
    for (let s = 0; s <= 2 * PIN_RACK.pitch; s += 0.1) {
      const distance = Math.hypot(pitchRadius, s)
      if (distance > tip + clearance) break
      const delta = a - (s / pitchRadius - Math.atan(s / pitchRadius))
      const normal = distance * Math.sin(delta)
      if (Math.abs(normal) > clearance) continue
      radius = Math.min(radius, distance * Math.cos(delta) - Math.sqrt(clearance ** 2 - normal ** 2))
    }
    radii.push(radius)
  }
  return radii
}
const tooth = toothProfile()

function pinionGeometry() {
  const points = []
  const half = tooth.length - 1
  for (let i = 0; i < teeth * half * 2; i++) {
    const angle = i * Math.PI / (teeth * half)
    const r = tooth[Math.abs((i + half) % (2 * half) - half)]
    points.push(new THREE.Vector2(r * Math.cos(angle), r * Math.sin(angle)))
  }
  const shape = new THREE.Shape(points)
  for (let i = 0; i < 5; i++) {
    const angle = 2 * Math.PI * i / 5
    const bore = new THREE.Path()
    bore.absarc(11 * Math.cos(angle), 11 * Math.sin(angle), 2.6, 0, 2 * Math.PI, true)
    shape.holes.push(bore)
  }
  const depth = PIN_DRIVE.thickness - 0.4
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelThickness: 0.2, bevelSize: 0.08, bevelSegments: 1, curveSegments: 10
  }).translate(0, 0, -depth / 2).rotateX(-Math.PI / 2)
}

export function createRgvPinRackVehicle(options = {}) {
  const vehicle = createRgvSingleHeadVehicle(undefined, { ...options, includeFrictionDrive: false })
  const { group, layout } = vehicle
  group.name = 'rgv-pin-rack-vehicle'
  const body = new THREE.Group()
  body.name = 'pin-rack-body'
  body.add(...group.children)
  const drive = new THREE.Group()
  drive.name = 'pin-rack-drive'
  drive.scale.setScalar(MM)
  group.add(body, drive)

  const bronze = new THREE.MeshStandardMaterial({ color: 0xf3a535, metalness: 0.55, roughness: 0.33 })
  const steel = vehicle.materials.metalMat
  const dark = new THREE.MeshStandardMaterial({ color: 0x344459, metalness: 0.52, roughness: 0.42 })
  function mesh(parent, name, geometry, mat, x, y, z) {
    const part = new THREE.Mesh(geometry, mat)
    part.name = name
    part.position.set(x, y, z)
    parent.add(part)
    return part
  }
  const cylinder = (r, h, sides = 32) => new THREE.CylinderGeometry(r, r, h, sides)
  const box = (w, h, d) => new RoundedBoxGeometry(w, h, d, 2, 1)
  const pinion = new THREE.Group()
  pinion.name = 'drive-pinion'
  pinion.position.set(gearX, gearY, 0)
  drive.add(pinion)
  mesh(pinion, 'pinion-teeth', pinionGeometry(), bronze, 0, 0, 0)
  mesh(pinion, 'pinion-hub', cylinder(7.6, 14), dark, 0, 0, 0)
  mesh(pinion, 'pinion-shaft', cylinder(5.2, 23), steel, 0, 3, 0)
  mesh(pinion, 'pinion-key', cylinder(3, 1.5, 6), dark, 0, 15, 0)
  const bearingBottom = gearY + 9
  const height = layout.chassis.bottomYMm - bearingBottom
  mesh(drive, 'drive-bearing', cylinder(9.5, height), dark, gearX, bearingBottom + height / 2, 0)

  // 顶面两只承载轮避开沉孔与销头，侧向滚轮夹持型材，分别绕横轴和竖轴转动。
  const wheels = []
  const guides = []
  const wheelRadius = 10
  const axleY = gearY + PIN_RACK.gap / 2 + PIN_RACK.plate + wheelRadius
  const guideRadius = 9
  const axleOffset = 101
  for (const end of [-1, 1]) {
    const z = end * axleOffset
    const wheel = mesh(drive, 'load-roller', cylinder(wheelRadius, 11).rotateZ(Math.PI / 2), dark, 4, axleY, z)
    wheels.push(wheel)
    mesh(drive, 'roller-shaft', cylinder(3, 25).rotateZ(Math.PI / 2), steel, 4, axleY, z)
    for (const side of [-1, 1]) {
      mesh(drive, 'roller-bracket', box(4, 15, 12), steel, 4 + side * 9, layout.plate.bottomYMm - 7.5, z)
      const x = side * (25 + guideRadius)
      const guideZ = end * 55
      const guideY = railY + 21
      const stemH = layout.chassis.bottomYMm - guideY + 4
      mesh(drive, 'guide-stem', cylinder(4, stemH), steel, x, layout.chassis.bottomYMm - stemH / 2, guideZ)
      const roller = mesh(drive, 'guide-roller', cylinder(guideRadius, 6), dark, x, guideY, guideZ)
      guides.push({ roller, side })
    }
  }

  // 参考点为两销中点，沿 +Z 走一个销距正好转过一齿。使用绝对位置，倒行、横移及复位无积分漂移。
  let travel = 0
  function setTravel(mm) {
    travel = mm
    pinion.rotation.y = -(mm - PIN_RACK.pitch / 2) / pitchRadius
    for (const wheel of wheels) wheel.rotation.x = mm / wheelRadius
    for (const { roller, side } of guides) roller.rotation.y = -side * mm / guideRadius
  }
  setTravel(0)
  return {
    ...vehicle, pinion, wheels, axleY: axleY * MM, axleCount: 2, wheelBase: 2 * axleOffset * MM,
    setTravel,
    spinWheels(delta) { setTravel(travel + delta * wheelRadius) },
    setCutaway(enabled) {
      body.visible = !enabled
      for (const part of drive.children) part.visible = part === pinion || !enabled
    }
  }
}
