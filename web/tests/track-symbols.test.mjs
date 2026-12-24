import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPortIndex, getModule, getTrackSymbol, mapMarkerPaths, parseMap, placeModuleAtPort,
  serializeMap, variantRotationOffset, worldPorts } from '../src/components/track-models/trackRegistry.js'
import { changeTrackVariant } from '../src/components/map-editor/trackVariants.js'
import { keepTargets, signTargets } from '../src/components/signs/signModel.js'
import { bindingKey } from '../src/motion/registry.js'
import { getPart, listParts } from '../src/parts-library/catalog.js'
import { partChoices } from '../src/parts-library/partChoices.js'

const families = ['curve','rotation']
const at = (moduleId, id = 'm1', rot = 0.37) => ({ id, moduleId, x: 45, y: 0, z: 216, rot,
  name: getModule(moduleId).name, params: moduleId === 'straight' ? {length:1000} : {}, station:null })
function connect(item, portId, id) {
  const p = buildPortIndex([item]).entries.find(p => p.portId === portId)
  const line = at('straight', id)
  const { x, y, z, rot } = placeModuleAtPort('straight', line.params, p.world, p.dir, 'in')
  return { ...line, x, y, z, rot }
}
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' 与 '+b+' 不一致')

test('轨道只有两张变量卡，全部旧 ID 仍可通过各自工厂访问', () => {
  const cards = partChoices('track')
  assert.equal(cards.length, listParts('track').length-2)
  assert.deepEqual(cards.filter(c=>c.variants).map(c=>c.familyId),families)
  for (const family of families) {
    const card = cards.find(c => c.familyId === family)
    assert.deepEqual(card.variants.map(v=>v.key), ['A','B'])
    for (const v of card.variants) {
      assert.equal(getPart(v.partId).moduleId, v.moduleId)
      assert.equal(getTrackSymbol(v.moduleId).variant.key, v.key)
    }
  }
  assert.equal(getTrackSymbol('straight'),null)
  assert.deepEqual(partChoices('vehicle'),listParts('vehicle'))
})

for (const family of families) for (const hand of ['left','right']) {
  const moduleId = family+'-'+hand
  const key = hand === 'left' ? 'B' : 'A'
  const destId = family+'-'+(hand==='left'?'right':'left')
  test(moduleId+' 孤件保留中心、主朝向、名称、板型和附件，旧图读写不增加变量字段', () => {
    const item = at(moduleId)
    const pathId = mapMarkerPaths(item).at(-1).id
    item.name = '库位 C'
    item.markers = {rfid:[{id:'2C000104',side:'left',offset:112,pathId}], mark:[{id:'M1',offset:320,pathId}]}
    const snapshot = structuredClone(item)
    const result = changeTrackVariant([item],item.id,key)
    assert.equal(result.ok,true,result.message)
    const next = result.instances[0]
    assert.equal(next.moduleId,destId)
    assert.equal(next.name,item.name)
    assert.deepEqual(next.markers,item.markers)
    assert.deepEqual(item,snapshot)
    near(next.x,item.x); near(next.z,item.z)
    near(next.rot-variantRotationOffset(destId),item.rot-variantRotationOffset(moduleId))
    const heading = m => buildPortIndex([m]).entries[0].dir
    near(heading(next).dirX,heading(item).dirX);near(heading(next).dirZ,heading(item).dirZ)
    const raw = serializeMap(result.instances)
    assert.equal('symbol' in raw.modules[0],false)
    const parsed = parseMap(raw)
    assert.equal(parsed.error,null)
    assert.equal(parsed.instances[0].markers.rfid[0].id,'2C000104')
    assert.equal(parsed.instances[0].markers.mark[0].pathId,pathId)
    assert.equal(parsed.instances[0].moduleId,destId)
    assert.equal(changeTrackVariant([{...item,plateId:'pin-rack'}],item.id,key).ok,false)
    assert.equal(changeTrackVariant([item],item.id,'C').ok,false)
    assert.equal(changeTrackVariant([item],item.id,getTrackSymbol(moduleId).variant.key).changed,false)
  })
  for (const {id:port} of getModule(moduleId).ports({})) {
    test(moduleId+' 从 '+port+' 斜接并往返换型，原端口不动', () => {
      const item = at(moduleId)
      const line = connect(item, port,'m2')
      let items = [item,line]
      const before = buildPortIndex(items)
      assert.equal(before.links.get(item.id+':'+port),'m2:in')
      for(let i=0;i<20;i++) {
        const result = changeTrackVariant(items, item.id, i%2 ? getTrackSymbol(moduleId).variant.key : key)
        assert.equal(result.ok,true,result.message)
        items = result.instances
        assert.deepEqual(buildPortIndex(items).links,before.links)
        assert.equal(items[1],line)
        assert.equal(items[0].name,getModule(i%2 ? moduleId : destId).name)
      }
      const original = worldPorts(item)
      worldPorts(items[0]).forEach((p,i) => { near(p.world.x,original[i].world.x); near(p.world.z,original[i].world.z) })
    })
  }
}

test('已接通主线可换分岔，分支已接、弯轨双端已接、抢占空闲口时完整拒绝', () => {
  const item=at('rotation-left')
  const main = [item, connect(item,'common','m2'), connect(item,'a','m3')]
  const result = changeTrackVariant(main,item.id,'B')
  assert.equal(result.ok,true,result.message)
  assert.deepEqual(buildPortIndex(result.instances).links,buildPortIndex(main).links)
  const bend=at('curve-left')
  for(const items of [[...main,connect(item,'b','m4')], [bend,connect(bend,'entry','m2'),connect(bend,'exit','m3')],
    [...main, connect(result.instances[0],'b','m4')]]) {
    const rejected=changeTrackVariant(items,'m1','B')
    assert.equal(rejected.ok,false)
    assert.match(rejected.message,/断开|占用/)
    assert.equal(rejected.instances,items)
  }
})

test('同实例保留导向板信息牌和运行反馈，冲突时不覆盖', () => {
  const item = at('rotation-left')
  const targets = signTargets([item],[])
  const signs = {boards:targets.map(t=>({target:t.key}))}
  assert.ok(signs.boards.length>=3)
  const key = hand=>bindingKey({id:'module:m1',partId:'track-rotation-'+hand},'position')
  const binding = {mode:'axis',min:0,max:90,points:{value:{kind:'plc',deviceId:'test',variable:'angle'}}}
  const motion = {delay:2,bindings:{[key('left')]:binding}}
  const result = changeTrackVariant([item],item.id,'B',motion)
  assert.deepEqual(result.motion,{delay:2,bindings:{[key('right')]:binding}})
  assert.deepEqual(keepTargets(signs,signTargets(result.instances,[])),signs)
  assert.deepEqual(changeTrackVariant(result.instances,item.id,'A',result.motion).motion,motion)
  assert.equal(motion.bindings[key('right')],undefined)
  motion.bindings[key('right')] = {...binding,max:180}
  assert.match(changeTrackVariant([item],item.id,'B',motion).message,/覆盖/)
})
