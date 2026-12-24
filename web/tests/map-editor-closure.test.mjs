import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeAutoCloseGap,
  analyzeStraightGap,
  autoCloseGap,
  buildPortIndex,
  buildRouteFromMap,
  createDefaultMap,
  findAutoClosures,
  fitStraightToGap,
  getModule,
  nextInstanceId,
  parseMap,
  placeModuleAtPortWithFit,
  resolveParams,
  serializeMap,
  stationWorld,
  updateInstanceParamsWithLinkage,
  updateStraightLengthWithOpenPort,
  worldPorts
} from '../src/components/track-models/trackRegistry.js'

const STRAIGHT = getModule('straight')
const DEFAULT_LENGTH = resolveParams(STRAIGHT, {}).length
const PI_2 = Math.PI / 2
const EPS = 1e-6
const ROUNDTRIP_EPS = 5e-6

const clone = (value) => JSON.parse(JSON.stringify(value))
const byId = (instances, id) => instances.find((item) => item.id === id)
const snapshot = (instances) => JSON.stringify(instances)

function straight(id, { x, z, rot = PI_2, length = 400, name = id, station = null } = {}) {
  return { id, moduleId: 'straight', name, x, y: 0, z, rot, params: { length }, station }
}

function entry(index, key) {
  const value = index.entries.find((item) => item.key === key)
  assert.ok(value, `端口 ${key} 应存在`)
  return value
}

function pairSet(instances) {
  const { links } = buildPortIndex(instances)
  const pairs = new Set()
  for (const [a, b] of links) pairs.add(a < b ? `${a}\u0001${b}` : `${b}\u0001${a}`)
  return pairs
}

function maxPairResidual(instances) {
  const index = buildPortIndex(instances)
  let max = 0
  for (const [a, b] of index.links) {
    if (a > b) continue
    const ea = entry(index, a)
    const eb = entry(index, b)
    max = Math.max(max, Math.hypot(
      ea.world.x - eb.world.x,
      ea.world.y - eb.world.y,
      ea.world.z - eb.world.z
    ))
  }
  return max
}

function assertOldPairsKept(before, after) {
  const afterPairs = pairSet(after)
  for (const pair of pairSet(before)) assert.ok(afterPairs.has(pair), `旧配对 ${pair} 应保留`)
}

function endpointError(index, a, b) {
  const ea = entry(index, a)
  const eb = entry(index, b)
  return Math.hypot(ea.world.x - eb.world.x, ea.world.y - eb.world.y, ea.world.z - eb.world.z)
}

function applyPlacement(instances, result) {
  assert.ok(result.status === 'fitted' || result.status === 'placed')
  const instance = {
    id: nextInstanceId(instances),
    moduleId: 'straight',
    name: STRAIGHT.name,
    params: { ...result.params },
    x: result.pose.x,
    y: result.pose.y,
    z: result.pose.z,
    rot: result.pose.rot,
    station: null
  }
  return { instance, instances: [...instances, instance] }
}

function roundTrip(instances) {
  const text = JSON.stringify(serializeMap(instances))
  const parsed = parseMap(text)
  assert.equal(parsed.error, null)
  return { instances: parsed.instances, text }
}

/** 两个固定直轨夹出一个相向同轴的空闲缺口。 */
function stubGap(gap, { lateral = 0, z = 1000 } = {}) {
  const a = straight('a', { x: 0, z, length: 400 })
  const b = straight('b', { x: 200 + gap + 150, z: z + lateral, length: 300 })
  return [a, b]
}

test('默认地图：21 组真实连接闭环可运行，导出再导入保持配对和精度', () => {
  const map = createDefaultMap()
  assert.equal(map.length, 19)
  const index = buildPortIndex(map)
  assert.equal(index.free.length, 0)
  assert.equal(index.links.size / 2, 21)
  const route = buildRouteFromMap(map)
  assert.ok(route && route.length > 14000, '默认地图应生成可运行闭环路线')
  assert.ok(maxPairResidual(map) < EPS)

  const { instances: imported } = roundTrip(map)
  assert.equal(imported.length, 19)
  assert.deepEqual(imported.map((item) => [item.id, item.moduleId, item.name]), map.map((item) => [item.id, item.moduleId, item.name]))
  assert.deepEqual([...pairSet(imported)].sort(), [...pairSet(map)].sort())
  assert.equal(buildPortIndex(imported).free.length, 0)
  const importedRoute = buildRouteFromMap(imported)
  assert.ok(importedRoute)
  assert.ok(Math.abs(importedRoute.length - route.length) < ROUNDTRIP_EPS)
  assert.ok(maxPairResidual(imported) < ROUNDTRIP_EPS)
  // 导入导出只对坐标和角度做有限位数的舍入，模块参数及其余属性必须原样保留。
  for (const id of ['m11', 'm12', 'm13', 'm14', 'm15', 'm16', 'm17', 'm18', 'm19']) {
    const before = byId(map, id)
    const after = byId(imported, id)
    for (const key of ['id', 'moduleId', 'name', 'params', 'station']) {
      assert.deepEqual(after[key], before[key], `${id}.${key} 不应被序列化改写`)
    }
    for (const key of ['x', 'y', 'z']) assert.ok(Math.abs(after[key] - before[key]) < 1e-6, `${id}.${key}`)
    assert.ok(Math.abs(after.rot - before.rot) < 1e-9, `${id}.rot`)
  }
})

test('内置 79 mm 短轨：删除后按真实缺口精确补齐，恢复原闭环且不改入参', () => {
  const map = createDefaultMap()
  const baselineLength = buildRouteFromMap(map).length
  assert.equal(byId(map, 'm7').params.length, 79)
  assert.ok(79 < STRAIGHT.params.length.min, '短轨应低于普通手动下限')
  const before = snapshot(map)
  const no7 = map.filter((item) => item !== byId(map, 'm7'))
  assert.equal(snapshot(map), before, '准备场景不应改动原地图')
  assert.equal(buildPortIndex(no7).free.length, 2)

  const analysis = analyzeStraightGap(no7, 'm18:a', 0)
  assert.equal(analysis.status, 'ready')
  assert.equal(analysis.candidates[0].portKey, 'm14:exit')
  assert.ok(Math.abs(analysis.candidates[0].length - 79) < EPS)
  const no7Before = snapshot(no7)
  const placed = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'm18:a', no7)
  assert.equal(snapshot(no7), no7Before, '拟合分析不应修改地图')
  assert.equal(placed.status, 'fitted')
  assert.equal(placed.targetClosed, true)
  assert.ok(Math.abs(placed.params.length - 79) < EPS, '应按实测 79 mm 而不是默认 1200 mm')
  assert.equal(placed.freeCountAfter, 0)
  assert.equal(placed.fullClosed, true)
  assert.ok(placed.fit.maxError < EPS)

  const { instance, instances: closed } = applyPlacement(no7, placed)
  const after = buildPortIndex(closed)
  assert.equal(after.free.length, 0)
  assert.equal(after.links.get('m18:a'), `${instance.id}:in`)
  assert.equal(after.links.get(`${instance.id}:in`), 'm18:a')
  assert.equal(after.links.get(`${instance.id}:out`), 'm14:exit')
  assert.equal(after.links.get('m14:exit'), `${instance.id}:out`)
  assert.ok(maxPairResidual(closed) < EPS)
  const route = buildRouteFromMap(closed)
  assert.ok(route && Math.abs(route.length - baselineLength) < EPS)
  assert.match(placed.message, /79 mm/)
  assert.match(placed.message, /短轨精确补缺/)
})

test('先导出再导入的完整闭环：仍可删除短轨并按小数毫米缺口重闭', () => {
  const original = createDefaultMap()
  const baselineLength = buildRouteFromMap(original).length
  const { instances: imported } = roundTrip(original)
  assert.equal(buildPortIndex(imported).free.length, 0, '重导入后原共线端口必须仍成对连接')
  const no7 = imported.filter((item) => item.id !== 'm7')
  const gap = analyzeStraightGap(no7, 'm18:a', 0)
  assert.equal(gap.status, 'ready')
  assert.ok(Math.abs(gap.candidates[0].length - 79) < ROUNDTRIP_EPS)
  const placed = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'm18:a', no7)
  assert.equal(placed.status, 'fitted')
  assert.ok(Math.abs(placed.params.length - 79) < ROUNDTRIP_EPS)
  const { instances: closed } = applyPlacement(no7, placed)
  assert.equal(placed.fullClosed, true)
  assert.equal(buildPortIndex(closed).free.length, 0)
  const route = buildRouteFromMap(closed)
  assert.ok(route && Math.abs(route.length - baselineLength) < 2e-5)

  const { instances: reimported } = roundTrip(closed)
  assert.deepEqual([...pairSet(reimported)].sort(), [...pairSet(closed)].sort())
  assert.equal(buildPortIndex(reimported).free.length, 0)
  assert.ok(maxPairResidual(reimported) < ROUNDTRIP_EPS)
  assert.ok(Math.abs(byId(reimported, 'm20').params.length - placed.params.length) < 1e-9)
})

test('小数毫米缺口：自动补齐、端点残差与序列化重导入均保真', () => {
  const gap = 650.123456
  const map = stubGap(gap)
  const before = snapshot(map)
  const analysis = analyzeStraightGap(map, 'a:out', 0)
  assert.equal(analysis.status, 'ready')
  assert.ok(Math.abs(analysis.candidates[0].length - gap) < EPS)
  const placed = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', map)
  assert.equal(snapshot(map), before)
  assert.equal(placed.status, 'fitted')
  assert.ok(Math.abs(placed.params.length - gap) < EPS)
  assert.ok(placed.params.length !== Math.round(placed.params.length), '应保留小数毫米')
  assert.ok(placed.fit.entryError < EPS && placed.fit.farError < EPS && placed.fit.maxError < EPS)
  const { instance, instances: afterAdd } = applyPlacement(map, placed)
  const index = buildPortIndex(afterAdd)
  assert.equal(index.free.length, 2, '仅目标缺口闭合；两侧固定端仍空闲')
  assert.equal(placed.targetClosed, true)
  assert.equal(placed.fullClosed, false)
  assert.equal(endpointError(index, 'a:out', `${instance.id}:in`), placed.fit.entryError)
  assert.ok(endpointError(index, 'a:out', `${instance.id}:in`) < EPS)
  assert.ok(endpointError(index, `${instance.id}:out`, 'b:in') < EPS)
  assert.match(placed.message, /端点最大误差 0 mm/)

  const { instances: imported } = roundTrip(afterAdd)
  assert.deepEqual([...pairSet(imported)].sort(), [...pairSet(afterAdd)].sort())
  assert.equal(buildPortIndex(imported).free.length, 2)
  assert.ok(maxPairResidual(imported) < ROUNDTRIP_EPS)
  assert.ok(Math.abs(byId(imported, instance.id).params.length - gap) < 1e-9)
  assert.ok(Math.abs(byId(imported, instance.id).x - instance.x) <= 5e-7 + 1e-12)
  assert.ok(Math.abs(byId(imported, instance.id).z - instance.z) <= 5e-7 + 1e-12)
})

