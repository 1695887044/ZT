// 在 web 目录运行。仅本机前端与模拟接口，Playwright 可由 NODE_PATH 提供。
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright')
const segments = process.argv.includes('--segments')
const transfer = process.argv.includes('--transfer')
const symbols = process.argv.includes('--symbols')
const workspace = process.argv.includes('--workspace')
const review = process.argv.includes('--review')
const dir = resolve('../docs/code-changes/assets/2026-12-23-map-workspace', process.env.RGV_EVIDENCE_DIR || (review ? 'review' : symbols ? 'symbols' : transfer ? 'transfer' : segments ? 'segments' : workspace ? 'editor' : 'fleet'))
await mkdir(dir,{ recursive:true })
const outDir=process.env.RGV_TEST_DIST || process.env.RGV_FLEET_DIST || '.build-tmp/workspace-rework/dist'
const livePort=Number(process.env.RGV_TEST_LIVE_PORT)
const server=livePort ? null : await preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port:symbols ? 4252 : transfer ? 4251 : 4247,strictPort:false}})
const browser = await chromium.launch({ executablePath:process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] })
const context = await browser.newContext({viewport:{width:1500,height:1000},hasTouch:review})
const page = await context.newPage()
page.setDefaultTimeout(15000)
const checks=[], errors=[], writes=[]
const report={checks,errors,writes}
const check=(condition,text)=>{assert.ok(condition,text);checks.push(text);console.log(text)}
const el=selector=>page.locator(selector)
const click=selector=>el(selector).click()
const button=name=>page.getByRole('button',{name,exact:true}).click()
const shot=name=>page.screenshot({path:dir+'/'+name+'.png'})
const ids=el('input[data-vehicle-id]')
const list=async ()=>(await el('.plan-config .record strong').allTextContents()).join('、')
const choose=async id=>el('[aria-label="管理线路"]').selectOption(id)
const edit=()=>click('[data-edit-vehicles]')
const add=()=>click('[data-add-vehicle]')
const save=()=>click('[data-save-vehicles]')
const undo=()=>button('撤销')
const redo=()=>button('重做')
const appErrors=err=>{errors.push(String(err));console.error(err)}
page.on('pageerror',appErrors)
if (segments || transfer || symbols) {
  // 这些用例在同一临时页面连续导入多组独立底图。
  page.on('dialog', d => d.type() === 'confirm' && d.message().includes('「导入地图 JSON」会替换当前地图')
    ? d.accept() : d.dismiss())
}
page.on('console',msg=>{if(msg.type()==='error')appErrors(msg.text())})
await page.context().route('**/api/**',route=>{
  const req=route.request(), path=new URL(req.url()).pathname
  if(req.method()!=='GET') writes.push(path)
  const data={'/api/payload-plugins':[],'/api/status':{version:'offline',tcp:{listening:false},uptimeSeconds:5},
    '/api/collection':{projectId:'legacy',run:1},'/api/devices':[],'/api/plc/config':{config:{sources:[]}},
    '/api/devices/bindings':[],'/api/connections':[],'/api/assistant/state':{sessions:[],maxSessions:4},
    '/api/twin/projects':[],'/api/protocols':{profiles:[]}}
  return route.fulfill({json:data[path]??{}})
})
await page.context().routeWebSocket('**/ws**',()=>{})
try {
  await page.goto((livePort ? 'http://127.0.0.1:'+livePort+'/' : server.resolvedUrls.local[0])+'#/mapeditor')
  await el('.me-svg').waitFor()
  if (review) {
    const { checkReview } = await import('./map-editor-review-checks.mjs')
    await checkReview({page, el, click, button, check, shot})
  } else if (symbols) {
    const { checkSymbols } = await import('./map-symbol-checks.mjs')
    await checkSymbols({page, el, click, button, check, shot})
  } else if (transfer) {
    const { checkTransfer } = await import('./map-transfer-checks.mjs')
    await checkTransfer({page, el, click, button, check, shot})
  } else if (segments) {
    const { checkSegments } = await import('./map-segment-checks.mjs')
    await checkSegments({page, el, click, button, check, shot})
  } else if (workspace) {
    const { checkWorkspace } = await import('./map-workspace-checks.mjs')
    await checkWorkspace({page, el, click, button, check, shot, report})
  } else {
  await click('[data-open-cad]')
  await el('.cad input[type=file]').setInputFiles(resolve('../docs/examples/rgv-cad-v1/DEMO-02_R01.dxf'))
  await click('[data-cad-apply]')
  await button('小车管理')
  await el('[data-add-vehicle]').waitFor()
  check(await list()==='RGV-01' && await el('[aria-label="管理线路"] option').count()===2,'旧双线样图保留每线原车')
  await add()
  check(await ids.nth(1).inputValue()==='RGV-03','自动车号跳过另一条线')
  for (const id of ['','RGV-01',' RGV-02 ']) {
    await ids.nth(1).fill(id)
    check(await el('[data-save-vehicles]').isDisabled() && await el('.plan-config dialog [role=alert]').isVisible(),'阻止空号或重复车号「'+id+'」')
  }
  await ids.nth(1).fill('RGV-03')
  await shot('vehicles')
  await save()
  check(await list()==='RGV-01、RGV-03','L01 追加小车')
  await choose('L02'); await add(); await save()
  check(await list()==='RGV-02、RGV-04','L02 独立追加小车')
  await choose('L01'); await edit(); await ids.nth(1).fill('RGV-X'); await save()
  check(await list()==='RGV-01、RGV-X','修改第二辆车的编号')
  await edit(); await el('[data-remove-vehicle]').first().click(); await save()
  check(await list()==='RGV-X','删除首车，保留第二辆车')
  await undo(); check(await list()==='RGV-01、RGV-X','撤销删车')
  await redo(); check(await list()==='RGV-X','重做删车')
  await undo(); await undo(); check(await list()==='RGV-01、RGV-03','撤销改号')
  await button('地图编辑'); await click('[data-show-properties]')
  // SVG 水平中心线的包围框高度为零，点击轨身上避开工位和接缝的点。
  const rail=async id=>{
    const box=await el('[data-module-id="'+id+'"] .me-rail-center').first().boundingBox()
    await page.mouse.click(box.x+0.32*box.width,box.y+box.height/2)
    await el('[data-module-id="'+id+'"].selected').waitFor({state:'attached'})
  }
  const changeTag=async (id,next)=>{
    const field=el('[data-marker-id="'+id+'"] input').first()
    await field.fill(next); await field.blur()
  }
  await rail('L01-U1'); await changeTag('0001','2C00010D')
  await rail('L01-D1'); await changeTag('0002','2C00010D')
  check(await el('[data-marker-id="0002"] input').first().inputValue()==='0002' && /重复/.test(await el('.marker-error').innerText()),'同线跨段改成重复卡号被拒绝，恢复原值')
  await rail('L01-U2'); await click('[data-rfid-batch-toggle]')
  await el('[aria-label="RFID 批量内容"]').fill('NEW,2C00010D'); await click('[data-rfid-preview]')
  check(await el('[data-rfid-commit]').isDisabled() && /2C00010D.*重复/.test(await el('.rfid-import .marker-error').innerText()),'批量导入预览发现同线另一轨段重号，整批不可提交')
  await shot('duplicate')
  await click('[data-add-marker="rfid"]')
  await el('[data-install-id]').fill('2C00010D')
  check(await el('[data-install-confirm]').isDisabled() && /2C00010D.*重复/.test(await el('dialog [role=alert]').innerText()),'3D 安装草稿阻止同线重复 RFID')
  await el('dialog').getByRole('button',{name:'取消',exact:true}).click()
  await el('[aria-label="切换编辑线路"]').selectOption('L02'); await rail('L02-U1'); await changeTag('0003','2C00010D')
  check(await el('[data-marker-id="2C00010D"]').count()===1,'第二条线接受相同卡号')
  await button('文件与示例'); await button('导入 / 导出')
  const map=JSON.parse(await el('[aria-label="地图 JSON"]').inputValue())
  assert.deepEqual(map.lines.map(l=>l.vehicles.map(c=>c.id)),[['RGV-01','RGV-03'],['RGV-02','RGV-04']])
  assert.deepEqual(map.modules.filter(m=>m.markers?.rfid.some(r=>r.id==='2C00010D')).map(m=>m.lineId),['L01','L02'])
  check(map.signs.boards.some(b=>b.target==='vehicle:RGV-01'),'导出两线四车和两张同号卡，撤销后原车信息牌保留')
  await button('文件与示例'); await button('小车管理'); await page.setViewportSize({width:760,height:900}); await edit()
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'窄屏线路设置无页面横向溢出')
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
  report.passed=true
} catch(error) {
  report.failed=String(error);console.error(error);process.exitCode=1
  await page.screenshot({path:resolve(dir,'error.png')}).catch(()=>{})
} finally {
  await writeFile(dir+'/browser.json',JSON.stringify(report,null,2))
  await browser.close();await server?.close()
}
