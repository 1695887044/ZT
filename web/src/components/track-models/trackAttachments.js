import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import qrcode from 'qrcode-generator'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { ATTACHMENT_ANCHORS as ANCHORS, MARK_PLATE_MM } from './railPlates.js'

export { ANCHORS as ATTACHMENT_ANCHORS, MARK_PLATE_MM }

// RFID 的 30×20 mm 和 Mark 的 30 + 1 + 30 mm 来自用户；其余尺寸仍为展示假定。
export const RFID_CARD_MM = Object.freeze({ length: 30, height: 20, thickness: 0.8, adhesive: 0.15 })
export const QRCODE_CARD_MM = RFID_CARD_MM
// 按用户给出的蓝壳漫反射光电图片示意；具体型号及尺寸仍待确认。
export const DIFFUSE_SENSOR_MM = Object.freeze({ width: 12, bodyHeight: 28.5, height: 39.5, depth: 9, mountingPitch: 6 })

function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.08, ...options })
}

function addMesh(parent, name, geometry, mat, position = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, mat)
  mesh.name = name
  mesh.position.set(...position.map((value) => value * MM))
  parent.add(mesh)
  return mesh
}

function addBox(parent, name, size, position, mat, radius = 0) {
  const geometry = radius
    ? new RoundedBoxGeometry(...size.map((value) => value * MM), 2, radius * MM)
    : new THREE.BoxGeometry(...size.map((value) => value * MM))
  return addMesh(parent, name, geometry, mat, position)
}

function roundedRect(width, height, radius) {
  const shape = new THREE.Shape()
  const x = -width / 2, y = -height / 2, r = radius
  shape.moveTo(x + r, y)
  shape.lineTo(x + width - r, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + r)
  shape.lineTo(x + width, y + height - r)
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  shape.lineTo(x + r, y + height)
  shape.quadraticCurveTo(x, y + height, x, y + height - r)
  shape.lineTo(x, y + r)
  shape.quadraticCurveTo(x, y, x + r, y)
  return shape
}

function extrudeMm(shape, depth) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 })
  geometry.translate(0, 0, -depth / 2)
  geometry.scale(MM, MM, MM)
  return geometry
}

function labelMaterial(draw, color = 0xf8fafc, scale = 1) {
  if (typeof document === 'undefined') return material(color)
  const canvas = document.createElement('canvas')
  canvas.width = 512 * scale
  canvas.height = 256 * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return material(color)
  ctx.scale(scale, scale)
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return material(0xffffff, { map: texture, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1 })
}

function addCylinder(parent, name, radius, length, position, mat, axis = 'y') {
  const mesh = addMesh(parent, name, new THREE.CylinderGeometry(radius * MM, radius * MM, length * MM, 24), mat, position)
  if (axis === 'z') mesh.rotation.x = Math.PI / 2
  return mesh
}

export function qrMaterial(payload) {
  qrcode.stringToBytes = (value) => Array.from(new TextEncoder().encode(value))
  const code = qrcode(0, 'M')
  code.addData(payload, 'Byte')
  code.make()
  const count = code.getModuleCount()
  const margin = 4
  const size = count + margin * 2
  const pixels = new Uint8Array(size * size * 4).fill(255)
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
    if (!code.isDark(y, x)) continue
    // DataTexture 的首行在底部，翻转行序以保持二维码正向。
    const index = ((size - 1 - y - margin) * size + x + margin) * 4
    pixels[index] = pixels[index + 1] = pixels[index + 2] = 0
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = texture.minFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  texture.userData = { payload, quietZoneModules: margin }
  return material(0xffffff, { map: texture, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1 })
}