test('直轨自动补缺拒绝过短、过长和歧义，且不静默退回默认长；显式普通延伸仍可用', () => {
  for (const [label, gap, reason] of [['过短', 0.9, 'out-of-range'], ['过长', 10000.5, 'out-of-range']]) {
    const map = stubGap(gap)
    const before = snapshot(map)
    const rejected = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', map)
    assert.equal(rejected.status, 'rejected', label)
    assert.equal(rejected.reason, reason, label)
    assert.match(rejected.message, /未添加模块/)
    assert.match(rejected.message, /按指定长度/)
    assert.equal(snapshot(map), before)
    assert.equal(byId(map, 'a').params.length, 400, `${label}后不应悄悄改长原模块`)
    assert.equal(map.length, 2)

    const forced = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', map, { forceExtend: true })
    assert.equal(forced.status, 'placed', `${label}:显式普通延伸`)
    assert.equal(forced.reason, 'forced-ordinary')
    assert.equal(forced.params.length, DEFAULT_LENGTH, '普通延伸应使用用户给定的默认轨长')
    assert.equal(forced.targetClosed, false)
    assert.match(forced.message, /仅接上起点一端/)
    assert.equal(snapshot(map), before, '放置函数仍不应修改入参')
  }

  // 同一源端口前方有两个相向同轴的空闲端口：不能猜一个。
  const ambiguous = [
    straight('a', { x: 0, z: 1000, length: 400 }),
    straight('b', { x: 650, z: 1000, length: 300 }),
    straight('c', { x: 1050, z: 1000, length: 300 })
  ]
  assert.equal(buildPortIndex(ambiguous).links.size, 0, '三个独立固定轨之间不应已有连接')
  const before = snapshot(ambiguous)
  const analysis = analyzeStraightGap(ambiguous, 'a:out', 0)
  assert.equal(analysis.status, 'ambiguous')
  assert.equal(analysis.candidates.length, 2)
  assert.match(analysis.message, /b:in/)
  assert.match(analysis.message, /c:in/)
  assert.match(analysis.message, /无法判断目标/)
  const rejected = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', ambiguous)
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.reason, 'ambiguous')
  assert.match(rejected.message, /按指定长度/)
  assert.equal(snapshot(ambiguous), before)
  const forced = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', ambiguous, { forceExtend: true })
  assert.equal(forced.status, 'placed')
  assert.equal(forced.reason, 'forced-ordinary')
  assert.equal(forced.params.length, DEFAULT_LENGTH)
  assert.equal(forced.targetClosed, false)
})

test('非相向同轴缺口不冒充拟合：给出角度/横向偏差，明确未闭合', () => {
  const lateralMap = stubGap(500, { lateral: 2 })
  const lateral = analyzeStraightGap(lateralMap, 'a:out', 0)
  assert.equal(lateral.status, 'none')
  assert.ok(Math.abs(lateral.nearest.lateral - 2) < 1e-3)
  assert.match(lateral.message, /没有可自动补齐/)
  assert.match(lateral.message, /横向偏差/)
  assert.match(lateral.message, /要求相向/)

  // 角度偏 1°：同样不允许用连接容差硬连。
  const angledMap = stubGap(500)
  angledMap[1] = straight('b', { x: 200 + 500 * Math.cos(Math.PI / 180) + 150, z: 1000 + 500 * Math.sin(Math.PI / 180), rot: PI_2 + Math.PI / 180, length: 300 })
  const angled = analyzeStraightGap(angledMap, 'a:out', 0)
  assert.equal(angled.status, 'none')
  assert.ok(angled.nearest.angleDeg > 0.9 && angled.nearest.angleDeg < 1.1)
  assert.match(angled.message, /方向夹角/)

  const before = snapshot(lateralMap)
  const placed = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'a:out', lateralMap)
  assert.equal(placed.status, 'placed')
  assert.equal(placed.reason, 'no-coaxial-partner')
  assert.equal(placed.targetClosed, false)
  // a、b 原有四个空闲口；新件只连住 a:out 一端，另一端空闲，故仍为四个。
  assert.equal(placed.freeCountAfter, 4)
  assert.match(placed.message, /目标缺口未闭合/)
  assert.equal(snapshot(lateralMap), before)
})

test('已有直轨“按缺口补齐”：只延长自由端，已连端及相邻模块不动（含小数毫米）', () => {
  const a = straight('a', { x: 0, z: 1000, length: 400 })
  const c = straight('c', { x: 800, z: 1000, length: 1200 }) // c:in=200 接 a:out；c:out=1400 空闲
  const b = straight('b', { x: 1400 + 500.123 + 150, z: 1000, length: 300 }) // b:in=1900.123
  const map = [a, c, b]
  const start = buildPortIndex(map)
  assert.equal(start.links.get('a:out'), 'c:in')
  assert.equal(start.links.get('c:out'), undefined)
  assert.equal(start.links.size / 2, 1)
  const oldC = clone(byId(map, 'c'))
  const oldA = clone(a)
  const oldB = clone(b)
  const before = snapshot(map)
  const analysis = analyzeStraightGap(map, 'c:out', 1200)
  assert.equal(analysis.status, 'ready')
  assert.ok(Math.abs(analysis.candidates[0].length - 1700.123) < EPS)
  const result = fitStraightToGap(map, 'c')
  assert.equal(snapshot(map), before, '失败或成功都不应原地修改')
  assert.equal(result.status, 'fitted')
  assert.equal(result.mode, 'extend')
  assert.ok(Math.abs(result.length - 1700.123) < EPS)
  assert.ok(Math.abs(result.delta - 500.123) < EPS)
  assert.equal(result.targetClosed, true)
  assert.equal(result.freeCountAfter, 2)
  const updated = byId(result.instances, 'c')
  assert.ok(Math.abs(updated.params.length - 1700.123) < EPS)
  // 旧件中心 800，自由端朝 +X；长度增加 500.123 mm，中心只向自由端移动一半。
  assert.ok(Math.abs(updated.x - 1050.0615) < 1e-6)
  assert.ok(Math.abs(updated.z - oldC.z) < 1e-9, '横向中心不随长度改变')
  assert.equal(updated.rot, oldC.rot)
  assert.deepEqual(byId(result.instances, 'a'), oldA)
  assert.deepEqual(byId(result.instances, 'b'), oldB)
  assert.ok(Math.abs(entry(buildPortIndex(result.instances), 'a:out').world.x - 200) < EPS, '已连端保持原位')
  assert.ok(result.fit.maxError < EPS)
  assert.match(result.message, /已保持「c」已连端不动/)
  assert.match(result.message, /1700\.123 mm/)
})

test('已闭环直轨拒绝再补齐；失配或歧义时保持原位并给修复路径', () => {
  const closed = createDefaultMap()
  const beforeClosed = snapshot(closed)
  const already = fitStraightToGap(closed, 'm1')
  assert.equal(already.status, 'rejected')
  assert.equal(already.reason, 'already-closed')
  assert.match(already.message, /两端均已连接/)
  assert.equal(snapshot(closed), beforeClosed)
  assert.equal(already.instances, closed)

  // 自由端前方只有偏轴端口：拒绝，不能借 0.8 mm 连接容差硬拉过去。
  const misaligned = [straight('a', { x: 0, z: 1000, length: 400 }), straight('b', { x: 1400 + 500 + 150, z: 1002, length: 300 })]
  const c = straight('c', { x: 800, z: 1000, length: 1200 })
  misaligned.push(c) // a:out(200)↔c:in；c:out=1400，距 b:in=1900 但横向偏 2 mm
  const before = snapshot(misaligned)
  const rejected = fitStraightToGap(misaligned, 'c')
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.reason, 'none')
  assert.match(rejected.message, /无法补齐/)
  assert.match(rejected.message, /横向偏差/)
  assert.match(rejected.message, /删除该直轨后选择「自动补齐缺口」并点击目标空闲端口/)
  assert.equal(snapshot(misaligned), before)
  assert.equal(rejected.instances, misaligned)
})

test('旧 bug 遗留的错位直轨（两端均断）可重新摆回唯一缺口并恢复原长', () => {
  const bad = createDefaultMap().map((item) => item.id === 'm1'
    ? { ...item, params: { length: 1250 } } // 旧版只改参数未联动：中心不动导致两端各错位 27 mm
    : item)
  const beforeBad = buildPortIndex(bad)
  assert.equal(beforeBad.free.length, 4)
  assert.equal(beforeBad.links.get('m1:in'), undefined)
  assert.equal(beforeBad.links.get('m1:out'), undefined)
  assert.equal(buildRouteFromMap(bad), null, '断开后不能继续当作完整闭环运行')
  const before = snapshot(bad)
  const result = fitStraightToGap(bad, 'm1')
  assert.equal(snapshot(bad), before, '修复不应修改入参')
  assert.equal(result.status, 'fitted')
  assert.equal(result.mode, 'repair')
  assert.ok(Math.abs(result.length - 1196) < EPS)
  assert.ok(Math.abs(result.oldLength - 1250) < EPS)
  assert.equal(result.freeCountAfter, 0)
  assert.equal(result.fullClosed, true)
  assert.deepEqual(result.changedIds, ['m1'])
  assert.equal(result.stationIssues.length, 0)
  assert.ok(result.fit.maxError < EPS)
  const repaired = byId(result.instances, 'm1')
  assert.equal(repaired.station.key, 'P')
  assert.equal(repaired.station.offset, -348)
  assert.ok(Math.abs(repaired.x - -202) < 1e-6)
  assert.ok(Math.abs(repaired.z) < 1e-6)
  for (const original of bad) {
    if (original.id !== 'm1') assert.deepEqual(byId(result.instances, original.id), original)
  }
  const after = buildPortIndex(result.instances)
  assert.ok(after.links.has('m1:in') && after.links.has('m1:out'))
  assert.ok(maxPairResidual(result.instances) < EPS)
  assert.ok(buildRouteFromMap(result.instances))
  assert.match(result.message, /已将错位直轨「北线西段」移回唯一空闲缺口并精确补齐/)

  // 内置短轨 m7 被搬离两端后，也应按原 79 mm 缺口摆回，而不是恢复成 1200 mm。
  const moved7 = createDefaultMap().map((item) => item.id === 'm7' ? { ...item, x: item.x + 1000, z: item.z + 500 } : item)
  assert.equal(buildPortIndex(moved7).free.length, 4)
  const restore7 = fitStraightToGap(moved7, 'm7')
  assert.equal(restore7.status, 'fitted')
  assert.equal(restore7.mode, 'repair')
  assert.ok(Math.abs(restore7.length - 79) < EPS)
  assert.equal(restore7.fullClosed, true)
  assert.ok(buildRouteFromMap(restore7.instances))
})

