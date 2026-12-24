// 直轨中段 T 形接驳支线 —— 独立纯函数原型单测（t4，不改共享注册表/界面）。
// 运行：cd web && node --test tests/map-editor-tap-branch.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createDefaultMap,
  serializeMap,
  parseMap,
  buildRouteFromMap,
  stationWorld,
  worldPorts,
  MODULE_LIBRARY,
  TRACK_MODULES
} from '../src/components/track-models/trackRegistry.js'
import * as tap from '../src/components/track-models/tapBranchPrototype.js'
import {
  createMapHistory,
  pushMapHistory,
  undoMapHistory,
  redoMapHistory
} from '../src/components/map-editor/mapEditorHistory.js'

const PI = Math.PI
const clone = (value) => JSON.parse(JSON.stringify(value))
const closeTo = (actual, expected, eps = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= eps, `期望 ${expected}，实际 ${actual}，容差 ${eps}`)
}
const pairSet = (index) => {
  const set = new Set()
  for (const [a, b] of index.links) set.add(a < b ? `${a}\u0001${b}` : `${b}\u0001${a}`)
  return set
}
const isSubset = (sub, sup) => [...sub].every((item) => sup.has(item))

/** 直轨实例工厂；y 可选（用于跨层高度差拒绝测试）。 */
function straight(id, { x = 0, z = 0, y = 0, rot = 0, length = 1200, name = '直轨', station = null } = {}) {
  return { id, moduleId: 'straight', name, x, y, z, rot, params: { length }, station }
}

/** 一段干净的竖直主线：m2(上游, z=-900) ↔ m1(中心, 长1200) ↔ m3(下游, z=900)，均 rot=0。 */
function chain({ station = null } = {}) {
  return [
    straight('m2', { z: -900, rot: 0, length: 600, name: '上游直轨' }),
    straight('m1', { rot: 0, length: 1200, name: '主线直轨', station }),
    straight('m3', { z: 900, rot: 0, length: 600, name: '下游直轨' })
  ]
}

/** 瞄准 T 点 (0,0) 的东侧目标直轨：入口端口在 (200,0) 朝西，长500，id=m4。 */
function eastTarget(overrides = {}) {
  return straight('m4', { x: 450, z: 0, rot: PI / 2, length: 500, name: '东侧支线', ...overrides })
}

test('基线：无 taps 时原型与注册表端口/连接/序列化/路线完全一致，默认 19 件图不被改动', () => {
  const base = createDefaultMap()
  assert.equal(base.length, 19)
  // 既有模块库/注册表接口形状不被本方案改变（不新增 tap 模块）。
  assert.equal(MODULE_LIBRARY.length, 8)
  assert.deepEqual(Object.keys(TRACK_MODULES), [
    'straight', 'curve-left', 'curve-right', 'rotation-left', 'rotation-right', 'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'
  ])

  const before = clone(base)
  const baseIndex = buildRouteFromMap(base)
  assert.ok(baseIndex)
  assert.equal(baseIndex.steps.length, 12)
  closeTo(baseIndex.length, 14352.566350559657, 1e-6)

  const tapIndex = tap.buildTapPortIndex(base)
  assert.equal(tapIndex.entries.length, 42)
  assert.equal(tapIndex.links.size, 42)
  assert.equal(tapIndex.free.length, 0)
  for (const instance of base) {
    assert.deepEqual(tap.tapWorldPorts(instance), worldPorts(instance))
    assert.ok(!('taps' in instance))
  }

  assert.deepEqual(tap.serializeTapMap(base), serializeMap(base))
  assert.deepEqual(tap.parseTapMap(JSON.stringify(serializeMap(base))), parseMap(JSON.stringify(serializeMap(base))))
  assert.deepEqual(tap.buildTapRoute(base), baseIndex)
  // 预览/规划同样绝不改动默认图。
  assert.deepEqual(base, before)
})

