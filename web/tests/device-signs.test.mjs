import test from 'node:test'
import assert from 'node:assert/strict'
import { signTargets, createBoard, starterTemplates, emptySigns, copy, makeItem, fitItem, itemText, lampState, remaining, triggerBoards, keepTargets } from '../src/components/signs/signModel.js'
import { validateSigns } from '../src/components/signs/signDocument.js'
import { placeSign } from '../src/components/signs/signPlacement.js'
import { serializeMap, parseMap, createDefaultMap } from '../src/components/track-models/trackRegistry.js'
import { readSavedMaps, saveNamedMap, savedMapToInstances } from '../src/components/map-editor/mapEditorPersistence.js'
import { createMapHistory, pushMapHistory, undoMapHistory, redoMapHistory } from '../src/components/map-editor/mapEditorHistory.js'

const instances = createDefaultMap()
const targets = signTargets(instances)
test('信息牌 · 同名安装附件按轨道及种类独立绑定，位置编辑不丢失，删除清理引用', () => {
  const map = copy(instances.slice(0, 2))
  for (const m of map) m.markers = { photoelectric: [{ id: 'S1', pathId: 'through', offset: 100 }] }
  const sensors = signTargets(map).filter(t => t.parent)
  assert.notEqual(sensors[0].key, sensors[1].key)
  const doc = { templates: starterTemplates(), boards: [] }
  for (const s of sensors) doc.boards.push(createBoard(doc, s, 'simple'))
  map[0].markers.photoelectric[0].offset = 101
  assert.deepEqual(parseMap(serializeMap(map, { signs: doc })).signs, doc)
  delete map[0].markers
  assert.equal(keepTargets(doc, signTargets(map)).boards[0].target, sensors[1].key)
})
function config() {
  const doc = { templates: starterTemplates(), boards: [] }
  for (const t of targets.slice(0,3)) doc.boards.push(createBoard(doc, t, t.moving ? 'car' : 'track'))
  return doc
}
test('信息牌 · 轨道默认常驻，小车按实际时间倒计时，重复点击仅重置目标，关闭不影响其他牌', () => {
  const { boards } = config()
  const [car, rail, other] = boards, deadlines = new Map()
  assert.equal(remaining(car, deadlines, 1000), 0)
  assert.equal(remaining(rail, deadlines, 1000), Infinity)
  other.mode = 'timed'
  other.seconds = 60
  assert.equal(triggerBoards(boards, car.target, deadlines, 1000), true)
  triggerBoards(boards, other.target, deadlines, 1000)
  assert.equal(remaining(car, deadlines, 1001), 30)
  triggerBoards(boards, car.target, deadlines, 21000)
  assert.equal(remaining(other, deadlines, 21000), 40)
  assert.equal(remaining(car, deadlines, 50999), 1)
  assert.equal(remaining(car, deadlines, 51000), 0)
  deadlines.delete(other.id)
  assert.equal(remaining(other, deadlines, 51000), 0)
  car.enabled = false
  assert.equal(triggerBoards(boards, car.target, deadlines, 52000), false)
})
test('信息牌 · 同设备多牌、同模板多设备；删除模块仅清理对应引用', () => {
  const doc = config()
  doc.boards.push(createBoard(doc, targets[0], 'simple'))
  doc.templates[1].name = '共用'
  const checked = validateSigns(doc, targets)
  assert.deepEqual(checked, doc)
  const deadlines = new Map()
  triggerBoards(doc.boards, targets[0].key, deadlines, 5000)
  assert.equal(deadlines.size, 2)
  const trimmed = keepTargets(doc, signTargets(instances.slice(1)))
  assert.equal(trimmed.boards.length, 3)
  assert.equal(trimmed.templates.length, 3)
  assert.equal(trimmed.boards.filter(b => b.templateId === 'track').length, 1)
})
test('信息牌 · 地图 JSON 和本地存档可往返，旧图不新增空字段，不保存运行值', () => {
  const signs = config(), snapshot = copy(signs)
  signs.boards[0].deadlines = 123
  signs.templates[0].items[0].liveValue = 'debug'
  const map = serializeMap(instances, { signs })
  assert.deepEqual(parseMap(JSON.stringify(map)).signs, snapshot)
  assert.deepEqual(serializeMap(instances, { signs: emptySigns() }), serializeMap(instances))
  const storage = { getItem() { return this.data }, setItem(k, v) { this.data = v } }
  assert.ok(saveNamedMap(storage, '含牌', instances, undefined, signs).ok)
  assert.ok(saveNamedMap(storage, '旧图', instances).ok)
  const saved = readSavedMaps(storage).entries
  assert.deepEqual(savedMapToInstances(saved[1]).signs, snapshot)
  assert.equal(savedMapToInstances(saved[0]).signs, undefined)
})
test('信息牌 · 拒绝悬空引用、重复 ID、非法样式、越界坐标、非法时间，不部分导入', () => {
  for (const change of [s => s.boards[0].target = 'vehicle:RGV-02', s => s.boards[1].templateId = 'unknown',
    s => s.templates[0].items[0].x = -1, s => s.templates[1].background = 'url(http)', s => s.boards[0].seconds = '30',
    s => s.boards[0].seconds = 0, s => s.boards.push(s.boards[1]), s => s.templates[1].items[0].type = '__proto__']) {
    const raw = serializeMap(instances, { signs: config() })
    change(raw.signs)
    const result = parseMap(raw)
    assert.equal(result.instances, null)
    assert.match(result.error, /信息牌/)
  }
})
test('信息牌 · 地图和模板同步撤销与重做，快照深复制', () => {
  const before = { instances, signs: config() }, after = { instances: [], signs: emptySigns() }
  const history = pushMapHistory(createMapHistory(), before, '空图')
  before.signs.templates[0].items[0].text = '后改'
  const undo = undoMapHistory(history, after)
  assert.deepEqual(undo.snapshot.signs, config())
  assert.deepEqual(redoMapHistory(undo.history, undo.snapshot).snapshot, after)
})
test('信息牌 · 自由布局边界、零值、缺值、灯态与枚举', () => {
  const i = makeItem('number','n',{x:300,y:-6,w:500,h:25,decimals:1})
  fitItem(i, {width:200,height:80})
  assert.deepEqual([i.x,i.y,i.w,i.h], [0,0,200,25])
  assert.equal(itemText(i,{progress:0}), '0.0%')
  assert.equal(itemText(i,{}), '—')
  assert.equal(lampState(0),'off')
  assert.equal(lampState(1),'on')
  assert.equal(lampState(undefined),'unknown')
  assert.equal(itemText(makeItem('enum','e'), {load:0}), '空载')
})
test('信息牌 · 同一投影位置的跟车牌避让固定牌，窄屏缩放不越界', () => {
  const d = config()
  const fixed = placeSign(400,400,900,600,d.boards[1],d.templates[1],[])
  const car = placeSign(400,400,900,600,d.boards[0],d.templates[0],[fixed])
  assert.ok(car.bottom < fixed.top || car.top > fixed.bottom || car.left > fixed.right || car.right < fixed.left)
  const narrow = placeSign(10,10,220,120,d.boards[0],d.templates[0],[])
  assert.ok(narrow.left >= 0 && narrow.top >= 0 && narrow.right <= 220 && narrow.bottom <= 120)
})
