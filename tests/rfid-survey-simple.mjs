import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT||'playwright');
const folder=resolve('output/读写卡方案');
const browser=await chromium.launch({channel:'msedge'});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))requests.push(r.url())});
 await page.goto(pathToFileURL(resolve(folder,'RFID巡线建图简版仿真.html')).href);
 const $=id=>page.locator('#'+id), click=id=>$(id).click();
 const start=async(type,route)=>{await click('forward');assert.ok(await $('trackDialog').isVisible());await $('type').selectOption(type);if(route)await $('route').selectOption(route);await click('confirm');await $('stop').waitFor({state:'visible'});assert.ok(await $('stop').isEnabled())};
 const stop=()=>click('stop');
 assert.equal(await page.locator('aside button').allTextContents().then(a=>a.join(',')),'前进,停车');
 await click('forward');await click('cancel');assert.ok(await $('stop').isDisabled());assert.equal(await $('segmentsCount').innerText(),'0 段');
 await start('straight');await page.evaluate(()=>document.querySelector('#stop').click());assert.equal(await $('segmentsCount').innerText(),'1 段');assert.equal(await $('rfidCount').innerText(),'0 张');assert.equal(await $('markCount').innerText(),'0 个');
 await start('straight');await page.waitForFunction(()=>document.querySelector('#markCount').textContent==='1 个');await stop();
 assert.match(await $('segmentList').innerText(),/S02 · 直轨/);
 assert.equal(await $('rfidCount').innerText(),'2 张');assert.equal(await $('markCount').innerText(),'1 个');
 await $('position').fill('0.72');await click('savePoint');assert.match(await $('estimate').innerText(),/原始估算 0.42.*已手动微调/);
 await $('length').fill('3.20');await click('saveLength');assert.match(await $('editMessage').innerText(),/已更新/);
 const mark=page.locator('[data-track="S02"].mark');const b=await mark.boundingBox();assert.ok(b);
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2-65,b.y+b.height/2,{steps:8});await page.mouse.up();
 assert.match(await $('estimate').innerText(),/原始估算 2.54.*已手动微调/);assert.ok(+await $('position').inputValue()<2.54);
 for(const [type,route] of [['bend','left'],['rotation','a-through'],['trapezoid','p3'],['servo','right']]){
   await start(type,route);await page.waitForFunction(()=>parseInt(document.querySelector('#rfidCount').textContent)>0);await stop();
 }
 await click('forward');await $('type').selectOption('servo');await $('route').selectOption('center');
 await page.screenshot({path:resolve(folder,'简版前进选轨.png'),fullPage:true});await click('cancel');
 await start('bend','right');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('自动停车'),{},{timeout:8000});
 await $('segmentList').getByRole('button',{name:/S02/}).click();await $('pointSelect').selectOption({label:'Mark M00'});
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(folder,'简版停车后建图与微调.png'),fullPage:true});
 const [download]=await Promise.all([page.waitForEvent('download'),click('export')]);const data=JSON.parse(await readFile(await download.path(),'utf8'));
 assert.equal(data.segments.length,7);assert.equal(data.importable,false);assert.equal(data.segments[0].points.length,0);
 const s=data.segments[1];assert.equal(s.length,3.2);assert.equal(s.points[0].estimate,.42);assert.equal(s.points[0].m,.72);
 assert.ok(s.points.some(p=>p.kind==='mark'&&p.changed));assert.equal(data.segments[2].from,s.id);assert.deepEqual(data.segments[2].geometry.start,s.geometry.end);
 assert.equal(data.segments.at(-1).stopReason,'段末自动停车');assert.deepEqual(data.segments.slice(2).map(s=>s.mode),['bend','rotation','trapezoid','servo','bend']);
 for(const width of [320,390,760,1024,1440]){await page.setViewportSize({width,height:740});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横向溢出 '+width)}
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log('PASS 双按钮、取消、零卡停车、三类切轨、自动生成、RFID/Mark 计数、拖动、数值微调、连接、导出、窄屏、零网络请求');
}finally{await browser.close()}
