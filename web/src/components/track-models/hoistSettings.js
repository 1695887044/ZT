// 属性键与运行属性、方案中的天车实例共用。hoist 沿用已有的吊具轴标识，向下为正。
export const HOIST_FIELDS = Object.freeze({
  travel: { label: '最大升降行程', unit: 'mm', default: 240, min: 1, step: 1 },
  hoist: { label: '当前下放高度', unit: 'mm', default: 0, min: 0, step: 1 },
  speed: { label: '升降速度', unit: 'mm/s', default: 80, min: 0.01, step: 1 }
})

export function hoistSettings(values = {}) {
  const result = {}
  for (const [key, field] of Object.entries(HOIST_FIELDS)) {
    const value = values[key] === undefined ? field.default : values[key]
    if (!Number.isFinite(value) || value < field.min) {
      throw new RangeError(field.label + '不能小于 ' + field.min + ' ' + field.unit)
    }
    result[key] = value
  }
  if (result.hoist > result.travel) throw new RangeError('当前下放高度不能超过最大升降行程')
  return result
}

