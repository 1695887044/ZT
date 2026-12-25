import test from 'node:test'
import assert from 'node:assert/strict'
import { createBoard, itemText, signTargets, starterTemplates } from '../src/components/signs/signModel.js'
import { assignPoint, bindingOf, pointFormat, rebindDevice, resolveLayout, setBinding } from '../src/components/signs/signBindings.js'
import { validateSigns } from '../src/components/signs/signDocument.js'
import { defaultRules, levelFor, alarmLevel, shouldPopup } from '../src/components/signs/signRules.js'
import { placeSign } from '../src/components/signs/signPlacement.js'
import { createDefaultMap, parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'

const targets = signTargets([], ['RGV-01', 'RGV-02', 'RGV-03'])
const speed = { deviceId: 'line1', variable: '速度' }
const rule = (op, value) => ({ op, value })
function pair() {
  const template = starterTemplates()[0], doc = { templates: [template], boards: [] }
  for (const target of targets.slice(0, 2)) doc.boards.push(createBoard(doc, target, template.id))
  const [a, b] = doc.boards
  return { doc, template, a, b, number: template.items.find(i => i.id === 'i4'), state: template.items.find(i => i.id === 'v1') }
}

test('共享模板 · 已有牌和新挂牌均保留模板默认值，改绑与置顶不影响其他设备', () => {
  const { doc, template, a, b, number } = pair()
  const before = structuredClone(doc)
  assignPoint(doc, a, number, { ...speed })
  assert.deepEqual(doc.templates, before.templates)
  assert.deepEqual(b, before.boards[1])
  number.rules = defaultRules(false)
  const c = createBoard(doc, targets[2], template.id)
  doc.boards.push(c)
  const cell = board => resolveLayout(template, board).items.find(i => i.id === number.id)
  assert.equal(itemText(cell(b), { progress: 68 }), '68%')
  assert.equal(itemText(cell(c), { progress: 68 }), '68%')
  assignPoint(doc, c, number, { ...speed, deviceId: 'line3' })
  template.items.reverse()
  assert.equal(cell(c).plc.deviceId, 'line3')
  assert.equal(cell(a).plc.deviceId, 'line1')
  assert.deepEqual(cell(c).rules, cell(a).rules)
  setBinding(c, number.id, null)
  assert.equal(itemText(cell(c), { progress: 68 }), '68%')
  number.slot = true
  assert.equal(itemText(cell(c), { progress: 68 }), '—')
  assert.equal(cell(a).plc.deviceId, 'line1')
  const exported = validateSigns({ templates: doc.templates, boards: [] }, [])
  assert.doesNotMatch(JSON.stringify(exported), /line1|速度|deviceId|bindings/)
  assert.deepEqual(validateSigns(doc, targets), doc)
})

test('共享模板 · 旧版每块牌单独迁移，仅读取变量引用，新绑定优先', () => {
  const { doc, number } = pair()
  number.plc = { ...speed, value: 12, updatedAt: 888, address: 'MW104' }
  const migrated = validateSigns(doc, targets)
  const [a, b] = migrated.boards
  assert.deepEqual(bindingOf(a, number).plc, speed)
  bindingOf(a, number).plc.deviceId = 'replacement'
  assert.deepEqual(bindingOf(b, number).plc, speed)
  assert.doesNotMatch(JSON.stringify(migrated.templates), /deviceId|line1|速度|MW104/)
  doc.boards[0].bindings = a.bindings
  assert.deepEqual(validateSigns(doc, targets), migrated)
  assert.deepEqual(validateSigns(migrated, targets), migrated)
})

test('按同名变量换设备 · 校验整组点位，拒绝半张牌更新，格式使用目标设备', () => {
  const { doc, template, a, b, number, state } = pair()
  assignPoint(doc, a, number, { ...speed })
  assignPoint(doc, a, state, { deviceId: 'line1', variable: '状态', bit: 0 })
  Object.assign(bindingOf(a, number), { unit: 'mm/s', decimals: 1 })
  const before = structuredClone(b)
  const to = { id: 'line2', variables: [{ name: '速度', unit: 'm/s', scale: 0.001 }] }
  assert.throws(() => rebindDevice(template, a, b, to), /缺少.*状态/)
  assert.deepEqual(b, before)
  to.variables.push({ name: '状态', bits: { 1: '运行' } })
  assert.throws(() => rebindDevice(template, a, b, to), /位 0/)
  assert.deepEqual(b, before)
  to.variables[1].bits[0] = '故障'
  assert.equal(rebindDevice(template, a, b, to), 2)
  assert.deepEqual(bindingOf(b, number), { id: number.id, plc: { deviceId: 'line2', variable: '速度' }, unit: 'm/s', decimals: 3 })
  assert.deepEqual(bindingOf(b, state).plc, { deviceId: 'line2', variable: '状态', bit: 0 })
  assert.equal(bindingOf(a, number).unit, 'mm/s')
  assert.equal(bindingOf(a, state).plc.deviceId, 'line1')
  assert.equal(rebindDevice(template, b, b, { ...to, id: 'line3' }), 2)
  assert.equal(bindingOf(b, number).plc.deviceId, 'line3')
  assert.deepEqual(pointFormat(to.variables[0], 0), { unit: '', decimals: 0 })
  assert.equal(pointFormat({ type: 'Float' }).decimals, 2)
  assert.equal(pointFormat({ scale: 1e-7 }).decimals, 6)
})

test('地图 · 保存规则和本牌策略，过滤采样快照与额外字段', () => {
  const { doc, a, b, number } = pair()
  const map = createDefaultMap()
  b.target = signTargets(map)[1].key
  a.popup = 'fault'
  b.popup = 'off'
  number.rules = defaultRules(false)
  assignPoint(doc, a, number, { ...speed })
  const raw = serializeMap(map, { signs: doc })
  raw.signs.boards[0].bindings[0].plc.value = 18
  raw.signs.boards[0].bindings[0].lastValue = 24
  raw.signs.templates[0].items.find(i => i.id === number.id).rules.warning.color = 'custom'
  assert.deepEqual(parseMap(raw).signs, doc)
})

test('模板校验 · 拒绝多重数据源、悬空控件、重复绑定、无效策略和错误阈值', () => {
  for (const edit of [
    ({ a }) => a.bindings.push(a.bindings[0]),
    ({ a }) => { a.bindings[0].source = 'progress' },
    ({ a }) => { a.bindings[0].id = 'missing' },
    ({ a }) => { a.bindings[0].id = 'i2' },
    ({ a }) => { a.bindings[0].plc.variable = '' },
    ({ a }) => { a.popup = 'bogus' },
    ({ a }) => { a.bindings[0].decimals = 7 },
    ({ number }) => { number.rules = {} },
    ({ number }) => { number.rules = { fault: rule('gte', '坏值') } },
    ({ number }) => { number.rules = { fault: rule('ne', '  ') } },
    ({ number }) => { number.rules = { fault: rule('constructor', '2') } },
    ({ template }) => { template.items[1].rules = defaultRules(false) }
  ]) {
    const ctx = pair()
    assignPoint(ctx.doc, ctx.a, ctx.number, { ...speed })
    edit(ctx)
    assert.throws(() => validateSigns(ctx.doc, targets), /信息牌/)
  }
})

test('条件变色 · 默认状态、布尔位、浮点边界、长整数和文字均按原值比较', () => {
  const rules = defaultRules(false)
  assert.deepEqual([0, 1, 2].map(n => levelFor(rules, n)), ['normal', 'warning', 'fault'])
  assert.equal(levelFor(defaultRules(true), true), 'fault')
  assert.equal(levelFor(defaultRules(true), false), 'normal')
  assert.equal(levelFor({ fault: rule('eq', 'false') }, false), 'fault')
  assert.equal(levelFor({ fault: rule('eq', '故障') }, '故障'), 'fault')
  assert.equal(levelFor({ warning: rule('ne', '运行') }, '停止'), 'warning')
  assert.equal(levelFor({ fault: rule('gt', '9.6') }, 9.600000000000001), 'normal')
  assert.equal(levelFor({ fault: rule('lt', '0') }, -1), 'fault')
  assert.equal(levelFor({ warning: rule('lte', '0') }, 0), 'warning')
  const high = { fault: rule('gte', '9223372036854775808') }
  assert.equal(levelFor(high, '9223372036854775807'), 'normal')
  assert.equal(levelFor(high, '9223372036854775808'), 'fault')
  assert.equal(levelFor(high, '无数据'), null)
  for (const invalid of ['', '  ', undefined, null, NaN, Infinity, {}, []]) assert.equal(levelFor(rules, invalid), null)
  assert.equal(levelFor(undefined, 2), null)
})

test('报警 · 多控件故障优先，PLC 缺值不使用仿真值，等于阈值也触发', () => {
  const rules = { warning: rule('gte', '15'), fault: rule('gte', '30') }
  const items = [{ rules, source: 'progress' }, { rules, source: 'length', plc: speed }]
  const check = (progress, value) => alarmLevel(items, { progress, length: 88 }, () => ({ value }))
  assert.equal(check(0, undefined), null)
  assert.equal(check(15, undefined), 'warning')
  assert.equal(check(0, 15), 'warning')
  assert.equal(check(15, 30), 'fault')
  assert.equal(check(30, 15), 'fault')
  assert.equal(check(0, 14.99), null)
  const invalid = { type: 'number', rules: { fault: rule('ne', '0') }, source: 'state' }
  assert.equal(alarmLevel([invalid], { state: '静态预览' }), null)
})

test('弹出策略 · 收起仅抑制本牌本次同级报警，升级或恢复后重新弹出', () => {
  const { a, b } = pair(), dismissed = new Map()
  assert.equal(shouldPopup(a, 'warning', dismissed), true)
  dismissed.set(a.id, 1)
  assert.equal(shouldPopup(a, 'warning', dismissed), false)
  assert.equal(shouldPopup(b, 'warning', dismissed), true)
  assert.equal(shouldPopup(a, 'fault', dismissed), true)
  dismissed.set(a.id, 2)
  assert.equal(shouldPopup(a, 'fault', dismissed), false)
  assert.equal(shouldPopup(a, null, dismissed), false)
  assert.equal(shouldPopup(a, 'fault', dismissed), true)
  a.popup = 'fault'
  assert.equal(shouldPopup(a, 'warning', dismissed), false)
  assert.equal(shouldPopup(a, 'fault', dismissed), true)
  a.popup = 'off'
  assert.equal(shouldPopup(a, 'fault', dismissed), false)
  b.enabled = false
  assert.equal(shouldPopup(b, 'fault', dismissed), false)
})

test('报警布局 · 常驻牌靠近上边缘时仍保留警示标题', () => {
  const { a, template } = pair()
  a.mode = 'always'
  const box = placeSign(10, 0, 220, 120, a, template, [], true)
  assert.ok(box.top >= 8 && box.y >= 34 && box.right <= 220 && box.bottom <= 120)
})
