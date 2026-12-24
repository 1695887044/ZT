import { createBoard, emptySigns, nextId, starterTemplates } from './signModel.js'

// 同一方案只有一个可编辑模板库。设备文件仍携带其所用模板的快照，可单独导出，
// 也可由旧版打开。只有明确记录的引用才能合并，不能按旧文件中相同的名称或 ID 猜测。
export function planSigns(map, equipment) {
  const templates = [...map.templates], boards = [...map.boards]
  if (equipment) {
    const refs = new Set(equipment.sharedTemplates)
    const ids = new Map()
    for (const source of equipment.templates) {
      const existing = templates.find(t => t.id === source.id)
      if (existing && refs.has(source.id) && JSON.stringify(existing) === JSON.stringify(source)) {
        ids.set(source.id, source.id)
        continue
      }
      const id = existing ? nextId(templates, 'device-layout-') : source.id
      ids.set(source.id, id)
      templates.push({ ...source, id })
    }
    const used = new Set(boards.map(b => b.id))
    for (const board of equipment.boards) {
      const id = used.has(board.id) ? nextId(boards, 'device-board-') : board.id
      used.add(id)
      boards.push({ ...board, id, templateId: ids.get(board.templateId) })
    }
  }
  return { templates: templates.length ? templates : starterTemplates(), boards }
}

// 接收的是所有对象一起校验后的文档。保留与信息牌无关的车身标识和设备几何。
export function splitPlanSigns(doc, map, equipmentTargets) {
  const keys = new Set(equipmentTargets.map(t => t.key))
  const device = emptySigns(), boards = []
  for (const b of doc.boards) (keys.has(b.target) ? device.boards : boards).push(b)
  const used = new Set(device.boards.map(b => b.templateId))
  device.templates = doc.templates.filter(t => used.has(t.id))
  device.sharedTemplates = device.templates.map(t => t.id)
  return {
    map: { ...map, templates: doc.templates, boards },
    equipment: device.boards.length ? device : undefined
  }
}

// 只引用版式，始终为对象分配独立实例。不能带入其他牌的设备或变量。
export function linkTemplate(doc, targets, templateId) {
  if (!doc.templates.some(t => t.id === templateId)) throw Error('信息牌模板不存在，请重新选择。')
  const linked = new Set(doc.boards.filter(b => b.templateId === templateId).map(b => b.target))
  const next = { ...doc, boards: [...doc.boards] }
  for (const target of targets) {
    if (!target?.key || linked.has(target.key) || target.dormant) continue
    next.boards.push(createBoard(next, target, templateId))
    linked.add(target.key)
  }
  return next.boards.length === doc.boards.length ? doc : next
}

export function unlinkBoard(doc, target, boardId) {
  const boards = doc.boards.filter(b => b.target !== target || b.id !== boardId)
  return boards.length === doc.boards.length ? doc : { ...doc, boards }
}

export function layoutLabels(templates) {
  const seen = new Set(), repeated = new Set()
  for (const t of templates) {
    if (seen.has(t.name)) repeated.add(t.name)
    seen.add(t.name)
  }
  return new Map(templates.map(t => [t.id, repeated.has(t.name) ? t.name + ' · ' + t.id : t.name]))
}