test('单 T 接：从主线中段 T 点接到空闲端口，起终点顺序无关；旧连接、id/名称/工位与空闲口计数守恒', () => {
  const station = { key: 'A', offset: -300 }
  const instances = [...chain({ station }), eastTarget()]
  const before = clone(instances)
  const beforeIndex = tap.buildTapPortIndex(instances)
  assert.equal(beforeIndex.free.length, 4) // m2:in、m3:out、m4:in、m4:out
  assert.deepEqual([...pairSet(beforeIndex)].sort(), ['m1:in\u0001m2:out', 'm1:out\u0001m3:in'])

  const stationBefore = stationWorld(instances.find((item) => item.id === 'm1'))
  // 先 T 点后端口（拖拽方向一）
  const r1 = tap.previewTapBranch(instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  // 先端口后 T 点（拖拽方向二）
  const r2 = tap.previewTapBranch(instances, 'm4:in', { type: 'tap', instanceId: 'm1', z: 0 })
  assert.equal(r1.status, 'ready')
  assert.equal(r2.status, 'ready')
  assert.deepEqual(r1, r2, '同一对端点交换起终点必须得到完全一致的结果')
  assert.equal(r1.mode, 'tap-port')
  assert.equal(r1.branchId, 'm5')
  closeTo(r1.length, 200, 1e-9)
  assert.equal(r1.freeCountBefore, 4)
  assert.equal(r1.freeCountAfter, 3)
  assert.equal(r1.expectedFreeAfter, 3)
  assert.equal(r1.addedInstances.length, 1)
  assert.equal(r1.addedInstances[0].id, 'm5')
  assert.equal(r1.addedInstances[0].moduleId, 'straight')
  assert.deepEqual(r1.addedInstances[0].station, null)
  assert.deepEqual(r1.modifiedInstanceIds, ['m1'])
  assert.deepEqual(r1.tapsAdded, [{
    instanceId: 'm1',
    portId: 'tap-1',
    z: 0,
    side: 1,
    world: { x: 0, y: 0, z: 0 },
    dir: { dirX: 1, dirY: 0, dirZ: 0 }
  }])

  // 原直轨 id/名称/工位/长度全部保留，仅追加 taps 元数据。
  const m1 = r1.instances.find((item) => item.id === 'm1')
  assert.equal(m1.name, '主线直轨')
  assert.deepEqual(m1.params, { length: 1200 })
  assert.deepEqual(m1.station, station)
  assert.deepEqual(m1.taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.deepEqual(stationWorld(m1), stationBefore)

  // 旧两端连接保持。
  const afterIndex = tap.buildTapPortIndex(r1.instances)
  assert.equal(afterIndex.links.get('m1:in'), 'm2:out')
  assert.equal(afterIndex.links.get('m1:out'), 'm3:in')
  assert.equal(afterIndex.links.get('m2:out'), 'm1:in')
  assert.equal(afterIndex.links.get('m3:in'), 'm1:out')
  assert.equal(r1.oldPairsKept, true)
  assert.deepEqual(r1.brokenOldPairs, [])
  assert.ok(isSubset(pairSet(beforeIndex), pairSet(afterIndex)))

  // 新 T 口与支线两端严格成对：canonical 排序后端口 m4:in 为支线入口，T 点为出口。
  assert.deepEqual(r1.endpointKeys, { a: 'm4:in', b: 'm1:tap-1', near: 'm5:in', far: 'm5:out' })
  assert.equal(afterIndex.links.get('m4:in'), 'm5:in')
  assert.equal(afterIndex.links.get('m5:in'), 'm4:in')
  assert.equal(afterIndex.links.get('m1:tap-1'), 'm5:out')
  assert.equal(afterIndex.links.get('m5:out'), 'm1:tap-1')
  assert.equal(afterIndex.links.size, beforeIndex.links.size + 4)
  const m5 = r1.instances.find((item) => item.id === 'm5')
  assert.deepEqual(m5.params, { length: 200 })
  assert.equal(m5.x, 100)
  closeTo(m5.z, 0, 1e-12)
  closeTo(m5.rot, -PI / 2, 1e-12)

  // 新端口朝向：m1 的 T 口朝局部 +X（世界 +X），支线出口在 T 点朝世界 -X，正好相向。
  const m1Ports = tap.tapWorldPorts(m1)
  const tapPort = m1Ports.find((port) => port.id === 'tap-1')
  assert.equal(tapPort.tap, true)
  assert.equal(tapPort.side, 1)
  closeTo(tapPort.dir.dirX, 1, 1e-12)
  closeTo(tapPort.dir.dirZ, 0, 1e-12)
  closeTo(tapPort.world.x, 0, 1e-12)
  closeTo(tapPort.world.z, 0, 1e-12)

  // 空闲口 = 原空闲口去掉已接的 m4:in；支线两端口、T 口都不空闲。
  const freeKeys = afterIndex.free.map((entry) => entry.key).sort()
  assert.deepEqual(freeKeys, ['m2:in', 'm3:out', 'm4:out'])
  assert.ok(r1.endpointErrors.max <= tap.TAP_JOIN_TOLERANCE_MM)

  // 预览不修改入参；默认规划函数与预览同一实现。
  assert.deepEqual(instances, before)
  assert.equal(tap.planTapBranch, tap.previewTapBranch)
})

test('候选区间与落点校验：端点净距、工位净距、已有 T 间距、外部端口避让', () => {
  const clean = chain()
  const rangesM1 = tap.tapCandidateRanges(clean).find((item) => item.instanceId === 'm1')
  assert.equal(rangesM1.tooShort, false)
  assert.equal(rangesM1.ranges.length, 1)
  closeTo(rangesM1.ranges[0].lo, -500, 1e-6)
  closeTo(rangesM1.ranges[0].hi, 500, 1e-6)
  assert.ok(rangesM1.ticks.length > 0)
  for (const z of rangesM1.ticks) assert.ok(z >= -500 - 1e-6 && z <= 500 + 1e-6)

  assert.equal(tap.tapSlotCheck(clean, 'm1', 0).ok, true)
  assert.equal(tap.tapSlotCheck(clean, 'm1', 500).ok, true) // 距出口恰 100mm：允许
  assert.equal(tap.tapSlotCheck(clean, 'm1', -500).ok, true)
  assert.equal(tap.tapSlotCheck(clean, 'm1', 501).code, 'tap-too-close-to-end')
  assert.equal(tap.tapSlotCheck(clean, 'm1', -501).code, 'tap-too-close-to-end')
  assert.equal(tap.tapSlotCheck(clean, 'm1', -600).code, 'tap-too-close-to-end') // 正在入口端口处
  assert.equal(tap.tapSlotCheck(clean, 'm1', NaN).code, 'invalid-z')
  assert.equal(tap.tapSlotCheck(clean, 'missing', 0).code, 'unknown-rail')
  const curve = { id: 'c1', moduleId: 'curve-left', name: '弯轨', params: {}, x: 5000, y: 0, z: 5000, rot: 0 }
  assert.equal(tap.tapSlotCheck([...clean, curve], 'c1', 0).code, 'not-straight')

  // 过短轨（150mm < 2×100mm）不能开 T，也不给候选区间。
  const short = [straight('s1', { x: 4000, length: 150 })]
  assert.equal(tap.tapSlotCheck(short, 's1', 0).code, 'rail-too-short')
  assert.equal(tap.tapCandidateRanges(short)[0].tooShort, true)
  assert.deepEqual(tap.tapCandidateRanges(short)[0].ranges, [])

  // 工位净距：station offset=-348 → [−448,−248] 为禁区，候选区间被切成两段。
  const withStation = chain({ station: { key: 'A', offset: -348 } })
  const rangesStation = tap.tapCandidateRanges(withStation).find((item) => item.instanceId === 'm1').ranges
  assert.equal(rangesStation.length, 2)
  closeTo(rangesStation[0].lo, -500, 1e-6)
  closeTo(rangesStation[0].hi, -448, 1e-6)
  closeTo(rangesStation[1].lo, -248, 1e-6)
  closeTo(rangesStation[1].hi, 500, 1e-6)
  assert.equal(tap.tapSlotCheck(withStation, 'm1', -300).code, 'tap-near-station')
  assert.equal(tap.tapSlotCheck(withStation, 'm1', -448).ok, true)
  assert.equal(tap.tapSlotCheck(withStation, 'm1', -248).ok, true)

  // 已有一个 T 点（r1：m1 z=0 side+1，station offset=-300）：重复/间距不足均拒绝。
  const instances = [...chain({ station: { key: 'A', offset: -300 } }), eastTarget()]
  const r1 = tap.previewTapBranch(instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(r1.status, 'ready')
  const after = r1.instances
  assert.equal(tap.tapSlotCheck(after, 'm1', 0).code, 'duplicate-tap')
  assert.equal(tap.tapSlotCheck(after, 'm1', 150).code, 'tap-too-close')
  assert.equal(tap.tapSlotCheck(after, 'm1', -150).code, 'tap-too-close')
  assert.equal(tap.tapSlotCheck(after, 'm1', 200).ok, true) // 间距恰 200mm 且距工位/端点合法
  assert.equal(tap.tapSlotCheck(after, 'm1', -448).ok, true) // 与工位恰 100mm；与 T 点间距 448mm
  // 切掉 [−400,−200]（工位 offset=-300±100）与 [−200,200]（已有 T 间距）后余两段。
  const rangesAfter = tap.tapCandidateRanges(after).find((item) => item.instanceId === 'm1').ranges
  assert.equal(rangesAfter.length, 2)
  closeTo(rangesAfter[0].lo, -500, 1e-6)
  closeTo(rangesAfter[0].hi, -400, 1e-6)
  closeTo(rangesAfter[1].lo, 200, 1e-6)
  closeTo(rangesAfter[1].hi, 500, 1e-6)

  // 外部端口避让：另一根直轨的入口在 (20,0)，T 点候选不得覆盖它附近。
  const m1Only = straight('m1', { length: 1200 })
  const foreign = straight('m9', { x: 270, z: 0, rot: PI / 2, length: 500 })
  const withForeign = [m1Only, foreign]
  assert.equal(tap.tapSlotCheck(withForeign, 'm1', 0).code, 'tap-near-foreign-port')
  assert.equal(tap.tapSlotCheck(withForeign, 'm1', 100).ok, true)
  const rangesForeign = tap.tapCandidateRanges(withForeign).find((item) => item.instanceId === 'm1').ranges
  assert.equal(rangesForeign.length, 2)
  const radius = Math.sqrt(30 * 30 - 20 * 20)
  closeTo(rangesForeign[0].lo, -500, 1e-6)
  closeTo(rangesForeign[0].hi, -radius, 1e-4)
  closeTo(rangesForeign[1].lo, radius, 1e-4)
  closeTo(rangesForeign[1].hi, 500, 1e-6)
  for (const range of rangesForeign) assert.ok(!(range.lo < 0 && range.hi > 0), '0 附近应被外部端口禁区覆盖')
})

test('单 T 接预览级拒绝：近端、工位、过短、朝向错误、超长、跨层', () => {
  // 近端：目标端口在 (200,-550) 朝西，T 点 z=-550 合法几何但距入口仅 50mm。
  const nearEnd = [...chain(), straight('m4', { x: 450, z: -550, rot: PI / 2, length: 500 })]
  const rEnd = tap.previewTapBranch(nearEnd, { type: 'tap', instanceId: 'm1', z: -550 }, 'm4:in')
  assert.equal(rEnd.status, 'rejected')
  assert.equal(rEnd.code, 'tap-too-close-to-end')
  assert.equal(rEnd.instances, nearEnd)
  assert.deepEqual(rEnd.addedInstances, [])
  assert.deepEqual(rEnd.changedIds, [])
  assert.ok(rEnd.message.includes('未改动地图'))

  // 工位：station offset=-348，T 点 z=-300 距工位 48mm < 100mm。
  const stationMap = [...chain({ station: { key: 'A', offset: -348 } }), straight('m4', { x: 450, z: -300, rot: PI / 2, length: 500 })]
  const rStation = tap.previewTapBranch(stationMap, { type: 'tap', instanceId: 'm1', z: -300 }, 'm4:in')
  assert.equal(rStation.status, 'rejected')
  assert.equal(rStation.code, 'tap-near-station')

  // 过短：目标端口在 (0.5,0)，T 点 (0,0)，支线 0.5mm < 1mm；长度检查先于端口避让。
  const tooShortMap = [straight('m1', { length: 1200 }), straight('m4', { x: 150.5, z: 0, rot: PI / 2, length: 300 })]
  const rShort = tap.previewTapBranch(tooShortMap, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(rShort.status, 'rejected')
  assert.equal(rShort.code, 'too-short')
  closeTo(rShort.length, 0.5, 1e-9)

  // 朝向错误：目标 m4 的出口在 (200,0) 却朝 +X（背离 T 点）。
  const wrongDirMap = [straight('m1', { length: 1200 }), straight('m4', { x: 50, z: 0, rot: PI / 2, length: 300 })]
  const wrongPort = tap.tapWorldPorts(wrongDirMap[1]).find((port) => port.id === 'out')
  closeTo(wrongPort.world.x, 200, 1e-9)
  closeTo(wrongPort.dir.dirX, 1, 1e-9)
  const rWrong = tap.previewTapBranch(wrongDirMap, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:out')
  assert.equal(rWrong.status, 'rejected')
  assert.equal(rWrong.code, 'wrong-direction')

  // 超长：目标入口在 (6100,0) 朝西，支线 6100mm > 6000mm。
  const tooLongMap = [straight('m1', { length: 1200 }), straight('m4', { x: 6250, z: 0, rot: PI / 2, length: 300 })]
  const rLong = tap.previewTapBranch(tooLongMap, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(rLong.status, 'rejected')
  assert.equal(rLong.code, 'too-long')

  // 跨层：目标端口在世界 y=5，主线 T 点在 y=0，高度差 5mm > 0.8mm。
  const heightMap = [straight('m1', { length: 1200 }), straight('m4', { x: 450, y: 5, z: 0, rot: PI / 2, length: 500 })]
  const rHeight = tap.previewTapBranch(heightMap, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(rHeight.status, 'rejected')
  assert.equal(rHeight.code, 'height-mismatch')

  // 非法端点描述。
  assert.equal(tap.previewTapBranch(heightMap, null, 'm1:in').code, 'invalid-endpoint')
  assert.equal(tap.previewTapBranch(heightMap, { type: 'tap', instanceId: 'm1', z: 'abc' }, 'm1:in').code, 'invalid-endpoint')
})

test('角度边界：允许 ≤30° 准 T 形斜接（20° 通过并记录斜接角），超过 30° 拒绝', () => {
  const skewCase = (angDeg) => {
    const ang = angDeg * PI / 180
    const L = 220
    const hTarget = 150
    const apex = { x: L * Math.cos(ang), z: L * Math.sin(ang) }
    const rotT = PI / 2 - ang // 目标直轨的入口朝外方向 = 从 apex 指向主轨 T 点 (0,0)
    const center = { x: apex.x + hTarget * Math.sin(rotT), z: apex.z + hTarget * Math.cos(rotT) }
    const target = straight('m4', { x: center.x, z: center.z, rot: rotT, length: 300, name: '斜向目标' })
    const main = straight('m1', { length: 1200 })
    return { instances: [main, target], apex, target }
  }

  // 20° 接受：主轨 rot=0 轴线 +Z；支线从 T 点斜向东偏 20° 落到目标入口。
  const okCase = skewCase(20)
  const mainPortsBefore = tap.tapWorldPorts(okCase.instances[0])
  assert.equal(mainPortsBefore.length, 2)
  const targetIn = tap.tapWorldPorts(okCase.target).find((port) => port.id === 'in')
  closeTo(targetIn.world.x, okCase.apex.x, 1e-9)
  closeTo(targetIn.world.z, okCase.apex.z, 1e-9)
  assert.ok(tap.tapCandidateRanges(okCase.instances).find((item) => item.instanceId === 'm1').ranges.some((r) => r.lo <= 0 && r.hi >= 0))
  const ok = tap.previewTapBranch(okCase.instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(ok.status, 'ready')
  assert.equal(ok.mode, 'tap-port')
  closeTo(ok.length, 220, 1e-9)
  closeTo(ok.skewDeg, 20, 1e-6)
  assert.deepEqual(ok.skews.map((item) => item.instanceId), ['m1'])
  closeTo(ok.skews[0].skewDeg, 20, 1e-6)
  // 主轨 T 口垂直主轨：朝向局部 +X（世界 +X）；side 由期望朝外方向 dot 局部 +X 的符号决定 → +1。
  const m1 = ok.instances.find((item) => item.id === 'm1')
  assert.deepEqual(m1.taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  const tapPort = tap.tapWorldPorts(m1).find((port) => port.id === 'tap-1')
  closeTo(tapPort.dir.dirX, 1, 1e-12)
  closeTo(tapPort.dir.dirZ, 0, 1e-12)
  const idx = tap.buildTapPortIndex(ok.instances)
  assert.equal(idx.links.get('m1:tap-1'), ok.branchId + ':out')
  assert.equal(idx.links.get('m4:in'), ok.branchId + ':in')
  assert.equal(idx.free.length, 3)

  // 31°（刚超过 30°，仍在端口配对方向容差 31.8° 内）也必须被 T 点角度规则拒绝。
  const rad = skewCase(31).instances
  const snap = clone(rad)
  const rSkew = tap.previewTapBranch(rad, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(rSkew.status, 'rejected')
  assert.equal(rSkew.code, 'tap-skew-too-large')
  assert.ok(rSkew.message.includes('30'))
  assert.deepEqual(rad, snap)
  assert.equal(rSkew.instances, rad)

  // 端口—端口同样按 30° 斜接上限：20° 通过；31° 虽然仍在注册表端口配对容差（≈31.8°）内，预览仍拒绝。
  const portAngleCase = (angDeg) => {
    const ang = angDeg * PI / 180
    const u = { x: Math.cos(ang), z: Math.sin(ang) }
    const a = straight('m1', { x: -200, z: 0, rot: PI / 2, length: 400 })
    const hTarget = 150
    const rotT = PI / 2 - ang
    // B 的入口端口落在 T=(0,0)+300u，朝外方向指向 A；支线从 A:out(0,0) 沿 u 接入。
    const target = straight('m4', { x: 300 * u.x + hTarget * u.x, z: 300 * u.z + hTarget * u.z, rot: rotT, length: 300 })
    return [a, target]
  }
  const port20 = portAngleCase(20)
  const okPort = tap.previewTapBranch(port20, 'm1:out', 'm4:in')
  assert.equal(okPort.status, 'ready')
  assert.equal(okPort.mode, 'port-port')
  closeTo(okPort.length, 300, 1e-6)
  const port31 = portAngleCase(31)
  const port31Snap = clone(port31)
  const rPort = tap.previewTapBranch(port31, 'm1:out', 'm4:in')
  assert.equal(rPort.status, 'rejected')
  assert.equal(rPort.code, 'wrong-direction')
  assert.ok(rPort.message.includes('30'))
  assert.deepEqual(port31, port31Snap)
})

test('误接/冲突拒绝：重复 T 点、同轨、同模块、已占用端口、未知端点、重复编号与竞争端口', () => {
  // 以单 T 接后的地图为基础：m1 已有 tap-1（z=0, side=+1），m4:in 已连接。
  const instances = [...chain({ station: { key: 'A', offset: -300 } }), eastTarget()]
  const ready = tap.previewTapBranch(instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(ready.status, 'ready')

  // 再开一个新空闲目标，使几何/方向/长度都合法，只让 T 点规则失败。
  const extraEast = straight('m7', { x: 450, z: 150, rot: PI / 2, length: 500, name: '第二东侧支线' })
  const after1 = [...ready.instances, extraEast]
  const g2 = straight('m6', { x: 450, z: 0, rot: PI / 2, length: 500, name: '同位置第二东侧支线' })
  const after1Dup = [...ready.instances, g2]
  const snap = clone(after1)
  const dup = tap.previewTapBranch(after1Dup, { type: 'tap', instanceId: 'm1', z: 0 }, 'm6:in')
  assert.equal(dup.status, 'rejected')
  // 同名坐标优先复用已有 T 口；该 T 口已被 ready 的支线占用，因此按“已占用端口”拒绝而不是重复创建。
  assert.equal(dup.code, 'port-not-free')
  assert.equal(dup.instances, after1Dup)
  assert.equal(tap.tapSlotCheck(after1, 'm1', 0).code, 'duplicate-tap') // 直接落点校验仍拦截同坐标重复开 T
  const tooClose = tap.previewTapBranch(after1, { type: 'tap', instanceId: 'm1', z: 150 }, 'm7:in')
  assert.equal(tooClose.status, 'rejected')
  assert.equal(tooClose.code, 'tap-too-close')
  assert.ok(tooClose.message.includes('200'))
  assert.deepEqual(after1, snap)

  // 已在端口处：目标入口放在 (200,550) 朝西，与 m1 的出口端近旁 z=550 等高；
  // 方向与垂直度都合法，但 T 点距出口端仅 50mm（<100mm），由落点净距拦截。
  const endRail = straight('m1', { length: 1200 })
  const endTarget = straight('m4', { x: 450, z: 550, rot: PI / 2, length: 500 })
  const nearPort = tap.previewTapBranch([endRail, endTarget], { type: 'tap', instanceId: 'm1', z: 550 }, 'm4:in')
  assert.equal(nearPort.code, 'tap-too-close-to-end')
  // 已连接的 T 口/普通端口不能作为端点。
  const busy = tap.previewTapBranch(ready.instances, 'm4:in', { type: 'tap', instanceId: 'm1', z: 150 })
  assert.equal(busy.status, 'rejected')
  assert.equal(busy.code, 'port-not-free')
  const busyTap = tap.previewTapBranch(ready.instances, 'm1:tap-1', { type: 'tap', instanceId: 'm1', z: 150 })
  assert.equal(busyTap.code, 'port-not-free')

  const solo = [straight('m1', { length: 1200 })]
  assert.equal(tap.previewTapBranch(solo, { type: 'tap', instanceId: 'm1', z: 0 }, { type: 'tap', instanceId: 'm1', z: 0 }).code, 'same-endpoint')
  assert.equal(tap.previewTapBranch(solo, { type: 'tap', instanceId: 'm1', z: 0 }, { type: 'tap', instanceId: 'm1', z: 100 }).code, 'same-rail')
  assert.equal(tap.previewTapBranch(solo, 'm1:in', { type: 'tap', instanceId: 'm1', z: 0 }).code, 'same-rail')
  assert.equal(tap.previewTapBranch(solo, 'm1:in', 'm1:out').code, 'same-module')
  assert.equal(tap.previewTapBranch(solo, 'nope:in', 'm1:out').code, 'unknown-port')
  assert.equal(tap.previewTapBranch(solo, { type: 'tap', instanceId: 'nope', z: 0 }, 'm1:in').code, 'unknown-rail')
  const curve = { id: 'c1', moduleId: 'curve-left', name: '弯轨', params: {}, x: 5000, y: 0, z: 5000, rot: 0 }
  assert.equal(tap.previewTapBranch([...solo, curve], { type: 'tap', instanceId: 'c1', z: 0 }, 'm1:in').code, 'not-straight')
  assert.equal(tap.previewTapBranch(chain(), 'm1:in', 'm3:out').code, 'port-not-free') // m1:in 已与 m2:out 成对

  // 重复编号：显式要求已存在的支线 id（m4 已存在）。
  const validMap = [straight('m1', { length: 1200 }), eastTarget()]
  const dupId = tap.previewTapBranch(validMap, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in', { id: 'm4' })
  assert.equal(dupId.status, 'rejected')
  assert.equal(dupId.code, 'duplicate-id')

  // 竞争端口：两根旧直轨的入口都落在 (200,0) 朝西；选后者作端点时贪心配对会先配前者，必须报 pairing-conflict。
  const targetA = straight('m4', { x: 450, z: 0, rot: PI / 2, length: 500 })
  const targetB = straight('m5', { x: 450, z: 0, rot: PI / 2, length: 500 })
  const compete = [straight('m1', { length: 1200 }), targetA, targetB]
  const competeSnap = clone(compete)
  const conflict = tap.previewTapBranch(compete, { type: 'tap', instanceId: 'm1', z: 0 }, 'm5:in')
  assert.equal(conflict.status, 'rejected')
  assert.equal(conflict.code, 'pairing-conflict')
  assert.deepEqual(conflict.instances, competeSnap)
  // 同一竞争布局下不指定端点（自动取 m4:in）也不应悄悄接错：m4:in 才是贪心先配到的那个。
  // 关键不变量：任何 rejected 返回都不产生新实例、不改原数组。
  for (const res of [dup, tooClose, nearPort, busy, busyTap, dupId, conflict]) {
    assert.equal(res.status, 'rejected')
    assert.deepEqual(res.addedInstances, [])
    assert.deepEqual(res.changedIds, [])
    assert.equal(typeof res.message, 'string')
    assert.ok(res.message.length > 0)
  }
})

test('双 T 接：一次规划 T→T（默认图北线东段↔下位东段空中接驳），两处旧连接保持、路线仍走主线', () => {
  const base = createDefaultMap()
  const beforeIndex = tap.buildTapPortIndex(base)
  const beforeRoute = buildRouteFromMap(base)
  const before = clone(base)

  const chord = tap.previewTapBranch(base, { type: 'tap', instanceId: 'm3', z: -505 }, { type: 'tap', instanceId: 'm5', z: -105 })
  assert.equal(chord.status, 'ready')
  assert.equal(chord.mode, 'tap-tap')
  assert.equal(chord.branchId, 'm20')
  closeTo(chord.length, 972.2, 1e-9)
  closeTo(chord.skewDeg, 0, 1e-9)
  assert.deepEqual(chord.tapsAdded.map((item) => ({ instanceId: item.instanceId, portId: item.portId, z: item.z, side: item.side })), [
    { instanceId: 'm3', portId: 'tap-1', z: -505, side: -1 },
    { instanceId: 'm5', portId: 'tap-1', z: -105, side: 1 }
  ])
  const m3 = chord.instances.find((item) => item.id === 'm3')
  const m5 = chord.instances.find((item) => item.id === 'm5')
  assert.equal(m3.name, '北线东段')
  assert.deepEqual(m3.station, { key: 'B', offset: -255 })
  assert.deepEqual(m5.station, { key: 'A', offset: 145 })
  assert.deepEqual(m3.taps, [{ portId: 'tap-1', z: -505, side: -1 }])
  assert.deepEqual(m5.taps, [{ portId: 'tap-1', z: -105, side: 1 }])
  // 世界接点：m3 的 T 口在 (2900,0) 朝 +Z（支线向南去 m5；rot=π/2 下 side=-1 对应世界 +Z），
  // m5 的 T 口在 (2900,972.2) 朝 -Z（支线向北回 m3；side=+1 对应世界 -Z）。
  const p3 = tap.tapWorldPorts(m3).find((port) => port.id === 'tap-1')
  const p5 = tap.tapWorldPorts(m5).find((port) => port.id === 'tap-1')
  closeTo(p3.world.x, 2900, 1e-6)
  closeTo(p3.world.z, 0, 1e-6)
  closeTo(p3.dir.dirZ, 1, 1e-9)
  closeTo(p5.world.x, 2900, 1e-6)
  closeTo(p5.world.z, 972.2, 1e-6)
  closeTo(p5.dir.dirZ, -1, 1e-9)

  const afterIndex = tap.buildTapPortIndex(chord.instances)
  assert.equal(afterIndex.free.length, 0)
  assert.equal(afterIndex.links.size, beforeIndex.links.size + 4)
  assert.ok(isSubset(pairSet(beforeIndex), pairSet(afterIndex)), '默认图 21 对旧连接必须全部保持')
  assert.equal(afterIndex.links.get('m3:tap-1'), 'm20:in')
  assert.equal(afterIndex.links.get('m20:out'), 'm5:tap-1')
  assert.equal(chord.oldPairsKept, true)
  assert.deepEqual(chord.brokenOldPairs, [])

  const branch = chord.addedInstances[0]
  assert.equal(branch.id, 'm20')
  closeTo(branch.x, 2900, 1e-9)
  closeTo(branch.z, 486.1, 1e-9)
  closeTo(branch.rot, 0, 1e-12)
  assert.deepEqual(branch.params, { length: 972.2 })

  // 主环依然闭合且选择 through（支线不劫持直行）：路线与默认图完全一致，m20 不出现。
  const route = tap.buildTapRoute(chord.instances)
  assert.ok(route)
  assert.deepEqual(route, beforeRoute)
  assert.ok(!route.steps.some((step) => step.instanceId === 'm20'))
  closeTo(route.length, 14352.566350559657, 1e-6)
  // 工位标记与默认图 registry 路线完全一致（现网默认路线实际命中 P、A；B 工位不在已路由主环步进上）。
  assert.deepEqual(Object.keys(route.marks).sort(), Object.keys(beforeRoute.marks).sort())

  // T 接转移顺序：through 永远第一；从 in 可下 T 口；从 T 口可分别回走向 in / out。
  const inTransitions = tap.tapTransitionsFrom(m3, 'in')
  assert.equal(inTransitions[0].variantId, 'through')
  const toTap = inTransitions.find((item) => item.exitPortId === 'tap-1')
  assert.ok(toTap)
  assert.equal(toTap.variantId, 'tap-in-tap-1')
  const fromTap = tap.tapTransitionsFrom(m3, 'tap-1')
  assert.deepEqual(fromTap.map((item) => [item.variantId, item.exitPortId, item.reversed]), [
    ['tap-in-tap-1', 'in', true],
    ['tap-out-tap-1', 'out', false]
  ])
  const m5OutTransitions = tap.tapTransitionsFrom(m5, 'out')
  assert.equal(m5OutTransitions[0].variantId, 'through')
  assert.equal(m5OutTransitions[0].reversed, true)
  assert.ok(m5OutTransitions.some((item) => item.variantId === 'tap-out-tap-1' && item.exitPortId === 'tap-1' && item.reversed))

  // 默认图入参未被规划修改；T→T 的预览同样不入历史（历史由调用方提交时 push）。
  assert.deepEqual(base, before)
})

test('多个 T 点：同一根直轨连续开两个 T 点、工位/净距检查与各自成对', () => {
  // m1 长1200（局部 z∈[-600,600]）；T1 z=-200 接东侧 m4:in（端口 (200,-200) 朝西）；
  // T2 z=+300 接西侧 m5:out（端口 (-250,300) 朝东）。
  const instances = [
    straight('m1', { length: 1200, name: '多接点主线' }),
    straight('m4', { x: 450, z: -200, rot: PI / 2, length: 500, name: '第一支线' }),
    straight('m5', { x: -500, z: 300, rot: PI / 2, length: 500, name: '第二支线' })
  ]
  const base = clone(instances)
  const r1 = tap.previewTapBranch(instances, { type: 'tap', instanceId: 'm1', z: -200 }, 'm4:in')
  assert.equal(r1.status, 'ready')
  assert.equal(r1.branchId, 'm6')
  assert.equal(r1.mode, 'tap-port')
  closeTo(r1.length, 200, 1e-9)
  assert.deepEqual(r1.tapsAdded.map((item) => ({ instanceId: item.instanceId, portId: item.portId, z: item.z, side: item.side })), [
    { instanceId: 'm1', portId: 'tap-1', z: -200, side: 1 }
  ])
  const after1 = clone(r1.instances)
  assert.deepEqual(after1.find((item) => item.id === 'm1').taps, [{ portId: 'tap-1', z: -200, side: 1 }])
  const idx1 = tap.buildTapPortIndex(after1)
  assert.equal(idx1.links.get('m1:tap-1'), 'm6:out')
  assert.equal(idx1.links.get('m4:in'), 'm6:in')
  assert.equal(idx1.free.length, 5)
  // m4:out、m5:in、m5:out、m1:in、m1:out 空闲；m1:tap-1 已连接。
  assert.deepEqual(idx1.free.map((entry) => entry.key).sort(), ['m1:in', 'm1:out', 'm4:out', 'm5:in', 'm5:out'])
  // 已有第一个 T 点时，候选区间应扣掉 [-400,0]（minSpacing 200）。
  const ranges1 = tap.tapCandidateRanges(after1).find((item) => item.instanceId === 'm1').ranges
  assert.equal(ranges1.length, 2)
  closeTo(ranges1[0].lo, -500, 1e-6)
  closeTo(ranges1[0].hi, -400, 1e-6)
  closeTo(ranges1[1].lo, 0, 1e-6)
  closeTo(ranges1[1].hi, 500, 1e-6)
  assert.equal(tap.tapSlotCheck(after1, 'm1', 300).ok, true)
  assert.equal(tap.tapSlotCheck(after1, 'm1', -100).code, 'tap-too-close')

  const r2 = tap.previewTapBranch(after1, { type: 'tap', instanceId: 'm1', z: 300 }, 'm5:out')
  assert.equal(r2.status, 'ready')
  assert.equal(r2.branchId, 'm7')
  assert.equal(r2.mode, 'tap-port')
  closeTo(r2.length, 250, 1e-9)
  assert.equal(r2.freeCountBefore, 5)
  assert.equal(r2.freeCountAfter, 4)
  assert.deepEqual(r2.tapsAdded.map((item) => ({ instanceId: item.instanceId, portId: item.portId, z: item.z, side: item.side })), [
    { instanceId: 'm1', portId: 'tap-2', z: 300, side: -1 }
  ])
  const after2 = clone(r2.instances)
  const m1 = after2.find((item) => item.id === 'm1')
  assert.equal(m1.name, '多接点主线')
  assert.deepEqual(m1.taps, [
    { portId: 'tap-1', z: -200, side: 1 },
    { portId: 'tap-2', z: 300, side: -1 }
  ])
  const idx2 = tap.buildTapPortIndex(after2)
  assert.equal(idx2.links.get('m1:tap-1'), 'm6:out')
  assert.equal(idx2.links.get('m1:tap-2'), 'm7:out')
  assert.equal(idx2.links.get('m4:in'), 'm6:in')
  assert.equal(idx2.links.get('m5:out'), 'm7:in')
  assert.ok(isSubset(pairSet(idx1), pairSet(idx2)))
  assert.equal(idx2.free.length, 4)
  assert.deepEqual(idx2.free.map((entry) => entry.key).sort(), ['m1:in', 'm1:out', 'm4:out', 'm5:in'])

  // 每个 T 口都垂直于原直轨：tap-1 朝 +X，tap-2 朝 -X。
  const ports = tap.tapWorldPorts(m1)
  assert.equal(ports.find((port) => port.id === 'tap-1').side, 1)
  assert.equal(ports.find((port) => port.id === 'tap-2').side, -1)
  closeTo(ports.find((port) => port.id === 'tap-2').dir.dirX, -1, 1e-12)

  // 非法：已有 tap-1、tap-2 后中间空隙不能落 T；同点重复也拒绝。
  assert.equal(tap.tapSlotCheck(after2, 'm1', 300).code, 'duplicate-tap')
  assert.equal(tap.tapSlotCheck(after2, 'm1', 0).ok, true) // 距 tap-1 恰 200、距 tap-2 300
  assert.equal(tap.tapSlotCheck(after2, 'm1', 100).ok, true) // 距 tap-2 恰 200、距 tap-1 300
  assert.equal(tap.tapSlotCheck(after2, 'm1', 150).code, 'tap-too-close')
  assert.equal(tap.tapSlotCheck(after2, 'm1', -100).code, 'tap-too-close')
  assert.equal(tap.tapSlotCheck(after2, 'm1', -400).ok, true) // 距 tap-1 恰 200
  assert.equal(tap.tapSlotCheck(after2, 'm1', 500).ok, true)

  // 历史：预览不入栈；两次提交各一步撤销，一步还原一次 T 点。
  assert.deepEqual(instances, base)
  const h0 = createMapHistory()
  assert.equal(h0.past.length, 0)
  const h1 = pushMapHistory(h0, clone(base), '直轨中段 T 接驳(1)')
  const h2 = pushMapHistory(h1, clone(after1), '直轨中段 T 接驳(2)')
  assert.equal(h2.past.length, 2)
  const undo1 = undoMapHistory(h2, clone(after2))
  assert.equal(undo1.changed, true)
  assert.equal(undo1.label, '直轨中段 T 接驳(2)')
  assert.deepEqual(undo1.snapshot, after1, '撤销一步应回到只含第一个 T 点的状态')
  const undo2 = undoMapHistory(undo1.history, undo1.snapshot)
  assert.equal(undo2.changed, true)
  assert.deepEqual(undo2.snapshot, base, '再撤销一步应完全复原（无 taps、无支线）')
  assert.equal(undo2.snapshot.some((item) => 'taps' in item), false)
  const undo3 = undoMapHistory(undo2.history, undo2.snapshot)
  assert.equal(undo3.changed, false)
  assert.deepEqual(undo3.snapshot, base)
  const redo1 = redoMapHistory(undo2.history, undo2.snapshot)
  assert.equal(redo1.changed, true)
  assert.deepEqual(redo1.snapshot, after1)
  const redo2 = redoMapHistory(redo1.history, redo1.snapshot)
  assert.equal(redo2.changed, true)
  assert.deepEqual(redo2.snapshot, after2)
})

test('单 T 接的撤销/重做：一次快照同时还原支线与 taps 元数据（模拟 commit/push 时序）', () => {
  const base = [...chain({ station: { key: 'A', offset: -300 } }), eastTarget()]
  const baseSnap = clone(base)
  const ready = tap.previewTapBranch(base, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(ready.status, 'ready')
  const after = clone(ready.instances)

  // 预览阶段（push 之前）历史没有任何记录。
  const history0 = createMapHistory()
  assert.equal(history0.past.length, 0)
  assert.equal(history0.future.length, 0)
  // 提交：先把“提交前快照”入栈，再由调用方把 current 替换为 ready.instances。
  const history1 = pushMapHistory(history0, clone(base), '直轨中段 T 形接驳')
  assert.equal(history1.past.length, 1)
  assert.equal(history1.past[0].label, '直轨中段 T 形接驳')
  assert.deepEqual(history1.past[0].snapshot, baseSnap)

  const undone = undoMapHistory(history1, clone(after))
  assert.equal(undone.changed, true)
  assert.equal(undone.label, '直轨中段 T 形接驳')
  assert.deepEqual(undone.snapshot, baseSnap)
  assert.equal(undone.snapshot.some((item) => item.id === 'm5'), false)
  assert.equal(undone.snapshot.some((item) => item.taps), false)
  assert.equal(tap.buildTapPortIndex(undone.snapshot).free.length, 4)

  const redone = redoMapHistory(undone.history, undone.snapshot)
  assert.equal(redone.changed, true)
  assert.deepEqual(redone.snapshot, after)
  assert.equal(redone.snapshot.find((item) => item.id === 'm1').taps[0].portId, 'tap-1')
  assert.equal(tap.buildTapPortIndex(redone.snapshot).free.length, 3)

  // 快照深拷贝隔离：事后修改当前地图不会污染历史里的旧快照。
  after[0].name = '被外部改名'
  const undoneAgain = undoMapHistory(redone.history, redone.snapshot)
  assert.deepEqual(undoneAgain.snapshot, baseSnap)
})

test('序列化/解析：旧图输出不变（version:1），新图仅对带 taps 的直轨追加字段，往返幂等且默认图可被旧解析器读出', () => {
  const base = createDefaultMap()
  const oldData = serializeMap(base)
  assert.deepEqual(tap.serializeTapMap(base), oldData)
  assert.equal(oldData.version, 1)
  assert.equal(JSON.stringify(tap.serializeTapMap(base)), JSON.stringify(oldData))
  // 旧图解析结果与注册表逐字段一致。
  const oldText = JSON.stringify(oldData)
  assert.deepEqual(tap.parseTapMap(oldText), parseMap(oldText))
  assert.equal(tap.parseTapMap('not json').error, 'JSON 解析失败')
  assert.equal(tap.parseTapMap('{"modules":1}').error, '缺少 modules 数组')

  // 新图：带 taps 的单 T 接结果。
  const instances = [...chain({ station: { key: 'A', offset: -300 } }), eastTarget()]
  const ready = tap.previewTapBranch(instances, { type: 'tap', instanceId: 'm1', z: 0 }, 'm4:in')
  assert.equal(ready.status, 'ready')
  const data = tap.serializeTapMap(ready.instances)
  assert.equal(data.version, 1)
  assert.equal(data.units, 'mm')
  assert.deepEqual(data.world, { axes: '+X east, +Z south, +Y up' })
  const m1Mod = data.modules.find((mod) => mod.id === 'm1')
  const branchMod = data.modules.find((mod) => mod.id === 'm5')
  assert.deepEqual(m1Mod.taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.deepEqual(m1Mod.station, { key: 'A', offset: -300 })
  assert.equal(m1Mod.name, '主线直轨')
  assert.equal(Object.prototype.hasOwnProperty.call(branchMod, 'taps'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(data.modules.find((mod) => mod.id === 'm2'), 'taps'), false)

  // 往返：错误为空、taps 与配对/空闲计数保持、再序列化得到完全相同 JSON（幂等）。
  const text = JSON.stringify(data)
  const parsed = tap.parseTapMap(text)
  assert.equal(parsed.error, null)
  assert.ok(Array.isArray(parsed.instances))
  assert.deepEqual(parsed.instances.find((item) => item.id === 'm1').taps, [{ portId: 'tap-1', z: 0, side: 1 }])
  assert.deepEqual(parsed.instances.find((item) => item.id === 'm1').station, { key: 'A', offset: -300 })
  assert.deepEqual(parsed.instances.find((item) => item.id === 'm5').params, { length: 200 })
  assert.deepEqual(pairSet(tap.buildTapPortIndex(parsed.instances)), pairSet(tap.buildTapPortIndex(ready.instances)))
  assert.deepEqual(tap.serializeTapMap(parsed.instances), data)
  assert.equal(tap.buildTapPortIndex(parsed.instances).free.length, 3)
  // 路线也可由解析后的地图正常推导（原型路线函数接受同一结构）。
  // 该图只有一次 T 接且未形成闭环：原型路线推导正常返回 null（与注册表对未闭环图的口径一致）。
  assert.equal(tap.buildTapRoute(parsed.instances), null)

  // 默认图 + 双 T chord 往返：m3/m5 的 taps 保留，旧连接 21 对全部保持，主环路线长度不变。
  const chord = tap.previewTapBranch(base, { type: 'tap', instanceId: 'm3', z: -505 }, { type: 'tap', instanceId: 'm5', z: -105 })
  assert.equal(chord.status, 'ready')
  const chordParsed = tap.parseTapMap(JSON.stringify(tap.serializeTapMap(chord.instances)))
  assert.equal(chordParsed.error, null)
  assert.deepEqual(chordParsed.instances.find((item) => item.id === 'm3').taps, [{ portId: 'tap-1', z: -505, side: -1 }])
  assert.deepEqual(chordParsed.instances.find((item) => item.id === 'm5').taps, [{ portId: 'tap-1', z: -105, side: 1 }])
  assert.ok(isSubset(pairSet(tap.buildTapPortIndex(base)), pairSet(tap.buildTapPortIndex(chordParsed.instances))))
  closeTo(tap.buildTapRoute(chordParsed.instances).length, 14352.566350559657, 1e-5)

  // 正式注册表 parseMap 现在也识别并可往返 taps；旧版本“忽略未知字段”的降级兼容不再是当前行为。
  const oldParsed = parseMap(text)
  assert.equal(oldParsed.error, null)
  assert.equal(oldParsed.instances.length, data.modules.length)
  assert.deepEqual(oldParsed.instances.find((item) => item.id === 'm1').taps, data.modules.find((item) => item.id === 'm1').taps)
  assert.equal('taps' in data.modules.find((item) => item.id === 'm3'), false)
  assert.equal('taps' in parseMap(text).instances.find((item) => item.id === 'm3'), false)

  // 非法 taps 显式报错，不悄悄丢弃。
  const badSide = clone(data)
  badSide.modules.find((mod) => mod.id === 'm1').taps[0].side = 0
  const e1 = tap.parseTapMap(JSON.stringify(badSide))
  assert.equal(e1.instances, null)
  assert.ok(e1.error.includes('side'))

  const badZ = clone(data)
  badZ.modules.find((mod) => mod.id === 'm1').taps[0].z = 550
  const e2 = tap.parseTapMap(JSON.stringify(badZ))
  assert.equal(e2.instances, null)
  assert.ok(e2.error.includes('超出允许中段范围'))

  const badDup = clone(data)
  badDup.modules.find((mod) => mod.id === 'm1').taps = [
    { portId: 'tap-1', z: 0, side: 1 },
    { portId: 'tap-1', z: 300, side: 1 }
  ]
  const e3 = tap.parseTapMap(JSON.stringify(badDup))
  assert.equal(e3.instances, null)
  assert.ok(e3.error.includes('重复'))

  const badClose = clone(data)
  badClose.modules.find((mod) => mod.id === 'm1').taps = [
    { portId: 'tap-1', z: 0, side: 1 },
    { portId: 'tap-2', z: 100, side: 1 }
  ]
  const e4 = tap.parseTapMap(JSON.stringify(badClose))
  assert.equal(e4.instances, null)
  assert.ok(e4.error.includes('最小间距') || e4.error.includes('小于 200'))

  const nonStraightId = base.find((item) => item.moduleId !== 'straight').id
  const fullBad = tap.serializeTapMap(base)
  fullBad.modules.find((mod) => mod.id === nonStraightId).taps = [{ portId: 'tap-1', z: 0, side: 1 }]
  const e5 = tap.parseTapMap(JSON.stringify(fullBad))
  assert.equal(e5.instances, null)
  assert.ok(e5.error.includes('只有直轨'))

  // 长度 150mm 短于“开 T 最小长度 200mm”（两端各留 100mm 净距）的直轨带 taps 时必须显式报错。
  const shortMap = {
    version: 1,
    units: 'mm',
    modules: [{ id: 's1', moduleId: 'straight', name: '短直轨', params: { length: 150 }, x: 0, y: 0, z: 0, rot: 0, station: null, taps: [{ portId: 'tap-1', z: 0, side: 1 }] }]
  }
  const e6 = tap.parseTapMap(JSON.stringify(shortMap))
  assert.equal(e6.instances, null)
  assert.ok(e6.error.includes('短于开 T 最小长度'))
})

test('量纲/精度：6 位坐标与 T 偏移、10 位旋转沿用注册表规则；带小数 T 偏移的支线往返稳定', () => {
  // 把东侧目标端口下移到 z=100.1234567（主线 rot=0），沿水平线在 z=100.1234567 处接出支线：
  // 目标直轨 rot=π/2 入口朝西 → 入口世界坐标 = (center.x - 250, center.z)；令入口 = (200, 100.1234567)。
  const main = straight('m1', { length: 1200 })
  const zp = 100.1234567
  const target = straight('m4', { x: 450, z: zp, rot: PI / 2, length: 500 })
  const ok = tap.previewTapBranch([main, target], { type: 'tap', instanceId: 'm1', z: zp }, 'm4:in')
  assert.equal(ok.status, 'ready')
  closeTo(ok.length, 200, 1e-6)
  // T 落在主轨 (0, zp) 与目标端口 (200, zp) 的水平线上，支线平行世界 +X，在主轨法线方向 → 斜接角 0。
  closeTo(ok.skewDeg, 0, 1e-6)
  // 预览阶段物化 z 到 6 位；支线端点/朝向误差远小于 0.8mm 接缝容差。
  const tapMeta = ok.instances.find((item) => item.id === 'm1').taps[0]
  assert.deepEqual(tapMeta, { portId: 'tap-1', z: 100.123457, side: 1 })
  // T 偏移先按 6 位取整为 100.123457，支线中点是该 T 点与世界点 z=zp 的入口端口中点。
  closeTo(ok.instances.find((item) => item.id === 'm5').z, (zp + 100.123457) / 2, 1e-9)
  assert.ok(ok.endpointErrors.max < 1e-5)
  const data = tap.serializeTapMap(ok.instances)
  const mod = data.modules.find((item) => item.id === 'm1')
  const branchMod = data.modules.find((item) => item.id === 'm5')
  // 常规字段与注册表 serializeMap 完全一致（6 位 x/z、10 位 rot、params 不舍入）。
  const ref = serializeMap(ok.instances)
  const { taps: _taps, ...modWithoutTaps } = mod
  const { taps: _refTaps, ...refMod } = ref.modules.find((item) => item.id === 'm1')
  assert.deepEqual(modWithoutTaps, refMod)
  assert.equal(Math.round(branchMod.rot * 1e10) / 1e10, branchMod.rot)
  assert.equal(Math.round(branchMod.x * 1e6) / 1e6, branchMod.x)
  closeTo(branchMod.params.length, 200, 1e-6)
  assert.deepEqual(data.modules.find((item) => item.id === 'm1').taps, [{ portId: 'tap-1', z: 100.123457, side: 1 }])
  const parsed = tap.parseTapMap(JSON.stringify(data))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances.find((item) => item.id === 'm1').taps, [{ portId: 'tap-1', z: 100.123457, side: 1 }])
  const idx = tap.buildTapPortIndex(parsed.instances)
  assert.equal(idx.links.get('m1:tap-1'), 'm5:out')
  assert.equal(idx.links.get('m4:in'), 'm5:in')
  // 原型不向入参实例写 taps。
  assert.equal('taps' in main, false)
  assert.equal('taps' in target, false)
})

test('支线参与路线：直行优先；直行与既有切轨出口都不通时，闭环规划才回退走 T 形支线', () => {
  const base = createDefaultMap()
  const baseline = buildRouteFromMap(base)
  assert.ok(baseline)
  // 无 taps 或虽有 taps 但主线仍通时，主环保持原样；T 支线不会抢占 through。
  assert.deepEqual(tap.buildTapRoute(base), baseline)
  const ready = tap.previewTapBranch(base, { type: 'tap', instanceId: 'm3', z: -505 }, { type: 'tap', instanceId: 'm5', z: -105 })
  assert.equal(ready.status, 'ready')
  assert.equal(buildRouteFromMap(ready.instances).length, baseline.length)
  const defaultRoute = tap.buildTapRoute(ready.instances)
  assert.deepEqual(defaultRoute, baseline)
  assert.equal(defaultRoute.steps.some((step) => step.instanceId === 'm20'), false)
  assert.equal(ready.instances.some((item) => item.id === 'm20'), true)

  // 构造“主线被切断”的对照图：不动 m3/m5/m20（支线几何与配对所有效），
  // 只把北线东段出口外侧的东北弯 m13 移除，并把载车平移切轨 m19 的 A 线横移行程改为 1200mm
  // （中心随 pitch/2=600 上移以保持 B 线两端仍接 m2:out / m3:in，A 线两端则悬空）。
  // 这样原主环：m3:out 无出口；m19:cross-b-a 的出口 m19:a-front 无配对；只剩 b-through → m3 T 点 → 支线 m20 → m5 可闭环。
  const forced = ready.instances
    .filter((item) => item.id !== 'm13')
    .map((item) => (item.id === 'm19' ? { ...item, z: 600, params: { ...item.params, pitch: 1200 } } : item))
  const forcedIndex = tap.buildTapPortIndex(forced)
  assert.equal(forcedIndex.links.get('m19:b-rear'), 'm2:out')
  assert.equal(forcedIndex.links.get('m19:b-front'), 'm3:in')
  assert.equal(forcedIndex.links.has('m19:a-front'), false)
  assert.equal(forcedIndex.links.has('m3:out'), false)
  assert.equal(forcedIndex.links.get('m3:tap-1'), 'm20:in')
  assert.equal(forcedIndex.links.get('m5:tap-1'), 'm20:out')

  // 正式注册表先全局尝试无 T 路径失败，再回退含 T 路线，应沿支线闭环。
  const route = tap.buildTapRoute(forced)
  assert.ok(route, '主线断点后应由 T 形支线接回闭环')
  assert.deepEqual(buildRouteFromMap(forced), route)
  // 比默认主环恰好多走一段 m3 中段到 T 点、支线全长 972.2 与 m5 T 点到出口，三者相抵后净增即支线全长。
  assert.ok(Math.abs(route.length - (baseline.length + ready.length)) < 1e-6, `支线闭环长度 ${route.length}`)
  assert.deepEqual(
    route.steps.map((step) => `${step.instanceId}:${step.variantId}`),
    [
      'm1:through', 'm17:a', 'm2:through', 'm19:b-through',
      'm3:tap-in-tap-1', 'm20:through', 'm5:tap-out-tap-1',
      'm12:through', 'm10:through', 'm18:b', 'm6:through', 'm15:through', 'm9:through', 'm16:through'
    ]
  )
  assert.deepEqual(Object.keys(route.marks).sort(), ['A', 'P'])
  // 支线只读规划不改任何输入。
  assert.equal('taps' in base[2], false)
  assert.equal('taps' in base[4], false)
  assert.equal(base.length, 19)
})
