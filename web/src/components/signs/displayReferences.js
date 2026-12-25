import { FACES } from './bodyMarks.js'
import { signModes } from './signRegistry.js'
import { layoutLabels } from './planSigns.js'

export const groups = { vehicle:'小车', module:'轨道', station:'工位', marker:'附件', mount:'负载', sub:'机构', equipment:'通用设备', part:'单件', factory:'工厂', work:'工位', rack:'附件' }
export const targetType = t => t.equipmentId ? 'equipment' : t.key.split(':')[0]
export const targetName = t => t.caption || (t.moving || !t.name || t.name === t.id ? t.id : t.name + ' · ' + t.id)
export const searchText = t => [targetName(t), t.id, t.partId, t.lineId, t.kind, t.equipmentId].join(' ').toLowerCase()

// 单件、工厂和方案使用不同的设备键。只有整车可以配置车身标识。
export function vehicleKey(id, scope) {
  return (scope?.startsWith('part.') ? 'part:' : scope === 'factory' ? 'factory:' : 'vehicle:') + id
}

export function displayUrl(target = '', scope = 'plan', board = '', face = '') {
  const query = new URLSearchParams({ display:target })
  if (scope && scope !== 'plan') query.set('scope', scope)
  if (board) query.set('board', board)
  if (face) query.set('face', face)
  return '#/vehicles?' + query
}

// 直接投影实际牌面和安装面，不按模板名、车号或目标去重。
export function signReferences(doc, targets) {
  const objects = new Map(targets.map(t => [t.key, t]))
  const names = layoutLabels(doc.templates)
  return doc.boards.map(b => {
    const target = objects.get(b.target)
    const position = [target?.moving ? '跟随' : '固定', signModes[b.mode]]
    if (!b.enabled) position.push('停用')
    if (target?.dormant) position.push('未装载')
    return { id:b.id, board:b.id, templateId:b.templateId, name:names.get(b.templateId), target, position:position.join(' · '), key:b.target }
  })
}

export function markReferences(doc, cars, scope) {
  const objects = new Map(cars.map(c => [c.id, { ...c, key:vehicleKey(c.id, scope), moving:true }]))
  const names = layoutLabels(doc.templates || [])
  return doc.faces.filter(f => f.templateId).map(f => ({
    id:JSON.stringify([f.vehicle, f.face]), face:f.face, templateId:f.templateId, name:names.get(f.templateId),
    target:objects.get(f.vehicle), key:vehicleKey(f.vehicle, scope), position:FACES[f.face]
  }))
}

export function referenceCounts(rows) {
  const counts = new Map()
  for (const row of rows) counts.set(row.templateId, (counts.get(row.templateId) || 0) + 1)
  return counts
}
