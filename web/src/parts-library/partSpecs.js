// 工程校验从这里读取部件能力，不加载三维实例和负载插件代码。
/** 双头 RGV 顶板的实际纵向长度：2.56 场景单位 × 180 mm。 */
export const RGV_VEHICLE_LENGTH_MM = 2.56 * 180
export const PARTS_MIN_TRACK_LENGTH_MM = 200
export const DEFAULT_FLIP_TRACK_LENGTH_MM = RGV_VEHICLE_LENGTH_MM + 60

export function formatNumber(value, digits = 6) {
  return String(Number(Number(value).toFixed(digits)))
}

/** 带符号毫米读数（正数显式加 +，负数用 ASCII 连字符，便于状态栏等宽对齐）。 */
export function signedMm(value) {
  const text = value.toFixed(1)
  return `${value >= 0 ? '+' : ''}${text} mm`
}

export const TRACK_SPECS = Object.freeze({
  'track-straight': { moduleId: 'straight' },
  'track-curve-left': { moduleId: 'curve-left' },
  'track-curve-right': { moduleId: 'curve-right' },
  'track-rotation-left': {
    moduleId: 'rotation-left',
    positions: [
      { value: 0, label: 'A 口（直行）', action: 'to-a', actionLabel: '切到 A 口（直行）' },
      { value: 1, label: 'B 口（分支）', action: 'to-b', actionLabel: '切到 B 口（分支）' }
    ],
    describe: (t) => `导向板位置进度 ${Math.round(t * 100)}% · ${t < 0.5 ? '直行 A 口抬起' : t > 0.5 ? '分支 B 口抬起' : '两导向板切换中'}`
  },
  'track-rotation-right': {
    moduleId: 'rotation-right',
    positions: [
      { value: 0, label: 'A 口（直行）', action: 'to-a', actionLabel: '切到 A 口（直行）' },
      { value: 1, label: 'B 口（分支）', action: 'to-b', actionLabel: '切到 B 口（分支）' }
    ],
    describe: (t) => `导向板位置进度 ${Math.round(t * 100)}% · ${t < 0.5 ? '直行 A 口抬起' : t > 0.5 ? '分支 B 口抬起' : '两导向板切换中'}`
  },
  'track-translation': {
    moduleId: 'translation',
    positions: [
      { value: 0, label: 'A 车位（−X 线）', action: 'to-a', actionLabel: '平移到 A 车位' },
      { value: 1, label: 'B 车位（+X 线）', action: 'to-b', actionLabel: '平移到 B 车位' }
    ],
    describe: (t, _moving, { params }) => {
      const offset = (t - 0.5) * params.pitch
      return `活动桥偏移 ${signedMm(offset)} · 中心距 ${formatNumber(params.pitch)} mm · 总长 ${formatNumber(params.length)} mm · 开口 ${formatNumber(params.opening)} mm`
    }
  },
  'track-dual-transfer': {
    moduleId: 'dual-transfer',
    positions: [
      { value: 0, label: '1 号位', action: 'to-a', actionLabel: '回到 1 号位' },
      { value: 1, label: '2 号位', action: 'to-b', actionLabel: '移到 2 号位' }
    ],
    describe: (t, moving, { params }) => {
      const state = moving ? '双轨同步横移中' : t === 0 ? '主轨接通主干道' : '主轨对接支轨，副轨接通主干道'
      return `${state} · 轨长 ${formatNumber(params.length)} mm · 横移 ${formatNumber(t * params.pitch)} / ${formatNumber(params.pitch)} mm`
    }
  },
  'track-rot90': {
    moduleId: 'rot90_single',
    positions: [
      { value: 0, label: '0°（沿 X 轴）', action: 'to-0', actionLabel: '转到 0°（沿 X 轴）' },
      { value: 1, label: '90°（沿 Z 轴）', action: 'to-90', actionLabel: '转到 90°（沿 Z 轴）' }
    ],
    describe: (t, _moving, { params }) => `旋转轨转角 ${(t * 90).toFixed(1)}° · 旋转轨长 ${formatNumber(params.length)} mm`
  },
  'track-end-transfer': {
    moduleId: 'end-transfer',
    positions: [
      { value: 0, label: '1 号位（−X）', action: 'to-a', actionLabel: '平移到 1 号位' },
      { value: 1, label: '2 号位（+X）', action: 'to-b', actionLabel: '平移到 2 号位' }
    ],
    describe: (t, _moving, { model, params }) => {
      const pitch = model.pitch ?? params.pitch
      const length = model.length ?? params.length
      return `活动轨偏移 ${signedMm((t - 0.5) * pitch)} · 轨距 ${formatNumber(pitch)} mm · 活动轨长 ${formatNumber(length)} mm`
    }
  },
  'track-lift': {
    moduleId: 'lift',
    positions: [
      { value: 0, label: '上位（载车）', action: 'to-upper', actionLabel: '升到上位' },
      { value: 1, label: '下位（载车）', action: 'to-lower', actionLabel: '降到下位' }
    ],
    describe: (t, _moving, { model }) => `升降进度 ${Math.round(t * 100)}% · 行程 ${formatNumber(model.travel)} mm · 轨长 ${formatNumber(model.length)} mm · 单程 ${formatNumber(model.config.durationSec)} s`
  }
})

/** 列出所有可构建的目录 id（测试用）。 */
export function listBuildablePartIds() {
  return Object.keys(TRACK_SPECS).concat(['track-pin-rack', 'track-flip', 'track-servo-three-way', 'track-telescopic-transfer', 'rgv-dual', 'rgv-single-head', 'rgv-pin-rack', 'rgv-suspended', 'rgv-side-mounted', 'payload-pallet', 'payload-three-axis', 'payload-lift-dual-belt', 'attachment-rfid', 'attachment-qrcode', 'attachment-mark', 'attachment-sensor'])
}
