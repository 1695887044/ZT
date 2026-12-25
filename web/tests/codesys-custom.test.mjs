import test from 'node:test'
import assert from 'node:assert/strict'
import { customDesign } from './custom-webvisu-fixture.mjs'
import { collectOfflinePlugins } from '../src/codesys/offlinePlugins.js'
import { runInNewContext } from 'node:vm'
import { createWebVisuExport, createGearLineExport } from '../src/codesys/exportModel.js'
import { routeInputs, transferAt, transferPoint } from '../src/codesys/routeInputs.js'
import { controlXml, variableCsv, packageEntries, controlName } from '../src/codesys/package.js'
import { projectFile, normalizeDocument } from '../src/twin/designDocument.js'
import { applyTemplate, propertyDraft, withPropertyDraft } from '../src/twin/propertyModels.js'

test('地图模块跨线路混排时，按本线找切轨并导出停车点、工位里程和确切回调变量',()=>{
  const {document}=customDesign()
  const modules=document.map.modules
  modules.unshift(...modules.splice(-2))
  const m=createWebVisuExport({document})
  const [loop,shuttle]=m.scene.routes
  assert.deepEqual(loop.transfers.map(t=>[t.id,t.routePositionMm]),[['L01-TR',6300],['L01-TL',12900]])
  assert.deepEqual(loop.stations.map(t=>[t.id,t.routePositionMm]),[['P',1200],['A',7800]])
  assert.equal(shuttle.transfers.length,0)
  assert.equal(transferAt(loop,6299),undefined)
  assert.equal(transferAt(shuttle,6300),undefined)
  const instructions=packageEntries(m,'RgvWebVisuRuntime').find(e=>e.name.endsWith('安装说明.md')).data
  assert.match(instructions,/L01-TR.*6300 mm.*module_L01_TR_animationProgress/)
  assert.match(instructions,/工位 A.*7800 mm/)
  const gear=createGearLineExport().scene.routes[0]
  assert.equal(gear.stations.length,10)
  assert.equal(gear.stations[0].routePositionMm,20)
  assert.equal(gear.stations.at(-1).routePositionMm,7040)
})

test('反向横移从 1 到 0，边界停车保留高度，离桥后不再跟随',()=>{
  const inputs=routeInputs({line:{id:'L03'},items:[{id:'T'}],route:{length:2000,jumps:[
    {s:2000,instanceIndex:0,bridge:{from:1,to:0},x:100,y:50,z:270,to:{x:100,y:50,z:20}}
  ]}})
  const t=transferAt(inputs,0)
  assert.deepEqual(transferPoint(t,1),t.from)
  assert.deepEqual(transferPoint(t,0.5),{x:100,y:50,z:145})
  assert.deepEqual(transferPoint(t,0),t.to)
  assert.equal(transferAt(inputs,1),undefined)
})

test('型号只交付定义和网格，地图保存回读后按实例映射，复用同一轨道装配',()=>{
  const {document,file}=customDesign()
  assert.doesNotMatch(JSON.stringify(file),/vehicle:|deviceId|bindings|RGV-01/)
  const project=projectFile({name:'样例',designs:[{name:'自定义',document}]})
  const m=createWebVisuExport(project.designs[0])
  assert.equal(m.scene.models.length,2)
  assert.equal(m.scene.visuals.length,3)
  assert.equal(m.scene.visuals[1].index,m.scene.visuals[2].index)
  assert.equal(m.scene.models[0].parts[1].vertices,file.visual.model.parts[1].vertices)
  assert.deepEqual(m.scene.visuals[0].axes,{axis1:'joint_axis1'})
  const field=key=>m.variables.find(v=>v.id.endsWith(key))
  assert.equal(field('/custom_batch').iecType,'DINT')
  assert.equal(field('/deviceState').scope,'通用属性')
  assert.equal(field('/custom_batch').scope,'非标定制属性')
  assert.equal(field('/custom_heat').min,-25)
  assert.equal(field('/custom_heat').max,125)
  assert.equal(field('/custom_heat').initial,23)
  assert.equal(field('/custom_wear').scope,'型号属性')
  assert.equal(field('/custom_barcode').iecType,'STRING')
  assert.match(field('/custom_barcode').id,/^mount:/)
  assert.match(field('/custom_barcode').usedBy,/信息板/)
  assert.equal(m.variables.filter(v=>v.id.endsWith('/custom_wear')).length,3)
  assert.equal(new Set(m.variables.map(v=>v.variableName.toLowerCase())).size,m.variables.length)
  assert.equal(m.warnings.length,0)
  assert.match(variableCsv(m),/非标定制属性/)
  assert.match(controlXml(m),/set_vehicle_RGV_01_custom_batch/)
  assert.ok(m.scene.boardReferences.some(b=>b.variableId.endsWith('custom_barcode')))
  assert.deepEqual(m.scene,createWebVisuExport({document:normalizeDocument(document)}).scene)
  assert.notEqual(m.controlVersion,createWebVisuExport({document}).controlVersion)
})

