import { replaceProperties } from './propertyModels.js'
import { validateMotion } from '../motion/registry.js'

export const modelsOf = doc => doc?.motion?.properties?.models || []
export const modelKey = doc => JSON.stringify(modelsOf(doc))

// 新导入方案保留目标项目已有定义。遇到同名不同定义需先在属性管理器中消除冲突。
function mergeModels(existing, incoming) {
  const models = JSON.parse(JSON.stringify(existing))
  for (const item of incoming) {
    const current = models.find(m => m.partId === item.partId)
    if (!current) { models.push(item); continue }
    for (const f of item.fields) {
      const prev = current.fields.find(x => x.key.toLowerCase() === f.key.toLowerCase())
      if (!prev) current.fields.push(f)
      else if (JSON.stringify(prev) !== JSON.stringify(f)) throw Error('目标项目已有不同定义，请先核对属性 ' + f.key)
    }
  }
  return models
}

function applyModels(doc, models) {
  const next = replaceProperties(doc.motion, {version:1,models,instances:doc.motion?.properties?.instances || []})
  return validateMotion(next, {allowLegacyCargo:true})
}

// 1.0.12 核心只有单方案版本接口。只在用户明确确认后逐份追加，遇到过期版本立即停止。
export async function syncLegacyDesigns(project, input, update) {
  if (project.propertySync || !input.propertyUpdates.length) return ''
  const models = modelsOf(input.document)
  for (const [index,ref] of input.propertyUpdates.entries()) {
    const row = project.designs.find(d=>d.id===ref.id)
    try {
      const motion = applyModels(row.document, models)
      await update(row.id,{name:row.name,revision:ref.revision,document:{...row.document,motion}})
    } catch (e) {
      return '当前方案已保存，另外 ' + index + ' 份已同步。在「' + row.name + '」处停止，剩余 ' +
        (input.propertyUpdates.length-index) + ' 份未确认同步。请核对项目后重新保存当前方案。' + e.message
    }
  }
  return ''
}

export function preparePropertySave(project, design, id) {
  const document = {...design.document}
  const models = id ? modelsOf(document) : mergeModels(modelsOf(project.designs[0]?.document), modelsOf(document))
  if (!id && JSON.stringify(models) !== modelKey(document)) document.motion = applyModels(document, models)
  const propertyUpdates = []
  for (const other of project.designs) {
    if (other.id === id || modelKey(other.document) === JSON.stringify(models)) continue
    try {
      const motion = applyModels(other.document, models)
      if (Object.keys(motion.bindings).length !== Object.keys(other.document.motion?.bindings || {}).length)
        throw Error('有属性仍在绑定变量，请先解绑后再移除')
      propertyUpdates.push({id:other.id, revision:other.revision})
    } catch (e) { throw Error('同步到「' + other.name + '」失败，' + e.message) }
  }
  return {...design,document,projectRevision:project.revision,propertyUpdates}
}
