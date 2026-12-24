// 网络助手常用命令工具：与后端 FrameBuilder 保持一致的帧长推算、字段解析与参数校验

export function extractHexBytes(text) {
  const clean = String(text || '').replace(/\[[^\]]*\]/g, ' ').replace(/[,;]/g, ' ')
  const bytes = []
  for (const rawTok of clean.split(/\s+/)) {
    if (!rawTok) continue
    const t = rawTok.replace(/^0x/i, '')
    if (t.length < 2 || t.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(t)) continue
    for (let i = 0; i < t.length; i += 2) bytes.push(parseInt(t.slice(i, i + 2), 16))
  }
  return bytes
}

// 与后端 FrameParser.ParseHexStrict 规则一致：发送前立即拦截非法字符与半个字节，
// 避免"界面看着像 A、实际发出去变成 B"的静默跳过。
export function parseHexStrict(text) {
  const s = String(text ?? '')
  if (!s.trim()) return { bytes: [], error: '请填写报文内容' }
  const bytes = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c) || c === ',' || c === ';') { i += 1; continue }
    if (c === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X')) {
      if (!/^[0-9a-fA-F]{2}$/.test(s.slice(i + 2, i + 4))) {
        return { bytes: [], error: `第 ${i + 1} 个字符处的 0x 后需要两个十六进制字符` }
      }
      bytes.push(parseInt(s.slice(i + 2, i + 4), 16))
      i += 4
      continue
    }
    if (!/[0-9a-fA-F]/.test(c)) {
      return { bytes: [], error: `第 ${i + 1} 个字符「${c}」不是合法的十六进制字符` }
    }
    if (!/[0-9a-fA-F]/.test(s[i + 1] || '')) {
      return { bytes: [], error: `第 ${i + 1} 个字符处的十六进制字符不成对（半个字节）` }
    }
    bytes.push(parseInt(s.slice(i, i + 2), 16))
    i += 2
  }
  if (!bytes.length) return { bytes: [], error: '未识别到有效的十六进制报文' }
  return { bytes, error: '' }
}

export function isStructuralField(f) {
  const kind = String(f?.kind || '').trim().toLowerCase()
  if (kind === 'match' || kind === 'length' || kind === 'crc') return true
  const n = String(f?.name || '').trim()
  return n === '帧头' || n === '命令' || n === '数据长度' || n === 'CRC16'
}

export function defaultFrameLength(template) {
  if (!template) return 0
  let maxEnd = 0
  for (const f of template.fields || []) {
    const off = Number(f.offset) || 0
    const size = Number(f.size) || 0
    if (off < 0 || size <= 0 || size > 8) continue
    maxEnd = Math.max(maxEnd, off + size)
  }
  const matchLen = extractHexBytes(template.match || '').length
  let matchEnd = Math.max(0, Number(template.matchOffset) || 0) + matchLen
  for (const fc of template.fixedChecks || []) {
    const fl = extractHexBytes(fc?.hex || '').length
    if (fl > 0) matchEnd = Math.max(matchEnd, Math.max(0, Number(fc.offset) || 0) + fl)
  }
  const crcLen = Math.max(0, Number(template.crcLen) || 0)
  let len = Math.max(maxEnd, matchEnd) + crcLen
  if ((Number(template.lenSize) || 0) > 0) {
    const headEnd = Math.max(0, Number(template.lenOffset) || 0) + (Number(template.lenSize) || 0)
    len = Math.max(len, headEnd + crcLen)
  }
  if (len <= 0) len = 8
  return Math.min(len, 4096)
}

export function candidateFields(template, frameLength) {
  if (!template) return []
  const crcLen = Math.max(0, Number(template.crcLen) || 0)
  const limit = Math.max(0, (Number(frameLength) || defaultFrameLength(template)) - crcLen)
  const out = []
  ;(template.fields || []).forEach((field, index) => {
    const off = Number(field.offset) || 0
    const size = Number(field.size) || 0
    if (off < 0 || size <= 0 || off + size > limit) return
    if (isStructuralField(field)) return
    out.push({ index, field })
  })
  return out
}

// 参数可选项：bits 字段展开为单个位开关，其余字段按整字段
export function paramFieldOptions(template, frameLength) {
  const out = []
  for (const { index, field } of candidateFields(template, frameLength)) {
    const isBits = String(field.type || '').toLowerCase() === 'bits'
    const bitList = Array.isArray(field.bitList) ? field.bitList : []
    if (isBits && bitList.length) {
      for (const b of bitList) {
        out.push({
          key: `${index}.${b.index}`,
          index,
          field,
          bitIndex: b.index,
          bit: b,
          label: `${field.name} · ${b.name || ('bit' + b.index)}`,
          defaultKind: 'switch'
        })
      }
    } else {
      out.push({
        key: String(index),
        index,
        field,
        bitIndex: -1,
        bit: null,
        label: field.name,
        defaultKind: fieldKind(field)
      })
    }
  }
  return out
}

export function parseEnums(text) {
  const out = []
  for (const line of String(text || '').split(/[\n;；]+/)) {
    const s = line.trim()
    if (!s) continue
    const eq = s.indexOf('=')
    if (eq < 0) {
      const n = Number(s)
      if (Number.isFinite(n)) out.push({ value: String(n), label: s })
      continue
    }
    const k = s.slice(0, eq).trim()
    const v = s.slice(eq + 1).trim()
    out.push({ value: k, label: v || k })
  }
  return out
}

