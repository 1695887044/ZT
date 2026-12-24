import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { previewSize } from '../web/previews/rfid-survey-3d/scene.mjs'
import { layout,makeSegment,types,collect,eventPlan,stopSegment,exampleLine,adjust,neighbors,distribute,resizeSegment,sample,isUnsupported,overlap,draft,sorted, isReview } from '../web/previews/rfid-survey-3d/survey.mjs'
import { validateMapMarkers,worldPorts,createTrackInstance } from '../web/src/components/track-models/trackRegistry.js'
import { createMapAttachment } from '../web/src/components/track-models/trackAttachmentPlacement.js'
const catalog=JSON.parse(readFileSync(new URL('../docs/ai-engineering/parts.json',import.meta.url),'utf8')).parts
const size=previewSize()
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const match=(a,b)=>{for(const axis of ['x','y','z'])near(a[axis],b[axis])}
function full(mode,route,id=1){const s=makeSegment(id,mode,route,size);collect(s,eventPlan(s,id),60);assert.ok(stopSegment(s,true));return s}

test('未移动不落空段，移动未读卡仍成段，原始时间与 UID 字段保留',()=>{
 const s=makeSegment(1,'straight','straight',size),plan=eventPlan(s,1)
 collect(s,plan,0);assert.equal(stopSegment(s,false),false)
 collect(s,plan,.15);assert.equal(s.collectedMm,45);assert.equal(s.points.length,0)
 assert.equal(stopSegment(s,false),true);assert.equal(s.lengthMm,45);assert.equal(isReview(s),true)
 assert.equal(draft([s]).segments[0].geometry.instance,null)
 const a=full('straight','straight');assert.equal(a.points.length,10)
 for(const p of a.points){near(p.elapsedS*a.speedMmS,p.estimateMm);if(p.kind==='rfid')assert.match(p.label,/^[A-F0-9]{2}00[A-F0-9]{4}$/)}
 assert.throws(()=>makeSegment(1,'rotation','left',size),/不匹配/)
})
for(const [mode,t] of Object.entries(types))for(const [route] of t.options){
 test('三维路径 · '+mode+' · '+route,()=>{
  const s=full(mode,route),part=layout([s])[0],ref=catalog.find(p=>p.id===s.partId)
  const data=draft([s]);assert.equal(data.importable,false);assert.equal(data.status,'review')
  assert.equal(data.segments[0].counts.rfid+data.segments[0].counts.mark,s.points.length)
  for(const p of s.points){assert.ok(p.offsetMm<=s.lengthMm);assert.equal(isUnsupported(s,p),false);assert.equal(overlap(s,p),false)}
  near(part.path.length,s.lengthMm);match(sample(part,0),part.start.world);match(sample(part,s.lengthMm),part.end.world)
  if(s.moduleId){
   assert.equal(ref.capability,'map');assert.equal(ref.connections.moduleId,s.moduleId)
   const info=ref.connections.installationPaths.find(p=>p.id===s.pathId)
   if(mode!=='straight')near(s.lengthMm,info.lengthMm)
   const runtime=createTrackInstance(part.instance);assert.ok(runtime.group.isGroup&&runtime.group.children.length>0)
   const m={rfid:[],mark:[]};for(const p of s.points)m[p.kind].push({id:p.label,pathId:s.pathId,offset:p.offsetMm,...(p.side?{side:p.side}:{})})
   assert.equal(validateMapMarkers(part.instance,m).error,null)
   const ports=worldPorts(part.instance);match(ports.find(p=>p.id===info.from).world,part.start.world);match(ports.find(p=>p.id===info.to).world,part.end.world)
   if(mode==='rotation'){assert.equal(part.extra.id,s.pathId==='a'?'b':'a');assert.equal(isUnsupported(s,{kind:'rfid',offsetMm:310}),true)}
  }else{
   assert.equal(data.segments[0].geometry.instance,null);assert.equal(data.segments[0].placementStatus,'review')
   if(mode==='servo'){assert.equal(ref.capability,'preview');assert.deepEqual(s.previewSize,{half:480,tailEnd:415})}
   if(mode==='trapezoid')assert.equal(s.partId,null)
  }
 })
}
test('相邻段三维端面、切向与部件库一致，改长保留各点里程',()=>{
 const list=[full('straight','straight'),full('bend','left',2),full('rotation','b-right',3),full('straight','straight',4)]
 const before=layout(list),offsets=list.flatMap(s=>s.points.map(p=>p.offsetMm))
 resizeSegment(list[0],4100);const after=layout(list)
 for(let i=1;i<list.length;i++){
  assert.deepEqual(after[i].start,after[i-1].end)
  near(after[i].start.world.x-before[i].start.world.x,900);near(after[i].start.world.z,before[i].start.world.z)
  const port=worldPorts(after[i].instance).find(p=>p.id===after[i].instance.entryPortId)
  near(port.dir.dirX*after[i-1].end.dir.dirX+port.dir.dirZ*after[i-1].end.dir.dirZ,-1)
 }
 near(after.at(-1).end.dir.dirX,1);near(after.at(-1).end.dir.dirZ,0)
 assert.deepEqual(offsets,list.flatMap(s=>s.points.map(p=>p.offsetMm)))
 assert.throws(()=>resizeSegment(list[1],1200),/不能拉伸/);assert.throws(()=>resizeSegment(list[0],1100),/超出/)
})
test('附件使用项目的腹板和顶槽，弯轨按中心线距离计量',()=>{
 const rfid=createMapAttachment('rfid',{id:'2F000102',side:'right'}),mark=createMapAttachment('mark',{id:'M01'})
 assert.equal(rfid.userData.anchor,'rail-web');assert.equal(mark.userData.anchor,'rail-top');assert.equal(mark.userData.totalLengthMm,61)
 const s=full('bend','left'),part=layout([s])[0],p=s.points[3]
 const a=sample(part,230),b=sample(part,650);assert.ok(Math.hypot(b.x-a.x,b.z-a.z)<420)
 const prev=neighbors(s,p).prev;adjust(s,p,'prev',150);assert.equal(p.offsetMm-prev.offsetMm,150)
})
test('混合间距、跨段相邻、等距排列、重叠与无效位置',()=>{
 const line=exampleLine(),[a,b]=line,first=b.points[0],last=a.points.at(-1)
 assert.equal(neighbors(b,first,false,line).prev.segmentId,a.id)
 adjust(b,first,'prev',410,false,line);assert.equal(first.offsetMm,90);assert.equal(last.offsetMm,1450)
 assert.equal(neighbors(a,last,false,line).next.offsetMm-last.offsetMm,410)
 adjust(a,last,'next',440,false,line);assert.equal(last.offsetMm,1420)
 const card=a.points[1];assert.equal(neighbors(a,card,true).next.kind,'mark');assert.equal(neighbors(a,card).next.kind,'rfid')
 assert.throws(()=>adjust(a,card,'prev',1400),/越过/);assert.throws(()=>adjust(a,card,'position',-1),/非负/)
 assert.throws(()=>adjust(a,card,'position',1999),/超出/);assert.throws(()=>adjust(a,card,'position',NaN),/非负/)
 adjust(a,card,'position',190);assert.equal(overlap(a,card),true)
 const original=a.points.map(p=>p.estimateMm);distribute(a,'rfid')
 assert.deepEqual(sorted(a,'rfid').map(p=>p.offsetMm),[180,593,1007,1420]);assert.equal(sorted(a,'mark')[0].offsetMm,760)
 assert.deepEqual(a.points.map(p=>p.estimateMm),original);assert.throws(()=>distribute(a,'mark'),/至少/)
 const result=draft(line);assert.equal(result.segments[0].points.at(-1).nextGapMm,440);assert.equal(result.segments[1].points[0].previousGapMm,440)
})
test('提前停止保留完整固定件，未确认连接禁止跨段量距',()=>{
 const bend=makeSegment(1,'bend','right',size),plan=eventPlan(bend,1);collect(bend,plan,.8);stopSegment(bend,false)
 const next=full('straight','straight',2),list=[bend,next];near(bend.lengthMm,911.191588);assert.equal(bend.partial,true);near(bend.collectedMm,240)
 assert.equal(neighbors(next,next.points[0],false,list).prev,undefined)
 assert.equal(draft(list).segments[1].placementStatus,'review')
 assert.equal(neighbors(next,next.points[0],false,[full('servo','center'),next]).prev,undefined)
})
