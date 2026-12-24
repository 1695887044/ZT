// 单轨 90° 旋转切轨：只有一根绕中心旋转的工字直轨，底部带旋转支座、行程刻度与限位挡块。
// 局部坐标用 mm：+X 东、+Z 南、+Y 上，回转中心在 (0, 0, 0)。
// progress = 0 时轨沿 X 轴（连通 west ↔ east），progress = 1 时绕 Y 旋转 90° 沿 Z 轴
// （连通 north ↔ south）；中间进度为连续过渡角，四个端口全部禁止进车。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MM, RAIL_PROFILE } from './railProfile.js'

export const ROT90_DEFAULT_LENGTH = 1100
export const ROT90_TRAVEL = Math.PI / 2
const SIDES = [-1, 1]

// 端口表（局部 mm）。outX/outZ 为朝外单位切向，供端口吸附与拼接使用。
export function rotation90Ports(lengthMm = ROT90_DEFAULT_LENGTH) {
  const h = lengthMm / 2
  return {
    west: { x: -h, z: 0, outX: -1, outZ: 0 },
    east: { x: h, z: 0, outX: 1, outZ: 0 },
    north: { x: 0, z: -h, outX: 0, outZ: -1 },
    south: { x: 0, z: h, outX: 0, outZ: 1 }
  }
}

function mk(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.35, ...opts })
}

function place(geometry, material, { x = 0, y = 0, z = 0, name = '' } = {}) {
  const part = new THREE.Mesh(geometry, material)
  part.position.set(x, y, z)
  if (name) part.name = name
  part.castShadow = part.receiveShadow = true
  return part
}

/**
 * 生成单轨 90° 旋转切轨。length 为轨长 mm（1000~1200 与既有切轨协调），
 * materials 可传入共享的 rail / groove 材质，主题切换时与直轨、弯轨一起变色。
 */
