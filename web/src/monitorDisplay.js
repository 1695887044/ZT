// 设备监控展示属性：安全表达式解析、字段取值、格式化与告警规则求值
// 表达式不使用 eval/Function，仅支持白名单运算符与函数

const astCache = new Map()

function tokenize(src) {
  const tokens = []
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    const two = src.slice(i, i + 2)
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two, pos: i })
      i += 2
      continue
    }
    if ('+-*/%><!?:(),'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i })
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = ch
      let j = i + 1
      let text = ''
      let closed = false
      while (j < n) {
        const c = src[j]
        if (c === '\\') {
          const next = src[j + 1]
          if (next === undefined) throw new Error('字符串转义不完整')
          if (next === 'n') text += '\n'
          else if (next === 't') text += '\t'
          else text += next
          j += 2
          continue
        }
        if (c === quote) { closed = true; j++; break }
        text += c
        j++
      }
      if (!closed) throw new Error('字符串缺少结束引号')
      tokens.push({ type: 'str', value: text, pos: i })
      i = j
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i))
      const raw = m[0]
      tokens.push({ type: 'num', value: Number(raw), pos: i })
      i += raw.length
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))
      tokens.push({ type: 'id', value: m[0], pos: i })
      i += m[0].length
      continue
    }
    throw new Error(`表达式第 ${i + 1} 个字符附近无法识别：「${ch}」`)
  }
  tokens.push({ type: 'eof', value: '', pos: n })
  if (tokens.length > 600) throw new Error('表达式过于复杂')
  return tokens
}

function parseExpressionToAst(src) {
  const tokens = tokenize(src)
  let idx = 0
  const peek = () => tokens[idx]
  const next = () => tokens[idx++]
  const isOp = (v) => peek().type === 'op' && peek().value === v
  const matchOp = (v) => { if (isOp(v)) { idx++; return true } return false }
  const expectOp = (v) => {
    if (!matchOp(v)) throw new Error(`表达式缺少「${v}」`)
  }

  function parseExpr() { return parseTernary() }

  function parseTernary() {
    const cond = parseOr()
    if (matchOp('?')) {
      const a = parseExpr()
      expectOp(':')
      const b = parseTernary()
      return { type: 'cond', cond, a, b }
    }
    return cond
  }

  function parseOr() {
    let left = parseAnd()
    while (matchOp('||')) left = { type: 'bin', op: '||', left, right: parseAnd() }
    return left
  }

  function parseAnd() {
    let left = parseEquality()
    while (matchOp('&&')) left = { type: 'bin', op: '&&', left, right: parseEquality() }
    return left
  }

  function parseEquality() {
    let left = parseCompare()
    while (isOp('==') || isOp('!=')) {
      const op = next().value
      left = { type: 'bin', op, left, right: parseCompare() }
    }
    return left
  }

  function parseCompare() {
    let left = parseAdd()
    while (isOp('>') || isOp('>=') || isOp('<') || isOp('<=')) {
      const op = next().value
      left = { type: 'bin', op, left, right: parseAdd() }
    }
    return left
  }

  function parseAdd() {
    let left = parseMul()
    while (isOp('+') || isOp('-')) {
      const op = next().value
      left = { type: 'bin', op, left, right: parseMul() }
    }
    return left
  }

  function parseMul() {
    let left = parseUnary()
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = next().value
      left = { type: 'bin', op, left, right: parseUnary() }
    }
    return left
  }

  function parseUnary() {
    if (isOp('!')) { next(); return { type: 'unary', op: '!', arg: parseUnary() } }
    if (isOp('-')) { next(); return { type: 'unary', op: '-', arg: parseUnary() } }
    if (isOp('+')) { next(); return { type: 'unary', op: '+', arg: parseUnary() } }
    return parsePrimary()
  }

  function parsePrimary() {
    const t = next()
    if (t.type === 'num' || t.type === 'str') return { type: 'lit', value: t.value }
    if (t.type === 'id') {
      const lower = t.value.toLowerCase()
      if (lower === 'true') return { type: 'lit', value: true }
      if (lower === 'false') return { type: 'lit', value: false }
      if (lower === 'null') return { type: 'lit', value: null }
      if (matchOp('(')) {
        const args = []
        if (!isOp(')')) {
          args.push(parseExpr())
          while (matchOp(',')) args.push(parseExpr())
        }
        expectOp(')')
        return { type: 'call', name: t.value, args }
      }
      return { type: 'var', name: t.value }
    }
    if (t.type === 'op' && t.value === '(') {
      const e = parseExpr()
      expectOp(')')
      return e
    }
    const got = t.type === 'eof' ? '表达式结尾' : `「${t.value}」`
    throw new Error(`表达式第 ${t.pos + 1} 个字符处语法错误：意外的 ${got}`)
  }

  const ast = parseExpr()
  if (peek().type !== 'eof') throw new Error(`表达式第 ${peek().pos + 1} 个字符处有多余内容：「${peek().value}」`)
  return ast
}

