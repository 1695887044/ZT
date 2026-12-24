import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Euler, MeshBasicMaterial } from 'three'
import {
  buildPortIndex, buildRouteFromMap, createTrackInstance, getModule, localToWorld, parseMap,
  placeModuleAtPort, placeModuleAtPortWithFit, resizeStraightFreeEnd, resolveParams, sampleMapRoute, sampleMapVehicle,
  serializeMap, stationWorld, straightRiseMm, updateInstanceParamsWithLinkage, worldPaths, worldPorts, worldToLocalPoint
} from '../src/components/track-models/trackRegistry.js'
import { attachmentPaths, createMapAttachment, mountTrackAttachment, sampleAttachment } from '../src/components/track-models/trackAttachmentPlacement.js'
import { attachmentWorldPoint, projectAttachmentOffset } from '../src/components/map-editor/mapEditorAttachments.js'
import { resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'
import { MM, RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { createSlopeJoints } from '../src/components/track-models/slopeJoint.js'
import { buildPart } from '../src/parts-library/partModels.js'

const near = (a,b,eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a+' ≠ '+b)
function samePoint(a,b) { for (const key of ['x','y','z']) near(a[key], b[key]) }
const def = getModule('straight')
function straight(slopeDeg,rot = 0) {
  return { id:'s',moduleId:'straight', name:def.name,x:110,y:50,z:75,rot,station:null,
    params: slopeDeg === undefined ? {length:1200} : {length:1200,slopeDeg} }
}
function append(map, key, id, params = {}, moduleId = 'straight', entryPortId = 'in') {
  const r = placeModuleAtPortWithFit(moduleId,params,key,map,{entryPortId})
  assert.equal(r.status, 'placed', r.message)
  const item = {id,moduleId,...r.pose,station:null}
  map.push(item)
  assert.equal(buildPortIndex(map).links.get(key),id+':'+entryPortId)
  return item
}
function slopeLoop(slopeDeg = 8, length = 1800) {
  const angle = slopeDeg * Math.PI / 180
  const run = length * Math.cos(angle), rise = length * Math.sin(angle)
  const rail = (id, x, z, y, rot, moduleId, params) => ({ id, x, z, y, rot, moduleId, params, station: null })
  const tracks = [0, 640].map((z,i) => rail('s'+i, run/2, z, rise/2, Math.PI/2, 'straight', { length, slopeDeg }))
  tracks[0].station = { key: 'P', offset: -320 }
  tracks.push(rail('low', -235, 320, 0, Math.PI/2, 'end-transfer', {length:470, pitch:640}),
              rail('high', run+235, 320, rise, -Math.PI/2, 'end-transfer', {length:470, pitch:640}))
  return tracks
}

test('坡度以度为单位，旧图缺省水平，保留显式零值和正负小数，非法角度不落图', () => {
  assert.equal(def.params.slopeDeg.unit,'°')
  assert.equal(resolveParams(def,{}).slopeDeg,0)
  for (const slope of [undefined,0,3.5,-1.25]) {
    const item = straight(slope)
    assert.deepEqual(parseMap(JSON.stringify(serializeMap([item]))).instances,[item])
    near(worldPorts(item)[1].world.y-worldPorts(item)[0].world.y, 1200*Math.sin((slope||0)*Math.PI/180))
  }
  for (const slopeDeg of [90,-90,'',null,NaN,Infinity,'abc']) {
    const item = straight()
    assert.equal(resolveEditorPlacement(def,{slopeDeg}).ok,false)
    const result = updateInstanceParamsWithLinkage([item],'s',{slopeDeg})
    assert.equal(result.ok,false)
    assert.match(parseMap({modules:[straight(slopeDeg)]}).error,/坡度/)
  }
})

test('坡轨在旋转后的三维姿态、两端、工位、T 点、俯视投影和附件里程一致', () => {
  for (const degree of [3,-6.5]) for (const rot of [0,Math.PI/2,-1.27]) {
    const item = straight(degree,rot)
    item.station = {key:'P',offset:140}
    item.taps = [{portId:'tap-1',z:-190,side:1}]
    const model = createTrackInstance(item)
    const ports = worldPorts(item)
    const world = z => model.group.localToWorld(new Vector3(0,0,z*MM)).divideScalar(MM)
    for (const [i,z] of [-600,600,-190].entries()) {
      const pos = world(z)
      samePoint(pos,ports[i].world)
      near(worldToLocalPoint(item,pos).z,z)
      near(worldToLocalPoint(item,{x:pos.x,z:pos.z}).z,z)
    }
    samePoint(world(140),stationWorld(item).world)
    const [a,b] = worldPaths(item)[0].points
    near(Math.hypot(b.z-a.z,b.x-a.x),1200*Math.cos(degree*Math.PI/180))
    near(b.y-a.y,straightRiseMm(item.params))
    const marker = {id:'M',offset:936,pathId:'through'}
    const pt = attachmentWorldPoint(item,marker,52)
    near(projectAttachmentOffset(item,'through',pt,52).offset,936)
    const mark = createMapAttachment('mark',marker)
    mountTrackAttachment(model,mark,marker,sampleAttachment(attachmentPaths(model).get('through'),marker.offset))
    samePoint(mark.getWorldPosition(new Vector3()).divideScalar(MM),world(336))
  }
})

test('按两端任一端口接入，调坡和改长保留已连接端，后续水平轨与双轨继承标高', () => {
  for (const entry of ['in','out']) {
    const map = [straight(0,1.12)]
    const ramp = append(map,'s:out','r',{length:1200,slopeDeg:3},'straight',entry)
    const key = 'r:'+(entry === 'in' ? 'out' : 'in')
    const updated = updateInstanceParamsWithLinkage(map,'r',{slopeDeg:-2.5})
    assert.ok(updated.ok, updated.message)
    assert.deepEqual(updated.instances[0],map[0])
    const resized = resizeStraightFreeEnd(updated.instances,'r',1450)
    assert.equal(resized.status,'resized',resized.message)
    assert.deepEqual(buildPortIndex(resized.instances).links,buildPortIndex(map).links)
    const delta = 1450 * Math.sin(-2.5*Math.PI/180) * (entry === 'in' ? 1 : -1)
    const flat = append(resized.instances,key,'landing')
    near(flat.y,50+delta)
    const dual = append(resized.instances,'landing:out','dual',{},'dual-transfer','main-in')
    near(dual.y,flat.y)
    assert.equal(ramp.params.slopeDeg,3)
  }
})

test('两端已接时改坡只移动出口侧，闭环存在冲突则原样返回', () => {
  const map = [straight(0,0.62)]
  append(map,'s:out','r')
  append(map,'r:out','tail')
  const changed = updateInstanceParamsWithLinkage(map,'r',{slopeDeg:3})
  assert.ok(changed.ok,changed.message)
  assert.deepEqual(changed.instances[0],map[0])
  near(changed.instances[2].y,50+1200*Math.sin(Math.PI/60))
  assert.deepEqual(buildPortIndex(parseMap(serializeMap(changed.instances)).instances).links,buildPortIndex(map).links)
  const loop=slopeLoop()
  const blocked=updateInstanceParamsWithLinkage(loop,'s0',{slopeDeg:4})
  assert.equal(blocked.code,'linkage-conflict')
  assert.equal(blocked.instances,loop)
})

test('闭环按真实轨长计里程，正向上坡、反向下坡，横移期间保留端头高度',()=>{
  const map = parseMap(serializeMap(slopeLoop())).instances
  const route = buildRouteFromMap(map)
  assert.equal(buildPortIndex(map).free.length,0)
  near(route.length,4540)
  near(route.marks.P.s,580)
  const rise=1800*Math.sin(8*Math.PI/180)
  near(route.jumps[0].y,rise)
  near(route.jumps[0].to.y,rise)
  for (const [s,deg] of [[900,8],[3170,-8],[2035,0]]) {
    const p=sampleMapVehicle(route,s,118.8)
    near(p.pitch*180/Math.PI,deg)
    near(p.y,deg ? rise/2 : rise)
    const actual = new Vector3(0,0,1).applyEuler(new Euler(-p.pitch,p.heading,0,'YXZ'))
    const q=sampleMapRoute(route,s)
    near(actual.y,q.dy);near(actual.x,q.dx);near(actual.z,q.dz)
  }
  near(sampleMapVehicle(route,1800,118.8).pitch*180/Math.PI,4)
})

test('单件预览按正负角度倾斜，轨长 1200 mm、3° 时高差约 62.8 mm',()=>{
  for(const slopeDeg of [-3,0,3]) {
    const part = buildPart('track-straight',{params:{slopeDeg}})
    near(part.root.children[0].rotation.x,-slopeDeg*Math.PI/180)
    assert.match(part.getStatus().detail,/坡度/)
    if(slopeDeg === 3) assert.match(part.getStatus().detail,/62.8/)
    part.dispose()
  }
})

function slopeWithLandings(slopeDeg = 12) {
  const rails = slopeLoop(slopeDeg,1500)
  rails[0].station = {key:'P',offset:-550}
  const low = rails[2], high = rails[3]
  low.x -= 950
  high.x += 950
  for (const ramp of rails.slice(0,2)) {
    rails.push({...ramp, id:ramp.id+'-in', station:null, x:-475, y:0, params:{length:950}})
    rails.push({...ramp, id:ramp.id+'-out', station:null, x:high.x-710, y:high.y, params:{length:950}})
  }
  return rails
}

const mats = { rail: new MeshBasicMaterial(), groove: new MeshBasicMaterial() }

test('楔形补缝只出现在坡顶，地图、端口和两段直线的走行里程不变', () => {
  const map = slopeWithLandings()
  const saved = serializeMap(map)
  const route = buildRouteFromMap(map)
  const joints = createSlopeJoints(map, mats)
  assert.deepEqual([...joints.keys()], ['s0-out','s1-out'])
  for (const pieces of joints.values()) assert.equal(pieces.length, 1)
  assert.deepEqual(serializeMap(map), saved)
  assert.deepEqual(buildRouteFromMap(map), route)
  assert.equal(buildPortIndex(map).free.length, 0)
  near(route.length, 7740)
  const crest = route.steps.find(step => step.instanceId === 's0').endS
  near(sampleMapRoute(route, crest - 0.01).dy, Math.sin(12 * Math.PI / 180))
  near(sampleMapRoute(route, crest + 0.01).dy, 0)
  assert.equal(createSlopeJoints(parseMap(saved).instances, mats).size, 2)
})

test('正反向拼接时楔块两端贴合实际翼缘、腹板和六条槽线，保留工字截面', () => {
  const p = RAIL_PROFILE
  // 截面每个部位取一个轮廓顶点，验证补块的两排顶点分别落在原轨的两个端面。
  const corners = [p.topFlangeY, p.bottomFlangeY].map(y => [
    p.flangeWidth / 2 - p.flangeRadius, y + p.flangeThickness / 2
  ])
  corners.push([p.webWidth / 2, p.webY + p.webHeight / 2])
  for (const s of [-1, 1]) {
    for (const y of [p.topSlotY, p.bottomSlotY]) {
      corners.push([s * p.flangeSlotOffset + p.flangeSlotWidth / 2, y + p.flangeSlotThickness / 2])
    }
    corners.push([s * p.webSlotOffset + p.webSlotWidth / 2, p.webY + p.webSlotHeight / 2])
  }
  for (const slope of [12, -12, 0.1]) for (const entry of ['in', 'out']) {
    const ramp = straight(slope, 1.27)
    const map = [ramp]
    const high = slope > 0 ? 'out' : 'in'
    const flat = append(map, 's:' + high, 'flat', {length: 950}, 'straight', entry)
    const [joint] = createSlopeJoints(map, mats).get('flat')
    const model = createTrackInstance(flat, {materials:mats})
    model.group.add(joint)
    joint.updateWorldMatrix(true, true)
    assert.equal(joint.children.length, 9)
    for (const [i, [x,y]] of corners.entries()) {
      const {geometry, material} = joint.children[i]
      assert.equal(material, i < 3 ? mats.rail : mats.groove)
      const {start, count} = geometry.drawRange
      const vertices = Array.from({length:count}, (_, j) => new Vector3()
        .fromBufferAttribute(geometry.attributes.position, start + j).applyMatrix4(joint.matrixWorld))
      for (const [rail, end] of [[flat, entry], [ramp, high]]) {
        const mirror = rail === ramp && high === entry ? -1 : 1
        const point = localToWorld(rail, {x:mirror*x/MM, y:y/MM, z:(end === 'out' ? 1 : -1)*rail.params.length/2})
        const target = new Vector3(point.x, point.y, point.z).multiplyScalar(MM)
        assert.ok(vertices.some(v => v.distanceTo(target) < 1e-6), rail.id + ' 端面未贴合，部位 ' + i)
      }
    }
  }
})

test('平接、同坡、空闲端、异线、T 接点、切轨和水平偏转均不生成楔块', () => {
  const map = [straight(12)]
  assert.equal(createSlopeJoints(map, mats).size, 0)
  const flat = append(map, 's:out', 'flat')
  assert.equal(createSlopeJoints([map[0], {...flat, lineId:'other'}], mats).size, 0)
  const bent = {...flat, rot:0.15}
  const a = worldPorts(flat)[0].world, b = worldPorts(bent)[0].world
  bent.x += a.x - b.x
  bent.z += a.z - b.z
  assert.equal(buildPortIndex([map[0],bent]).links.size, 2)
  assert.equal(createSlopeJoints([map[0],bent], mats).size, 0)
  for (const slopeDeg of [0, 12]) {
    const pair = [straight(slopeDeg)]
    append(pair, 's:out', 'next', {slopeDeg})
    assert.equal(createSlopeJoints(pair, mats).size, 0)
  }
  const branch = [{...straight(0), taps:[{portId:'tap-1',z:0,side:1}]}]
  const tap = worldPorts(branch[0]).find(p => p.tap)
  branch.push({...straight(-12), id:'branch', ...placeModuleAtPort('straight', {slopeDeg:-12}, tap.world, tap.dir, 'in')})
  assert.equal(buildPortIndex(branch).links.get('s:tap-1'), 'branch:in')
  assert.equal(createSlopeJoints(branch, mats).size, 0)
  assert.equal(createSlopeJoints(slopeLoop(), mats).size, 0)
})
