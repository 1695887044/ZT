import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, ref, shallowRef } from 'vue'
import { useMotion } from '../src/motion/useMotion.js'
import { selectedProject, running } from '../src/platform/projects.js'
import { Group } from 'three'
import { motionFields, bindingKey, validateMotion, emptyMotion } from '../src/motion/registry.js'
import { liveFeedback, makeHistory, pointKey, evaluate } from '../src/motion/timeline.js'
import { tagMap, locate, targetsFor } from '../src/motion/route.js'
import { applyFeedbackFrame } from '../src/motion/scene.js'
import { createVehicleFrames } from '../src/components/payloads/vehicleFrames.js'
import { blankDesign, normalizeDocument, projectFile, readFile } from '../src/twin/designDocument.js'
import { planLineRuns, createLineExample } from '../src/components/track-models/lineRoutes.js'
import { PARTS_CATALOG } from '../src/parts-library/catalog.js'
import { MM } from '../src/components/track-models/railProfile.js'

const plc = variable => ({kind:'plc',deviceId:'table',variable})
const carPoint = {kind:'car',deviceId:'car-01',protocolId:'d5',templateId:'up',variable:'当前RFID',hex:true}
const bind=(h,p,entries)=>entries.forEach(([time,v])=>h.append(pointKey(p),time,v))
const axis={mode:'axis',min:250,max:0,points:{value:plc('position')}}
const end={mode:'switch',outSec:2,backSec:3,points:{home:plc('home'),end:plc('end')}}
function rack() {
  const { instances,lines }=createLineExample()
  const plans=planLineRuns(instances,lines)
  plans[1].items[0].markers.rfid=['018','006','023'].map((id,i)=>({id,pathId:'through',offset:300+i*400}))
  return plans[1]
}
function at(index,h,t){return locate(index,h.sample(carPoint,t),t)}

test('直播仅在所有绑定反馈有效时标绿，保留采样时间，过期与延时缓冲分离',()=>{
  const h=makeHistory(), current=t=>({binding:axis,...evaluate(axis,h,t)})
  assert.equal(liveFeedback([]).state,'unbound')
  assert.equal(liveFeedback([current(0)],h,0).state,'waiting')
  bind(h,axis.points.value,[[100,250],[140,250]])
  assert.equal(current(90).value,undefined)
  const good=liveFeedback([current(200)],h,200)
  assert.equal(good.state,'valid');assert.equal(good.updatedAt,140)
  assert.equal(liveFeedback([current(200),{binding:end}],h,200,good).state,'partial')
  bind(h,axis.points.value,[[220,280]])
  const bad=liveFeedback([current(250)],h,250,good)
  assert.equal(bad.state,'invalid');assert.equal(bad.updatedAt,140)
  h.clear()
  assert.deepEqual(liveFeedback([current(300)],h,300,bad),bad)
  bind(h,axis.points.value,[[320,0]])
  assert.equal(liveFeedback([current(330)],h,330,bad).state,'valid')
})

