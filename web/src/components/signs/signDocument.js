import { signModes, retainedMounts } from './signRegistry.js'
import { TYPES, signTargets } from './signModel.js'
import { validateMarks, withMarks } from './bodyMarks.js'
import { OPERATORS, POPUPS } from './signRules.js'

function check(ok, field) {
  if (!ok) throw new Error('信息牌配置无效，请检查' + field)
}
function str(v, limit, label, nonempty = false) {
  check(typeof v === 'string' && v.length <= limit && (!nonempty || v.trim()), label)
  return v
}
function num(v, min, max, label) {
  check(Number.isInteger(v) && v >= min && v <= max, label)
  return v
}
function color(v) {
  check(typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v), '颜色')
  return v
}
function rows(items, label, read) {
  check(Array.isArray(items), label)
  const ids = new Set()
  return items.map(item => {
    const id = str(item?.id, 64, label + '标识', true)
    check(!ids.has(id), label + '重复标识')
    ids.add(id)
    return { id, ...read(item) }
  })
}
// 只保存通讯配置的引用。离线时允许打开和转存原绑定，不能按数组下标猜测替代点位。
function readPoint(p) {
  check(p && typeof p === 'object', '变量控件')
  const plc = {
    deviceId: str(p.deviceId, 256, '通讯设备 ID', true),
    variable: str(p.variable, 256, 'PLC 变量名', true)
  }
  if (p.bit !== undefined) plc.bit = num(p.bit, 0, 63, '变量位号')
  return plc
}
function readRules(raw) {
  const rules = {}
  for (const key of ['warning', 'fault']) {
    const rule = raw?.[key]
    if (rule === undefined) continue
    check(typeof rule?.op === 'string' && Object.hasOwn(OPERATORS, rule.op), '变色比较方式')
    const value = str(rule.value, 100, '变色条件值', true).trim()
    check(['eq', 'ne'].includes(rule.op) || Number.isFinite(Number(value)), '变色阈值，请填写数字')
    rules[key] = { op: rule.op, value }
  }
  check(rules.warning || rules.fault, '变色条件')
  return rules
}
// 仅还原允许的配置字段，不接受动态样式或数据快照。
export function validateSigns(raw, targets) {
  check(raw && typeof raw === 'object', '数据')
  const legacy = new Map()
  const templates = rows(raw.templates, '模板', t => {
    const old = []
    legacy.set(t.id, old)
    const width = num(t.width, 100, 640, '宽度'), height = num(t.height, 40, 480, '高度')
    return { name: str(t.name, 48, '模板名称', true), width, height, background: color(t.background), opacity: num(t.opacity, 0, 100, '透明度'),
      items: rows(t.items, '控件', i => {
        check(typeof i.type === 'string' && Object.hasOwn(TYPES, i.type) && ['left','center','right'].includes(i.align) && typeof i.bold === 'boolean', '控件类型与格式')
        const w = num(i.w, 12, width, '控件宽度'), h = num(i.h, 2, height, '控件高度')
        const extra = {}
        if (i.slot !== undefined || i.plc !== undefined || i.rules !== undefined) {
          check(!['text', 'line'].includes(i.type), '变量控件')
          if (i.slot !== undefined) check(i.slot === true, '变量槽')
          if (i.plc !== undefined) old.push({ id: i.id, plc: readPoint(i.plc) })
          if (i.slot || i.plc) extra.slot = true
          if (i.rules !== undefined) extra.rules = readRules(i.rules)
        }
        return { type: i.type, w, h, x: num(i.x, 0, width - w, '控件横坐标'), y: num(i.y, 0, height - h, '控件纵坐标'),
          text: str(i.text, 180, '文字'), source: str(i.source, 100, '字段', true), ...extra, color: color(i.color), font: num(i.font, 9, 64, '字号'),
          bold: i.bold, align: i.align, unit: str(i.unit, 20, '单位'), decimals: num(i.decimals, 0, 6, '小数位'), choices: str(i.choices, 400, '枚举'), max: num(i.max, 1, 1000000, '满值') }
      }) }
  })
  const refs = new Map(templates.map(t => [t.id, new Map(t.items.map(i => [i.id, i]))])), keys = new Set(), duplicate = new Set()
  for (const t of targets) {
    if (keys.has(t.key)) duplicate.add(t.key)
    keys.add(t.key)
  }
  const boards = rows(raw.boards, '牌面', b => {
    check(keys.has(b.target) && !duplicate.has(b.target), '设备引用或重复标识')
    check(refs.has(b.templateId), '模板引用')
    check(typeof b.enabled === 'boolean' && typeof b.mode==='string' && Object.hasOwn(signModes,b.mode), '显示策略')
    const extra = {}
    if (b.mode==='near') extra.distanceMm=num(b.distanceMm,1,1000000,'显示距离')
    if (b.popup !== undefined) {
      check(typeof b.popup === 'string' && Object.hasOwn(POPUPS, b.popup), '报警弹出方式')
      extra.popup = b.popup
    }
    const bindings = rows(b.bindings === undefined ? [] : b.bindings, '设备绑定', link => {
      const item = refs.get(b.templateId).get(link.id)
      check(item && !['text','line'].includes(item.type), '绑定控件')
      check((link.plc === undefined) !== (link.source === undefined), '绑定数据源')
      if (link.plc !== undefined) check(item.slot, '变量槽')
      const value = link.plc === undefined ? { source: str(link.source, 100, '仿真字段', true) } : { plc: readPoint(link.plc) }
      if (item.type === 'number') {
        if (link.unit !== undefined) value.unit = str(link.unit, 20, '单位')
        if (link.decimals !== undefined) value.decimals = num(link.decimals, 0, 6, '小数位')
      }
      return value
    })
    for (const old of legacy.get(b.templateId)) {
      if (!bindings.some(link => link.id === old.id)) bindings.push({ id: old.id, plc: { ...old.plc } })
    }
    if (bindings.length) extra.bindings = bindings
    return { target: b.target, templateId: b.templateId, enabled: b.enabled, mode: b.mode, ...extra,
      seconds: num(b.seconds, 1, 86400, '时长'), x: num(b.x, -1000, 1000, '水平偏移'), y: num(b.y, -1000, 1000, '垂直偏移') }
  })
  const doc = { templates, boards }
  return raw.bodyMarks === undefined ? doc : withMarks(doc, validateMarks(raw.bodyMarks, targets.filter(t => t.moving)))
}
export function mapSignFields(doc, instances, cars, lines) {
  if (doc === undefined) return {}
  const signs = validateSigns(doc, [...signTargets(instances, cars, lines), ...retainedMounts(Array.isArray(doc?.boards) ? doc.boards : [],lines,cars)])
  return signs.boards.length || signs.templates.length || signs.bodyMarks ? { signs } : {}
}
