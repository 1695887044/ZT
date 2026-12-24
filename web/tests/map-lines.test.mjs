import test from 'node:test'
import assert from 'node:assert/strict'
import { newLine, normalizeLines, bindLineModules, vehicleIds, lineVehicles, nextVehicleId } from '../src/components/track-models/lineConfig.js'
import { keepMapBindings, retainedVehicleLines } from '../src/components/map-editor/mapDocumentStore.js'
import { rackShuttleRoute, rackPose, planLineRuns, createLineExample } from '../src/components/track-models/lineRoutes.js'
import { createDefaultMap, createTrackInstance, getModule, buildPortIndex, autoCloseGap, parseMap,
  serializeMap, validateMapMarkers, placeModuleAtPortWithFit, previewTapBranch } from '../src/components/track-models/trackRegistry.js'
import { createMapAttachment, mountTrackAttachment, sampleAttachment, attachmentPaths } from '../src/components/track-models/trackAttachmentPlacement.js'
import { saveNamedMap, readSavedMaps, savedMapToInstances } from '../src/components/map-editor/mapEditorPersistence.js'
import { signTargets, starterTemplates, createBoard } from '../src/components/signs/signModel.js'
import { PIN_RACK_PLATE } from '../src/components/track-models/railPlates.js'
import { PIN_RACK } from '../src/components/track-models/pinRackTrack.js'
import { MM } from '../src/components/track-models/railProfile.js'

const loop = newLine(), rack = newLine([loop], 'pin-rack'), lines = [loop, rack]
const rail = (id, z, line = rack) => ({ id, lineId: line.id, plateId: line.plateId, moduleId: 'straight', x: 0, y: 0, z, rot: 0, params: { length: 480 } })
const a = rail('m1', 0), b = rail('m2', 480)

test('两线各两车可配置独立车牌，地图往返不重复保存单车字段，新增车号不占用现有编号', () => {
  const fleets = lines.map(({ vehicle, ...line }, i) => ({ ...line, vehicles: [vehicle, { ...vehicle, id: 'RGV-0' + (i + 3) }] }))
  const ids = vehicleIds(fleets)
  assert.deepEqual(ids, ['RGV-01','RGV-03','RGV-02','RGV-04'])
  assert.equal(nextVehicleId(ids), 'RGV-05')
  assert.equal(newLine(fleets).vehicle.id, 'RGV-05')
  const signs = { templates: starterTemplates(), boards: [] }
  for (const target of signTargets([], ids)) signs.boards.push(createBoard(signs, target, 'car'))
  const map = serializeMap([a,b], { lines: fleets, signs })
  const parsed = parseMap(map)
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.lines, fleets)
  assert.deepEqual(parsed.signs.boards.map(b => b.target), ids.map(id => 'vehicle:' + id))
  assert.deepEqual(serializeMap(parsed.instances, { lines: parsed.lines, signs: parsed.signs }), map)
  assert.deepEqual(lineVehicles(loop), [loop.vehicle])
  const reduced = fleets.map(line => ({ ...line, vehicles: line.vehicles.slice(0,1) }))
  assert.deepEqual(normalizeLines(reduced), lines)
})

test('空车辆、两种格式并存、同线与跨线重复车号、同线错误驱动均拒绝', () => {
  const { vehicle, ...line } = rack
  for (const row of [line, { ...rack, vehicles: [vehicle] }, ...[null, {}, [], [null], [vehicle, vehicle],
    [vehicle, { ...vehicle, id: ' RGV-01 ' }], [vehicle, { id:'new', driveType:'friction' }]].map(vehicles => ({ ...line, vehicles }))]) {
    assert.throws(() => normalizeLines([loop, row]))
    assert.equal(parseMap({ lines: [loop, row], modules: [] }).instances, null)
  }
})

test('同一 RFID 可出现在不同线，禁止本线不同轨段使用相同编号，旧单线同样校验', () => {
  const tagged = item => ({ ...item, markers: { rfid: [{ id:'2C00010D', offset:160 }] } })
  const other = tagged(rail('m3', 0, loop))
  const map = serializeMap([tagged(a), other], { lines })
  assert.equal(parseMap(map).error, null)
  assert.throws(() => serializeMap([tagged(a), tagged(b)], {lines}), /RFID.*重复/)
  assert.match(parseMap({ lines, modules: [tagged(a), tagged(b)] }).error, /RFID.*重复/)
  const old = [tagged(a), tagged(b)].map(({lineId,plateId,...item}) => item)
  assert.match(parseMap({ version:1, modules:old }).error, /RFID.*重复/)
  assert.equal(validateMapMarkers(a, tagged(a).markers, [a,other]).error, null)
  assert.match(validateMapMarkers(a, tagged(a).markers, [a,tagged(b)]).error, /RFID.*重复/)
})