test('歧义错位直轨：多组相向同轴候选时拒绝修复且不移动任何模块', () => {
  const ambiguous = [
    straight('a', { x: 0, z: 1000, length: 400 }),
    straight('b', { x: 650, z: 1000, length: 300 }),
    straight('c', { x: 1050, z: 1000, length: 300 }),
    straight('x', { x: 5000, z: 5000, rot: 0.37, length: 1200 })
  ]
  const before = snapshot(ambiguous)
  const result = fitStraightToGap(ambiguous, 'x')
  assert.equal(result.status, 'rejected')
  assert.equal(result.reason, 'ambiguous')
  assert.match(result.message, /无法自动修正错位直轨/)
  assert.match(result.message, /目标不唯一/)
  assert.match(result.message, /请删除该直轨/)
  assert.equal(snapshot(ambiguous), before)
  assert.equal(result.instances, ambiguous)
})

test('闭环改长：位移约束不一致时整次拒绝，保留原尺寸/位置/全部连接', () => {
  const map = createDefaultMap()
  const before = snapshot(map)
  const result = updateInstanceParamsWithLinkage(map, 'm1', { length: 1250 })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'linkage-conflict')
  assert.deepEqual(result.changedIds, [])
  assert.deepEqual(result.moved, [])
  assert.equal(result.instances, map)
  assert.equal(snapshot(map), before)
  assert.match(result.message, /会破坏已有连接/)
  assert.match(result.message, /闭环\/多路径/)
  assert.match(result.message, /相差 54 mm/)
  assert.match(result.message, /先删除环上一段直轨/)
  // 提示必须指向当前界面真实存在的按钮，不能要求用户找已改名的「按缺口补齐」。
  assert.match(result.message, /「同轴精确补齐（可选）」/)
  assert.doesNotMatch(result.message, /按缺口补齐/)
  // 其余可编辑直轨同样不能在闭环里静默拉扯。
  for (const id of ['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10']) {
    const rejected = updateInstanceParamsWithLinkage(map, id, { length: byId(map, id).params.length + 10 })
    assert.equal(rejected.ok, false, `${id} 在完整闭环上应被拒绝`)
    assert.equal(rejected.code, 'linkage-conflict')
  }
  assert.equal(snapshot(map), before)
})

test('闭环改长后可明确保留一端、打开另一端并重新闭合', () => {
  const map = createDefaultMap()
  const before = buildPortIndex(map)
  const selected = byId(map, 'm1')
  assert.equal(selected.moduleId, 'straight')
  assert.ok(before.links.has('m1:in') && before.links.has('m1:out'))

  const opened = updateStraightLengthWithOpenPort(map, 'm1', selected.params.length - 50, 'in')
  assert.equal(opened.ok, true, opened.message)
  assert.equal(opened.code, 'opened-port')
  assert.equal(byId(opened.instances, 'm1').params.length, selected.params.length - 50)
  assert.equal(buildPortIndex(opened.instances).links.get('m1:in'), before.links.get('m1:in'))
  assert.equal(buildPortIndex(opened.instances).links.has('m1:out'), false)
  assert.equal(buildPortIndex(opened.instances).free.length, before.free.length + 2)
  assert.equal(buildRouteFromMap(opened.instances), null)

  const closed = autoCloseGap(opened.instances, 'm1:out', before.links.get('m1:out'))
  assert.equal(closed.status, 'closed', closed.message)
  assert.equal(closed.targetClosed, true)
  assert.equal(buildPortIndex(closed.instances).links.get('m1:out'), `${closed.addedInstance.id}:in`)
  assert.equal(closed.runnable, true)
  assert.equal(buildRouteFromMap(closed.instances) != null, true)
})

test('分段铺轨显示同轴缺口，手输长度不被补齐，改长时两种接入方向都可固定已接端', () => {
  const base = createDefaultMap().filter(item => item.id !== 'm1')
  for (const target of ['m16:exit', 'm17:common']) {
    for (const entryPortId of ['in', 'out']) {
      const placed = placeModuleAtPortWithFit('straight', { length: 300 }, target, base, { forceExtend: true, entryPortId })
      assert.equal(placed.status, 'placed')
      assert.equal(placed.params.length, 300)
      assert.equal(placed.analysis.status, 'ready')
      assert.ok(Math.abs(placed.analysis.candidates[0].length - 1196) < EPS)
      const { instance, instances } = applyPlacement(base, placed)
      const before = snapshot(instances)
      const resize = length => updateInstanceParamsWithLinkage(instances, instance.id, { length }, { keepConnectedEnd: true })
      const changed = resize(350.5)
      assert.ok(changed.ok)
      assert.deepEqual(changed.moved, [])
      assert.deepEqual(changed.instances.slice(0,-1), base)
      assertOldPairsKept(instances, changed.instances)
      assert.ok(Math.abs(changed.gapAdvice.length - 845.5) < EPS)
      const exact = resize(1196)
      assert.ok(exact.ok)
      assert.equal(exact.freeAfter, 0)
      assert.deepEqual(exact.instances.slice(0,-1), base)
      assert.equal(resize(150).code, 'out-of-range')
      assert.equal(resize(300).code, 'unchanged')
      assert.equal(snapshot(instances), before)
    }
  }
})

test('分段铺轨在无对端、坡轨或多个候选时不推断唯一余量', () => {
  const place = (items, slopeDeg=0) => placeModuleAtPortWithFit('straight', { length: 300, slopeDeg }, 'a:out', items, { forceExtend:true })
  const [a,b] = stubGap(1200)
  assert.equal(place([a]).analysis.status, 'none')
  assert.equal(place([a,b], 2).analysis, null)
  const multi = place([a,b,{ ...b, id:'c',x:b.x+700 }])
  assert.equal(multi.status,'placed')
  assert.equal(multi.analysis.status, 'ambiguous')
  assert.equal(multi.params.length,300)
})

test('开放链参数联动：保留全部旧连接，按实测缺口补齐并再次导出导入', () => {
  const map = createDefaultMap()
  const no7 = map.filter((item) => item.id !== 'm7')
  const before = snapshot(no7)
  const oldPairs = pairSet(no7)
  assert.equal(oldPairs.size, 19)
  const result = updateInstanceParamsWithLinkage(no7, 'm3', { length: 1600.125 })
  assert.equal(snapshot(no7), before, '更新不应原地修改入参')
  assert.equal(result.ok, true)
  assert.equal(result.code, 'linked')
  assert.equal(result.params.length, 1600.125)
  assert.equal(byId(result.instances, 'm3').params.length, 1600.125)
  assert.equal(byId(result.instances, 'm3').name, '北线东段')
  assert.ok(result.moved.length > 0)
  assert.equal(result.linkCountBefore, 19)
  assert.equal(result.linkCountAfter, 19)
  assert.ok(result.maxResidual < EPS && result.attachmentResidual < EPS)
  assert.ok(result.moved.every((item) => Math.hypot(item.dx, item.dy, item.dz) > 0))
  assert.ok(result.moved.some((item) => item.id === 'm19'), '分支上的平移台随所在连通分量整体平移')
  assert.equal(result.stationAdjusted, false)
  assert.equal(result.stationIssues.length, 0)
  assert.equal(result.freeBefore, 2)
  assert.equal(result.freeAfter, 2)
  const updated = result.instances
  assert.equal(buildPortIndex(updated).free.length, 2)
  assert.equal(pairSet(updated).size, 19)
  assertOldPairsKept(no7, updated)
  assert.ok(maxPairResidual(updated) < EPS, '联动后所有旧连接端应仍重合')

  // 弯轨/切轨等不可改长件的形状不变；只随所连分量整体平移。
  for (const id of ['m11', 'm12', 'm13', 'm14', 'm15', 'm16', 'm17', 'm18']) {
    const beforeItem = byId(no7, id)
    const afterItem = byId(updated, id)
    assert.equal(afterItem.moduleId, beforeItem.moduleId)
    assert.deepEqual(afterItem.params, beforeItem.params)
    assert.equal(afterItem.rot, beforeItem.rot)
    assert.deepEqual(afterItem.station, beforeItem.station)
  }

  const gap = analyzeStraightGap(updated, 'm18:a', 0)
  assert.equal(gap.status, 'ready')
  assert.ok(Math.abs(gap.candidates[0].length - (79 + 50.125)) < EPS, '开放链整体联动后真实缺口为 129.125 mm')
  assert.equal(result.gapAdvice.status, 'ready')
  assert.ok(Math.abs(result.gapAdvice.length - 129.125) < EPS)
  assert.match(result.message, /19 组原有连接全部保持/)
  assert.match(result.message, /缺口 129\.125 mm/)

  const placed = placeModuleAtPortWithFit('straight', { length: DEFAULT_LENGTH }, 'm18:a', updated)
  assert.equal(placed.status, 'fitted')
  assert.ok(Math.abs(placed.params.length - 129.125) < EPS)
  assert.equal(placed.freeCountAfter, 0)
  assert.equal(placed.fullClosed, true)
  const { instance, instances: closed } = applyPlacement(updated, placed)
  const index = buildPortIndex(closed)
  assert.equal(index.free.length, 0)
  const id = instance.id
  const partnerA = index.links.get('m18:a')
  const partnerB = index.links.get('m14:exit')
  assert.deepEqual(new Set([partnerA, partnerB]), new Set([`${id}:in`, `${id}:out`]))
  assert.ok(endpointError(index, 'm18:a', partnerA) < EPS)
  assert.ok(endpointError(index, 'm14:exit', partnerB) < EPS)
  assert.ok(maxPairResidual(closed) < EPS)
  const route = buildRouteFromMap(closed)
  assert.ok(route)

  // 导出/导入回归：已闭合的映射与新增直轨参数不丢失，重导入仍可直接运行。
  const { instances: imported } = roundTrip(closed)
  assert.equal(buildPortIndex(imported).free.length, 0)
  assert.deepEqual([...pairSet(imported)].sort(), [...pairSet(closed)].sort())
  assert.ok(maxPairResidual(imported) < ROUNDTRIP_EPS)
  assert.equal(byId(imported, 'm3').params.length, 1600.125)
  const importedRoute = buildRouteFromMap(imported)
  assert.ok(importedRoute && Math.abs(importedRoute.length - route.length) < 2e-5)
})

test('改长使缺口失配时：旧连接仍保留，但成功提示明确不能直接补齐并指出偏差', () => {
  const no7 = createDefaultMap().filter((item) => item.id !== 'm7')
  const before = snapshot(no7)
  const result = updateInstanceParamsWithLinkage(no7, 'm8', { length: 1700 })
  assert.equal(snapshot(no7), before)
  assert.equal(result.ok, true)
  assert.equal(result.linkCountAfter, 19)
  assertOldPairsKept(no7, result.instances)
  assert.equal(result.freeAfter, 2)
  assert.ok(result.gapAdvice)
  assert.notEqual(result.gapAdvice.status, 'ready')
  assert.match(result.message, /不能直接以一根直轨精确补齐/)
  assert.doesNotMatch(result.message, /可选择「直轨」→「自动补齐缺口」/)
  assert.match(result.gapAdvice.message, /横向偏差|方向夹角|没有可自动补齐/)
  const index = buildPortIndex(result.instances)
  assert.equal(index.free.length, 2)
  const [a, b] = index.free
  assert.ok(Math.abs(a.world.z - b.world.z) > 1, '两空闲端不再同轴')
  // 失败场景仅验证联动和诊断，不把失配端口误称作闭合。
  assert.ok(result.freeAfter > 0)
})

