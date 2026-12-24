import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editPoint, editSource, packSource, newSource, pastePoints } from '../src/plcEditor.js'
import { applyInitDevices, formatPlcValue, removeDevice, store } from '../src/store.js'
import { effectScope, nextTick } from 'vue'
import { guardPlcDrafts, plcDrafts, usePlcDraft } from '../src/plcDrafts.js'

const protocol = { id: 'ModbusTcp', editor: { fields: [
  { key: 'mArea', defaultValue: 'Disabled', choices: { Disabled: '停用', FC3: '寄存器' } }
], example: [{ name: '状态', address: 'M100', type: 'UInt16', bits: { 0: '运行中' } }], exampleOptions: { mArea: 'FC3' } } }

test('离开通讯配置后仍保护点表和未追加文本，按项目和设备恢复，全部保存或取消后解除提醒', async () => {
  function leaving() {
    const e = { preventDefault() { this.cancelled = true } }
    guardPlcDrafts(e)
    return !!e.cancelled
  }
  const scope = effectScope()
  const { state } = scope.run(() => usePlcDraft('a'))
  state.draft = { sources: [newSource(protocol, [], true)] }
  state.original = JSON.stringify(state.draft)
  await nextTick()
  assert.equal(leaving(), false)
  state.draft.sources[0].variables[0].name = 'ZoneA'
  await nextTick()
  scope.stop()
  assert.equal(leaving(), true)
  const second = effectScope()
  const a = second.run(() => usePlcDraft('a'))
  const b = second.run(() => usePlcDraft('b'))
  assert.equal(a.state.draft.sources[0].variables[0].name, 'ZoneA')
  assert.equal(b.state.draft, null)
  a.state.original = JSON.stringify(a.state.draft)
  a.state.paste[0] = '压力,DB1.DBW22,UInt16'
  a.state.paste[1] = '流量,DB1.DBW24,UInt16'
  b.state.paste[0] = '温度,DB1.DBW20,UInt16'
  await nextTick()
  assert.equal(a.pendingPaste.value, 2)
  assert.equal(plcDrafts.size, 2)
  assert.equal(leaving(), true)
  assert.equal(JSON.stringify(packSource(a.state.draft.sources[0])).includes('压力'), false)
  a.state.paste.splice(0, 1)
  assert.equal(a.state.paste[0], '流量,DB1.DBW24,UInt16')
  assert.equal(b.state.paste[0], '温度,DB1.DBW20,UInt16')
  a.state.paste = []
  b.state.paste = []
  await nextTick()
  assert.equal(leaving(), false)
  second.stop()
})

test('常规设备不推断 M 地址，示例离线且修改互不影响', () => {
  const normal = newSource(protocol, [])
  const example = newSource(protocol, [normal], true)
  assert.equal(normal.options.mArea, 'Disabled')
  assert.equal(example.enabled, false)
  assert.equal(example.options.mArea, 'FC3')
  assert.notEqual(example.id, normal.id)
  const v = example.variables[0]
  assert.equal(v.mergeAdjacentRead, true)
  v.mergeAdjacentRead = false
  v.bitText += '\n1=暂停'
  const data = packSource(example)
  assert.deepEqual(data.variables[0].bits, { 0: '运行中', 1: '暂停' })
  assert.equal(data.variables[0].mergeAdjacentRead, false)
  assert.equal('bitText' in data.variables[0], false)
  assert.deepEqual(protocol.editor.example[0].bits, { 0: '运行中' })
  v.bitText += '\n01=重复'
  assert.throws(() => packSource(example), /重复/)
})

test('粘贴变量保留前导零，支持倍率、偏移并拒绝重复或无效行', () => {
  const list = pastePoints('门锁\t00001\tBool\n速度,40105,Int16,mm/s,0.1,-3', [])
  assert.equal(list[0].address, '00001')
  assert.equal(list[1].scale, 0.1)
  assert.equal(list[1].offset, -3)
  assert.throws(() => pastePoints('test,M100,UInt16\n速度,M104,Int16', list), /重复/)
  assert.throws(() => pastePoints('a,M100,UInt16,,X', list), /倍率/)
  assert.throws(() => pastePoints('b,00001', list), /需要/)
  assert.equal(list.length, 2)
})

test('自定义协议可用 JSON 参数和自定义类型', () => {
  const s = editSource({ protocol: 'custom', intervalMs: 500, options: { path: 'line' }, variables: [] }, [])
  s.variables.push(editPoint({ type: 'CustomValue' }))
  assert.deepEqual(packSource(s).options, { path: 'line' })
  assert.equal(packSource(s).variables[0].type, 'CustomValue')
  s.optionText = '{'
  assert.throws(() => packSource(s), /JSON/)
})

test('缩放只修正显示尾差，64 位文本无损，设备停采清除遥测且保留绑定', () => {
  const key = 'plc:demo', value = 96 * 0.1
  store.bindings = [{ key }]
  applyInitDevices([{ key, connected: true, plc: { variables: [{ name: '速度', value, quality: 'Good' }] } }])
  const field = store.liveFrames[key][0].fields[0]
  assert.equal(field.num, value)
  assert.equal(field.main, '9.6')
  assert.equal(formatPlcValue('18446744073709551615'), '18446744073709551615')
  removeDevice(key, true)
  assert.equal(store.devices.length, 0)
  assert.equal(store.liveFrames[key].length, 0)
  assert.equal(store.bindings[0].key, key)
})
