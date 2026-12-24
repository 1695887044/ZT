import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRoute } from '../src/platform/navigation.js'
import { makeDemo, previewFrame, trafficPreview, checksum, sampleCards, readLimit, exportRoadInfo, hex } from '../src/collector/rfidPreview.js'

const frame = (car, cmd, stop = false) => Buffer.from(previewFrame(car, cmd, stop).hex.replaceAll(' ', ''), 'hex')

test('读写卡直达采集区运行页面，设备监控仍为默认页', () => {
  const { page } = resolveRoute('#/rfid')
  assert.equal(page.workspace.id, 'collector')
  assert.equal(page.key, 'rfid')
  assert.ok(!page.localPreview)
  assert.equal(resolveRoute('').page.key, 'monitor')
})

test('交管按车号预览 02 帧，序号固定为 0，模式 1 停车、0 解除', () => {
  assert.deepEqual(trafficPreview(1, true), { size: 11, hex: 'A5 02 00 05 00 00 00 01 01 7B 8C' })
  assert.equal(trafficPreview(1, false).hex, 'A5 02 00 05 00 00 00 01 00 BB 4D')
  assert.equal(trafficPreview(2, true).hex, 'A5 02 00 05 00 00 00 02 01 8B 8C')
  assert.ok(trafficPreview(513, true).hex.startsWith('A5 02 00 05 00 00 02 01 01 '))
})

test('现场 09、0A、A0 报文的 CRC 均为高字节在前', () => {
  for (const raw of ['f5090011000100011f000d0cff0000000700000001b902',
    'f50a000d00000001001f000c1200000001fec4', 'f5a0000d00310001001f000d1300000001b3bb']) {
    const sample = Buffer.from(raw, 'hex')
    assert.deepEqual(checksum(sample.subarray(0, -2)), [...sample.subarray(-2)])
  }
})

test('09 反向保持请求的起止顺序，停止模式清零两个 UID', () => {
  const demo = makeDemo(2)
  demo.read = { mode: 2, speed: 300, start: 'FFFFFFFE', end: 'FFFFFFFF' }
  assert.equal(frame(demo, '09').subarray(0,-2).toString('hex'), 'a509000f0001000202012cfffffffeffffffff')
  assert.equal(frame(demo, '09', true).subarray(8,-2).toString('hex'), '00012c0000000000000000')
  assert.deepEqual(sampleCards(demo.read, 0).map(r => r.rfid), ['FFFFFFFF','FFFFFFFE'])
  demo.read.speed = 32768
  assert.ok(previewFrame(demo, '09').error)
})

test('仅限制本地展示量，原始区间保留，按 RoadInfo 结构导出', () => {
  const demo = makeDemo(1)
  Object.assign(demo.read, { start: '00000000', end: 'FFFFFFFF' })
  assert.equal(frame(demo, '09').readUInt32BE(15), 0xffffffff)
  const rows = sampleCards(demo.read, 0)
  assert.equal(rows.length, readLimit)
  assert.deepEqual(exportRoadInfo(rows)[0], { rfid: '00000000', mark: 1, dist: 7, Dist_1F: 0, list: [], newRfid: null, rowColor: 0, selectCnt: 0 })
})

test('0A 保留字节为零，拒绝缺位、非法及相同 UID', () => {
  const demo = makeDemo(1)
  const data = frame(demo, '0A')
  assert.equal(data.length, 25)
  assert.equal(data.subarray(0,-2).toString('hex'), 'a50a0013000100011f000c12001f000d12000000000000')
  for (const value of ['1', '1F000C1Z', '1f000c12']) {
    demo.single.target = value
    assert.ok(previewFrame(demo, '0A').error)
  }
})

test('A0 位掩码、分组及三元组大端排列，组数 1 到 39', () => {
  const demo = makeDemo(1)
  demo.flags = [true, false, true]
  const data = frame(demo, 'A0')
  assert.equal(data.length, 38)
  assert.equal(data.readUInt16BE(2), data.length - 6)
  assert.equal(data.subarray(8, -2).toString('hex'), '050200001f000c121f000c151f000d151f000c161f000c191f000d19')
  for (const n of [0, 1, 39, 40]) {
    demo.groups = Array.from({ length: n }, (_,i) => ({ start: hex(i*4), end: hex(i*4+3), target: hex(i+257) }))
    const preview = previewFrame(demo, 'A0')
    if (!n || n === 40) assert.ok(preview.error)
    else assert.equal(preview.size, 14 + n * 12)
  }
})
