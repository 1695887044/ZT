import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import example from '../../deploy/payloads/xyz-stage.payload.js'
import { createSignPlcFeed } from '../src/components/signs/signPlc.js'
import { createPluginInstance, describePlugin, fitsPlugin, loadPlugins } from '../src/components/payloads/pluginHost.js'
import { restoreVehicleMounts, saveMounts } from '../src/components/payloads/mountSettings.js'
import { makePacket, manualConfig, matchFields, payloadSources } from '../src/components/payloads/payloadData.js'
import { createRgvVehicle } from '../src/components/track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../src/components/track-models/rgvSingleHeadVehicle.js'
import { RAIL_PROFILE, MM } from '../src/components/track-models/railProfile.js'

import { mountFaces } from '../src/components/track-models/vehicleMounts.js'
const [top] = mountFaces('rgv-pin-rack')
const def = describePlugin(example)
const source = { kind:'car', deviceId:'c1', protocolId:'axes', templateId:'axis_up' }
const car = { key:'c1', online:true, connected:true, protocolId:'axes', connectedSince:1 }
const axis = { ...source, variable:'X轴位置' }
const fields = [{ name:'X轴位置', num:0, main:'零' }, { name:'状态', bits:[{ index:2, value:1 }] }]
const frame = { templateId:'axis_up', direction:'TX', timestamp:100, fields }
function setup(t) {
  t.mock.timers.enable({ apis:['Date','setTimeout','setInterval'], now:100 })
  const sockets = []
  const feed = createSignPlcFeed(() => { const socket = { close() { this.closed = true } }; sockets.push(socket); return socket })
  const stop = feed.subscribe(true)
  t.after(stop)
  const send = obj => sockets.at(-1).onmessage({data:JSON.stringify(obj)})
  const init = () => send({ type:'init', devices:[car, { ...car, key:'c2' }] })
  init()
  return { ...feed, init, send, sockets, push(f = frame, deviceKey = 'c1') { send({type:'frame', deviceKey, frame:f}) } }
}

test('目录只加载同源指定文件，坏模块、保留 ID 和重复 ID 不影响其他插件', async () => {
  const urls = []
  const entries = ['../bad','missing','old','none','example','copy'].map(id => ({file:id+'.payload.js',version:'1-23'}))
  const result = await loadPlugins(entries, async url => {
    urls.push(url)
    if (url.includes('missing')) throw Error('缺少文件')
    if (url.includes('old')) return { default:{ ...example, apiVersion:0 } }
    if (url.includes('none')) return { default:{ ...example, id:'none' } }
    return { default: example }
  })
  assert.equal(result.errors.length,5)
  assert.equal(result.definitions[0].id,'xyz-stage')
  assert.equal(urls.length,5)
  assert.ok(urls.every(url => url.startsWith('/api/payload-plugins/') && url.endsWith('?v=1-23')))
  assert.throws(() => describePlugin({...example,getDataSchema:()=>[def.fields[0],def.fields[0]]}),/重复/)
})

test('签发车型约束同时用于选装和实例创建，拒绝声明与代码不一致', async () => {
  const entry = { ...def, file:'fixture.payload.js', id:'fixture', version:'1', hostIds:['rgv-dual'] }
  const load = () => ({ default: { ...example, id:entry.id } })
  const result = await loadPlugins([entry], load)
  assert.deepEqual(result.errors, [])
  const [onlyDual] = result.definitions
  assert.ok(fitsPlugin(mountFaces('rgv-dual')[0], onlyDual))
  assert.ok(!fitsPlugin(top, onlyDual))
  const errors = []
  assert.equal(createPluginInstance(onlyDual,'car',top,()=>null,e=>errors.push(e)),null)
  assert.match(errors[0], /不匹配/)
  for (const overrides of [{ id:'other' }, { name:'其他' }, { fields:[] }, { hostIds:[] }, { anchor:'side-mount' }]) {
    assert.equal((await loadPlugins([{ ...entry, ...overrides }], load)).definitions.length, 0)
  }
})