function buildPositioningTag(group, sign, id, kind) {
  const card = kind === 'qrcode' ? QRCODE_CARD_MM : RFID_CARD_MM
  // 覆盖腹板中间的装饰槽面，卡片内侧与胶层相接，不横穿腹板。
  const face = Math.max(RAIL_PROFILE.webWidth / 2, RAIL_PROFILE.webSlotOffset + RAIL_PROFILE.webSlotWidth / 2) / MM
  const centerX = sign * (face + card.adhesive + card.thickness / 2)
  const y = RAIL_PROFILE.webY / MM
  addBox(group, `${kind}-adhesive`, [card.adhesive, card.height - 1, card.length - 1], [sign * (face + card.adhesive / 2), y, 0], material(0xcbd5e1))
  const mesh = addMesh(group, `${kind}-card`, extrudeMm(roundedRect(card.length, card.height, 2), card.thickness), material(0xf1f5f9), [centerX, y, 0])
  mesh.rotation.y = sign * Math.PI / 2
  if (kind === 'qrcode') {
    const payload = String(id || 'QR-000001')
    const label = addMesh(group, 'qrcode-label', new THREE.PlaneGeometry((card.height - 2) * MM, (card.height - 2) * MM),
      qrMaterial(payload), [centerX + sign * (card.thickness / 2 + 0.01), y, 0])
    label.rotation.y = sign * Math.PI / 2
    group.userData.positioningPayload = payload
    return
  }
  const print = labelMaterial((ctx) => {
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(0, 0, 512, 256)
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 3
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.roundRect(15 + i * 9, 15 + i * 9, 482 - i * 18, 226 - i * 18, 12)
      ctx.stroke()
    }
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(48, 54, 416, 148)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#275ea5'
    ctx.font = 'bold 35px sans-serif'
    ctx.fillText('RFID', 256, 99)
    ctx.fillStyle = '#0b1c35'
    ctx.font = 'bold 72px monospace'
    ctx.fillText(String(id || 'TAG / 000001'), 256, 177, 394)
  }, 0xf8fafc, 0.5)
  const label = addMesh(group, 'rfid-label', new THREE.PlaneGeometry((card.length - 2) * MM, (card.height - 2) * MM), print, [centerX + sign * (card.thickness / 2 + 0.01), y, 0])
  label.rotation.y = sign * Math.PI / 2
}

function buildMark(group, sign) {
  const spec = MARK_PLATE_MM
  const total = spec.stepLength * 2 + spec.gap
  const top = (RAIL_PROFILE.topFlangeY + RAIL_PROFILE.flangeThickness / 2) / MM
  const x = sign * RAIL_PROFILE.flangeSlotOffset / MM
  const steel = material(0xb5bdc6, { metalness: 0.78, roughness: 0.3 })
  // 共用插入底座位于顶槽内；1 mm 开口贯穿两个凸台的外露高度。
  addBox(group, 'mark-slot-base', [spec.thickness, spec.insertion, total], [x, top - spec.insertion / 2, 0], steel)
  for (const [index, direction] of [-1, 1].entries()) {
    addBox(group, `mark-step-${index + 1}`, [spec.thickness, spec.height, spec.stepLength],
      [x, top + spec.height / 2, direction * (spec.stepLength + spec.gap) / 2], steel)
  }
  group.userData.stepLengthMm = spec.stepLength
  group.userData.gapMm = spec.gap
  group.userData.totalLengthMm = total
}

