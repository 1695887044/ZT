// 独立「单模线」演示的几何与节拍参数（单位：mm / s）。
// 只描述地图布局，不依赖 trackRegistry，供注册表、独立 3D 视图和纯仿真共同使用。
export const SINGLE_MODE_LINE_LAYOUT = Object.freeze({
  widthMm: 8180,
  heightMm: 510,
  gaugeMm: 250,
  topMarginMm: 106,
  upperRailZ: 106,
  lowerRailZ: 356,
  transferLengthMm: 470,
  longRailLengthMm: 7240,
  longRailStartX: 470,
  longRailEndX: 7710,
  leftTransferCenterX: 235,
  rightTransferCenterX: 7945,
  transferCenterZ: 231,
  vehicleCount: 11,
  speedMmPerSec: 420,
  shiftSeconds: 1.0,
  resetSeconds: 0.25,
  warmupSeconds: 90,
  // 车体长度取已交付的窄型单车头车模（rgvSingleHeadVehicle.js）不含货外形长度 230.4 mm；
  // 内置示意货件足印 176.4 × 223.2 mm 不超出顶板，含货外形长度同为 230.4 mm。
  // minGapMm=60 是车头到前车车尾的净空假设（非现场实测），最小中心距 = 230.4 + 60 = 290.4 mm。
  vehicleLengthMm: 230.4,
  minGapMm: 60,
  stationX: Object.freeze([490, 1310, 2040, 2890, 3410, 4010, 4610, 5210, 6210, 7510])
})

export const SINGLE_MODE_LINE_STATIONS = Object.freeze(
  SINGLE_MODE_LINE_LAYOUT.stationX.map((x, index) => Object.freeze({
    id: `W${String(index + 1).padStart(2, '0')}`,
    index,
    label: `工位 ${String(index + 1).padStart(2, '0')}`,
    shortLabel: String(index + 1).padStart(2, '0'),
    x,
    z: SINGLE_MODE_LINE_LAYOUT.upperRailZ,
    routeS: x - SINGLE_MODE_LINE_LAYOUT.longRailStartX
  }))
)

export function singleModeAdjacentTravelSeconds() {
  const layout = SINGLE_MODE_LINE_LAYOUT
  const xs = layout.stationX
  return xs.slice(0, -1).map((x, index) => ({
    from: index,
    to: index + 1,
    distanceMm: xs[index + 1] - x,
    seconds: (xs[index + 1] - x) / layout.speedMmPerSec
  }))
}
