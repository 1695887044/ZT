import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { PIN_RACK } from './pinRackTrack.js'
import { MM } from './railProfile.js'
import { PIN_RACK_PLATE } from './railPlates.js'
import { qrMaterial, createSensorHousing, DIFFUSE_SENSOR_MM, MARK_PLATE_MM } from './trackAttachments.js'

// 销齿轨采用独立的毫米坐标，里程从 -Z 端起算，指向附件中心。
export const RACK_LENGTH = PIN_RACK.count * PIN_RACK.pitch
const mark = MARK_PLATE_MM
const sensor = DIFFUSE_SENSOR_MM
export const RACK_MOUNTS = PIN_RACK_PLATE.mounts
export const rackMountRange = kind => PIN_RACK_PLATE.range(RACK_LENGTH, kind)

export function defaultRackMarkers() {
  return [
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'rfid', id: 'RFID-0' + (i + 1), offset: 40 + i * 80, side: 'left' })),
    { kind: 'mark', id: 'Mark-01', offset: 336, side: 'left' },
    { kind: 'photoelectric', id: 'PE-01', offset: 84, side: 'left' }
  ]
}

export function rackMarkerError(rows, length = RACK_LENGTH) {
  if (!Array.isArray(rows)) return '附件数据无效'
  const ids = new Set()
  const lastEnd = new Map()
  for (const item of [...rows].sort((a, b) => a?.offset - b?.offset)) {
    if (!item || !Object.hasOwn(RACK_MOUNTS, item.kind) || !['left', 'right'].includes(item.side)) return '安装面无效'
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 80 || ids.has(item.id.trim())) return '请输入非空、唯一的附件编号'
    ids.add(item.id.trim())
    const { min, max } = PIN_RACK_PLATE.range(length, item.kind)
    if (!Number.isFinite(item.offset) || item.offset < min || item.offset > max) return '中心里程范围为 ' + min + '–' + max + ' mm'
    const half = RACK_MOUNTS[item.kind].length / 2
    const face = RACK_MOUNTS[item.kind].anchor + '/' + item.side
    if (item.offset - half < (lastEnd.get(face) ?? 0)) return '同一安装面上的附件重叠，请调整里程'
    lastEnd.set(face, item.offset + half)
  }
  return ''
}

function makeBox(parent, name, sizes, center, mat, radius = 0.25) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(...sizes, 2, radius), mat)
  mesh.name = name
  mesh.position.set(...center)
  parent.add(mesh)
  return mesh
}

function screw(group, x, y, z, mat) {
  const fastener = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2, 0.9, 6), mat)
  fastener.name = 'mount-screw'
  fastener.position.set(x, y + 0.45, z)
  group.add(fastener)
}

function buildRackMark(group, steel, dark) {
  // 侧槽底 x=17，开口中心 y=13（型材底面为零）。两片薄台阶水平伸出。
  makeBox(group, 'mark-insert', [8, 5, RACK_MOUNTS.mark.length], [21, -13, 0], steel)
  for (const sign of [-1, 1]) {
    const z = sign * (mark.stepLength + mark.gap) / 2
    makeBox(group, 'mark-step', [mark.height, mark.thickness, mark.stepLength], [25 + mark.height / 2, -13, z], steel)
    screw(group, 28, -13 + mark.thickness / 2, z, dark)
  }
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf5bd24, roughness: 0.6 })
  makeBox(group, 'mark-indicator', [0.5, 5, 15], [25.25, -8, 0], yellow)
}

// 独立机架示意。保留轨道正上、正下方空间，具体外伸量和梁高需按实车包络复核。
export const RACK_SUPPORT = Object.freeze({ sensorX: 132, sensorY: -10, uprightX: 156, beamTop: -230 })

function buildRackSensor(group, steel, dark) {
  const { sensorX, sensorY, uprightX, beamTop } = RACK_SUPPORT
  const t = RACK_MOUNTS.photoelectric.thickness
  const trayY = sensorY - sensor.depth / 2
  const support = new THREE.Group()
  support.name = 'rack-support'
  support.visible = false
  group.add(support)
  const width = uprightX + 18
  makeBox(support, 'rack-crossbeam', [width, 20, 22], [width / 2, beamTop - 10, 0], steel, 1)
  const rise = trayY - t - beamTop
  makeBox(support, 'rack-upright', [12, rise, 16], [uprightX, beamTop + rise / 2, 3.5], steel, 0.8)
  makeBox(support, 'rack-upright-slot', [0.2, rise - 6, 4], [uprightX + 6, beamTop + rise / 2, 3.5], dark)

  // 仅薄托片和光电本体常显，不在两条销排、轨顶或轨底上布置紧固件。
  const start = sensorX - sensor.width / 2 - 2
  const end = uprightX + 6
  makeBox(group, 'rack-thin-arm', [end - start, t, 16], [(start + end) / 2, trayY - t / 2, 3.5], steel)
  for (const z of [-1, 8]) screw(group, uprightX, trayY, z, dark)
  const body = createSensorHousing()
  body.scale.setScalar(1 / MM)
  body.position.set(sensorX, sensorY, 9)
  group.add(body)
}

export function createRackAttachment(item) {
  const group = new THREE.Group()
  group.name = 'rack-attachment-' + item.kind
  if (item.side === 'right') group.rotation.y = Math.PI
  if (item.kind === 'rfid' || item.kind === 'qrcode') {
    const { length, height } = RACK_MOUNTS[item.kind]
    const white = new THREE.MeshStandardMaterial({ color: 0xf7f7f4, metalness: 0.03, roughness: 0.68 })
    const card = makeBox(group, item.kind + '-card', [0.9, height, length], [22.45, 10, 0], white, 0.4)
    if (item.kind === 'qrcode') {
      const label = new THREE.Mesh(new THREE.PlaneGeometry(height - 1, height - 1), qrMaterial(item.id))
      label.name = 'qrcode-label'
      label.rotation.y = Math.PI / 2
      label.position.set(22.92, 10, 0)
      group.add(label)
    } else {
      const anchor = new THREE.Object3D()
      anchor.name = 'rfid-label'
      anchor.position.x = 0.46
      anchor.rotation.y = Math.PI / 2
      anchor.userData.labelSize = { width: length, height }
      card.add(anchor)
    }
  } else {
    const steel = new THREE.MeshStandardMaterial({ color: 0xa5adb7, metalness: 0.56, roughness: 0.36 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x3c4652, metalness: 0.4 })
    if (item.kind === 'mark') buildRackMark(group, steel, dark)
    else if (item.kind === 'photoelectric') buildRackSensor(group, steel, dark)
    else throw new Error('未知的销齿轨附件')
  }
  group.position.z = item.offset - RACK_LENGTH / 2
  group.userData = { attachmentKind: item.kind, attachmentId: item.id, side: item.side, offset: item.offset }
  return group
}