function compile(expr) {
  const key = String(expr || '').trim()
  if (!key) throw new Error('表达式为空')
  if (astCache.has(key)) {
    const hit = astCache.get(key)
    if (hit.error) throw new Error(hit.error)
    return hit.ast
  }
  try {
    const ast = parseExpressionToAst(key)
    astCache.set(key, { ast })
    return ast
  } catch (e) {
    const msg = e?.message || '表达式语法错误'
    astCache.set(key, { error: msg })
    throw new Error(msg)
  }
}

export function validateExpression(expr) {
  try {
    compile(expr)
    return { ok: true, error: '' }
  } catch (e) {
    return { ok: false, error: e.message || '表达式语法错误' }
  }
}

function norm(v) {
  return String(v ?? '').trim().toLowerCase()
}

/** 在最近帧（新→旧）中查找字段：templateRef 为空表示任意帧；可填模板ID、模板名称或 TX/RX 方向 */
export function findField(frames, templateRef, fieldName) {
  const target = norm(fieldName)
  if (!target) return null
  const tref = norm(templateRef)
  for (const frame of frames || []) {
    if (tref) {
      const fid = norm(frame.templateId)
      const fname = norm(frame.templateName)
      const dir = norm(frame.direction)
      if (fid !== tref && fname !== tref && dir !== tref) continue
    }
    const field = (frame.fields || []).find(f => norm(f.name) === target)
    if (field) return field.missing ? null : field
  }
  return null
}

function fieldNum(field) {
  if (!field) return null
  return toNumber(field.num) ?? toNumber(field.rawNum) ?? toNumber(field.main)
}

function fieldRaw(field) {
  if (!field) return null
  return toNumber(field.rawNum) ?? fieldNum(field)
}

function fieldBit(field, bitIndex) {
  const idx = Number(bitIndex)
  if (!field || !Number.isInteger(idx) || idx < 0) return null
  if (Array.isArray(field.bits) && field.bits.length) {
    const hit = field.bits.find(b => Number(b.index) === idx)
    if (hit) return hit.value ? 1 : 0
  }
  const raw = fieldRaw(field)
  if (raw == null) return null
  return Math.floor(raw / Math.pow(2, idx)) & 1
}

function isNumericLike(v) {
  if (typeof v === 'number') return Number.isFinite(v)
  if (typeof v === 'boolean') return true
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return true
  return false
}