test('删除车辆及线路同时清除其负载和轨段的运行绑定，保留其他车辆，换板不继承旧车型绑定', () => {
  const keys = [['vehicle:RGV-01','rgv-dual','tag'], ['payload:RGV-01','payload-pallet','cargo'],
    ['vehicle:RGV-02','rgv-pin-rack','tag'], ['module:m1','track-pin-rack','occupied']].map(k => JSON.stringify(k))
  const saved = { delay:3, bindings:Object.fromEntries(keys.map(key => [key, { mode:'flag' }])) }
  assert.equal(keepMapBindings(saved, lines, signTargets([a],vehicleIds(lines))), saved)
  const reduced = keepMapBindings(saved, [loop], signTargets([], [loop.vehicle.id]))
  assert.deepEqual(Object.keys(reduced.bindings), keys.slice(0,2))
  const changed = { ...rack, vehicle:{...rack.vehicle, id:loop.vehicle.id} }
  assert.deepEqual(keepMapBindings(reduced, [changed], signTargets([], [loop.vehicle.id])), { delay:3, bindings:{} })
})

test('齿轮车的顶装插件可保留物料绑定，改号、换板、跨线和新增车不继承', () => {
  const config = { delay:0, bindings:{ [JSON.stringify(['payload:RGV-02','plugin:xyz-stage','cargo'])]: { mode:'flag' } } }
  const { vehicle, ...line } = rack
  const add = { ...line, vehicles:[vehicle, { ...vehicle, id:'NEW' }] }
  const retained = retainedVehicleLines(lines,[add])
  assert.deepEqual(vehicleIds(retained), [vehicle.id])
  assert.equal(keepMapBindings(config, retained, []),config)
  for (const [key,value] of [['id','other'],['plateId','friction'],['vehicle',{ ...vehicle, id:'NEW' }]]) {
    const kept = retainedVehicleLines(lines,[{ ...rack, [key]:value }])
    assert.deepEqual(keepMapBindings(config, kept, []).bindings, {})
  }
})

