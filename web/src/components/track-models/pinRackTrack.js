import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM } from './railProfile.js'

// 按照片估计的展示尺寸（mm）。Z 沿轨，Y 为销轴，+X 侧留给水平齿轮。
export const PIN_RACK = Object.freeze({
  pitch: 12, count: 40, diameter: 7, pinX: 16,
  baseHeight: 52, plate: 5, gap: 16
})

function outline(points) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
}

function bore(shape, x, y, radius) {
  const hole = new THREE.Path()
  hole.absarc(x, y, radius, 0, 2 * Math.PI, true)
  shape.holes.push(hole)
}

// 型材端面可见的空腔、侧槽、底部 T 槽和四角螺孔。
function extrusion(length) {
  const right = [[23, 0], [25, 2], [25, 9], [21, 9], [21, 6], [17, 6],
    [17, 20], [21, 20], [21, 17], [25, 17], [25, 25], [23, 27],
    [22, 27], [22, 45], [25, 45], [25, 50], [23, 52]]
  const section = outline([...right, ...right.map(([x, y]) => [-x, y]).reverse(),
    [-4, 0], [-4, 4], [-7, 4], [-7, 8], [7, 8], [7, 4], [4, 4], [4, 0]])
  for (const side of [-1, 1]) {
    for (const y of [6, 46]) bore(section, side * 12, y, 2.7)
    section.holes.push(outline([[2, 12], [10, 12], [13, 15], [13, 23], [18, 28],
      [18, 40], [8, 40], [5, 44], [2, 44]].map(([x, y]) => [x * side, y])))
  }
  return new THREE.ExtrudeGeometry(section, { depth: length, bevelEnabled: false, curveSegments: 12 })
}

