// t5 正式接入回归：空 T 重用、调长/联动补偿、普通工具守卫、序列化校验、带跳段 T 回退路线。
// 只导入 trackRegistry.js 与薄封装 tapBranchPrototype.js，不依赖浏览器或 UI。
import test from 'node:test'
import assert from 'node:assert/strict'
import * as track from '../src/components/track-models/trackRegistry.js'
import * as tap from '../src/components/track-models/tapBranchPrototype.js'

const PI = Math.PI
const EPS = 1e-6
const clone = (value) => JSON.parse(JSON.stringify(value))
function closeTo(actual, expected, tolerance = EPS, label = '') {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label} actual=${actual} expected=${expected} tol=${tolerance}`)
}
function straight(id, { x = 0, y = 0, z = 0, rot = 0, length = 1200, name = id, station = null, taps } = {}) {
  return { id, moduleId: 'straight', name, y, rot, x, z, params: { length }, station, ...(taps ? { taps } : {}) }
}
const tapAt = (z, side = 1, portId = 'tap-1') => ({ portId, z, side })
function pairSet(index) {
  const pairs = new Set()
  for (const [a, b] of index.links) pairs.add(a < b ? `${a}|${b}` : `${b}|${a}`)
  return pairs
}
function hasPair(index, a, b) {
  return index.links.get(a) === b && index.links.get(b) === a
}
function assertPairsKept(beforeIndex, afterIndex) {
  for (const pair of pairSet(beforeIndex)) assert.ok(pairSet(afterIndex).has(pair), `旧连接丢失：${pair}`)
}

test('t5 接口：正式导出唯一实现，薄封装保持 t4 别名，T 端口与 entry 字段明确', () => {
  assert.equal(tap.tapWorldPorts, track.worldPorts)
  assert.equal(tap.buildTapPortIndex, track.buildPortIndex)
  assert.equal(tap.previewTapBranch, track.previewTapBranch)
  assert.equal(tap.planTapBranch, track.previewTapBranch)
  assert.equal(tap.buildTapRoute, track.buildRouteFromMap)
  assert.equal(tap.serializeTapMap, track.serializeMap)
  assert.equal(tap.parseTapMap, track.parseMap)
  assert.equal(tap.TAP_ROUTE_MAX_STATES, 4096)
  for (const name of ['worldToLocalPoint', 'normalizeTaps', 'tapCandidateRanges', 'tapSlotCheck', 'tapTransitionsFrom']) {
    assert.equal(typeof track[name], 'function', name)
  }
  const m1 = straight('m1', { taps: [tapAt(200, 1)] })
  const port = track.worldPorts(m1).find((p) => p.id === 'tap-1')
  assert.deepEqual(port, {
    id: 'tap-1', x: 0, y: 0, z: 200, dirX: 1, dirY: 0, dirZ: 0,
    label: '接驳口 tap-1', tap: true, side: 1,
    world: { x: 0, y: 0, z: 200 }, dir: { dirX: 1, dirY: 0, dirZ: 0 }
  })
  const local = track.worldToLocalPoint(m1, port.world)
  closeTo(local.z, 200, EPS, 'T 点逆变换局部 z')
  const index = track.buildPortIndex([m1])
  assert.deepEqual(index.free.map((e) => e.key).sort(), ['m1:in', 'm1:out', 'm1:tap-1'])
  const tapEntry = index.entries.find((e) => e.key === 'm1:tap-1')
  assert.equal(tapEntry.tap, true)
  assert.equal(tapEntry.port.tap, true)
  for (const entry of index.entries.filter((e) => e.portId === 'in' || e.portId === 'out')) {
    assert.equal(entry.tap, undefined)
    assert.equal(entry.port.tap, undefined)
  }
})

test('空 T 复用：同一 T 坐标规范化到已有 tap-1，字符串/对象与入参顺序无关，已连接后拒绝', () => {
  const m1 = straight('m1', { taps: [tapAt(0, 1)] })
  const m4 = straight('m4', { x: 550, z: 0, rot: PI / 2, length: 500 })
  const beforeSnapshot = clone([m1, m4])

  const plan = track.previewTapBranch([m1, m4], { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(plan.status, 'ready')
  assert.equal(plan.mode, 'tap-port')
  assert.deepEqual(plan.reusedTaps, [{ instanceId: 'm1', portId: 'tap-1', key: 'm1:tap-1' }])
  assert.deepEqual(plan.tapsAdded, [])
  assert.equal(plan.branchId, 'm5')
  closeTo(plan.length, 300)
  assert.deepEqual(plan.endpointKeys, { a: 'm1:tap-1', b: 'm4:in', near: 'm5:in', far: 'm5:out' })
  const idx = track.buildPortIndex(plan.instances)
  assert.ok(hasPair(idx, 'm1:tap-1', 'm5:in'))
  assert.ok(hasPair(idx, 'm4:in', 'm5:out'))
  assert.equal(idx.links.size, 4) // 2 对，重复点击不会叠加 tap-2
  assert.deepEqual(plan.instances.find((i) => i.id === 'm1').taps, [tapAt(0, 1)])
  assert.equal(plan.freeCountBefore, 5)
  assert.equal(plan.freeCountAfter, 3)
  assert.deepEqual(clone([m1, m4]), beforeSnapshot, '预览不修改入参')

  // t4 字符串端口 key 与显式端口对象、两端交换顺序，都得到同一张新图。
  const asString = track.previewTapBranch([m1, m4], 'm4:in', 'm1:tap-1')
  const asPortObject = track.previewTapBranch([m1, m4], { type: 'port', key: 'm4:in' }, { type: 'port', key: 'm1:tap-1' })
  const reversed = track.previewTapBranch([m1, m4], { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  for (const other of [asString, asPortObject, reversed]) {
    assert.equal(other.status, 'ready')
    assert.deepEqual(other.instances, plan.instances)
  }

  // 已连接 T 上再次规划：即使坐标形式命中了已有 tap-1，也必须按端口占用拒绝（不能误报重复冲突或新建 tap-2）。
  const occupied = track.previewTapBranch(plan.instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:out')
  assert.equal(occupied.status, 'rejected')
  assert.equal(occupied.code, 'port-not-free')
  assert.equal(occupied.instances, plan.instances)
  // 距已有空 T 1mm：不是同一坐标别名，按 T 点间距拒绝。
  const tooNearExisting = track.previewTapBranch([m1, m4], { type: 'tap', instanceId: 'm1', z: 1 }, 'm4:in')
  assert.equal(tooNearExisting.status, 'rejected')
  assert.equal(tooNearExisting.code, 'tap-too-close')
})

test('空 T 复用：T–T 两端都复用已有空口，零 tapsAdded，正反拖线等价', () => {
  const m1 = straight('m1', { taps: [tapAt(0, 1)] })
  const m2 = straight('m2', { x: 300, z: 0, taps: [tapAt(0, -1)] })
  const snapshot = clone([m1, m2])
  const plan = track.previewTapBranch([m1, m2], 'm1:tap-1', 'm2:tap-1')
  assert.equal(plan.status, 'ready')
  assert.equal(plan.mode, 'tap-tap')
  assert.equal(plan.branchId, 'm3')
  closeTo(plan.length, 300)
  assert.deepEqual(plan.reusedTaps, [
    { instanceId: 'm1', portId: 'tap-1', key: 'm1:tap-1' },
    { instanceId: 'm2', portId: 'tap-1', key: 'm2:tap-1' }
  ])
  assert.deepEqual(plan.tapsAdded, [])
  const idx = track.buildPortIndex(plan.instances)
  assert.ok(hasPair(idx, 'm1:tap-1', 'm3:in'))
  assert.ok(hasPair(idx, 'm2:tap-1', 'm3:out'))
  assert.equal(idx.links.size, 4)
  assert.equal(plan.instances.find((i) => i.id === 'm1').taps.length, 1)
  assert.equal(plan.instances.find((i) => i.id === 'm2').taps.length, 1)
  closeTo(plan.instances.find((i) => i.id === 'm3').x, 150)
  closeTo(plan.instances.find((i) => i.id === 'm3').z, 0)
  closeTo(plan.instances.find((i) => i.id === 'm3').rot, PI / 2, 1e-12)
  assert.deepEqual(clone([m1, m2]), snapshot)
  const reversed = track.previewTapBranch([m1, m2], 'm2:tap-1', 'm1:tap-1')
  assert.equal(reversed.status, 'ready')
  assert.deepEqual(reversed.instances, plan.instances)
  const occupied = track.previewTapBranch(plan.instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm2:tap-1')
  assert.equal(occupied.code, 'port-not-free')
})

test('手动调长：工位与 T 口局部偏移同步补偿，T 点/工位/支线世界位置与全部旧连接保持', () => {
  const m1 = straight('m1', { station: { key: 'A', offset: 100 }, taps: [tapAt(200, 1)] })
  const m2 = straight('m2', { z: 800, length: 400 })
  const m3 = straight('m3', { x: 950, z: 200, rot: PI / 2, length: 500 })
  const plan = track.previewTapBranch([m1, m2, m3], { type: 'tap', instanceId: 'm1', z: 200 }, 'm3:in')
  assert.equal(plan.status, 'ready')
  assert.equal(plan.branchId, 'm4')
  const beforeIndex = track.buildPortIndex(plan.instances)
  const branchBefore = clone(plan.instances.find((i) => i.id === 'm4'))
  const tapWorldBefore = track.worldPorts(plan.instances.find((i) => i.id === 'm1')).find((p) => p.id === 'tap-1').world
  const stationBefore = track.stationWorld(plan.instances.find((i) => i.id === 'm1')).world
  const snapshot = clone(plan.instances)

  const result = track.resizeStraightFreeEnd(plan.instances, 'm1', 1000)
  assert.equal(result.status, 'resized')
  assert.equal(result.changed, true)
  assert.deepEqual(clone(plan.instances), snapshot, '原件不被修改')
  const resized = result.instances.find((i) => i.id === 'm1')
  assert.equal(resized.params.length, 1000)
  assert.deepEqual(resized.taps, [{ portId: 'tap-1', z: 100, side: 1 }])
  assert.deepEqual(resized.station, { key: 'A', offset: 0 })
  closeTo(resized.z, 100, EPS, '中心回退补偿')
  closeTo(resized.x, 0, EPS, '中心 x')
  const tapAfter = track.worldPorts(resized).find((p) => p.id === 'tap-1').world
  const stationAfter = track.stationWorld(resized).world
  for (const axis of ['x', 'y', 'z']) {
    closeTo(tapAfter[axis], tapWorldBefore[axis], EPS, `T 世界坐标 ${axis}`)
    closeTo(stationAfter[axis], stationBefore[axis], EPS, `工位世界坐标 ${axis}`)
  }
  assert.deepEqual(clone(plan.instances.find((i) => i.id === 'm4')), branchBefore)
  assert.deepEqual(result.instances.find((i) => i.id === 'm2'), plan.instances.find((i) => i.id === 'm2'))
  const afterIndex = track.buildPortIndex(result.instances)
  assertPairsKept(beforeIndex, afterIndex)
  assert.ok(hasPair(afterIndex, 'm1:tap-1', 'm4:in'))
  assert.ok(hasPair(afterIndex, 'm3:in', 'm4:out'))
  assert.deepEqual(afterIndex.free.map((e) => e.key).sort(), ['m1:in', 'm2:out', 'm3:out'].sort())
  assert.deepEqual(result.freeKey, 'm1:in')
  assert.deepEqual(result.anchoredKey, 'm1:out')
})

test('手动调长：无工位时缩到 700 合法（T 世界不变），缩到 300 使 T 距端口不足 100 则拒绝且原图原样', () => {
  const m1 = straight('m1', { taps: [tapAt(200, 1)] })
  const m2 = straight('m2', { z: 800, length: 400 })
  const m3 = straight('m3', { x: 950, z: 200, rot: PI / 2, length: 500 })
  const plan = track.previewTapBranch([m1, m2, m3], { type: 'tap', instanceId: 'm1', z: 200 }, 'm3:in')
  assert.equal(plan.status, 'ready')
  const beforeIndex = track.buildPortIndex(plan.instances)
  const snapshot = clone(plan.instances)

  const ok = track.resizeStraightFreeEnd(plan.instances, 'm1', 700)
  assert.equal(ok.status, 'resized')
  const shrunk = ok.instances.find((i) => i.id === 'm1')
  assert.equal(shrunk.params.length, 700)
  assert.deepEqual(shrunk.taps, [{ portId: 'tap-1', z: -50, side: 1 }])
  closeTo(shrunk.z, 250, EPS)
  const tWorld = track.worldPorts(shrunk).find((p) => p.id === 'tap-1').world
  closeTo(tWorld.x, 0); closeTo(tWorld.z, 200)
  const afterOk = track.buildPortIndex(ok.instances)
  assertPairsKept(beforeIndex, afterOk)

  const rejected = track.resizeStraightFreeEnd(plan.instances, 'm1', 300)
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.code, 'tap-too-close-to-end')
  assert.equal(rejected.instances, plan.instances, '拒绝返回原引用')
  assert.match(rejected.message, /m1:tap-1/)
  assert.match(rejected.message, /未改动地图/)
  assert.deepEqual(clone(plan.instances), snapshot)
})

test('参数联动：改长会破坏 T 净距时整体拒绝；合法改长时随动并保持 T 世界位置、工位与旧连接', () => {
  const m1 = straight('m1', { station: { key: 'A', offset: 350 }, taps: [tapAt(200, 1)] })
  const m2 = straight('m2', { z: 800, length: 400 })
  const m3 = straight('m3', { x: 950, z: 200, rot: PI / 2, length: 500 })
  const plan = track.previewTapBranch([m1, m2, m3], { type: 'tap', instanceId: 'm1', z: 200 }, 'm3:in')
  assert.equal(plan.status, 'ready')
  const instances = plan.instances
  const snapshot = clone(instances)
  const beforeIndex = track.buildPortIndex(instances)
  const branchBefore = clone(instances.find((i) => i.id === 'm4'))
  const tapBefore = track.worldPorts(instances.find((i) => i.id === 'm1')).find((p) => p.id === 'tap-1').world
  const stationBefore = track.stationWorld(instances.find((i) => i.id === 'm1')).world

  const bad = track.updateInstanceParamsWithLinkage(instances, 'm1', { length: 500 })
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'tap-too-close-to-end')
  assert.equal(bad.instances, instances, '拒绝不产生新图')
  assert.match(bad.message, /参数变更是 T 布局无效/)
  assert.match(bad.message, /m1:tap-1/)
  assert.match(bad.message, /已保留原参数/)
  assert.deepEqual(clone(instances), snapshot)

  const good = track.updateInstanceParamsWithLinkage(instances, 'm1', { length: 700 })
  assert.equal(good.ok, true, good.message)
  assert.equal(good.code, 'linked')
  assert.ok(good.changedIds.includes('m1'))
  assert.ok(good.changedIds.includes('m2'), '北侧邻段随端口平移')
  assert.ok(!good.changedIds.includes('m4'), 'T 支线世界位置不动，不参与整体平移')
  const edited = good.instances.find((i) => i.id === 'm1')
  assert.equal(edited.params.length, 700)
  assert.deepEqual(edited.taps, [{ portId: 'tap-1', z: 200, side: 1 }])
  assert.deepEqual(edited.station, { key: 'A', offset: 350 })
  closeTo(edited.x, 0); closeTo(edited.z, 0)
  assert.equal(good.instances.find((i) => i.id === 'm2').z, 550, '相邻直轨随端口整体平移 -250mm 保持成对')
  assert.deepEqual(good.moved.find((m) => m.id === 'm2'), { id: 'm2', name: 'm2', dx: 0, dy: 0, dz: -250 })
  assert.deepEqual(good.instances.find((i) => i.id === 'm4'), branchBefore)
  const tapAfter = track.worldPorts(edited).find((p) => p.id === 'tap-1').world
  const stationAfter = track.stationWorld(edited).world
  for (const axis of ['x', 'y', 'z']) {
    closeTo(tapAfter[axis], tapBefore[axis], EPS, `T 世界 ${axis}`)
    closeTo(stationAfter[axis], stationBefore[axis], EPS, `工位世界 ${axis}`)
  }
  const afterIndex = track.buildPortIndex(good.instances)
  assertPairsKept(beforeIndex, afterIndex)
  assert.ok(hasPair(afterIndex, 'm1:tap-1', 'm4:in'))
  assert.ok(hasPair(afterIndex, 'm3:in', 'm4:out'))
  assert.ok(hasPair(afterIndex, 'm1:out', 'm2:in'))
  assert.deepEqual(afterIndex.free.map((e) => e.key).sort(), ['m1:in', 'm2:out', 'm3:out'].sort())
  assert.deepEqual(clone(instances), snapshot)
})

test('普通工具不把空 T 当缺口/吸附目标：自动闭合、缩短、拟合、补位与直接放置都拒绝或跳过', () => {
  // 一根带空 T 的直轨 + 一个 T 口本身：free 包含 m1:tap-1。
  const wt = straight('m1', { taps: [tapAt(0, 1)] })
  const m4 = straight('m4', { x: 550, z: 0, rot: PI / 2, length: 500 })
  const map = [wt, m4]
  const snapshot = clone(map)
  assert.deepEqual(track.buildPortIndex(map).free.map((e) => e.key).sort(), ['m1:in', 'm1:out', 'm1:tap-1', 'm4:in', 'm4:out'])

  const analysis = track.analyzeAutoCloseGap(map, 'm1:tap-1', 'm4:in')
  assert.equal(analysis.status, 'rejected')
  assert.equal(analysis.code, 'tap-port')
  const closed = track.autoCloseGap(map, 'm1:tap-1', 'm4:in')
  assert.equal(closed.status, 'rejected')
  assert.equal(closed.code, 'tap-port')
  assert.equal(closed.instances[0], wt)
  assert.equal(track.analyzeStraightGap(map, 'm1:tap-1').status, 'tap-port')
  const found = track.findAutoClosures(map)
  assert.equal(found.status, 'none')
  assert.equal(found.candidates.length, 0)
  assert.equal(found.freeCount, 5, 'freeCount 仍如实统计空闲 T 口')
  assert.ok(!JSON.stringify(found.rejected).includes('"portId":"tap-1"') || found.rejected.every((r) => r.status === 'rejected'))

  const fitT = track.placeModuleAtPortWithFit('straight', { length: 300 }, 'm1:tap-1', map)
  assert.equal(fitT.status, 'rejected')
  assert.equal(fitT.reason, 'tap-target')
  const tapPort = track.worldPorts(wt).find((p) => p.id === 'tap-1')
  assert.equal(track.placeModuleAtPortToFill('straight', { length: 300 }, tapPort.world, tapPort.dir, [wt]), null)

  const fitWhole = track.fitStraightToGap(map, 'm1')
  assert.equal(fitWhole.status, 'rejected')
  assert.equal(fitWhole.reason || fitWhole.code, 'taps-attached')
  assert.deepEqual(clone(map), snapshot)
})

test('普通工具不误用空 T（候选/补位）：T 与普通自由口相距 50mm 也不进入缺口候选', () => {
  const m1 = straight('m1', { length: 1200 }) // out world (0,0,600) 朝 +Z
  const mT = straight('mT', { z: 650, rot: PI / 2, length: 1200, taps: [tapAt(0, 1)] }) // T world (0,0,650) 朝 -Z
  const map = [m1, mT]
  const idx = track.buildPortIndex(map)
  assert.equal(idx.links.size, 0)
  assert.deepEqual(idx.free.map((e) => e.key).sort(), ['m1:in', 'm1:out', 'mT:in', 'mT:out', 'mT:tap-1'].sort())
  const gap = track.analyzeStraightGap(map, 'm1:out')
  assert.equal(gap.status, 'none')
  assert.ok(!(gap.candidates || []).some((c) => JSON.stringify(c).includes('tap-')))
  assert.ok(!JSON.stringify(gap).includes('mT:tap-1'), '近失列表也不把 T 当普通缺口')
  const found = track.findAutoClosures(map)
  assert.equal(found.status, 'none')
  assert.equal(found.candidates.length, 0)
})

test('普通放置若会顺带占用/改变空 T 则拒绝；ToFill 自动补位跳过该位姿', () => {
  const m1 = straight('m1', { length: 1200, taps: [tapAt(300, 1)] }) // T world (0,0,300) 朝 +X
  const m2 = straight('m2', { x: 700, z: 300, rot: PI / 2, length: 200 }) // in world (600,0,300) 朝 -X，自由
  const map = [m1, m2]
  const snapshot = clone(map)
  const beforeIndex = track.buildPortIndex(map)
  assert.equal(beforeIndex.links.size, 0)
  const fit = track.placeModuleAtPortWithFit('straight', { length: 600 }, 'm2:in', map)
  assert.equal(fit.status, 'rejected')
  assert.equal(fit.reason, 'tap-conflict')
  assert.deepEqual(fit.tapConflictKeys, ['m1:tap-1'])
  assert.deepEqual(clone(map), snapshot)
  const m2in = track.worldPorts(m2).find((p) => p.id === 'in')
  assert.equal(track.placeModuleAtPortToFill('straight', { length: 600 }, m2in.world, m2in.dir, map), null, '唯一会吃掉 T 的位姿必须被跳过')
  assert.equal(track.buildPortIndex(map).links.size, 0, '拒绝/补位尝试不改图')
})

test('自动缩短带 tap 直轨明确拒绝 taps-attached；不改输入', () => {
  const m1 = straight('m1', { length: 1200, taps: [tapAt(0, 1)] })
  const m2 = straight('m2', { z: 800, length: 400 })
  const m3 = straight('m3', { z: -797, length: 400 }) // out 朝 +Z，距 m1:in 3mm，会诱发缩短
  const map = [m1, m2, m3]
  const snapshot = clone(map)
  const before = track.buildPortIndex(map)
  assert.ok(hasPair(before, 'm1:out', 'm2:in'))
  const analysis = track.analyzeAutoCloseGap(map, 'm1:in', 'm3:out')
  assert.equal(analysis.status, 'rejected')
  assert.equal(analysis.code, 'taps-attached')
  const closed = track.autoCloseGap(map, 'm1:in', 'm3:out')
  assert.equal(closed.status, 'rejected')
  assert.equal(closed.code, 'taps-attached')
  assert.equal(closed.instances[0], m1)
  assert.deepEqual(clone(map), snapshot)
})

test('taps 序列化往返与严格校验：无 taps/null/[] 兼容旧图，工位净距等非法 taps 报具体错误', () => {
  // 1) 无 taps 的旧图输出不带 taps 字段，反序列化不带属性。
  const defaultMap = track.createDefaultMap()
  const data0 = track.serializeMap(defaultMap)
  assert.ok(!JSON.stringify(data0.modules).includes('"taps"'))
  const parsed0 = track.parseMap(data0)
  assert.equal(parsed0.error, null)
  assert.ok(parsed0.instances.every((i) => !Object.prototype.hasOwnProperty.call(i, 'taps')))

  // 2) 带 T 与支线的新图：坐标/角度精度、往返幂等、解析后 links 与路线不变。
  const m1 = straight('m1', { station: { key: 'A', offset: -300 }, taps: [tapAt(0, 1)] })
  const m2 = straight('m2', { z: -900, length: 600 })
  const m3 = straight('m3', { z: 900, length: 600 })
  const m4 = straight('m4', { x: 450, z: 0, rot: PI / 2, length: 500 })
  const ready = track.previewTapBranch([m1, m2, m3, m4], { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(ready.status, 'ready')
  const data = track.serializeMap(ready.instances)
  assert.equal(data.version, 1)
  const m1mod = data.modules.find((m) => m.id === 'm1')
  assert.deepEqual(m1mod.taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.ok(m1mod.station.key === 'A')
  const parsed = track.parseMap(data)
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances.find((i) => i.id === 'm1').taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.ok(!Object.prototype.hasOwnProperty.call(parsed.instances.find((i) => i.id === 'm2'), 'taps'))
  const dataAgain = track.serializeMap(parsed.instances)
  assert.deepEqual(dataAgain, data)
  assert.deepEqual(track.buildPortIndex(parsed.instances).links, track.buildPortIndex(ready.instances).links)
  assert.deepEqual(track.buildRouteFromMap(parsed.instances), track.buildRouteFromMap(ready.instances))

  // 3) 高精度默认（去 taps）与旧 serializeMap 输出一致：round6 坐标 / round10 旋转。
  const tapR = straight('mR', { x: 0.123456789, z: -0.987654321, rot: 0.1234567890123, length: 1200, taps: [tapAt(100.1234567, 1)] })
  const serialized = track.serializeMap([tapR]).modules[0]
  assert.deepEqual(serialized.taps, [{ portId: 'tap-1', z: 100.123457, side: 1 }])
  assert.equal(serialized.x, 0.123457)
  assert.equal(serialized.z, -0.987654)
  assert.equal(serialized.rot, 0.123456789)
  // 与正式 serializeMap 去掉 taps 后的常规字段逐项一致。
  const { taps: _ignored, ...serializedNoTaps } = serialized
  assert.deepEqual(serializedNoTaps, track.serializeMap([{ ...tapR, taps: undefined }]).modules[0])

  // 4) 解析边界：null/[] 等价旧图，只允许直轨，工位净距、端净距、间距、side/z 都有明确错误。
  const base = { id: 's1', moduleId: 'straight', name: '直轨', params: { length: 1200 }, x: 0, y: 0, z: 0, rot: 0, station: { key: 'A', offset: -300 }, taps: [{ portId: 'tap-1', z: 0, side: 1 }] }
  const parseOne = (module) => track.parseMap(JSON.stringify({ version: 1, modules: [module] }))
  const good = parseOne(base)
  assert.equal(good.error, null)
  assert.deepEqual(good.instances[0].taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.deepEqual(good.instances[0].station, { key: 'A', offset: -300 })
  const withoutTaps = clone(base)
  delete withoutTaps.taps
  const refNoTaps = parseOne(withoutTaps)
  assert.equal(refNoTaps.error, null)
  assert.ok(!Object.prototype.hasOwnProperty.call(refNoTaps.instances[0], 'taps'))
  for (const rawTaps of [undefined, null, []]) {
    const res = parseOne({ ...base, taps: rawTaps })
    assert.equal(res.error, null)
    assert.ok(!Object.prototype.hasOwnProperty.call(res.instances[0], 'taps'))
    assert.deepEqual(res.instances, refNoTaps.instances, `taps=${JSON.stringify(rawTaps)} 与旧图等价`)
  }
  // 非直轨即使 taps:[] 也拒绝；直轨 null/[] 视为无 taps。
  const curve = parseOne({ id: 'c1', moduleId: 'curve-left', name: '弯轨', params: {}, x: 0, z: 0, taps: [] })
  assert.ok(curve.error && curve.error.includes('只有直轨'))
  assert.equal(curve.instances, null)
  const nonArray = parseOne({ ...base, taps: { portId: 'tap-1', z: 0, side: 1 } })
  assert.ok(nonArray.error && nonArray.error.includes('taps 必须是数组'))
  const badPortId = parseOne({ ...base, taps: [{ portId: 't1', z: 0, side: 1 }] })
  assert.ok(badPortId.error && badPortId.error.includes('tap-'))
  const badSide = parseOne({ ...base, taps: [{ portId: 'tap-1', z: 0, side: 0 }] })
  assert.ok(badSide.error && badSide.error.includes('side'))
  const badZ = parseOne({ ...base, taps: [{ portId: 'tap-1', z: null, side: 1 }] })
  assert.ok(badZ.error && badZ.error.includes('z'))
  const duplicate = parseOne({ ...base, taps: [{ portId: 'tap-1', z: 200, side: 1 }, { portId: 'tap-1', z: -200, side: -1 }] })
  assert.ok(duplicate.error && duplicate.error.includes('重复'))
  const tooClose = parseOne({ ...base, taps: [{ portId: 'tap-1', z: -100, side: 1 }, { portId: 'tap-2', z: 50, side: -1 }] })
  assert.ok(tooClose.error && tooClose.error.includes('小于最小间距 200'))
  const nearEdge = parseOne({ ...base, taps: [{ portId: 'tap-1', z: 500.001, side: 1 }] })
  assert.ok(nearEdge.error && nearEdge.error.includes('超出允许中段范围'))
  const atEdgeValid = parseOne({ ...base, station: null, taps: [{ portId: 'tap-1', z: 500, side: 1 }] })
  assert.equal(atEdgeValid.error, null, '500mm 恰好距端 100mm 合法')
  // 工位中心 -300，T 在 z=-220 相距 80<100 → 拒绝；z=-190 相距 110 合法。
  const nearStation = parseOne({ ...base, station: { key: 'A', offset: -300 }, taps: [{ portId: 'tap-1', z: -220, side: 1 }, { portId: 'tap-2', z: 100, side: 1 }] })
  assert.ok(nearStation.error && nearStation.error.includes('距工位「A」中心') && nearStation.error.includes('100 mm'))
  const stationOk = parseOne({ ...base, station: { key: 'A', offset: -300 }, taps: [{ portId: 'tap-1', z: -190, side: 1 }, { portId: 'tap-2', z: 100, side: 1 }] })
  assert.equal(stationOk.error, null)
})

test('路线回退保留旧跳段并只标实际经过工位：删除 m4/m18 后原无 T 无解，T 支线经 m19 跨接跳段闭合', () => {
  const d = track.createDefaultMap().filter((i) => i.id !== 'm4' && i.id !== 'm18')
  assert.equal(track.buildRouteFromMap(d), null, '无 T 基线确实无闭环，确保走回退')
  const plan = track.previewTapBranch(d, { type: 'tap', instanceId: 'm5', z: -5 }, { type: 'tap', instanceId: 'm6', z: 1702 })
  assert.equal(plan.status, 'ready')
  assert.equal(plan.branchId, 'm20')
  closeTo(plan.length, 1727.8, 1e-4)
  const route = track.buildRouteFromMap(plan.instances)
  assert.ok(route, 'T 回退应找到闭环')
  assert.deepEqual(route.steps.map((s) => `${s.instanceId}:${s.variantId}`), [
    'm1:through', 'm17:a', 'm2:through', 'm19:cross-b-a',
    'm5:tap-in-tap-1', 'm20:through', 'm6:tap-in-tap-1',
    'm15:through', 'm9:through', 'm16:through'
  ])
  assert.equal(route.jumps.length, 1, '仍保留 m19 的跨接跳段')
  assert.equal(route.jumps[0].x, 2200)
  assert.equal(route.jumps[0].z, 0)
  assert.deepEqual(route.jumps[0].to, { x: 2200, z: 972.2 })
  assert.deepEqual(route.jumps[0].bridge, { from: 1, to: 0 })
  assert.equal(route.jumps[0].instanceIndex, plan.instances.findIndex((i) => i.id === 'm19'))
  assert.equal(route.segments.filter((s) => s.kind === 'jump').length, 1)
  assert.equal(route.length, 12810.183175279828)
  // 采样：跳段前在 b 侧 z=0，跳段后在 a 侧 z=972.2。
  const before = track.sampleMapRoute(route, route.jumps[0].s - 10)
  const after = track.sampleMapRoute(route, route.jumps[0].s + 10)
  closeTo(before.z, 0, 1e-9, '跳段前')
  closeTo(after.z, 972.2, 1e-9, '跳段后')
  // 环线只经过 P（m1）；m5 的 A 工位在 x=3150，位于 T 分流之后的直行段，本次经 T 绕行不经过它。
  assert.deepEqual(route.stationMarks.map((m) => m.key), ['P'])
  assert.equal(route.marks.P.s, route.stationMarks[0].s)
  assert.equal(route.stationMarks.some((m) => m.key === 'A' || m.key === 'B'), false)
  // 同一张图走薄封装别名结果一致；无 T 版本保持未改动。
  assert.deepEqual(tap.buildTapRoute(plan.instances), route)
  assert.deepEqual(track.buildRouteFromMap(track.createDefaultMap()).length, 14352.566350559657)
})
