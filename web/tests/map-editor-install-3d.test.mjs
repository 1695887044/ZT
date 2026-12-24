import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createTrackInstance, mapMarkerPaths, parseMap, serializeMap, validateMapMarkers, MODULE_LIST } from '../src/components/track-models/trackRegistry.js'
import { MM, RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { attachmentPaths, createMapAttachment, mountTrackAttachment, sampleAttachment, WEB_FACE, TOP_FACE, attachmentProgress } from '../src/components/track-models/trackAttachmentPlacement.js'
import { guideSegments, projectGuide } from '../src/components/map-editor/attachmentStage.js'
import { attachmentWorldPoint, projectAttachmentOffset } from '../src/components/map-editor/mapEditorAttachments.js'
import { prepareRfidBatchImport } from '../src/components/map-editor/mapEditorRfidImport.js'
import { FRICTION_PLATE, PIN_RACK_PLATE } from '../src/components/track-models/railPlates.js'
import { RACK_MOUNTS, rackMountRange, rackMarkerError } from '../src/components/track-models/pinRackAttachments.js'
import { listParts } from '../src/parts-library/catalog.js'

const rail = { id: 'r1', moduleId: 'straight', params: { length: 1200 }, x: -100, z: 300, rot: Math.PI / 2 }
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-5, a + ' vs ' + b)
const box = (root,name) => new THREE.Box3().setFromObject(root.getObjectByName(name))
const pose = (root) => root.getWorldPosition(new THREE.Vector3()).multiplyScalar(1 / MM)

test('地图按路径方向镜像 RFID、光电侧板和本体，Mark 对准上翼缘顶槽', () => {
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? 1 : -1
    const rfid = createMapAttachment('rfid', { side })
    const sensor = createMapAttachment('photoelectric', { side })
    const inner = side === 'left' ? 'min' : 'max'
    near(box(rfid, 'rfid-adhesive')[inner].x, sign * WEB_FACE)
    const clamp = box(sensor, 'sensor-rail-clamp')
    near(clamp[inner].x, sign * RAIL_PROFILE.flangeWidth / 2)
    assert.ok(clamp.min.y >= RAIL_PROFILE.bottomFlangeY - RAIL_PROFILE.flangeThickness / 2 - 1e-6)
    assert.ok(clamp.max.y <= RAIL_PROFILE.bottomFlangeY + RAIL_PROFILE.flangeThickness / 2)
    assert.ok(sign * pose(sensor.getObjectByName('sensor-body')).x > RAIL_PROFILE.flangeWidth / MM / 2)
    assert.equal(sensor.userData.anchor, 'rail-side')
  }
  const mark = createMapAttachment('mark', {})
  near(mark.getObjectByName('mark-step-1').position.x, RAIL_PROFILE.flangeSlotOffset)
  assert.ok(box(mark, 'mark-step-1').max.y > TOP_FACE)
})

test('保存、导入后保留左右侧和旧底装绑定，拒绝非预期安装面与侧别', () => {
  const markers = {
    rfid: [{ id:'0001', offset:12.25, side:'right', anchor:'rail-web', pathId:'through', label:'入口' }],
    mark: [],
    photoelectric: ['rail-side','rail-underside'].map((anchor,i) => ({ id:'s'+i, offset:100+i*100, side:'left', anchor, pathId:'through', label:'' }))
  }
  const parsed = parseMap(serializeMap([{...rail, markers}]))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances[0].markers, validateMapMarkers(rail, markers).markers)
  const old = createMapAttachment('photoelectric', parsed.instances[0].markers.photoelectric[1])
  assert.equal(old.getObjectByName('sensor-rail-clamp').userData.mount, 'rail-underside-slot')
  for (const bad of [{side:'top'}, {anchor:'rail-side'}, {anchor:'rail-underside'}]) {
    assert.ok(validateMapMarkers(rail,{rfid:[{...markers.rfid[0], ...bad}]}).error)
  }
})

test('三维导引投影能还原直轨和内外弯的安装里程，弯轨偏移线首尾相接', () => {
  const project = v => new THREE.Vector2(v.x*100, v.z*100)
  for (const moduleId of ['straight', 'curve-left', 'curve-right']) {
    const runtime = createTrackInstance({ ...rail, moduleId, params:{} })
    const path = attachmentPaths(runtime).values().next().value
    for (const side of ['left', 'right']) {
      const segments = guideSegments(path, 'rfid', { side })
      for (const [i, { a,b,start,length }] of segments.entries()) {
        if (i) near(segments[i-1].b.distanceTo(a), 0)
        const pixel = project(a.clone().lerp(b,0.4))
        const hit = projectGuide(segments, project, pixel)
        near(hit.distance,0)
        near(hit.offset,start+length*0.4)
      }
    }
  }
})

