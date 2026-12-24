/**
 * 帧模板 / 字段表的导入导出（纯前端序列化；落库仍走「保存并生效」的 PUT /api/protocols）。
 *
 * 设计约束：
 * - 帧模板导出带着自己的匹配规则、长度 / CRC 规则、附加固定条件与完整字段表；
 *   导入后重新生成 id，重名自动改「（导入）」「（导入 2）」，只追加到当前协议，不覆盖本地模板。
 * - 字段表可单独导出；导入到当前选中的模板时由用户选「替换」或「追加」。
 * - 兼容裸数组、{ templates } / { fields }，以及「报文解析配置」导出的 { profiles: [...] }。
 * - 导入结果仍停留在页面上未保存，需再点「保存并生效」。
 */

export const TEMPLATE_TRANSFER_FORMAT = 'rgv-frame-template'
export const FIELD_TRANSFER_FORMAT = 'rgv-field-table'
export const TRANSFER_VERSION = 1

const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)))

export function makeTransferId(prefix) {
  const rnd = globalThis.crypto?.randomUUID?.()
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${rnd}`
}

function envelope(format, kind, payload) {
  return { format, version: TRANSFER_VERSION, kind, exportedAt: new Date().toISOString(), ...payload }
}

/** 去掉本地 id，其余字段原样导出（导入时重新生成）。 */
function stripTemplate(t) {
  const copy = clone(t) || {}
  delete copy.id
  return copy
}

/** 导出当前协议方案的全部帧模板（含字段表）。 */
export function exportProfileTemplates(profile) {
  return envelope(TEMPLATE_TRANSFER_FORMAT, 'library', {
    protocolName: profile?.name || '',
    templates: (profile?.templates || []).map(stripTemplate)
  })
}

/** 导出单个帧模板的字段表。 */
export function exportFieldTable(template) {
  return envelope(FIELD_TRANSFER_FORMAT, 'fields', {
    templateName: template?.name || '',
    fields: clone(template?.fields) || []
  })
}

/** 文件名：rgv-帧模板-20261221-1030.json */
export function transferFileName(prefix) {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  return `rgv-${prefix}-${stamp}.json`
}

function looksLikeTemplate(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) && (
    Array.isArray(x.fields) || 'match' in x || 'matchRegex' in x || 'matchOffset' in x || 'lenMode' in x
    || 'crcAlgo' in x || 'fixedChecks' in x || 'regexMode' in x
  )
}

function looksLikeField(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) && !Array.isArray(x.fields)
    && ('type' in x || 'endian' in x) && ('offset' in x || 'size' in x)
}

/**
 * 解析粘贴文本 / 文件文本。
 * @returns {{ ok: true, data: { kind: 'templates'|'fields', templates: any[], fields: any[], warnings: string[] } } | { ok: false, error: string }}
 */
export function parseTemplateTransfer(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return { ok: false, error: '内容为空，请粘贴要导入的 JSON' }
  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { ok: false, error: 'JSON 解析失败：' + (e.message || '格式不正确') }
  }

  if (Array.isArray(data)) {
    const templates = data.filter(looksLikeTemplate)
    const fields = data.filter(looksLikeField)
    if (templates.length) {
      return {
        ok: true,
        data: {
          kind: 'templates',
          templates,
          fields: [],
          warnings: fields.length ? [`忽略了 ${fields.length} 个字段条目（本次按帧模板导入）`] : []
        }
      }
    }
    if (fields.length) return { ok: true, data: { kind: 'fields', templates: [], fields, warnings: [] } }
    return { ok: false, error: '数组里没有可识别的帧模板或字段条目' }
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'JSON 顶层应为对象或数组' }

  const format = String(data.format || '')
  if (format && format !== TEMPLATE_TRANSFER_FORMAT && format !== FIELD_TRANSFER_FORMAT) {
    return { ok: false, error: `不识别的格式「${format}」，应为「导出模板 / 导出字段」生成的 ${TEMPLATE_TRANSFER_FORMAT} 或 ${FIELD_TRANSFER_FORMAT}` }
  }

  const warnings = []
  if (Array.isArray(data.templates)) {
    const templates = data.templates.filter(looksLikeTemplate)
    if (!templates.length) return { ok: false, error: '内容里没有帧模板条目' }
    return { ok: true, data: { kind: 'templates', templates, fields: [], warnings } }
  }

  const hasTemplateBody = ['match', 'matchRegex', 'matchOffset', 'lenMode', 'lenSize', 'crcAlgo', 'fixedChecks', 'regexMode', 'direction']
    .some((k) => k in data)
  if (hasTemplateBody && Array.isArray(data.fields)) {
    return { ok: true, data: { kind: 'templates', templates: [data], fields: [], warnings } }
  }
  if (Array.isArray(data.fields)) {
    const fields = data.fields.filter((f) => f && typeof f === 'object')
    if (!fields.length) return { ok: false, error: '内容里没有字段条目' }
    return { ok: true, data: { kind: 'fields', templates: [], fields, warnings } }
  }
  if (Array.isArray(data.profiles)) {
    const templates = []
    for (const p of data.profiles) {
      if (!p || !Array.isArray(p.templates)) continue
      for (const t of p.templates) if (looksLikeTemplate(t)) templates.push(t)
    }
    if (!templates.length) return { ok: false, error: '协议配置里没有帧模板' }
    warnings.push(`已从 ${data.profiles.length} 个协议方案中提取 ${templates.length} 个帧模板`)
    return { ok: true, data: { kind: 'templates', templates, fields: [], warnings } }
  }
  if (looksLikeTemplate(data)) {
    return { ok: true, data: { kind: 'templates', templates: [data], fields: [], warnings } }
  }
  return { ok: false, error: '内容里没有帧模板或字段表条目' }
}

function dedupeName(base, used) {
  const name = String(base || '').trim() || '未命名'
  if (!used.has(name)) { used.add(name); return name }
  let n = 1
  let candidate = `${name}（导入）`
  while (used.has(candidate)) { n += 1; candidate = `${name}（导入 ${n}）` }
  used.add(candidate)
  return candidate
}

/**
 * 为帧模板生成导入条目：新 id、重名改写。
 * @returns {{ templates: any[], renamed: { from: string, to: string }[] }}
 */
export function buildTemplateImport(data, existingTemplates) {
  const used = new Set((existingTemplates || []).map((t) => String(t?.name || '').trim()))
  const templates = []
  const renamed = []
  for (const raw of data?.templates || []) {
    if (!raw || typeof raw !== 'object') continue
    const entry = clone(raw)
    delete entry.id
    entry.id = makeTransferId('tpl')
    const from = String(entry.name || '').trim() || '帧模板'
    const to = dedupeName(from, used)
    entry.name = to
    if (to !== from) renamed.push({ from, to })
    templates.push(entry)
  }
  return { templates, renamed }
}

/**
 * 为字段表生成导入条目。mode=append 时重名字段改写为「（导入）」；mode=replace 时保持原名。
 * @returns {{ fields: any[], renamed: { from: string, to: string }[] }}
 */
export function buildFieldImport(data, opts = {}) {
  const mode = opts.mode === 'append' ? 'append' : 'replace'
  const used = new Set((opts.existingFields || []).map((f) => String(f?.name || '').trim()))
  const fields = []
  const renamed = []
  for (const raw of data?.fields || []) {
    if (!raw || typeof raw !== 'object') continue
    const entry = clone(raw)
    if (mode === 'append') {
      const from = String(entry.name || '').trim() || '字段'
      const to = dedupeName(from, used)
      if (to !== from) renamed.push({ from, to })
      entry.name = to
    } else if (!String(entry.name || '').trim()) {
      entry.name = '字段'
    }
    fields.push(entry)
  }
  return { fields, renamed }
}