test('拒绝串用车型、无效轴、损坏网格、丢失负载及删除仍在使用的字段',()=>{
  const {document,vehicle,file}=customDesign()
  const apply=f=>applyTemplate(propertyDraft(null,vehicle),vehicle,f)
  assert.throws(()=>apply({...file,partId:'track-straight'}),/不匹配/)
  const bad=structuredClone(file)
  bad.visual.axes.axis1='clamp'
  assert.throws(()=>apply(bad),/数值属性/)
  bad.visual.model.parts[0].vertices='AAAA'
  assert.throws(()=>apply(bad))
  const missing=structuredClone(document)
  missing.payloads.selected['RGV-01']='unknown-unit'
  assert.throws(()=>createWebVisuExport({document:missing}),/缺少负载/)
  const draft=propertyDraft(document.motion,vehicle)
  draft.instance=draft.instance.filter(f=>f.key!=='batch')
  document.motion=withPropertyDraft(document.motion,vehicle,draft)
  assert.throws(()=>createWebVisuExport({document}),/已删除属性/)
})

test('外部插件按声明生成属性并单独携带脚本，场景 JSON 无脚本，缺失时停止打包',()=>{
  const {document}=customDesign()
  const def={id:'custom-arm',anchor:'payloadMount',name:'定制机械手',hostIds:['rgv-dual'],
    fields:[{key:'job',label:'作业',type:'string'},{key:'ready',label:'就绪',type:'boolean'}],script:'/* EXTERNAL_ARM */'}
  document.payloads.selected['RGV-01']=def.id
  const m=createWebVisuExport({document,plugins:[def]})
  assert.equal(m.variables.find(v=>v.id.endsWith('/job')).iecType,'STRING')
  assert.equal(m.variables.find(v=>v.id.endsWith('/ready')).iecType,'BOOL')
  assert.doesNotMatch(JSON.stringify(m),/EXTERNAL_ARM/)
  assert.throws(()=>packageEntries(m,'RgvWebVisuRuntime'),/缺少匹配/)
  assert.match(packageEntries(m,'RgvWebVisuRuntime',[def]).find(e=>e.name.endsWith('/ViewerRuntime.js')).data,/EXTERNAL_ARM/)
  assert.throws(()=>createWebVisuExport({document,plugins:[{...def,hostIds:['rgv-pin-rack']}]}),/安装面/)
})
test('同一设备装在两台车上，装配只保存一次，关节、条码和信息牌分别绑定',()=>{
  const {document,load}=customDesign()
  const line=document.map.lines[0]
  line.vehicles=[line.vehicle,{...line.vehicle,id:'RGV-03'}]
  delete line.vehicle
  document.payloads.selected['RGV-03']=load.model.id
  const m=createWebVisuExport({document})
  assert.equal(m.scene.payloads.defs.length,1)
  assert.equal(m.scene.equipment.length,0)
  const refs=m.scene.boardReferences.filter(r=>r.variableId.endsWith('/custom_barcode'))
  assert.equal(refs.length,2)
  assert.equal(new Set(refs.map(r=>r.boardId)).size,2)
  for (const car of ['RGV-01','RGV-03']) {
    const root='mount:'+JSON.stringify([car,'rgv-dual','deck','top',load.model.id])
    assert.ok(refs.some(r=>r.target===root && r.variableId===root+'/custom_barcode'))
    assert.ok(m.variables.some(v=>v.id===root+'/axis2' && v.max===60))
  }
})