test('工位随轨长收拢且记录警告；非法值、超范围与平移台开口冲突均原样拒绝', () => {
  const no7 = createDefaultMap().filter((item) => item.id !== 'm7')
  const result = updateInstanceParamsWithLinkage(no7, 'm3', { length: 400 })
  assert.equal(result.ok, true)
  assert.equal(result.stationAdjusted, true)
  assert.deepEqual(byId(result.instances, 'm3').station, { key: 'B', offset: -200 })
  assert.equal(byId(no7, 'm3').station.offset, -255, '原工位偏移不在入参上被改写')
  assert.equal(result.stationIssues.length, 0)
  for (const item of result.instances) {
    if (!item.station) continue
    const length = resolveParams(getModule(item.moduleId), item.params).length
    assert.ok(Math.abs(item.station.offset) <= length / 2 + 1e-9, `${item.id} 工位保持在本轨范围内`)
  }
  assert.match(result.message, /工位偏移已收拢到 ±200 mm 内/)

  const before = snapshot(no7)
  const invalid = updateInstanceParamsWithLinkage(no7, 'm3', { length: 'not-a-number' })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'invalid-number')
  assert.match(invalid.message, /需要有效数字/)
  assert.equal(invalid.instances, no7)
  for (const value of [100, 10001, '', null, Infinity]) {
    const rejected = updateInstanceParamsWithLinkage(no7, 'm3', { length: value })
    assert.equal(rejected.ok, false, `非法或越界值 ${String(value)} 应拒绝`)
    assert.equal(rejected.instances, no7)
  }
  assert.equal(snapshot(no7), before)

  // 内置 79 mm 短轨允许保持原长或继续加长，但不会把可编辑下限从 200 mm 放宽给普通直轨。
  const map = createDefaultMap()
  const unchanged = updateInstanceParamsWithLinkage(map, 'm7', { length: 79 })
  assert.equal(unchanged.ok, true)
  assert.equal(unchanged.code, 'unchanged')
  assert.deepEqual(unchanged.changedIds, [])
  const stillShort = updateInstanceParamsWithLinkage(no7, 'm3', { length: 79 })
  assert.equal(stillShort.ok, false)
  assert.equal(stillShort.code, 'out-of-range')
  assert.match(stillShort.message, /200–10000 mm/)

  // 平移台：缩轨后开口超过「轨长 − 20」必须拒绝；合法修改保持四端口模块及所有连接。
  const beforeT1 = snapshot(map)
  const badT1 = updateInstanceParamsWithLinkage(map, 'm19', { length: 610 })
  assert.equal(badT1.ok, false)
  assert.equal(badT1.code, 'param-conflict')
  assert.match(badT1.message, /轨长 − 20 mm/)
  assert.equal(snapshot(map), beforeT1)
  checkTranslationLengthRejected(map, 610)
  // 完整闭环上合法的 T1 改长也不能靠挪动唯一一块造成断口。
  const closedT1 = updateInstanceParamsWithLinkage(map, 'm19', { length: 900 })
  assert.equal(closedT1.ok, false)
  assert.equal(closedT1.code, 'linkage-conflict')
  assert.equal(snapshot(map), beforeT1)
  // 仅删 m7 后 T1 仍在其它局部环上，不同出口要求的位移不一致，必须整体拒绝。
  const beforeNo7T1 = snapshot(no7)
  const no7T1 = updateInstanceParamsWithLinkage(no7, 'm19', { length: 900, opening: 650 })
  assert.equal(no7T1.ok, false)
  assert.equal(no7T1.code, 'linkage-conflict')
  assert.equal(snapshot(no7), beforeNo7T1)
  // 删 m1 打开 T1 所在一侧的局部环后，T1 成为开放支路端点，改长可合法联动。
  const no1 = map.filter((item) => item.id !== 'm1')
  const no1T1 = updateInstanceParamsWithLinkage(no1, 'm19', { length: 900, opening: 650 })
  assert.equal(no1T1.ok, true)
  assert.equal(byId(no1T1.instances, 'm19').moduleId, 'translation')
  assert.equal(byId(no1T1.instances, 'm19').params.pitch, 972.2)
  assert.equal(byId(no1T1.instances, 'm19').params.length, 900)
  assert.equal(byId(no1T1.instances, 'm19').params.opening, 650)
  assert.equal(byId(no1T1.instances, 'm19').x, byId(no1, 'm19').x)
  assertOldPairsKept(no1, no1T1.instances)
  assert.ok(maxPairResidual(no1T1.instances) < EPS)
})

function checkTranslationLengthRejected(map, length) {
  const before = snapshot(map)
  const result = updateInstanceParamsWithLinkage(map, 'm19', { length })
  assert.equal(result.ok, false)
  assert.equal(snapshot(map), before)
}

test('三维端口快照与联动数据一致：被平移模块的 worldPorts 同步移动且朝向不变', () => {
  const no7 = createDefaultMap().filter((item) => item.id !== 'm7')
  const before = buildPortIndex(no7)
  const result = updateInstanceParamsWithLinkage(no7, 'm3', { length: 1600 })
  assert.equal(result.ok, true)
  const after = buildPortIndex(result.instances)
  const movedIds = new Set(result.moved.map((item) => item.id))
  assert.ok(movedIds.size > 0)
  for (const old of no7) {
    if (old.id === 'm3') continue // 被编辑件中心不动，两端随新长度伸出，单独在下方核验。
    const next = byId(result.instances, old.id)
    const move = result.moved.find((item) => item.id === old.id)
    for (const port of worldPorts(next)) {
      const oldEntry = before.entries.find((item) => item.key === `${old.id}:${port.id}`)
      const newEntry = after.entries.find((item) => item.key === `${old.id}:${port.id}`)
      assert.ok(Math.abs(newEntry.world.x - (oldEntry.world.x + (move?.dx || 0))) < EPS)
      assert.ok(Math.abs(newEntry.world.y - (oldEntry.world.y + (move?.dy || 0))) < EPS)
      assert.ok(Math.abs(newEntry.world.z - (oldEntry.world.z + (move?.dz || 0))) < EPS)
      assert.ok(Math.abs(newEntry.dir.dirX - oldEntry.dir.dirX) < 1e-12)
      assert.ok(Math.abs(newEntry.dir.dirZ - oldEntry.dir.dirZ) < 1e-12)
    }
  }
  // UI 按 changedIds 逐件重建 3D runtime 时，必须既包含被编辑件也包含所有被平移件。
  assert.deepEqual(new Set(result.changedIds), new Set(['m3', ...movedIds]))
  assert.equal(new Set(result.changedIds).size, result.moved.length + 1)
  const edited = byId(result.instances, 'm3')
  assert.equal(edited.x, byId(no7, 'm3').x, '被编辑件中心不动，端口向两侧伸开')
  const m3Ports = worldPorts(edited)
  assert.ok(Math.abs(m3Ports[1].z - m3Ports[0].z - 1600) < EPS, '被编辑直轨的局部纵向端口间距应等于新轨长')
  assert.ok(Math.abs(Math.abs(m3Ports[1].world.x - m3Ports[0].world.x) - 1600) < EPS, '被编辑直轨的世界端口坐标应随新轨长向两侧伸开')
})

// ---- 主交互：无需输入长度，按两个真实空闲端口自动适配补段 ----

const assertEndpointZero = (result, tolerance = 1e-9) => {
  assert.ok(result.endpointErrors.from < tolerance, '起端圆心应精确落在补段端口上')
  assert.ok(result.endpointErrors.to < tolerance, '终端圆心应精确落在补段端口上')
  assert.ok(result.endpointErrors.max < tolerance)
}

test('一键闭合：默认图删去 79 mm 短轨，唯一候选不使用 200 mm 下限、不要求输入尺寸', () => {
  const map = createDefaultMap().filter((item) => item.id !== 'm7')
  const before = snapshot(map)
  const scan = findAutoClosures(map)
  assert.equal(snapshot(map), before, '扫描候选不得修改地图')
  assert.equal(scan.status, 'ready')
  assert.equal(scan.freeCount, 2)
  assert.equal(scan.candidates.length, 1)
  assert.deepEqual(scan.rejected, [])
  const [candidate] = scan.candidates
  assert.equal(candidate.fromKey, 'm14:exit')
  assert.equal(candidate.toKey, 'm18:a')
  assert.equal(candidate.mode, 'coaxial')
  assert.ok(Math.abs(candidate.length - 79) < 1e-9)
  assert.ok(Math.abs(candidate.axialGap - 79) < 1e-9)
  assert.ok(candidate.lateral < 1e-9)
  assert.ok(candidate.maxDeflectionDeg < 1e-9)

  const baseRoute = buildRouteFromMap(map)
  const result = autoCloseGap(map, candidate.fromKey, candidate.toKey)
  assert.equal(snapshot(map), before, '提交闭合也不得改入参')
  assert.equal(result.status, 'closed')
  assert.equal(result.code, null)
  assert.equal(result.mode, 'coaxial')
  assert.equal(result.moved.length, 0)
  assert.deepEqual(result.changedIds, [result.addedInstance.id])
  assert.deepEqual(result.instances.slice(0, map.length), map, '所有原轨道、名称、工位、尺寸和位姿应原样保留')
  assert.equal(result.instances.length, map.length + 1)
  assert.equal(result.addedInstance.moduleId, 'straight')
  assert.equal(result.addedInstance.name, '工字直轨')
  assert.equal(result.addedInstance.station, null)
  assert.ok(Math.abs(result.addedInstance.x - 4140.5) < 1e-9)
  assert.ok(Math.abs(result.addedInstance.y) < 1e-12)
  assert.ok(Math.abs(result.addedInstance.z - 2700) < 1e-9)
  assert.ok(Math.abs(result.addedInstance.rot + PI_2) < 1e-12)
  assert.ok(Math.abs(result.addedInstance.params.length - 79) < 1e-9)
  assert.ok(Math.abs(result.length - 79) < 1e-9)
  assertEndpointZero(result)
  assert.equal(result.targetClosed, true)
  assert.equal(result.oldPairsKept, true)
  assertOldPairsKept(map, result.instances)
  assert.equal(result.freeCountAfter, 0)
  const index = buildPortIndex(result.instances)
  assert.equal(index.links.get('m14:exit'), `${result.addedInstance.id}:in`)
  assert.equal(index.links.get(`${result.addedInstance.id}:in`), 'm14:exit')
  assert.equal(index.links.get('m18:a'), `${result.addedInstance.id}:out`)
  assert.equal(index.links.get(`${result.addedInstance.id}:out`), 'm18:a')

  // 全端口配对 ≠ 行车路线覆盖全部模块：默认演示路线本来就只取一条局部环。
  assert.equal(result.runnable, true)
  assert.equal(result.fullClosed, true)
  assert.equal(result.routeLength, baseRoute.length)
  assert.ok(Math.abs(result.routeLength - 14352.566350559657) < 1e-6)
  assert.equal(result.routedModuleIds.length, 12)
  assert.equal(result.routedModuleIds.includes(result.addedInstance.id), false)
  assert.equal(result.patchInRoute, false)
  assert.match(result.message, /短轨补缺/)
  assert.match(result.message, /不要求普通手动 200 mm 下限/)
  assert.match(result.message, /新补段已接通全图端口，当前行车环线仍是原有的局部环/)

  // 新短轨经项目导出/导入后仍真实成对，可运行闭环不回退。
  const reopened = roundTrip(result.instances)
  const reopenedIndex = buildPortIndex(reopened.instances)
  assert.equal(reopenedIndex.free.length, 0)
  assertOldPairsKept(result.instances, reopened.instances)
  assert.ok(endpointError(reopenedIndex, 'm14:exit', `${result.addedInstance.id}:in`) < ROUNDTRIP_EPS)
  const reopenedRoute = buildRouteFromMap(reopened.instances)
  assert.ok(reopenedRoute)
  assert.ok(Math.abs(reopenedRoute.length - baseRoute.length) < 1e-3)
  assert.equal(findAutoClosures(reopened.instances).status, 'none')
})

