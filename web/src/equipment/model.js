import { validateSigns } from '../components/signs/signDocument.js'
import { equipmentTargets } from './signs.js'
import { validateFlow } from './flow.js'
import { validate } from './document.mjs'
import { resolveFace, acceptsPayload } from '../components/track-models/vehicleMounts.js'

export const kinds = { load: '背负机构', dock: '对接台', material: '物料' }
export const drives = { fixed: '固定平台', belt: '皮带输送台', roller: '滚筒输送台' }
export const empty = () => ({ version: 1, mode: 'rule', items: [] })
export const clone = data => JSON.parse(JSON.stringify(data))
export const uid = () => crypto.randomUUID().slice(0, 8)
const check = (ok, msg) => { if (!ok) throw Error(msg) }
const positive = v => Number.isFinite(v) && v > 0 && v <= 100000
const vector = v => Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x) && Math.abs(x) <= 1e6)
const label = v => typeof v === 'string' && v.trim() && v.length <= 80
export function deck(model) {
  const face = resolveFace({ modelId: model.host, plateId: 'deck', faceId: 'top' })
  check(acceptsPayload(face, model.id, 'payloadMount') && face.widthMm === model.installation.width && face.lengthMm === model.installation.length, '车型或安装面不匹配')
  return face
}
// 设备不参与自动建图。只有明确选定车型与安装面的背负机构可供演示手动装载。
export function readEquipment(data) {
  check(data?.version === 1 && ['rule', 'physics'].includes(data.mode) && Array.isArray(data.items), '设备方案格式错误')
  const ids = new Set(), slots = new Set(), used = new Set()
  const items = data.items.map(item => {
    const { kind, position, rotation } = item
    check(Object.hasOwn(kinds,kind) && vector(position) && vector(rotation), '设备类型、位置或方向无效')
    const model = validate(item.model, kind !== 'load')
    check(!ids.has(model.id), '设备编号重复')
    ids.add(model.id)
    const row = { kind, model, position, rotation }
    if (kind === 'load') {
      deck(model)
      const { point, joint } = item.grip || {}
      check(vector(point) && (joint === 'fixed' || model.joints.some(j => j.id === joint)), '请检查抓取点与刚体分组')
      row.grip = { point, joint }
    } else if (kind === 'dock') {
      const { station, drive, speed } = item
      check(label(station) && Object.hasOwn(drives,drive) && positive(speed) && Array.isArray(item.slots) && item.slots.length, '请检查停车工位、输送速度或料位')
      Object.assign(row, { station, drive, speed, slots: item.slots.map(({ id, name, point, size, joint }) => {
        check(typeof id === 'string' && /^[a-f0-9]{8}$/.test(id) && !slots.has(id) && label(name) && vector(point) && vector(size) && size.every(positive), '料位编号重复或承接区域无效')
        check(joint === 'fixed' || model.joints.some(j => j.id === joint), '料位未关联有效刚体')
        slots.add(id)
        return { id, name, point, size, joint }
      }) })
    } else {
      check(positive(item.mass) && typeof item.slot === 'string', '请检查物料质量及初始料位')
      if (item.slot) {
        check(!used.has(item.slot), '同一料位不能放两件物料')
        used.add(item.slot)
      }
      Object.assign(row, { mass: item.mass, slot: item.slot })
    }
    return row
  })
  for (const id of used) check(slots.has(id), '物料的初始料位不存在，请先移开物料')
  const clean = { version: 1, mode: data.mode, items }
  if (data.signs !== undefined) {
    clean.signs = validateSigns(data.signs, equipmentTargets(items))
    const shared = data.signs.sharedTemplates
    if (shared !== undefined) {
      const ids = new Set(clean.signs.templates.map(t => t.id))
      check(Array.isArray(shared) && shared.every(id => ids.delete(id)), '设备引用的信息牌模板不存在或重复')
      clean.signs.sharedTemplates = [...shared]
    }
  }
  if (data.flow !== undefined) clean.flow = validateFlow(data.flow,items)
  return clone(clean)
}
