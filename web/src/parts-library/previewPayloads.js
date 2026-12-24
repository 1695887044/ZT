import { PAYLOAD_LIST, LIFT_MIN, LIFT_MAX } from '../components/track-models/payloadRegistry.js'
import { MM } from '../components/track-models/railProfile.js'
import { motionFields, payloadParts } from '../motion/registry.js'

// 内置载荷沿用运行属性标识。输入为模型毫米，不改变地图的标定或车体运动。
const travel = (LIFT_MAX - LIFT_MIN) / MM
export const previewLoads = PAYLOAD_LIST.map(({ id, name }) => ({
  id, name: name + ' · 内置', anchor: 'payloadMount', file: '内置载荷 · 单件预览',
  guide: id === 'lift_dual_belt' ? '顶升从最低位向上计 0–' + Number(travel.toFixed(3)) + ' mm。皮带方向用负数、零、正数表示反转、停止、正转。'
    : id === 'three_axis' ? '按模型毫米输入。X、Z 从中心计，Y 从上限向下计，超出行程时停在端点。' : '',
  fields: motionFields(payloadParts[id]).map(({ key, label, driver, unit }) => ({
    key, label, unit, type: driver === 'flag' ? 'boolean' : 'number',
    optional: key === 'cargo' && id !== 'pallet'
  }))
}))

export function applyPreviewReading(payload, packet) {
  if (!packet) return
  payload.setDemo?.(false)
  if (!packet.ready) {
    payload.setBeltSpeed?.(0)
    return
  }
  const data = packet.data
  switch (payload.type) {
    case 'pallet': payload.setCargoVisible(data.cargo); break
    case 'three_axis': payload.setAxes({ x: data.x * MM, y: data.y * MM, z: data.z * MM }); break
    case 'lift_dual_belt':
      payload.setLiftProgress(data.lift / travel)
      payload.setBeltSpeed(data.belt)
      break
  }
}
