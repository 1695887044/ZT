import { parseMap, serializeMap } from '../track-models/trackRegistry.js'

export const SAVED_MAP_STORAGE_KEY = 'rgv.map-editor.saved-maps.v1'
export const SAVED_MAP_NAME_MAX = 40

export function normalizeSavedMapName(raw) {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, SAVED_MAP_NAME_MAX) : ''
}

/**
 * 读取命名本地存档。只接受能通过现有 parseMap 校验的地图；旧 curve-left/curve-right 等
 * 七种模块标识与历史字段原样兼容。损坏、重复或含未知模块的条目被跳过，但原始值
 * 保存在 preserved 中，后续保存/删除会原样带回，绝不静默丢失用户数据。
 */
export function readSavedMaps(storage) {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    return { ok: false, entries: [], error: '当前浏览器不支持本地存储，无法读取或保存本地存档。' }
  }
  let raw
  try {
    raw = storage.getItem(SAVED_MAP_STORAGE_KEY)
  } catch {
    return { ok: false, entries: [], error: '读取本地存档失败（浏览器存储不可用）；当前地图未受影响。' }
  }
  if (raw == null || raw === '') return { ok: true, entries: [], error: null }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return { ok: false, entries: [], error: '本地存档内容已损坏（不是有效 JSON），未加载且未覆盖原数据。' }
  }
  if (!Array.isArray(data)) {
    return { ok: false, entries: [], error: '本地存档格式无效（应为存档列表），未加载且未覆盖原数据。' }
  }
  const entries = []
  const preserved = []
  const seen = new Set()
  let skipped = 0
  for (const candidate of data) {
    const name = normalizeSavedMapName(candidate?.name)
    if (!name || seen.has(name) || !candidate?.map || typeof candidate.map !== 'object') {
      skipped++
      preserved.push(candidate)
      continue
    }
    const parsed = parseMap(candidate.map)
    if (parsed.error) {
      skipped++
      preserved.push(candidate)
      continue
    }
    seen.add(name)
    entries.push({
      name,
      savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt : '',
      moduleCount: parsed.instances.length,
      map: serializeMap(parsed.instances, { signs: parsed.signs, lines: parsed.lines, vehicleLinks: parsed.vehicleLinks })
    })
  }
  return {
    ok: true,
    entries,
    preserved,
    error: skipped ? `已忽略 ${skipped} 条损坏、重复或含未知模块的本地存档；原始条目仍保留，不会被保存或删除覆盖。其余 ${entries.length} 条可用。` : null
  }
}

function writeSavedMaps(storage, entries, preserved = []) {
  try {
    // 只重建已验证条目；读取时跳过的未知/损坏条目按原样附在末尾，保证不丢失。
    storage.setItem(SAVED_MAP_STORAGE_KEY, JSON.stringify([...entries, ...preserved]))
    return { ok: true, error: null }
  } catch {
    return { ok: false, error: '本地保存失败（浏览器存储不可用或空间不足）；当前地图未受影响。' }
  }
}

/** 用户主动保存当前编辑图到命名本地存档；同名覆盖，最新在前，不自动保存。 */
export function saveNamedMap(storage, rawName, instances, savedAt = new Date().toISOString(), signs, lines, vehicleLinks) {
  const name = normalizeSavedMapName(rawName)
  if (!name) return { ok: false, error: '请输入非空的存档名称。', entries: [] }
  const read = readSavedMaps(storage)
  if (!read.ok) return { ok: false, error: read.error, entries: read.entries }
  let map
  try {
    map = serializeMap(instances, { signs, lines, vehicleLinks })
    // 先按实际存储格式回读，再替换同名记录，不能用无效新图覆盖原图。
    const check = parseMap(JSON.stringify(map))
    if (check.error) throw new Error('地图无法重新打开，未写入本地存档。' + check.error)
  }
  catch (err) { return { ok: false, error: err.message, entries: read.entries } }
  const entry = { name, savedAt, moduleCount: map.modules.length, map }
  const entries = [entry, ...read.entries.filter((item) => item.name !== name)]
  const preserved = read.preserved || []
  const written = writeSavedMaps(storage, entries, preserved)
  if (!written.ok) return { ok: false, error: written.error, entries: read.entries }
  return { ok: true, error: null, warning: read.error || null, entries, entry, preservedCount: preserved.length }
}

export function deleteSavedMap(storage, rawName) {
  const name = normalizeSavedMapName(rawName)
  const read = readSavedMaps(storage)
  if (!read.ok) return { ok: false, error: read.error, entries: read.entries }
  const entries = read.entries.filter((item) => item.name !== name)
  if (entries.length === read.entries.length) return { ok: true, error: null, entries, removed: false }
  const preserved = read.preserved || []
  const written = writeSavedMaps(storage, entries, preserved)
  if (!written.ok) return { ok: false, error: written.error, entries: read.entries }
  return { ok: true, error: null, warning: read.error || null, entries, removed: true, preservedCount: preserved.length }
}

/** 把已选本地存档还原为编辑器实例；再次经 parseMap 校验，不信任内存对象的形状。 */
export function savedMapToInstances(entry) {
  if (!entry || !entry.map) return { instances: null, error: '存档缺少地图数据。' }
  try {
    return parseMap(entry.map)
  } catch {
    return { instances: null, error: '存档地图无法解析。' }
  }
}
