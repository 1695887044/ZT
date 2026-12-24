import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoCloseGap,
  buildPortIndex,
  createDefaultMap,
  parseMap,
  resizeStraightFreeEnd,
  serializeMap,
  stationWorld,
  mapMarkerPaths,
  validateMapMarkers
} from '../src/components/track-models/trackRegistry.js'
import {
  getModule,
  resolveParams,
  updateInstanceParamsWithLinkage
} from '../src/components/track-models/trackRegistry.js'
import {
  MAP_HISTORY_LIMIT,
  createMapHistory,
  pushMapHistory,
  redoMapHistory,
  undoMapHistory
} from '../src/components/map-editor/mapEditorHistory.js'
import {
  SAVED_MAP_STORAGE_KEY,
  deleteSavedMap,
  normalizeSavedMapName,
  readSavedMaps,
  saveNamedMap,
  savedMapToInstances
} from '../src/components/map-editor/mapEditorPersistence.js'

function straight(id, x, z, rot = 0, length = 1200, station = null) {
  return { id, moduleId: 'straight', name: `直轨 ${id}`, params: { length }, x, y: 0, z, rot, station }
}

function storedDefaultMap() {
  return serializeMap(createDefaultMap())
}

function memoryStorage(initial = null) {
  const data = new Map()
  if (initial != null) data.set(SAVED_MAP_STORAGE_KEY, initial)
  return {
    data,
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) { data.set(key, String(value)) },
    removeItem(key) { data.delete(key) }
  }
}

test('空图可序列化/解析，也允许保存并在本地存档中恢复', () => {
  const parsed = parseMap(serializeMap([]))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances, [])
  const storage = memoryStorage()
  const saved = saveNamedMap(storage, '空图起点', [], '2026-12-21T18:30:00.000Z')
  assert.equal(saved.ok, true)
  assert.equal(saved.entries.length, 1)
  assert.deepEqual(saved.entries[0].map.modules, [])
  const read = readSavedMaps(storage)
  assert.equal(read.error, null)
  assert.deepEqual(savedMapToInstances(read.entries[0]).instances, [])
})

test('轨道点位预留：RFID/Mark/光电按路径里程往返，弯轨按中心线长度，非法点位拒绝', () => {
  const straightInstance = straight('m1', 0, 0, 0, 1200)
  const straightPath = mapMarkerPaths(straightInstance)[0]
  const source = {
    ...straightInstance,
    markers: {
      rfid: [{ id: 'RF-01', pathId: straightPath.id, offset: 120.5, label: '入口读头' }],
      qrcode: [{ id: 'QR-01', pathId: straightPath.id, offset: 200, label: '视觉定位' }],
      mark: [{ id: 'MK-01', pathId: straightPath.id, offset: 900, label: '' }],
      photoelectric: [{ id: 'PE-01', pathId: straightPath.id, offset: 600, label: '检测位' }]
    }
  }
  const serialized = serializeMap([source])
  assert.deepEqual(serialized.modules[0].markers.rfid[0], { id: 'RF-01', pathId: 'through', offset: 120.5, label: '入口读头' })
  const parsed = parseMap(serialized)
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances[0].markers, source.markers)
  assert.equal(validateMapMarkers(source).error, null)

  const curve = createDefaultMap().find((item) => item.moduleId === 'curve-left')
  assert.ok(curve)
  const curvePath = mapMarkerPaths(curve)[0]
  assert.ok(curvePath.lengthMm > 600, '弯轨中心线应按折线弧长提供可用范围')
  assert.equal(validateMapMarkers({ ...curve, markers: { rfid: [{ id: 'RF-C', pathId: curvePath.id, offset: curvePath.lengthMm / 2 }], mark: [], photoelectric: [] } }).error, null)

  const duplicate = parseMap({ version: 1, modules: [{ ...serializeMap([source]).modules[0], markers: { ...source.markers, mark: [{ id: 'RF-01', pathId: 'through', offset: 10 }] } }] })
  assert.match(duplicate.error, /重复/)
  const outOfRange = parseMap({ version: 1, modules: [{ ...serializeMap([source]).modules[0], markers: { rfid: [{ id: 'RF-OUT', pathId: 'through', offset: 99999 }], mark: [], photoelectric: [] } }] })
  assert.match(outOfRange.error, /超出路径/)
})

