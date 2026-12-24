import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createDefaultMap,
  tapCandidateRanges
} from '../src/components/track-models/trackRegistry.js'
import {
  TAP_TOOL_ENTRY,
  TAP_TOOL_ID,
  tapRailPointWorld,
  tapRangeHit,
  snapTapStartZ,
  findTapCandidateTarget,
  tapBlockingStationOffset
} from '../src/components/map-editor/mapEditorTapInteraction.js'

const approx = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应约等于 ${expected}`)
}

test('T 工具是显式独立工具，不占用或替换注册表的普通模块标识', () => {
  assert.equal(TAP_TOOL_ID, 'tap-branch')
  assert.deepEqual(Object.keys(TAP_TOOL_ENTRY).sort(), ['icon', 'id', 'tone', 'uiKind'])
  const map = createDefaultMap()
  assert.equal(map.some((instance) => instance.moduleId === TAP_TOOL_ID), false)
  assert.equal(map.length, 19)
})

test('直轨局部坐标的俯视投影与注册表一致，默认 m3→m5 优先得到 972.2 mm 垂线足', () => {
  const map = createDefaultMap()
  const candidates = tapCandidateRanges(map)
  const m3 = map.find((instance) => instance.id === 'm3')
  const m5 = map.find((instance) => instance.id === 'm5')
  const originWorld = tapRailPointWorld(m3, -400)
  const targetWorld = tapRailPointWorld(m5, 0)
  assert.deepEqual({ x: originWorld.x, z: originWorld.z }, { x: 3005, z: 0 })
  assert.deepEqual({ x: targetWorld.x, z: targetWorld.z }, { x: 3005, z: 972.2 })

  const target = findTapCandidateTarget({
    instances: map,
    candidates,
    pointerWorld: targetWorld,
    originWorld,
    scale: 0.2
  })
  assert.ok(target)
  assert.deepEqual(target.raw, { type: 'tap', instanceId: 'm5', z: 0 })
  assert.equal(target.rangeIndex, 0)
  assert.equal(target.footSnapped, true)
  assert.equal(target.world.x, 3005)
  assert.equal(target.world.z, 972.2)
  approx(Math.hypot(target.world.x - originWorld.x, target.world.z - originWorld.z), 972.2)
})

test('区段起笔靠近刻度时吸附到最近刻度，其它位置保留连续 z 并夹在合法区间', () => {
  const candidate = { ranges: [{ lo: -675, hi: -355 }], ticks: [-600, -500, -400] }
  assert.deepEqual(snapTapStartZ(candidate, candidate.ranges[0], -430, { scale: 0.15, tickSnapPx: 8 }), {
    z: -400,
    tickSnapped: true
  })
  assert.deepEqual(snapTapStartZ(candidate, candidate.ranges[0], -430, { scale: 0.5, tickSnapPx: 8 }), {
    z: -430,
    tickSnapped: false
  })
  assert.deepEqual(snapTapStartZ(candidate, candidate.ranges[0], -900, { scale: 0.15, tickSnapPx: 0 }), {
    z: -675,
    tickSnapped: false
  })
  assert.deepEqual(tapRangeHit(candidate, -355).z, -355)
  assert.deepEqual(tapRangeHit(candidate, -180), null)
})

test('中段命中只在连续合法区段附近生效，不会把工位禁区或其它轨的近邻误当成目标', () => {
  const map = createDefaultMap()
  const candidates = tapCandidateRanges(map)
  const m3 = map.find((instance) => instance.id === 'm3')
  const m5 = map.find((instance) => instance.id === 'm5')
  const originWorld = tapRailPointWorld(m3, -400)
  const find = (pointerWorld, extra = {}) => findTapCandidateTarget({
    instances: map,
    candidates,
    pointerWorld,
    originWorld,
    scale: 0.2,
    ...extra
  })
  const stationZone = tapRailPointWorld(m5, 100)
  assert.equal(find(stationZone), null)
  const sideways = { x: tapRailPointWorld(m5, 0).x + 100, z: 972.2 }
  assert.equal(find(sideways), null)
  assert.equal(find(tapRailPointWorld(m5, 0), { excludeInstanceId: 'm5' }), null)
})

test('起点垂足落在目标轨禁区时，退回指针投影；垂足合法时优先垂足而非指针投影', () => {
  const railA = { id: 'a', moduleId: 'straight', x: 0, z: 0, rot: 0, params: { length: 1400 } }
  const railB = { id: 'b', moduleId: 'straight', x: 900, z: 0, rot: 0, params: { length: 1400 } }
  const candidates = [
    { instanceId: 'a', ranges: [{ lo: -600, hi: 600 }], ticks: [0] },
    { instanceId: 'b', ranges: [{ lo: -500, hi: -100 }, { lo: 100, hi: 500 }], ticks: [] }
  ]
  // railB 沿世界 +Z，其垂足禁区 [-100,100] 必须排除，因此落在指针投影 z=-180。
  const pointer = { x: 905, z: -180 }
  const target = findTapCandidateTarget({
    instances: [railA, railB],
    candidates,
    pointerWorld: pointer,
    originWorld: { x: 0, z: 0 },
    scale: 0.2
  })
  assert.ok(target)
  assert.deepEqual(target.raw, { type: 'tap', instanceId: 'b', z: -180 })
  assert.equal(target.footSnapped, false)
  assert.equal(target.rangeIndex, 0)
  approx(target.perpPx, 1)

  const footInside = findTapCandidateTarget({
    instances: [railA, railB],
    candidates: [candidates[0], { instanceId: 'b', ranges: [{ lo: -500, hi: 500 }], ticks: [] }],
    pointerWorld: { x: 905, z: -240 },
    originWorld: { x: 0, z: 0 },
    scale: 0.2
  })
  assert.equal(footInside.footSnapped, true)
  assert.equal(footInside.z, 0)
})

test('工位偏移与已有 T 口净距不足时由界面拦截，边界与无 T 直轨保持可用', () => {
  const instance = { id: 's', moduleId: 'straight', taps: [{ portId: 'tap-1', z: -200, side: 1 }] }
  assert.deepEqual(tapBlockingStationOffset(instance, -150), { portId: 'tap-1', z: -200, side: 1 })
  assert.equal(tapBlockingStationOffset(instance, -100), null)
  assert.equal(tapBlockingStationOffset(instance, 200), null)
  assert.equal(tapBlockingStationOffset(instance, Number.NaN), null)
  const clean = { id: 's2', moduleId: 'straight' }
  assert.equal(tapBlockingStationOffset(clean, 0), null)
})
