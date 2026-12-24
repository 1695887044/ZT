import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createRgvVehicle } from '../src/components/track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../src/components/track-models/rgvSingleHeadVehicle.js'
import { createRgvPinRackVehicle } from '../src/components/track-models/rgvPinRackVehicle.js'
import { createSuspendedRgv } from '../src/components/track-models/suspendedRgv.js'
import { buildPart } from '../src/parts-library/partModels.js'
import { MM, RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { serializeMap, parseMap, createDefaultMap } from '../src/components/track-models/trackRegistry.js'
import { emptySigns, copy, starterTemplates, createBoard, signTargets } from '../src/components/signs/signModel.js'
import { addImage, emptyMarks, exportMark, faceKeys, importMark, markItems, pruneMarks, putMark, validateMarks, withMarks } from '../src/components/signs/bodyMarks.js'
import { createMapHistory, pushMapHistory, undoMapHistory, redoMapHistory } from '../src/components/map-editor/mapEditorHistory.js'
import { readSavedMaps, saveNamedMap, savedMapToInstances } from '../src/components/map-editor/mapEditorPersistence.js'
import { blankDesign, designFile, projectFile, readFile } from '../src/twin/designDocument.js'

const car = 'RGV-01', cars = [{ id: car, kind: 'dual' }, { id: 'RGV-02', kind: 'gear' }]
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const text = { id: 't', type: 'text', x: 128, y: 20, w: 400, h: 110, text: '演示公司', align: 'center', bold: true, color: '#304080', font: 62 }
function marks(withLogo = false) {
  const doc = emptyMarks()
  const items = [text]
  if (withLogo) items.push({ id:'l', type:'logo', x:10, y:16, w:105, h:132, image:addImage(doc,png) })
  for (const face of faceKeys('dual')) putMark(doc,car,face,items)
  return doc
}

test('车身标识 · 各面可独立编辑，图片去重，删除后不保留无用资源', () => {
  const doc = marks(true)
  const first = markItems(doc,car,'mainFront')
  putMark(doc,'RGV-02','mainFront',first)
  first[0].text = '新名称'
  assert.equal(markItems(doc,car,'mainBack')[0].text,'演示公司')
  assert.equal(markItems(doc,'RGV-02','mainFront')[0].text,'演示公司')
  assert.equal(addImage(doc,png),'img1')
  assert.equal(validateMarks(doc,cars).images.length,1)
  for (const f of doc.faces) f.items.pop()
  assert.equal(pruneMarks(doc).images.length,0)
  assert.deepEqual(withMarks(withMarks(emptySigns(),doc),emptyMarks()),emptySigns())
})
test('车身标识 · 单面模板包含用到的图片，不绑定原车号和安装面', () => {
  const sample = exportMark(marks(true),car,'rearBack')
  assert.ok(!JSON.stringify(sample).includes(car))
  assert.deepEqual(importMark(copy(sample)).faces[0].items,sample.items)
  assert.throws(() => importMark({ ...sample, format:'unknown' }))
})
test('车身标识 · 拒绝外部图片、缺图、重复面、越界、无效样式与不适配的车头', () => {
  for (const edit of [d => d.images[0].src='https://example.invalid/image.png',d => d.images[0].src='data:image/svg+xml;base64,eA==',
    d => d.images=[],d => d.faces.push(copy(d.faces[0])),d => d.faces[0].items[0].w=401,d => d.faces[0].items[0].font=1,
    d => d.faces[0].vehicle='bad',d => d.faces[2].vehicle='RGV-02',d => d.faces[0].items[0].align='bad']) {
    const doc = marks(true)
    edit(doc)
    assert.throws(() => validateMarks(doc,cars),/车身标识/)
  }
})
test('车身标识 · 旧地图字段兼容，单独或与信息牌一起保存、恢复、撤销和重做', () => {
  const instances = createDefaultMap(), doc = marks(true)
  assert.equal(serializeMap(instances).signs,undefined)
  const signs = withMarks(emptySigns(),doc)
  assert.deepEqual(parseMap(JSON.stringify(serializeMap(instances,{ signs }))).signs,signs)
  signs.templates = starterTemplates()
  signs.boards.push(createBoard(signs,signTargets(instances)[0],'car'))
  const storage = { setItem(_,value) { this.data=value }, getItem() { return this.data ?? null } }
  assert.ok(saveNamedMap(storage,'演示',instances,undefined,signs).ok)
  assert.deepEqual(savedMapToInstances(readSavedMaps(storage).entries[0]).signs,signs)
  const history = pushMapHistory(createMapHistory(),{ instances, signs:emptySigns() },'配置车身标识')
  const undo = undoMapHistory(history,{ instances, signs })
  assert.deepEqual(undo.snapshot.signs,emptySigns())
  assert.deepEqual(redoMapHistory(undo.history,undo.snapshot).snapshot.signs,signs)
})

test('车身标识 · 方案与项目文件独立往返，修改副本不影响原方案', () => {
  const doc = blankDesign()
  doc.map.signs = withMarks(emptySigns(),marks(true))
  const source = designFile({ name:'原方案', document:doc })
  const backup = readFile(JSON.stringify(source),'rgv-design')
  backup.name = '第二套'
  backup.document.map.signs.bodyMarks.faces[0].items[0].text = '其他公司'
  const project = projectFile({ name:'测试项目', designs:[source,backup] })
  const restored = readFile(JSON.stringify(project),'rgv-project')
  assert.deepEqual(restored.designs[0].document.map.signs,doc.map.signs)
  assert.equal(restored.designs[1].document.map.signs.bodyMarks.faces[0].items[0].text,'其他公司')
})

globalThis.document = { createElement() {
  const ctx = new Proxy({ measureText: s => ({ width: s.length * 20 }), createLinearGradient: () => ({ addColorStop() {} }) }, { get: (obj,k) => obj[k] || (() => {}) })
  return { getContext: () => ctx }
} }
const near = (a,b) => assert.ok(Math.abs(a-b)<.00001, a+' vs '+b)
test('车身标识 · 同一份设计在车队共享纹理，最后一个面移除才释放', () => {
  const a = createRgvSingleHeadVehicle(), b = createRgvSingleHeadVehicle(), doc = marks()
  putMark(doc,'RGV-02','mainFront',[text])
  a.setBodyMarks(doc,car)
  b.setBodyMarks(doc,'RGV-02')
  const map = a.group.getObjectByName('body-mark-mainFront').material.map
  assert.equal(map,b.group.getObjectByName('body-mark-mainFront').material.map)
  let count = 0
  map.addEventListener('dispose',() => count++)
  a.dispose()
  assert.equal(count,0)
  b.dispose()
  assert.equal(count,1)
})
function buildSideCar() {
  const part = buildPart('rgv-side-mounted')
  return { group: part.root, setBodyMarks: part.setBodyMarks, dispose: part.dispose }
}
for (const [kind,build,x,y,z] of [
  ['side',buildSideCar,114,RAIL_PROFILE.webY/MM+38,157],
  ['dual',()=>createRgvVehicle(RAIL_PROFILE),104.31,73,118.8], ['single',()=>createRgvSingleHeadVehicle(),82,73,0],
  ['gear',()=>createRgvPinRackVehicle(),82,73,0], ['hoist',()=>createSuspendedRgv(),112,83,124]
]) test('车身标识 · '+kind+' 两侧对位、正读、跟随车体和资源释放', () => {
  const v = build()
  const group = v.group.getObjectByName('vehicle-body-marks')
  assert.equal(group.children.length,0)
  v.setBodyMarks(marks(),car)
  assert.equal(group.children.length,faceKeys(kind).length)
  const resources = new Set()
  for (const face of faceKeys(kind)) {
    const plane = group.getObjectByName('body-mark-'+face)
    const sign = face.endsWith('Front') ? 1 : -1
    const p = plane.getWorldPosition(new THREE.Vector3()).divideScalar(MM)
    near(p.x,sign * (x+.12)); near(p.z,face.startsWith('main') ? z : -z)
    near(p.y,y+(kind === 'hoist' ? (2*RAIL_PROFILE.webY-.795)/MM : 0))
    const q = plane.getWorldQuaternion(new THREE.Quaternion())
    near(new THREE.Vector3(0,0,1).applyQuaternion(q).x,sign)
    near(new THREE.Vector3(0,1,0).applyQuaternion(q).y,1)
    near(new THREE.Vector3(1,0,0).applyQuaternion(q).z,-sign)
    near(plane.geometry.parameters.width / MM,132);near(plane.geometry.parameters.height / MM,44)
    for (const obj of [plane.material,plane.geometry,plane.material.map]) resources.add(obj)
  }
  if (kind === 'gear') { v.setCutaway(true);assert.equal(group.parent.visible,false);v.setCutaway(false) }
  v.group.position.set(6,1,3);v.group.rotation.y = Math.PI / 2
  const after = group.getObjectByName('body-mark-mainFront').getWorldPosition(new THREE.Vector3())
  near(after.z,3-(x+.12)*MM)
  for (const obj of resources) obj.addEventListener('dispose',()=>resources.delete(obj))
  v.setBodyMarks(null,car)
  assert.equal(resources.size,0);assert.equal(group.children.length,0)
  v.setBodyMarks(marks(),car)
  v.dispose()
  assert.equal(group.children.length,0)
})
