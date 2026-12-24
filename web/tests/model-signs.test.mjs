import test from 'node:test'
import assert from 'node:assert/strict'
import { signTargets, createBoard, starterTemplates, keepTargets } from '../src/components/signs/signModel.js'
import { loadTargets, retainedMounts, withDormant } from '../src/components/signs/signRegistry.js'
import { frameReadings, markerValues } from '../src/components/signs/modelSigns.js'
import { mountFaces } from '../src/components/track-models/vehicleMounts.js'
import { parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { equipmentTargets, itemSigns, importItemSigns } from '../src/equipment/signs.js'
import { readEquipment } from '../src/equipment/model.js'
import { sample, newItem } from '../src/equipment/templates.js'
import { normalizeDocument } from '../src/twin/designDocument.js'
import example from '../../docs/ai-engineering/examples/two-lines.map.json' with {type:'json'}

function docFor(targets) {
  const doc={templates:starterTemplates(),boards:[]}
  for (const t of targets) doc.boards.push(createBoard(doc,t,'track'))
  return doc
}
test('工位与四类附件独立回读，光电未知、未触发与已触发三态分开',()=>{
  const raw=structuredClone(example), rail=raw.modules.find(m=>m.id==='L01-U1')
  for(const [kind,id,offset] of [['qrcode','QR1',150],['mark','M1',400],['photoelectric','PE1',800]]) rail.markers[kind].push({id,offset,pathId:'through',label:''})
  const {instances,lines}=parseMap(raw)
  const targets=signTargets(instances,[]).filter(t=>t.parent===rail.id || t.station===rail.id)
  assert.equal(targets.length,5)
  const signs=docFor(targets)
  signs.boards[0].mode='hover'
  Object.assign(signs.boards[1],{mode:'near',distanceMm:850})
  const saved=serializeMap(instances,{lines,signs})
  assert.deepEqual(parseMap(saved).signs,signs)
  saved.signs.boards[1].distanceMm=0
  assert.match(parseMap(saved).error,/距离/)
  const sensor=targets.find(t=>t.kind==='photoelectric')
  for(const [value,state] of [[true,'已检测'],[false,'未检测'],[null,'检测未知']]) {
    const frame=frameReadings([{target:{id:sensor.key},f:{key:'detected',driver:'flag'},value}])
    const data=markerValues(sensor,frame.get(sensor.key))
    assert.equal(data.detected,value)
    assert.equal(data.state,state)
  }
})
test('按车、面、型号和机构保存信息板，拒绝伪造的机构、车辆和安装面',()=>{
  const {instances,lines}=parseMap(example)
  const face=mountFaces('rgv-dual')[0]
  const loads=loadTargets('RGV-01',face,'three_axis')
  const signs=docFor(loads)
  assert.equal(signs.boards.length,4)
  const map=serializeMap(instances,{lines,signs})
  const doc=normalizeDocument({map,speed:420,payloads:{selected:{'RGV-01':'three_axis'}}})
  assert.deepEqual(doc.map.signs,signs)
  const replaced=withDormant(loadTargets('RGV-01',face,'pallet'),retainedMounts(signs.boards,lines))
  assert.equal(replaced.filter(t=>t.dormant).length,4)
  for(const [from,to] of [['RGV-01','NO-CAR'],['top','outer'],['three_axis','side-lift'],['"x"','"fake"']]) {
    const bad=structuredClone(map)
    bad.signs.boards[1].target=bad.signs.boards[1].target.replace(from,to)
    assert.match(parseMap(bad).error,/信息牌/)
  }
})
test('设备、物料、运动副、抓取点与料位按 ID 持久化，删除清理，单机复制重建引用',()=>{
  const data=sample(), dock=data.items.find(x=>x.kind==='dock')
  const targets=equipmentTargets(data.items)
  assert.ok(targets.some(t=>t.subId==='grip') && targets.some(t=>t.subId===dock.slots[0].id))
  assert.ok(targets.some(t=>t.subId?.startsWith('axis')))
  data.signs=docFor(targets)
  const read=readEquipment(data)
  assert.deepEqual(read.signs,data.signs)
  const bad=structuredClone(data)
  bad.signs.boards[0].target='equipment:gone'
  assert.throws(()=>readEquipment(bad),/信息牌/)
  const copy=structuredClone(dock)
  copy.model.id=newItem('dock').model.id
  for (const s of copy.slots) s.id=crypto.randomUUID().slice(0,8)
  read.items.push(copy)
  importItemSigns(read,dock,copy,itemSigns(dock,data.signs))
  const restored=readEquipment(read)
  const subset=keepTargets(restored.signs,equipmentTargets([copy]))
  assert.equal(subset.boards.length,equipmentTargets([dock]).length)
})

import { describePlugin,createPluginInstance } from '../src/components/payloads/pluginHost.js'
import { payloadSign,trackValues } from '../src/components/signs/modelSigns.js'
import { createTrackInstance } from '../src/components/track-models/trackRegistry.js'
import { mechanismNode } from '../src/components/signs/modelSigns.js'
test('外接插件可声明子机构并复用只读输入，拒绝重复、未声明字段和越界挂点',()=>{
  const sub={id:'slider',name:'滑台',field:'travel'}
  const plug={apiVersion:1,id:'custom-slider',name:'试验滑台',getDataSchema:()=>[{key:'travel',label:'行程',type:'number'}],
    signMechanisms:[sub],create({THREE}) {
      const group=new THREE.Group(),slider=new THREE.Group()
      group.add(slider)
      return {group,signNodes:{slider},dispose(){},onData(){}}
    }}
  const face=mountFaces('rgv-dual')[0],def=describePlugin(plug)
  const target=loadTargets('RGV-01',face,def.id,def)[1]
  let sample={ready:true,data:{travel:25}}
  const p=createPluginInstance(def,'RGV-01',face,()=>sample,assert.fail)
  p.update(0)
  assert.equal(payloadSign(target,p).values.travel,25)
  assert.equal(payloadSign(target,p).group.parent,p.group)
  const {instances,lines}=parseMap(example),signs=docFor([target])
  assert.deepEqual(parseMap(serializeMap(instances,{lines,signs})).signs,signs)
  sample={ready:false,data:{travel:99}}
  p.update(0)
  assert.equal(payloadSign(target,p).values.travel,undefined)
  p.dispose()
  assert.throws(()=>describePlugin({...plug,signMechanisms:[sub,sub]}),/信息板/)
  assert.throws(()=>describePlugin({...plug,signMechanisms:[{...sub,field:'missing'}]}),/信息板/)
  let error=''
  const bad=describePlugin({...plug,create(c){const m=plug.create(c);m.signNodes.slider.removeFromParent();return m}})
  assert.equal(createPluginInstance(bad,'RGV-01',face,()=>sample,e=>{error=e}),null)
  assert.match(error,/挂点/)
})
test('活动轨子机构按真实行程计算读数，主轨副轨不共用挂点',()=>{
  const item={id:'module-1',moduleId:'dual-transfer',x:0,z:0,rot:0,params:{length:500,pitch:620}}
  const rt=createTrackInstance(item)
  const [a,b]=signTargets([item],[]).filter(t=>t.subId)
  assert.equal(mechanismNode(rt.group,a.subId),rt.mainRail)
  assert.equal(mechanismNode(rt.group,b.subId),rt.auxRail)
  assert.deepEqual(trackValues(a.partId,rt.params,.25),{progress:25,position:155})
  assert.deepEqual(trackValues('track-rotation-left',{},.25),{progress:25,guideA:75,guideB:25})
  assert.deepEqual(trackValues('track-lift',{travel:1000},null),{})
})