test('空线路、线路名、驱动方式、全图车号随地图和本地存档往返，旧地图保持 v1', () => {
  const legacy = serializeMap(createDefaultMap())
  assert.equal(legacy.version, 1)
  assert.deepEqual(serializeMap(parseMap(legacy).instances),legacy)
  const signs = { templates: starterTemplates(), boards: [] }
  signs.boards.push(createBoard(signs, signTargets([a],vehicleIds(lines))[1], 'car'))
  const raw = serializeMap([a], { lines, signs })
  assert.equal(raw.version,2)
  assert.equal(raw.modules[0].plateId,undefined)
  assert.equal(raw.modules[0].lineId,rack.id)
  const parsed = parseMap(JSON.stringify(raw))
  assert.equal(parsed.error,null)
  assert.equal(parsed.instances[0].plateId,'pin-rack')
  assert.equal(parsed.signs.boards[0].target,'vehicle:RGV-02')
  assert.deepEqual(serializeMap(parsed.instances,parsed.lines ? {lines:parsed.lines,signs:parsed.signs} : {}),raw)
  let stored
  const storage={getItem(){return stored},setItem(_,value){stored=value}}
  assert.ok(saveNamedMap(storage,'线路',[a],undefined,signs,lines).ok)
  const restored = savedMapToInstances(readSavedMaps(storage).entries[0])
  assert.deepEqual(restored,parsed)
})
test('拒绝线路冲突、重复编号、驱动不匹配及伪装成旧图的线路数据', () => {
  assert.throws(()=>normalizeLines([loop,loop]), /重复/)
  assert.throws(()=>normalizeLines([loop,{...rack,vehicle:{...rack.vehicle,id:loop.vehicle.id}}]), /小车编号/)
  assert.throws(()=>bindLineModules([a,a],lines),/重复/)
  const raw = serializeMap([a],{lines})
  for (const change of [d=>delete d.lines, d=>d.lines[1].vehicle.driveType='friction', d=>d.modules[0].lineId='missing',
    d=>d.modules[0].plateId='friction', d=>d.modules[0].params.length=-10, d=>d.lines[0].plateId='new',
    d=>d.modules[0].taps=[{portId:'tap-1',z:0,side:1}], d=>d.modules[0].params.slopeDeg=30]) {
    const broken=structuredClone(raw)
    change(broken)
    assert.equal(parseMap(broken).instances,null)
    assert.ok(parseMap(broken).error)
  }
})
for (const id of ['rotation-left','rotation-right']) test(id+' 摩擦板可用，销齿轨编辑、建模、导入、试运行均拦截', () => {
  assert.ok(getModule(id,'friction'))
  assert.equal(getModule(id,'pin-rack'),null)
  const bad = {...a,moduleId:id}
  assert.throws(()=>createTrackInstance(bad))
  assert.equal(placeModuleAtPortWithFit(id,{},'m1:out',[a]).reason,'plate')
  assert.match(parseMap({lines,modules:[bad]}).error,/仅适配摩擦板/)
  assert.throws(()=>planLineRuns([bad],lines), /仅适配摩擦板/)
  assert.equal(parseMap({lines,modules:[{...bad,lineId:loop.id,plateId:'friction'}]}).error,null)
})
test('同板型不同线路、不同板型均不能跨线配对、补段或接 T', () => {
  const src=rail('m3',0,loop)
  for(const foreign of [newLine(lines),rack]) {
    const other=rail('m4',480,foreign)
    assert.equal(buildPortIndex([src,other]).links.size,0)
    assert.equal(autoCloseGap([src,{...other,z:960}],'m3:out','m4:in').reason,'other-line')
    assert.equal(previewTapBranch([src,other],'m3:out','m4:in').reason,'other-line')
  }
})
test('销齿轨两端接轨和反向点选自动补段，啮合面方向不变',()=>{
  for(const port of ['in','out']) {
    const fit=placeModuleAtPortWithFit('straight',{length:480},'m1:'+port,[a])
    assert.equal(fit.status,'placed')
    assert.equal(fit.pose.entryPortId,port==='in'?'out':'in')
    assert.ok(rackShuttleRoute([a,{...b,...fit.pose}]))
  }
  assert.equal(rackShuttleRoute([a,{...b,rot:Math.PI}]),null)
  const separated=[a,{...b,z:960}]
  for(const keys of [['m1:out','m2:in'],['m2:in','m1:out']]) {
    const result=autoCloseGap(separated,...keys)
    assert.equal(result.status,'closed',result.message)
    assert.equal(result.addedInstance.plateId,'pin-rack')
    assert.equal(rackShuttleRoute(result.instances).length,1440)
    assert.equal(placeModuleAtPortWithFit('straight',{},keys[0],separated).status,'fitted')
  }
})
test('双线示例各自推导路线，直轨往返不掉头，一条未完成时另一条仍运行',()=>{
  const example=createLineExample()
  const raw=serializeMap(example.instances,example)
  const parsed=parseMap(raw)
  assert.ok(!parsed.error,parsed.error)
  const [first,second]=planLineRuns(parsed.instances,parsed.lines)
  assert.ok(first.route && !first.route.rack)
  assert.equal(second.route.length,3600)
  for(const {route,items} of [first,second]) for(const step of route.steps) assert.equal(items[step.instanceIndex].id,step.instanceId)
  const {route}=second
  const span=route.length-2*route.margin
  assert.equal(rackPose(route,0).s,route.margin)
  assert.equal(rackPose(route,span).s,route.length-route.margin)
  assert.deepEqual(rackPose(route,2*span),rackPose(route,0))
  assert.ok(rackPose(route,span-200).x>rackPose(route,span+300).x)
  const runs=planLineRuns([rail('m5',0,loop),a,b],lines)
  assert.equal(runs[0].route,null)
  assert.equal(runs[1].route.length,960)
})
test('销齿板的实际轨长、上下两排销、四类附件、二维码及共面重叠检查',()=>{
  const item={...a,params:{length:1200}}
  const runtime=createTrackInstance(item)
  const {group,def}=runtime
  assert.equal(def.railPlate,PIN_RACK_PLATE)
  for(const name of ['rack-upper','rack-lower'])assert.equal(group.getObjectByName(name).getObjectByName('vertical-pins').count,1200/PIN_RACK.pitch)
  const markers={rfid:[{id:'FR',offset:34}],qrcode:[{id:'QR',offset:990}],mark:[{id:'M',offset:80,side:'right'}],photoelectric:[{id:'PE',offset:1180}]}
  const checked=validateMapMarkers(item,markers)
  assert.equal(checked.error,null)
  const path=attachmentPaths(runtime).get('through')
  for (const [kind,[marker]] of Object.entries(checked.markers)) {
    const obj=createMapAttachment(kind,marker,def.railPlate)
    mountTrackAttachment(runtime,obj,marker,sampleAttachment(path,marker.offset))
    assert.ok(Math.abs(obj.position.z * group.scale.z - (marker.offset-600)*MM)<1e-8)
    if(kind==='mark')assert.equal(obj.rotation.y,Math.PI)
    if(kind==='qrcode')assert.equal(obj.getObjectByName('qrcode-label').material.map.userData.payload,'QR')
    if(kind==='rfid')assert.equal(obj.getObjectByName('rfid-label').userData.labelSize.width,68)
  }
  assert.match(validateMapMarkers(item,{...markers,qrcode:[{id:'QR',offset:50}]}).error,/重叠/)
  assert.match(validateMapMarkers(item,{rfid:[{id:'edge',offset:33}]}).error,/范围/)
})
