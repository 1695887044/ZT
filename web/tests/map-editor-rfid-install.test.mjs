import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Mesh, PlaneGeometry, Vector2 } from 'three'
import { BATCH_LIMIT, planRfidBatch, moveTogether, travelRange } from '../src/components/map-editor/rfidInstallation.js'
import { layoutRfidLabels } from '../src/components/map-editor/rfidLabelLayout.js'
import { groupRfidGlyphs, pickAttachmentGlyph } from '../src/components/map-editor/mapEditorAttachments.js'
import { createTrackInstance, mapMarkerPaths, parseMap, serializeMap, validateMapMarkers } from '../src/components/track-models/trackRegistry.js'
import { attachmentPaths } from '../src/components/track-models/trackAttachmentPlacement.js'
import { batchGuide, guideSegments, projectGuide } from '../src/components/map-editor/attachmentStage.js'
import { PIN_RACK_PLATE } from '../src/components/track-models/railPlates.js'

const track = { id: 'S1', moduleId: 'straight', params: { length: 1200 }, x: 0, z: 0, rot: 0 }
const paths = mapMarkerPaths(track)
const plan = (overrides = {}, rows = []) => planRfidBatch(paths, rows, {
  mode: 'auto', first: '2C000109', rule: 'hex', count: 3, pathId: paths[0].id,
  startOffset: 10.5, spacing: 100.25, side: 'right', ...overrides
})
const ids = options => plan(options).rows.map(row => row.id)

test('二维按屏幕距离选卡，32 张重叠时合并且保留最近项，放大后恢复单选', () => {
  const { rows } = plan({ first: '00000001', count: 32, spacing: 35, startOffset: 30 })
  const project = scale => rows.map(marker => ({ marker, key: marker.id, instanceId: 'S1', kind: 'rfid', x: 300, z: marker.offset * scale }))
  const cards = project(0.06), groups = groupRfidGlyphs(cards.slice().reverse())
  assert.equal(groups.groups.length, 1)
  for (const card of cards) {
    const picked = pickAttachmentGlyph(cards, groups, cards.at(-1), card.x, card.z)
    assert.equal(picked.nearest, card)
    assert.deepEqual(picked.choices, cards)
  }
  const separate = project(0.6), zoomed = groupRfidGlyphs(separate)
  assert.equal(zoomed.groups.length, 0)
  assert.deepEqual(pickAttachmentGlyph(separate, zoomed, separate[15], 300, 333).choices, [separate[15]])
  const crossed = [cards[0], { ...cards[1], instanceId: 'S2', z: cards[0].z }]
  assert.deepEqual(pickAttachmentGlyph(crossed, groupRfidGlyphs(crossed), crossed[0], 300, cards[0].z).choices, crossed)
})

test('两种规则从同一张卡起算，保留前导零、前缀和长整数精度', () => {
  assert.deepEqual(ids(), ['2C000109', '2C00010A', '2C00010B'])
  assert.deepEqual(ids({ rule: 'decimal' }), ['2C000109', '2C000110', '2C000111'])
  assert.deepEqual(ids({ first: '0x00ff' }), ['0x00ff', '0x0100', '0x0101'])
  assert.deepEqual(ids({ first: '001FFFFFFFFFFFFFFF' }), ['001FFFFFFFFFFFFFFF', '002000000000000000', '002000000000000001'])
  assert.equal(ids({ first: '车-009007199254740993', rule: 'decimal' })[1], '车-009007199254740994')
  assert.equal(ids({ first: '2C000104', count: 1 })[0], '2C000104')
})

test('按张数逐张配置，草稿任意种类的重号都拒绝，校验不改草稿', () => {
  const draft = [{ kind: 'mark', marker: { id: 'M01', offset: 10 } }]
  const before = structuredClone(draft)
  const custom = customIds => plan({ mode: 'custom', customIds }, draft)
  assert.match(custom(['X', 'Y']).error, /第 3 张/)
  assert.match(custom(['X', ' Y ', 'Y']).error, /重复/)
  assert.match(custom(['X', 'M01', 'Z']).error, /重复/)
  assert.equal(custom(['X', 'Y', 'Z', 'M01']).error, '')
  assert.deepEqual(draft, before)
})

