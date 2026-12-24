import test from 'node:test'
import assert from 'node:assert/strict'
import { emptySigns, starterTemplates, copy } from '../src/components/signs/signModel.js'
import { linkTemplate, unlinkBoard, layoutLabels, planSigns, splitPlanSigns } from '../src/components/signs/planSigns.js'
import { assignPoint, resolveLayout } from '../src/components/signs/signBindings.js'
import { readScene, sceneLibrary, saveScene, storageKey } from '../src/components/signs/sceneStorage.js'
import { sceneCatalog } from '../src/components/signs/sceneCatalog.js'
import { emptyMarks, exportMark, referenceMark, saveMarkTemplate, validateMarks } from '../src/components/signs/bodyMarks.js'
import { allSigns, applyPlanSigns, deviceTargets, mapSnapshot, restoreDeviceSigns } from '../src/twin/planSignSession.js'
import { equipment, snapshot, closeDocument, openDocument, dirty } from '../src/twin/editorSession.js'
import { editSigns, editHistory } from '../src/components/map-editor/mapDocumentStore.js'
import { redoMapHistory, undoMapHistory } from '../src/components/map-editor/mapEditorHistory.js'
import { sample, newItem } from '../src/equipment/templates.js'
import { readEquipment } from '../src/equipment/model.js'
import { itemSigns, importItemSigns } from '../src/equipment/signs.js'

const vehicle = {key:'vehicle:RGV-01', moving:true}
const device = {key:'equipment:test'}
const library = () => ({templates:starterTemplates(),boards:[]})
const cars = [{id:'A',kind:'dual'},{id:'B',kind:'single'}]
const text = value => ({id:'word',type:'text',x:1,y:2,w:100,h:60,font:32,color:'#336699',text:value,align:'center',bold:true})
const graphic = value => ({format:'rgv-body-mark-v1',images:[],items:[text(value)]})
function storage() {
  const data = new Map()
  return {getItem:key=>data.get(key) ?? null, setItem:(key,value)=>data.set(key,value)}
}

test('旧地图和设备的同名同号模板与牌面分别保留，已共享模板发生分歧时也不覆盖',()=>{
  const map = linkTemplate(library(),[vehicle],'car')
  const legacy = linkTemplate(library(),[device],'car')
  const merged = planSigns(map,legacy)
  assert.equal(merged.templates.length,6)
  assert.equal(new Set(merged.boards.map(b=>b.id)).size,2)
  assert.notEqual(merged.boards[0].templateId,merged.boards[1].templateId)
  assert.equal(new Set(layoutLabels(merged.templates).values()).size,6)
  const split = splitPlanSigns(merged,map,[device])
  assert.deepEqual(planSigns(split.map,split.equipment),merged)
  const imported = copy(split.equipment)
  imported.templates[0].name='来自旧版'
  const divergent = planSigns(split.map,imported)
  assert.equal(divergent.templates.length,7)
  assert.equal(divergent.templates.find(t=>t.id===divergent.boards[1].templateId).name,'来自旧版')
  assert.equal(legacy.boards[0].templateId,'car')
})

test('批量引用去重并跳过未装载对象，变量按牌面独立绑定，解除只影响本对象',()=>{
  const doc = linkTemplate(library(),[vehicle,device,device,{key:'rack:x',dormant:true}],'car')
  assert.equal(doc.boards.length,2)
  assert.equal(linkTemplate(doc,[device],'car'),doc)
  assert.throws(()=>linkTemplate(doc,[device],'none'),/不存在/)
  const [car,other] = doc.boards, layout=doc.templates[0], field=layout.items[0]
  assignPoint(doc,car,field,{deviceId:'D1',variable:'run'})
  assert.equal(resolveLayout(layout,other).items[0].source,'name')
  assert.ok(!resolveLayout(layout,other).items[0].plc)
  assignPoint(doc,other,field,{deviceId:'D2',variable:'stop'})
  const third=linkTemplate(doc,[{key:'module:m1'}],'car').boards[2]
  assert.equal(resolveLayout(layout,third).items[0].plc.deviceId,'')
  assert.equal(resolveLayout(layout,car).items[0].plc.deviceId,'D1')
  assert.equal(unlinkBoard(doc,vehicle.key,other.id),doc)
  assert.deepEqual(unlinkBoard(doc,device.key,other.id).boards,[car])
})

