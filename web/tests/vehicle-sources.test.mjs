import test from 'node:test'
import assert from 'node:assert/strict'
import { bindVehicle, editVehicle, lineVehicles, newLine, normalizeLines } from '../src/components/track-models/lineConfig.js'
import { parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { blankDesign, normalizeDocument, designFile, projectFile, readFile } from '../src/twin/designDocument.js'
import { createWebVisuExport } from '../src/codesys/exportModel.js'
import { sourceKey, sourceLabel, sourceNotice, sourceReadings } from '../src/twin/vehicleSource.js'

const source = { deviceKey: 'Device-A' }
const state = { ...source, online: true, quality: 'good', modelId: 'rgv-dual', reviewStatus: 'confirmed',
  speed: 0, currentRfid: '001', warnings: ['待机'], errors: ['异常'] }
test('区分型号不一致、未确认、缺失和过期，不改工程型号', () => {
  assert.equal(sourceKey(source.deviceKey), 'device-a')
  assert.match(sourceLabel(state), /Device-A.*双头 RGV.*在线/)
  assert.equal(sourceNotice('rgv-dual', state), '')
  assert.match(sourceNotice('rgv-single-head', { ...state, quality: 'stale' }), /不一致.*已过期/)
  assert.match(sourceNotice('rgv-dual', { ...state, modelId: null }), /待确认/)
  assert.match(sourceNotice('rgv-dual'), /保留来源/)
})
test('零速度和前导零可见，冲突、离线、过期和停用均隐藏读数', () => {
  assert.match(sourceReadings(state), /RFID 001.*速度 0.*待机.*异常/)
  for (const change of [{ online: false }, { quality: 'offline' }, { quality: 'stale' },
    { identityConflict: true }, { reviewStatus: 'retired' }]) assert.equal(sourceReadings({ ...state, ...change }), '')
  assert.match(sourceNotice('rgv-dual', { ...state, identityConflict: true }), /身份冲突/)
})
test('单车和多车的来源独立，经地图、方案、项目往返只保存设备键', () => {
  const first = newLine()
  first.vehicle.liveSource = source
  const second = newLine([first])
  second.vehicles = [second.vehicle, bindVehicle('RGV-03', 'rgv-single-head', { deviceKey: 'Device-B' })]
  delete second.vehicle
  const lines = [first, second]
  const map = serializeMap([], { lines })
  const copied = parseMap(JSON.parse(JSON.stringify(map)))
  assert.deepEqual(copied.lines, lines)
  const record = { name: '现场来源', document: { ...blankDesign(), map } }
  const design = readFile(JSON.stringify(designFile(record)), 'rgv-design')
  const project = readFile(JSON.stringify(projectFile({ name: '试验', designs: [design] })), 'rgv-project')
  assert.deepEqual(project.designs[0].document.map.lines, lines)
  assert.deepEqual(normalizeDocument(record.document).map.lines.flatMap(lineVehicles).map(c => c.liveSource?.deviceKey),
    ['Device-A', undefined, 'Device-B'])
  assert.doesNotMatch(JSON.stringify(createWebVisuExport(record)), /liveSource|Device-A|Device-B/)
  assert.equal(record.document.map.lines[0].vehicle.liveSource.deviceKey, 'Device-A')
})
test('单改来源、更换型号、解除关联都不会改写原始车辆，旧地图不补写型号', () => {
  const car = { id: 'A', driveType: 'friction' }
  const bound = editVehicle(car, { id: 'A', partId: 'rgv-dual', liveSource: source }, 'friction')
  assert.deepEqual(bound, { ...car, liveSource: source })
  assert.deepEqual(editVehicle(bound, { id: 'A', partId: 'rgv-dual' }, 'friction'), car)
  assert.deepEqual(editVehicle(bound, { ...bound, partId: 'rgv-single-head' }, 'friction'),
    bindVehicle('A', 'rgv-single-head', source))
  assert.deepEqual(normalizeLines([{ ...newLine(), vehicle: bound }])[0].vehicle, bound)
  assert.deepEqual(car, { id: 'A', driveType: 'friction' })
})
test('拒绝空来源、伪造控制和跨项目字段', () => {
  for (const liveSource of [null, {}, [], '1', { deviceKey: 2 }, { deviceKey: ' ' }, { deviceKey: 'a'.repeat(257) },
    { deviceKey: 'a\nb' }, { ...source, ip: '127.0.0.1' }, { ...source, project: 'other' }, { ...source, command: 'start' }]) {
    const doc = blankDesign()
    doc.map.lines[0].vehicle.liveSource = liveSource
    assert.throws(() => normalizeDocument(doc), /现场来源/)
  }
})
