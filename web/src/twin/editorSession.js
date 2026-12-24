import { computed, ref, shallowRef } from 'vue'
import { selectedProject, guardSelection } from '../platform/projects.js'
import { editMap, editSigns, editLines, editVehicleLinks, activeLineId, editHistory, resetEditMap } from '../components/map-editor/mapDocumentStore.js'
import { createMapHistory } from '../components/map-editor/mapEditorHistory.js'
import { pruneMapPayloads } from '../components/payloads/mountSettings.js'
import { serializeMap } from '../components/track-models/trackRegistry.js'
import { DEFAULT_SPEED, normalizeDocument, readDocument, designFile, projectFile } from './designDocument.js'
import { get, put, post, downloadText } from '../api.js'

import { modelKey, preparePropertySave, syncLegacyDesigns } from './projectProperties.js'
let savedModelKey = '[]'
export const projectsUrl = '/api/twin/projects'
export const designUrl = id => '/api/twin/designs/' + id
export { selectedProject }
export const current = shallowRef(null)
export const speed = ref(DEFAULT_SPEED)
export const equipment = shallowRef(undefined)
export const hoists = shallowRef(undefined)
export const motion = ref(undefined)
export const saving = ref(false)
// 临时地图沿用原浏览器设置。打开服务端方案时用该方案的独立副本。
function draftPayloads() {
  // 刷新或关闭方案后，临时地图从空白单车开始。原浏览器存档保持不变。
  try {
    const saved = JSON.parse(localStorage.getItem('rgv.payloads.v1.map')) || {}
    return pruneMapPayloads(saved, editLines.value)
  } catch { return {} }
}
export const payloads = ref(draftPayloads())
const fingerprint = () => JSON.stringify([editLines.value, editVehicleLinks.value, editMap.value, editSigns.value, payloads.value, speed.value, motion.value, equipment.value, hoists.value])
const baseline = ref(fingerprint())
export const dirty = computed(() => baseline.value !== fingerprint())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', event => {
    if (dirty.value || saving.value) { event.preventDefault(); event.returnValue = true }
  })
}
// 来源和版本只用于下载文件名，保持可导入文件的原有格式和方案名称。
const filenamePart = name => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
export function designFilename({ projectName, name, version }, draft) {
  const source = draft ? (version ? '草稿-基于V' + version : '草稿') : '已保存-V' + version
  return [projectName, name, source].filter(Boolean).map(filenamePart).join('_') + '.design.json'
}
export function downloadDesign(record, draft = false) {
  downloadText(designFilename(record, draft), JSON.stringify(designFile(record), null, 2))
}
export function downloadProject(record) {
  downloadText(filenamePart(record.name) + '_已保存.project.json', JSON.stringify(projectFile(record), null, 2))
}
export function snapshot() {
  const map = serializeMap(editMap.value, { lines: editLines.value, signs: editSigns.value, vehicleLinks: editVehicleLinks.value })
  return normalizeDocument({ map, payloads: payloads.value, speed: speed.value, motion: motion.value, equipment: equipment.value, hoists: hoists.value })
}
export function canReplace() {
  if (saving.value) throw new Error('方案正在保存，请稍后再试。')
  return !dirty.value || window.confirm('当前编辑图有未保存的修改。放弃这些修改并继续吗？')
}
export function closeDocument() {
  savedModelKey = '[]'
  current.value = null
  resetEditMap()
  speed.value = DEFAULT_SPEED
  equipment.value = undefined
  hoists.value = undefined
  motion.value = undefined
  payloads.value = draftPayloads()
  baseline.value = fingerprint()
}
guardSelection(id => {
  if (current.value?.projectId === id) return true
  if (!canReplace()) return false
  if (current.value || dirty.value) closeDocument()
  return true
})
export function openDocument(record) {
  const { document, ...meta } = record
  const data = readDocument(document)
  if (!canReplace()) return false
  resetEditMap()
  editLines.value = data.lines
  editVehicleLinks.value = data.vehicleLinks
  activeLineId.value = data.lines[0].id
  editMap.value = data.instances
  editSigns.value = data.signs
  speed.value = data.speed
  equipment.value = data.equipment
  hoists.value = data.hoists
  savedModelKey = modelKey(data)
  motion.value = data.motion
  payloads.value = data.payloads
  current.value = meta
  selectedProject.value = meta.projectId
  // 历史版本仅载入工作区。用户明确保存才在最新版本之后追加新版本。
  baseline.value = meta.version < meta.revision ? '' : fingerprint()
  return true
}
// 仅由导入对话框的明确新建操作调用。保留未保存的编辑和请求期间切换到的方案。
export const drawingPreview = ref(null)
export async function createDrawingProject(file, stillHere) {
  if (saving.value) throw Error('方案正在保存，请稍后再试。')
  const previous = current.value, selected = selectedProject.value
  const design = file.designs[0]
  readDocument(design.document)
  saving.value = true
  let created
  try {
    created = await post(projectsUrl, file)
    if (!created?.id || !created.firstDesign?.id) throw Error('未收到项目保存结果，请在项目管理中核对后再操作。')
  } finally { saving.value = false }
  if (!stillHere() || dirty.value || previous !== current.value || selected !== selectedProject.value) return false
  const saved = created.firstDesign
  const opened = openDocument({ ...saved, version:saved.revision, projectName:created.name, document:design.document })
  if (opened) drawingPreview.value = saved.id
  return opened
}
export async function saveProjectDesign(projectId, design, id) {
  const project = await get(projectsUrl + '/' + projectId)
  const input = preparePropertySave(project, design, id)
  const mode = project.propertySync ? '全部方案会一起保存。' : '当前核心按方案逐份保存，遇到版本冲突会停止，已保存的方案仍保留。'
  if (input.propertyUpdates.length && !window.confirm('项目同型号属性将同步到另外 ' + input.propertyUpdates.length + ' 份方案，并分别保留旧版本。' + mode + '继续保存吗？'))
    throw Error('已取消保存。')
  const saved = id ? await put(designUrl(id),input) : await post(projectsUrl + '/' + projectId + '/designs',input)
  const warning = await syncLegacyDesigns(project,input,(other,body)=>put(designUrl(other),body))
  return {saved,document:input.document,warning}
}
export async function saveDocument(target = null) {
  if (saving.value) return
  const previous = current.value
  let document = snapshot(), sent = fingerprint()
  saving.value = true
  try {
    let result, projectName, warning
    if (target) {
      const design = { name: target.name, document }
      if (target.projectId) {
        projectName = target.projectName
        const response = await saveProjectDesign(target.projectId, design)
        document = response.document
        result = response.saved
        warning = response.warning
        if (modelKey(document) !== modelKey(design.document)) {
          // 保留请求期间新增的实例字段和点位。
          if (sent === fingerprint()) {
            motion.value = document.motion
            sent = fingerprint()
          } else if (JSON.stringify(motion.value) === JSON.stringify(design.document.motion)) {
            motion.value = document.motion
          }
        }
      } else {
        const created = await post(projectsUrl, { name: target.projectName, designs: [design] })
        projectName = created.name
        result = created.firstDesign
      }
    } else {
      projectName = previous.projectName
      const design = { name:previous.name, revision:previous.revision, document }
      const sync = modelKey(document) !== savedModelKey || previous.version < previous.revision || modelKey(document) !== '[]'
      if (sync) {
        const response = await saveProjectDesign(previous.projectId,design,previous.id)
        result = response.saved
        warning = response.warning
      } else result = await put(designUrl(previous.id), design)
    }
    savedModelKey = warning ? null : modelKey(document)
    if (target) editHistory.value = createMapHistory()
    current.value = { ...result, version: result.revision, projectName }
    selectedProject.value = result.projectId
    baseline.value = warning ? '' : sent
    if (warning) window.alert(warning)
    // 在服务端应答前继续编辑，不应把这段新改动打上刚保存的版本号。
    return { ...current.value, document }
  } finally { saving.value = false }
}
export async function listProjects() {
  try {
    const result = await get(projectsUrl)
    if (!Array.isArray(result)) throw new Error()
    return result
  } catch { throw new Error('无法读取项目。请检查采集服务是否已启动并支持项目管理，再点击刷新。') }
}
