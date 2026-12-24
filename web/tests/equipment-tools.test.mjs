import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { lockOrigin } from '../src/equipment/assembly.js'
import { axisIssue, conflictingWait, createRunner, validateFlow } from '../src/equipment/flow.js'
import { deck, readEquipment } from '../src/equipment/model.js'
import { dimensions, reshape } from '../src/equipment/parts.js'
import { makePayload } from '../src/equipment/runtime.mjs'
import { deckHeight, newItem, sample } from '../src/equipment/templates.js'
import { transferScene } from '../src/equipment/transfer.js'

const vector = () => new T.Vector3()
test('手动与流程共用移动副、转动副限位，超限只返回建议值',()=>{
  const {items,flow}=sample(), axis=items[0].model.joints[0]
  for (const direction of [-1,1]) {
    assert.equal(axisIssue(axis,350*direction),null)
    const issue=axisIssue(axis,500*direction)
    assert.equal(issue.boundary,350*direction)
    assert.equal(issue.unit,'mm')
    assert.throws(()=>validateFlow([{...flow[1],to:500*direction}],items),err=>err.message.includes(issue.message))
  }
  assert.equal(axisIssue(axis,NaN).boundary,null)
  assert.equal(axisIssue({...axis,kind:'rotate'},400).unit,'°')
})
test('本步及整组等待超时提前提示，允许导出并实际运行超时用例',()=>{
  const wait={type:'wait',seconds:2,timeout:.1}
  assert.equal(conflictingWait(wait),2)
  assert.equal(conflictingWait({...wait,timeout:2}),0)
  assert.equal(conflictingWait({...wait,timeout:3}),0)
  const group={type:'parallel',actions:[{...wait,timeout:3},{...wait,seconds:1,timeout:2}],timeout:1.5}
  assert.equal(conflictingWait(group),2)
  assert.deepEqual(validateFlow([wait,group],[]),[wait,group])
  const runner=createRunner([wait],[],{})
  runner.run();assert.match(runner.step(.1).error,/延时超时/)
})
const createRig = row => makePayload(row.model,row.kind!=='load').create({ THREE:T, mm:1, plate:row.kind==='load' ? deck(row.model) : null })
test('零件绕中心转动，改变大小保留角度，冻结原点后增删与拖动不影响相邻件',()=>{
  for (const kind of ['load','dock','material']) {
    const row=newItem(kind), next=structuredClone(row), before=createRig(row)
    const other=before.meshes[1].localToWorld(vector())
    const part=reshape(row.model.parts[0],{rotation:[90,0,0],center:[1000,15,30]})
    next.model.parts[0]=reshape(part,{size:[15,25,35]})
    lockOrigin(row,next)
    const after=createRig(next), mesh=after.meshes[0]
    assert.deepEqual(after.origin,before.origin)
    assert.deepEqual(after.meshes[1].localToWorld(vector()),other)
    const center=mesh.geometry.boundingBox.getCenter(vector())
    assert.ok(center.clone().applyMatrix4(mesh.matrix).distanceTo(center)<1e-8)
    assert.deepEqual(dimensions(next.model.parts[0]).rotation,[90,0,0])
    const clean=readEquipment({version:1,mode:'rule',items:[next]})
    assert.equal('flow' in clean,false)
    assert.deepEqual(clean.items[0],next)
    const less=structuredClone(next)
    less.model.parts.shift();lockOrigin(next,less)
    assert.deepEqual(less.model.installation.origin,before.origin.toArray())
    before.dispose();after.dispose()
  }
})
test('旧版设备修改非几何字段时保留原结构，拒绝无效原点、角度和动作引用',()=>{
  const data=sample(), row=data.items[0], next=structuredClone(row)
  next.model.name='试验装配';lockOrigin(row,next)
  assert.equal('origin' in next.model.installation,false)
  const invalid=(fn,reason)=>{const bad=structuredClone(data);fn(bad);assert.throws(()=>readEquipment(bad),reason)}
  invalid(d=>d.items[0].model.installation.origin=[0,Infinity,0],/原点/)
  invalid(d=>d.items[1].model.parts[0].rotation=[0,1],/旋转角/)
  invalid(d=>d.items[2].drive='fixed',/动力台/)
  invalid(d=>d.items[2].slots.pop(),/料位/)
  invalid(d=>d.flow[1].joint='axis7',/运动副/)
  invalid(d=>d.flow[1].to=351,/限位/)
  invalid(d=>d.flow[1].speed=0,/速度/)
  invalid(d=>d.flow[3].timeout=Infinity,/超时/)
  invalid(d=>d.flow[2].material=d.items[0].model.id,/物料/)
  invalid(d=>d.flow[9].actions.push(d.flow[1]),/同一运动副/)
  invalid(d=>d.flow[9].actions.push(d.flow[2]),/同一物料/)
  invalid(d=>d.flow[9].actions.push({...d.flow[9]}),/嵌套/)
  invalid(d=>d.flow[9].actions.length=1,/2 至 16/)
  invalid(d=>d.flow=null,/列表/)
})
function setup(mode) {
  const {items,flow}=sample(), [arm,source,dest,item]=items
  const sim=transferScene(mode), node=new T.Group(), grip=new T.Group()
  const id=item.model.id, rig=createRig(arm), bin=createRig(item)
  rig.group.position.y=deckHeight
  rig.groups[arm.grip.joint].add(grip)
  grip.position.fromArray(arm.grip.point)
  sim.grips.set(arm.model.id,grip)
  for (const dock of [source,dest]) {
    const table=createRig(dock)
    table.group.position.fromArray(dock.position)
    table.meshes.forEach(sim.surface)
    for (const s of dock.slots) {
      const marker=new T.Group()
      marker.position.fromArray(s.point);table.groups[s.joint].add(marker)
      sim.slots.set(s.id,{...s,dock,node:marker})
    }
  }
  const box=sim.add(item,node,bin.bounds.getSize(vector()),bin.bounds.getCenter(vector()).add(bin.root.position))
  sim.initial(id,item.slot)
  const inputs=[0,0], pose=(model,joint,v)=>{assert.equal(model,arm.model.id);inputs[joint==='axis1'?0:1]=v}
  const runner=createRunner(flow,items,{sim,pose})
  const tick=(dt=1/60)=>{
    if (runner.state.status!=='running') return runner.state
    const state=runner.step(dt)
    rig.pose(inputs);sim.step(dt)
    return state
  }
  return {sim,box,runner,tick,inputs,items,flow,arm,dest,source,id}
}
for (const mode of ['rule','physics']) {
  test(mode+' 双台取放单步与暂停，11 步完成后物料与刚体身份不变',()=>{
    const {runner,box,tick,inputs,dest,sim,id,items,flow}=setup(mode)
    const original=box.body
    runner.single();assert.equal(tick().index,1);assert.equal(runner.state.status,'paused')
    runner.run();tick();tick()
    const paused=runner.pause(), old=inputs.slice()
    assert.deepEqual(runner.step(99),paused);assert.deepEqual(inputs,old)
    runner.run()
    let inTransit=false, held=false
    for(let i=0;i<1200 && runner.state.status==='running';i++) {
      tick()
      if (box.held) held=true
      if (box.moving && !inTransit) {
        inTransit=true
        const check=createRunner([flow.at(-1)],items,{sim})
        check.run();assert.equal(check.step(.1).status,'running')
        assert.equal(sim.occupant(dest.slots[1].id),box)
      }
    }
    assert.equal(runner.state.status,'done',runner.state.error)
    assert.ok(held && inTransit)
    assert.equal(runner.state.index,11);assert.equal(box.body,original);assert.equal(box.id,id)
    assert.equal(box.slot,dest.slots[1].id);assert.equal(box.held,'')
    assert.deepEqual(inputs,[0,0]);assert.ok(sim.bottom(box).distanceTo(new T.Vector3(-350,260,165))<1)
  })
  test(mode+' 指定释放在解绑前拒绝错误、占用及未对准料位，保留持有关系',()=>{
    const {sim,box,runner,tick,id,arm,source,dest}=setup(mode)
    runner.run()
    for(let i=0;i<200 && !box.held;i++) tick()
    const point=sim.bottom(box), body=box.body, type=body.type
    assert.throws(()=>sim.release(id,'missing'),/不存在/)
    assert.throws(()=>sim.release(id,dest.slots[0].id),/未对准/)
    const target=source.slots[0].id
    sim.boxes.set('reserved',{moving:{id:target}})
    assert.throws(()=>sim.release(id,target),/占用/)
    assert.equal(box.held,arm.model.id);assert.equal(box.body,body);assert.equal(body.type,type)
    assert.deepEqual(sim.bottom(box),point)
    sim.boxes.delete('reserved');sim.release(id,target)
    assert.equal(box.slot,target)
  })
}
test('并行分支并发推进，成功后不重复执行，等待超时定位至步骤',()=>{
  const {items,flow}=sample(), calls=[]
  const move={...flow[1],speed:350}
  const program=validateFlow([{type:'parallel',timeout:3,actions:[move,{type:'wait',seconds:2,timeout:3}]},flow[0]],items)
  const runner=createRunner(program,items,{sim:{occupant:()=>undefined},pose:(m,j,v)=>calls.push(v)})
  runner.run();runner.step(.5);runner.step(.5);runner.step(.5)
  assert.deepEqual(calls,[175,350]);assert.equal(runner.state.index,0)
  assert.equal(runner.step(.5).index,1)
  const stopped=runner.step(5)
  assert.equal(stopped.status,'error');assert.match(stopped.error,/第 2 步.*等待条件超时/)
  assert.deepEqual(runner.step(1),stopped)
})
