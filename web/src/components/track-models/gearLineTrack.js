import * as THREE from 'three'
import { MM } from './railProfile.js'
import { PIN_RACK, createPinRackTrack, setRackCutaway } from './pinRackTrack.js'
import { PIN_RACK_PLATE } from './railPlates.js'
import { SINGLE_MODE_LINE_LAYOUT as layout } from './singleModeLineLayout.js'
import { PIN_DRIVE } from './rgvPinRackVehicle.js'

// 仅用于内置齿轮线。路线、端口和停车点仍取原图。四条销排以长轨中点的一根销为共同基准。
const origin = (layout.longRailStartX + layout.longRailEndX) / 2
export const GEAR_LINE_ZERO = origin - PIN_RACK.pitch / 2

export function createGearLineTrack(instance) {
  const { x, z, params, rot } = instance
  const moving = instance.moduleId === 'end-transfer'
  const { pitch } = PIN_RACK
  // 长轨两端各留 1 mm 接缝。活动轨的销列分别向内偏 3 mm，轨身中心与停车点完全重合。
  const length = params.length - (moving ? 0 : 2)
  const pinOffset = origin + Math.round((x - origin) / pitch) * pitch - x
  const group = createPinRackTrack(length, { pinOffset, moving, simplified: true })
  group.userData.plateId = PIN_RACK_PLATE.id
  group.position.set(x * MM, PIN_DRIVE.railY * MM, z * MM)
  // 右端的端口方向相反。仅横移方向取决于端口，实体的开口始终朝世界 −Z。
  group.rotation.y = Math.PI / 2
  function setProgress(t) {
    const shift = (0.5 - THREE.MathUtils.clamp(t, 0, 1)) * Math.sin(rot) * params.pitch
    group.position.z = (z + shift) * MM
  }
  if (moving) setProgress(0)
  return {
    group, setProgress: moving ? setProgress : undefined,
    setCutaway: enabled => setRackCutaway(group, enabled)
  }
}