test('端头切轨行车折返，安装沿同一根轨全长，越过中点不换工位或翻转侧别', () => {
  const project = v => new THREE.Vector2(v.x / MM, v.z / MM)
  for (const [length, pitch] of [[470, 250], [620, 360], [200, 100]]) {
    const instance = { ...rail, moduleId: 'end-transfer', params: { length, pitch } }
    const runtime = createTrackInstance({ ...instance, x: 0, z: 0, rot: 0 })
    assert.equal(runtime.def.paths(instance.params)[0].jumps.length, 1)
    const paths = attachmentPaths(runtime)
    assert.equal(paths.size, 1)
    const path = paths.get('transfer')
    assert.equal(path.length, length)
    assert.equal(path.segments.length, 1)
    for (const kind of Object.keys(FRICTION_PLATE.mounts)) {
      const marker = { pathId: 'transfer', id: kind }
      const guides = guideSegments(path, kind, marker)
      const [{ a, b }] = guides
      near(a.z / MM, -length / 2)
      near(b.z / MM, length / 2)
      near(a.x, b.x)
      const gap = project(a.clone().lerp(b, 0.5))
      gap.x += pitch / 2
      near(projectGuide(guides, project, gap).distance, pitch / 2)
      const obj = createMapAttachment(kind, marker)
      for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
        marker.offset = length * fraction
        const point = sampleAttachment(path, marker.offset)
        near(point.x, -pitch / 2)
        near(point.z, marker.offset - length / 2)
        near(point.yaw, 0)
        near(attachmentProgress(instance.moduleId, marker, point), 0)
        near(projectGuide(guides, project, project(a.clone().lerp(b, fraction))).offset, marker.offset)
        const glyph = attachmentWorldPoint(instance, marker, 45)
        near(projectAttachmentOffset(instance, marker.pathId, glyph, 45).offset, marker.offset)
        mountTrackAttachment(runtime, obj, marker, point)
        for (const progress of [0, 0.5, 1]) {
          runtime.setProgress(progress)
          near(pose(obj).x, (progress - 0.5) * pitch)
          near(pose(obj).z, point.z)
        }
      }
    }
  }
})

test('所有工字轨沿用摩擦轨道板全长和安装面，齿轮齿条板独立保留边距', () => {
  for (const part of listParts('track')) assert.equal(part.railPlate, part.id === 'track-pin-rack' ? PIN_RACK_PLATE : FRICTION_PLATE)
  assert.equal(PIN_RACK_PLATE.mounts, RACK_MOUNTS)
  assert.deepEqual(rackMountRange('rfid'), { min: 34, max: 446 })
  const item = { id: 'R', kind: 'rfid', side: 'left', offset: 34 }
  assert.equal(rackMarkerError([item]), '')
  assert.ok(rackMarkerError([{ ...item, offset: 33 }]))
  for (const def of MODULE_LIST) {
    assert.equal(def.railPlate, FRICTION_PLATE, def.id)
    const instance = { ...rail, moduleId: def.id, params: {} }
    const paths = mapMarkerPaths(instance)
    assert.ok(paths.length, def.id)
    for (const { id: pathId, lengthMm } of paths) {
      for (const [kind, anchor] of Object.entries({ rfid: 'rail-web', qrcode: 'rail-web', mark: 'rail-top', photoelectric: 'rail-side' })) {
        assert.equal(def.railPlate.mounts[kind].anchor, anchor)
        const check = offset => validateMapMarkers(instance, { [kind]: [{ id: kind, pathId, offset, anchor }] })
        for (const offset of [0, lengthMm / 2, lengthMm]) assert.equal(check(offset).error, null)
        assert.match(check(lengthMm + 0.01).error, /超出/)
      }
    }
  }
})

