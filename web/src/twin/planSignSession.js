import { computed } from 'vue'
import { editHistory, editLines, editMap, editSigns, editVehicleLinks, activeLineId } from '../components/map-editor/mapDocumentStore.js'
import { pushMapHistory } from '../components/map-editor/mapEditorHistory.js'
import { emptySigns, keepTargets } from '../components/signs/signModel.js'
import { mapSignFields, validateSigns } from '../components/signs/signDocument.js'
import { planSigns, splitPlanSigns } from '../components/signs/planSigns.js'
import { equipmentTargets } from '../equipment/signs.js'
import { equipment, motion, payloads } from './editorSession.js'

export const deviceTargets = computed(() => equipmentTargets(equipment.value?.items || []))
export const allSigns = computed(() => planSigns(editSigns.value, equipment.value?.signs))

// 撤销时生成的重做快照也只能包含该次编辑的对象，否则新导入的牌会在重做时再合并一次。
function scopedSigns(doc, keys) {
  if (!doc) return
  const boards = doc.boards.filter(b => keys.has(b.target))
  if (boards.length === doc.boards.length) return doc
  if (!boards.length) return
  const used = new Set(boards.map(b => b.templateId))
  return { boards, templates: doc.templates.filter(t => used.has(t.id)),
    ...(doc.sharedTemplates && { sharedTemplates: doc.sharedTemplates.filter(id => used.has(id)) }) }
}

// 仅信息牌跨地图和设备两个文档。历史中不复制 STEP 几何，也不回滚审核过的设备参数。
export function mapSnapshot(deviceKeys) {
  const snapshot = { instances: editMap.value, signs: editSigns.value, lines: editLines.value,
    vehicleLinks: editVehicleLinks.value, current: activeLineId.value, motion: motion.value, payloads: payloads.value }
  if (deviceKeys) snapshot.deviceSigns = { keys: deviceKeys, doc: scopedSigns(equipment.value?.signs, new Set(deviceKeys)) }
  return snapshot
}

function setDeviceSigns(doc) {
  if (!equipment.value) return
  const next = { ...equipment.value }
  if (doc) next.signs = doc
  else delete next.signs
  equipment.value = next
}

export function restoreDeviceSigns(snapshot) {
  if (!snapshot || !equipment.value) return
  const keys = new Set(snapshot.keys)
  const existing = equipment.value.signs
  const old = snapshot.doc && keepTargets(snapshot.doc, deviceTargets.value)
  // 后来导入的设备不属于该次编辑。即便模板编号重复，也保留它自己的版式与绑定。
  const added = existing?.boards.filter(b => !keys.has(b.target))
  if (!added?.length) return setDeviceSigns(old)
  const extra = { boards: added, templates: existing.templates.filter(t => added.some(b => b.templateId === t.id)),
    sharedTemplates: existing.sharedTemplates }
  const merged = planSigns(old || emptySigns(), extra)
  const shared = new Set([...(old?.sharedTemplates || []), ...(extra.sharedTemplates || [])])
  merged.sharedTemplates = merged.templates.filter(t => shared.has(t.id)).map(t => t.id)
  setDeviceSigns(merged)
}

export function applyPlanSigns(doc) {
  const targets = deviceTargets.value
  const next = splitPlanSigns(doc, editSigns.value, targets)
  const map = mapSignFields(next.map, editMap.value, undefined, editLines.value).signs || emptySigns()
  const device = next.equipment && { ...validateSigns(next.equipment, targets), sharedTemplates: next.equipment.sharedTemplates }
  const changed = JSON.stringify(device) !== JSON.stringify(equipment.value?.signs)
  if (!changed && JSON.stringify(map) === JSON.stringify(editSigns.value)) return
  const before = mapSnapshot(changed ? targets.map(t => t.key) : undefined)
  editHistory.value = pushMapHistory(editHistory.value, before, '配置信息牌')
  editSigns.value = map
  if (changed) setDeviceSigns(device)
}
