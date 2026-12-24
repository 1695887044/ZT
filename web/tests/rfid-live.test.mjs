import test from 'node:test'
import assert from 'node:assert/strict'
import { applyEvent, emptyCar, trafficState, targetOf } from '../src/collector/rfidLive.js'
import { previewFrame } from '../src/collector/rfidPreview.js'

test('采集车辆从空表单开始，预览用车号，发送目标同时包含连接和操作版本', () => {
  const car = Object.assign(emptyCar(), { id: 71, carId: 513, revision: 8 })
  assert.equal(car.read.start, '')
  assert.equal(car.read.speed, '')
  assert.equal(car.rows.length, 0)
  assert.equal(car.groups[0].target, '')
  assert.deepEqual(targetOf(car), { connectionId: 71, carId: 513, revision: 8 })
  car.read = { mode: 2, speed: 250, start: '00000001', end: '00000002' }
  assert.match(previewFrame(car, '09').hex, /^A5 09 00 0F 00 01 02 01 02/)
})

test('交管状态结合待确认请求、交管位、运行位、速度和心跳有效性', () => {
  const car = { id: 1, online: true, fresh: true, speed: 0, running: false, pending: 'hold' }
  assert.equal(trafficState(car), '停车待确认')
  Object.assign(car, { pending: null, commandStop: true })
  assert.equal(trafficState(car), '已交管 · 速度为零')
  for (const change of [{ speed: -1 }, { running: true }])
    assert.equal(trafficState({ ...car, ...change }), '已交管 · 仍在运动')
  assert.equal(trafficState({ ...car, fresh: false }), '心跳过期')
  assert.equal(trafficState({ ...car, online: false }), '已断开')
  assert.equal(trafficState(car, 'timeout'), '通信异常')
})

test('相同计数的多次回报独立保留，收到写卡回显后仍需核实', () => {
  const car = emptyCar()
  for (const seq of [20, 21]) applyEvent(car, { kind:'readReport', seq, payload:{ count:1, rfid:'FA000001' } })
  assert.deepEqual(car.rows.map(r => r.seq), [20, 21])
  applyEvent(car, { kind:'hold' })
  assert.equal(car.rows.length, 2)
  car.writePending = true
  applyEvent(car, { kind:'batch', seq:22 })
  applyEvent(car, { kind:'writeReport', seq:23, payload:{ count: 1, byte6:0, byte8:0 } })
  assert.equal(car.writePending, true)
  assert.equal(car.writeState, '收到回报 · 待核实')
  assert.deepEqual(car.log.map(e=>e.seq), [23,22])
})
