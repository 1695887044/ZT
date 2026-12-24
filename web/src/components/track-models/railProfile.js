// 工字形铝型材截面与单位约定：布局用 mm 表达，进入场景时除以 180 换算一次。
// 供直轨、固定弯、平移切轨、旋转切轨和车体工厂共用，避免多处维护同一组尺寸。
export const MM = 1 / 180

export const RAIL_PROFILE = Object.freeze({
  flangeWidth: 0.60,
  flangeThickness: 0.115,
  flangeRadius: 0.012,
  topFlangeY: 0.6125,
  bottomFlangeY: 0.0775,
  webWidth: 0.16,
  webHeight: 0.42,
  webY: 0.345,
  flangeSlotOffset: 0.155,
  flangeSlotWidth: 0.045,
  flangeSlotThickness: 0.006,
  topSlotY: 0.6705,
  bottomSlotY: 0.0195,
  webSlotOffset: 0.0805,
  webSlotWidth: 0.008,
  webSlotHeight: 0.085
})

// 下翼缘上表面即轮子行走面，模型里等于 0.0775 + 0.115 / 2 = 0.135。
export function runwayY(p = RAIL_PROFILE) {
  return p.bottomFlangeY + p.flangeThickness / 2
}

export function standardMaterial(color, opts = {}) {
  return { color, roughness: 0.46, metalness: 0.35, ...opts }
}