function buildDiffuseSensor(group, sign) {
  const spec = DIFFUSE_SENSOR_MM
  const black = material(0x171d24, { roughness: 0.42 })
  const steel = material(0xaeb7c0, { metalness: 0.8, roughness: 0.31 })
  const underside = (RAIL_PROFILE.bottomFlangeY - RAIL_PROFILE.flangeThickness / 2) / MM
  const sideMount = group.userData.anchor === 'rail-side'
  const mountX = sideMount ? RAIL_PROFILE.flangeWidth / MM / 2 + 1.5 : RAIL_PROFILE.flangeSlotOffset / MM
  // 透镜位于翼缘外侧、车板投影内，局部 +Z 光轴旋转至轨道上方 +Y。
  const sensorX = RAIL_PROFILE.flangeWidth / MM / 2 + 26
  // 本体位于轨道侧边下方，朝上的窗口低于车头底面，留出小车经过的空间。
  const sensorY = underside - spec.depth / 2 - 4.5
  const centerZ = -spec.bodyHeight / 2
  const armY = sensorY - spec.depth / 2 - 1
  const armDepth = spec.bodyHeight + 2
  const outerX = sensorX + spec.width / 2 + 3
  if (sideMount) {
    const clamp = addBox(group, 'sensor-rail-clamp', [3, 12, armDepth], [sign * mountX, underside + 6, centerZ], steel, 0.6)
    clamp.userData.mount = 'rail-side'
    for (const z of [-6, 6]) {
      const bolt = addCylinder(group, 'sensor-side-bolt-' + z, 2.2, 1.3, [sign * (mountX + 2.15), underside + 6, centerZ + z], black)
      bolt.rotation.z = Math.PI / 2
    }
  } else {
    const clamp = addBox(group, 'sensor-rail-clamp', [16, 3, armDepth], [sign * mountX, underside - 1.5, centerZ], steel, 0.6)
    clamp.userData.mount = 'rail-underside-slot'
    for (const z of [-6, 6]) {
      addCylinder(group, 'sensor-clamp-bolt-' + (z < 0 ? 1 : 2), 2.2, 1.3, [sign * mountX, underside - 3.6, centerZ + z], black)
    }
  }
  const dropTop = sideMount ? underside + 1 : underside - 3
  const dropBottom = armY - 1
  addBox(group, 'sensor-bracket-drop', [3, dropTop - dropBottom, armDepth],
    [sign * mountX, (dropTop + dropBottom) / 2, centerZ], steel, 0.6)
  // 托板承在外壳背面下方，外侧短折边不越过向上的光学窗口。
  const armLength = outerX - mountX
  addBox(group, 'sensor-bracket-arm', [armLength, 2, armDepth], [sign * (mountX + armLength / 2), armY, centerZ], steel, 0.6)
  addBox(group, 'sensor-bracket-return', [2, 4, armDepth], [sign * (outerX - 1), armY + 1, centerZ], steel, 0.6)

  const sensor = createSensorHousing()
  sensor.position.set(sign * sensorX * MM, sensorY * MM, 0)
  group.add(sensor)
}

