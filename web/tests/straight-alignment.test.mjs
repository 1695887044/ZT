import assert from 'node:assert/strict'
import test from 'node:test'
import { alignmentReferences, planAlignment } from '../src/components/map-editor/straightAlignment.js'
import { attachmentWorldPoint } from '../src/components/map-editor/mapEditorAttachments.js'
import { buildPortIndex, buildRouteFromMap, parseMap, serializeMap, stationWorld, worldPorts } from '../src/components/track-models/trackRegistry.js'
import { newLine } from '../src/components/track-models/lineConfig.js'
import { openRailMap } from './open-rail-map.mjs'

function samePoint(a,b) {
  assert.ok(Math.hypot(a.x-b.x, a.z-b.z) < 1e-6)
}
function loop(items) {
  assert.equal(buildPortIndex(items).free.length, 0)
  const route = buildRouteFromMap(items)
  assert.equal(new Set(route.steps.map(s=>s.instanceId)).size, items.length)
}

for (const corner of [true, false]) {
  test('等长对齐后只补缺少的' + (corner ? '一弯一直' : '两弯一直') + '，保留连接、工位及附件', () => {
    const lines = [newLine()]
    const items = openRailMap({ corner, lower: 5200.625 }).map(m => ({ ...m, lineId: lines[0].id, plateId:'friction' }))
    const initial = structuredClone(items)
    const plan = planAlignment(items,'m1',null,[...items,{id:'m17',lineId:'line-2'}])
    assert.deepEqual(items,initial,'预览不修改原图')
    assert.equal(plan.delta,400.625)
    assert.equal(plan.adjusted[0].params.length,5200.625)
    assert.equal(plan.adjusted.length,items.length)
    samePoint(stationWorld(items[0]).world,stationWorld(plan.adjusted[0]).world)
    assert.equal(plan.adjusted[0].markers.rfid[0].offset,1200)
    assert.equal(plan.closure.added.length,corner ? 2 : 3)
    assert.ok(plan.closure.added.every(m => m.id!=='m17'))
    const after = buildPortIndex(plan.closure.items)
    for (const [key,peer] of buildPortIndex(items).links) assert.equal(after.links.get(key),peer)
    loop(plan.closure.items)
    const read = parseMap(serializeMap(plan.closure.items,{lines}))
    assert.equal(read.error,null)
    loop(read.instances)
    assert.equal(planAlignment(plan.adjusted,'m1').delta,0)
    assert.ok(planAlignment(plan.adjusted,'m1').closure)
    assert.match(planAlignment(read.instances,'m1').message,/两端已连接/)
  })
}

test('反向放置直轨从入口伸缩时，固定出口、RFID 和工位坐标不动', () => {
  for (const upper of [4800, 5500]) {
    const items = openRailMap({upper})
    items[0].rot = -Math.PI/2
    const plan = planAlignment(items,'m1')
    assert.equal(plan.free.portId,'in')
    assert.ok(plan.closure)
    const before = items[0], after = plan.adjusted[0]
    samePoint(worldPorts(before)[1].world,worldPorts(after)[1].world)
    samePoint(stationWorld(before).world,stationWorld(after).world)
    samePoint(attachmentWorldPoint(before,before.markers.rfid[0]),attachmentWorldPoint(after,after.markers.rfid[0]))
  }
})

test('固定端错开时分别支持等长与端面对齐，不自动补弯', () => {
  const items = openRailMap({corner:false})
  items[1].x += 150
  const end = planAlignment(items,'m1')
  const equal = planAlignment(items,'m1','m6',items,true)
  assert.ok(Math.abs(end.length-5350)<1e-6)
  assert.equal(equal.length,5200)
  assert.equal(end.closure,null)
  assert.equal(equal.closure,null)
})

test('多个基准需要点选，有其他缺口时允许等长但不闭合', () => {
  const items = openRailMap()
  items.push({...items[1],id:'m99',z:1350})
  const implicit = planAlignment(items,'m1')
  assert.equal(implicit.candidates.length,2)
  assert.equal(implicit.adjusted,undefined)
  const explicit = planAlignment(items,'m1','m6')
  assert.equal(explicit.delta,400)
  assert.equal(explicit.closure,null)
})

test('排除异线、异层、异板、非平行、坡轨和 T 接驳口，不用悬空直轨作为待调轨', () => {
  for (const change of [{lineId:'line-2'},{y:1},{plateId:'pin-rack'},{rot:0},{params:{length:5200,slopeDeg:1}},
    {taps:[{portId:'tap-1',z:0,side:1}]}]) {
    const items = openRailMap()
    Object.assign(items[1],change)
    assert.equal(alignmentReferences(items,'m1').candidates.length,0)
  }
  const items = openRailMap()
  assert.match(planAlignment(items.slice(0,2),'m1').message,/先连接/)
  items[0].taps=[{portId:'tap-1',z:0,side:1}]
  assert.match(planAlignment(items,'m1').message,/T 接驳口/)
})

test('缩短导致工位或 RFID 越界、目标长度超限时，整次拒绝', () => {
  for (const [length,reason] of [[1800,/工位/],[1000,/超出路径/],[10001,/允许范围/]]) {
    const items = openRailMap({lower:length})
    if (length===1000) items[0].station=null
    const before = structuredClone(items)
    const plan = planAlignment(items,'m1')
    assert.match(plan.message,reason)
    assert.ok(!plan.adjusted && !plan.closure)
    assert.deepEqual(items,before)
  }
})

test('延长会意外吸附第三条轨道时不改变拓扑', () => {
  const items = openRailMap()
  items.push({...items[1], id:'m100',x:5000,z:0,params:{length:1200}})
  const plan = planAlignment(items,'m1')
  assert.match(plan.message,/吸附/)
  assert.ok(!plan.adjusted && !plan.closure)
})