test('TXT、CSV、JSON 都按统一的侧别、路径与间距布置，备注、编号与安装面可保存', () => {
  for (const source of ['0001,0002 0003', 'id,offset,label\n0001,9,A\n0002,18,B\n0003,27,C', '{"rfid":[{"id":"0001","pathId":"old"},"0002","0003"]}']) {
    const { error, rows } = plan({ mode: 'import', source })
    assert.equal(error, '')
    assert.deepEqual(rows.map(m => m.offset), [10.5, 110.75, 211])
    assert.deepEqual(rows.map(m => m.id), ['0001', '0002', '0003'])
    assert.ok(rows.every(m => m.anchor === 'rail-web' && m.side === 'right' && m.pathId === 'through'))
    if (source.includes('label')) assert.equal(rows[1].label, 'B')
    const { markers } = validateMapMarkers(track, { rfid: rows })
    assert.deepEqual(parseMap(serializeMap([{ ...track, markers }])).instances[0].markers.rfid, rows)
  }
})

test('非法张数、规则、起点、间距、编号和越界全部阻止加入，恰好在终点有效', () => {
  for (const options of [{ count: '' }, { count: 0 }, { count: 1.5 }, { count: BATCH_LIMIT + 1 },
    { startOffset: -1 }, { spacing: '' }, { spacing: 0 }, { spacing: 1e-8 }, { spacing: Infinity },
    { startOffset: 1000, spacing: 100.1 }, { first: 'X099' }, { first: 'ABC', rule: 'decimal' },
    { side: 'top' }, { pathId: 'bad' }, { first: 'F'.repeat(80) }, { mode: 'import', source: '[123456789012345678901234]' }]) {
    assert.ok(plan(options).error, JSON.stringify(options))
  }
  const end = plan({ startOffset: 1199.8, spacing: 0.1 })
  assert.equal(end.error, '')
  assert.equal(end.rows.at(-1).offset, 1200)
})

test('超长时按当前起点、板型边界和整批跨度反馈可用张数，不改变预览', () => {
  const over = plan({ count: 8, spacing: 200, startOffset: 0 })
  assert.match(over.error, /总跨度 1400 mm，超出安装范围 200 mm。.*最多 7 张/)
  assert.equal(over.rows.at(-1).offset, 1400)
  assert.match(plan({ count: 8, spacing: 200, startOffset: 1 }).error, /最多 6 张/)
  assert.match(plan({ count: 5, spacing: 0.1, startOffset: 1199.7 }).error, /最多 4 张/)
  assert.equal(plan({ count: 7, spacing: 200, startOffset: 0 }).error, '')
  assert.deepEqual(plan({ count: 8, spacing: 120, startOffset: 0 }).startRange, { min: 0, max: 360 })
})

test('起点范围扣除整批跨度，允许单张、末张恰好贴边，拒绝整批过长和齿条贴片重叠', () => {
  assert.deepEqual(plan({ count: 1 }).startRange, { min: 0, max: 1200 })
  assert.deepEqual(plan().startRange, { min: 0, max: 999.5 })
  assert.deepEqual(plan({ mode: 'import', source: 'R1 R2', spacing: 15.1111116 }).startRange, { min: 0, max: 1184.888888 })
  assert.equal(plan({ count: 13 }).startRange, null)
  const rack = spacing => planRfidBatch([{ id: 'through', lengthMm: 480 }], [], {
    mode: 'custom', customIds: ['R1','R2','R3'], count: 3, pathId: 'through', startOffset: 34, side: 'left', spacing
  }, PIN_RACK_PLATE)
  assert.deepEqual(rack(100).startRange, { min: 34, max: 246 })
  assert.match(rack(67.99).error, /重叠/)
  assert.match(rack(206.1).error, /超出安装范围 0.2 mm。.*最多 2 张/)
  const exact = rack(206)
  assert.deepEqual(exact.startRange, { min: 34, max: 34 })
  const path = attachmentPaths(createTrackInstance({ ...track, plateId: 'pin-rack', params: { length: 480 } })).get('through')
  const guides = guideSegments(path, 'rfid', exact.rows[0], PIN_RACK_PLATE)
  const screen = p => new Vector2(p.z * 180, p.x * 180)
  const pick = pixel => batchGuide(guides, screen, exact.startRange, exact.rows, pixel)
  assert.equal(pick(screen(guides[0].a)).start, 34)
  assert.equal(pick(screen(guides[0].b)).start, null)
})