test('同为直轨，齿轮齿条板沿用独立安装面，导引、吸附和批量导入均按附件中心留边', () => {
  const instance = { ...rail, plateId: 'pin-rack', params: { length: 600 } }
  const runtime = createTrackInstance(instance)
  assert.equal(runtime.def.railPlate, PIN_RACK_PLATE)
  const path = attachmentPaths(runtime).get('through')
  const project = v => new THREE.Vector2(v.x / MM, v.z / MM)
  for (const [kind, mount] of Object.entries(PIN_RACK_PLATE.mounts)) {
    const half = mount.length / 2
    const guides = guideSegments(path, kind, { side: 'left' }, runtime.def.railPlate)
    assert.equal(guides.length, 1)
    const [{ a, b, start, length }] = guides
    near(start, half)
    near(length, 600 - mount.length)
    near(a.z / MM, -300 + half)
    near(b.z / MM, 300 - half)
    near(projectGuide(guides, project, project(b)).offset, 600 - half)
    const marker = { id: 'test', side: 'right', anchor: mount.anchor, offset: half }
    assert.equal(validateMapMarkers(instance, { [kind]: [marker] }).error, null)
    assert.ok(validateMapMarkers(instance, { [kind]: [{ ...marker, offset: half - 1 }] }).error)
    assert.ok(validateMapMarkers(instance, { [kind]: [{ ...marker, anchor: FRICTION_PLATE.mounts[kind].anchor }] }).error)
  }
  assert.equal(prepareRfidBatchImport(instance, 'R1,R2', { startOffset: 34, spacing: 532 }).ok, true)
  assert.match(prepareRfidBatchImport(instance, 'R1', { startOffset: 33 }).error, /34–566/)
})

test('普通平移轨两条安装线贯通全长，旧跨线附件和批量导入按原位置归入 A、B 线', () => {
  const instance = { ...rail, moduleId: 'translation', params: { length: 860 } }
  const paths = attachmentPaths(createTrackInstance(instance))
  assert.deepEqual([...paths.keys()], ['a-through', 'b-through'])
  for (const path of paths.values()) {
    assert.equal(path.length, 860)
    assert.equal(path.segments.length, 1)
    near(path.segments[0].a.x, path.segments[0].b.x)
  }
  const rfid = ['cross-a-b', 'cross-b-a'].flatMap(pathId => [20, 430, 600, 855].map(offset => ({ id: pathId + offset, pathId, offset })))
  const parsed = parseMap({ modules: [{ ...instance, markers: { rfid } }] })
  assert.equal(parsed.error, null)
  const markers = parsed.instances[0].markers.rfid
  assert.deepEqual(markers.map(m => m.pathId), ['a-through', 'a-through', 'b-through', 'b-through', 'b-through', 'b-through', 'a-through', 'a-through'])
  assert.deepEqual(markers.map(m => m.offset), rfid.map(m => m.offset))
  assert.deepEqual(parseMap(serializeMap(parsed.instances)).instances[0].markers.rfid, markers)
  assert.deepEqual(prepareRfidBatchImport(instance, JSON.stringify(rfid)).markers.rfid, markers)
})

test('所有注册模块安装面与三维预览取同一局部路径，两端及中段位置正确', () => {
  for (const { id } of MODULE_LIST) {
    const instance = { id:'r', moduleId:id, x:0, z:0, rot:0, params:{} }
    const runtime = createTrackInstance(instance)
    const paths = attachmentPaths(runtime)
    const obj = createMapAttachment('mark', {})
    for (const p of mapMarkerPaths(instance)) {
      const path = paths.get(p.id)
      near(path.length, p.lengthMm)
      for (const offset of [0, p.lengthMm * 0.4, p.lengthMm]) {
        const marker = { pathId:p.id, offset }
        const point = sampleAttachment(path, offset)
        runtime.setProgress?.(attachmentProgress(id,marker,point))
        mountTrackAttachment(runtime,obj,marker,point)
        const world = pose(obj)
        near(world.x, point.x)
        near(world.y, point.y)
        near(world.z, point.z)
        const normal = new THREE.Vector3(1,0,0).transformDirection(obj.matrixWorld)
        near(normal.x, Math.cos(point.yaw))
        near(normal.z, -Math.sin(point.yaw))
      }
    }
  }
})

test('旋转、平移与提升后地图附件继续跟随原轨道', () => {
  for (const moduleId of ['rot90_single','end-transfer','translation','lift']) {
    const runtime = createTrackInstance({ ...rail, moduleId, params: {} })
    const [pathId,path] = attachmentPaths(runtime).entries().next().value
    const marker = { pathId, offset:path.length*0.35 }
    const obj = createMapAttachment('rfid',marker)
    mountTrackAttachment(runtime,obj,marker,sampleAttachment(path,marker.offset))
    runtime.setProgress(0)
    const start = pose(obj)
    runtime.setProgress(1)
    assert.ok(pose(obj).distanceTo(start)>10, moduleId)
    runtime.setProgress(0)
    near(pose(obj).distanceTo(start),0)
  }
})
