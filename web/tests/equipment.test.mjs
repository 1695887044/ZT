import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { blankDesign, normalizeDocument, readFile, projectFile } from '../src/twin/designDocument.js'
import { openDocument, closeDocument, equipment, snapshot, dirty } from '../src/twin/editorSession.js'
import { sample, newItem } from '../src/equipment/templates.js'
import { readEquipment, deck } from '../src/equipment/model.js'
import { makePayload } from '../src/equipment/runtime.mjs'
import { transferScene } from '../src/equipment/transfer.js'
import { dimensions, reshape } from '../src/equipment/parts.js'

test('设计器方案在项目与编辑会话中往返，旧文档不自动插入演示件',()=>{
  const legacy=blankDesign()
  assert.deepEqual(normalizeDocument(legacy),legacy)
  const document={...legacy,equipment:sample()}
  const record=readFile(JSON.stringify(projectFile({name:'设备',designs:[{name:'双台',document}]})),'rgv-project').designs[0]
  assert.deepEqual(record.document,document)
  openDocument({...record,projectId:'test',version:1,revision:1})
  assert.equal(dirty.value,false)
  equipment.value={...equipment.value,mode:'physics'}
  assert.equal(dirty.value,true)
  assert.equal(snapshot().equipment.mode,'physics')
  closeDocument()
  assert.equal(equipment.value,undefined)
  assert.equal(dirty.value,false)
})
test('相同停车位可用多个对接台，拒绝重复编号、重复占用、失效料位、父级循环和错面',()=>{
  const data=sample()
  assert.deepEqual(readEquipment(data),data)
  const bad=fn=>{ const set=sample(); fn(set.items); assert.throws(()=>readEquipment(set)) }
  bad(rows=>rows.push(rows[0]))
  bad(rows=>rows.push({...newItem('material',2),slot:rows[3].slot}))
  bad(rows=>rows[3].slot='missing')
  bad(rows=>rows[0].model.joints[0].parent='axis2')
  bad(rows=>rows[0].model.installation.width=180)
  bad(rows=>rows[0].model.host='rgv-side-mounted')
  bad(rows=>rows[2].speed=0)
  const { model }=data.items[0], plugin=makePayload(model), plate=deck(model)
  assert.throws(()=>plugin.create({THREE:T,mm:1,plate:{...plate,faceId:'bottom'}}))
  const rig=plugin.create({THREE:T,mm:1,plate})
  rig.pose([999,-99])
  assert.equal(rig.groups.axis1.position.x,350)
  assert.equal(rig.groups.axis2.position.y,0)
  rig.dispose()
  const p=reshape(model.parts[0],{size:[100,35,100],center:[0,23,0]})
  assert.deepEqual(dimensions(p).size,[100,35,100])
  assert.deepEqual(dimensions(p).center,[0,23,0])
})
function setup(mode) {
  const sim=transferScene(mode), node=new T.Group(), grip=new T.Group()
  const item=newItem('material'), id=item.model.id
  node.position.y=260
  grip.position.y=260
  const box=sim.add(item,node,new T.Vector3(100,60,70),new T.Vector3(0,30,0))
  sim.grips.set('tool',grip)
  sim.pick(id,'tool')
  return { sim, box, grip, id }
}
test('规则释放无承接时保留位置，抓取点移动不再带走物料',()=>{
  const { sim,box,grip,id }=setup('rule')
  grip.position.x=200; sim.step(.02)
  assert.throws(()=>sim.release(id),/保持原位/)
  grip.position.y=500; sim.step(.02)
  assert.deepEqual(sim.bottom(box).toArray(),[200,260,0])
  assert.equal(box.held,'')
})
test('动力台锁定目标位，完成后保留同一编号，固定台拒绝输送',()=>{
  const { sim,box,id }=setup('rule'), dock=newItem('dock')
  for (const [key,z] of [['a',0],['b',160]]) {
    const node=new T.Group(); node.position.set(0,260,z)
    sim.slots.set(key,{id:key,node,size:[120,10,110],dock})
  }
  sim.release(id)
  assert.equal(sim.occupant('a'),box)
  assert.throws(()=>sim.convey(id,'b'),/动力台/)
  dock.drive='belt';sim.convey(id,'b')
  assert.equal(sim.occupant('b'),box)
  for (let i=0;i<120;i++) sim.step(1/60)
  assert.equal(box.slot,'b');assert.equal(sim.occupant('a'),undefined)
  assert.equal(sim.occupant('b'),box);assert.equal(sim.boxes.size,1)
})
test('物理抓取约束随动，释放后重力落到台面或地面，原刚体不变',()=>{
  for (const support of [false,true]) {
    const {sim,box,grip,id}=setup('physics'),original=box.body
    if (support) {
      const mesh=new T.Mesh(new T.BoxGeometry(320,20,240));mesh.geometry.computeBoundingBox();mesh.position.y=100
      sim.surface(mesh)
    }
    grip.position.y=380
    for(let i=0;i<30;i++) sim.step(1/60)
    assert.equal(sim.bottom(box).y,380)
    sim.release(id)
    for(let i=0;i<150;i++) sim.step(1/60)
    assert.equal(box.body,original)
    assert.ok(Math.abs(sim.bottom(box).y-(support?110:0))<1)
  }
})