test('轻侧向错位：开放链改长造成 40 mm 侧偏，系统保留原轨、斜接补齐且余量可跑', () => {
  const map = createDefaultMap().filter((item) => item.id !== 'm7')
  const adjusted = updateInstanceParamsWithLinkage(map, 'm8', { length: 1700 })
  assert.equal(adjusted.ok, true)
  assert.equal(adjusted.code, 'linked')
  const edited = adjusted.instances
  const before = snapshot(edited)
  const scan = findAutoClosures(edited)
  assert.equal(snapshot(edited), before)
  assert.equal(scan.status, 'ready')
  assert.equal(scan.candidates.length, 1)
  const [candidate] = scan.candidates
  assert.equal(candidate.fromKey, 'm14:exit')
  assert.equal(candidate.toKey, 'm18:a')
  assert.equal(candidate.mode, 'patch')
  assert.ok(Math.abs(candidate.axialGap - 79) < 1e-9)
  assert.ok(Math.abs(candidate.lateral - 40) < 1e-9)
  assert.ok(Math.abs(candidate.length - 88.54942122905152) < 1e-9)
  assert.ok(Math.abs(candidate.maxDeflectionDeg - 26.85442134051858) < 1e-9)

  const baseRoute = buildRouteFromMap(edited)
  const result = autoCloseGap(edited, candidate.fromKey, candidate.toKey)
  assert.equal(snapshot(edited), before)
  assert.equal(result.status, 'closed')
  assert.equal(result.mode, 'patch')
  assert.equal(result.moved.length, 0)
  assert.deepEqual(result.instances.slice(0, edited.length), edited)
  assert.equal(result.addedInstance.moduleId, 'straight')
  assert.equal(result.addedInstance.station, null)
  assert.ok(Math.abs(result.length - 88.54942122905152) < 1e-9)
  assert.ok(Math.abs(result.maxDeflectionDeg - 26.85442134051858) < 1e-9)
  assert.ok(Math.abs(result.addedInstance.x - 4140.5) < 1e-9)
  assert.ok(Math.abs(result.addedInstance.z - 2700) < 1e-9)
  assert.ok(Math.abs(result.addedInstance.rot - (-2.0394943979047753)) < 1e-12)
  assertEndpointZero(result)
  assert.equal(result.targetClosed, true)
  assert.equal(result.oldPairsKept, true)
  assertOldPairsKept(edited, result.instances)
  assert.equal(result.freeCountAfter, 0)
  const index = buildPortIndex(result.instances)
  assert.equal(index.links.get('m14:exit'), `${result.addedInstance.id}:in`)
  assert.equal(index.links.get('m18:a'), `${result.addedInstance.id}:out`)
  // 斜接不是“假装只要够近”：新件两根轴线夹角与真实连线一致，方向不与任一端同轴。
  const ports = worldPorts(result.addedInstance)
  const actualAxis = Math.atan2(ports[1].world.x - ports[0].world.x, ports[1].world.z - ports[0].world.z)
  assert.ok(Math.abs(actualAxis - result.addedInstance.rot) < 1e-12)
  assert.ok(Math.abs(actualAxis + PI_2) > 0.1)

  // 已配对的旧工位与模块标识完全未动，轨长调整后缺口虽然失配但还能通过演示补段回环。
  assert.deepEqual(result.instances.slice(0, edited.length), edited)
  assert.equal(byId(result.instances, 'm8').params.length, 1700)
  for (const [id, key, offset] of [['m1', 'P', -348], ['m3', 'B', -255], ['m5', 'A', 145]]) {
    assert.equal(byId(result.instances, id).station.key, key)
    assert.equal(byId(result.instances, id).station.offset, offset)
  }
  assert.equal(result.runnable, true)
  assert.equal(result.fullClosed, true)
  assert.equal(result.routeLength, baseRoute.length)
  assert.ok(Math.abs(result.routeLength - 14352.566350559657) < 1e-6)
  assert.equal(result.routedModuleIds.length, 12)
  assert.equal(result.patchInRoute, false)
  assert.match(result.message, /已自动找齐并闭合/)
  assert.match(result.message, /斜置工字直轨作为演示补段/)
  assert.match(result.message, /最大偏转 26\.854°/)
  assert.match(result.message, /原轴向缺口 79 mm、侧向偏差 40 mm/)
  assert.match(result.message, /新补段已接通全图端口，当前行车环线仍是原有的局部环/)
})

test('多候选不擅自选择；斜接演示补段真实进入路线，目标缺口闭合不冒充全图闭环', () => {
  const opened = createDefaultMap().filter((item) => item.id !== 'm7' && item.id !== 'm2')
  const adjusted = updateInstanceParamsWithLinkage(opened, 'm8', { length: 1700 })
  assert.equal(adjusted.ok, true)
  const edited = adjusted.instances
  const scan = findAutoClosures(edited)
  assert.equal(scan.status, 'ambiguous')
  assert.equal(scan.freeCount, 4)
  assert.equal(scan.candidates.length, 2)
  const outer = scan.candidates.find((item) => item.fromKey === 'm14:exit' && item.toKey === 'm18:a')
  const inner = scan.candidates.find((item) => item.fromKey === 'm17:a' && item.toKey === 'm19:b-rear')
  assert.ok(outer)
  assert.ok(inner)
  assert.equal(outer.mode, 'patch')
  assert.equal(inner.mode, 'coaxial')
  assert.ok(Math.abs(outer.lateral - 40) < 1e-9)
  assert.ok(Math.abs(inner.length - 669) < 1e-9)

  // 只对用户明确点选的外圈斜接目标执行；地图在提交前原封不动。
  const before = snapshot(edited)
  const result = autoCloseGap(edited, outer.fromKey, outer.toKey)
  assert.equal(snapshot(edited), before)
  assert.equal(result.status, 'closed')
  assert.equal(result.mode, 'patch')
  assert.equal(result.fullClosed, false)
  assert.equal(result.targetClosed, true)
  assert.equal(result.freeCountAfter, 2)
  assert.equal(result.runnable, true)
  assert.equal(result.patchInRoute, true)
  assert.ok(result.routedModuleIds.includes(result.addedInstance.id))
  assert.ok(result.routedModuleIds.includes('m8'))
  assert.ok(Math.abs(result.routeLength - 17688.89894706858) < 1e-6)
  assert.ok(result.routedModuleIds.length < result.instances.length)
  assertEndpointZero(result)
  assertOldPairsKept(edited, result.instances)
  assert.match(result.message, /新补段在该局部环线上/)
  assert.match(result.message, /目标缺口已闭合，但另有 2 个空闲端口，全图未闭合/)
  assert.deepEqual(result.instances.slice(0, edited.length), edited)
  assert.equal(byId(result.instances, 'm8').params.length, 1700)

  // 再补另一条内圈缺口。全端口配对了，但演示路线只选一条局部环：
  // 最后路线取较短的内环，含后补的 m21；之前的外圈斜接 m20 虽在物理地图上，却不在本次行驶路线。
  const remaining = findAutoClosures(result.instances)
  assert.equal(remaining.status, 'ready')
  assert.equal(remaining.freeCount, 2)
  assert.equal(remaining.candidates.length, 1)
  assert.equal(remaining.candidates[0].mode, 'coaxial')
  assert.ok(Math.abs(remaining.candidates[0].length - 669) < 1e-9)
  const final = autoCloseGap(result.instances, remaining.candidates[0].fromKey, remaining.candidates[0].toKey)
  assert.equal(final.status, 'closed')
  assert.equal(final.freeCountAfter, 0)
  assert.equal(final.targetClosed, true)
  assert.equal(final.runnable, true)
  assert.equal(final.fullClosed, true)
  assert.equal(final.instances.length, 19)
  assert.equal(final.routedModuleIds.length, 12)
  assert.equal(final.routedModuleIds.includes('m20'), false)
  assert.equal(final.routedModuleIds.includes('m21'), true)
  assert.equal(final.patchInRoute, true)
  assert.ok(Math.abs(final.routeLength - 14352.566350559657) < 1e-6)
  assert.match(final.message, /全部端口已配对/)
  assert.match(final.message, /途经 12\/19 件；新补段在该环线上/)
})

test('小数毫米及 200 mm 以下缺口：按实际距离补段，导出导入仍保持连接；线性缺口不冒充可运行环', () => {
  for (const gap of [1, 5, 79, 650.123456, 5999.875]) {
    const map = stubGap(gap)
    const before = snapshot(map)
    const scan = findAutoClosures(map)
    assert.equal(scan.status, 'ready')
    assert.equal(scan.candidates.length, 1)
    assert.ok(Math.abs(scan.candidates[0].length - gap) < 1e-9)
    const result = autoCloseGap(map, scan.candidates[0].fromKey, scan.candidates[0].toKey)
    assert.equal(snapshot(map), before)
    assert.equal(result.status, 'closed')
    assert.equal(result.targetClosed, true)
    assert.ok(Math.abs(result.length - gap) < 1e-9)
    assert.ok(Math.abs(result.addedInstance.params.length - gap) < 1e-9)
    assert.ok(Math.abs(result.addedInstance.x - (200 + gap / 2)) < 1e-9)
    assertEndpointZero(result)
    assert.equal(result.freeCountAfter, 2, '仅把所选缺口接上后，两端仍是线性开放链')
    assert.equal(result.runnable, false, '有两处自由端时不得报告可运行闭环')
    assert.equal(result.fullClosed, false)
    assert.equal(result.routeLength, null)
    assert.equal(result.patchInRoute, false)
    assert.match(result.message, /尚未形成可运行闭环/)
    if (gap < 200) assert.match(result.message, /不要求普通手动 200 mm 下限/)
    const reopened = roundTrip(result.instances)
    const index = buildPortIndex(reopened.instances)
    const id = result.addedInstance.id
    assert.equal(index.free.length, 2)
    assert.equal(index.links.get('a:out'), `${id}:in`)
    assert.equal(index.links.get(`${id}:in`), 'a:out')
    assert.equal(index.links.get(`${id}:out`), 'b:in')
    assert.equal(index.links.get('b:in'), `${id}:out`)
    assert.equal(buildRouteFromMap(reopened.instances), null)
  }
})