test('旧工程中内置与暂不可用的外部插件按车保留选择和变量', () => {
  for (const id of ['xyz-stage', 'fixture']) {
    const old = { selected:{ car:id }, bindings:{ ['car/'+id]:manualConfig(def.fields) } }
    const rows = restoreVehicleMounts(old, [{ vehicleId:'car', modelId:'rgv-dual' }])
    const saved = saveMounts(rows,old,true)
    assert.deepEqual(saved.bindings,old.bindings)
    assert.deepEqual(saved.selected,old.selected)
  }
})

test('小车和 PLC 独立生成可选点位，明确上行模板、同名匹配和状态位', () => {
  const templates = [{ id:'axis_up',direction:'TX',fields:[...def.fields.slice(0,3).map(f => ({name:f.label})),{name:'状态', bitList:[{index:2,name:'闭合'}]}] },
    { id:'down',direction:'RX',fields:[] }]
  const sources = payloadSources([car,{key:'plc:1'}],{profiles:[{id:'axes',templates}]},{enabled:true,sources:[{id:'1',enabled:true,variables:[{name:'状态',bits:{0:'故障'}}]}]})
  assert.equal(sources.length,2)
  assert.deepEqual(sources[0].source,source)
  assert.equal(sources[0].points.at(-1).bit,2)
  assert.equal(sources[1].points.at(-1).bit,0)
  const config = matchFields(def.fields,sources[0])
  assert.equal(config.fields.axisX.variable,'X轴位置')
  assert.ok(!config.fields.grip)
  const p = makePacket('RGV-01', def.fields, config, () => ({value:0,updatedAt:120}))
  assert.ok(p.ready && p.online && Object.isFrozen(p.data))
  assert.equal(p.data.grip,null)
  assert.equal(p.data.axisX,0)
  assert.equal(p.timestamp,120)
})

test('模板和设备隔离，保留零、状态位和缩放后的数值，过滤下行与旧帧', t => {
  const {read,push}=setup(t)
  push()
  push({...frame, fields:[{name:axis.variable,num:9.6}]},'c2')
  push({...frame, direction:'RX', fields:[]})
  push({...frame, templateId:'other', fields:[]})
  push({...frame, timestamp:50, fields:[]})
  assert.equal(read(axis).value,0)
  assert.equal(read({...axis,deviceId:'c2'}).value,9.6)
  assert.equal(read({...axis,variable:'状态',bit:2}).value,1)
  assert.ok(read({...axis,variable:'状态',bit:3}).status)
  assert.ok(read({...axis,protocolId:'different'}).status)
})

test('坏帧、缺字段和停滞时撤回旧值，小车状态与其他订阅互相独立', t => {
  const {push,read,send}=setup(t)
  for (const bad of [{crcStatus:'fail'},{errors:['长度错误']},{fields:[]},{fields:[{...fields[0],missing:true}]},{fields:[fields[0],fields[0]]}]) {
    push(); assert.equal(read(axis).value,0)
    push({...frame,...bad}); assert.equal(read(axis).value,undefined)
  }
  push(); t.mock.timers.tick(3000); assert.match(read(axis).status,/过期/)
  push({...frame,timestamp:3100}); assert.equal(read(axis).value,0)
  send({type:'device',device:{...car,identityConflict:'冲突'}}); assert.match(read(axis).status,/冲突/)
  send({type:'device',device:car}); assert.equal(read(axis).value,undefined)
  push(); send({type:'device-removed',deviceKey:'c1'}); assert.equal(read(axis).value,undefined)
})