function toNumber(v) {
  if (v == null) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

function truthy(v) {
  if (v == null || v === false) return false
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0
  if (typeof v === 'string') return v.length > 0
  return true
}

function lookupFromArgs(args, frames) {
  if (args.length >= 2) return findField(frames, args[0], args[1])
  if (args.length === 1) return findField(frames, '', args[0])
  return null
}

function callFunction(rawName, args, frames) {
  const name = norm(rawName)
  if (name === 'num') {
    if (args.length === 1 && typeof args[0] !== 'string') return toNumber(args[0])
    const field = lookupFromArgs(args, frames)
    return field ? fieldNum(field) : null
  }
  if (name === 'text') {
    const field = lookupFromArgs(args, frames)
    if (field) return field.main != null ? String(field.main) : null
    if (args.length === 1 && typeof args[0] !== 'string') return args[0] == null ? null : String(args[0])
    return null
  }
  if (name === 'raw') {
    const field = lookupFromArgs(args, frames)
    return field ? fieldRaw(field) : null
  }
  if (name === 'bit') {
    if (args.length === 2) {
      const field = findField(frames, '', args[0])
      return field ? fieldBit(field, args[1]) : null
    }
    if (args.length === 3) {
      const field = findField(frames, args[0], args[1])
      return field ? fieldBit(field, args[2]) : null
    }
    return null
  }
  if (name === 'abs') {
    const n = toNumber(args[0])
    return n == null ? null : Math.abs(n)
  }
  if (name === 'floor') {
    const n = toNumber(args[0])
    return n == null ? null : Math.floor(n)
  }
  if (name === 'ceil') {
    const n = toNumber(args[0])
    return n == null ? null : Math.ceil(n)
  }
  if (name === 'int') {
    const n = toNumber(args[0])
    return n == null ? null : Math.trunc(n)
  }
  if (name === 'round') {
    const n = toNumber(args[0])
    if (n == null) return null
    const digits = args.length > 1 ? Math.max(0, Math.min(6, Math.trunc(Number(args[1]) || 0))) : 0
    const f = Math.pow(10, digits)
    return Math.round(n * f) / f
  }
  if (name === 'min' || name === 'max') {
    const nums = args.map(toNumber)
    if (!nums.length || nums.some(v => v == null)) return null
    return name === 'min' ? Math.min(...nums) : Math.max(...nums)
  }
  throw new Error(`不支持的函数：${rawName}`)
}

function evalAst(node, ctx) {
  const { frames, variables } = ctx
  switch (node.type) {
    case 'lit': return node.value
    case 'var': {
      if (Object.prototype.hasOwnProperty.call(variables, node.name)) return variables[node.name]
      throw new Error(`未知变量：${node.name}`)
    }
    case 'call': {
      const result = callFunction(node.name, node.args.map(a => evalAst(a, ctx)), frames)
      // 只检查实际执行到的分支。缺样时不能把比较结果 false 当作一次有效的正常判断。
      if (result == null && ['num', 'text', 'raw', 'bit'].includes(norm(node.name))) ctx.missing = true
      return result
    }
    case 'unary': {
      const v = evalAst(node.arg, ctx)
      if (node.op === '!') return !truthy(v)
      const n = toNumber(v)
      if (n == null) return null
      return node.op === '-' ? -n : n
    }
    case 'cond':
      return truthy(evalAst(node.cond, ctx)) ? evalAst(node.a, ctx) : evalAst(node.b, ctx)
    case 'bin': {
      const op = node.op
      if (op === '&&') {
        const l = evalAst(node.left, ctx)
        return truthy(l) ? evalAst(node.right, ctx) : l
      }
      if (op === '||') {
        const l = evalAst(node.left, ctx)
        return truthy(l) ? l : evalAst(node.right, ctx)
      }
      const a = evalAst(node.left, ctx)
      const b = evalAst(node.right, ctx)
      if (op === '==') return looseEqual(a, b)
      if (op === '!=') return !looseEqual(a, b)
      if (op === '>' || op === '>=' || op === '<' || op === '<=') {
        if (a == null || b == null) return false
        let x = a
        let y = b
        if (isNumericLike(a) && isNumericLike(b)) { x = Number(a); y = Number(b) }
        if (op === '>') return x > y
        if (op === '>=') return x >= y
        if (op === '<') return x < y
        return x <= y
      }
      if (a == null || b == null) return null
      if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return String(a) + String(b)
      const x = toNumber(a)
      const y = toNumber(b)
      if (x == null || y == null) return null
      if ((op === '/' || op === '%') && y === 0) return null
      if (op === '+') return x + y
      if (op === '-') return x - y
      if (op === '*') return x * y
      if (op === '/') return x / y
      if (op === '%') return x % y
      return null
    }
    default:
      return null
  }
}

function looseEqual(a, b) {
  if (a == null || b == null) return a == null && b == null
  if (typeof a === typeof b) return a === b
  if (isNumericLike(a) && isNumericLike(b)) return Number(a) === Number(b)
  return String(a) === String(b)
}

export function evaluateExpression(expr, ctx = {}) {
  const ast = compile(expr)
  const sample = { frames: ctx.frames || [], variables: ctx.variables || {} }
  const result = evalAst(ast, sample)
  return sample.missing ? null : result
}

export function evaluateLamp(rules, frames, motion) {
  const off = '#58616C'
  if (motion === 'offline') return { color: off, label: '离线熄灯' }
  for (const [i, rule] of rules.entries()) {
    try {
      if (truthy(evaluateExpression(rule.condition, { frames, variables: { motion } }))) {
        return { color: rule.color, label: `命中第 ${i + 1} 条` }
      }
    } catch {
      return { color: off, label: `第 ${i + 1} 条异常` }
    }
  }
  const colors = { error: '#FF3030', warning: '#FFB800', paused: '#FFB800', running: '#19D369', idle: '#19D369' }
  return { color: colors[motion] || off, label: '默认灯色' }
}

function formatNumberValue(n, decimals, unit) {
  let text
  if (decimals != null && Number.isFinite(Number(decimals)) && Number(decimals) >= 0) {
    text = Number(n).toFixed(Math.max(0, Math.min(6, Math.trunc(Number(decimals)))))
  } else {
    const rounded = Math.round(Number(n) * 1e6) / 1e6
    text = String(rounded)
  }
  if (unit) text += ' ' + unit
  return text
}

function hexValue(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return '0x' + Math.round(v).toString(16).toUpperCase()
  if (typeof v === 'boolean') return v ? '1' : '0'
  return String(v ?? '')
}

function formatItemValue(rawValue, item, field) {
  const fmt = item.format || 'auto'
  const unit = String(item.unit || '').trim()
  const decimals = Number.isFinite(Number(item.decimals)) ? Number(item.decimals) : -1
  if (field) {
    if (fmt === 'number') {
      const n = fieldNum(field)
      if (n == null) return { text: '—', found: false }
      return { text: formatNumberValue(n, decimals, unit), found: true }
    }
    if (fmt === 'hex') {
      const text = field.rawHex || (fieldNum(field) != null ? hexValue(fieldNum(field)) : '')
      return { text: text || '—', found: !!text }
    }
    if (fmt === 'text') {
      const text = field.main != null ? String(field.main) : ''
      return { text: text !== '' ? text + (unit ? ' ' + unit : '') : '—', found: text !== '' }
    }
    const main = field.main != null && String(field.main) !== '' ? String(field.main) : ''
    if (main !== '') return { text: main + (unit ? ' ' + unit : ''), found: true }
    return { text: '—', found: false }
  }
  // 表达式结果
  if (rawValue == null) return { text: '—', found: false }
  if (fmt === 'hex') return { text: hexValue(rawValue), found: true }
  if (fmt === 'text') {
    const text = String(rawValue)
    return { text: text !== '' ? text + (unit ? ' ' + unit : '') : '—', found: text !== '' }
  }
  if (fmt === 'number') {
    const n = toNumber(rawValue)
    if (n == null) return { text: '—', found: false }
    return { text: formatNumberValue(n, decimals, unit), found: true }
  }
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return { text: '—', found: false }
    return { text: formatNumberValue(rawValue, decimals, unit), found: true }
  }
  if (typeof rawValue === 'boolean') return { text: rawValue ? '是' : '否', found: true }
  const text = String(rawValue)
  return { text: text !== '' ? text + (unit ? ' ' + unit : '') : '—', found: text !== '' }
}