test('误接防护：短到叠口、跨层、明显反向、同模块回接与超 30° 偏转均拒绝且不改地图', () => {
  // 0.9 mm 小于演示补段 1 mm 下限，不静默吸到已有端口或放宽容差。
  const tooShort = stubGap(0.9)
  const shortBefore = snapshot(tooShort)
  const shortAnalysis = analyzeAutoCloseGap(tooShort, 'a:out', 'b:in')
  assert.equal(shortAnalysis.status, 'rejected')
  assert.equal(shortAnalysis.code, 'too-short')
  const shortResult = autoCloseGap(tooShort, 'a:out', 'b:in')
  assert.equal(shortResult.status, 'rejected')
  assert.equal(shortResult.code, 'too-short')
  assert.equal(snapshot(tooShort), shortBefore)
  assert.deepEqual(shortResult.changedIds, [])
  assert.match(shortResult.message, /小于演示补段下限 1 mm/)

  // 虽然水平投影可接，真实高度不同就是跨层，不能用地面直轨跨层。
  const layer = stubGap(100)
  layer[1] = { ...layer[1], y: 20 }
  const layerBefore = snapshot(layer)
  const layerAnalysis = analyzeAutoCloseGap(layer, 'a:out', 'b:in')
  assert.equal(layerAnalysis.status, 'rejected')
  assert.equal(layerAnalysis.code, 'cross-layer')
  assert.ok(Math.abs(layerAnalysis.heightDiff - 20) < 1e-12)
  const layerResult = autoCloseGap(layer, 'a:out', 'b:in')
  assert.equal(layerResult.status, 'rejected')
  assert.equal(layerResult.code, 'cross-layer')
  assert.equal(snapshot(layer), layerBefore)
  assert.match(layerResult.message, /不在同一层（高度差 20 mm）/)

  const straightPair = stubGap(100)
  const pairBefore = snapshot(straightPair)
  // 接同一端两根直轨的“背向/同向口”是明显错误方向，不能把支路随手接成回路。
  for (const [fromKey, toKey, code] of [
    ['a:out', 'b:out', 'not-facing'],
    ['a:in', 'a:out', 'same-module']
  ]) {
    const analysis = analyzeAutoCloseGap(straightPair, fromKey, toKey)
    assert.equal(analysis.status, 'rejected')
    assert.equal(analysis.code, code)
    const result = autoCloseGap(straightPair, fromKey, toKey)
    assert.equal(result.status, 'rejected')
    assert.equal(result.code, code)
    assert.equal(snapshot(straightPair), pairBefore)
    assert.deepEqual(result.changedIds, [])
  }
  assert.match(analyzeAutoCloseGap(straightPair, 'a:in', 'a:out').message, /属于同一模块/)

  const degrees = Math.PI / 180
  const angled = (aDeg, bDeg) => [
    straight('a', { x: 0, z: 1000, rot: PI_2 + aDeg * degrees, length: 400 }),
    straight('b', { x: 450, z: 1000, rot: PI_2 + bDeg * degrees, length: 300 })
  ]
  // 两端各偏 20°：最大偏转约 28° 在 30° 内，允许斜置演示补段接上所选朝向口。
  const mild = angled(-20, 20)
  const mildAnalysis = analyzeAutoCloseGap(mild, 'a:out', 'b:in')
  assert.equal(mildAnalysis.status, 'ready')
  assert.equal(mildAnalysis.mode, 'patch')
  assert.ok(Math.abs(mildAnalysis.axialGap - 107.955) < 0.002)
  assert.ok(Math.abs(mildAnalysis.lateral - 57.491) < 0.002)
  assert.ok(Math.abs(mildAnalysis.maxDeflectionDeg - 28.037) < 0.002)
  const mildBefore = snapshot(mild)
  const mildResult = autoCloseGap(mild, 'a:out', 'b:in')
  assert.equal(mildResult.status, 'closed')
  assert.equal(mildResult.mode, 'patch')
  assertEndpointZero(mildResult)
  assert.equal(mildResult.targetClosed, true)
  assert.equal(mildResult.freeCountAfter, 2)
  assert.equal(mildResult.runnable, false)
  assert.equal(mildResult.fullClosed, false)
  assert.equal(snapshot(mild), mildBefore)
  assert.match(mildResult.message, /斜置工字直轨作为演示补段/)
  assert.match(mildResult.message, /最大偏转 28\.037°/)

  // 两端各偏 35°：轴向仍可接近，但最大偏转约 45° 超上限，不把歪斜轨道强扭成闭环。
  const severe = angled(-35, 35)
  const severeBefore = snapshot(severe)
  const severeAnalysis = analyzeAutoCloseGap(severe, 'a:out', 'b:in')
  assert.equal(severeAnalysis.status, 'rejected')
  assert.equal(severeAnalysis.code, 'too-deflected')
  assert.ok(severeAnalysis.maxDeflectionDeg > 30)
  assert.match(severeAnalysis.message, /偏转超过演示补段 30° 上限/)
  const severeResult = autoCloseGap(severe, 'a:out', 'b:in')
  assert.equal(severeResult.status, 'rejected')
  assert.equal(severeResult.code, 'too-deflected')
  assert.equal(snapshot(severe), severeBefore)
  assert.deepEqual(severeResult.changedIds, [])
})

test('多候选等待点选；竞争端口会让新补段抢接时整次拒绝；指定重复编号也不得改图', () => {
  const branched = createDefaultMap().filter((item) => item.id !== 'm19')
  const before = snapshot(branched)
  const scan = findAutoClosures(branched)
  assert.equal(snapshot(branched), before)
  assert.equal(scan.status, 'ambiguous')
  assert.equal(scan.candidates.length, 2)
  assert.ok(scan.candidates.every((item) => item.mode === 'coaxial' && Math.abs(item.length - 860) < 1e-9))
  assert.ok(scan.candidates.some((item) => item.fromKey === 'm2:out' && item.toKey === 'm3:in'))
  assert.ok(scan.candidates.some((item) => item.fromKey === 'm4:out' && item.toKey === 'm5:in'))

  // 对其中一个缺口真正执行后，所选目标闭合、已有环可跑，但仍有两个别的自由端；
  // 引擎只接受明确传入的端口对，不会因为 free 数变少而补选另一个候选。
  const picked = scan.candidates.find((item) => item.fromKey === 'm2:out' && item.toKey === 'm3:in')
  const chosen = autoCloseGap(branched, picked.fromKey, picked.toKey)
  assert.equal(snapshot(branched), before)
  assert.equal(chosen.status, 'closed')
  assert.equal(chosen.targetClosed, true)
  assert.equal(chosen.freeCountAfter, 2)
  assert.equal(chosen.runnable, true)
  assert.equal(chosen.fullClosed, false)
  assert.equal(chosen.routedModuleIds.length, 14)
  assert.ok(Math.abs(chosen.routeLength - 16924.766350559683) < 1e-6)
  assert.match(chosen.message, /目标缺口已闭合，但另有 2 个空闲端口，全图未闭合/)
  assert.equal(chosen.instances.length, 19)
  // 另一个原候选没有被偷偷再补：地图只增加了一件。
  assert.equal(chosen.changedIds.length, 1)
  const afterIndex = buildPortIndex(chosen.instances)
  assert.equal(afterIndex.free.length, 2)
  assert.equal(findAutoClosures(chosen.instances).candidates.length, 1)
  // 另一条支路的自由端仍在：m4:out、m5:in，未被自动改写。
  assert.equal(afterIndex.links.has('m4:out'), false)
  assert.equal(afterIndex.links.has('m5:in'), false)

  const dup = autoCloseGap(branched, picked.fromKey, picked.toKey, { id: 'm2' })
  assert.equal(dup.status, 'rejected')
  assert.equal(dup.code, 'duplicate-id')
  assert.equal(snapshot(branched), before)
  assert.deepEqual(dup.changedIds, [])

  // 构造一个“分析时可选，实际落位却会让附近空闲直轨抢配新补段近端”的场景。
  // c:out 与 a:out 叠在 x=200 但同向不相连；b:in 在 x=355。按 c→a→b→新件顺序建索引时，
  // c:out 会先配到新件近端，a:out 落空，因此不能把这种图报告为 closed。
  const c = straight('c', { x: 100, z: 1000, length: 200 })
  const a = straight('a', { x: 0, z: 1000, length: 400 })
  const b = straight('b', { x: 505, z: 1000, length: 300 })
  const competing = [c, a, b]
  assert.equal(buildPortIndex(competing).free.length, 6)
  const competingBefore = snapshot(competing)
  const analysis = analyzeAutoCloseGap(competing, 'a:out', 'b:in')
  assert.equal(analysis.status, 'ready')
  assert.ok(Math.abs(analysis.length - 155) < 1e-9)
  const conflict = autoCloseGap(competing, 'a:out', 'b:in')
  assert.equal(conflict.status, 'rejected')
  assert.equal(conflict.code, 'pairing-conflict')
  assert.equal(snapshot(competing), competingBefore)
  assert.deepEqual(conflict.changedIds, [])
  assert.deepEqual(conflict.brokenOldPairs, [])
  assert.match(conflict.message, /无法保证只接所选两端/)
  assert.match(conflict.message, /竞争端口/)
})