test('目录内每个部件都有稳定且唯一的运行属性',()=>{
  for(const p of PARTS_CATALOG){const fields=motionFields(p.id);assert.ok(fields.length);assert.equal(new Set(fields.map(f=>f.key)).size,fields.length)}
  assert.deepEqual(motionFields('track-telescopic-transfer').map(f=>f.key),['servo','cylinder'])
})
test('只绑定 RFID 即可保存并回读；旧方案格式保持原样',()=>{
  const base=blankDesign()
  const key=bindingKey({id:'vehicle:RGV-01',partId:'rgv-dual'},'tag')
  const motion={delay:4,bindings:{[key]:{mode:'rfid',points:{value:carPoint}}}}
  assert.deepEqual(normalizeDocument({...base,motion}).motion,motion)
  assert.ok(!('motion' in normalizeDocument(base)))
  assert.throws(()=>normalizeDocument({...base,motion:{...motion,delay:-1}}),/延时/)
  assert.throws(()=>validateMotion({...emptyMotion(),bindings:{[key]:axis}}),/不匹配/)
  const key2=bindingKey({id:'module:1',partId:'track-translation'},'position')
  assert.throws(()=>validateMotion({...emptyMotion(),bindings:{[key2]:{...axis,min:0}}}),/起点/)
})
test('双线直播共用一个采样点仍按线路取值，实时报警和反馈时间不延后', t => {
  const { instances, lines } = createLineExample()
  lines[0].liveDelay = 1
  lines[1].liveDelay = 0
  const plans = planLineRuns(instances, lines)
  const [a, b] = lines.map(line => line.id)
  const point = plc('占用')
  const bindings = {}
  for (const line of lines) {
    const target = targetsFor(plans).find(x => x.lineId === line.id && x.fields.some(f => f.key === 'occupied'))
    bindings[bindingKey(target, 'occupied')] = { mode: 'flag', points: { value: point } }
  }
  const config = ref({ delay: 1, bindings }), source = ref('')
  const scope = effectScope()
  const old = { location: globalThis.location, socket: globalThis.WebSocket, project: selectedProject.value, run: running.value }
  t.after(() => {
    scope.stop()
    selectedProject.value = old.project
    running.value = old.run
    globalThis.WebSocket = old.socket
    if (old.location === undefined) delete globalThis.location
    else globalThis.location = old.location
  })
  let socket, now = 10000
  t.mock.method(Date, 'now', () => now)
  globalThis.location = { protocol: 'http:', host: 'localhost' }
  globalThis.WebSocket = class { constructor() { socket = this } close() {} }
  selectedProject.value = 'legacy'
  running.value = { projectId: 'legacy', run: 'mock' }
  const engine = scope.run(() => useMotion({ plans: shallowRef(plans), config, source, payload: ref({}), signs: ref({ boards: [] }) }))
  source.value = 'live'
  const push = msg => socket.onmessage({ data: JSON.stringify(msg) })
  push({ type: 'init', projectId: 'legacy', runId: 'mock', devices: [] })
  const sample = value => push({ type: 'device', device: { key: 'plc:table', connected: true,
    plc: { variables: [{ name: point.variable, value, updatedAt: now, quality: 'Good' }] } } })
  sample(0)
  engine.setDelay(3) // 直播模式拒绝切换案例延时。
  assert.equal(config.value.delay, 1)
  const values = () => Object.fromEntries(engine.frame().map(r => [r.target.lineId, r.value]))
  assert.deepEqual(values(), { [a]: undefined, [b]: false })
  now += 1500
  sample(1)
  assert.deepEqual(values(), { [a]: false, [b]: true })
  assert.equal(engine.readAt(point, a).value, 0)
  assert.equal(engine.readAt(point).value, 1)
  assert.equal(engine.live.value.updatedAt, now)
  assert.equal(config.value.lineDelays, undefined)
  for (const invalid of [null, [], { [a]: -1 }, { [b]: 61 }, { [a]: '2' }])
    assert.throws(() => validateMotion({ ...emptyMotion(), lineDelays: invalid }), /线路延时/)
})

test('逐线迁移旧延时，零值优先，独立地图与项目往返不携带失效线路或串用案例延时', () => {
  const doc = blankDesign()
  doc.map.lines = createLineExample().lines
  const [a,b] = doc.map.lines
  doc.motion = { delay: 3, bindings: {}, lineDelays: { [a.id]: 2.5, deleted: 7 } }
  const zero = normalizeDocument({ ...doc, motion:emptyMotion() })
  zero.motion.delay = 1.5
  assert.deepEqual(normalizeDocument(zero).map.lines.map(l=>l.liveDelay), [0,0])
  const before = structuredClone(doc)
  const migrated = normalizeDocument(doc)
  assert.deepEqual(doc, before)
  assert.deepEqual(migrated.map.lines.map(l => l.liveDelay), [2.5,3])
  assert.deepEqual(migrated.motion, { delay:3, bindings:{} })
  assert.deepEqual(normalizeDocument(migrated), migrated)
  b.liveDelay = 0
  doc.motion.lineDelays[b.id] = 1
  const project = projectFile({ name:'测试', liveDelay:10, designs:[{ name:'双线',document:doc }] })
  assert.ok(!Object.hasOwn(project, 'liveDelay'))
  const copy = readFile(JSON.stringify(project),'rgv-project').designs[0].document
  copy.motion.delay = 6
  assert.deepEqual(normalizeDocument(copy).map.lines.map(l=>l.liveDelay), [2.5,0])
  const single = readFile(JSON.stringify(copy.map),'rgv-design','双线.map.json')
  assert.deepEqual(single.document.map.lines, copy.map.lines)
  assert.ok(!single.document.motion)
  for (const invalid of [null,-1,61,Infinity,NaN,'2',false]) {
    a.liveDelay = invalid
    assert.throws(()=>normalizeDocument(doc), /直播延时/)
  }
  a.liveDelay = 60
  assert.equal(normalizeDocument(doc).map.lines[0].liveDelay,60)
})