test('方案跨设备共用模板，保存重读仍同步，撤销重做不替换几何或后加入设备',t=>{
  closeDocument(); t.after(closeDocument)
  equipment.value=sample()
  const row=deviceTargets.value[0]
  const initial=linkTemplate(allSigns.value,[vehicle,row],'car')
  assignPoint(initial,initial.boards[1],initial.templates[0].items[0],{deviceId:'D2',variable:'stop'})
  applyPlanSigns(initial)
  assert.ok(dirty.value)
  assert.deepEqual(equipment.value.signs.sharedTemplates,['car'])
  assert.equal(itemSigns(equipment.value.items[0],equipment.value.signs).boards[0].bindings?.length,0)
  const document=snapshot(); closeDocument()
  assert.ok(openDocument({document,projectId:'local',version:1,revision:1}))
  assert.equal(allSigns.value.templates.length,3)
  assert.equal(allSigns.value.boards[1].bindings[0].plc.deviceId,'D2')
  const update=copy(allSigns.value); update.templates[0].name='共用标牌'
  applyPlanSigns(update)
  assert.equal(equipment.value.signs.templates[0].name,'共用标牌')
  assert.equal(editSigns.value.templates[0].name,'共用标牌')
  const added=newItem('load',2), next=copy(equipment.value)
  next.items.push(added)
  importItemSigns(next,next.items[0],added,itemSigns(next.items[0],next.signs))
  equipment.value=readEquipment(next)
  const items=equipment.value.items
  const step=(fn,entry)=>{
    const result=fn(editHistory.value,mapSnapshot(entry.snapshot.deviceSigns.keys))
    restoreDeviceSigns(result.snapshot.deviceSigns)
    editSigns.value=result.snapshot.signs
    editHistory.value=result.history
    assert.equal(equipment.value.items,items)
    assert.equal(equipment.value.signs.boards.length,2)
    assert.equal(equipment.value.signs.boards.find(b=>b.target.endsWith(added.model.id)).bindings?.length ?? 0,0)
  }
  step(undoMapHistory,editHistory.value.past.at(-1))
  assert.equal(equipment.value.signs.templates[0].name,'小车运行')
  step(redoMapHistory,editHistory.value.future[0])
  assert.equal(equipment.value.signs.templates[0].name,'共用标牌')
  assert.doesNotThrow(snapshot)
  assert.throws(()=>readEquipment({...equipment.value,signs:{...equipment.value.signs,sharedTemplates:['missing']}}),/不存在/)
})

test('场景沿用旧存储键，卸载附件的引用可恢复，异常、并发改动与写入失败不覆盖存档',()=>{
  const store=storage(), part='part.rgv-dual'
  assert.equal(storageKey(part,'marks'),'rgv.bodyMarks.parts.rgv-dual.v1')
  const record=readScene(part,'signs',[],store)
  assert.equal(record.key,'rgv.signs.part.rgv-dual.v1')
  const target={key:'mount:old'}
  const doc=linkTemplate(sceneLibrary(record),[target],'track')
  saveScene(record,doc,store)
  const saved=readScene(part,'signs',[],store)
  assert.ok(saved.targets[0].dormant)
  assert.equal(readScene(part,'signs',[target],store).targets[0],target)
  assert.throws(()=>saveScene(record,emptySigns(),store),/其他页面/)
  assert.throws(()=>saveScene(saved,emptySigns(),{...store,setItem(){throw Error('full')}}),/存储不可用/)
  assert.equal(store.getItem(record.key),saved.raw)
  store.setItem(record.key,'{')
  assert.throws(()=>readScene(part,'signs',[],store))
  assert.equal(store.getItem(record.key),'{')
  assert.deepEqual(readScene('dual','marks',cars,store).doc,emptyMarks())
})

test('演示、工厂及单件目录按实例唯一寻址，附件、天车和两块侧板均可选',t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage()})
  t.after(()=>{if(previous) Object.defineProperty(globalThis,'localStorage',previous); else delete globalThis.localStorage})
  const scenes=sceneCatalog()
  const byId=new Map(scenes.map(s=>[s.id,s.targets()]))
  assert.equal(byId.size,scenes.length)
  for(const [id,targets] of byId) assert.equal(new Set(targets.map(t=>t.key)).size,targets.length,id)
  for(const kind of ['rfid','mark','photoelectric','qrcode']) assert.ok(byId.get('factory').some(t=>t.kind===kind))
  assert.ok(byId.get('factory').some(t=>t.subId==='hoist'))
  assert.ok(byId.get('single').some(t=>t.key.startsWith('work:')))
  assert.equal(byId.get('part.rgv-side-mounted').filter(t=>t.subId==='left').length,2)
})

test('车身模板的修改同步引用面、保留旧独立面，解除与导出不影响其他车',()=>{
  const old=validateMarks({images:[],faces:[{vehicle:'A',face:'mainBack',items:[text('独立')]}]},cars)
  let doc=saveMarkTemplate(old,cars,null,'共用',graphic('初版'))
  const id=doc.templates[0].id
  for(const c of cars) doc=referenceMark(doc,cars,c.id,'mainFront',id)
  doc=saveMarkTemplate(doc,cars,id,'共用',graphic('新版'))
  assert.deepEqual(doc.faces.map(f=>f.items[0].text),['独立','新版','新版'])
  assert.notEqual(doc.faces[1].items,doc.faces[2].items)
  doc=referenceMark(doc,cars,'A','mainFront','')
  assert.equal(exportMark(doc,'B','mainFront').items[0].text,'新版')
  assert.equal(doc.faces.length,2)
  assert.throws(()=>referenceMark(doc,cars,'B','rearFront',id),/安装面/)
  assert.throws(()=>saveMarkTemplate(doc,cars,null,'共用',graphic('重名')),/重复/)
  assert.throws(()=>saveMarkTemplate(doc,cars,id,'空白',{...graphic('缺少图层'),items:[]}),/图层/)
})
