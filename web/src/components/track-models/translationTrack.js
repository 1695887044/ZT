import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const MM = 1 / 180
const SIDES = [-1, 1]
// 缺口、接缝和总长为示意值，单位 mm；中心距（横移行程）由调用方给出。
export const DEFAULT_PITCH = 400
export const TRACK_LENGTH = 1380
export const OPENING = 1000
export const SEAM = 2
// 所有可编辑轨道统一允许的最小长度（单位 mm）。
export const MIN_TRACK_LENGTH = 200
const LENGTH = TRACK_LENGTH

function straightRail(p, length, metal, groove) {
  const rail = new THREE.Group()
  const depth = length * MM
  const flange = new RoundedBoxGeometry(p.flangeWidth, p.flangeThickness, depth, 4, p.flangeRadius)
  const web = new THREE.BoxGeometry(p.webWidth, p.webHeight, depth)
  const flangeSlot = new THREE.BoxGeometry(p.flangeSlotWidth, p.flangeSlotThickness, depth)
  const webSlot = new THREE.BoxGeometry(p.webSlotWidth, p.webSlotHeight, depth)
  function add(geometry, material, x, y) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, 0)
    mesh.castShadow = mesh.receiveShadow = true
    rail.add(mesh)
  }
  add(flange, metal, 0, p.topFlangeY)
  add(flange, metal, 0, p.bottomFlangeY)
  add(web, metal, 0, p.webY)
  for (const side of SIDES) {
    add(flangeSlot, groove, side * p.flangeSlotOffset, p.topSlotY)
    add(flangeSlot, groove, side * p.flangeSlotOffset, p.bottomSlotY)
    add(webSlot, groove, side * p.webSlotOffset, p.webY)
  }
  return rail
}

// pitch 即两条平行轨的中心距，也是活动轨的横移行程。单件预览沿用 400，
// 整线演示按 R1 右手分岔 + 完整 R300 弯复算出的 972.2 传入。
export function createTranslationTrack(profile, { pitch = DEFAULT_PITCH, length = LENGTH, opening = OPENING, name = 'translation-track' } = {}) {
  const normalizedLength = Number(length)
  if (!Number.isFinite(normalizedLength) || normalizedLength < MIN_TRACK_LENGTH) {
    throw new RangeError(`length must be >= ${MIN_TRACK_LENGTH} mm`)
  }
  length = normalizedLength
  const group = new THREE.Group()
  group.name = name
  const pitchScene = pitch * MM
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9cfd8, roughness: 0.3, metalness: 0.82 })
  const groove = new THREE.MeshStandardMaterial({ color: 0x4e5663, roughness: 0.5, metalness: 0.6 })
  const moving = new THREE.MeshStandardMaterial({ color: 0x77b7e5, roughness: 0.38, metalness: 0.48 })
  const bridge = straightRail(profile, opening - 2 * SEAM, moving, groove)
  bridge.traverse((obj) => { if (obj.isMesh && obj.material !== groove) obj.material = moving })
  bridge.name = 'moving-rail'
  group.add(bridge)
  const stubLength = Math.max(0, (length - opening) / 2)
  if (stubLength > 0) {
    const stub = straightRail(profile, stubLength, metal, groove)
    for (const side of SIDES) {
      const lane = side < 0 ? 'A' : 'B'
      for (const end of SIDES) {
        const rail = stub.clone()
        rail.name = `fixed-${lane}-${end < 0 ? 'rear' : 'front'}`
        rail.position.set(side * pitchScene / 2, 0, end * (opening + stubLength) * MM / 2)
        group.add(rail)
      }
    }
    stub.geometry?.dispose?.()
    stub.traverse((obj) => obj.geometry?.dispose?.())
  }
  function setProgress(t) {
    bridge.position.x = (THREE.MathUtils.clamp(t, 0, 1) - 0.5) * pitchScene
  }
  setProgress(0)
  return { group, setProgress, pitch, length, opening }
}
