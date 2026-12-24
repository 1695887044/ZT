import test from 'node:test'
import assert from 'node:assert/strict'
import { createSignPlcFeed } from '../src/components/signs/signPlc.js'
import { selectedProject, running } from '../src/platform/projects.js'
import { validateSigns } from '../src/components/signs/signDocument.js'
import { itemText, itemValue, makeItem, starterTemplates, lampState, signTargets, createBoard } from '../src/components/signs/signModel.js'
import { serializeMap, parseMap, createDefaultMap } from '../src/components/track-models/trackRegistry.js'

const binding = { deviceId: 'a:1', variable: '速度' }
const sample = (value, extra) => ({ name: '速度', value, quality: 'Good', unit: 'mm/s', updatedAt: 12345, ...extra })
function device(id, ...variables) {
  return { key: 'plc:' + id, connected: true, plc: { variables } }
}
function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 12345 })
  const sockets = []
  const feed = createSignPlcFeed(() => {
    const socket = { close() { this.closed = true } }
    sockets.push(socket)
    return socket
  })
  const stop = feed.subscribe()
  t.after(stop)
  const push = message => sockets.at(-1).onmessage({ data: JSON.stringify(message) })
  const send = d => push({ type: 'device', device: d })
  return { ...feed, sockets, push, send }
}

test('信息牌 PLC · 未收到匹配项目的首帧时拒绝同名变量，切换后撤回旧值', t => {
  const previousProject = selectedProject.value, previousRun = running.value
  const projectId = 'a'.repeat(32)
  selectedProject.value = projectId
  running.value = { projectId, run: 'first' }
  t.after(() => { selectedProject.value = previousProject; running.value = previousRun })
  const { read, sockets, push, send } = fixture(t)
  const point = value => device('a:1', sample(value))
  push({ type: 'init', projectId, runId: 'first', devices: [] })
  send(point(111))
  assert.equal(read(binding).value, 111)
  const previous = sockets[0].onmessage
  sockets[0].onclose()
  assert.equal(read(binding).value, undefined)
  running.value = { projectId, run: 'third' }
  t.mock.timers.tick(2000)
  send(point(222))
  assert.equal(read(binding).value, undefined)
  push({ type: 'init', projectId: 'other', runId: 'second', devices: [point(222)] })
  send(point(223))
  assert.equal(read(binding).value, undefined)
  push({ type: 'init', projectId, runId: 'first', devices: [point(111)] })
  assert.equal(read(binding).value, undefined)
  push({ type: 'init', projectId, runId: 'third', devices: [point(333)] })
  previous({ data: JSON.stringify({ type: 'device', device: point(111) }) })
  assert.equal(read(binding).value, 333)
})

test('信息牌 PLC · 同名变量按设备隔离，全量替换快照，不使用故障点的上次值', t => {
  const { read, push, send } = fixture(t)
  push({ type: 'init', devices: [device('a:1', sample(0)), device('b', sample(72)), { key: 'car' }] })
  assert.equal(read(binding).value, 0)
  assert.equal(read({ ...binding, deviceId: 'b' }).value, 72)
  for (const extra of [{ quality: 'Bad' }, { quality: 'Uncertain' }, { updatedAt: null }, { name: '其他' }]) {
    send(device('a:1', sample(99, extra)))
    assert.ok(read(binding).status)
    assert.equal(read(binding).value, undefined)
  }
  send({ ...device('a:1', sample(11)), connected: false })
  assert.equal(read(binding).value, undefined)
  send(device('a:1', sample(9.6), sample(21, { name: '其他', quality: 'Bad' })))
  assert.equal(read(binding).value, 9.6)
  push({ type: 'plc-removed', deviceKey: 'plc:a:1' })
  assert.equal(read(binding).value, undefined)
  assert.equal(read({ ...binding, deviceId: 'b' }).value, 72)
})

test('信息牌 PLC · 共用连接、恒值心跳、过期撤回、断线重连和最后一块牌释放', t => {
  const { read, subscribe, sockets, send, push } = fixture(t)
  const stop2 = subscribe()
  assert.equal(sockets.length, 1)
  send(device('a:1', sample(23)))
  t.mock.timers.tick(2000)
  send(device('a:1', sample(23)))
  t.mock.timers.tick(2000)
  assert.equal(read(binding).value, 23)
  t.mock.timers.tick(1500)
  assert.match(read(binding).status, /过期/)
  send(device('a:1', sample(10)))
  assert.equal(read(binding).value, 10)
  stop2()
  assert.ok(!sockets[0].closed)
  sockets[0].onclose()
  assert.equal(read(binding).value, undefined)
  t.mock.timers.tick(2000)
  assert.equal(sockets.length, 2)
  push({ type: 'init', devices: [device('a:1', sample(51))] })
  assert.equal(read(binding).value, 51)
})

