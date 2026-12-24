import { HOIST_FIELDS, hoistSettings } from '../components/track-models/hoistSettings.js'
import { bindingKey, motionFields, validateMotion } from '../motion/registry.js'

export function hoistTarget(id) {
  const partId = 'rgv-suspended'
  return { id: 'vehicle:' + id, partId, label: id + ' · 倒吊式升降天车',
    fields: motionFields(partId).filter(f => Object.hasOwn(HOIST_FIELDS, f.key)) }
}

// 车号与属性必须同时匹配。预览车的点表单独保存，地图换图、清理悬空绑定时不受影响。
export function readHoists(rows) {
  if (!Array.isArray(rows)) throw new Error('天车配置应为列表')
  const ids = new Set()
  return rows.map(row => {
    const id = typeof row?.id === 'string' ? row.id.trim() : ''
    if (!id || id.length > 64 || ids.has(id)) throw new Error('天车编号无效或重复')
    ids.add(id)
    if (Object.keys(HOIST_FIELDS).some(k => row[k] === undefined)) throw new Error('天车升降参数不完整')
    const result = { id, ...hoistSettings(row) }
    if (row.bindings !== undefined) {
      const { bindings } = validateMotion({ delay: 0, bindings: row.bindings })
      const target = hoistTarget(id)
      const allowed = new Set(target.fields.map(f => bindingKey(target, f.key)))
      for (const [key, b] of Object.entries(bindings)) {
        if (!allowed.has(key) || Object.values(b.points).some(p => p.kind === 'sample')) throw new Error('天车变量与车号或属性不匹配')
      }
      if (Object.keys(bindings).length) result.bindings = JSON.parse(JSON.stringify(bindings))
    }
    return result
  })
}
