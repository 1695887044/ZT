import test from 'node:test'
import assert from 'node:assert/strict'
import { newLine } from '../src/components/track-models/lineConfig.js'
import { buildPortIndex, parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { makeSegment, eventPlan, collect, stopSegment, exampleLine, draft } from '../src/survey/survey.mjs'
import { destinations, prepareSurvey, reviewSurvey } from '../src/survey/integration.mjs'
import { readSnapshot, recordSegment } from '../src/survey/records.mjs'
import { draftKey, getReadings, passReadings, storeDraft, restoreDraft } from '../src/survey/session.js'
import { resolveRoute } from '../src/platform/navigation.js'
import { normalizeDocument, readDocument } from '../src/twin/designDocument.js'
const ctx=()=>({items:[],lines:[newLine()],projectId:'legacy'})
const full=(serial=1,mode='straight',route='straight')=>{
 const s=makeSegment(serial,mode,route,{half:480,tailEnd:415})
 collect(s,eventPlan(s,serial),60);stopSegment(s,true)
 return s
}
const empty='empty:line-1'
test('巡线与编辑器共用工程路由及编辑会话，示例不能进图',()=>{
 const {page}=resolveRoute('#/survey');assert.equal(page.plan,true);assert.equal(page.workspace.id,'twin')
 assert.equal(resolveRoute('#/rfid').page.workspace.id,'collector')
 assert.throws(()=>reviewSurvey(exampleLine()),/独立轨段/)
 const key=draftKey('p1',{id:'d1',version:1});storeDraft(key,{segments:[full()]})
 assert.equal(restoreDraft(key).segments.length,1)
 for(const k of [draftKey('p2',{id:'d1',version:1}),draftKey('p1',{id:'d2',version:1}),draftKey('p1',{id:'d1',version:2})])assert.equal(restoreDraft(k),undefined)
 storeDraft(key,null);assert.equal(restoreDraft(key),undefined)
})
test('三段、三维安装位姿及微调值通过原生地图和方案回读',()=>{
 const list=[full(),full(2,'bend','left'),full(3,'rotation','b-right')]
 list[0].points[1].offsetMm=633
 const plan=prepareSurvey(list,ctx(),empty)
 assert.deepEqual(plan.items.map(i=>i.moduleId),['straight','curve-left','rotation-right'])
 assert.equal(buildPortIndex(plan.items).links.size,4)
 const map=serializeMap(plan.items,{lines:plan.lines})
 const back=readDocument(normalizeDocument({map,payloads:{},speed:300}))
 const [a,b,c]=back.instances
 assert.equal(a.markers.rfid[1].offset,633);assert.equal(a.markers.rfid[1].anchor,'rail-web');assert.equal(a.markers.rfid[1].side,'right')
 assert.equal(b.markers.mark[0].anchor,'rail-top');assert.equal(c.markers.rfid[0].pathId,'b');assert.equal(c.markers.mark.length,2)
 assert.equal(list[0].points[1].estimateMm,510);assert.equal(draft(list).importable,false)
})
test('保留旧线路，按所选端口接续或明确新建一条独立仿真线',()=>{
 const a=prepareSurvey([full()],ctx(),empty),before=JSON.stringify(a),context={items:a.items,lines:a.lines}
 const b=prepareSurvey([full(2,'bend','right')],context,'port:m1:out')
 assert.equal(buildPortIndex(b.items).links.get('m1:out'),'m2:entry')
 assert.equal(JSON.stringify(a),before);assert.equal(b.items[0],a.items[0]);assert.equal(b.lines,a.lines)
 assert.throws(()=>prepareSurvey([full()],context,'port:m1:out'),/重复/)
 assert.throws(()=>prepareSurvey([full(3)],{items:b.items,lines:b.lines},'port:m1:out'),/请选择/)
 const independent=prepareSurvey([full()],context,'new')
 assert.equal(independent.lines.length,2);assert.equal(independent.lineId,'line-2')
 assert.equal(independent.lines[1].vehicle.partId,'rgv-dual');assert.ok(independent.added[0].z>=1000)
 assert.equal(parseMap(serializeMap(independent.items,{lines:independent.lines})).error,null)
})
test('阻止未确认机构、未采完、伪造型号、超限、重叠与导向区悬空附件，原图不变',()=>{
 const c=ctx(),before=JSON.stringify(c)
 for(const s of [full(1,'servo','left'),full(1,'trapezoid','p2'),{...full(),lengthMm:12},{...full(),partial:true},{...full(),partId:'track-servo-three-way'}]){
  assert.throws(()=>prepareSurvey([s],c,empty))
 }
 const r=full(1,'rotation','a-left');r.points[1].offsetMm=405
 assert.throws(()=>prepareSurvey([r],c,empty),/导向区/)
 const s=full();s.points[1].offsetMm=s.points[0].offsetMm+1
 assert.throws(()=>prepareSurvey([s],c,empty),/重叠/)
 const a=full(),b=full(2);a.points.at(-1).offsetMm=3199;b.points[0].offsetMm=1
 assert.throws(()=>prepareSurvey([a,b],c,empty),/重叠/)
 assert.equal(JSON.stringify(c),before)
})
test('未适配板型、车型关联和错误接入位置不放行',()=>{
 const c=ctx();c.lines=[newLine([],'pin-rack')]
 assert.equal(destinations(c).some(t=>t.key===empty),false)
 assert.throws(()=>prepareSurvey([full()],c,empty),/请选择/)
 const restricted={...ctx(),links:{manyToMany:false,byPlate:{friction:[],'pin-rack':[]}}}
 assert.equal(destinations(restricted).length,0)
 assert.throws(()=>prepareSurvey([full()],restricted,'new'),/请选择/)
})
const reports=()=>readSnapshot({vehicle:'RGV-05',kind:'live',projectId:'legacy',connectionId:3,carId:5,rows:[
 {rfid:'2F000102',mark:0,dist:355,count:1,time:4000,raw:'excluded'},
 {rfid:'2F000103',mark:9,dist:999,count:2,time:4700},
 {rfid:'2F000104',mark:0,dist:600,count:3,time:5200}]})
const settings={mode:'straight',route:'straight',first:1,last:3,speed:300,offset:100,length:620,markMode:'coincident'}
test('复用既有记录，保留 UID、mark、dist 与时间，不自动推断距离单位或触发方式',()=>{
 const src=reports();passReadings('legacy',src);assert.equal(getReadings('other').data,undefined);assert.equal(getReadings('legacy').open,true);assert.equal(getReadings('legacy').open,false)
 const a=recordSegment(src,settings,[])
 assert.deepEqual(a.points.map(p=>p.offsetMm),[100,310,310,460]);assert.equal(a.points[1].report.dist,999);assert.equal(a.points[2].report.mark,9);assert.ok(!('raw' in a.points[0].report))
 assert.equal(draft([a]).vehicle,'RGV-05');assert.equal(prepareSurvey([a],ctx(),empty).items[0].markers.rfid[0].id,'2F000102')
 assert.throws(()=>prepareSurvey([a],{...ctx(),projectId:'different'},empty),/当前编辑项目/)
 assert.equal(recordSegment(src,{...settings,markMode:'raw'},[]).points.length,3)
 assert.throws(()=>recordSegment(src,{...settings,markMode:''},[]),/mark/)
 assert.throws(()=>recordSegment(src,settings,[a]),/重复/)
 assert.throws(()=>recordSegment(src,settings,[full()]),/其他采集来源/)
 assert.throws(()=>recordSegment(src,{...settings,length:250},[]),/超过/)
 for(const args of [{speed:''},{offset:-1},{first:0},{last:99}])assert.throws(()=>recordSegment(src,{...settings,...args},[]))
 src.rows[1].time=3500;assert.throws(()=>recordSegment(src,settings,[]),/顺序异常/)
})
