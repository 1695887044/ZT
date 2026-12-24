import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT||'playwright')
const outDir=process.env.RGV_TEST_DIST||'.build-tmp/survey-integration/dist'
const live=process.env.RGV_SURVEY_PORT
const server=live?null:await preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port:0}})
const url=live?'http://127.0.0.1:'+live+'/':server.resolvedUrls.local[0]
const folder=resolve(process.env.RGV_EVIDENCE_DIR||'.build-tmp/survey-integration/screens')
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:'msedge'})
const page=await browser.newPage({viewport:{width:1480,height:950}})
const errors=[],writes=[],report=[]
page.setDefaultTimeout(7500)
page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,400))})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log('ERR',m.text().slice(0,300))}})
const readings=[{rfid:'2F000102',time:1000,mark:0,dist:120},{rfid:'2F000103',time:1800,mark:3,dist:220},{rfid:'2F000104',time:2600,mark:0,dist:220}]
await page.route('**/api/**',route=>{
 const req=route.request(),u=new URL(req.url()),path=u.pathname
 if(req.method()!=='GET')writes.push(path)
 const routes={'/api/payload-plugins':[],'/api/status':{version:'test',tcp:{listening:false},uptimeSeconds:5},
   '/api/collection':{projectId:'legacy',run:'test-run',name:'测试工程'},'/api/devices':[],'/api/plc/config':{config:{sources:[]}},
   '/api/devices/bindings':[],'/api/connections':[],'/api/assistant/state':{sessions:[],maxSessions:4},
   '/api/twin/projects':[],'/api/protocols':{profiles:[]},'/api/rfid':{port:30000,listening:true,links:[{connectionId:9,carId:3,online:true,fresh:true,speed:0,running:false,readRequested:false}],events:u.searchParams.get('after')==='0'?readings.map(({time,...payload},i)=>({kind:'readReport',payload:{...payload,count:i+1},seq:i+1,time,connectionId:9})):[],cursor:3}}
 return route.fulfill({json:routes[path]??{}})
})
await page.context().routeWebSocket('**/ws**',()=>{})
const el=q=>page.locator(q),click=q=>el(q).first().click(),btn=name=>page.getByRole('button',{name,exact:true}).first().click()
const test=(ok,name)=>{assert.ok(ok,name);report.push(name);console.log('PASS',name)}
const shot=async name=>{await page.waitForTimeout(300);await page.screenshot({fullPage:true,path:resolve(folder,name+'.png')})}
const active=q=>el('[data-survey-view] '+q),value=q=>active(q).inputValue()
const route=async key=>{await page.goto(url+'#/'+key)}
const ready=async()=>{await active('#forward').waitFor();await active('[data-survey-apply]').waitFor()}
const frame=async()=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))}
try{

 const input=async(id,n)=>{const field=active(id);await field.fill(String(n));await field.press('Enter')}
 const download=async selector=>{const [file]=await Promise.all([page.waitForEvent('download'),click(selector)]);return JSON.parse(await readFile(await file.path(),'utf8'))}
 const start=async(type,route)=>{
  await click('#forward');await active('#trackDialog').waitFor();await active('#type').selectOption(type)
  if(route)await active('#route').selectOption(route)
  await click('#confirm');assert.ok(await active('#stop').isEnabled())
 }
 const done=()=>active('#status').filter({hasText:'自动停车'}).waitFor({timeout:13000})
 const toMap=async()=>{await click('[data-survey-apply]');await el('[data-survey-target]').waitFor()}
 const confirm=async()=>{await el('[data-confirm-spec]').check();await btn('确认加入')}
 const backOnMap=async()=>{await el('.me-svg').waitFor();await frame()}
 const modules=()=>el('.me-svg [data-module-id]').count()
 await route('mapeditor');await backOnMap();await click('[data-open-survey]');await ready();await shot('工程巡线建图')
 test(await active('[data-survey-apply]').isDisabled()&&await active('aside button').count()===2,'地图入口、双按钮、示例不可加入')
 await click('#forward');await click('#cancel');test(await active('#stop').isDisabled(),'取消保持停车')
 await start('straight');await active('#markCount').filter({hasText:'1 个'}).waitFor();await click('#stop')
 await input('#position',590);await click('#editLength');await input('#length',1680)
 await start('bend','left');await done();await active('#pointSelect').selectOption({label:'RFID 2F000203'});await input('#prev',185)
 test(await value('#position')==='383','前进、手停、再选弯轨、点位微调')
 await shot('工程弯轨间距');await click('[data-return-editor]');await backOnMap();test(await modules()===0,'只返回不改图')
 await click('[data-open-survey]');await ready();test(await value('#position')==='383'&&await value('#segment')==='S02','切回后恢复草稿和所选卡')
 await toMap();await btn('确认加入');test((await el('.survey-view dialog[open] [role=alert]:visible').innerText()).includes('先核对'),'未核对不加入');await btn('取消')
 await toMap();await shot('加入编辑图确认');await confirm();await backOnMap();await shot('加入地图结果')
 test(await modules()===2,'生成两段原生轨道')
 const design=await download('.design-bar .btn-row button:first-child')
 const map=design.document.map
 test(map.version===2&&map.modules[0].params.length===1680&&map.modules[0].markers.rfid[1].offset===590&&map.modules[0].markers.mark.length===1,'导出原生方案保留直轨长度、RFID 与 Mark')
 test(map.modules[1].markers.rfid[2].offset===383&&map.modules[1].moduleId==='curve-left','弯轨附件按沿程修正值回读')
 await click('.me-undo-btn');await frame();test(await modules()===0,'整步撤销');await click('.me-redo-btn');await frame();test(await modules()===2,'重做恢复')
 await click('[data-show-preview]');await el('.demo-preview-title').waitFor();await shot('方案三维预览');test(await el('[data-preview-rfids]').isVisible(),'方案仿真预览识别 RFID')
 await btn('返回地图');await backOnMap();await click('[data-open-survey]');await ready()
 await click('#reset');await click('#confirmReset');await start('trapezoid','p3');await active('#rfidCount').filter({hasText:'1 张'}).waitFor();await click('#stop');await toMap()
 test((await el('.survey-view dialog[open] [role=alert]:visible').innerText()).includes('尚无已确认'),'梯形未确认轨型阻止入图');await btn('取消')
 await click('[data-remove-tail]');await btn('撤回末段');await start('servo','left');await done();await toMap();test((await el('.survey-view dialog[open] [role=alert]:visible').innerText()).includes('尚无已确认'),'伺服单件阻止入图');await btn('取消');await click('#reset');await click('#confirmReset')
 await route('rfid');await el('.rfid .uid').first().waitFor();await click('[data-survey-records]');await ready();await el('[data-record-mode]').waitFor();await shot('采集回报选段')
 test(await el('[data-record-speed]').inputValue()===''&&await el('[data-record-mark]').inputValue()==='','采集回报不默认速度或光电含义')
 await el('[data-record-speed]').fill('300');await el('[data-record-offset]').fill('100');await el('[data-record-length]').fill('800');await el('[data-record-mark]').selectOption('coincident');await el('[data-confirm-reports]').check();await btn('加入巡线草稿')
 test(await active('#forward').isDisabled()&&await active('#rfidCount').innerText()==='3 张'&&await active('#markCount').innerText()==='1 个','既有采集记录只读转入，3 张卡和 1 个 Mark')
 const original=await download('#export');test(original.segments[0].points[1].report.dist===220&&original.segments[0].points[1].offsetMm===340&&original.vehicle==='RGV-03','保留回报原值和实际车号')
 await shot('采集回报复核');await toMap();await el('[data-survey-target]').selectOption('port:m2:exit');await confirm();await backOnMap();test(await modules()===3,'接续已有弯轨出口')
 const appended=(await download('.design-bar .btn-row button:first-child')).document.map
 test(appended.modules[2].markers.rfid[0].id==='2F000102'&&JSON.stringify(appended.modules.slice(0,2))===JSON.stringify(map.modules),'原线路无改动，新增段保留采集 UID')
 await click('.me-undo-btn');await frame();test(await modules()===2,'接续后撤销只移除最后一次加入')
 await click('[data-open-survey]');await ready();await click('#reset');await click('#confirmReset');await page.locator('.theme-btn').click()
 for (const width of [1440,1100,960,860,760,390,320]){
  await page.setViewportSize({width,height:880});await frame();await page.waitForTimeout(180)
  const measure=await active('#editor').evaluate(node=>({w:innerWidth,page:document.documentElement.scrollWidth,controls:node.scrollWidth,avail:node.clientWidth,container:node.getRootNode().host.scrollWidth,outer:node.getRootNode().host.clientWidth}))
  test(measure.page<=width+1&&measure.controls<=measure.avail+2&&measure.container<=measure.outer+2,'自适应 '+JSON.stringify(measure))
  if(width===390)await shot('窄屏工程巡线')
 }
 test(errors.length===0&&writes.length===0,'无运行错误，未发送写操作或设备指令')
 await writeFile(resolve(folder,'results.json'),JSON.stringify({report,errors,writes},null,2))

}catch(e){await shot('failed');console.log('PAGE', (await page.locator('body').innerText()).slice(0,640));throw e}finally{await browser.close();await server?.close()}