test('略超长的已接直轨：默认图删 m2 后两端分别铺长 5 mm，一键/反序都只缩短该直轨并恢复可跑闭环', () => {
  const base = createDefaultMap()
  const no2 = base.filter((item) => item.id !== 'm2')
  const baseRouteLength = buildRouteFromMap(base).length
  for (const [anchorKey, otherFreeKey, placedRot] of [
    ['m17:a', 'm19:b-rear', PI_2],
    ['m19:b-rear', 'm17:a', -PI_2]
  ]) {
    const placed = placeModuleAtPortWithFit('straight', { length: 674 }, anchorKey, no2, { forceExtend: true })
    assert.equal(placed.status, 'placed')
    assert.equal(placed.entryLinked, true)
    assert.equal(placed.targetClosed, false)
    const { instance: added, instances: original } = applyPlacement(no2, placed)
    assert.equal(added.id, 'm20')
    assert.equal(added.params.length, 674)
    const beforeText = snapshot(original)
    const before = buildPortIndex(original)
    assert.equal(before.links.get('m20:in'), anchorKey)
    assert.equal(before.free.length, 2)
    assert.deepEqual(before.free.map((item) => item.key).sort(), [otherFreeKey, 'm20:out'].sort())
    // 自由端确实越过目标 5 mm，且同向直轨没有因容差而提前相连。
    const overshoot = entry(before, 'm20:out').world.x - entry(before, otherFreeKey).world.x
    assert.ok(Math.abs(Math.abs(overshoot) - 5) < 1e-6)
    assert.equal(analyzeAutoCloseGap(original, 'm20:out', otherFreeKey).status, 'ready')
    assert.equal(buildRouteFromMap(original).length > baseRouteLength, true)

    const scan = findAutoClosures(original)
    assert.equal(scan.status, 'ready')
    assert.equal(scan.candidates.length, 1)
    const candidate = scan.candidates[0]
    assert.equal(candidate.mode, 'shorten')
    assert.equal(candidate.fromKey, 'm20:out')
    assert.equal(candidate.toKey, otherFreeKey)
    assert.equal(candidate.oldLength, 674)
    assert.ok(Math.abs(candidate.length - 669) < 1e-9)
    assert.ok(Math.abs(candidate.overshoot - 5) < 1e-9)
    assert.equal(candidate.repair.instanceId, 'm20')
    assert.equal(candidate.repair.anchoredKey, 'm20:in')
    assert.equal(candidate.repair.anchoredPartnerKey, anchorKey)
    // 分析是纯函数，且目标先点或自由端先点都规范到同一个可缩短端。
    assert.equal(snapshot(original), beforeText)
    const forward = analyzeAutoCloseGap(original, 'm20:out', otherFreeKey)
    const backward = analyzeAutoCloseGap(original, otherFreeKey, 'm20:out')
    assert.equal(forward.mode, 'shorten')
    assert.equal(backward.mode, 'shorten')
    assert.equal(backward.fromKey, 'm20:out')
    assert.equal(backward.repair.instanceId, 'm20')

    for (const [fromKey, toKey] of [['m20:out', otherFreeKey], [otherFreeKey, 'm20:out']]) {
      const closed = autoCloseGap(original, fromKey, toKey)
      assert.equal(closed.status, 'closed')
      assert.equal(closed.mode, 'shorten')
      assert.equal(closed.fromKey, 'm20:out')
      assert.equal(closed.toKey, otherFreeKey)
      assert.equal(closed.addedInstance, null)
      assert.equal(closed.repairedInstanceId, 'm20')
      assert.deepEqual(closed.changedIds, ['m20'])
      assert.equal(original.length, 19)
      assert.equal(closed.instances.length, 19, '默认 19 件删 m2 再补放 m20 后为 19 件；缩短只改已有 m20，不新增也不丢件')
      assert.equal(snapshot(original), beforeText)
      for (const item of original) {
        if (item.id !== 'm20') assert.deepEqual(byId(closed.instances, item.id), item, `只允许替换 m20，${item.id} 必须保持原样`)
      }
      const trimmed = byId(closed.instances, 'm20')
      assert.equal(closed.oldLength, 674)
      assert.ok(Math.abs(closed.length - 669) < 1e-9)
      assert.ok(Math.abs(closed.overshoot - 5) < 1e-9)
      assert.equal(trimmed.params.length, closed.length)
      assert.ok(Math.abs(trimmed.x - 1435.5) < 1e-9)
      assert.equal(trimmed.rot, placedRot)
      assert.equal(trimmed.station, null)
      assert.equal(entry(buildPortIndex(closed.instances), 'm20:out').world.x, anchorKey === 'm17:a' ? 1770 : 1101)

      const after = buildPortIndex(closed.instances)
      assert.equal(after.free.length, 0)
      assert.equal(after.links.get('m20:out'), otherFreeKey)
      assert.equal(after.links.get(otherFreeKey), 'm20:out')
      assert.equal(after.links.get('m20:in'), anchorKey)
      assert.equal(after.links.get(anchorKey), 'm20:in')
      assert.ok(after.links.size / 2 > before.links.size / 2, '旧连接之外新增了且只新增了目标连接')
      assertOldPairsKept(original, closed.instances)
      assert.equal(closed.oldPairsKept, true)
      assert.equal(closed.targetClosed, true)
      assert.equal(closed.freeCountAfter, 0)
      assert.equal(closed.runnable, true)
      assert.equal(closed.fullClosed, true)
      assert.ok(closed.routeLength < baseRouteLength + 1e-6)
      assert.ok(Math.abs(closed.routeLength - baseRouteLength) < 1e-6, '缩短回真实缺口后应恢复默认可跑路线长度')
      assert.equal(closed.routedModuleIds.length, 12)
      assert.equal(closed.routedModuleIds.includes('m20'), true)
      assert.equal(closed.patchInRoute, true)
      assert.ok(closed.endpointErrors.max < 1e-9)
      assert.ok(closed.endpointErrors.closed < 1e-9)
      assert.ok(closed.endpointErrors.anchored < 1e-9)
      assert.ok(Math.abs(closed.endpointErrors.from - endpointError(after, 'm20:out', otherFreeKey)) < 1e-15)
      assert.match(closed.message, /已自动缩短「工字直轨」\(m20\)：长 674 → 669 mm（自由端回缩 5 mm，无新增模块）/)
      assert.match(closed.message, /全部端口已配对，可运行演示环线长/)
      assert.match(closed.message, /被缩短的直轨在该环线上/)
      assert.doesNotMatch(closed.message, /已自动闭合|添加一根/)

      const { instances: imported } = roundTrip(closed.instances)
      const importedIndex = buildPortIndex(imported)
      assert.equal(importedIndex.free.length, 0)
      assert.ok(importedIndex.links.get('m20:out') === otherFreeKey && importedIndex.links.get(otherFreeKey) === 'm20:out')
      assert.ok(maxPairResidual(imported) < ROUNDTRIP_EPS)
      assert.ok(Math.abs(buildRouteFromMap(imported).length - baseRouteLength) < ROUNDTRIP_EPS)
      assert.equal(findAutoClosures(imported).status, 'none')
    }
  }
})

test('超长保护：10/30 mm 可自动缩短；超过 30 mm、越过原轨一半或工位将出轨时整次拒绝', () => {
  const no2 = createDefaultMap().filter((item) => item.id !== 'm2')
  for (const [length, overshoot] of [[679, 10], [699, 30]]) {
    const placed = placeModuleAtPortWithFit('straight', { length }, 'm17:a', no2, { forceExtend: true })
    const { instances } = applyPlacement(no2, placed)
    const scan = findAutoClosures(instances)
    assert.equal(scan.status, 'ready')
    assert.equal(scan.candidates.length, 1)
    assert.equal(scan.candidates[0].mode, 'shorten')
    assert.ok(Math.abs(scan.candidates[0].overshoot - overshoot) < 1e-8)
    const closed = autoCloseGap(instances, 'm20:out', 'm19:b-rear')
    assert.equal(closed.status, 'closed')
    assert.ok(Math.abs(closed.length - 669) < 1e-9)
    assert.ok(Math.abs(closed.overshoot - overshoot) < 1e-8)
    assert.equal(closed.fullClosed, true)
    assert.ok(Math.abs(closed.routeLength - 14352.566350559657) < 1e-6)
    assert.equal(byId(closed.instances, 'm20').params.length, closed.length)
  }

  for (const length of [699.5, 744]) {
    const placed = placeModuleAtPortWithFit('straight', { length }, 'm17:a', no2, { forceExtend: true })
    const { instances } = applyPlacement(no2, placed)
    const before = snapshot(instances)
    const scan = findAutoClosures(instances)
    assert.equal(scan.status, 'none')
    assert.equal(scan.candidates.length, 0)
    assert.ok(scan.rejected.length >= 1)
    const blocked = analyzeAutoCloseGap(instances, 'm20:out', 'm19:b-rear')
    assert.equal(blocked.status, 'rejected')
    assert.equal(blocked.code, 'overlap-too-large')
    assert.match(blocked.message, /超过自动缩短上限 30 mm；未改动地图/)
    assert.match(blocked.message, new RegExp(`越过目标 ${length - 669}`))
    const result = autoCloseGap(instances, 'm20:out', 'm19:b-rear')
    assert.equal(result.status, 'rejected')
    assert.equal(result.code, 'overlap-too-large')
    assert.deepEqual(result.changedIds, [])
    assert.equal(snapshot(instances), before)
    assert.equal(buildPortIndex(result.instances).free.length, 2)
  }

  // 另一端同理：超过上限时不会偷偷缩目标侧，也不会改动任何一件。
  const rightPlaced = placeModuleAtPortWithFit('straight', { length: 719 }, 'm19:b-rear', no2, { forceExtend: true })
  const { instances: rightInstances } = applyPlacement(no2, rightPlaced)
  const rightBefore = snapshot(rightInstances)
  const rightResult = autoCloseGap(rightInstances, 'm20:out', 'm17:a')
  assert.equal(rightResult.status, 'rejected')
  assert.equal(rightResult.code, 'overlap-too-large')
  assert.equal(snapshot(rightInstances), rightBefore)

  // 短直轨即使超长未超过 30 mm，也不能一次截去过半长度。
  const left = straight('l', { x: 0, z: 0, length: 100 })
  const shortAnchored = straight('s', { x: 75, z: 0, length: 50 })
  const shortTarget = straight('t', { x: 122, z: 0, length: 100 })
  const shortMap = [left, shortAnchored, shortTarget]
  const shortIndex = buildPortIndex(shortMap)
  assert.equal(shortIndex.links.get('s:in'), 'l:out')
  assert.ok(Math.abs(entry(shortIndex, 's:out').world.x - entry(shortIndex, 't:in').world.x - 28) < 1e-9)
  const shortBefore = snapshot(shortMap)
  assert.equal(analyzeAutoCloseGap(shortMap, 's:out', 't:in').code, 'overlap-too-large')
  assert.match(analyzeAutoCloseGap(shortMap, 's:out', 't:in').message, /超过原轨长的一半/)
  assert.equal(autoCloseGap(shortMap, 's:out', 't:in').status, 'rejected')
  assert.equal(snapshot(shortMap), shortBefore)
})