export function evaluateDisplayItem(item, frames, unavailable = '待采集') {
  const base = {
    id: item.id || '',
    label: item.label || '未命名属性',
    found: false,
    valueText: '—',
    rawValue: null,
    tone: '',
    ruleText: '',
    hint: '',
    error: '',
    mono: false
  }
  const sourceType = item.sourceType === 'expr' ? 'expr' : 'field'
  let ruleValue = null
  if (sourceType === 'expr') {
    const expr = String(item.expression || '').trim()
    base.hint = '派生表达式'
    if (!expr) {
      base.error = '表达式为空'
      base.hint = base.error
      return base
    }
    try {
      const v = evaluateExpression(expr, { frames })
      if (v == null) {
        base.valueText = unavailable
        base.hint = '缺少有效读数'
        return base
      }
      base.rawValue = v
      ruleValue = v
      const f = formatItemValue(v, item, null)
      base.valueText = f.text
      base.found = f.found
      base.mono = item.format === 'hex'
    } catch (e) {
      base.error = e?.message || '表达式错误'
      base.hint = base.error
      return base
    }
  } else {
    const fieldName = String(item.fieldName || '').trim()
    base.hint = fieldName ? `字段「${fieldName}」` : '未配置字段'
    if (!fieldName) return base
    const field = findField(frames, item.templateId, fieldName)
    if (!field) {
      base.valueText = unavailable
      base.hint = `字段「${fieldName}」暂无数据`
      return base
    }
    ruleValue = field.main != null && String(field.main) !== '' ? String(field.main) : fieldNum(field)
    base.rawValue = ruleValue
    const f = formatItemValue(ruleValue, item, field)
    base.valueText = f.text
    base.found = f.found
    base.mono = item.format === 'hex' || /^0x/i.test(base.valueText || '')
  }

  // 告警高亮规则：按顺序匹配，命中第一条生效
  const rules = Array.isArray(item.rules) ? item.rules : []
  for (const r of rules) {
    const cond = String(r?.condition || '').trim()
    if (!cond) continue
    try {
      const hit = evaluateExpression(cond, { frames, variables: { value: ruleValue } })
      if (truthy(hit)) {
        const level = ['ok', 'warn', 'err'].includes(r.level) ? r.level : 'warn'
        base.tone = level
        base.ruleText = String(r.text || '').trim()
        break
      }
    } catch {
      // 运行期单条规则解析失败时忽略，避免整卡崩溃；配置弹窗会提前校验
    }
  }
  return base
}