test('直轨自由端延伸/回缩时锚定已连端、移动中心、保持旧连接且不污染入参', () => {
  const s0 = straight('m1', 0, -1200)
  const s1 = straight('m2', 0, 0, 0, 1200, { key: 'A', offset: -200 })
  const start = [s0, s1]
  const frozen = JSON.parse(JSON.stringify(start))
  const before = buildPortIndex(start)
  assert.equal(before.links.get('m2:in'), 'm1:out')
  const oldStation = stationWorld(s1)

  const extended = resizeStraightFreeEnd(start, 'm2', 1800)
  assert.equal(extended.status, 'resized')
  assert.equal(extended.changed, true)
  assert.equal(extended.newLength, 1800)
  assert.equal(extended.delta, 600)
  assert.deepEqual(start, frozen)
  const grown = extended.instances.find((item) => item.id === 'm2')
  assert.deepEqual(extended.instances.find((item) => item.id === 'm1'), s0)
  assert.ok(Math.abs(grown.z - 300) < 1e-9)
  assert.equal(grown.params.length, 1800)
  assert.equal(grown.station.key, 'A')
  assert.ok(Math.abs(grown.station.offset - -500) < 1e-9)
  const afterGrow = buildPortIndex(extended.instances)
  assert.equal(afterGrow.links.get('m2:in'), 'm1:out')
  assert.equal(afterGrow.links.has('m2:out'), false)
  assert.ok(Math.abs(afterGrow.entries.find((entry) => entry.key === 'm2:in').world.z - -600) < 1e-9)
  assert.ok(Math.abs(afterGrow.entries.find((entry) => entry.key === 'm2:out').world.z - 1200) < 1e-9)
  assert.ok(Math.abs(stationWorld(grown).world.z - oldStation.world.z) < 1e-6)

  const shrunk = resizeStraightFreeEnd(start, 'm2', 500)
  assert.equal(shrunk.status, 'resized')
  assert.equal(shrunk.delta, -700)
  const short = shrunk.instances.find((item) => item.id === 'm2')
  assert.ok(Math.abs(short.z - -350) < 1e-9)
  assert.equal(short.params.length, 500)
  assert.ok(Math.abs(short.station.offset - 150) < 1e-9)
  assert.ok(Math.abs(stationWorld(short).world.z - oldStation.world.z) < 1e-6)
  assert.equal(buildPortIndex(shrunk.instances).links.get('m2:in'), 'm1:out')
  assert.equal(buildPortIndex(shrunk.instances).links.has('m2:out'), false)
})

test('旋转后的直轨按自由端实际世界方向延伸，工位保持世界位置', () => {
  const s0 = straight('m1', -1200, 0, Math.PI / 2)
  const s1 = straight('m2', 0, 0, Math.PI / 2, 1200, { key: 'P', offset: -200 })
  const before = buildPortIndex([s0, s1])
  assert.ok(before.links.has('m2:in'))
  const oldStation = stationWorld(s1)
  const result = resizeStraightFreeEnd([s0, s1], 'm2', 1600)
  assert.equal(result.status, 'resized')
  const grown = result.replacement
  assert.ok(Math.abs(grown.x - 200) < 1e-9)
  assert.ok(Math.abs(grown.z) < 1e-9)
  const after = buildPortIndex(result.instances)
  const freeOut = after.entries.find((entry) => entry.key === 'm2:out').world
  assert.ok(Math.abs(freeOut.x - 1000) < 1e-6)
  assert.ok(Math.abs(stationWorld(grown).world.x - oldStation.world.x) < 1e-6)
  assert.ok(Math.abs(stationWorld(grown).world.z - oldStation.world.z) < 1e-6)
})

