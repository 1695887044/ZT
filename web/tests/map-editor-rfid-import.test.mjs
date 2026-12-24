import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseRfidBatch, prepareRfidBatchImport } from '../src/components/map-editor/mapEditorRfidImport.js'
import { mapMarkerPaths, parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { createMapHistory, pushMapHistory, undoMapHistory } from '../src/components/map-editor/mapEditorHistory.js'

const track = (markers) => ({ id: 'm1', moduleId: 'straight', name: '入库线', params: { length: 1200 }, x: 0, y: 0, z: 0, rot: 0, station: null, ...(markers ? { markers } : {}) })
const blankKinds = () => ({ rfid: [], qrcode: [], mark: [], photoelectric: [] })

test('批量预览按线路检查其他轨段的 RFID，同线冲突整批阻止，跨线同号和其他附件保留原规则', () => {
  const first = { ...track({ rfid:[{id:'2C00010D', offset:100}] }), lineId:'A' }
  const second = { ...track(), id:'m2', lineId:'A' }
  const lineItems = [first, second]
  const result = prepareRfidBatchImport(second, 'NEW,2C00010D', { lineItems })
  assert.equal(result.ok, false)
  assert.match(result.error, /RFID.*2C00010D.*重复/)
  assert.equal(second.markers, undefined)
  assert.equal(prepareRfidBatchImport({ ...second, lineId:'B' }, '2C00010D', { lineItems }).ok, true)
  assert.equal(prepareRfidBatchImport(second, '2C00010D', { kind:'qrcode', lineItems }).ok, true)
})

test('二维码复用定位贴批量导入，支持独立 JSON、CSV 编号与撤销，并保留 RFID', () => {
  const source = track({ ...blankKinds(), rfid: [{ id: 'RF-01', pathId: 'through', offset: 10, label: '' }] })
  const before = structuredClone(source)
  const result = prepareRfidBatchImport(source, '{"qrcode":["00001","定位-02"]}', { kind: 'qrcode', startOffset: 100, spacing: 50 })
  assert.equal(result.ok, true, result.error)
  assert.deepEqual(result.markers.qrcode.map(({ id, offset }) => [id, offset]), [['00001', 100], ['定位-02', 150]])
  assert.deepEqual(result.markers.rfid, source.markers.rfid)
  assert.deepEqual(source, before)
  const csv = prepareRfidBatchImport(source, ['qrcode,offset', '00002,55'].join(String.fromCharCode(10)), { kind: 'qrcode' })
  assert.equal(csv.ok, true, csv.error)
  assert.equal(csv.markers.qrcode[0].offset, 55)
  const imported = { ...source, markers: result.markers }
  const history = pushMapHistory(createMapHistory(), [source], '导入二维码')
  assert.deepEqual(undoMapHistory(history, [imported]).snapshot, [source])
  const parsed = parseMap(serializeMap([imported]))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances[0].markers.qrcode, result.markers.qrcode)
  assert.equal(prepareRfidBatchImport(source, 'RF-01', { kind: 'qrcode' }).ok, false, '与已有 RFID 编号冲突须拒绝')
  assert.match(prepareRfidBatchImport(source, '', { kind: 'qrcode' }).error, /二维码/)
})

test('RFID 编号串支持中英文分隔和换行，保留前导零、长整数与 HEX 原文', () => {
  const result = parseRfidBatch('\uFEFF000001, 000002；900719925474099312345\nE2000017221101441890ABCD\t0x00aB、007')
  assert.equal(result.ok, true, result.error)
  assert.equal(result.count, 6)
  assert.deepEqual(result.rows.map((row) => row.id), ['000001', '000002', '900719925474099312345', 'E2000017221101441890ABCD', '0x00aB', '007'])
  const prepared = prepareRfidBatchImport(track(), '00001,00002,00003', { pathId: 'through', startOffset: 25.5, spacing: 100.25 })
  assert.equal(prepared.ok, true, prepared.error)
  assert.deepEqual(prepared.additions.map((item) => item.offset), [25.5, 125.75, 226])
  assert.equal(prepared.generatedCount, 3)
})

test('CSV 支持单列表头、引用表头、准确里程和带逗号备注，不会误导入表头', () => {
  const single = parseRfidBatch('RFID\r\n00001\r\n00002\r\n')
  assert.equal(single.ok, true, single.error)
  assert.deepEqual(single.rows.map((row) => row.id), ['00001', '00002'])
  const quotedSingle = parseRfidBatch('"RFID"\n"001"\n"002"')
  assert.deepEqual(quotedSingle.rows.map((row) => row.id), ['001', '002'])
  const table = prepareRfidBatchImport(track(), '"id","offset","label"\n"00001",100,"入口,读卡位"\n"00002",1200,"终点"', { startOffset: 'bad', spacing: 'bad' })
  assert.equal(table.ok, true, table.error)
  assert.deepEqual(table.additions, [
    { id: '00001', pathId: 'through', offset: 100, label: '入口,读卡位' },
    { id: '00002', pathId: 'through', offset: 1200, label: '终点' }
  ])
  assert.equal(table.generatedCount, 0, '显式里程不依赖编号串的起点或间隔')
  const tabs = prepareRfidBatchImport(track(), '卡号\t里程\t路径\t备注\nA01\t12.5\tthrough\t光电前', {})
  assert.equal(tabs.ok, true, tabs.error)
  assert.equal(tabs.additions[0].offset, 12.5)
  assert.match(parseRfidBatch('id,unknown\nA,10').error, /表头/)
  assert.match(parseRfidBatch('id,offset\n,10').error, /缺少/)
  assert.match(parseRfidBatch('id,offset\nA,10,extra').error, /列数/)
})

