import test from 'node:test'
import assert from 'node:assert/strict'
import { newLine } from '../src/components/track-models/lineConfig.js'
import { buildPortIndex, parseMap, placeModuleAtPort, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { listBindablePaths, prepareBindingSequence, prepareMapBinding, proposeMapBindings } from '../src/survey/mapBinding.mjs'

function fixture() {
  const line = newLine()
  const items = []
  const add = (id, moduleId, targetKey, entryPortId, params = {}) => {
    let pose = { x: 0, y: 0, z: 0, rot: 0, params }
    if (targetKey) {
      const target = buildPortIndex(items).entries.find(entry => entry.key === targetKey).port
      pose = placeModuleAtPort(moduleId, params, target.world, target.dir, entryPortId)
    }
    items.push({ id, moduleId, name: id, lineId: line.id, plateId: line.plateId, params: pose.params, x: pose.x, y: pose.y || 0, z: pose.z, rot: pose.rot, station: null })
  }
  add('m1', 'straight', null, null, { length: 1200 })
  add('q1', 'rotation-right', 'm1:out', 'common')
  add('sA', 'straight', 'q1:a', 'in', { length: 1200 })
  add('sB', 'straight', 'q1:b', 'in', { length: 1200 })
  add('cA', 'curve-left', 'sA:out', 'entry')
  return { line, items }
}

const rfid = (id, pathId, offset) => ({ id, pathId, offset, side: 'right', anchor: 'rail-web' })
const rowsOf = (...uids) => uids.map((rfid, i) => ({ rfid, time: 1000 + i * 500, mark: 0, dist: i * 100 }))

test('预铺路径清单与连续重复读卡折叠；非法 UID、时间倒序和行范围拒绝', () => {
  const { line, items } = fixture()
  const paths = listBindablePaths(items, { lineId: line.id })
  assert.ok(paths.some(p => p.instanceId === 'q1' && p.pathId === 'a'))
  assert.ok(paths.some(p => p.instanceId === 'q1' && p.pathId === 'b'))
  assert.ok(paths.some(p => p.instanceId === 'cA'))
  const sequence = prepareBindingSequence(rowsOf('2F000001', '2F000001', '2F000002'))
  assert.equal(sequence.length, 2)
  assert.equal(sequence[0].count, 2)
  assert.equal(sequence[0].lastRow, 2)
  assert.throws(() => prepareBindingSequence(rowsOf('bad', '2F000002')), /8 位十六进制/)
  assert.throws(() => prepareBindingSequence([{ rfid: '2F000001', time: 500 }, { rfid: '2F000002', time: 400 }]), /顺序异常/)
  assert.throws(() => prepareBindingSequence(rowsOf('2F000001'), { first: 0, last: 1 }), /起止行无效/)
})

test('新卡面对多个分支不盲猜；确认一支后后续已有卡自动吸附并记录切轨出口证据', () => {
  const { line, items } = fixture()
  items[0].markers = { rfid: [rfid('2F000001', 'through', 600)], mark: [] }
  items[3].markers = { rfid: [rfid('2F000003', 'through', 500)], mark: [] }
  const rows = rowsOf('2F000001', '2F000002', '2F000002', '2F000003')

  const initial = proposeMapBindings({ items, lineId: line.id, rows })
  assert.equal(initial.steps[1].status, 'ambiguous')
  assert.ok(initial.steps[1].candidates.some(c => c.instanceId === 'sB'))
  assert.equal(initial.steps[2].status, 'blocked')
  assert.equal(initial.ready, false)

  const resolved = proposeMapBindings({ items, lineId: line.id, rows, overrides: { 1: { instanceId: 'sB', pathId: 'through', offset: 200 } } })
  assert.equal(resolved.ready, true)
  assert.equal(resolved.steps[1].status, 'proposed')
  assert.equal(resolved.steps[2].status, 'existing')
  assert.equal(resolved.steps[2].offset, 500)
  assert.deepEqual(resolved.branches.map(b => [b.instanceId, b.exitPort, b.fromUid, b.toUid]), [['q1', 'b', '2F000001', '2F000002']])
})

test('切轨两支路上的卡预先在底图时，顺序与分支证据无需人工选支即可衔接', () => {
  const { line, items } = fixture()
  items[0].markers = { rfid: [rfid('2F000001', 'through', 600)], mark: [] }
  items[2].markers = { rfid: [rfid('2F00000A', 'through', 700)], mark: [] }
  const result = proposeMapBindings({ items, lineId: line.id, rows: rowsOf('2F000001', '2F00000A') })
  assert.equal(result.ready, true)
  assert.equal(result.steps[1].status, 'existing')
  assert.equal(result.steps[1].instanceId, 'sA')
  assert.equal(result.branches[0].exitPort, 'a')
})

test('非连续绕圈回到本次刚绑的新卡复用原绑定位置，只新增一次点位', () => {
  const { line, items } = fixture()
  const rows = rowsOf('2F000011', '2F000022', '2F000011')
  const result = proposeMapBindings({
    items, lineId: line.id, rows,
    overrides: { 0: { instanceId: 'm1', pathId: 'through', offset: 600 }, 1: { instanceId: 'sB', pathId: 'through', offset: 200 } }
  })
  assert.equal(result.ready, true, JSON.stringify(result.steps.map(s => [s.status, s.message])))
  assert.equal(result.steps[2].offset, 600)
  assert.equal(result.steps[2].instanceId, 'm1')
  const plan = prepareMapBinding({ items, lines: [line] }, result)
  assert.equal(plan.added, 2)
  assert.equal(plan.reused, 1)
  assert.equal(plan.items[0].markers.rfid.filter(m => m.id === '2F000011').length, 1)
})

test('首卡未在图上时需起点锚点；写入只追加点位且几何、连接、旧点位与撤销前数据不变', () => {
  const { line, items } = fixture()
  items[3].markers = { rfid: [rfid('2F000099', 'through', 700)], mark: [{ id: 'M1', pathId: 'through', offset: 300, anchor: 'rail-top' }] }
  const beforeJson = JSON.stringify(items), beforeLinks = JSON.stringify([...buildPortIndex(items).links])
  const rows = rowsOf('2F000088', '2F000099')
  assert.equal(proposeMapBindings({ items, lineId: line.id, rows }).steps[0].status, 'needs-anchor')

  const result = proposeMapBindings({ items, lineId: line.id, rows, anchor: { instanceId: 'q1', pathId: 'b', offset: 320 } })
  assert.equal(result.ready, true)
  assert.equal(result.steps[0].instanceId, 'q1')
  assert.equal(result.steps[1].status, 'existing')
  const plan = prepareMapBinding({ items, lines: [line] }, result)
  assert.equal(plan.added, 1)
  assert.equal(plan.reused, 1)
  assert.equal(JSON.stringify(items), beforeJson)
  assert.equal(JSON.stringify([...buildPortIndex(plan.items).links]), beforeLinks)
  assert.equal(plan.items[3].markers.mark[0].offset, 300)
  assert.equal(plan.items[3].markers.rfid.length, 1)
  assert.equal(plan.items[1].markers.rfid[0].id, '2F000088')
  const back = parseMap(serializeMap(plan.items, { lines: [line] }))
  assert.equal(back.error, null)

  assert.throws(() => prepareMapBinding({ items, lines: [line] }, proposeMapBindings({ items, lineId: line.id, rows })), /待确认或不可达/)
  assert.throws(() => proposeMapBindings({ items, lineId: line.id, rows, overrides: { 0: { instanceId: 'q1', pathId: 'b', offset: -10 } } }), /超出路径/)
  const conflict = proposeMapBindings({ items, lineId: line.id, rows: rowsOf('2F000099'), overrides: { 0: { instanceId: 'm1', pathId: 'through', offset: 200 } } })
  assert.equal(conflict.steps[0].status, 'unreachable')
  assert.throws(() => prepareMapBinding({ items, lines: [line] }, conflict), /待确认或不可达/)
  assert.equal(JSON.stringify(items), beforeJson)
})

test('纯空间起点 startPoint 不要求起点处有卡，从起点位置向后匹配并记录分支证据', () => {
  const { line, items } = fixture()
  const rows = rowsOf('2F000055')
  // 起点在 m1 的 900 mm 处（此处无卡），下一张新卡指定在旋转切轨 B 支路
  const result = proposeMapBindings({
    items, lineId: line.id, rows,
    startPoint: { instanceId: 'm1', pathId: 'through', offset: 900 },
    overrides: { 0: { instanceId: 'q1', pathId: 'b', offset: 350 } }
  })
  assert.equal(result.ready, true)
  assert.equal(result.steps[0].fromStartPoint, true)
  assert.equal(result.steps[0].offset, 350)
  assert.deepEqual(result.branches.map(b => [b.fromUid, b.fromOrder, b.instanceId, b.exitPort, b.toUid]), [['起点', 0, 'q1', 'b', '2F000055']])
  assert.throws(() => proposeMapBindings({ items, lineId: line.id, rows, startPoint: { instanceId: 'm1', pathId: 'through', offset: 99999 } }), /超出路径/)
})