export function fieldKind(field) {
  const type = String(field?.type || 'u').toLowerCase()
  if (type === 'bits') return 'bits'
  if (type === 'hex' || type === 'bytes') return 'hex'
  if (type === 'ascii' || type === 'string') return 'text'
  if (parseEnums(field?.enumText).length) return 'enum'
  return 'number'
}

export function paramKey(p) {
  return p && p.bitIndex >= 0 ? `${p.fieldIndex}.${p.bitIndex}` : String(p?.fieldIndex ?? '')
}

export function effectiveControl(param, field) {
  if (!field) return 'text'
  if (param && param.bitIndex >= 0) return 'switch'
  const ct = String(param?.controlType || '').trim().toLowerCase()
  if (ct === 'switch') return 'switch'
  if (ct === 'number' || ct === 'hex' || ct === 'enum' || ct === 'text') return ct
  if (ct === 'bits') {
    const k = fieldKind(field)
    if (k === 'bits' && Array.isArray(field.bitList) && field.bitList.length) return 'bits'
    return k === 'bits' ? 'number' : k
  }
  return fieldKind(field)
}

export function parseMask(v) {
  const s = String(v ?? '').trim()
  if (!s) return 0
  if (/^0x/i.test(s)) return parseInt(s.slice(2), 16) || 0
  if (s.includes(',')) {
    let m = 0
    for (const p of s.split(',')) {
      const idx = parseInt(p.trim(), 10)
      if (Number.isFinite(idx) && idx >= 0 && idx <= 52) m += Math.pow(2, idx)
    }
    return m
  }
  const n = Number(s)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

export function isBitSet(maskStr, index) {
  const n = parseMask(maskStr)
  const w = Math.pow(2, index)
  return Math.floor(n / w) % 2 === 1
}

export function toggleBit(maskStr, index) {
  const n = parseMask(maskStr)
  const w = Math.pow(2, index)
  const set = Math.floor(n / w) % 2 === 1
  return String(set ? n - w : n + w)
}

export function isTruthy(v) {
  const s = String(v ?? '').trim().toLowerCase()
  return s === '1' || s === 'true' || s === 'on' || s === 'yes' || s === '是'
}
export function boolValue(v) {
  return isTruthy(v) ? '1' : '0'
}

export function defaultValueForField(field, bitIndex = -1) {
  if (bitIndex >= 0) return '0'
  const def = String(field?.defaultValue ?? '').trim()
  if (def) return def
  const kind = fieldKind(field)
  if (kind === 'enum') {
    const opts = parseEnums(field.enumText)
    return opts[0]?.value || ''
  }
  if (kind === 'bits') return '0'
  if (kind === 'hex') return ''
  return '0'
}

export function paramControlHint(param, field) {
  if (param?.placeholder) return param.placeholder
  if (param && param.bitIndex >= 0) return '开关：是 / 否'
  if (!field) return ''
  const kind = fieldKind(field)
  const size = field.size
  if (kind === 'hex') return `${size} 字节，如 ${size === 4 ? '1F 00 0C 0A' : size === 2 ? '00 01' : '01 02'}`.slice(0, 40)
  if (kind === 'bits') return `位掩码（${size * 8} 位）`
  if (kind === 'enum') return '枚举'
  if (kind === 'text') return `文本，最长 ${size} 字节`
  const unit = field.unit ? ` · ${field.unit}` : ''
  const scale = field.scale && Number(field.scale) !== 1 ? ` · 缩放 ${field.scale}` : ''
  return `${field.type || 'u'}${size}${unit}${scale}`
}

// 前端校验（与后端规则一致），返回空字符串表示通过
export function validateParamValue(param, field, value, { allowEmpty = false } = {}) {
  if (param?.bitIndex >= 0) return ''
  const s = String(value ?? '').trim()
  if (!s) return allowEmpty ? '' : '请填写该参数'
  if (!field) return ''
  const control = effectiveControl(param, field)
  const rawFieldKind = fieldKind(field)
  if (control === 'enum') {
    const opts = parseEnums(param?.enumOptions && String(param.enumOptions).trim() ? param.enumOptions : field.enumText)
    if (opts.length && !opts.some(o => o.value === s)) return `可选值：${opts.map(o => o.value).join(' / ')}`
  }
  if (control === 'number' || (control === 'switch' && rawFieldKind !== 'bits')) {
    const n = Number(s)
    if (control === 'number') {
      if (!Number.isFinite(n)) return '请输入有效数字'
      if (param?.minValue !== '' && param?.minValue != null && Number.isFinite(Number(param.minValue)) && n < Number(param.minValue)) return `不能小于 ${param.minValue}`
      if (param?.maxValue !== '' && param?.maxValue != null && Number.isFinite(Number(param.maxValue)) && n > Number(param.maxValue)) return `不能大于 ${param.maxValue}`
    }
  }
  if (control === 'hex' && field.size) {
    const bytes = extractHexBytes(s)
    if (bytes.length !== Number(field.size)) return `需要 ${field.size} 字节十六进制（当前 ${bytes.length} 字节）`
  }
  if (control === 'text' && field.size) {
    const len = new TextEncoder().encode(s).length
    if (len > Number(field.size)) return `文本超过 ${field.size} 字节`
  }
  return ''
}