export function createPinRackTrack(length = PIN_RACK.pitch * PIN_RACK.count, {
  pinOffset = 0, moving = false, simplified = false
} = {}) {
  const { pitch, diameter, pinX, baseHeight, plate, gap } = PIN_RACK
  // 非整节距的示意段将余量均分给两端，销排内部保持原节距。
  const count = Math.floor(length / pitch)
  const half = length / 2
  const slotY = baseHeight + plate + gap / 2
  const top = slotY + gap / 2 + plate
  const group = new THREE.Group()
  group.name = 'pin-rack-track'
  group.scale.setScalar(MM)
  const upper = new THREE.Group()
  upper.name = 'rack-upper'
  upper.position.y = -baseHeight / 2
  const carrier = new THREE.Group()
  carrier.name = 'rack-carrier'
  carrier.position.y = -baseHeight / 2
  const metal = (color, metalness = 0.52, roughness = 0.34) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness })
  const aluminium = metal(moving ? 0x77b7e5 : 0xc4cdd6, 0.38)
  const plateSteel = metal(moving ? 0x437eaf : 0x787570, 0.46, 0.52)
  const polished = metal(0xe0e4e6, 0.55, 0.24)
  const satin = metal(0xaab3bc, 0.48)
  const recess = metal(0x252a30, 0.3, 0.48)

  function mesh(parent, name, geometry, material, x, y, z) {
    const obj = new THREE.Mesh(geometry, material)
    obj.name = name
    obj.position.set(x, y, z)
    parent.add(obj)
    return obj
  }
  function block(parent, name, material, width, height, depth, x, y, z, radius = 0.5) {
    return mesh(parent, name, new RoundedBoxGeometry(width, height, depth, 2, radius), material, x, y, z)
  }
  function row(name, geometry, material, x, y, offsets) {
    const instances = new THREE.InstancedMesh(geometry, material, offsets.length)
    instances.name = name
    const matrix = new THREE.Matrix4()
    offsets.forEach((z, i) => instances.setMatrixAt(i, matrix.makeTranslation(x, y, z)))
    upper.add(instances)
  }
  mesh(carrier, 'aluminium-profile', extrusion(length), aluminium, 0, 0, -half)
  // 白色 RFID 由安装属性生成，裸轨保留侧面凹槽。
  for (const side of [-1, 1]) {
    block(carrier, 'slot-shadow', recess, 0.25, 13.8, length - 0.6, side * 17.13, 13, 0, 0.08)
    block(carrier, 'guide-lip', satin, 1.2, 3.5, length, side * 24.9, 22.5, 0)
  }
  block(upper, 'inner-cheek', plateSteel, 46, plate, length, 2, baseHeight + plate / 2, 0)
  block(upper, 'rack-spine', recess, 21, gap, length, -10.5, slotY, 0)

  // 外夹板开孔沉入螺钉，另一排为圆销端面。
  const screws = Array.from({ length: 6 }, (_, i) => (i - 2.5) * (length - 36) / 5)
  const edge = half - 0.4
  const cover = outline([[-20.6, -edge], [24.6, -edge], [24.6, edge], [-20.6, edge]])
  for (const z of screws) bore(cover, -8, -z, 5.8)
  const lid = new THREE.ExtrudeGeometry(cover, { depth: plate - 0.8, bevelThickness: 0.4,
    bevelSize: 0.4, bevelSegments: 2, curveSegments: 20 })
  mesh(upper, 'outer-cheek', lid, plateSteel, 0, top - plate + 0.4, 0).rotation.x = -Math.PI / 2
  row('socket-seats', new THREE.CylinderGeometry(5.35, 5.35, plate - 0.8, 36), recess, -8, top - plate / 2 - 0.4, screws)
  row('socket-heads', new THREE.CylinderGeometry(4.4, 4.9, 0.65, 36), polished, -8, top - 0.49, screws)
  row('hex-sockets', new THREE.CylinderGeometry(2.45, 2.45, 0.08, 6), recess, -8, top - 0.15, screws)

  // 整节距轨段的两端各留半个销距。
  const pins = Array.from({ length: count }, (_, i) => (i + 0.5 - count / 2) * pitch)
  const radius = diameter / 2
  row('vertical-pins', new THREE.CylinderGeometry(radius, radius, gap, simplified ? 16 : 32), polished, pinX, slotY, pins)
  if (!simplified) {
    for (const sign of [-1, 1]) {
      row('pin-shoulders', new THREE.CylinderGeometry(radius + 0.65, radius + 0.65, 0.8, 32),
        satin, pinX, slotY + sign * (gap / 2 - 0.4), pins)
    }
    row('pin-rims', new THREE.CylinderGeometry(radius + 0.3, radius + 0.5, 0.2, 32), recess, pinX, top, pins)
  }
  row('pin-ends', new THREE.CylinderGeometry(radius - 0.25, radius + 0.05, 0.3, simplified ? 8 : 32),
    polished, pinX, top + 0.2, pins)
  // 绕横轴翻转整套销排，两个啮合口均朝 +X，外夹板各自朝外。
  const lower = upper.clone()
  lower.name = 'rack-lower'
  lower.rotation.x = Math.PI
  lower.position.y = baseHeight / 2
  // 下排绕 X 翻转后局部 Z 反向，补偿偏移以保持上下销轴同轴。
  if (pinOffset) {
    for (const side of [upper, lower]) {
      for (const part of side.children) {
        if (part.name === 'vertical-pins' || part.name.startsWith('pin-')) {
          part.position.z = side === upper ? pinOffset : -pinOffset
        }
      }
    }
  }
  group.add(carrier, upper, lower)
  return group
}

// 剖视只拆上盖及随盖露出的端面，保留工作圆销、背板和下排。
export function setRackCutaway(rack, enabled) {
  for (const part of rack.getObjectByName('rack-upper').children) {
    if (['outer-cheek', 'socket-seats', 'socket-heads', 'hex-sockets', 'pin-rims', 'pin-ends', 'pin-shoulders'].includes(part.name)) {
      part.visible = !enabled
    }
  }
}
