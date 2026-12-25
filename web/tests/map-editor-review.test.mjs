import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPortIndex, parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { bindLineModules, newLine } from '../src/components/track-models/lineConfig.js'
import { createBoard, signTargets, starterTemplates, keepTargets, markerKey } from '../src/components/signs/signModel.js'
import { stationKey } from '../src/components/signs/signRegistry.js'
import { planTranslationInsertion } from '../src/components/map-editor/mapEditorInsertion.js'
import { readSavedMaps, saveNamedMap } from '../src/components/map-editor/mapEditorPersistence.js'
import { insertionReferences, removalImpact, replacementImpact } from '../src/components/map-editor/mapEditorReferences.js'
import { keepMapBindings } from '../src/components/map-editor/mapDocumentStore.js'
import { bindingKey, motionFields, validateMotion } from '../src/motion/registry.js'
import { PROPERTY_MODULES, propertyTarget, withPropertyDraft } from '../src/twin/propertyModels.js'
import { blankDesign, normalizeDocument } from '../src/twin/designDocument.js'

const line = newLine(), other = newLine([line])
const straight = (extra = {}) => ({
  id:'m1', name:'直轨', moduleId:'straight', lineId:line.id, plateId:line.plateId,
  x:0, y:0, z:0, rot:0, params:{ length:2600, slopeDeg:0 }, station:null, ...extra
})
const plan = (item, all = [item]) => planTranslationInsertion([item], item.id, {x:0,z:0},
  { length:860, pitch:972.2, opening:600 }, all)
const tapAt = z => [{portId:'tap-1',side:1,z}]

test('切轨两侧 99 mm 净距拒绝，100 和 101 mm 允许且可读回', () => {
  for (const side of [-1,1]) for (const distance of [50,99,100,101]) {
    const item = straight({taps:tapAt(side*(430+distance))})
    const old = structuredClone(item)
    const result = plan(item)
    assert.deepEqual(item,old)
    if (distance < 100) {
      assert.equal(result.code,'tap-clearance')
      assert.match(result.message,new RegExp('tap-1.*'+distance+' mm.*100 mm'))
      assert.deepEqual(result.instances,[old])
    } else {
      assert.ok(result.ok,result.message)
      const saved = parseMap(serializeMap(result.instances,{lines:[line]}))
      assert.equal(saved.error,null)
      assert.equal(saved.instances.length,3)
    }
  }
})

test('本地同名覆盖前检查回读，失败不调用写入且保留上一次有效地图', () => {
  let value, writes = 0
  const store = { getItem:()=>value, setItem:(_,next)=>{ writes++; value=next } }
  const save = z => saveNamedMap(store,'底图',[straight({taps:tapAt(z)})],undefined,undefined,[line])
  assert.ok(save(0).ok)
  const original = value
  const failed = save(1250)
  assert.equal(failed.ok,false)
  assert.match(failed.error,/100 mm/)
  assert.equal(writes,1)
  assert.equal(value,original)
  assert.equal(readSavedMaps(store).entries[0].map.modules[0].taps[0].z,0)
  assert.ok(save(1200).ok)
  assert.equal(readSavedMaps(store).entries.length,1)
})

test('拆分预留全图编号，连接仅取当前线路，跨线同号 RFID 合法', () => {
  const a = straight({markers:{rfid:[{id:'A001',offset:2300}]}})
  const b = {...a,id:'m2',lineId:other.id}
  const result = plan(a,[a,b])
  assert.ok(result.ok,result.message)
  assert.deepEqual(result.instances.map(item=>item.id),['m1','m3','m4'])
  const items = bindLineModules([...result.instances,b],[line,other])
  assert.deepEqual(items.at(-1),b)
  assert.equal(parseMap(serializeMap(items,{lines:[line,other]})).error,null)
  const index = buildPortIndex(items)
  assert.equal(index.links.get('m3:a-front'),'m4:in')
  assert.equal(index.links.has('m2:in'),false)
})

