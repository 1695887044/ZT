import test from 'node:test'
import assert from 'node:assert/strict'
import { ref, shallowRef, effectScope } from 'vue'
import { Group } from 'three'
import { multiCarExample } from './multi-car-fixture.mjs'
import { readDocument, normalizeDocument } from '../src/twin/designDocument.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { indexesFor, targetsFor, locate, checkOccupancy } from '../src/motion/route.js'
import { applyFeedbackFrame } from '../src/motion/scene.js'
import { bindingKey } from '../src/motion/registry.js'
import { useMotion } from '../src/motion/useMotion.js'

const doc = multiCarExample().project.designs[0].document
const data = readDocument(doc), plans = planLineRuns(data.instances, data.lines)
const ids = ['RGV-01','RGV-03','RGV-02','RGV-04']
const payloads = { 'RGV-03': 'three_axis', 'RGV-01': 'pallet', 'RGV-04': 'pallet' }
const rows = targetsFor(plans, payloads)
const vehicles = rows.filter(t => t.vehicle)
const card = '2C00010D'
const read = (index, value) => locate(index, { left: { value, t: 0 } }, 0)

test('每车有独立运行属性，轨道不重复，两个同号卡点各自定位', () => {
  const indexes = indexesFor(plans)
  assert.deepEqual(vehicles.map(t => t.vehicle), ids)
  assert.deepEqual(rows.filter(t => t.payload).map(t => t.partId), ['payload-pallet', 'payload-three-axis'])
  assert.equal(rows.filter(t => t.module).length, data.instances.length)
  assert.equal(indexes.get(ids[0]), indexes.get(ids[1]))
  assert.notEqual(indexes.get(ids[0]), indexes.get(ids[2]))
  assert.deepEqual(ids.map(id => read(indexes.get(id),card).tag.module), ['L01-U1','L01-U1','L02-U1','L02-U1'])
  assert.deepEqual(ids.map(id => read(indexes.get(id),card).value), [2500,2500,1700,1700])
  assert.match(read(indexes.get(ids[0]), '0004').status, /未知卡/)
  assert.match(read(indexes.get('unassigned'),card).status, /未归属/)
  assert.match(read(indexes.get(ids[0]),' ').status, /等待/)
  assert.throws(() => indexesFor([plans[0],plans[0]]), /重复/)
})

test('两台车上报同名字段、同一 PLC 的两个独立点位能回读，完全重复的读卡来源拒绝保存', () => {
  const car = deviceId => ({ kind: 'car', deviceId, templateId: 'tx', protocolId: 'P', variable: '当前卡号' })
  const plc = variable => ({ kind: 'plc', deviceId: 'S', variable })
  const sources = [car('A'),plc('卡号1'),car('B'),plc('卡号2')]
  const bindings = Object.fromEntries(vehicles.map((t, i) => [bindingKey(t,'tag'), { mode:'rfid', points:{ value:sources[i] } }]))
  const motion = { delay: 0, bindings }
  assert.deepEqual(normalizeDocument({ ...doc, motion }).motion, motion)
  sources[2].deviceId = 'A'
  sources[2].hex = true
  assert.throws(() => normalizeDocument({ ...doc, motion }), /RGV-01.*RGV-02.*来源重复/)
  sources[2].deviceId = 'B'
  sources[3].variable = '卡号1'
  assert.throws(() => normalizeDocument({ ...doc, motion }), /RGV-03.*RGV-04.*来源重复/)
})

test('四车调试记录不串车，跨线同卡可见，重复占位冻结，错线与离线反馈不移动其他车', t => {
  const scope = effectScope(), source = ref('')
  t.after(() => scope.stop())
  const engine = scope.run(() => useMotion({ plans:shallowRef(plans), config:ref(), payload:ref(payloads), signs:ref(data.signs), source }))
  source.value = 'manual'
  const set = (i, value) => engine.manual(vehicles[i],vehicles[i].fields[0],value)
  const cars = vehicles.map(target => {
    const {line, route} = plans.find(p => p.line.id === target.lineId)
    return { line, vehicleId:target.vehicle, route, veh:{group:new Group(),setTravel(){}} }
  })
  const frame = rows => applyFeedbackFrame({ rows, cars, runtimes:new Map(), epoch:engine.epoch.value, dt:0,
    placeCar(){}, placeCustomCar(){} })
  set(0,card); set(2,card)
  frame(engine.frame())
  assert.deepEqual(cars.map(c => c.veh.group.visible),[true,false,true,false])
  set(1,'0002'); set(3,'0004')
  frame(engine.frame())
  assert.deepEqual(cars.map(c => c.location.module), ['L01-U1','L01-D1','L02-U1','L02-U2'])
  const before = cars.map(c => c.s)
  set(1,card)
  const conflict = engine.frame()
  assert.equal(conflict.filter(r => r.status.includes('冲突')).length, 2)
  frame(conflict)
  set(1,'0004')
  frame(engine.frame())
  assert.match(cars[1].feedback, /未知卡/)
  frame([{ ...conflict[2],target:{...vehicles[0],lineId:'L02'} }])
  assert.deepEqual(cars.map(c => c.s),before)
  source.value = ''
  frame(engine.frame())
  assert.ok(cars.every(c => !c.veh.group.visible))
})

test('一座活动桥有多辆候选车时，不从一个在桥开关推断带哪辆车', () => {
  const rows = vehicles.slice(0,2).map((target,i) => ({ target, f:{key:'tag'}, tag:{module:'T1',id:'T'+i}, value:200+i*100 }))
  checkOccupancy([...rows,{ target:{module:'T1'}, f:{key:'onboard'}, value:true }])
  assert.ok(rows.every(r => r.value == null && r.status.includes('在桥车辆不明确')))
})
