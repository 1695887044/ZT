import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, ref, shallowRef } from 'vue'
import { vehicleLinkExample } from './vehicle-links-fixture.mjs'
import { DEFAULT_VEHICLE_LINKS, PLATES, bindVehicle, defaultVehicle, initialVehicleId, lineVehicles, newLine,
  normalizeVehicleLinks, vehicleIssue, vehicleModels, vehicleOptions, vehiclePart } from '../src/components/track-models/lineConfig.js'
import { parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { planTraffic } from '../src/components/track-models/lineTraffic.js'
import { readSavedMaps, saveNamedMap, savedMapToInstances } from '../src/components/map-editor/mapEditorPersistence.js'
import { editVehicleLinks } from '../src/components/map-editor/mapDocumentStore.js'
import { closeDocument, dirty, openDocument, snapshot } from '../src/twin/editorSession.js'
import { blankDesign, designFile, normalizeDocument, projectFile, readDocument, readFile } from '../src/twin/designDocument.js'
import { targetsFor, indexesFor } from '../src/motion/route.js'
import { useMotion } from '../src/motion/useMotion.js'

// 旧样例的整场延时在读取时迁移，后续车型关联操作必须原样保留线路属性。
const original = projectFile(vehicleLinkExample())
const old = original.designs[0].document
const customized = () => ({ manyToMany: true, byPlate: {
  friction: ['rgv-single-head', 'rgv-pin-rack', 'rgv-suspended'], 'pin-rack': ['rgv-pin-rack']
} })
const config = () => ({ ...old, map: { ...old.map, vehicleLinks: customized() } })
const plansFor = doc => {
  const { instances, lines, vehicleLinks } = readDocument(doc)
  return planLineRuns(instances, lines, vehicleLinks).map(planTraffic)
}

test('默认按板型一对多，只预选建图车型，两款待核对车型不自动关联', () => {
  const links = normalizeVehicleLinks()
  assert.equal(links.manyToMany, false)
  assert.deepEqual(links.byPlate, { friction: ['rgv-dual', 'rgv-single-head'], 'pin-rack': ['rgv-pin-rack'] })
  for (const {id} of PLATES) {
    assert.equal(newLine([],id).vehicle.partId, defaultVehicle(id).id)
    assert.equal(initialVehicleId(id),defaultVehicle(id).id)
    assert.deepEqual(vehicleOptions(id).filter(o => !o.status).map(o => o.id), links.byPlate[id])
  }
  links.byPlate.friction.splice(0,1)
  assert.equal(initialVehicleId('friction',links),'')
  assert.equal(newLine([], 'friction', '', 'rgv-single-head').vehicle.partId,'rgv-single-head')
  assert.equal(vehicleOptions('friction',links)[0].id,'rgv-single-head')
  assert.equal(DEFAULT_VEHICLE_LINKS.byPlate.friction.length,2)
})

test('一对多拒绝重复归属，多对多允许同款重复使用，跨驱动和待确认组合仍拦截', () => {
  const links = normalizeVehicleLinks()
  links.byPlate['pin-rack'].push('rgv-dual')
  assert.throws(() => normalizeVehicleLinks(links), /一对多/)
  links.manyToMany = true
  const checked = normalizeVehicleLinks(links)
  assert.deepEqual(checked.byPlate['pin-rack'], ['rgv-dual','rgv-pin-rack'])
  assert.equal(vehicleIssue(bindVehicle('1','rgv-dual'),'friction',checked),'')
  assert.match(vehicleIssue(bindVehicle('1','rgv-dual'),'pin-rack',checked), /不适配/)
  for (const part of vehicleModels) for (const { id } of PLATES) {
    const all = { manyToMany: true, byPlate: Object.fromEntries(PLATES.map(p => [p.id,vehicleModels.map(v => v.id)])) }
    const car = bindVehicle('test', part.id)
    assert.equal(vehicleIssue(car,id,all),vehicleIssue(car,id))
    if (part.vehicle.lineMode === 'review') assert.match(vehicleIssue(car,id,all), /待确认/)
  }
})

test('拒绝损坏、缺字段、伪造开关、重复型号及未知 ID，原图及默认规则不变', () => {
  const originalMap = structuredClone(old.map)
  const bad = [false, null, [], {}, ...[
    l => { l.manyToMany = 'false' }, l => { delete l.manyToMany }, l => { l.allowUnknown = true },
    l => { delete l.byPlate.friction }, l => { l.byPlate.other = [] }, l => { l.byPlate.friction = true },
    l => l.byPlate.friction.push('x'), l => l.byPlate.friction.push('rgv-dual'), l => l.byPlate['pin-rack'].push('rgv-dual')
  ].map(change => { const links = normalizeVehicleLinks(); change(links); return links })]
  for (const vehicleLinks of bad) {
    const map = { ...old.map, vehicleLinks }
    assert.equal(parseMap(map).instances,null)
    assert.throws(() => normalizeDocument({ ...old, map }))
    assert.throws(() => serializeMap([], { lines: old.map.lines, vehicleLinks }))
  }
  assert.throws(() => serializeMap([], { vehicleLinks: customized() }), /线路配置/)
  assert.equal(parseMap({ modules: [], vehicleLinks: customized() }).instances,null)
  assert.deepEqual(old.map, originalMap)
  assert.equal(initialVehicleId('friction'),'rgv-dual')
})

test('同线混合车型，仅暂停被解除关联的原车，手动、回放与只读定位同步，复原后继续用原绑定', () => {
  const plans = plansFor(config())
  const [loop,rack] = plans
  assert.deepEqual(loop.vehicles.map(v => v.id), ['RGV-03'])
  assert.equal(loop.blocked[0].id,'RGV-01')
  assert.match(loop.blocked[0].reason, /未将该车型关联/)
  assert.equal(loop.trialError,'')
  assert.deepEqual(rack.vehicles.map(v => v.id), ['RGV-02','RGV-04'])
  assert.equal(rack.blocked.length,0)
  const rows = targetsFor(plans, old.payloads.selected)
  assert.equal(rows.find(t => t.vehicle === 'RGV-01').ready,false)
  assert.equal(rows.some(t => t.payload === 'RGV-01'),false)
  assert.equal(indexesFor(plans).get('RGV-01').route,null)
  assert.equal(indexesFor(plans).get('RGV-03').tags.has('2C00010D'),true)
  const scope = effectScope(), active = shallowRef(plans)
  try {
    const engine = scope.run(() => useMotion({ plans:active, config:ref(old.motion), payload:ref(old.payloads.selected),
      signs:ref(old.map.signs), source:ref('') }))
    assert.equal(engine.bound.value.length,0)
    active.value = plansFor(old)
    assert.equal(engine.bound.value.length,1)
    assert.equal(engine.bound.value[0].target.vehicle,'RGV-01')
    assert.equal(engine.indexes.value.get('RGV-01').tags.has('2C00010D'),true)
  } finally { scope.stop() }
})

test('空关联不会补车或借用默认车，同板型所有线路同时受限，其他板型不受影响', () => {
  const doc = config()
  doc.map.vehicleLinks.byPlate.friction = []
  doc.map.lines = [...doc.map.lines,newLine(doc.map.lines,'friction','备用线')]
  const [loop,rack,other] = plansFor(doc)
  assert.equal(loop.vehicles.length,0)
  assert.equal(loop.blocked.length,2)
  assert.match(loop.trialError,/没有适配/)
  assert.equal(other.blocked.length,1)
  assert.equal(rack.vehicles.length,2)
  assert.deepEqual(normalizeDocument(doc).map.vehicleLinks.byPlate.friction,[])
})

test('仅改关联不改变旧车隐式型号、信息牌、车身标识、装配、点位、线路或原项目', () => {
  const before = structuredClone(original)
  assert.deepEqual(normalizeDocument(old),old)
  assert.equal(Object.hasOwn(blankDesign().map,'vehicleLinks'),false)
  const document = config()
  const file = designFile({ name:'配置', document })
  assert.deepEqual(readFile(JSON.stringify(file),'rgv-design').document,document)
  const project = projectFile({ ...original, designs:[...original.designs, file] })
  const result = readFile(JSON.stringify(project),'rgv-project')
  assert.deepEqual(result.designs[0].document,old)
  const copy = result.designs[1].document
  assert.deepEqual(copy.map.vehicleLinks,customized())
  assert.equal(Object.hasOwn(lineVehicles(copy.map.lines[0])[0],'partId'),false)
  assert.equal(vehiclePart(lineVehicles(copy.map.lines[0])[0],'friction').id,'rgv-dual')
  delete copy.map.vehicleLinks
  assert.deepEqual(copy,old)
  assert.deepEqual(original,before)
})

test('关联随方案切换，变更进入未保存状态，读取与关闭不污染其他方案', () => {
  const record = document => ({ id:'design',name:'仿真', projectId:'sample', revision:1,version:1, document })
  try {
    assert.ok(openDocument(record(old)))
    assert.equal(dirty.value,false)
    editVehicleLinks.value = customized()
    assert.ok(dirty.value)
    assert.deepEqual(snapshot(),config())
    editVehicleLinks.value = undefined
    assert.equal(dirty.value,false)
    assert.ok(openDocument(record(config())))
    assert.deepEqual(snapshot(),config())
    assert.ok(openDocument(record(old)))
    assert.equal(editVehicleLinks.value,undefined)
    assert.deepEqual(snapshot(),old)
  } finally { closeDocument() }
})

test('命名存档、二次保存及独立地图往返保留关联，拒绝配置的存档原样留存', () => {
  const broken = { name: '损坏', map: { ...old.map, vehicleLinks: { manyToMany: false } } }
  let raw = JSON.stringify([broken])
  const storage = { getItem: () => raw, setItem: (_,v) => { raw = v } }
  for (const [name,doc] of [['定制',config()],['旧图',old]]) {
    const { instances, signs, lines, vehicleLinks } = parseMap(doc.map)
    assert.equal(saveNamedMap(storage,name,instances,undefined,signs,lines,vehicleLinks).ok,true)
  }
  const { entries, preserved } = readSavedMaps(storage)
  assert.deepEqual(preserved,[broken])
  assert.deepEqual(entries.map(item => item.map),[old.map,config().map])
  assert.deepEqual(savedMapToInstances(entries[1]).vehicleLinks,customized())
})
