import { ProjectProperties } from './properties.js'
import { parseMap, serializeMap } from '../components/track-models/trackRegistry.js'
import { newLine, bindLineModules } from '../components/track-models/lineConfig.js'
import { emptySigns } from '../components/signs/signModel.js'

import { readEquipment } from '../equipment/model.js'
import { validateMountSettings } from '../components/payloads/mountSettings.js'
import { validateMotion } from '../motion/registry.js'
import { readHoists } from './hoistProfiles.js'
export const DEFAULT_SPEED = 420
const object = x => !!x && typeof x === 'object' && !Array.isArray(x)
const check = (ok, msg) => { if (!ok) throw new Error(msg) }
const copy = x => JSON.parse(JSON.stringify(x))

export function blankDesign() {
  return { map: serializeMap([], { lines: [newLine()], signs: emptySigns() }), payloads: {}, speed: DEFAULT_SPEED }
}

// 旧版单线文件在进入方案时补齐线路，原文件和本地存档保持原样。
export function readDocument(doc) {
  check(object(doc?.map), '方案缺少地图。')
  const parsed = parseMap(doc.map)
  check(!parsed.error, parsed.error)
  const lines = parsed.lines || [newLine()]
  const instances = parsed.lines ? parsed.instances : bindLineModules(parsed.instances.map(item => ({ ...item, lineId: lines[0].id })), lines)
  check(Number.isFinite(doc.speed) && doc.speed >= 1 && doc.speed <= 10000, '仿真速度范围为 1 至 10000 mm/s。')
  const p = doc.payloads
  check(object(p) && object(p.selected ?? {}) && object(p.bindings ?? {}), '请检查负载配置。')
  for (const choice of Object.values(p.selected ?? {})) check(typeof choice === 'string', '请检查负载标识。')
  for (const binding of Object.values(p.bindings ?? {})) {
    check(['manual', 'car', 'plc'].includes(binding?.source?.kind) && object(binding.fields), '请检查负载变量绑定。')
  }
  validateMountSettings(p, lines)
  // 旧版整车载货点保留在原键下，直到用户明确选定接收它的负载。
  const motion = doc.motion === undefined ? undefined : copy(validateMotion(doc.motion, { allowLegacyCargo: true }))
  // 只迁移解析后的副本。旧逐线配置优先于整场延时，显式 0 不回退。
  if (motion) {
    for (const line of lines) {
      const legacy = motion.lineDelays && Object.hasOwn(motion.lineDelays, line.id)
      line.liveDelay ??= legacy ? motion.lineDelays[line.id] : motion.delay
    }
    delete motion.lineDelays
  }
  const equipment = doc.equipment === undefined ? undefined : readEquipment(doc.equipment)
  const hoists = doc.hoists === undefined ? undefined : readHoists(doc.hoists)
  return { ...(equipment && { equipment }), ...(hoists && { hoists }), instances, lines,
    ...(parsed.vehicleLinks && { vehicleLinks: parsed.vehicleLinks }), signs: parsed.signs || emptySigns(),
    speed: doc.speed, payloads: copy(p), ...(motion && { motion }) }
}

export function normalizeDocument(doc) {
  const { instances, lines, vehicleLinks, signs, speed, payloads, motion, equipment, hoists } = readDocument(doc)
  return { ...(equipment && { equipment }), ...(hoists && { hoists }), map: serializeMap(instances, { lines, vehicleLinks, signs }), payloads, speed, ...(motion && { motion }) }
}

export function designFile({ name, document }) {
  return { kind: 'rgv-design', format: 1, name, document: normalizeDocument(document) }
}
export function projectFile(project) {
  return { kind: 'rgv-project', format: 1, ...new ProjectProperties(project),
    designs: project.designs.map(d => ({ name: d.name, document: normalizeDocument(d.document) })) }
}
// 从图纸生成独立项目。仿真速度取平台默认值，永不复制编辑中的现场配置。
export function drawingProject({ project, revision }, map) {
  return projectFile({ name: project, code: project, customer: '', site: '',
    note: '依据 ' + revision + ' 生成。仅供仿真，尺寸及现场适配待复核。',
    designs: [{ name: revision, document: { map, speed: DEFAULT_SPEED, payloads: {} } }] })
}
export function readFile(text, kind, filename) {
  let file
  try { file = JSON.parse(text) } catch { throw new Error('无法读取 JSON 文件，请检查内容。') }
  if (kind === 'rgv-design' && !file?.kind && Array.isArray(file?.modules)) {
    return designFile({ name: filename.replace(/(\.map)?\.json$/i, '').slice(0, 80), document: { ...blankDesign(), map: file } })
  }
  check(file?.kind === kind && file.format === 1, kind === 'rgv-design' ? '请选择方案或地图 JSON 文件。' : '请选择项目 JSON 文件。')
  const validName = n => typeof n === 'string' && n.trim() && n.length <= 80
  check(validName(file.name), '请检查文件中的名称。')
  if (kind === 'rgv-design') return designFile(file)
  check(Array.isArray(file.designs) && file.designs.every(d => validName(d?.name)), '项目中的方案列表无效。')
  for (const k of ['code', 'customer', 'site', 'note']) check(file[k] == null || typeof file[k] === 'string', '请检查项目信息。')
  return projectFile(file)
}