export function evaluateDisplayItems(items, frames, unavailable) {
  return (items || []).map(item => evaluateDisplayItem(item, frames, unavailable))
}

export function validateDisplayItem(item) {
  const errors = []
  if (!String(item.label || '').trim()) errors.push('请填写显示名称')
  const sourceType = item.sourceType === 'expr' ? 'expr' : 'field'
  if (sourceType === 'field') {
    if (!String(item.fieldName || '').trim()) errors.push('请选择来源字段')
  } else {
    const expr = String(item.expression || '').trim()
    if (!expr) errors.push('请填写派生表达式')
    else {
      const res = validateExpression(expr)
      if (!res.ok) errors.push('表达式错误：' + res.error)
    }
  }
  const rules = Array.isArray(item.rules) ? item.rules : []
  rules.forEach((r, i) => {
    const cond = String(r?.condition || '').trim()
    if (!cond) {
      errors.push(`第 ${i + 1} 条告警规则缺少条件`)
      return
    }
    const res = validateExpression(cond)
    if (!res.ok) errors.push(`第 ${i + 1} 条告警规则错误：${res.error}`)
  })
  return errors
}

export function defaultDisplayItems() {
  return [
    { id: 'md-direction', label: '运动方向', sourceType: 'field', templateId: '', fieldName: '运动方向', expression: '', format: 'auto', decimals: -1, unit: '', rules: [] },
    { id: 'md-speed', label: '当前速度', sourceType: 'field', templateId: '', fieldName: '速度', expression: '', format: 'auto', decimals: -1, unit: '', rules: [] },
    { id: 'md-rfid-current', label: '当前 RFID', sourceType: 'field', templateId: '', fieldName: '当前RFID', expression: '', format: 'auto', decimals: -1, unit: '', rules: [] },
    { id: 'md-rfid-target', label: '目的地 RFID', sourceType: 'field', templateId: '', fieldName: '目的地RFID', expression: '', format: 'auto', decimals: -1, unit: '', rules: [] },
    { id: 'md-task', label: '任务执行状态', sourceType: 'field', templateId: '', fieldName: '任务执行状态', expression: '', format: 'auto', decimals: -1, unit: '', rules: [] },
    {
      id: 'md-alarm',
      label: '告警 / 报错',
      sourceType: 'expr',
      templateId: '',
      fieldName: '',
      expression: 'num("小车报错") > 0 ? \'设备报错\' : (num("小车警告") > 0 ? \'设备告警\' : \'正常\')',
      format: 'auto',
      decimals: -1,
      unit: '',
      rules: [
        { condition: "value == '设备报错'", level: 'err', text: '设备报错' },
        { condition: "value == '设备告警'", level: 'warn', text: '设备告警' }
      ]
    }
  ]
}
