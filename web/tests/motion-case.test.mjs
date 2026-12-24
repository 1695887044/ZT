import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ref, shallowRef, effectScope } from 'vue'
import { Group } from 'three'
import { makeCase } from '../engineering/motion-case.mjs'
import { compileProject } from '../engineering/project.mjs'
import { readFile, readDocument, normalizeDocument } from '../src/twin/designDocument.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { sampleMapVehicle } from '../src/components/track-models/trackRegistry.js'
import { MM } from '../src/components/track-models/railProfile.js'
import { useMotion } from '../src/motion/useMotion.js'
import { applyFeedbackFrame } from '../src/motion/scene.js'

const example=makeCase()
const doc=example.project.designs[0].document
const data=readDocument(doc), plans=planLineRuns(data.instances,data.lines)
function setup(t) {
  const scope=effectScope(), source=ref(''), config=ref(structuredClone(doc.motion))
  t.after(()=>scope.stop())
  const engine=scope.run(()=>useMotion({plans:shallowRef(plans),config,payload:ref([]),signs:ref(data.signs),source}))
  source.value='case'
  const seek=seconds=>{engine.seekCase(seconds);return engine.frame()}
  return {engine,seek,source}
}
test('双线案例可回读、可重建。拒绝非法模拟源和错误卡点路径',()=>{
  assert.deepEqual(readFile(JSON.stringify(example.project),'rgv-project','case.json'),example.project)
  assert.deepEqual(compileProject(example.input).map,example.map)
  assert.deepEqual(plans.map(p=>p.route.length),[13200,6000])
  assert.equal(example.report.cards.length,21)
  const bad=structuredClone(doc)
  Object.values(bad.motion.bindings)[0].points.value.deviceId='unknown'
  assert.throws(()=>normalizeDocument(bad),/变量引用/)
  const drawing=structuredClone(example.input)
  drawing.lines[0].tracks.find(t=>t.id==='L01-TR').attachments[0].pathId='through'
  assert.throws(()=>compileProject(drawing),/实体安装路径/)
})
test('整轮只有相邻卡间插值，往返线按读卡顺序折返，回放和现场直播隔离',t=>{
  const {engine,seek,source}=setup(t)
  for (let at=0;at<20000;at+=50) {
    const rows=seek(at/1000)
    assert.equal(rows.length,6)
    for(const row of rows) {
      assert.ok(row.value!=null,at+' ms / '+row.status)
      assert.doesNotMatch(row.status,/未知卡|跳卡|路径不唯一|冲突/)
    }
  }
  const rack=seconds=>seek(seconds).find(r=>r.target.vehicle==='RGV-02').value
  assert.ok(rack(9)<rack(10) && rack(10)>rack(11))
  assert.equal(rack(10),5700)
  const [first]=seek(2.5)
  assert.ok(first.estimate && first.value===3700)
  engine.setDelay(0)
  assert.equal(engine.frame()[0].tag.id,'0011')
  engine.setDelay(3)
  assert.equal(engine.frame()[0].value,first.value)
  engine.setDelay(60)
  assert.ok(engine.frame().every(r=>r.value!=null))
  source.value='live'
  assert.deepEqual(engine.frame(),[])
  assert.match(engine.status.value,/模拟点位/)
})
test('两座端头切轨带车横移，零延时不假设气缸已到位，重新定位清空旧反馈',t=>{
  const {engine,seek}=setup(t)
  const car={line:plans[0].line,route:plans[0].route,veh:{group:new Group()}}
  const runtimes=new Map(plans[0].items.filter(i=>i.moduleId==='end-transfer').map(instance=>{
    const group=new Group()
    group.position.set(instance.x*MM,0,instance.z*MM);group.rotation.y=instance.rot
    return [instance.id,{group,instance,params:instance.params,def:{id:instance.moduleId},setProgress(v){this.progress=v}}]
  }))
  const placeCar=(c,x,z,h,y=0)=>{c.veh.group.position.set(x*MM,y*MM,z*MM);c.veh.group.rotation.y=h}
  const frame=rows=>applyFeedbackFrame({rows,cars:[car],runtimes,dt:0,epoch:engine.epoch.value,placeCar,
    placeCustomCar(c){const p=sampleMapVehicle(c.route,c.s,118.8);placeCar(c,p.x,p.z,p.heading)}})
  for (const [seconds,x,z] of [[5.5,6900,0],[6.5,6900,250],[7.5,6900,500],[14.9,300,500],[15.9,300,250],[16.9,300,0]]) {
    frame(seek(seconds))
    assert.ok(Math.abs(car.veh.group.position.x/MM-x)<.001)
    assert.ok(Math.abs(car.veh.group.position.z/MM-z)<.001)
  }
  engine.setDelay(0)
  const zero=seek(15.9).find(r=>r.target.module==='L01-TL' && r.f.key==='position')
  assert.equal(zero.value,undefined);assert.match(zero.status,/确认/)
  frame([])
  assert.equal(car.veh.group.visible,false)
  assert.ok([...runtimes.values()].every(r=>!r.hasPosition && r.progress===0))
})
