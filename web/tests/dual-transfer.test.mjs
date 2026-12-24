import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import {
  buildPortIndex, createTrackInstance, getLibraryEntry, getModule, localToWorld, mapMarkerPaths,
  parseMap, placeModuleAtPortWithFit, resolveParams, serializeMap, tapTransitionsFrom,
  updateInstanceParamsWithLinkage, worldPaths, worldPorts, buildRouteFromMap
} from '../src/components/track-models/trackRegistry.js'
import { attachmentPaths, createMapAttachment, mountTrackAttachment, sampleAttachment } from '../src/components/track-models/trackAttachmentPlacement.js'
import { attachmentWorldPoint, projectAttachmentOffset } from '../src/components/map-editor/mapEditorAttachments.js'
import { resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'
import { MM } from '../src/components/track-models/railProfile.js'
import { buildPart } from '../src/parts-library/partModels.js'

const def = getModule('dual-transfer')
const near = (a, b) => assert.ok(Math.abs(a-b)<1e-4, a+' ≠ '+b)
function dual(rot = 0) {
  const params = resolveParams(def, { length: 760, pitch: 430 })
  return { id: 'd', moduleId: def.id, name: def.name, params, markers: def.defaultMarkers(params), x: 120, y: 24, z: 240, rot, station: null }
}
function extend(map, key, id, length = 900) {
  const placement = placeModuleAtPortWithFit('straight', { length }, key, map)
  assert.equal(placement.status, 'placed', placement.message)
  map.push({ id, moduleId: 'straight', name: id, ...placement.pose, params: placement.params, station: null })
  assert.equal(buildPortIndex(map).links.get(key), id + ':in')
}

test('双轨切轨仅有两根等长直轨和主轨 Mark，无底部支撑，两轨等距同步往返', () => {
  const part = buildPart('track-dual-transfer', { params: { length: 760, pitch: 430 } })
  const main = part.root.getObjectByName('main-rail')
  const aux = part.root.getObjectByName('aux-rail')
  const mark = main.getObjectByName('track-attachment-mark')
  assert.equal(main.parent, aux.parent)
  for (const name of ['guide-base', 'guide-strip', 'cross-member', 'rail-seat', 'slider']) {
    assert.equal(part.root.getObjectByName(name), undefined, name)
  }
  part.root.traverse(obj => {
    if (obj.geometry) assert.ok(main.getObjectById(obj.id) || aux.getObjectById(obj.id), obj.name)
  })
  for (const rail of [main, aux]) {
    const size = new Box3().setFromObject(rail).getSize(new Vector3())
    near(size.z / MM, 760)
    near(size.x / MM, 108)
  }
  const x = obj => obj.getWorldPosition(new Vector3()).x / MM
  function check() {
    near(x(main), 430 * part.getStatus().progress)
    near(x(main) - x(aux), 430)
    near(x(mark), x(main))
    const frame = part.getFrameBox(new Box3().setFromObject(part.root))
    near(frame.min.x / MM, -430 - 54)
    near(frame.max.x / MM, 430 + 54)
  }
  check()
  for (const action of ['to-b', 'to-a']) {
    assert.ok(part.invoke(action).accepted)
    for (let i = 0; i < 100 && part.isMoving(); i++) { part.update(.025); check() }
    near(x(action === 'to-b' ? aux : main), 0)
  }
  part.dispose()
})

test('旋转放置后从任意位置取景都包含完整横移范围，且不改变轨道位置', () => {
  for (const rot of [0, Math.PI / 2, 2.34]) {
    const model = createTrackInstance(dual(rot))
    const expected = new Box3().setFromObject(model.group)
    model.setProgress(1)
    expected.expandByObject(model.group)
    for (const t of [0, 0.35, 1]) {
      model.setProgress(t)
      const frame = model.expandMotionBounds(new Box3())
      near(frame.min.distanceTo(expected.min), 0)
      near(frame.max.distanceTo(expected.max), 0)
      near(model.carriage.position.x / MM, t * 430)
    }
  }
})

test('主干道前后连接不变，2 号位主轨两端独立延伸支轨，旋转后仍精确对接且可保存恢复', () => {
  for (const rot of [0, Math.PI / 2, Math.PI, 3*Math.PI/2, 0.432]) {
    const track = dual(rot)
    const map = [track]
    for (const key of ['main-in', 'main-out', 'branch-out', 'branch-in']) extend(map, 'd:'+key, key)
    const index = buildPortIndex(map)
    assert.equal(index.links.size, 8)
    const model = createTrackInstance(track)
    const ports = worldPorts(track)
    for (const t of [0, 1]) {
      model.setProgress(t)
      for (const end of [-1, 1]) {
        const check = (rail, lane) => {
          const point = rail.localToWorld(new Vector3(0, 0, end*380*MM)).divideScalar(MM)
          const port = ports.find(p => p.id === lane + (end === 1 ? '-out' : '-in'))
          for (const axis of ['x', 'y', 'z']) near(point[axis], port.world[axis])
        }
        check(t === 0 ? model.mainRail : model.auxRail, 'main')
        if (t === 1) check(model.mainRail, 'branch')
      }
      assert.deepEqual(worldPorts(track), ports)
    }
    const changed = updateInstanceParamsWithLinkage(map, 'd', { pitch: 670, length: 860 })
    assert.ok(changed.ok, changed.message)
    const restored = parseMap(JSON.stringify(serializeMap(changed.instances)))
    assert.equal(restored.error, null)
    assert.deepEqual(buildPortIndex(restored.instances).links, index.links)
    assert.equal(restored.instances[0].markers.mark[0].pathId, 'main')
  }
})

test('改长时居中停车片保持居中，已移动的 Mark 保持其设定里程', () => {
  const track = dual()
  const shorter = updateInstanceParamsWithLinkage([track], 'd', { length: 320 })
  assert.ok(shorter.ok, shorter.message)
  assert.equal(shorter.instances[0].markers.mark[0].offset, 160)
  assert.equal(track.markers.mark[0].offset, 380)
  track.markers.mark[0].offset = 260
  const longer = updateInstanceParamsWithLinkage([track], 'd', { length: 850 })
  assert.equal(longer.instances[0].markers.mark[0].offset, 260)
  assert.equal(updateInstanceParamsWithLinkage([track], 'd', { length: 250 }).code, 'marker-outside')
})

test('默认接主干道，允许指定 2 号位接入，拒绝无效中心距和长度', () => {
  assert.equal(getLibraryEntry('dual-transfer').moduleId, def.id)
  const start = { id:'s', moduleId:'straight', params:{length:1200}, x:0, z:0, rot:0 }
  for (const entryPortId of ['', 'branch-in', 'main-out']) {
    const config = resolveEditorPlacement(def, {}, { entryPortId })
    const placed = placeModuleAtPortWithFit(def.id, config.params, 's:out', [start], config.options)
    assert.equal(placed.status, 'placed')
    assert.equal(buildPortIndex([start, { ...dual(), ...placed.pose }]).links.get('s:out'), 'd:'+(entryPortId || 'main-in'))
  }
  for (const invalid of [{ pitch: 0 }, { pitch: 5000 }, { length: 199 }, { length: 'bad' }]) {
    assert.equal(resolveEditorPlacement(def, invalid).ok, false)
    const data = serializeMap([dual()])
    Object.assign(data.modules[0].params, invalid)
    assert.match(parseMap(data).error, /双轨平移切轨/)
  }
})

test('主、副轨各自安装附件，投影、里程和横移后的三维位置一致', () => {
  const track = dual(1.26)
  const runtime = createTrackInstance(track)
  assert.deepEqual(mapMarkerPaths(track).map(p=>[p.id,p.lengthMm]), [['main',760],['aux',760]])
  const paths = attachmentPaths(runtime)
  for (const pathId of ['main', 'aux']) {
    const marker = { pathId, id: 'M', offset: 295 }
    const loc = attachmentWorldPoint(track, marker)
    near(projectAttachmentOffset(track, pathId, loc).offset, 295)
    const mark = createMapAttachment('mark', marker)
    mountTrackAttachment(runtime, mark, marker, sampleAttachment(paths.get(pathId), marker.offset))
    for (const t of [0, .4, 1]) {
      runtime.setProgress(t)
      const p = mark.getWorldPosition(new Vector3()).divideScalar(MM)
      const expected = localToWorld(track, { x: 430 * (t - Number(pathId === 'aux')), z: -85 })
      near(p.x, expected.x); near(p.z, expected.z)
    }
  }
})

test('直行优先，驶入支轨的横移点跟随主轨 Mark，反向路径互逆', () => {
  const track = dual()
  track.markers.mark[0].offset = 315
  const [through, forward] = tapTransitionsFrom(track, 'main-in')
  assert.equal(through.exitPortId,'main-out')
  assert.equal(through.jumps.length,0)
  assert.equal(forward.exitPortId,'branch-out')
  assert.deepEqual(forward.points.map(p=>[p.x,p.z]), [[0,-380],[0,-65],[430,-65],[430,380]])
  const reverse = tapTransitionsFrom(track, 'branch-out').find(t => t.exitPortId === 'main-in')
  assert.deepEqual(reverse.points, [...forward.points].reverse())
  assert.deepEqual(reverse.jumps[0].bridge,{from:1,to:0})
  assert.equal(worldPaths(track,{physical:true}).length,2)
  const map = [track]
  extend(map, 'd:branch-out', 'spur')
  assert.equal(buildRouteFromMap(map), null)
})

test('支轨接入闭环时从主轨 Mark 横移，回程端头切轨各自独立，行程不计入轮行里程', () => {
  const track = dual()
  track.markers.mark[0].offset = 315
  const map = [track]
  extend(map, 'd:branch-out', 'spur')
  extend(map, 'd:main-in', 'entry')
  // 入口和支轨的外端位于 z=±1280，回程线与主干道中心相隔 900 mm。
  const fixed = (id, moduleId, x, z, rot, params) => ({
    id, moduleId, params, x: track.x + x, z: track.z + z, y: track.y, rot, station: null
  })
  map.push(
    fixed('front', 'end-transfer', 665, 1515, Math.PI, { length: 470, pitch: 470 }),
    fixed('return', 'straight', 900, 0, 0, { length: 2560 }),
    fixed('rear', 'end-transfer', 450, -1515, 0, { length: 470, pitch: 900 })
  )
  const route = buildRouteFromMap(map)
  assert.equal(route.steps[0].variantId, 'to-front')
  assert.equal(route.jumps.length, 3)
  assert.deepEqual(route.jumps.map(j => map[j.instanceIndex].id), ['d', 'front', 'rear'])
  const jump = route.jumps[0]
  near(jump.s, 315)
  near(jump.to.x - jump.x, 430)
  near(jump.to.z, jump.z)
  near(route.length, 6060)
})
