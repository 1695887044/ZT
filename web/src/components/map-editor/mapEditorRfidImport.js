import { MAP_MARKER_KINDS, findMarkerPath, getModule, mapMarkerPaths, validateMapMarkers } from '../track-models/trackRegistry.js'

const HEADER_KEYS = new Map([
  ['id', 'id'], ['rfid', 'id'], ['qrcode', 'id'], ['二维码', 'id'], ['编号', 'id'], ['卡号', 'id'],
  ['offset', 'offset'], ['里程', 'offset'], ['沿轨里程', 'offset'],
  ['pathid', 'pathId'], ['path', 'pathId'], ['路径', 'pathId'],
  ['label', 'label'], ['备注', 'label']
])

function idString(value, where) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${where} 的 RFID 数字不是安全非负整数；请用引号包裹完整编号，避免精度丢失。`)
    return String(value)
  }
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${where} 缺少 RFID 编号。`)
  return value.trim()
}

function csvRows(text, delimiter) {
  const rows = []
  let row = [], cell = '', quoted = false, afterQuote = false
  for (let index = 0; index < text.length; index++) {
    const c = text[index]
    if (quoted && c === '"' && text[index + 1] === '"') { cell += '"'; index++ }
    else if (c === '"') {
      if (quoted) { quoted = false; afterQuote = true }
      else if (!cell.trim() && !afterQuote) { cell = ''; quoted = true }
      else throw new Error('CSV 引号位置无效。')
    } else if (afterQuote && !quoted && c !== '\n' && c !== '\r' && /\s/u.test(c)) {
      // 容忍闭引号后的空格，但不把紧跟其后的非法字符拼进字段。
    } else if (!quoted && c === delimiter) { row.push(cell.trim()); cell = ''; afterQuote = false }
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[index + 1] === '\n') index++
      row.push(cell.trim()); if (row.some(Boolean)) rows.push(row)
      row = []; cell = ''; afterQuote = false
    } else if (afterQuote && !quoted) {
      throw new Error('CSV 闭引号后只能有分隔符或换行。')
    } else cell += c
  }
  if (quoted) throw new Error('CSV 存在未闭合的引号。')
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row)
  return rows
}

/** 编号串不做数值转换，保留前导零、HEX 和长整数原文。 */
export function parseRfidBatch(text) {
  try {
    const source = String(text ?? '').replace(/^\uFEFF/, '').trim()
    if (!source) throw new Error('请粘贴 RFID 编号串，或选择 TXT / CSV / JSON 文件。')
    let rows, format = '编号串'
    if (source.startsWith('[') || source.startsWith('{')) {
      const json = JSON.parse(source)
      const list = Array.isArray(json) ? json : json.rfid
      if (!Array.isArray(list)) throw new Error('JSON 须为 RFID 数组，或包含 rfid 数组的对象。')
      rows = list.map((item, index) => {
        const value = item && typeof item === 'object' && !Array.isArray(item) ? item : { id: item }
        return { ...value, id: idString(value.id, `第 ${index + 1} 项`) }
      })
      format = 'JSON'
    } else {
      const firstLine = source.split(/\r?\n/, 1)[0]
      let delimiter = ['\t', ',', ';'].find((candidate) => {
        try {
          const columns = csvRows(firstLine, candidate)[0]?.map((key) => HEADER_KEYS.get(key.trim().toLowerCase())) || []
          return columns.includes('id') && columns.length > 1
        } catch { return false }
      })
      // Excel 导出的单列 RFID 清单也常有表头；不把 RFID / id 本身当成一张卡。
      if (!delimiter) {
        try {
          if (HEADER_KEYS.get(csvRows(firstLine, '\t')[0]?.[0]?.toLowerCase()) === 'id') delimiter = '\t'
        } catch { /* 带逗号/分号的无表头 CSV 留给下方编号清单解析。 */ }
      }
      if (delimiter) {
        const table = csvRows(source, delimiter)
        const keys = table.shift().map((key) => HEADER_KEYS.get(key.trim().toLowerCase()))
        if (keys.some((key) => !key)) throw new Error('CSV 表头只支持 id / offset / pathId / label（或 RFID、编号、里程、路径、备注）。')
        if (new Set(keys).size !== keys.length) throw new Error('CSV 表头存在重复列。')
        rows = table.map((cells, index) => {
          if (cells.length !== keys.length) throw new Error(`CSV 第 ${index + 2} 行列数与表头不一致。`)
          const item = Object.fromEntries(keys.map((key, i) => [key, cells[i]]))
          return { ...item, id: idString(item.id, `CSV 第 ${index + 2} 行`) }
        })
        format = 'CSV 表格'
      } else if (source.includes('"')) {
        // 无表头 CSV 清单把每个单元格都视为一条编号，保留引号中的原文。
        // 先尝试显式分隔符，再支持每行一个引号编号的单列文件。
        let csv
        for (const candidate of [',', ';', '\t']) {
          try {
            const parsedRows = csvRows(source, candidate)
            if (parsedRows.some((row) => row.length > 1)) { csv = parsedRows; break }
          } catch { /* 其它候选分隔符的探测失败后，再按标准逗号 CSV 给出明确错误。 */ }
        }
        if (!csv) csv = csvRows(source, ',')
        rows = csv.flatMap((cells, rowIndex) => cells.map((cell, columnIndex) => ({
          id: idString(cell, `CSV 第 ${rowIndex + 1} 行第 ${columnIndex + 1} 列`)
        })))
        format = 'CSV 编号清单'
      } else {
        rows = source.split(/[\s,;，；、]+/u).filter(Boolean).map((id) => ({ id }))
      }
    }
    if (!rows.length) throw new Error('未找到 RFID 编号。')
    const seen = new Set()
    for (const [index, row] of rows.entries()) {
      if (row.id.length > 80) throw new Error(`第 ${index + 1} 项 RFID 编号超过 80 个字符。`)
      if (seen.has(row.id)) throw new Error(`导入内容中 RFID 编号「${row.id}」重复；整批尚未导入。`)
      seen.add(row.id)
    }
    return { ok: true, rows, format, count: rows.length, error: '' }
  } catch (error) {
    return { ok: false, rows: [], count: 0, error: error instanceof SyntaxError ? `JSON 格式错误：${error.message}` : error.message }
  }
}