test('无表头 CSV 引号清单支持单列与多列并保留编号原文', () => {
  const oneColumn = parseRfidBatch('"00001"\r\n"900719925474099312345"\r\n"E20000AB"')
  assert.equal(oneColumn.ok, true, oneColumn.error)
  assert.deepEqual(oneColumn.rows.map((row) => row.id), ['00001', '900719925474099312345', 'E20000AB'])
  const rows = parseRfidBatch('"00001","00002"\n"00003","900719925474099312345"')
  assert.equal(rows.ok, true, rows.error)
  assert.deepEqual(rows.rows.map((row) => row.id), ['00001', '00002', '00003', '900719925474099312345'])
  assert.equal(rows.format, 'CSV 编号清单')
})

test('CSV 拒绝闭引号后的非法字段字符', () => {
  const result = parseRfidBatch('id,offset,label\nA,2,"note"tail')
  assert.equal(result.ok, false)
  assert.match(result.error, /闭引号后/)
})

test('JSON 接受完整字符串清单与对象里程；不安全数字明确拒绝而不近似', () => {
  assert.deepEqual(parseRfidBatch('["00001","900719925474099312345","E20000aB"]').rows.map((row) => row.id), ['00001', '900719925474099312345', 'E20000aB'])
  const objects = prepareRfidBatchImport(track(), '{"rfid":[{"id":"0001","offset":0,"pathId":"through","label":"原点"},{"id":"0002","offset":1199.99}]}')
  assert.equal(objects.ok, true, objects.error)
  assert.equal(objects.additions[1].offset, 1199.99)
  assert.equal(parseRfidBatch('[123]').rows[0].id, '123')
  assert.match(parseRfidBatch('[900719925474099312345]').error, /安全.*整数/)
  assert.match(parseRfidBatch('[{"id":900719925474099312345}]').error, /引号/)
  assert.equal(parseRfidBatch('[1.5]').ok, false)
  assert.equal(parseRfidBatch('{"other":[]}').ok, false)
})

test('重复、空输入、坏里程、无效路径和越界整批拒绝，已有点位与其他种类不变', () => {
  const kinds = blankKinds()
  kinds.rfid.push({ id: 'old', pathId: 'through', offset: 20, label: '' })
  kinds.mark.push({ id: 'MARK-01', pathId: 'through', offset: 30, label: '' })
  const source = track(kinds), snapshot = structuredClone(source)
  for (const [text, options, pattern] of [
    ['', {}, /粘贴/], [',; \n', {}, /未找到/], ['new,new', {}, /重复/],
    ['new,old', {}, /已存在/], ['MARK-01', {}, /已存在/],
    ['A,B', { startOffset: 1150, spacing: 100 }, /超出路径/],
    ['A', { startOffset: 'NaN' }, /有限/], ['A', { spacing: -1 }, /不能小于/],
    ['A', { pathId: 'missing' }, /有效.*路径/],
    ['[{"id":"A","offset":""}]', {}, /有限/],
    ['[{"id":"A","offset":"   "}]', {}, /有限/],
    ['[{"id":"A","offset":3,"pathId":"missing"}]', {}, /不存在/]
  ]) {
    const result = prepareRfidBatchImport(source, text, options)
    assert.equal(result.ok, false, text)
    assert.match(result.error, pattern, text)
    assert.deepEqual(source, snapshot, '解析失败不得覆盖已有记录')
  }
})

test('批量添加使用现有点位结构，可保存重开且作为一个历史操作整批撤销', () => {
  const kinds = blankKinds()
  kinds.photoelectric.push({ id: 'PE-01', pathId: 'through', offset: 500, label: '检测' })
  const source = track(kinds)
  const result = prepareRfidBatchImport(source, '000001 000002 000003', { startOffset: 100, spacing: 200 })
  assert.equal(result.ok, true, result.error)
  const after = { ...source, markers: result.markers }
  assert.equal(source.markers.rfid.length, 0)
  assert.deepEqual(after.markers.photoelectric, kinds.photoelectric)
  const roundtrip = parseMap(serializeMap([after]))
  assert.equal(roundtrip.error, null)
  assert.deepEqual(roundtrip.instances[0].markers, after.markers)
  const history = pushMapHistory(createMapHistory(), [source], '批量导入 3 个 RFID 点位')
  const undo = undoMapHistory(history, [after])
  assert.equal(undo.changed, true)
  assert.deepEqual(undo.snapshot, [source])
})

test('带路径的批量导入支持弯轨里程，使用该路径的实际范围校验', () => {
  const curve = { ...track(), moduleId: 'curve-left', params: {} }
  const path = mapMarkerPaths(curve)[0]
  const good = prepareRfidBatchImport(curve, 'C1 C2', { pathId: path.id, startOffset: 0, spacing: path.lengthMm / 2 })
  assert.equal(good.ok, true, good.error)
  assert.ok(good.additions[1].offset > 300)
  const bad = prepareRfidBatchImport(curve, 'C1 C2', { pathId: path.id, startOffset: 0, spacing: path.lengthMm + 5 })
  assert.equal(bad.ok, false)
})

test('RFID 界面提供文件/粘贴入口，先预览再单次历史提交，大串分批展开编辑', () => {
  const source = readFileSync(new URL('../src/components/map-editor/MapMarkerFields.vue', import.meta.url), 'utf8')
  assert.match(source, /data-rfid-batch-toggle/)
  assert.match(source, /RFID 批量内容/)
  assert.match(source, /RFID 导入文件/)
  assert.match(source, /data-rfid-preview/)
  assert.match(source, /data-rfid-commit/)
  assert.match(source, /if \(!rfidPreview\.value\?\.ok\) return/)
  assert.match(source, /visibleCounts\[kind\.id\]/)
  assert.match(source, /if \(revision !== fileReadRevision\) return/)
})