test('连续反馈可反向标定，恒值心跳不会使后续变化提前移动',()=>{
  const h=makeHistory()
  bind(h,axis.points.value,[[0,250],[500,250],[700,0]])
  assert.equal(evaluate(axis,h,300).value,0)
  assert.equal(evaluate(axis,h,600).value,.5)
  assert.equal(evaluate(axis,h,850).value,1)
  bind(h,axis.points.value,[[900,-1]])
  assert.match(evaluate(axis,h,900).status,/超出/)
})
test('双端位只在读到另一端后补间；动作信号只支持估算，到时不假装到位',()=>{
  const h=makeHistory()
  bind(h,end.points.home,[[0,true],[1000,false]])
  bind(h,end.points.end,[[0,false]])
  assert.equal(evaluate(end,h,500).value,0)
  assert.match(evaluate(end,h,1500).status,/确认/)
  bind(h,end.points.end,[[3000,true]])
  assert.equal(evaluate(end,h,2000).value,.5)
  assert.equal(evaluate(end,h,3000).status,'终点到位')
  bind(h,end.points.home,[[3300,true]])
  assert.match(evaluate(end,h,3500).status,/冲突/)
  const h2=makeHistory(), b={...end,points:{forward:{...plc('forward'),invert:true}}}
  bind(h2,b.points.forward,[[0,1],[200,0]])
  assert.match(evaluate(b,h2,99).status,/等待/)
  assert.equal(evaluate(b,h2,1200).value,.5)
  assert.ok(evaluate(b,h2,2500).value<1)
  assert.match(evaluate(b,h2,2500).status,/超时/)
})
test('RFID 保留首读时间，正反由轨道顺序决定，未收到下一张卡时保持',()=>{
  const plan=rack(), index=tagMap(plan), h=makeHistory()
  assert.deepEqual(targetsFor([plan]).map(v=>v.partId),['rgv-pin-rack','track-pin-rack','attachment-sensor','track-pin-rack'])
  assert.equal(index.tags.get('018').s,300)
  bind(h,carPoint,[[0,'018'],[150,'018']])
  assert.equal(at(index,h,180).value,300)
  bind(h,carPoint,[[400,'006'],[850,'018']])
  assert.equal(at(index,h,200).value,500)
  assert.equal(at(index,h,625).value,500)
  assert.match(at(index,h,620).status,/006 → 018/)
  bind(h,carPoint,[[900,'023']])
  assert.match(at(index,h,875).status,/跳卡/)
  assert.equal(at(index,h,900).value,1100)
  bind(h,carPoint,[[950,'无效']])
  assert.match(at(index,h,950).status,/未知卡/)
  plan.items[1].markers={rfid:[{id:'018',pathId:'through',offset:650}]}
  assert.equal(tagMap(plan).tags.get('018'),null)
})
test('原始十六进制卡号保留零补位，默认遥测仍返回数字；断线后不接旧帧',()=>{
  const feed=createVehicleFrames()
  const device={key:carPoint.deviceId,protocolId:carPoint.protocolId,online:true,connected:true,connectedSince:10}
  const msg={templateId:'up',timestamp:20,fields:[{name:'当前RFID',type:'hex',main:'0x00000018',num:24}]}
  feed.device(device);feed.receive(device.key,msg)
  assert.equal(feed.read(carPoint).value,'00000018')
  assert.equal(feed.read({...carPoint,hex:false}).value,24)
  feed.device({...device,connected:false});assert.match(feed.read(carPoint).status,/离线/)
  feed.device({...device,connectedSince:50});feed.receive(device.key,msg)
  assert.equal(feed.read(carPoint).value,undefined)
})
test('场景用实际桥位置和在桥反馈带车，坏样本冻结，不驱动自主仿真',()=>{
  const r={progress:0,group:new Group(),def:{id:'translation'},params:{pitch:250,length:700},opening:480,
    instance:{moduleId:'translation',params:{},x:0,y:0,z:0,rot:0},setProgress(v){this.progress=v}}
  const car={line:{vehicle:{id:'V1'}},route:{rack:false,length:4000},veh:{group:new Group()}}
  const pos={target:{module:'T1'},f:{key:'position'},value:.5}
  const tag={target:{vehicle:'V1'},f:{key:'tag'},value:10,tag:{id:'018',module:'T1'}}
  const signal={target:{module:'T1'},f:{key:'onboard'},value:true}
  const frame=(rows,epoch=1)=>applyFeedbackFrame({rows,cars:[car],runtimes:new Map([['T1',r]]),dt:0,epoch,
    placeCustomCar(c){c.veh.group.position.set(-125*MM,0,0)},placeCar(c,x,z,h,y){c.veh.group.position.set(x*MM,y*MM,z*MM)}})
  frame([pos,tag]);assert.equal(car.veh.group.position.x,-125*MM)
  frame([pos,tag,signal]);assert.equal(car.veh.group.position.x,0)
  frame([{...pos,value:1},tag,signal]);assert.equal(car.veh.group.position.x,125*MM)
  frame([{...pos,value:undefined},tag,{...signal,value:undefined}]);assert.equal(car.veh.group.position.x,125*MM)
  assert.equal(r.hasPosition,false)
  frame([],2);assert.equal(car.veh.group.visible,false)
})