test('两端都可缩短时的歧义：列出两个方案，按点选顺序只截对应一端，保锚定端与工位世界位置', () => {
  const dual = [
    straight('l', { x: 0, z: 0, length: 100 }),
    straight('Sleft', { x: 127.5, z: 0, length: 155, station: { key: 'A', offset: 70 } }),
    straight('Sright', { x: 275, z: 0, length: 150 }),
    straight('r', { x: 400, z: 0, length: 100 })
  ]
  const beforeText = snapshot(dual)
  const before = buildPortIndex(dual)
  assert.equal(before.links.get('Sleft:in'), 'l:out')
  assert.equal(before.links.get('Sright:out'), 'r:in')
  assert.equal(before.links.has('Sleft:out'), false)
  assert.equal(before.links.has('Sright:in'), false)
  assert.equal(before.free.length, 4)
  // 两端已接直轨互相越过 5 mm：Sleft:out@205(+X) 对 Sright:in@200(-X)。
  assert.equal(entry(before, 'Sleft:out').world.x, 205)
  assert.equal(entry(before, 'Sright:in').world.x, 200)

  const scan = findAutoClosures(dual)
  assert.equal(scan.status, 'ambiguous')
  assert.equal(scan.candidates.length, 2)
  assert.deepEqual(scan.candidates.map((item) => [item.fromKey, item.toKey, item.repair.instanceId, item.oldLength, item.length, item.overshoot]), [
    ['Sleft:out', 'Sright:in', 'Sleft', 155, 150, 5],
    ['Sright:in', 'Sleft:out', 'Sright', 150, 145, 5]
  ])
  assert.equal(snapshot(dual), beforeText)

  // 先点 Sleft:out：只缩 Sleft；已连的 in 端和工位 A 的实际世界坐标不动，工位偏移随半长收拢。
  const leftPlan = scan.candidates[0]
  const leftResult = autoCloseGap(dual, leftPlan.fromKey, leftPlan.toKey)
  assert.equal(leftResult.status, 'closed')
  assert.equal(leftResult.mode, 'shorten')
  assert.deepEqual(leftResult.changedIds, ['Sleft'])
  assert.equal(leftResult.addedInstance, null)
  assert.equal(leftResult.oldLength, 155)
  assert.equal(leftResult.length, 150)
  assert.equal(leftResult.overshoot, 5)
  assert.equal(leftResult.instances.length, 4)
  const leftShort = byId(leftResult.instances, 'Sleft')
  assert.equal(leftShort.x, 125)
  assert.equal(leftShort.station.key, 'A')
  assert.equal(leftShort.station.offset, 72.5)
  assert.ok(Math.abs(leftShort.params.length - 150) < 1e-12)
  assert.equal(leftResult.repair.stationAdjusted, true)
  assert.ok(leftResult.repair.stationShift < 1e-9)
  assert.ok(leftResult.repair.freeEndTravel < 5 + 1e-9)
  assert.equal(stationWorld(byId(dual, 'Sleft')).world.x, 197.5)
  assert.ok(Math.abs(stationWorld(leftShort).world.x - 197.5) < 1e-9)
  assert.equal(stationWorld(leftShort).extent, 75)
  for (const id of ['l', 'Sright', 'r']) assert.deepEqual(byId(leftResult.instances, id), byId(dual, id))
  assert.equal(leftResult.repair.anchoredKey, 'Sleft:in')
  assert.equal(leftResult.repair.anchoredPartnerKey, 'l:out')
  const leftAfter = buildPortIndex(leftResult.instances)
  assert.equal(leftAfter.links.get('Sleft:in'), 'l:out', '锚定端保持')
  assert.equal(leftAfter.links.get('Sleft:out'), 'Sright:in')
  assert.equal(leftAfter.links.get('Sright:in'), 'Sleft:out')
  assert.equal(leftAfter.links.get('Sright:out'), 'r:in')
  assert.equal(entry(leftAfter, 'Sleft:out').world.x, 200)
  assert.deepEqual(leftAfter.free.map((item) => item.key).sort(), ['l:in', 'r:out'])
  assert.equal(leftResult.targetClosed, true)
  assert.equal(leftResult.oldPairsKept, true)
  assert.equal(leftResult.freeCountAfter, 2)
  assert.equal(leftResult.runnable, false, '两端尚有 l:in / r:out，不把端口减少冒充可运行闭环')
  assert.equal(leftResult.fullClosed, false)
  assert.equal(leftResult.routeLength, null)
  assert.ok(leftResult.endpointErrors.closed < 1e-9)
  assert.ok(leftResult.endpointErrors.anchored < 1e-9)
  assert.ok(leftResult.endpointErrors.max < 1e-9)
  assert.match(leftResult.message, /长 155 → 150 mm（自由端回缩 5 mm，无新增模块）/)
  assert.match(leftResult.message, /工位「A」偏移 70 → 72.5 mm，世界位置保持/)
  assert.match(leftResult.message, /目标缺口已闭合|但仍有 2 个空闲端口，尚未形成可运行闭环/)

  // 先点 Sright:in：反向也成立，但只缩右轨，得到不同长度/位置；不覆盖左轨的工位。
  const rightPlan = scan.candidates[1]
  const rightResult = autoCloseGap(dual, rightPlan.fromKey, rightPlan.toKey)
  assert.equal(rightResult.status, 'closed')
  assert.deepEqual(rightResult.changedIds, ['Sright'])
  assert.equal(rightResult.oldLength, 150)
  assert.equal(rightResult.length, 145)
  assert.equal(rightResult.instances.length, 4)
  const rightShort = byId(rightResult.instances, 'Sright')
  assert.equal(rightShort.x, 277.5)
  assert.equal(rightShort.station, null)
  assert.equal(rightShort.params.length, 145)
  assert.deepEqual(byId(rightResult.instances, 'Sleft'), byId(dual, 'Sleft'))
  assert.equal(rightResult.repair.anchoredKey, 'Sright:out')
  assert.equal(rightResult.repair.anchoredPartnerKey, 'r:in')
  const rightAfter = buildPortIndex(rightResult.instances)
  assert.equal(rightAfter.links.get('Sright:out'), 'r:in', '右侧锚定端保持')
  assert.equal(rightAfter.links.get('Sright:in'), 'Sleft:out')
  assert.equal(rightAfter.links.get('Sleft:in'), 'l:out')
  assert.equal(entry(rightAfter, 'Sright:in').world.x, 205)
  assert.deepEqual(rightAfter.free.map((item) => item.key).sort(), ['l:in', 'r:out'])
  assert.equal(rightResult.targetClosed, true)
  assert.equal(rightResult.fullClosed, false)
  assert.ok(rightResult.endpointErrors.max < 1e-9)
  assert.notDeepEqual(rightShort, leftShort)
  assert.equal(snapshot(dual), beforeText)

  const { instances: imported } = roundTrip(leftResult.instances)
  const importedIndex = buildPortIndex(imported)
  assert.ok(importedIndex.links.get('Sleft:out') === 'Sright:in' && importedIndex.links.get('Sright:in') === 'Sleft:out')
  assert.equal(importedIndex.free.length, 2)
  assert.equal(byId(imported, 'Sleft').station.offset, 72.5)
  assert.ok(Math.abs(stationWorld(byId(imported, 'Sleft')).world.x - 197.5) < ROUNDTRIP_EPS)
  assert.equal(buildRouteFromMap(imported), null)

  // 同一几何下若左轨工位过靠自由端：缩左轨会把工位挤出轨外，明确拒绝且不改图；仍可选择缩右轨。
  const tight = clone(dual)
  byId(tight, 'Sleft').station.offset = 76.5
  const tightBefore = snapshot(tight)
  const blockedLeft = analyzeAutoCloseGap(tight, 'Sleft:out', 'Sright:in')
  assert.equal(blockedLeft.status, 'rejected')
  assert.equal(blockedLeft.code, 'station-outside')
  assert.match(blockedLeft.message, /缩短后无法保持工位「A」在原位置/)
  const rejectedLeft = autoCloseGap(tight, 'Sleft:out', 'Sright:in')
  assert.equal(rejectedLeft.status, 'rejected')
  assert.equal(rejectedLeft.code, 'station-outside')
  assert.equal(snapshot(tight), tightBefore)
  const tightScan = findAutoClosures(tight)
  assert.ok(tightScan.candidates.length >= 1)
  assert.ok(tightScan.candidates.every((item) => item.mode === 'shorten' && item.repair.instanceId === 'Sright'))
  assert.equal(autoCloseGap(tight, 'Sright:in', 'Sleft:out').status, 'closed')
})

test('误接防护与缩短边界：真同向反向不截轨、超过可缩范围不猜；无锚定、跨层和斜接规则保持', () => {
  // s 已接在 l 后，自由端 out@205 朝 +X；目标 t 的 out@200 也朝 +X，是明显同向错接而非“略超长”。
  const sameDir = [
    straight('l', { x: 0, z: 0, length: 100 }),
    straight('s', { x: 127.5, z: 0, length: 155 }),
    straight('t', { x: 150, z: 0, length: 100 })
  ]
  const idx = buildPortIndex(sameDir)
  assert.equal(idx.links.get('s:in'), 'l:out')
  assert.equal(idx.free.includes(idx.entries.find((item) => item.key === 's:out')), true)
  assert.equal(idx.free.includes(idx.entries.find((item) => item.key === 't:out')), true)
  const before = snapshot(sameDir)
  const analyzed = analyzeAutoCloseGap(sameDir, 's:out', 't:out')
  assert.equal(analyzed.status, 'rejected')
  assert.equal(analyzed.code, 'not-facing')
  const rejected = autoCloseGap(sameDir, 's:out', 't:out')
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.code, 'not-facing')
  assert.equal(snapshot(sameDir), before)
  assert.equal(buildPortIndex(sameDir).free.length, idx.free.length)

  // 两端完全悬空且重叠：没有可保留的已连锚点，普通规则拒绝，不会私自选择缩哪一端。
  const floating = [
    straight('f1', { x: 100, z: 1000, length: 400 }),
    straight('f2', { x: 470, z: 1000, length: 300 })
  ]
  // f1:out@300(+X) 对 f2:in@320(-X) 尚有 20 mm 正缺口，是普通直连不是缩短；移近到重叠 5 mm。
  const overlapFloating = [
    straight('f1', { x: 100, z: 1000, length: 400 }),
    straight('f2', { x: 445, z: 1000, length: 300 })
  ]
  assert.ok(entry(buildPortIndex(floating), 'f2:in').world.x - entry(buildPortIndex(floating), 'f1:out').world.x === 20)
  assert.equal(buildPortIndex(floating).free.length, 4)
  assert.equal(analyzeAutoCloseGap(floating, 'f1:out', 'f2:in').mode, 'coaxial')
  const floatIdx = buildPortIndex(overlapFloating)
  assert.equal(floatIdx.free.some((item) => item.key === 'f1:out'), true)
  assert.equal(floatIdx.free.some((item) => item.key === 'f2:in'), true)
  const floatBefore = snapshot(overlapFloating)
  const floated = analyzeAutoCloseGap(overlapFloating, 'f1:out', 'f2:in')
  assert.equal(floated.status, 'rejected')
  assert.equal(floated.code, 'not-facing', '两端完全悬空且已反向越过时没有可信锚点，按明显示反向拒绝而不猜着截轨')
  assert.match(floated.message, /端口没有朝向彼此/)
  const floatResult = autoCloseGap(overlapFloating, 'f1:out', 'f2:in')
  assert.equal(floatResult.status, 'rejected')
  assert.equal(floatResult.mode, undefined)
  assert.equal(snapshot(overlapFloating), floatBefore)

  // 已锚定也不免除跨层拒绝。
  const layered = clone(sameDir)
  byId(layered, 't').y = 20
  const layeredBefore = snapshot(layered)
  const layerResult = autoCloseGap(layered, 's:out', 't:in')
  assert.equal(layerResult.status, 'rejected')
  assert.equal(layerResult.code, 'cross-layer')
  assert.equal(snapshot(layered), layeredBefore)
})
