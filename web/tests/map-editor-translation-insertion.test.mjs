import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPortIndex,
  localToWorld,
  parseMap,
  serializeMap,
  stationWorld,
  validateMapMarkers,
  worldPorts
} from '../src/components/track-models/trackRegistry.js'
import { planTranslationInsertion } from '../src/components/map-editor/mapEditorInsertion.js'

const params = { pitch: 972.2, length: 860, opening: 600 }

function straight(id, x = 0, z = 0, rot = 0, length = 1600, extra = {}) {
  return {
    id,
    moduleId: 'straight',
    name: '直轨 ' + id,
    params: { length, slopeDeg: 0 },
    x,
    y: 0,
    z,
    rot,
    station: null,
    ...extra
  }
}

function pointOn(instance, z = 0, x = 0) {
  return localToWorld(instance, { x, y: 0, z })
}

function near(actual, expected, message = '') {
  assert.ok(Math.abs(actual - expected) < 1e-6, message + ': ' + actual + ' != ' + expected)
}

test('在直轨中段插入平移切轨，保留原线两端连接并让 B 线端口空闲', () => {
  const before = straight('m1', 0, -1400, 0, 1200)
  const sourceStraight = straight('m2', 0, 0, 0, 1600)
  const after = straight('m3', 0, 1400, 0, 1200)
  const source = [before, sourceStraight, after]
  const snapshot = structuredClone(source)
  const oldLinks = buildPortIndex(source).links

  const result = planTranslationInsertion(source, 'm2', pointOn(sourceStraight), params)

  assert.equal(result.ok, true, result.message)
  assert.deepEqual(source, snapshot)
  assert.equal(result.prefix.params.length, 370)
  assert.equal(result.suffix.params.length, 370)
  assert.equal(result.transfer.moduleId, 'translation')
  const newLinks = buildPortIndex(result.instances).links
  assert.equal(newLinks.get('m1:out'), 'm2:in')
  assert.equal(newLinks.get(result.prefix.id + ':out'), result.transfer.id + ':a-rear')
  assert.equal(newLinks.get(result.transfer.id + ':a-front'), result.suffix.id + ':in')
  assert.equal(newLinks.get(result.suffix.id + ':out'), 'm3:in')
  assert.equal(newLinks.has(result.transfer.id + ':b-rear'), false)
  assert.equal(newLinks.has(result.transfer.id + ':b-front'), false)
  assert.equal(oldLinks.get('m2:in'), 'm1:out')
  assert.equal(oldLinks.get('m2:out'), 'm3:in')

  const transferPorts = worldPorts(result.transfer)
  const aRear = transferPorts.find((port) => port.id === 'a-rear')
  near(aRear.world.x, 0)
  near(aRear.world.z, -430)
  const roundTrip = parseMap(serializeMap(result.instances))
  assert.equal(roundTrip.error, null)
  assert.equal(buildPortIndex(roundTrip.instances).links.get(result.transfer.id + ':a-rear'), result.prefix.id + ':out')
})

test('斜向放置时保留工位、T 接点及各类附件的世界位置', () => {
  const sourceStraight = straight('m1', 840, -320, 0.63, 1800, {
    station: { key: 'P', offset: -700 },
    taps: [
      { portId: 'tap-1', z: -650, side: 1 },
      { portId: 'tap-2', z: 650, side: -1 }
    ],
    markers: {
      rfid: [{ id: 'RF-BEFORE', pathId: 'through', offset: 200, label: '入口' }],
      qrcode: [{ id: 'QR-MIDDLE', pathId: 'through', offset: 900, label: '中段' }],
      mark: [{ id: 'MK-AFTER', pathId: 'through', offset: 1600, label: '出口' }],
      photoelectric: [{ id: 'PE-MIDDLE', pathId: 'through', offset: 1000, label: '检测' }]
    }
  })
  const source = [sourceStraight]
  const oldStation = stationWorld(sourceStraight)
  const oldTapWorld = new Map(worldPorts(sourceStraight).filter((port) => port.tap).map((port) => [port.id, port.world]))

  const result = planTranslationInsertion(source, 'm1', pointOn(sourceStraight), params)

  assert.equal(result.ok, true, result.message)
  assert.equal(result.prefix.station.key, 'P')
  near(stationWorld(result.prefix).world.x, oldStation.world.x)
  near(stationWorld(result.prefix).world.z, oldStation.world.z)
  assert.deepEqual(result.prefix.taps, [{ portId: 'tap-1', z: 15, side: 1 }])
  assert.deepEqual(result.suffix.taps, [{ portId: 'tap-2', z: -15, side: -1 }])
  near(worldPorts(result.prefix).find((port) => port.id === 'tap-1').world.x, oldTapWorld.get('tap-1').x)
  near(worldPorts(result.suffix).find((port) => port.id === 'tap-2').world.z, oldTapWorld.get('tap-2').z)

  assert.equal(result.prefix.markers.rfid[0].offset, 200)
  assert.equal(result.transfer.markers.qrcode[0].pathId, 'a-through')
  assert.equal(result.transfer.markers.qrcode[0].offset, 430)
  assert.equal(result.transfer.markers.photoelectric[0].offset, 530)
  assert.equal(result.suffix.markers.mark[0].offset, 270)
  for (const piece of result.pieces) assert.equal(validateMapMarkers(piece).error, null)
})

test('拒绝短段、坡道、切轨范围内工位或 T 接点，并保持输入地图原样', () => {
  const short = straight('m1', 0, 0, 0, 1200)
  const shortMap = [short]
  const snapshot = structuredClone(shortMap)
  const tooShort = planTranslationInsertion(shortMap, 'm1', pointOn(short), params)
  assert.equal(tooShort.code, 'split-too-short')
  assert.deepEqual(shortMap, snapshot)

  const atEnd = planTranslationInsertion(shortMap, 'm1', pointOn(short, -170), params)
  assert.equal(atEnd.ok, true, atEnd.message)
  assert.equal(atEnd.prefix, null)
  assert.equal(atEnd.suffix.params.length, 340)

  assert.equal(planTranslationInsertion(shortMap, 'm1', pointOn(short), { ...params, length: 1300 }).code, 'switch-too-long')
  assert.equal(planTranslationInsertion([straight('m1', 0, 0, 0, 1600, { station: { key: 'A', offset: 0 } })], 'm1', pointOn(straight('tmp', 0, 0, 0, 1600)), params).code, 'station-in-switch')
  assert.equal(planTranslationInsertion([straight('m1', 0, 0, 0, 1600, { taps: [{ portId: 'tap-1', z: 0, side: 1 }] })], 'm1', pointOn(straight('tmp', 0, 0, 0, 1600)), params).code, 'tap-in-switch')
  assert.equal(planTranslationInsertion([straight('m1', 0, 0, 0, 1600, { params: { length: 1600, slopeDeg: 3 } })], 'm1', pointOn(straight('tmp', 0, 0, 0, 1600)), params).code, 'sloped-straight')
})

test('B 线两端若会意外接上现有轨道，则整次插入拒绝', () => {
  const main = straight('m1', 0, 0, 0, 1600)
  const branchBefore = straight('m2', params.pitch, -1030, 0, 1200)
  const branchAfter = straight('m3', params.pitch, 1030, 0, 1200)
  const source = [main, branchBefore, branchAfter]
  const snapshot = structuredClone(source)

  const result = planTranslationInsertion(source, 'm1', pointOn(main), params)

  assert.equal(result.code, 'connection-conflict')
  assert.deepEqual(source, snapshot)
})
