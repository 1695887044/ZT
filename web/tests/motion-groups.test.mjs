import test from 'node:test'
import assert from 'node:assert/strict'
import { groupMotionTargets, previewMotionGroups } from '../src/motion/groups.js'
import { bindingKey, validateMotion, motionFields } from '../src/motion/registry.js'
import { targetsFor } from '../src/motion/route.js'
import { applyFeedbackFrame } from '../src/motion/scene.js'
import { getPart } from '../src/parts-library/catalog.js'
import { previewLoads } from '../src/parts-library/previewPayloads.js'
import { SIDE_PLUGIN } from '../src/components/track-models/sideMountedRgv.js'
import { blankDesign, normalizeDocument } from '../src/twin/designDocument.js'
import { keepMapBindings } from '../src/components/map-editor/mapDocumentStore.js'

const keys = group => group.fields.map(f => f.key)
const line = { id: 'L', name: '主线', plateId: 'friction', vehicles: [{id:'A'}, {id:'B'}] }
const plans = [{ line, items: [], route: { rack: false } }]
const config = id => ({ delay: 0, bindings: { [id]: {mode:'flag', points:{value:{kind:'plc',deviceId:'p',variable:'物料'}}} } })

test('单件小车始终分两组，未安装时不虚构物料点位，天车自有的升降仍属于车体', () => {
  for (const id of ['rgv-single-head', 'rgv-suspended', 'rgv-dual', 'rgv-pin-rack', 'rgv-side-mounted']) {
    const groups = previewMotionGroups(getPart(id))
    assert.deepEqual(groups.map(g => g.title), ['小车自身属性', '负载属性'])
    assert.deepEqual(keys(groups[0]), id === 'rgv-suspended' ? ['tag','fault','travel','hoist','speed'] : ['tag','fault'])
    assert.deepEqual(keys(groups[1]), [])
  }
})

test('换装内置负载随型号列出字段，双面独立且卸下 A 面不影响 B 面', () => {
  for (const def of previewLoads) {
    const [, payload] = previewMotionGroups(getPart('rgv-dual'), [def])
    assert.deepEqual(keys(payload), keys(def))
    assert.deepEqual(payload.fields.filter(f => f.key === 'cargo').map(f => f.label), ['有无物料'])
    if (def.id !== 'pallet') assert.ok(def.fields.find(f => f.key === 'cargo').optional)
  }
  const side = getPart('rgv-side-mounted')
  const both = previewMotionGroups(side, [SIDE_PLUGIN, SIDE_PLUGIN])[1]
  assert.deepEqual(both.loads.map(l => l.id), ['side-a/outer','side-b/outer'])
  assert.equal(both.fields.filter(f => f.key === 'cargo').length, 2)
  const one = previewMotionGroups(side, [null, SIDE_PLUGIN])[1]
  assert.deepEqual(one.loads[1], both.loads[1])
  assert.deepEqual(one.fields, both.loads[1].fields)
  assert.deepEqual(previewMotionGroups(getPart('payload-pallet'))[0].fields, motionFields('payload-pallet'))
})

test('同线双车按车号和负载型号绑定，选择列表不重复，未装及错误安装面不开放负载点位', () => {
  const groups = groupMotionTargets(targetsFor(plans, { A:'pallet', B:'three_axis' }))
  assert.deepEqual(groups.map(g => g.id), ['vehicle:A', 'vehicle:B'])
  assert.deepEqual(groups.map(t => t.groups.map(keys)), [[['tag','fault'],['cargo']], [['tag','fault'],['x','y','z','cargo']]])
  const ids = groups.map(t => t.groups[1].fields.find(f => f.key === 'cargo').id)
  assert.deepEqual(ids.map(id => JSON.parse(id)), [['payload:A','payload-pallet','cargo'],['payload:B','payload-three-axis','cargo']])
  for (const id of ids) assert.deepEqual(validateMotion(config(id)), config(id))
  const changed = groupMotionTargets(targetsFor(plans, { A:'three_axis', B:'none' }))
  assert.ok(!changed[0].groups[1].fields.some(f => ids.includes(f.id)))
  assert.deepEqual(keys(changed[1].groups[1]), [])
  assert.deepEqual(targetsFor(plans, {A:SIDE_PLUGIN, B:'missing'}).filter(t => t.payload), [])
})

test('顶板插件只在运行属性接收物料反馈，齿轮车不接受托盘，保留合法的插件绑定', () => {
  const rack = {...line, plateId:'pin-rack'}
  const plugin = {id:'xyz-stage',name:'取放台',anchor:'payloadMount',fields:[{key:'grip'}]}
  const targets = targetsFor([{line:rack,route:{rack:true},items:[]}], {A:plugin,B:'pallet'})
  const loads = targets.filter(t => t.payload)
  assert.equal(loads.length, 1)
  assert.deepEqual(keys(loads[0]), ['cargo'])
  const motion = config(bindingKey(loads[0], 'cargo'))
  assert.deepEqual(keepMapBindings(validateMotion(motion), [rack], []), motion)
  assert.throws(() => validateMotion(config(bindingKey(loads[0], 'grip'))), /不匹配/)
})

test('新绑定拒绝把物料挂到车体，旧方案可往返且原键不会驱动任何车和负载', () => {
  const [car, load] = targetsFor(plans, {A:'pallet'})
  const id = bindingKey(car, 'cargo'), motion = config(id)
  assert.throws(() => validateMotion(motion), /不匹配/)
  assert.throws(() => validateMotion(config(bindingKey({...load,id:car.id},'cargo'))), /负载实例/)
  assert.deepEqual(normalizeDocument({...blankDesign(), motion}).motion, motion)
  assert.ok(!groupMotionTargets([car,load])[0].groups.some(g => g.fields.some(f => f.id === id)))
  const calls = []
  const model = {line,vehicleId:'A',veh:{group:{}},payload:{type:'pallet',setCargoVisible:v => calls.push(v)}}
  const frame = (target, value) => applyFeedbackFrame({cars:[model],runtimes:new Map(),epoch:1,rows:[{target,f:{key:'cargo'},value}]})
  frame(car, true)
  assert.deepEqual(calls, [false])
  frame(load, true)
  assert.equal(model.payload.cargoRead, 1)
  frame(load, false)
  assert.equal(model.payload.cargoRead, 0)
  frame(load, undefined)
  assert.equal(model.payload.cargoRead, null)
  model.payload.type = 'three_axis'
  frame(load, true)
  assert.deepEqual(calls, [false,true,false])
})