test('信息牌 PLC · 退出场景清空读数并取消未执行的重连', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const sockets = []
  const feed = createSignPlcFeed(() => {
    const socket = { close() { this.closed = true } }
    sockets.push(socket)
    return socket
  })
  const stop = feed.subscribe()
  sockets[0].onmessage({ data: JSON.stringify({ type: 'device', device: device('a:1', sample(2)) }) })
  assert.equal(feed.read(binding).value, 2)
  sockets[0].onclose()
  stop()
  t.mock.timers.tick(3000)
  assert.equal(sockets.length, 1)
  assert.ok(sockets[0].closed)
  assert.equal(feed.read(binding).value, undefined)
})

test('信息牌 PLC · 正确提取布尔和 64 位状态位，不存在的位不能显示为关闭', t => {
  const { read, send } = fixture(t)
  const state = bit => lampState(read({ ...binding, bit }).value)
  send(device('a:1', sample('9223372036854775808', { bits: { 63: '故障', 0: '运行' } })))
  assert.equal(state(63), 'on')
  assert.equal(state(0), 'off')
  assert.equal(state(2), 'unknown')
  send(device('a:1', sample(false, { bits: { 0: '运行' } })))
  assert.equal(state(0), 'off')
  assert.equal(state(63), 'unknown')
  assert.equal(read({ ...binding, bit: 0 }).unit, '')
})

test('信息牌 PLC · 五类动态控件无读数时不回退仿真，保留布尔、浮点和长整数含义', () => {
  for (const type of ['field','number','bar','enum','lamp']) {
    const item = makeItem(type,'i',{ plc: binding })
    const data = { [item.source]: 1 }
    assert.equal(itemValue(item, data, {}), undefined)
    assert.equal(itemText(item, data, {}), '—')
    assert.equal(itemValue(item, data, {value: false}), false)
  }
  const i = makeItem('number', 'i', { plc: binding, decimals: 1, unit: 'mm/s' })
  assert.equal(itemText(i, {}, sample(9.600000000000001)), '9.6mm/s')
  assert.equal(itemText(i, {}, sample('9223372036854775807')), '9223372036854775807.0mm/s')
  assert.equal(itemText(makeItem('enum','e',{plc:binding}), {}, sample(false)), '空载')
  assert.equal(itemText(makeItem('enum','e',{plc:binding}), {}, sample(5)), '5')
  assert.equal(itemText(makeItem('field','f',{plc:binding}), {}, sample(9.600000000000001)), '9.6')
})

test('信息牌 PLC · 旧地图的变量引用迁到牌面，模板不存设备，拒绝残缺引用', () => {
  const map = createDefaultMap(), targets = signTargets(map)
  const doc = { templates: starterTemplates(), boards: [] }
  doc.boards.push(createBoard(doc, targets[0], 'car'))
  const variable = { ...binding, bit: 0 }
  doc.templates[0].items[0].plc = { ...variable, value: 313, quality: 'Good', options: { ip: 'localhost' } }
  const restored = parseMap(serializeMap(map, { signs: doc })).signs
  assert.equal(restored.templates[0].items[0].plc, undefined)
  assert.equal(restored.templates[0].items[0].slot, true)
  assert.deepEqual(restored.boards[0].bindings, [{ id: 'i1', plc: variable }])
  assert.deepEqual(validateSigns({ templates: restored.templates, boards: [] }, []).templates, restored.templates)
  for (const plc of [null, {}, { ...binding, variable: '' }, { ...binding, deviceId: '  ' }, { ...binding, bit: 64 }, { ...binding, bit: '0' }]) {
    doc.templates[0].items[0].plc = plc
    assert.throws(() => validateSigns(doc, targets), /信息牌/)
  }
  doc.templates[0].items[0].plc = variable
  doc.templates[0].items[1].plc = variable
  assert.throws(() => validateSigns(doc, targets), /变量控件/)
})