test('自由端冲突（意外吸附/重叠）整次拒绝并返回原地图', () => {
  const s0 = straight('m1', 0, -1200)
  const s1 = straight('m2', 0, 0)
  const s2 = straight('m3', 0, 1800)
  const start = [s0, s1, s2]
  const before = JSON.parse(JSON.stringify(start))
  const result = resizeStraightFreeEnd(start, 'm2', 1800)
  assert.equal(result.status, 'rejected')
  assert.equal(result.code, 'pairing-conflict')
  assert.equal(result.instances, start)
  assert.deepEqual(start, before)
  assert.equal(buildPortIndex(result.instances).links.has('m2:out'), false)
})

test('工位会被顶出、双端空闲、已闭合、非直轨和无效长度均有明确拒绝且不改图', () => {
  const s0 = straight('m1', 0, -1200)
  const withStation = [s0, straight('m2', 0, 0, 0, 1200, { key: 'P', offset: 300 })]
  const snapshot = JSON.parse(JSON.stringify(withStation))
  const stationReject = resizeStraightFreeEnd(withStation, 'm2', 500)
  assert.equal(stationReject.status, 'rejected')
  assert.equal(stationReject.code, 'station-outside')
  assert.equal(stationReject.instances, withStation)
  assert.deepEqual(withStation, snapshot)

  assert.equal(resizeStraightFreeEnd([straight('m2', 0, 0)], 'm2', 1500).code, 'not-anchored')
  assert.equal(resizeStraightFreeEnd(withStation, 'm2', 'abc').code, 'invalid-length')
  assert.equal(resizeStraightFreeEnd(withStation, 'missing', 1500).code, 'not-found')
  assert.equal(resizeStraightFreeEnd([...withStation, { id: 'm3', moduleId: 'curve-left', name: '弯轨', params: {}, x: 0, z: 0, rot: 0 }], 'm3', 1500).code, 'not-straight')

  const closed = [straight('m0', 0, -2400), straight('m1', 0, -1200), straight('m2', 0, 0), straight('m3', 0, 1200)]
  const closedResult = resizeStraightFreeEnd(closed, 'm2', 1500)
  assert.equal(closedResult.code, 'already-closed')
  assert.equal(closedResult.instances, closed)
})

test('长度被夹在模块 min/max，夹到原长时不产生历史改动', () => {
  const s0 = straight('m1', 0, -1200)
  const s1 = straight('m2', 0, 0)
  const high = resizeStraightFreeEnd([s0, s1], 'm2', 99999)
  assert.equal(high.status, 'resized')
  assert.equal(high.newLength, 10000)
  assert.equal(high.replacement.params.length, 10000)
  const low = resizeStraightFreeEnd([s0, s1], 'm2', 10)
  assert.equal(low.newLength, 200)
  assert.equal(low.replacement.z, -500)
  const same = resizeStraightFreeEnd([s0, s1], 'm2', 1200)
  assert.equal(same.status, 'resized')
  assert.equal(same.changed, false)
  assert.equal(same.instances[1], s1)
})

test('平移切轨与端头切轨的 length 参数均可编辑、持久化，且最小值统一为 200 mm', () => {
  const translation = getModule('translation')
  const endTransfer = getModule('end-transfer')
  assert.equal(translation.params.length.min, 200)
  assert.equal(endTransfer.params.length.min, 200)
  assert.equal(endTransfer.editable, true)

  const base = [{ id: 't1', moduleId: 'translation', name: '平移', params: resolveParams(translation, {}), x: 0, y: 0, z: 0, rot: 0, station: null }]
  const changed = updateInstanceParamsWithLinkage(base, 't1', { length: 1500 })
  assert.equal(changed.ok, true, changed.message)
  assert.equal(changed.params.length, 1500)
  const restored = parseMap(serializeMap(changed.instances))
  assert.equal(restored.error, null)
  assert.equal(restored.instances[0].params.length, 1500)

  const end = [{ id: 'e1', moduleId: 'end-transfer', name: '端头', params: resolveParams(endTransfer, {}), x: 0, y: 0, z: 0, rot: 0, station: null }]
  const endChanged = updateInstanceParamsWithLinkage(end, 'e1', { length: 600 })
  assert.equal(endChanged.ok, true, endChanged.message)
  assert.equal(parseMap(serializeMap(endChanged.instances)).instances[0].params.length, 600)
  const tooShort = updateInstanceParamsWithLinkage(end, 'e1', { length: 100 })
  assert.equal(tooShort.ok, false)
  assert.equal(tooShort.code, 'out-of-range')
})

