import { emptySigns, starterTemplates } from './signModel.js'
import { validateSigns } from './signDocument.js'
import { emptyMarks, validateMarks } from './bodyMarks.js'
import { withDormant } from './signRegistry.js'

export function storageKey(scene, type) {
  const marks = type === 'marks'
  const id = marks ? scene.replace(/^part\./, 'parts.') : scene
  return (marks ? 'rgv.bodyMarks.' : 'rgv.signs.') + id + '.v1'
}

// 插件延迟装载或卸下时保留已有实例，不在缺少实物时分配新挂点或订阅。
function restoredTargets(targets, data) {
  const saved = new Set((Array.isArray(data?.boards) ? data.boards : []).map(b => b?.target))
  return withDormant(targets, Array.from(saved).filter(key => typeof key === 'string' && /^(mount|sub|rack):/.test(key) && key.length <= 1024)
    .map(key => ({ key, caption:key, id:key, name:key })))
}
export function readScene(scene, type, objects, storage = localStorage) {
  const key = storageKey(scene, type)
  const raw = storage.getItem(key)
  const value = raw === null ? null : JSON.parse(raw)
  if (type === 'marks') return { key, raw, doc:raw === null ? emptyMarks() : validateMarks(value,objects) }
  const targets = restoredTargets(objects, value)
  const doc = raw === null ? emptySigns() : validateSigns(value, targets)
  return { key, raw, doc, targets }
}
export function sceneLibrary(record) {
  return record.doc.templates.length ? record.doc : { ...record.doc, templates:starterTemplates() }
}
export function saveScene(record, doc, storage = localStorage) {
  if (record.raw !== storage.getItem(record.key)) throw Error('此场景已在其他页面修改。请先导出草稿或取消编辑，再重新选择场景。')
  const raw = JSON.stringify(doc)
  try { storage.setItem(record.key, raw) }
  catch { throw Error('浏览器存储不可用或空间不足，未覆盖原存档。请导出模板保留修改。') }
  return { ...record, doc, raw }
}
