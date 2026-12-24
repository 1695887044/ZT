/**
 * 命令模板 / 常用命令 的单条与整库导入导出。
 *
 * 设计约束（2026-12-20 用户确认 C 方案）：
 * - 命令模板绑定在「协议方案 + 协议帧模板」上（protocolId / templateId），
 *   跨机器迁移时引用可能不存在，必须给出可读告警，而不是静默导入成死命令。
 * - 导入一律重新生成 id，并按现有名称去重（追加「（导入）」「（导入 2）」…），
 *   绝不覆盖本地已有条目。
 * - 纯前端序列化，落库仍走既有 PUT /api/assistant/templates 与 /api/assistant/commands。
 */

export const TRANSFER_FORMAT = 'rgv-command-transfer'
export const TRANSFER_VERSION = 1

const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)))

export function makeId(prefix) {
  const rnd = globalThis.crypto?.randomUUID?.()
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${rnd}`
}

function envelope(kind, payload) {
  return {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    kind,
    exportedAt: new Date().toISOString(),
    ...payload
  }
}

function findProtocol(protocols, id, name) {
  const list = protocols || []
  const byId = id ? list.find((p) => p.id === id) : null
  if (byId) return byId
  const want = String(name || '').trim().toLowerCase()
  if (!want) return null
  return list.find((p) => String(p.name || '').trim().toLowerCase() === want) || null
}

function findFrameTemplate(protocol, id, name) {
  const list = protocol?.templates || []
  const byId = id ? list.find((t) => t.id === id) : null
  if (byId) return byId
  const want = String(name || '').trim().toLowerCase()
  if (!want) return null
  return list.find((t) => String(t.name || '').trim().toLowerCase() === want) || null
}

/** 导出用的模板条目：剥掉本地 id，补上协议/帧模板的可读名称。 */
export function templateEntry(t, protocols) {
  const protocol = findProtocol(protocols, t.protocolId, '')
  const frame = findFrameTemplate(protocol, t.templateId, '')
  return {
    sourceId: t.id || '',
    name: t.name || '',
    protocolId: t.protocolId || '',
    protocolName: protocol?.name || '',
    templateId: t.templateId || '',
    templateName: frame?.name || '',
    frameLength: Number(t.frameLength) || 0,
    params: clone(t.params || []) || [],
    fixedFields: clone(t.fixedFields || []) || []
  }
}

/** 导出用的命令条目：模板型补上模板名称，HEX 型只留报文。 */
export function commandEntry(c, templates) {
  if (c.kind !== 'template') {
    return { name: c.name || '', kind: 'hex', hex: c.hex || '' }
  }
  const tpl = (templates || []).find((t) => t.id === c.templateId)
  return {
    name: c.name || '',
    kind: 'template',
    templateId: c.templateId || '',
    templateName: tpl?.name || '',
    values: clone(c.values || {}) || {}
  }
}

export function exportLibrary({ templates, commands, protocols }) {
  return envelope('library', {
    protocols: (protocols || []).map((p) => ({ id: p.id, name: p.name })),
    templates: (templates || []).map((t) => templateEntry(t, protocols)),
    commands: (commands || []).map((c) => commandEntry(c, templates))
  })
}

export function exportTemplateItem(t, protocols) {
  return envelope('template', { templates: [templateEntry(t, protocols)] })
}

export function exportCommandItem(c, templates) {
  return envelope('command', { commands: [commandEntry(c, templates)] })
}

/** 文件名：rgv-命令库-20261220-1145.json */
export function transferFileName(prefix) {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  return `rgv-${prefix}-${stamp}.json`
}

/** 解析粘贴文本 / 文件文本，返回统一结构。 */
export function parseTransfer(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return { ok: false, error: '内容为空，请粘贴要导入的 JSON' }
  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { ok: false, error: 'JSON 解析失败：' + (e.message || '格式不正确') }
  }
  if (Array.isArray(data)) {
    // 允许直接粘贴条目数组：按内容判断是模板还是命令
    const isTemplate = data.some((x) => x && (x.protocolId !== undefined || x.fixedFields !== undefined))
    return {
      ok: true,
      data: {
        format: '', version: 0,
        kind: isTemplate ? 'template' : 'command',
        templates: isTemplate ? data : [],
        commands: isTemplate ? [] : data
      }
    }
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'JSON 顶层应为对象或数组' }
  if (data.format && data.format !== TRANSFER_FORMAT) {
    return { ok: false, error: `不识别的格式「${data.format}」，应为本页「导出」生成的 ${TRANSFER_FORMAT}` }
  }
  const templates = Array.isArray(data.templates) ? data.templates : []
  const commands = Array.isArray(data.commands) ? data.commands : []
  if (!templates.length && !commands.length) {
    return { ok: false, error: '内容里没有命令模板或常用命令条目' }
  }
  let kind = data.kind || (templates.length && commands.length ? 'library' : templates.length ? 'template' : 'command')
  if (!['library', 'template', 'command'].includes(kind)) kind = 'library'
  return { ok: true, data: { format: data.format || '', version: Number(data.version) || 0, kind, templates, commands } }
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
 * 把解析结果合并进现有数据（不修改传入数组）。
 * @returns {{ templates: any[], commands: any[], warnings: string[], summary: { templates: number, commands: number } }}
 */
export function buildImport(parsed, ctx = {}) {
  const protocols = ctx.protocols || []
  const existingTemplates = ctx.templates || []
  const existingCommands = ctx.commands || []
  const warnings = []

  const tplNames = new Set(existingTemplates.map((t) => String(t.name || '').trim()))
  const cmdNames = new Set(existingCommands.map((c) => String(c.name || '').trim()))
  const oldToNewTplId = new Map()
  const addedTemplates = []

  for (const t of parsed.templates || []) {
    if (!t || typeof t !== 'object') continue
    const protocol = findProtocol(protocols, t.protocolId, t.protocolName)
    let templateId = t.templateId || ''
    if (!protocol) {
      warnings.push(`模板「${t.name || '未命名'}」绑定的协议方案「${t.protocolName || t.protocolId || '未知'}」在本地不存在，导入后需在「管理模板」里重新选择协议`)
      templateId = ''
    } else {
      const frame = findFrameTemplate(protocol, t.templateId, t.templateName)
      if (!frame) {
        warnings.push(`模板「${t.name || '未命名'}」的协议帧模板「${t.templateName || t.templateId || '未知'}」在本地不存在，导入后需重新选择帧模板`)
        templateId = ''
      } else {
        templateId = frame.id
      }
    }
    const entry = {
      id: makeId('tpl'),
      name: dedupeName(t.name, tplNames),
      protocolId: protocol?.id || t.protocolId || '',
      templateId,
      frameLength: Number(t.frameLength) || 0,
      params: clone(t.params) || [],
      fixedFields: clone(t.fixedFields) || []
    }
    const sourceTplId = t.sourceId || t.id || ''
    if (sourceTplId) oldToNewTplId.set(sourceTplId, entry.id)
    addedTemplates.push(entry)
  }

  const addedCommands = []
  const skipped = []
  for (const c of parsed.commands || []) {
    if (!c || typeof c !== 'object') continue
    const kind = c.kind === 'template' ? 'template' : 'hex'
    if (kind === 'hex') {
      const hex = String(c.hex || '').trim()
      if (hex && !/^[0-9a-f\s]*$/i.test(hex)) {
        warnings.push(`常用命令「${c.name || '未命名'}」的报文含非 HEX 字符，已按原文导入，发送时会报错`)
      }
      addedCommands.push({ id: makeId('cmd'), name: dedupeName(c.name, cmdNames), kind: 'hex', hex, templateId: '', values: {} })
      continue
    }
    let templateId = oldToNewTplId.get(c.templateId) || ''
    if (!templateId) {
      const byId = existingTemplates.find((t) => t.id === c.templateId)
      const byName = existingTemplates.find((t) => String(t.name || '').trim().toLowerCase() === String(c.templateName || '').trim().toLowerCase())
      templateId = (byId || byName)?.id || ''
    }
    if (!templateId) {
      const reason = `引用的命令模板「${c.templateName || c.templateId || '未知'}」在本地不存在`
      skipped.push({ name: c.name || '未命名', reason })
      continue
    }
    addedCommands.push({
      id: makeId('cmd'),
      name: dedupeName(c.name, cmdNames),
      kind: 'template',
      hex: '',
      templateId,
      values: clone(c.values) || {}
    })
  }

  return {
    templates: addedTemplates,
    commands: addedCommands,
    skipped,
    warnings,
    summary: { templates: addedTemplates.length, commands: addedCommands.length }
  }
}