test('内置短直轨低于常规下限时保持原长或只增不减，不被错误夹到 200 mm', () => {
  const map = createDefaultMap().filter((item) => item.id !== 'm18')
  const short = map.find((item) => item.id === 'm7')
  assert.ok(short.params.length < 200)
  const before = JSON.parse(JSON.stringify(map))
  const shrinkAttempt = resizeStraightFreeEnd(map, 'm7', 50)
  assert.equal(shrinkAttempt.status, 'resized')
  assert.equal(shrinkAttempt.changed, false)
  assert.equal(shrinkAttempt.newLength, short.params.length)
  assert.equal(shrinkAttempt.instances, map)
  assert.deepEqual(map, before)
  const grown = resizeStraightFreeEnd(map, 'm7', 300)
  assert.equal(grown.status, 'resized', grown.message)
  assert.equal(grown.changed, true)
  assert.equal(grown.newLength, 300)
  assert.equal(grown.replacement.params.length, 300)
  assert.equal(buildPortIndex(grown.instances).links.get(grown.anchoredKey), grown.partnerKey)
  assert.equal(buildPortIndex(grown.instances).links.has(grown.freeKey), false)
})

test('取消中的端口拉线预览使用同一 autoCloseGap，成功才生成完整候选且不修改输入', () => {
  const map = createDefaultMap().filter((item) => item.id !== 'm7')
  const before = JSON.parse(JSON.stringify(map))
  const preview = autoCloseGap(map, 'm14:exit', 'm18:a', { id: 'm20' })
  assert.equal(preview.status, 'closed', preview.message)
  assert.equal(preview.instances.length, 19)
  assert.deepEqual(map, before)
  assert.equal(preview.instances.some((item) => item.id === 'm20'), true)
  const previewIndex = buildPortIndex(preview.instances)
  assert.equal(previewIndex.free.length, 0)
  // 取消时只需丢弃 preview；地图与配对仍是原样。
  assert.equal(buildPortIndex(map).free.length, 2)
})

test('历史栈支持撤销/重做/分支清理/上限，快照深拷贝隔离外部修改', () => {
  const initial = [straight('m1', 0, 0)]
  let history = createMapHistory(3)
  const added = [initial[0], straight('m2', 0, 1200)]
  history = pushMapHistory(history, initial, '放置直轨')
  assert.equal(history.past.length, 1)
  let undo = undoMapHistory(history, added)
  assert.equal(undo.changed, true)
  assert.deepEqual(undo.snapshot, initial)
  assert.equal(undo.label, '放置直轨')
  assert.equal(history.past.length, 1)
  // 撤销出的快照不能被调用方后续修改污染历史。
  undo.snapshot.push(straight('evil', 0, 9999))
  let redo = redoMapHistory(undo.history, initial)
  assert.equal(redo.changed, true)
  assert.deepEqual(redo.snapshot, added)
  redo.snapshot[0].x = 12345
  const again = undoMapHistory(redo.history, redo.snapshot)
  assert.equal(again.snapshot[0].x, 0)
  // 新编辑清空 redo 分支。
  const branch = pushMapHistory(undo.history, initial, '新分支')
  assert.equal(branch.future.length, 0)
  // 上限裁剪最旧条目。
  let capped = createMapHistory(2)
  for (let i = 1; i <= 4; i++) capped = pushMapHistory(capped, [straight(`m${i}`, i * 100, 0)], `编辑${i}`)
  assert.equal(capped.past.length, 2)
  assert.equal(capped.past[0].label, '编辑3')
  assert.equal(capped.limit, 2)
  assert.equal(MAP_HISTORY_LIMIT, 80)
  assert.equal(undoMapHistory(createMapHistory(), initial).changed, false)
  assert.equal(redoMapHistory(createMapHistory(), initial).changed, false)
})

