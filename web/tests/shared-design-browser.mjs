// 仅访问本机静态前端。每个入口使用独立浏览器上下文与模拟接口，所有编辑只留在临时草稿。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { preview } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright')
const dir=process.env.RGV_EVIDENCE_DIR || '.build-tmp/shared-design-browser'
const ports=process.argv.slice(2)
for (const port of ports) assert.match(port,/^d{1,5}$/)
const server=ports.length ? null : await preview({configFile:false,build:{outDir:process.env.RGV_TEST_DIST},preview:{host:'127.0.0.1',port:4288}})
const browser=await chromium.launch({executablePath:process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']})
const fixture=JSON.parse(await readFile('../docs/ai-engineering/examples/two-lines.map.json','utf8'))
const host=fixture.modules.find(m=>m.id==='L01-U1')
for(const [kind,id,offset] of [['qrcode','QR1',150],['mark','M1',400],['photoelectric','PE1',800]]) host.markers[kind].push({id,offset,pathId:'through',label:''})
async function verify(base) {
  const folder=dir+'/'+new URL(base).port
  await mkdir(folder,{recursive:true})
  const context=await browser.newContext({viewport:{width:1536,height:980},serviceWorkers:'block'})
  const page=await context.newPage()
  page.setDefaultTimeout(20000)
  const checks=[],errors=[],writes=[],report={browser:browser.version(),base,checks,errors,writes}
  const check=(ok,msg)=>{assert.ok(ok,msg);checks.push(msg);console.log(new URL(base).port,msg)}
  const el=s=>page.locator(s),click=s=>el(s).click(),button=name=>page.getByRole('button',{name,exact:true}).click()
  const shot=name=>page.screenshot({path:folder+'/'+name+'.png'})
  const nav=async key=>{await page.goto(base+'#/'+key);await el('[data-config="'+key+'"],.studio,.me-svg:visible,.parts-canvas,.demo-stage:visible').first().waitFor()}
  const noDesign=async()=>!(await el('[data-design-marks]:visible,[data-design-signs]:visible,[data-new-sign-template]:visible,[data-new-mark-template]:visible').count())
  const draft=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download'),button('导出草稿')])
    return JSON.parse(await readFile(await d.path(),'utf8')).document
  }
  const mock={'/api/payload-plugins':[],'/api/status':{version:'offline',tcp:{listening:false},uptimeSeconds:5},'/api/collection':{projectId:'legacy',run:1},'/api/devices':[],'/api/plc/config':{config:{sources:[]}},'/api/devices/bindings':[],'/api/connections':[],'/api/assistant/state':{sessions:[],maxSessions:4},'/api/twin/projects':[],'/api/protocols':{profiles:[]}}
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()!=='GET') writes.push(url.pathname)
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:mock[url.pathname]??{}})
    if(url.origin!==new URL(base).origin || req.method()!=='GET')return route.abort()
    return route.continue()
  })
  await context.routeWebSocket('**/*',()=>{})
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  page.on('dialog',dialog=>dialog.accept())
  try {
    await nav('mapeditor')
    report.entry=await el('script[type=module][src]').first().getAttribute('src')
    check((await el('#nav-twin-config .nav-btn').allTextContents()).join(',')==='小车管理,信息牌管理,车身标识','方案配置分组及两个独立管理入口')
    await button('文件与示例');await button('导入 / 导出')
    await el('[aria-label="地图 JSON"]').fill(JSON.stringify(fixture));await button('导入');await button('导入 / 导出');await button('文件与示例')
    await nav('signs');await click('[data-new-sign-template]')
    await click('[data-sign-apply]')
    check((await el('dialog.sd [role=alert]').innerText()).includes('没有控件'),'拒绝新建无控件的空模板')
    const name=el('dialog.sd input[maxlength="48"]')
    await name.fill('共用状态');await click('[data-add-item=field]')
    const id=await el('[data-sign-template]').inputValue()
    await click('[data-sign-apply]');await el('dialog.sd').waitFor({state:'hidden'})
    const select='[data-sign-reference]'
    await nav('mapeditor');await click('[data-show-properties]')
    const rail=el('[data-module-id="L01-U1"] .me-rail-center').first()
    const box=await rail.boundingBox()
    await page.mouse.click(box.x+box.width*.32,box.y+box.height/2)
    await el('[data-sign-reference="module:L01-U1"]').selectOption(id)
    for (const tag of ['0001','M1','PE1','QR1']) await el('[data-marker-id="'+tag+'"] '+select).selectOption(id)
    check(await noDesign() && await el('[data-editor-properties] [data-unlink-sign]').count()>=5,'轨道、RFID、Mark、光电、二维码仅引用同一个模板')
    await nav('equipment');await button('加入方案')
    await el('[data-sign-reference^="equipment:"]').selectOption(id)
    await el('[data-sign-target-key^="equipment:"]').first().waitFor()
    check(await noDesign(),'通用设备引用后直接显示，没有独立设计入口')
    await nav('marks');await click('[data-new-mark-template]');await el('[data-mark-template-name]').fill('车队')
    await click('[data-mark-text]');await el('[data-mark-name]').fill('RGV');await click('[data-mark-apply]')
    await el('[data-edit-mark-template]').waitFor();await shot('marks')
    await nav('vehicles');await el('[data-mark-reference=mainFront]').selectOption({label:'车队'})
    await el('[data-sign-reference="vehicle:RGV-01"]').selectOption(id)
    check(await noDesign() && await el('[data-mark-reference=mainFront]').inputValue()!=='','小车可同时引用信息牌及车身标识')
    await nav('signs');await el('[data-sign-group]').selectOption('marker')
    await el('.batch input[type=checkbox]').check();await el('[data-sign-batch]').selectOption(id);await click('[data-batch-apply]')
    const template=el('[data-edit-sign-template="'+id+'"]')
    const uses=template.locator('..').locator('.count')
    check((await uses.innerText()).startsWith('9 块'),'批量引用补全其他线路附件，跳过已引用对象')
    await el('[data-sign-group]').selectOption('');await template.click();await name.fill('共用状态 V2')
    await click('[data-sign-apply]');await el('dialog.sd').waitFor({state:'hidden'})
    await button('撤销');check(await el('.tag span[title="共用状态"]').count()===9,'撤销一次还原全部引用')
    await button('重做');check(await el('.tag span[title="共用状态 V2"]').count()===9,'重做一次同步地图、小车与设备')
    await shot('signs')
    const saved=await draft()
    check(saved.map.signs.boards.filter(b=>b.templateId===id).length===8 && saved.equipment.signs.templates[0].name==='共用状态 V2' && saved.equipment.signs.sharedTemplates.includes(id) && saved.map.signs.bodyMarks.faces[0].templateId,'导出方案保留车身标识、设备快照和共享引用')
    await nav('equipment');await el('.sign-row .tag span[title="共用状态 V2"]').waitFor()
    await click('.sign-row [data-unlink-sign]');await nav('signs')
    check((await uses.innerText()).startsWith('8 块'),'单独解除设备引用，保留其余八块牌')
    await button('撤销');check((await uses.innerText()).startsWith('9 块'),'跨页撤销可恢复设备引用')
    await nav('simulation');await el('[data-sign-target-key="module:L01-U1"]').waitFor()
    check(await noDesign(),'方案仿真显示轨道牌面，保留只读展示')
    await nav('parts');await el('[data-part-id="attachment-mark"]').click();await el('.parts-canvas').waitFor()
    check(await noDesign(),'单件预览保留，Mark 单件无设计按钮')
    await nav('demo');await el('.demo-stage:visible canvas').first().waitFor()
    check(await noDesign(),'双车演示正常加载，无重复编辑入口')
    check(!errors.length && !writes.length,'无浏览器异常和接口写入')
    report.passed=true
  } catch(error) {
    await shot('error');report.failure=String(error);console.error(await el('body').innerText().then(s=>s.slice(-450)),errors);throw error
  } finally {
    await writeFile(folder+'/browser.json',JSON.stringify(report,null,2));await context.close()
  }
}
try {
  if (server) await verify(server.resolvedUrls.local[0])
  else for(const port of ports) await verify('http://127.0.0.1:'+port+'/')
} finally { await browser.close();await server?.close() }
