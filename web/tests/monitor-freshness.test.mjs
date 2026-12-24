import test from 'node:test'
import assert from 'node:assert/strict'
import { applyInitDevices, upsertDevice, store, pushLiveFrame, expireTcpSamples, resetLiveMonitor } from '../src/store.js'
import { evaluateDisplayItem } from '../src/monitorDisplay.js'
import { computeRawTelemetry, TELEMETRY_DEFAULTS } from '../src/monitorModel.js'

const temperature = { sourceType: 'expr', label: '温度状态',
  expression: 'num("背负温度") >= 95 ? "过高" : (num("背负温度") >= 80 ? "偏高" : "正常")',
  rules: [{ condition: 'value == "偏高"', level: 'warn', text: '温度偏高' }] }
const key = 'car'
const frame = (id, num) => ({ id, templateId: 'temp', direction: 'TX', timestamp: 100 + id,
  fields: [{ name: '背负温度', num }, { name: '速度', num: 16, main: '16' }] })
const device = (stateVersion, sessionVersion = 0) => ({ key, stateVersion, sessionVersion,
  online: !!sessionVersion, connected: !!sessionVersion, connectedSince: sessionVersion ? 100 : null })
const read = () => evaluateDisplayItem(temperature, store.samples[key])

test('温度派生只判断有效样本，区分缺失、零值及警告阈值，未执行的表达式分支不影响结果', () => {
  for (const frames of [[], [frame(1, null)], [frame(1, NaN)], [frame(1, '  ')], [{ fields: [] }],
    [{ fields: [{ name: '背负温度', num: 1, missing: true }] }, frame(2, 20)]]) {
    const result = evaluateDisplayItem(temperature, frames)
    assert.equal(result.valueText, '待采集')
    assert.equal(result.found, false)
    assert.equal(result.tone, '')
  }
  for (const [n, expected] of [[0, '正常'], [80, '偏高'], [94.6, '偏高'], [95, '过高']]) {
    assert.equal(evaluateDisplayItem(temperature, [frame(1, n)]).valueText, expected)
  }
  const expression = 'num("背负温度") == 0 ? "零度" : text("其他字段")'
  assert.equal(evaluateDisplayItem({ ...temperature, expression }, [frame(1, 0)]).valueText, '零度')
})

test('离线状态覆盖同帧计数的旧推送及积压帧，重连拒收旧连接报文，刷新只保留最后一帧供追溯', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.after(resetLiveMonitor)
  applyInitDevices([device(1, 1)])
  pushLiveFrame(key, frame(1, 94.6), 1)
  t.mock.timers.tick(80)
  assert.equal(read().tone, 'warn')
  pushLiveFrame(key, frame(2, 90), 1)
  const offline = { ...device(3), frameCount: 2, lastFrame: frame(2, 90) }
  upsertDevice(offline)
  upsertDevice({ ...device(2, 1), frameCount: 2 })
  pushLiveFrame(key, frame(2, 90), 1)
  t.mock.timers.tick(80)
  assert.equal(store.devices[0].online, false)
  assert.equal(store.liveFrames[key][0].id, 2)
  assert.equal(computeRawTelemetry(store.samples[key], TELEMETRY_DEFAULTS).speedValue, null)
  assert.equal(evaluateDisplayItem(temperature, store.samples[key], '已失效').valueText, '已失效')
  applyInitDevices([offline])
  assert.equal(store.liveFrames[key].length, 1)
  assert.equal(read().found, false)
  upsertDevice(device(4, 4))
  pushLiveFrame(key, frame(3, 98), 1)
  t.mock.timers.tick(80)
  assert.equal(read().found, false)
  pushLiveFrame(key, frame(4, 27.5), 4)
  t.mock.timers.tick(80)
  assert.equal(read().valueText, '正常')
})

test('同模板缺字段或校验失败不能沿用旧值，超时和链路中断不删除实时报文列表', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.after(resetLiveMonitor)
  applyInitDevices([device(1, 1)])
  const send = f => { pushLiveFrame(key, f, 1); t.mock.timers.tick(80) }
  send(frame(1, 98))
  send({ ...frame(2, 71), direction: 'RX', fields: [] })
  assert.equal(read().valueText, '过高')
  send({ ...frame(3, 49), fields: [] })
  assert.equal(read().found, false)
  send(frame(4, 25))
  send({ ...frame(5, 25), crcStatus: 'fail' })
  assert.equal(read().found, false)
  send(frame(6, 29))
  const { receivedAt } = store.samples[key][0]
  expireTcpSamples(false, receivedAt + 2999)
  assert.equal(read().found, true)
  expireTcpSamples(false, receivedAt + 3000)
  assert.equal(read().found, false)
  send(frame(7, 30))
  expireTcpSamples(true)
  assert.equal(store.devices[0].online, false)
  assert.equal(store.liveFrames[key].length, 7)
  assert.equal(read().found, false)
})