test('命名本地存档主动保存、同名覆盖、恢复结构深相等且旧标识/空图兼容', () => {
  const storage = memoryStorage()
  const original = createDefaultMap()
  assert.equal(readSavedMaps(storage).entries.length, 0)
  assert.equal(storage.data.size, 0, '仅读取不自动写入')
  const first = saveNamedMap(storage, '  东南环线  ', original, '2026-12-21T18:31:00.000Z')
  assert.equal(first.ok, true)
  assert.equal(first.entry.name, '东南环线')
  assert.equal(first.entry.moduleCount, 19)
  assert.equal(first.entries[0].map.modules.some((item) => item.moduleId === 'curve-left'), true)
  assert.equal(first.entries[0].map.modules.some((item) => item.moduleId === 'rotation-right'), true)
  // 修改导出内容不应回写已保存快照。
  first.entries[0].map.modules[0].x = -999
  const read1 = readSavedMaps(storage)
  assert.equal(read1.error, null)
  assert.equal(read1.entries[0].map.modules[0].x, original[0].x)
  const expectedSerialized = serializeMap(original)
  assert.deepEqual(read1.entries[0].map, expectedSerialized)
  assert.deepEqual(savedMapToInstances(read1.entries[0]).instances, parseMap(expectedSerialized).instances)
  assert.equal(readSavedMaps(storage).entries[0].moduleCount, 19)

  const second = saveNamedMap(storage, '短线试验', [straight('m1', 0, 0)], '2026-12-21T18:32:00.000Z')
  assert.equal(second.ok, true)
  assert.deepEqual(second.entries.map((item) => item.name), ['短线试验', '东南环线'])
  const replaced = saveNamedMap(storage, '东南环线', [], '2026-12-21T18:33:00.000Z')
  assert.equal(replaced.ok, true)
  assert.deepEqual(replaced.entries.map((item) => item.name), ['东南环线', '短线试验'])
  assert.deepEqual(replaced.entries[0].map.modules, [])
  assert.deepEqual(savedMapToInstances(replaced.entries[1]).instances[0].params, { length: 1200 })
  const removed = deleteSavedMap(storage, '短线试验')
  assert.equal(removed.ok, true)
  assert.equal(removed.removed, true)
  assert.deepEqual(removed.entries.map((item) => item.name), ['东南环线'])
})

test('损坏本地存档/异常存储被隔离，失败不报告成功也不修改当前地图', () => {
  assert.equal(saveNamedMap(null, 'x', []).ok, false)
  assert.equal(saveNamedMap(memoryStorage(), '   ', []).ok, false)
  const broken = readSavedMaps(memoryStorage('{bad json'))
  assert.equal(broken.ok, false)
  assert.equal(broken.entries.length, 0)
  const mixed = memoryStorage(JSON.stringify([
    { name: '好图', savedAt: 'a', map: storedDefaultMap() },
    { name: '坏图', savedAt: 'b', map: { modules: [{ moduleId: 'not-a-track', x: 0, z: 0 }] } },
    { name: '好图', map: storedDefaultMap() }
  ]))
  const mixedRead = readSavedMaps(mixed)
  assert.equal(mixedRead.ok, true)
  assert.equal(mixedRead.entries.length, 1)
  assert.equal(mixedRead.entries[0].name, '好图')
  assert.match(mixedRead.error, /忽略 2 条/)
  assert.equal(mixedRead.preserved.length, 2)
  assert.equal(mixedRead.preserved[0].name, '坏图')
  const failing = memoryStorage(JSON.stringify([{ name: '已存图', map: storedDefaultMap() }]))
  failing.setItem = () => { throw new Error('QuotaExceeded') }
  const before = failing.getItem(SAVED_MAP_STORAGE_KEY)
  const failedSave = saveNamedMap(failing, '新图', [straight('m1', 0, 0)])
  assert.equal(failedSave.ok, false)
  assert.match(failedSave.error, /本地保存失败/)
  assert.equal(failing.getItem(SAVED_MAP_STORAGE_KEY), before)
  // 存档里的旧图继续以 legacy moduleId 读取，不迁移/不改写。
  const legacy = savedMapToInstances(mixedRead.entries[0]).instances
  assert.deepEqual(legacy.map((item) => item.id), originalIds())
  assert.equal(legacy.find((item) => item.id === 'm11').moduleId, 'curve-left')
})

