import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const {chromium}=createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT||'playwright')
const folder=resolve('output/读写卡方案'),tmp=resolve('web/.build-tmp/rfid-survey-3d')
await mkdir(tmp,{recursive:true})
const browser=await chromium.launch({channel:'msedge'})
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
const errors=[],requests=[],log=[]
page.setDefaultTimeout(6400)
page.on('pageerror',err=>errors.push(err.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('request',r=>{if(/^(https?|wss?):/.test(r.url()))requests.push(r.url())})
const $=id=>page.locator('#'+id),click=id=>$(id).click(),value=id=>$(id).inputValue(),inner=id=>$(id).innerText()
const shot=async(name,deliver=false)=>{await page.waitForTimeout(185);await page.screenshot({path:resolve(deliver?folder:tmp,name+'.png'),fullPage:true})}
const pass=title=>{log.push(title);console.log('PASS',title)}
const enter=async(id,n)=>{await $(id).fill(String(n));await $(id).press('Enter')}
const download=async()=>{
 const [file]=await Promise.all([page.waitForEvent('download'),click('export')])
 return JSON.parse(await readFile(await file.path(),'utf8'))
}
const drag=async(loc,x,y,dx,dy,mode='left')=>{
 const box=await loc.boundingBox();assert.ok(box)
 const start=[box.x+x*box.width,box.y+y*box.height]
 await page.mouse.move(...start);await page.mouse.down({button:mode})
 await page.mouse.move(start[0]+dx,start[1]+dy,{steps:8});await page.mouse.up({button:mode})
}
const start=async(type,route)=>{
 await click('forward');assert.ok(await $('trackDialog').isVisible())
 await $('type').selectOption(type);if(route)await $('route').selectOption(route)
 await click('confirm');assert.ok(await $('stop').isEnabled());assert.ok(await $('forward').isDisabled());assert.ok(await $('export').isDisabled())
}
const endAuto=async()=>{await page.waitForFunction(()=>document.querySelector('#status').innerText.includes('自动停车'),null,{timeout:15000})}
const reset=async()=>{await click('reset');await click('confirmReset')}
try{
 await page.goto(pathToFileURL(resolve(folder,'RFID巡线建图3D仿真.html')).href)
 await $('editor').waitFor();assert.deepEqual(errors,[])
 assert.deepEqual(await page.locator('aside button').allTextContents(),['前进','停车'])
 assert.ok(await $('map').evaluate(c=>c.width>700&&!!c.getContext('webgl2')))
 assert.equal(await inner('segmentsCount'),'0 段');assert.ok(await $('export').isDisabled())
 await shot('3D巡线建图全线示例',true)
 await click('forward');await click('cancel');assert.ok(await $('stop').isDisabled());assert.equal(await value('segment'),'E01')
 await click('forward');await page.keyboard.press('Escape');assert.ok(await $('stop').isDisabled())
 pass('离线 WebGL 2、双按钮、示例与采集隔离、取消与 Esc')
 const firstImage=await $('map').screenshot();await drag($('map'),.28,.72,38,20);assert.notDeepEqual(firstImage,await $('map').screenshot())
 await drag($('map'),.28,.72,55,0,'right');await click('top');assert.equal(await $('top').getAttribute('aria-pressed'),'true')
 await click('three');await click('zoomIn');await click('zoomOut');await click('fit');await click('showLabels');assert.equal(await page.locator('.pin').count(),0);await click('showLabels')
 pass('三维旋转、平移、缩放、俯视、显示标注')
 await page.locator('[data-gap="E01-2"]').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'prev')
 await enter('prev',400);assert.equal(await value('position'),'580');assert.equal(await value('next'),'380')
 await enter('next',420);assert.equal(await value('position'),'540');assert.equal(await value('prev'),'360')
 await click('undo');assert.equal(await value('position'),'580');await click('redo');assert.equal(await value('position'),'540')
 await enter('position',1900);assert.equal(await value('position'),'540');assert.match(await inner('editMessage'),/超出/)
 await enter('position',186);assert.match(await inner('editMessage'),/重叠/);await click('restorePoint');assert.equal(await value('position'),'510')
 await $('scope').selectOption('all');assert.equal(await value('next'),'250');await $('scope').selectOption('same')
 await click('even');assert.equal(await value('position'),'603');await $('pointSelect').selectOption({label:'Mark M01'});assert.equal(await value('position'),'760')
 await click('undo');assert.equal(await value('position'),'510');await click('locate');await shot('放大点位');await click('fit')
 pass('点击尺寸、前后间距双向调整、撤销重做、等距保持首尾与 Mark、重叠提示、拒绝越界')
 await drag(page.locator('[data-point="E01-2"]'),.5,.5,47,10);assert.ok(+await value('position')>520)
 await click('undo');assert.equal(await value('position'),'510')
 await drag(page.locator('.pin.mark').first(),.5,.5,-40,-6);assert.ok(+await value('position')<750);await click('restorePoint')
 await $('segment').selectOption('E02');assert.equal(await value('prev'),'384');await enter('prev',410);assert.equal(await value('position'),'90');await click('undo');assert.equal(await value('position'),'64')
 await $('pointSelect').selectOption({label:'RFID 2F000203'});await shot('3D弯轨卡距微调',true)
 await drag(page.locator('.pin.active'),.5,.5,35,8);assert.ok(+await value('position')>375);await click('undo');assert.equal(await value('position'),'375')
 await drag(page.locator('.pin.mark').first(),.5,.5,27,9);assert.notEqual(await value('position'),'285');await click('undo')
 await $('segment').selectOption('E01');await $('pointSelect').selectOption({label:'RFID 1F000104'});assert.equal(await value('next'),'384')
 await page.locator('[data-field="next"]').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'next');await enter('next',404);assert.equal(await value('position'),'1430');await click('undo')
 await click('editLength');await enter('length',1100);assert.ok(await $('lengthError').isVisible());await enter('length',2000);assert.match(await inner('editLength'),/2000/);assert.equal(await value('next'),'614');await click('undo')
 pass('直轨、弯轨上真实拖动 RFID 与 Mark、双向跨段间距、长度联动及拒绝截断')
 await start('straight');await page.evaluate(()=>document.querySelector('#stop').click())
 assert.equal(await inner('segmentsCount'),'1 段');assert.equal(await inner('rfidCount'),'0 张');assert.equal(await inner('markCount'),'0 个');assert.equal(await page.locator('#segment option').count(),1)
 const empty=await download();assert.equal(empty.segments[0].points.length,0);assert.equal(empty.segments[0].placementStatus,'review')
 await reset();await start('straight');await page.waitForFunction(()=>document.querySelector('#rfidCount').innerText==='4 张');await click('stop')
 assert.equal(await inner('markCount'),'1 个');assert.equal(await value('segment'),'S01')
 await enter('position',600);await click('editLength');await enter('length',1800)
 await click('forward');assert.equal(await value('type'),'straight');await $('type').selectOption('bend');await $('route').selectOption('left');await click('confirm');await endAuto()
 assert.equal(await inner('rfidCount'),'6 张');assert.equal(await inner('markCount'),'2 个');assert.ok(await $('editLength').isDisabled())
 await $('pointSelect').selectOption({label:'RFID 2F000203'});await enter('prev',185);assert.equal(await value('position'),'383')
 await shot('3D停车生成轨段',true)
 await click('forward');assert.equal(await value('type'),'bend');assert.equal(await value('route'),'left');await $('type').selectOption('rotation');await $('route').selectOption('b-right');await shot('3D前进选轨',true);await click('confirm');await endAuto()
 await shot('3D旋转切轨',true);await click('fit');await shot('实采全线')
 const data=await download();assert.equal(data.simulated,true);assert.equal(data.importable,false);assert.equal(data.version,4);assert.equal(data.segments.length,3)
 const [s,b,r]=data.segments;assert.equal(s.points[1].estimateMm,510);assert.equal(s.points[1].offsetMm,600);assert.equal(s.lengthMm,1800)
 assert.equal(b.points.find(p=>p.label==='2F000203').previousGapMm,185);assert.deepEqual(b.geometry.start,s.geometry.end);assert.deepEqual(r.geometry.start,b.geometry.end)
 assert.equal(r.partId,'track-rotation-right');assert.equal(r.pathId,'b');assert.equal(r.mechanicalFeedback,null);assert.equal(r.stopReason,'段末自动停车')
 assert.ok(!JSON.stringify(data).includes('E01-'));assert.equal(s.stopReason,'手动停车')
 pass('零卡手动停车、再次选轨、段末自动停车、连续建图与草稿原始/修正里程')
 await start('bend','right');await page.waitForFunction(()=>document.querySelector('#rfidCount').innerText!=='0 张');await page.keyboard.press('Escape');assert.match(await inner('note'),/待复核/)
 await reset()
 for(const [type,route] of [['trapezoid','p1'],['trapezoid','p2'],['trapezoid','p3'],['servo','left'],['servo','center'],['servo','right']]){
  await start(type,route);await endAuto();assert.match(await inner('note'),/待核对/);await shot(type+'-'+route)
  const doc=await download(),part=doc.segments.at(-1);assert.equal(part.route,route);assert.equal(part.geometry.instance,null);assert.equal(part.placementStatus,'review')
  if(type==='servo')assert.equal(part.partId,'track-servo-three-way');else assert.equal(part.partId,null)
  await reset()
 }
 pass('固定件提前停车、梯形三位置和伺服三位置、预览不换型')
 for(const width of [320,390,575,760,800,960,1024,1280,1440]){
  await page.setViewportSize({width,height:width<575?844:800});await page.waitForTimeout(130)
  const dims=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,visible:innerWidth,controls:document.querySelector('#editor').scrollWidth,avail:document.querySelector('#editor').clientWidth}))
  assert.ok(dims.scroll<=dims.visible+1,JSON.stringify(dims));assert.ok(dims.controls<=dims.avail+1,JSON.stringify(dims));assert.ok(await $('stop').isVisible())
  if(width===390)await shot('3D手机巡线预览',true)
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
 pass('9 种屏宽、无脚本错误、零网络请求')
 await writeFile(resolve(tmp,'browser-results.json'),JSON.stringify({log,errors,requests},null,2))
} catch(err) {
 console.error('错误',errors,'网络',requests)
 console.error((await page.locator('body').innerText()).slice(0,820));await shot('failed');throw err
} finally{await browser.close()}
