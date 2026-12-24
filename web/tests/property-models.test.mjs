import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blankDesign, normalizeDocument, projectFile } from '../src/twin/designDocument.js'
import { bindingKey, motionFields, validateMotion } from '../src/motion/registry.js'
import { keepMapBindings } from '../src/components/map-editor/mapDocumentStore.js'
import { propertyDraft, applyTemplate, propertyTemplate, withPropertyDraft, extendTarget, propertyFields,
  validPropertyValue, propertySigns, PROPERTY_MODULES } from '../src/twin/propertyModels.js'
import { preparePropertySave, syncLegacyDesigns } from '../src/twin/projectProperties.js'
import { evaluate, makeHistory, pointKey } from '../src/motion/timeline.js'
import { createWebVisuExport } from '../src/codesys/exportModel.js'

const car = (n=1,partId='rgv-dual')=>({id:'vehicle:RGV-0'+n,partId,fields:motionFields(partId)})
const target=car(), second=car(2), other=car(3,'rgv-pin-rack')
const [battery,distance,signal]=PROPERTY_MODULES.at(-1).fields
const config=(model=[battery],instance=[distance])=>withPropertyDraft(null,target,{model,instance})
const keys=(config,t)=>propertyFields(config,t.id,t.partId).map(f=>f.key)
const binding={mode:'number',points:{value:{kind:'plc',deviceId:'LOCAL_DEVICE_77',variable:'LOCAL_RAW_WORD'}}}
const bound=()=>({...config(),bindings:{[bindingKey(target,'custom_battery')]:binding}})
const design=(motion)=>({...blankDesign(),motion})
test('同型号与单台独立，升降车的继承字段和行走速度区分',()=>{
  const m=config(), h=propertyDraft(m,car(1,'rgv-suspended'))
  assert.deepEqual(keys(m,target),['custom_battery','custom_distance'])
  assert.deepEqual(keys(m,second),['custom_battery'])
  assert.deepEqual(keys(m,other),[])
  assert.ok(['tag','speed','speedMmPerSec','hoist','currentStation'].every(key=>h.base.some(f=>f.key===key)))
  assert.ok(!motionFields(target.partId).some(f=>f.key==='custom_battery'))
  assert.equal(extendTarget(m,target).fields.find(f=>f.key==='custom_distance').iecType,'LREAL')
})
test('型号模板脱离点位和车号，按基型合并，拒绝同名异义及控制字段',()=>{
  const draft=propertyDraft(bound(),target), file=propertyTemplate(draft,target,'监测版')
  assert.doesNotMatch(JSON.stringify(file),/LOCAL_|vehicle:|bindings/)
  const imported=applyTemplate(propertyDraft(config(),second),second,file)
  assert.deepEqual(imported.instance,[distance])
  assert.throws(()=>applyTemplate(draft,other,file),/不匹配/)
  assert.throws(()=>applyTemplate(draft,target,{...file,fields:[{...battery,type:'DINT'}]}),/冲突/)
  assert.throws(()=>applyTemplate(draft,target,{...file,format:2}),/版本/)
  assert.throws(()=>config([{...signal,key:'TAG'}]),/占用/)
  assert.throws(()=>config([battery],[{...signal,key:'Battery'}]),/重复/)
  assert.throws(()=>config([{...battery,type:'ACTION'}]),/类型/)
  const safe=config([{...signal,write:true,plc:'untrusted'}])
  assert.doesNotMatch(JSON.stringify(safe),/untrusted|write/)
})
test('旧方案保持原结构，方案与项目往返保留定义和独立点位，移除及换型不串用',()=>{
  assert.ok(!normalizeDocument(blankDesign()).motion)
  const doc=design(bound())
  assert.deepEqual(projectFile({name:'测试',designs:[{name:'一',document:doc}]}).designs[0].document.motion,doc.motion)
  const cleaned=keepMapBindings(doc.motion,[],[])
  assert.equal(cleaned.properties.instances.length,0)
  assert.deepEqual(keys(cleaned,second),['custom_battery'])
  assert.deepEqual(cleaned.bindings,{})
  assert.deepEqual(withPropertyDraft(bound(),target,{model:[],instance:[]}).bindings,{})
  assert.throws(()=>validateMotion({...bound(),properties:undefined}),/不匹配/)
  assert.throws(()=>validateMotion({...bound(),bindings:{[bindingKey(target,'custom_battery')]:{...binding,mode:'flag'}}}),/不匹配/)
})
test('自定义值校验类型及范围，字符串读数保留前导零',()=>{
  assert.equal(validPropertyValue(signal,32768),false)
  assert.equal(validPropertyValue(signal,-32768),true)
  assert.equal(validPropertyValue(signal,0.1),false)
  assert.equal(validPropertyValue(battery,Infinity),false)
  assert.throws(()=>config([{...battery,min:20,max:10}]),/范围/)
  const history=makeHistory()
  history.append(pointKey(binding.points.value),1,'0012')
  assert.equal(evaluate({...binding,mode:'text'},history,2).value,'0012')
})
test('项目保存只同步字段定义，新方案自动继承，冲突时拒绝关联更新',()=>{
  const project={revision:5,designs:[{id:'a',document:design(config())},{id:'b',revision:3,name:'乙',document:design(config([battery],[signal]))}]}
  const created=preparePropertySave(project,{document:blankDesign()})
  assert.deepEqual(keys(created.document.motion,target),['custom_battery'])
  const change=preparePropertySave(project,{document:design(config([battery,distance],[]))},'a')
  assert.deepEqual(change.propertyUpdates,[{id:'b',revision:3}])
  assert.equal(change.propertyUpdates[0].revision,3)
  assert.throws(()=>preparePropertySave(project,{document:design(config([signal],[]))},'a'),/乙/)
  project.designs[1].document=design(bound())
  assert.throws(()=>preparePropertySave(project,{document:blankDesign()},'a'),/解绑/)
})
test('旧核心只向用户确认的方案追加版本，遇到冲突停止，新核心不重复写入',async()=>{
  const designs=['a','b','c','d'].map(id=>({id,name:id,revision:3,document:design(config([],[signal]))}))
  const project={revision:8,designs}
  const input=preparePropertySave(project,{document:design(config())},'a')
  const sent=[]
  const save=async (id,body)=>{
    sent.push([id,body.revision,keys(body.document.motion,target)])
    if (id==='c') throw Error('版本冲突')
  }
  assert.match(await syncLegacyDesigns(project,input,save),/另外 1 份已同步.*剩余 2 份.*版本冲突/)
  assert.deepEqual(sent,[['b',3,['custom_battery','custom_signal']],['c',3,['custom_battery','custom_signal']]])
  assert.equal(await syncLegacyDesigns({...project,propertySync:true},input,save),'')
  assert.equal(sent.length,2)
})
test('轨道、负载和自建设备定义隔离，信息牌仿真值可用',()=>{
  const obj={id:'payload:RGV-01',partId:'payload-pallet',fields:motionFields('payload-pallet')}
  const m=withPropertyDraft(config(),obj,{model:[],instance:[{...battery,initial:90}]})
  const [sign]=propertySigns([{key:'mount:1',vehicleId:'RGV-01',payloadId:'pallet',partId:obj.partId}],m)
  assert.equal(sign.initial.custom_battery,90)
  assert.equal(keys(m,{...obj,partId:'payload-three-axis'}).length,0)
  for (const t of [{id:'module:1',partId:'track-lift'},{id:'equipment:2',partId:'equipment-dock-belt'}]) {
    const next=withPropertyDraft(m,t,{model:PROPERTY_MODULES[5].fields,instance:[]})
    assert.equal(keys(validateMotion(next),t).length,4)
  }
})
test('WebVisu 合并信息牌和运行属性，保留属性单位类型，不带现场数据源',()=>{
  const project=JSON.parse(readFileSync(new URL('../../docs/ai-engineering/examples/two-lines.project.json',import.meta.url)))
  const doc=project.designs[0].document
  doc.motion=bound()
  const board=doc.map.signs.boards.find(b=>b.target===target.id)
  const template=doc.map.signs.templates.find(t=>t.id===board.templateId)
  const item=template.items.find(i=>['field','number','bar'].includes(i.type))
  board.bindings=[{id:item.id,source:'custom_battery'}]
  const model=createWebVisuExport({document:doc})
  const matches=model.variables.filter(v=>v.id===target.id+'/custom_battery')
  assert.equal(matches.length,1)
  assert.equal(matches[0].iecType,'REAL')
  assert.equal(matches[0].unit,'%')
  assert.match(matches[0].usedBy,/信息板/)
  assert.doesNotMatch(JSON.stringify(model),/LOCAL_DEVICE_77|LOCAL_RAW_WORD/)
})
