import test from 'node:test'
import assert from 'node:assert/strict'
import { createDefaultMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { createBoard, signTargets, starterTemplates } from '../src/components/signs/signModel.js'
import { blankDesign, readFile, designFile, projectFile } from '../src/twin/designDocument.js'
import { current, dirty, speed, payloads, snapshot, openDocument, closeDocument, saveDocument, designFilename } from '../src/twin/editorSession.js'
import { editLines, editHistory, editMap, editSigns } from '../src/components/map-editor/mapDocumentStore.js'

function legacyMap() {
  const map = createDefaultMap()
  const signs = { templates: starterTemplates(), boards: [] }
  signs.boards.push(createBoard(signs, signTargets(map)[0], 'car'))
  return serializeMap(map, { signs })
}
const record = (document = blankDesign()) => ({ id: 'source', projectId: 'site', name: '设计一', version: 2, revision: 2, document })

test('旧地图导入为独立单线方案，保留工位、地图和车辆信息牌', () => {
  const map = legacyMap()
  const file = readFile(JSON.stringify(map), 'rgv-design', '旧闭环.map.json')
  assert.equal(file.name, '旧闭环')
  assert.equal(file.document.map.version, 2)
  assert.deepEqual(file.document.map.signs, map.signs)
  assert.deepEqual(file.document.map.modules.map(({lineId, ...m}) => m), map.modules)
  assert.equal(file.document.map.lines.length, 1)
  assert.equal(file.document.speed, 420)
  assert.deepEqual(readFile(JSON.stringify(file), 'rgv-design'), file)
})

test('项目文件不沿用数据库标识，复制后的信息牌和通讯绑定深度隔离', () => {
  const original = record({ map: legacyMap(), payloads: { selected: { 'RGV-01': 'xyz' }, bindings: {
    'RGV-01/xyz': { source: { kind: 'plc', deviceId: 'plc-1' }, fields: { x: { variable: '轴X' } } }
  } }, speed: 305 })
  const file = projectFile({ id: 'old', name: '厂房', designs: [original] })
  const imported = readFile(JSON.stringify(file), 'rgv-project')
  assert.deepEqual(file, imported)
  assert.equal(file.id, undefined)
  const [d] = file.designs
  assert.equal(d.id, undefined)
  assert.equal(d.revision, undefined)
  d.document.payloads.bindings['RGV-01/xyz'].fields.x.variable = '轴Y'
  d.document.map.signs.boards[0].target = 'vehicle:RGV-02'
  assert.equal(original.document.payloads.bindings['RGV-01/xyz'].fields.x.variable, '轴X')
  assert.equal(original.document.map.signs.boards[0].target, 'vehicle:RGV-01')
})

test('拒绝错误类型、未知版本、无效地图和损坏的负载绑定', () => {
  const file = designFile(record())
  assert.throws(() => readFile(JSON.stringify(file), 'rgv-project'))
  assert.throws(() => readFile(JSON.stringify({ ...file, format: 2 }), 'rgv-design'))
  assert.throws(() => readFile('bad', 'rgv-project'))
  for (const bad of [{ map: {} }, { speed: -1 }, { payloads: { bindings: { x: {} } } }]) {
    assert.throws(() => designFile(record({ ...blankDesign(), ...bad })))
  }
})

test('切换方案之前校验，取消切换保留原草稿，确认后重置所有文档和撤销记录', t => {
  t.after(() => { closeDocument(); delete globalThis.window })
  openDocument(record({ ...blankDesign(), map: legacyMap() }))
  editHistory.value.past.push({})
  editLines.value[0].name = '待保存修改'
  speed.value = 201
  payloads.value = { selected: { 'RGV-01': 'three_axis' } }
  assert.ok(dirty.value)
  globalThis.window = { confirm: () => false }
  assert.throws(() => openDocument(record({})))
  assert.equal(openDocument(record()), false)
  assert.equal(editLines.value[0].name, '待保存修改')
  assert.equal(snapshot().map.signs.boards.length, 1)
  globalThis.window.confirm = () => true
  assert.ok(openDocument({ ...record(), id: 'other' }))
  assert.equal(current.value.id, 'other')
  assert.equal(editMap.value.length + editSigns.value.boards.length + editHistory.value.past.length, 0)
  assert.equal(speed.value, 420)
  assert.deepEqual(payloads.value, {})
  assert.equal(dirty.value, false)
})

test('下载名区分已保存、当前草稿和旧版本草稿，文件内原有名称不变', () => {
  const data = { ...record(), projectName: '东厂/一期', name: '主线' }
  assert.equal(designFilename(data, false), '东厂_一期_主线_已保存-V2.design.json')
  assert.equal(designFilename(data, true), '东厂_一期_主线_草稿-基于V2.design.json')
  assert.equal(designFilename({ ...data, version: 1 }, true), '东厂_一期_主线_草稿-基于V1.design.json')
  assert.equal(designFilename({ name: '临时地图' }, true), '临时地图_草稿.design.json')
  assert.equal(designFile(data).name, '主线')
})

test('保存冲突保留本地草稿，保存后导出只含已发送内容，发送后新增修改仍应标记未保存', async t => {
  t.after(closeDocument)
  openDocument(record())
  speed.value = 240
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: '冲突' }, { status: 409 }))
  await assert.rejects(saveDocument(), /冲突/)
  assert.equal(current.value.revision, 2)
  assert.ok(dirty.value)
  mock.mock.mockImplementation(async (url, request) => {
    assert.equal(url, '/api/twin/designs/source')
    assert.equal(JSON.parse(request.body).document.speed, 240)
    return Response.json({ id: 'source', revision: 3, name: '设计一', projectId: 'site' })
  })
  const saving = saveDocument()
  speed.value = 245
  const saved = await saving
  assert.equal(saved.document.speed, 240)
  assert.equal(saved.version, 3)
  assert.equal(current.value.revision, 3)
  assert.ok(dirty.value)
  speed.value = 240
  assert.equal(dirty.value, false)
})