test('拆分前段、桥面、后段保留信息牌、实例属性和变量，同号异线不串用', () => {
  const a = straight({markers:{rfid:[500,1300,2300].map((offset,i)=>({id:'A00'+i,offset,pathId:'through'}))},
    station:{key:'A',offset:800}})
  const b = straight({id:'m2',lineId:other.id,markers:{rfid:[{id:'A002',offset:2300}]}})
  const lines = [line,other]
  const result = plan(a,[a,b])
  assert.ok(result.ok,result.message)
  const signs = { templates:starterTemplates(), boards:[] }
  const targets = signTargets([a,b],[],lines)
  let motion
  for (const t of targets.filter(t=>t.kind==='rfid'||t.station)) {
    signs.boards.push(createBoard(signs,t,'simple'))
    if (t.station) continue
    const target = propertyTarget(t)
    target.fields = motionFields(t.partId)
    const signal = PROPERTY_MODULES.at(-1).fields.find(f=>f.key==='signal')
    motion = withPropertyDraft(motion,target,{instance:[signal],model:[]})
    motion.bindings[bindingKey(target,'custom_signal')] = {
      mode:'number',points:{value:{kind:'plc',deviceId:'OFFLINE',variable:t.parent+'_'+t.id}} }
  }
  const before = structuredClone({signs,motion})
  const refs = insertionReferences(a,result.pieces,signs,validateMotion(motion))
  assert.deepEqual({signs,motion},before)
  const items = [...result.instances,b], nextTargets = signTargets(items,[],lines)
  const nextSigns = keepTargets(refs.signs,nextTargets)
  const nextMotion = keepMapBindings(refs.motion,lines,nextTargets)
  const doc = normalizeDocument({...blankDesign(),map:serializeMap(items,{signs:nextSigns,lines}),motion:nextMotion})
  const expected = items.map(item=>markerKey(item,'rfid',item.markers.rfid[0]))
  assert.deepEqual(doc.map.signs.boards.map(board=>board.target),[...expected,stationKey(result.suffix)])
  assert.deepEqual(doc.map.signs.boards.map(board=>board.id),signs.boards.map(board=>board.id))
  assert.deepEqual(doc.motion.properties.instances.map(i=>i.id),expected)
  assert.deepEqual(Object.keys(doc.motion.bindings).map(k=>JSON.parse(k)[0]),expected)
  assert.deepEqual(Object.values(doc.motion.bindings),Object.values(motion.bindings))
  assert.deepEqual(items.map(i=>i.markers.rfid[0].offset),[500,430,570,2300])
  assert.throws(()=>insertionReferences(a,[result.suffix,result.suffix],signs,motion),/唯一/)
  assert.throws(()=>insertionReferences(a,[result.transfer],{boards:[{target:'module:m1'}]},motion),/整段替换/)
})

test('明确错误的坐标、角度、偏移不再归零，旧字段缺省、合法零及数字字符串兼容', () => {
  const read = item => parseMap({version:2,lines:[line],modules:[item]})
  const base = straight({station:{key:'P'}})
  delete base.y
  delete base.rot
  const old = read(base).instances[0]
  assert.deepEqual([old.y,old.rot,old.station.offset],[0,0,0])
  assert.equal(read({...base,y:0,rot:'0',station:{key:'P',offset:0}}).error,null)
  for (const key of ['x','z','y','rot','station.offset']) for (const value of ['待确认','', '  ',null,false,[],{},Infinity,NaN,'1e900']) {
    const item = key==='station.offset' ? {...base,station:{key:'A',offset:value}} : {...base,[key]:value}
    const result = read(item)
    assert.equal(result.instances,null)
    assert.ok(result.error.includes('m1') && result.error.includes(key),result.error)
  }
})

test('换图提示对兼容装配只计一次，批量删除列出受影响对象', () => {
  const payloads = {selected:{a:'pallet'},mounts:[{payloadId:'pallet',bindings:{a:{}}},{payloadId:'none'}]}
  assert.deepEqual(replacementImpact(payloads,{bindings:{a:{}},properties:{instances:[{}]}}),
    ['1 件负载','1 组负载绑定','1 个运行绑定','1 组实例属性'])
  const item = straight({markers:{rfid:[{id:'A',offset:500}]},taps:tapAt(0)})
  const ports = buildPortIndex([item,straight({id:'m2',z:2600})])
  assert.deepEqual(removalImpact([item],ports,{boards:[{target:'module:m1'}]}),
    ['1 个已连接端口','1 件附件','1 块信息牌','1 个 T 接驳口'])
})