// 光电本体与安装支架分离，工字轨和销齿轨共用朝上的窄壳传感器。
export function createSensorHousing() {
  const spec = DIFFUSE_SENSOR_MM
  const front = spec.depth / 2
  const blue = material(0x0067aa, { roughness: 0.32 })
  const black = material(0x171d24, { roughness: 0.42 })
  const steel = material(0xaeb7c0, { metalness: 0.8, roughness: 0.31 })
  const brass = material(0xa9996e, { metalness: 0.76, roughness: 0.34 })
  const red = material(0x721321, { metalness: 0.2, roughness: 0.14 })
  const sensor = new THREE.Group()
  sensor.name = 'sensor-housing-assembly'
  sensor.rotation.x = -Math.PI / 2
  sensor.userData = { reference: '用户提供的窄型蓝壳漫反射光电图片', nominalSizeMm: [spec.width, spec.height, spec.depth], opticalAxis: '+Z local → +Y rail, upward toward vehicle' }
  const outline = roundedRect(spec.width, spec.bodyHeight, 1.15)
  // 窄壳的两个示意通孔随孔距收紧，紧固件不突出壳体两侧。
  for (const x of [-spec.mountingPitch / 2, spec.mountingPitch / 2]) {
    const hole = new THREE.Path()
    hole.absarc(x, 5.5 - spec.bodyHeight / 2, 1.3, 0, Math.PI * 2, true)
    outline.holes.push(hole)
  }
  addMesh(sensor, 'sensor-body', extrudeMm(outline, spec.depth), blue, [0, spec.bodyHeight / 2, 0])
  addBox(sensor, 'sensor-top-cap', [spec.width - 0.8, 1.2, spec.depth - 0.6], [0, 27.9, 0], black, 0.5)
  addBox(sensor, 'sensor-window-bezel', [spec.width - 2.2, 17.8, 0.6], [0, 18.7, front + 0.15], black, 0.25)
  addBox(sensor, 'sensor-front-window', [spec.width - 3.7, 16.3, 0.32], [0, 18.7, front + 0.52], red, 0.14)
  for (const [index, y] of [14.8, 22.3].entries()) {
    const lensMat = material(index === 0 ? 0xdc3344 : 0x270d17, { metalness: 0.26, roughness: 0.11 })
    addCylinder(sensor, index === 0 ? 'sensor-emitter' : 'sensor-receiver', 2.3, 0.18, [0, y, front + 0.78], black, 'z')
    addCylinder(sensor, `sensor-lens-${index + 1}`, 1.85, 0.2, [0, y, front + 0.92], lensMat, 'z')
    addBox(sensor, `sensor-window-highlight-${index + 1}`, [0.65, 1.6, 0.04], [-0.75, y + 0.4, front + 1.04], material(0xf6b0aa, { roughness: 0.1 }))
  }
  for (const [index, x] of [-spec.mountingPitch / 2, spec.mountingPitch / 2].entries()) {
    const ring = addMesh(sensor, `sensor-mount-collar-${index + 1}`, new THREE.RingGeometry(1.3 * MM, 1.8 * MM, 24), brass, [x, 5.5, front + 0.04])
    ring.material.side = THREE.DoubleSide
    addCylinder(sensor, `sensor-mounting-screw-${index + 1}`, 1.75, 2, [x, 5.5, -front - 2], steel, 'z')
  }
  addCylinder(sensor, 'sensor-sensitivity-dial', 2, 0.4, [0, 28.62, -1.5], brass)
  addBox(sensor, 'sensor-dial-slot', [2.5, 0.04, 0.45], [0, 28.84, -1.5], black)
  for (const [index, color] of [0xe9b72c, 0x5da33b].entries()) {
    addBox(sensor, `sensor-status-led-${index + 1}`, [1.5, 0.45, 2], [(index ? 1 : -1) * spec.width / 4, 28.62, front - 2], material(color, { roughness: 0.2 }), 0.2)
  }
  const logo = labelMaterial((ctx) => {
    ctx.fillStyle = '#0067aa'
    ctx.fillRect(0, 0, 512, 256)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 154px sans-serif'
    ctx.fillText('SICK', 40, 173, 430)
  }, 0x0067aa)
  addMesh(sensor, 'sensor-brand-label', new THREE.PlaneGeometry((spec.width - 5.2) * MM, 3.2 * MM), logo, [0, 8.8, front + 0.07])
  addBox(sensor, 'sensor-side-panel', [0.18, 18, spec.depth - 3.6], [-spec.width / 2 - 0.03, 16, 0], material(0x004c81), 0.07)
  addBox(sensor, 'sensor-side-seam', [0.22, 0.3, spec.depth - 2.2], [-spec.width / 2 - 0.04, 7.3, 0], black)
  // 金属螺纹接头参考用户图片，随本体横放，接口朝沿轨方向。
  addCylinder(sensor, 'sensor-connector-seat', 3.6, 2, [0, -1, 0], black)
  addCylinder(sensor, 'sensor-connector', 3.8, 7.5, [0, -5.75, 0], steel)
  for (let i = 0; i < 5; i++) addCylinder(sensor, `sensor-connector-thread-${i}`, 4, 0.35, [0, -3.2 - i * 1.15, 0], brass)
  addCylinder(sensor, 'sensor-connector-insulator', 2.9, 0.6, [0, -9.7, 0], black)
  for (const [i, [x, z]] of [[-1, -1], [1, -1], [0, 1]].entries()) {
    addCylinder(sensor, `sensor-connector-pin-${i}`, 0.4, 0.8, [x, -10.4, z], brass)
  }
  return sensor
}

/** 地图与部件库共用安装几何：腹板贴卡、顶槽码片、侧锁支架及朝上漫反射光电。 */
export function createTrackAttachment(kind, { side = 'left', id, anchor = ANCHORS[kind] } = {}) {
  if (!ANCHORS[kind]) throw new Error(`未知安装附件：${kind}`)
  const group = new THREE.Group()
  group.name = `track-attachment-${kind}${id ? `-${id}` : ''}`
  group.userData = { attachmentKind: kind, ...(id ? { attachmentId: id } : {}), anchor }
  const sign = side === 'right' ? -1 : 1
  if (kind === 'rfid' || kind === 'qrcode') buildPositioningTag(group, sign, id, kind)
  else if (kind === 'mark') buildMark(group, sign)
  else buildDiffuseSensor(group, sign)
  return group
}