test('信息牌与插件复用同一订阅，断线重连不沿用旧帧', t => {
  const {push,read,subscribe,sockets,init}=setup(t)
  const stop = subscribe()
  assert.equal(sockets.length,1)
  push(); sockets[0].onclose(); assert.equal(read(axis).value,undefined)
  t.mock.timers.tick(2000); init(); assert.equal(read(axis).value,undefined)
  push(); assert.equal(read(axis).value,0)
  stop(); assert.equal(sockets.length,2); assert.ok(!sockets[1].closed)
})

test('手动值不冒充实时数据，无效的数字与布尔值不转换为零', () => {
  const c=manualConfig(def.fields)
  const p=()=>makePacket('c',def.fields,c,assert.fail)
  assert.equal(p().online,false)
  assert.equal(p().ready,true)
  assert.equal(p().data.grip,false)
  c.fields.grip.value=2
  assert.equal(p().data.grip,null)
  for (const v of [null,'',NaN,Infinity,'unknown','9007199254740993']) {
    c.fields.axisX.value=v
    assert.equal(p().data.axisX,null)
    assert.equal(p().ready,false)
  }
})

test('每车独立模型，按帧插值，断线冻结并在恢复后继续，几何在窄板范围内', () => {
  let packet={ready:true,data:{axisX:1500,axisY:900,axisZ:450,grip:true}}
  const make=id=>createPluginInstance(def,id,top,()=>packet,assert.fail)
  const a=make('a'), b=make('b')
  const bridge=a.group.children.at(-1)
  a.update(0.05)
  assert.ok(bridge.position.z>0 && bridge.position.z<77)
  assert.equal(b.group.children.at(-1).position.z,0)
  const z=bridge.position.z
  packet={ready:false,data:{}}
  a.update(1);assert.equal(bridge.position.z,z)
  packet={ready:true,data:{axisX:-1500,axisY:-900,axisZ:-450}}
  a.update(1);assert.ok(bridge.position.z<0)
  const box = new THREE.Box3().setFromObject(a.group)
  assert.ok(box.min.y>=0 && box.max.x<=90*MM && box.min.x>=-90*MM && box.max.z<=115.2*MM && box.min.z>=-115.2*MM)
  a.dispose();b.dispose()
})

test('插件生命周期按车释放一次，异常不会中断其他车辆', () => {
  let calls=0, disposals=0, ticks=0
  const errors=[]
  let packet={ready:true}
  const custom={...def,create:()=>({group:new THREE.Group(),onData(){calls++},update(){if(++ticks===3)throw Error('故意异常')},dispose(){disposals++}})}
  const make=()=>createPluginInstance(custom,'car',top,()=>packet,e=>errors.push(e))
  const a=make()
  a.update(1); a.update(1); assert.equal(calls,1)
  packet={ready:true};a.update(1);a.update(1)
  assert.equal(ticks,3); assert.equal(errors.length,1)
  const b=make();b.update(1); assert.equal(ticks,4)
  a.dispose(); a.dispose(); b.dispose(); assert.equal(disposals,2)
  assert.equal(createPluginInstance({...def,create:()=>({})},'car',top,()=>packet,e=>errors.push(e)),null)
  assert.equal(errors.length,2)
})

test('双头与单头车挂载、替换、切页销毁均执行插件释放钩子', t => {
  const ctx = new Proxy({}, {get:(_,key)=>key==='createLinearGradient'?()=>({addColorStop(){}}):key==='measureText'?()=>({width:8}):()=>{}})
  const previous=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>ctx})}
  t.after(()=>{if(previous===undefined) delete globalThis.document;else globalThis.document=previous})
  for(const create of [createRgvVehicle,createRgvSingleHeadVehicle]) {
    const v=create(RAIL_PROFILE)
    let disposed=0
    const mock=()=>({group:new THREE.Group(),dispose(){disposed++}})
    const first=mock();v.mountPayload(first);assert.equal(first.group.parent,v.payloadMount)
    v.mountPayload(mock());assert.equal(disposed,1);assert.equal(first.group.parent,null)
    v.dispose();assert.equal(disposed,2)
  }
})