export function createSingleRailRotation90(
  profile = RAIL_PROFILE,
  { length = ROT90_DEFAULT_LENGTH, materials = null } = {}
) {
  const group = new THREE.Group()
  group.name = 'rot90-single'
  const span = length * MM

  const railMat = materials?.rail ?? mk(0xc9cfd8, { roughness: 0.3, metalness: 0.82, side: THREE.DoubleSide })
  const grooveMat = materials?.groove ?? mk(0x4e5663, { roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide })
  const baseMat = mk(0x39414c, { roughness: 0.55, metalness: 0.5 })
  const ringMat = mk(0x7d8794, { roughness: 0.4, metalness: 0.65, side: THREE.DoubleSide })
  const accentMat = mk(0x169e91, { roughness: 0.38, metalness: 0.32 })
  const stopMat = mk(0x6b7480, { roughness: 0.45, metalness: 0.55 })
  const capMat = mk(0xf59e0b, { roughness: 0.42, metalness: 0.25 })

  // ---------- 固定底座：转盘底板、外圈导轨、90° 行程弧与四角限位挡块 ----------
  const base = new THREE.Group()
  base.name = 'rot90-base'
  group.add(base)

  const plate = place(new THREE.CylinderGeometry(0.62, 0.66, 0.014, 48), baseMat, {
    y: 0.007,
    name: 'rotation-base-plate'
  })
  plate.castShadow = false
  base.add(plate)

  const ring = place(new THREE.TorusGeometry(0.56, 0.011, 10, 64), ringMat, {
    y: 0.016,
    name: 'rotation-ring'
  })
  ring.rotation.x = -Math.PI / 2
  ring.castShadow = false
  base.add(ring)

  // 90° 行程弧：绕 +Y 从 +X 扫向 −Z，与轨体实际旋转方向一致。
  const travel = place(new THREE.TorusGeometry(0.49, 0.012, 10, 40, ROT90_TRAVEL), accentMat, {
    y: 0.018,
    name: 'rotation-travel-arc'
  })
  travel.rotation.x = -Math.PI / 2
  travel.castShadow = false
  base.add(travel)

  // 0° / 45° / 90° 行程刻度。
  const tickGeo = new THREE.BoxGeometry(0.05, 0.006, 0.014)
  for (const deg of [0, 45, 90]) {
    const a = THREE.MathUtils.degToRad(deg)
    const tick = place(tickGeo, accentMat, {
      x: Math.cos(a) * 0.545,
      y: 0.017,
      z: -Math.sin(a) * 0.545,
      name: `rotation-tick-${deg}`
    })
    tick.rotation.y = a
    tick.castShadow = false
    base.add(tick)
  }

  // 四角限位挡块放在两条对角线上：0° 与 90° 两个终位都在轨底翼缘宽度之外，
  // 转到中间态时被翼缘盖住，高度压在翼缘厚度内，不会穿出轨道顶面。
  const stopGeo = new RoundedBoxGeometry(0.09, 0.04, 0.09, 2, 0.008)
  const capGeo = new THREE.CylinderGeometry(0.043, 0.043, 0.012, 16)
  for (const sx of SIDES) {
    for (const sz of SIDES) {
      base.add(place(stopGeo, stopMat, { x: sx * 0.4, y: 0.034, z: sz * 0.4, name: 'rotation-limit-stop' }))
      base.add(place(capGeo, capMat, { x: sx * 0.4, y: 0.06, z: sz * 0.4, name: 'rotation-limit-cap' }))
    }
  }

  // ---------- 旋转部分：中心转台 + 一根工字直轨 ----------
  const rotor = new THREE.Group()
  rotor.name = 'rot90-rotor'
  group.add(rotor)

  rotor.add(place(new THREE.CylinderGeometry(0.27, 0.31, 0.03, 40), baseMat, {
    y: 0.027,
    name: 'rotation-hub'
  }))

  const beam = new THREE.Group()
  beam.name = 'rot90-beam'
  rotor.add(beam)

  function part(geometry, material, { x = 0, y = 0, z = 0 } = {}) {
    const mesh = place(geometry, material, { x, y, z })
    beam.add(mesh)
    return mesh
  }

  // 工字截面沿 X 轴展开：翼缘 / 腹板 / 型材槽线的长边都取轨长。
  const topFlange = new RoundedBoxGeometry(span, profile.flangeThickness, profile.flangeWidth, 4, profile.flangeRadius)
  part(topFlange, railMat, { y: profile.topFlangeY })
  part(new RoundedBoxGeometry(span, profile.flangeThickness, profile.flangeWidth, 4, profile.flangeRadius), railMat, {
    y: profile.bottomFlangeY
  })
  part(new THREE.BoxGeometry(span, profile.webHeight, profile.webWidth), railMat, { y: profile.webY })
  for (const side of SIDES) {
    part(new THREE.BoxGeometry(span, profile.flangeSlotThickness, profile.flangeSlotWidth), grooveMat, {
      y: profile.topSlotY,
      z: side * profile.flangeSlotOffset
    })
    part(new THREE.BoxGeometry(span, profile.flangeSlotThickness, profile.flangeSlotWidth), grooveMat, {
      y: profile.bottomSlotY,
      z: side * profile.flangeSlotOffset
    })
    part(new THREE.BoxGeometry(span, profile.webSlotHeight, profile.webSlotWidth), grooveMat, {
      y: profile.webY,
      z: side * profile.webSlotOffset
    })
  }

  // 两端顶面各一条青色标记，提示旋转轨的两个对接端面。
  const markerGeo = new THREE.BoxGeometry(0.2, 0.003, 0.24)
  for (const side of SIDES) {
    part(markerGeo, accentMat, {
      x: side * (span / 2 - 0.16),
      y: profile.topFlangeY + profile.flangeThickness / 2 + 0.0018
    })
  }

  function setProgress(p) {
    const t = THREE.MathUtils.clamp(Number.isFinite(Number(p)) ? Number(p) : 0, 0, 1)
    rotor.rotation.y = t * ROT90_TRAVEL
    return t
  }
  setProgress(0)

  return {
    group,
    setProgress,
    length,
    travel: ROT90_TRAVEL,
    ports: rotation90Ports(length)
  }
}
