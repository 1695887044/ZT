import { parseRfidBatch } from './mapEditorRfidImport.js'
import { FRICTION_PLATE } from '../track-models/railPlates.js'

const round = value => Math.round(value * 1e6) / 1e6
// 每张卡都会创建独立的纹理和几何体，先检查数量，再分配预览行。
export const BATCH_LIMIT = 1000

function makeSequence(first, rule) {
  const id = String(first ?? '').trim()
  if (!id || id.length > 80) throw new Error('请输入 1 至 80 个字符的起始编号。')
  const hex = rule === 'hex'
  if (!hex && rule !== 'decimal') throw new Error('请选择编号规则。')
  const match = hex ? /^(0[xX])?([0-9A-Fa-f]+)$/.exec(id) : /^(.*?)([0-9]+)$/.exec(id)
  if (!match) throw new Error(hex ? '十六进制编号只能包含 0–9、A–F，可带 0x 前缀。' : '末尾十进制需要以数字结尾的编号。')
  const [, prefix = '', digits] = match
  const initial = BigInt((hex ? '0x' : '') + digits)
  const uppercase = hex && !/[a-f]/.test(digits)
  return index => {
    if (index === 0) return id
    const next = (initial + BigInt(index)).toString(hex ? 16 : 10).padStart(digits.length, '0')
    return prefix + (uppercase ? next.toUpperCase() : next)
  }
}

/** 先预览再写入草稿。与二维的点位导入不同，这里对整批清单使用同一安装面和间距。 */
export function planRfidBatch(paths, installed, options, plate = FRICTION_PLATE) {
  const { mode, first, rule, customIds, source, pathId, side, startOffset, spacing } = options
  const rows = []
  try {
    const path = paths.find(p => p.id === pathId)
    const mount = plate.mounts.rfid
    if (!path || !mount || (mount.sided && !['left', 'right'].includes(side))) throw new Error('请选择安装路径和侧别。')
    const limits = plate.range(path.lengthMm, 'rfid')
    const parsed = mode === 'import' ? parseRfidBatch(source) : null
    if (parsed && !parsed.ok) throw new Error(parsed.error)
    const count = parsed?.count ?? options.count
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('张数须为正整数。')
    if (count > BATCH_LIMIT) throw new Error('单批最多 ' + BATCH_LIMIT + ' 张，请分批添加。')
    const sequence = mode === 'auto' ? makeSequence(first, rule) : null
    if (!sequence && !parsed && mode !== 'custom') throw new Error('请选择编号方式。')
    const validStart = Number.isFinite(startOffset) && startOffset >= 0
    const validSpacing = Number.isFinite(spacing) && Number.isFinite(round(spacing)) && round(spacing) > 0
    let error = !validStart ? '请输入非负的起始里程。' : !validSpacing ? '间距须大于 0 mm。' : ''
    const used = new Set(installed.map(row => row.marker.id.trim()))
    for (let index = 0; index < count; index++) {
      const item = parsed?.rows[index]
      const id = sequence ? sequence(index) : (item?.id ?? customIds?.[index] ?? '').trim()
      const offset = validStart && validSpacing ? round(round(startOffset) + index * round(spacing)) : null
      const label = item?.label ?? ''
      const n = '第 ' + (index + 1) + ' 张'
      if (offset !== null && (offset < limits.min || offset > limits.max)) {
        error ||= n + '超出范围 ' + limits.min + '–' + limits.max + ' mm，请调整张数、起点或间距。'
      }
      if (!id || id.length > 80) error ||= n + '请填写 1 至 80 个字符的编号。'
      if (typeof label !== 'string') error ||= n + '的备注须为文字。'
      if (used.has(id)) error ||= n + '编号「' + id + '」重复，请修改后再添加。'
      used.add(id)
      rows.push({ id, pathId, offset, label, ...(mount.sided ? { side } : {}), ...(mount.anchor ? { anchor: mount.anchor } : {}) })
    }
    // 首张的里程上限要扣除余下整批的跨度，和生成卡片使用同一精度。
    const span = round((count - 1) * round(spacing))
    const max = round(limits.max - span)
    const startRange = validSpacing && max >= limits.min ? { min: limits.min, max } : null
    const available = round(limits.max - round(startOffset))
    if (validSpacing && validStart && startOffset >= limits.min && available < span) {
      // 用与落点相同的六位小数精度做整除，避免 0.3 / 0.1 等误差少算一张。
      const capacity = Math.max(0, Math.floor(Math.round(available * 1e6) / Math.round(spacing * 1e6)) + 1)
      error = '总跨度 ' + span + ' mm，超出安装范围 ' + round(span - available) + ' mm。按当前起点和间距最多 ' + capacity + ' 张。'
    }
    if (count > 1 && mount.length && round(spacing) < mount.length) error = '同一安装面上的卡片重叠，间距至少为 ' + mount.length + ' mm。'
    return { rows, error, startRange }
  } catch (cause) {
    return { rows: [], error: cause.message }
  }
}

/** 每张卡沿自己的路径移动相同的里程，整个选择共用最严格的上下界。 */
export function travelRange(rows, paths, plate = FRICTION_PLATE) {
  let min = -Infinity, max = Infinity
  for (const { marker } of rows) {
    const path = paths.find(p => p.id === marker.pathId)
    const limits = plate.range(path.lengthMm, 'rfid')
    min = Math.max(min, limits.min - marker.offset)
    max = Math.min(max, limits.max - marker.offset)
  }
  return { min: round(min), max: round(max) }
}

export function moveTogether(rows, paths, distance, plate = FRICTION_PLATE) {
  if (!rows.length || !Number.isFinite(distance)) return 0
  const { min, max } = travelRange(rows, paths, plate)
  const delta = round(Math.max(min, Math.min(max, distance)))
  if (delta) for (const { marker } of rows) marker.offset = round(marker.offset + delta)
  return delta
}