test('弯轨两侧按实体里程截取选点带，预览随起点等距移动，拒绝远离范围的点击', () => {
  const screen = p => new Vector2(p.x * 180, p.z * 180)
  for (const moduleId of ['curve-left', 'curve-right']) for (const side of ['left', 'right']) {
    const instance = { ...track, moduleId, params: {} }
    const paths = mapMarkerPaths(instance)
    const path = attachmentPaths(createTrackInstance(instance)).get('through')
    const { rows, startRange } = planRfidBatch(paths, [], { mode:'auto', rule:'hex', first:'2C000104', count:4,
      startOffset:0, spacing:100.5, pathId:'through', side })
    const segments = guideSegments(path, 'rfid', rows[0])
    const pick = pixel => batchGuide(segments, screen, startRange, rows, pixel)
    const { line } = pick(null)
    assert.ok(line.length > 2)
    assert.equal(pick(line[0]).start, 0)
    assert.equal(pick(line.at(-1)).start, startRange.max)
    assert.equal(pick(screen(segments.at(-1).b)).start, null)
    const hit = pick(line[Math.floor(line.length / 2)])
    assert.ok(hit.start > 0 && hit.start < startRange.max)
    assert.equal(hit.points.length, 4)
    hit.points.forEach((p, i) => assert.ok(Math.abs(projectGuide(segments, screen, p).offset - hit.start - i * 100.5) < 1e-6))
    assert.deepEqual(rows.map(r => r.offset), [0, 100.5, 201, 301.5])
  }
})

test('不同路径的非连续多选共用最紧的边界，反向移动无累计漂移', () => {
  const paths = [{ id: 'a', lengthMm: 1200 }, { id: 'b', lengthMm: 400 }]
  const rows = plan().rows.map((marker, i) => ({ marker: { ...marker, pathId: i === 2 ? 'b' : 'a' } }))
  const group = [rows[0], rows[2]]
  assert.deepEqual(travelRange(group, paths), { min: -10.5, max: 189 })
  assert.equal(moveTogether(group, paths, 9000), 189)
  assert.deepEqual(rows.map(r => r.marker.offset), [199.5, 110.75, 400])
  assert.equal(moveTogether(group, paths, -9000), -199.5)
  assert.equal(moveTogether(group, paths, NaN), 0)
  for (let i = 0; i < 100; i++) moveTogether(group, paths, 0.105)
  assert.deepEqual(rows.map(r => r.marker.offset), [10.5, 110.75, 211])
})

test('画布编号跟随投影、避开端点，密集时优先显示活动卡，视口外不显示', () => {
  const camera = new OrthographicCamera(-5, 5, 3, -3, 0.01, 100)
  camera.position.z = 8
  camera.updateMatrixWorld()
  const targets = Array.from({ length: 40 }, (_, i) => {
    const mesh = new Mesh(new PlaneGeometry(0.3, 0.2))
    mesh.position.x = i === 39 ? 8 : 0
    mesh.updateMatrixWorld()
    return { key: i, id: '2C0001' + i, mesh, active: i === 38, selected: i === 38 }
  })
  const { labels, hidden } = layoutRfidLabels(targets, camera, 1000, 600, 60, 75, [{ x: 500, y: 300 }])
  assert.ok(hidden > 0 && labels.length + hidden === 39)
  assert.equal(labels[0].key, 38)
  assert.ok(labels.every(l => l.x === 500 && (l.t + 28 < 352 || l.t > 368)))
  assert.ok(labels.every((l,i) => labels.slice(0,i).every(r => Math.abs(l.t - r.t) > 28)))
  camera.position.x = 1
  camera.updateMatrixWorld()
  assert.equal(layoutRfidLabels(targets, camera, 1000, 600, 60, 75).labels[0].x, 400)
})
