import { MathUtils } from 'three'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { createDualTransferTrack } from './dualTransferTrack.js'

// 部件库示意尺寸。收回中心距等于伺服行程，副轨才能在第一段末端对准 X=0。
export function createTelescopicTransferTrack({ length = 600, servoTravel = 200, cylinderTravel = 200 } = {}) {
  if (!Number.isFinite(cylinderTravel) || cylinderTravel <= 0) throw new RangeError('气缸行程必须为正数')
  const dual = createDualTransferTrack(RAIL_PROFILE, { length, pitch: servoTravel })
  const { group, mainRail, auxRail, pitch } = dual
  group.name = 'telescopic-transfer-track'

  // 伺服移动共用横移架。气缸只改变主轨在架上的局部位置，Mark 也随其移动。
  function setTravel(servo, cylinder) {
    dual.setProgress(servo)
    mainRail.position.x = MathUtils.clamp(cylinder, 0, 1) * cylinderTravel * MM
  }

  // 单件在局部坐标中取景。收回时副轨最靠左，完全伸出时主轨最靠右。
  function getFrameBox(box) {
    const halfWidth = RAIL_PROFILE.flangeWidth / 2
    box.min.x = -pitch * MM - halfWidth
    box.max.x = (pitch + cylinderTravel) * MM + halfWidth
    return box
  }

  return { group, mainRail, auxRail, length: dual.length, servoTravel: pitch, cylinderTravel, setTravel, getFrameBox }
}