test('齿轮线保留当前负载、牌面样式和变量槽，未编辑对象保留标准牌，缺失负载拒绝打包',()=>{
  const {document}=customDesign()
  const template=document.map.signs.templates.find(t=>t.id==='test-custom_batch')
  const board=document.map.signs.boards.find(b=>b.id==='read-batch')
  const signs={templates:[template],boards:[{...board,seconds:16,mode:'timed',bindings:[
    {id:'read',plc:{deviceId:'PRIVATE_DEVICE',variable:'PRIVATE_TAG'}}
  ]}]}
  const m=createGearLineExport({selected:{'RGV-01':'xyz-stage'},signs,motion:document.motion,equipment:document.equipment})
  assert.doesNotMatch(JSON.stringify(m),/PRIVATE_DEVICE|PRIVATE_TAG|load-0123456789ab/)
  assert.ok(!m.variables.some(v=>v.id.endsWith('/custom_batch')))
  assert.equal(m.scene.payloads.mounts[0].payloadId,'xyz-stage')
  assert.ok(m.variables.some(v=>v.id.endsWith('/axisX')))
  assert.equal(m.scene.boards.length,23)
  assert.equal(m.scene.boards.find(b=>b.id==='read-batch').seconds,16)
  assert.ok(m.scene.boardReferences.find(b=>b.boardId==='read-batch').variableId.startsWith('vehicle:RGV-01/slot_'))
  assert.equal(m.scene.visuals.length,0)
  assert.throws(()=>createGearLineExport({selected:{'RGV-02':'missing'}}),/缺少负载/)
  assert.throws(()=>createGearLineExport({selected:{'RGV-01':'load-0123456789ab'},equipment:document.equipment}),/安装面/)
  const base=createGearLineExport()
  assert.equal(base.variables.length,87)
  assert.deepEqual(base.scene.gearLine.transfers.map(r=>r.routePositionMm),[7475,15185])
})

test('离线控件名称在 XML、入口、安装脚本、说明中一致，路线缺失给出明确提示',()=>{
  const {document}=customDesign()
  document.map.modules.find(m=>m.id==='L02-U1').x+=100
  const m=createWebVisuExport({document})
  const entries=packageEntries(m,'RgvWebVisuRuntime')
  const name=controlName(m)
  for (const file of ['ElementDescription.html5control.xml','ElementWrapper.js','安装控件.py','安装说明.md'])
    assert.ok(entries.find(e=>e.name.endsWith(file)).data.includes(name),file)
  assert.ok(m.warnings.some(w=>w.includes('L02')))
  assert.ok(entries.find(e=>e.name.endsWith('/安装说明.md')).data.includes(m.warnings[0]))
  assert.throws(()=>controlName({controlVersion:'1.2.3.65536'}),/版本/)
})

test('只从平台已启用版本收集独立插件，校验登记声明，并在离线脚本中注册一次',async()=>{
  const {document}=customDesign()
  const entry={id:'mini-arm',file:'mini-arm.payload.js',version:'1.0-TEST',name:'机械臂',anchor:'payloadMount',hostIds:['rgv-dual']}
  const source="export const dim=23; export default {apiVersion:1,id:'mini-arm',name:'机械臂',getDataSchema(){return [{key:'reach',type:'number',label:'前伸'}]},create(){return dim}}"
  const base='/api/payload-plugins'
  const request=async url=>url===base?Response.json([entry]):new Response(source)
  const load=async url=>{
    assert.equal(url,base+'/mini-arm.payload.js?v=1.0-TEST')
    return import('data:text/javascript,'+encodeURIComponent(source))
  }
  assert.deepEqual(await collectOfflinePlugins(document,()=>{throw Error('不应请求目录')}),[])
  document.payloads.selected['RGV-01']=entry.id
  const plugins=await collectOfflinePlugins(document,request,load)
  const model=createWebVisuExport({document,plugins})
  const run=packageEntries(model,'window.RgvWebVisuRuntime={}',plugins).find(e=>e.name.endsWith('ViewerRuntime.js')).data
  const window={}
  runInNewContext(run,{window})
  assert.equal(window.RgvExportPlugins.length,1)
  assert.equal(window.RgvExportPlugins[0].create(),23)
  assert.ok(model.variables.some(v=>v.id.endsWith('/reach')&&v.iecType==='LREAL'))
  await assert.rejects(collectOfflinePlugins(document,async()=>Response.json([]),load),/安装并启用/)
  await assert.rejects(collectOfflinePlugins(document,async u=>u===base?request(u):new Response('',{status:404}),load),/版本已变更/)
  await assert.rejects(collectOfflinePlugins(document,async u=>u===base?request(u):new Response("import './other.js';"+source),load),/无外部依赖/)
  await assert.rejects(collectOfflinePlugins(document,request,async()=>({default:{...(await load(base+'/mini-arm.payload.js?v=1.0-TEST')).default,name:'错误'}})),/登记/)
})