test('保存/删除不会静默清除未知模块、重复或损坏的原始存档；规范化名称相同视为同名', () => {
  assert.equal(normalizeSavedMapName('  产线   基准  '), '产线 基准')
  const raw = [
    { name: '基准图', savedAt: 'a', map: storedDefaultMap() },
    {
      name: '未知模块旧档',
      savedAt: 'future',
      map: {
        version: 1,
        units: 'mm',
        modules: [{ id: 'x1', moduleId: 'future-track', name: '未来轨道', params: { length: 123 }, x: 11, z: 22, rot: 0, station: null }]
      }
    },
    { name: '基准图', savedAt: 'duplicate', map: serializeMap([straight('m1', 0, 0)]) },
    { name: '   ' }
  ]
  const storage = memoryStorage(JSON.stringify(raw))
  const firstRead = readSavedMaps(storage)
  assert.equal(firstRead.ok, true)
  assert.deepEqual(firstRead.entries.map((item) => item.name), ['基准图'])
  assert.deepEqual(firstRead.preserved, raw.slice(1))
  assert.match(firstRead.error, /忽略 3 条/)
  assert.match(firstRead.error, /原始条目仍保留/)

  // 覆盖一份有效同名存档：只替换有效条目，读取时跳过的三条原始数据原样留在存储里。
  const overwritten = saveNamedMap(storage, '  基准图  ', [straight('m1', 0, 0)], '2026-12-21T19:00:00.000Z')
  assert.equal(overwritten.ok, true)
  assert.match(overwritten.warning, /忽略 3 条/)
  assert.equal(overwritten.preservedCount, 3)
  let rawAfter = JSON.parse(storage.getItem(SAVED_MAP_STORAGE_KEY))
  assert.equal(rawAfter.length, 4)
  assert.equal(rawAfter[0].map.modules.length, 1)
  assert.deepEqual(rawAfter.slice(1), raw.slice(1))
  assert.equal(rawAfter.some((item) => item?.map?.modules?.[0]?.moduleId === 'future-track'), true)

  // 首次保存另一份有效图也不覆盖未知条目。
  const another = saveNamedMap(storage, '第二份', [straight('m2', 0, 1200)], '2026-12-21T19:01:00.000Z')
  assert.equal(another.ok, true)
  rawAfter = JSON.parse(storage.getItem(SAVED_MAP_STORAGE_KEY))
  assert.equal(rawAfter.length, 5)
  assert.deepEqual(rawAfter.slice(2), raw.slice(1))

  // 删除有效条目只能移除有效条目；未知模块和损坏原始项仍在原位置。
  const removed = deleteSavedMap(storage, '基准图')
  assert.equal(removed.ok, true)
  assert.equal(removed.removed, true)
  assert.match(removed.warning, /忽略 3 条/)
  assert.equal(removed.preservedCount, 3)
  rawAfter = JSON.parse(storage.getItem(SAVED_MAP_STORAGE_KEY))
  assert.equal(rawAfter.length, 4)
  assert.equal(rawAfter[0].name, '第二份')
  assert.deepEqual(rawAfter.slice(1), raw.slice(1))
  assert.deepEqual(rawAfter.find((item) => item.name === '未知模块旧档'), raw[1])
})

function originalIds() {
  return createDefaultMap().map((item) => item.id)
}
