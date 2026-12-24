import test from 'node:test'
import assert from 'node:assert/strict'
import { createDefaultMap, mapMarkerPaths, parseMap, serializeMap, validateMapMarkers } from '../src/components/track-models/trackRegistry.js'
import { ATTACHMENT_ANCHORS, attachmentWorldPoint, projectAttachmentOffset } from '../src/components/map-editor/mapEditorAttachments.js'
import { guideSegments } from '../src/components/map-editor/attachmentStage.js'
import { pathSegments } from '../src/components/track-models/trackAttachmentPlacement.js'

const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be near ${expected}`)

test('二维码与 RFID 共用腹板安装导引，左右侧与转弯路径均一致', () => {
  const path = pathSegments({ points: [{ x: 0, z: 0 }, { x: 0, z: 100 }, { x: 60, z: 160 }] })
  for (const side of ['left', 'right']) {
    const rfid = guideSegments(path, 'rfid', { anchor: 'rail-web', side })
    const qr = guideSegments(path, 'qrcode', { anchor: 'rail-web', side })
    assert.deepEqual(qr, rfid)
  }
})

test('RFID、二维码、Mark、传感器使用工字轨安装基线并保留在地图 JSON 中', () => {
  const instance = { id: 'rail', moduleId: 'straight', x: 20, z: 30, rot: Math.PI / 2, params: { length: 1000 }, markers: {
    rfid: [{ id: 'R1', pathId: 'through', offset: 120, anchor: ATTACHMENT_ANCHORS.rfid, label: '读卡' }],
    qrcode: [{ id: 'QR1', pathId: 'through', offset: 180, anchor: ATTACHMENT_ANCHORS.qrcode, side: 'right', label: '视觉定位' }],
    mark: [{ id: 'M1', pathId: 'through', offset: 240, anchor: ATTACHMENT_ANCHORS.mark, label: '' }],
    photoelectric: [{ id: 'S1', pathId: 'through', offset: 360, anchor: ATTACHMENT_ANCHORS.photoelectric, side: 'left', label: '' }]
  } }
  const map = [instance]
  const parsed = parseMap(serializeMap(map))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances[0].markers, instance.markers)
  assert.deepEqual(Object.fromEntries(Object.entries(instance.markers).map(([kind, list]) => [kind, list[0].anchor])), ATTACHMENT_ANCHORS)
})

test('附件沿旋转轨道的位置可双向投影，offset 精确来自路径中心线', () => {
  const rail = { id: 'rail', moduleId: 'straight', x: 80, z: -20, rot: Math.PI / 2, params: { length: 1000 } }
  const marker = { pathId: 'through', offset: 125 }
  const point = attachmentWorldPoint(rail, marker, 58)
  assert.ok(Number.isFinite(point.x) && Number.isFinite(point.z))
  const projected = projectAttachmentOffset(rail, 'through', { x: point.x, z: point.z }, 58)
  near(projected.offset, 125)
  near(projected.distance, 0)
})

test('平移轨道附件投影保持路径累计里程', () => {
  const rail = { id: 'rail', moduleId: 'end-transfer', x: 0, z: 0, rot: 0, params: { length: 470 } }
  const paths = mapMarkerPaths(rail)
  if (!paths.length) return
  const point = attachmentWorldPoint(rail, { pathId: paths[0].id, offset: paths[0].lengthMm / 2 })
  const projected = projectAttachmentOffset(rail, paths[0].id, point)
  near(projected.offset, paths[0].lengthMm / 2)
})

test('未知或错配安装基线会被拒绝', () => {
  const rail = createDefaultMap()[0]
  const base = { rfid: [{ id: 'R1', pathId: 'through', offset: 1, label: '' }] }
  assert.match(validateMapMarkers(rail, { ...base, rfid: [{ ...base.rfid[0], anchor: 'rail-top' }] }).error, /anchor/)
  assert.equal(validateMapMarkers(rail, { ...base, rfid: [{ ...base.rfid[0], anchor: 'rail-web' }] }).error, null)
  assert.match(validateMapMarkers(rail, { qrcode: [{ ...base.rfid[0], anchor: 'rail-top' }] }).error, /anchor/)
  assert.equal(validateMapMarkers(rail, { qrcode: [{ ...base.rfid[0], anchor: 'rail-web', side: 'left' }] }).error, null)
})
