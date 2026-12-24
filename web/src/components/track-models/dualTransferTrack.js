import * as THREE from 'three'
import { MM } from './railProfile.js'
import { createStaticRail } from './rgvVehicle.js'
import { DEFAULT_PITCH, MIN_TRACK_LENGTH } from './translationTrack.js'

export const DUAL_TRANSFER_PARAMS = Object.freeze({
  length: { label: '单根轨长', unit: 'mm', default: 600, min: MIN_TRACK_LENGTH, max: 10000, step: 10 },
  pitch: { label: '中心距 / 行程', unit: 'mm', default: DEFAULT_PITCH, min: 200, max: 4000, step: 10 }
})

export function dualTransferDimensions(params = {}) {
  const result = {}
  for (const [key, spec] of Object.entries(DUAL_TRANSFER_PARAMS)) {
    const raw = params[key] === undefined ? spec.default : params[key]
    const value = Number(raw)
    if (!Number.isFinite(value) || value < spec.min || value > spec.max) {
      throw new RangeError(`${spec.label}须在 ${spec.min}–${spec.max} mm 内`)
    }
    result[key] = value
  }
  return result
}

// 局部 X=0 是固定主干道。两根工字轨通过同一个空分组同步横移。
export function createDualTransferTrack(profile, params) {
  const { length, pitch } = dualTransferDimensions(params)
  const group = new THREE.Group()
  group.name = 'dual-transfer-track'
  const carriage = new THREE.Group()
  carriage.name = 'dual-transfer-carriage'
  group.add(carriage)
  const metal = (color, metalness = 0.55) => new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.37 })
  const groove = metal(0x334155)
  function rail(name, x, color) {
    const built = createStaticRail(profile, { lengthMm: length, flow: false, materials: { rail: metal(color, 0.42), groove } })
    built.group.name = name
    built.group.position.x = x * MM
    carriage.add(built.group)
    return built.group
  }
  const mainRail = rail('main-rail', 0, 0x70b6eb)
  const auxRail = rail('aux-rail', -pitch, 0xe4ac62)

  function setProgress(value) {
    const progress = THREE.MathUtils.clamp(value, 0, 1)
    carriage.position.x = pitch * progress * MM
  }

  // 沿轨道自身的横移方向推算两端的包围盒，取景时不改变当前位置。
  function expandMotionBounds(box) {
    const bounds = new THREE.Box3().setFromObject(group)
    const axis = new THREE.Vector3().setFromMatrixColumn(group.matrixWorld, 0)
    bounds.translate(axis.clone().multiplyScalar(-carriage.position.x))
    box.union(bounds)
    return box.union(bounds.translate(axis.multiplyScalar(pitch * MM)))
  }
  return { group, carriage, mainRail, auxRail, length, pitch, setProgress, expandMotionBounds }
}