function finiteNumber(value, name) {
  if (value == null || (typeof value === 'string' && !value.trim()) || (typeof value !== 'string' && typeof value !== 'number') || !Number.isFinite(Number(value))) {
    throw new Error(`${name}须为有限数值。`)
  }
  return Number(value)
}

/** 仅构造候选快照；由 UI 明确预览后一次提交到原有历史栈。 */
export function prepareRfidBatchImport(instance, text, { pathId, startOffset = 0, spacing = 100, kind = 'rfid', lineItems } = {}) {
  if (!['rfid', 'qrcode'].includes(kind)) return { ok: false, count: 0, error: '批量导入仅支持 RFID 和二维码定位贴。' }
  const formatError = (error) => kind === 'qrcode' ? error.replaceAll('RFID', '二维码').replaceAll('rfid', 'qrcode') : error
  let content = text
  if (kind === 'qrcode' && String(text).trim().startsWith('{')) {
    try {
      const object = JSON.parse(text)
      if (Array.isArray(object.qrcode)) content = JSON.stringify(object.qrcode)
    } catch { /* 由共用解析器返回 JSON 错误。 */ }
  }
  const parsed = parseRfidBatch(content)
  if (!parsed.ok) return { ...parsed, error: formatError(parsed.error) }
  try {
    const paths = mapMarkerPaths(instance)
    const defaultId = pathId || paths[0]?.id
    if (!findMarkerPath(instance, paths, defaultId, 0)) throw new Error('请选择有效的导入路径。')
    const plate = getModule(instance.moduleId, instance.plateId).railPlate
    const existing = validateMapMarkers(instance)
    if (existing.error) throw new Error(`当前轨道点位有误：${existing.error}`)
    const next = Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, (existing.markers?.[kind] || []).map((item) => ({ ...item }))]))
    const usedIds = new Set(MAP_MARKER_KINDS.flatMap((kind) => next[kind].map((item) => item.id)))
    let generatedCount = 0
    const additions = parsed.rows.map((row, index) => {
      if (usedIds.has(row.id)) throw new Error(`编号「${row.id}」已存在于当前轨道点位；整批尚未导入。`)
      usedIds.add(row.id)
      let offset
      if (Object.hasOwn(row, 'offset')) offset = finiteNumber(row.offset, `第 ${index + 1} 项里程`)
      else {
        const start = finiteNumber(startOffset, '起始里程')
        const gap = finiteNumber(spacing, '间距')
        if (gap < 0) throw new Error('间距不能小于 0。')
        offset = Number((start + index * gap).toFixed(6))
        generatedCount++
      }
      const selectedPath = findMarkerPath(instance, paths, row.pathId || defaultId, offset)
      if (!selectedPath) throw new Error(`第 ${index + 1} 项路径「${row.pathId}」不存在。`)
      const { min, max } = plate.range(selectedPath.lengthMm, kind)
      if (offset < min || offset > max + 1e-6) {
        throw new Error(`第 ${index + 1} 项「${row.id}」里程 ${offset} mm 超出路径 ${selectedPath.id} 的 ${min}–${Number(max.toFixed(3))} mm 范围。请调整起始里程或间距，整批尚未导入。`)
      }
      return { id: row.id, pathId: selectedPath.id, offset, label: row.label ?? '' }
    })
    next[kind].push(...additions)
    const validated = validateMapMarkers(instance, next, lineItems)
    if (validated.error) throw new Error(validated.error)
    return { ok: true, format: parsed.format, count: additions.length, additions, markers: validated.markers, generatedCount, error: '' }
  } catch (error) {
    return { ok: false, count: parsed.count, rows: parsed.rows, error: formatError(error.message) }
  }
}
