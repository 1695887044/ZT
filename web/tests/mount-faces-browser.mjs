// 在 web 目录运行。使用隔离构建、Playwright、Edge 和本机空数据，所有 API 由测试拦截。
import { createRequire } from 'node:module'
import { preview } from 'vite'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')
const panel = process.argv.includes('--panel')
const task = panel ? 'unified-mounts' : 'mount-faces'
const assets = resolve('../docs/code-changes/assets/2026-12-23-' + task)
const dir = resolve(process.env.RGV_EVIDENCE_DIR || assets)
await mkdir(dir,{ recursive:true })
const offline = pathToFileURL(assets + (panel ? '/五款小车安装板与负载.html' : '/双侧安装板RGV.html')).href
const server = await preview({ configFile:false, build:{ outDir: process.env.RGV_TEST_DIST || '.build-tmp/'+task+'/dist' },preview:{ host:'127.0.0.1', port: 4198 } })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({executablePath: process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']})
const page = await browser.newPage({viewport:{width:1500,height:1020}})
page.setDefaultTimeout(60000)
const checks = [], errors = [], writes = []
page.on('pageerror', err => errors.push(err.message))
page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()) })
const check = (what, ok) => {assert.ok(ok,what); checks.push(what); console.log(what)}
const plugin = 'side-lift.payload.js'
await page.route('**/api/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname
  if(request.method() !== 'GET') writes.push(path)
  if(path==='/api/payload-plugins/broken.payload.js') return route.fulfill({contentType:'text/javascript',body:
    'export default {apiVersion:1,id:"broken",name:"坏插件",getDataSchema:()=>[],create(){throw Error("创建失败")}}'})
  if(path.startsWith('/api/payload-plugins/')) return route.fulfill({contentType:'text/javascript',body:await readFile('../deploy/payloads/'+path.split('/').pop())})
  const data = { '/api/payload-plugins':[plugin,'xyz-stage.payload.js'].map(file=>({file,version:'test'})),
    '/api/status':{version:'offline',tcp:{listening:false},uptimeSeconds:5}, '/api/collection':{projectId:'legacy',run:1},
    '/api/devices':[], '/api/plc/config':{config:{sources:[]}}, '/api/devices/bindings':[], '/api/connections':[],
    '/api/assistant/state':{sessions:[],maxSessions:4}, '/api/twin/projects':[], '/api/protocols':{profiles:[]} }
  if (panel) {
    const fields=['axisX','axisY','axisZ'].map(name=>({name}))
    data['/api/payload-plugins'].push({file:'broken.payload.js',version:'test'})
    data['/api/devices']=[{key:'demo-01',protocolId:'test'}]
    data['/api/protocols']={profiles:[{id:'test',templates:[{id:'position',direction:'TX',fields}]}]}
    data['/api/plc/config']={config:{sources:[{id:'test01',variables:fields}]}}
  }
  return route.fulfill({json:data[path]??{}})
})
await page.routeWebSocket('**/ws**', () => {})
const info = () => page.evaluate(()=>window.__partsLibraryApp.info())
const faces = async () => (await info()).status.faces
const ready = () => page.waitForFunction(()=>window.__partsLibraryApp?.info().frames && document.querySelectorAll('[data-plate]').length === 2)
const act = id => page.click('[data-action="'+id+'"]')
const select = id => page.click('[data-plate="side-'+id+'"]')
const load = id => page.selectOption('[aria-label="当前安装面负载"]', id)
const shot = async name => { await page.waitForTimeout(250); await page.screenshot({path:dir+'/'+name+'.png',fullPage:true}) }
const settle = () => page.waitForFunction(()=>!window.__partsLibraryApp.info().moving)
const set = async (height, reach) => {
  await page.click('[data-side-binding]')
  await page.fill('[aria-label="height"]',String(height))
  await page.fill('[aria-label="leftReach"]',String(reach))
  await page.click('.payload-dialog button[type=submit]')
}
const legacyKey = 'rgv.payloads.v1.parts.rgv-side-mounted'
const key = legacyKey.replace('v1','v2')
const view = base+'?part=rgv-side-mounted#/parts'
try {
  await page.goto(view); await ready()
  check('双面初始装载',(await faces()).every(f=>f.mounted))
  check('WebGL 有效画面',await page.evaluate(()=>window.__partsLibraryApp.sample().stddev>2))
  await shot('library')
  await page.locator('.face-tag').nth(1).click()
  check('画布标注选择 B 侧',(await info()).status.selected===1)
  await page.locator('.face-tag').first().click()
  check('画布标注选择 A 侧',(await info()).status.selected===0)
  await set(185,70); await select('b'); await set(815,0); await settle()
  let [a,b] = await faces()
  check('两面分别设定高度和左爪',a.lift.height===185 && b.lift.height===815 && a.lift.left===70 && b.lift.left===0)
  await shot('offset')
  await act('side-tool'); const before=await info(); await act('side-up');await settle()
  const after=await info()
  check('B 面末端跟随',after.cameraPosition[0]<0 && Math.abs(after.cameraTarget[1]-before.cameraTarget[1]-185/180)<.001)
  await select('a');check('A 面末端反向观察',(await info()).cameraPosition[0]>0)
  await load('none'); await act('side-mount'); await shot('empty')
  check('卸下 A 后仅 B 保持高位',!(await faces())[0].mounted && (await faces())[1].lift.height===1000 && !await page.locator('[data-action=side-up]').count())
  await page.reload();await ready();await settle()
  check('重开后 A 空闲、B 恢复独立保存值',!(await faces())[0].mounted && (await faces())[1].lift.height===815)
  await load('side-lift');await settle()
  check('A 重装后绑定保留',(await faces())[0].lift.height===185)
  await load('none');await select('b');await load('none');await page.reload();await ready()
  check('两面可同时留空并保存', (await faces()).every(f=>!f.mounted) && !await page.locator('[data-action=side-up]').count())
  await load('side-lift');await select('b');await load('side-lift');await select('a');await settle()
  await act('side-cycle');await select('b');await act('side-cycle');await page.waitForTimeout(600)
  check('两侧可并行演示',(await faces()).every(f=>f.text==='动作演示中'))
  await act('side-pause');const paused=await faces();await page.waitForTimeout(800)
  check('仅暂停当前侧',(await faces())[1].text==='机构已暂停' && (await faces())[0].text==='动作演示中' && JSON.stringify(paused[1].lift)===JSON.stringify((await faces())[1].lift))
  await act('side-pause');await act('side-run');check('沿轨往复',(await info()).status.text.includes('往复中'));await act('side-run')
  const old=JSON.stringify({selected:{'rgv-side-mounted':'side-lift'},bindings:{'rgv-side-mounted/side-lift':{source:{kind:'manual'},fields:{height:{value:150}}}}})
  await page.evaluate(([key,legacyKey,old])=>{localStorage.removeItem(key);localStorage.setItem(legacyKey,old)},[key,legacyKey,old]); await page.reload();await ready();await settle()
  check('旧绑定只恢复 A 面',(await faces())[0].lift.height===150 && !(await faces())[1].mounted)
  await select('b');await load('side-lift');await settle()
  check('新增 B 无串值且保留旧存档',(await faces())[1].lift.height===0 && await page.evaluate(k=>localStorage.getItem(k),legacyKey)===old)
  await page.click('[data-side-binding]');await page.click('.payload-dialog header button');await page.waitForTimeout(500)
  check('刷新目录只列侧挂机型',await page.locator('[aria-label="负载模型"] option').count()===1 && !await page.locator('.payload-dialog [role=alert]').count())
  await shot('bindings');await page.keyboard.press('Escape')
  await page.setViewportSize({width:390,height:844});await shot('mobile')
  check('390 宽度无横向溢出',await page.evaluate(()=>document.documentElement.scrollWidth<=391))
  await page.setViewportSize({width:1440,height:980})
  await page.goto(base+'#/demo'); await page.locator('.demo-payload-select option[value=xyz-stage]').first().waitFor({state:'attached'})
  check('顶装过滤侧挂插件',await page.locator('.demo-payload-select option[value=side-lift]').count()===0)
  await page.locator('.demo-payload-select').first().selectOption('xyz-stage')
  check('顶板插件仍能载入',await page.locator('.payload-status').first().innerText()==='手动预览')
  await page.goto(base+'#/demo?scene=single');await page.click('[data-payload-plugins]:visible');await page.locator('[aria-label="负载模型"] option[value=xyz-stage]').waitFor({state:'attached'})
  check('齿轮车上装连接', (await page.locator('.mount-label').innerText()).includes('180 × 230.4'))
  await page.goto(offline)
  if(panel) await page.click('[data-part-id=rgv-side-mounted]')
  await ready();await set(210,0);await select('b');await set(870,120);await settle();await shot('offline')
  check('离线独立双面预览',(await faces())[0].lift.height===210 && (await faces())[1].lift.height===870)
  if(panel) {
    const { verifyVehiclePanel } = await import('./vehicle-mount-panel-browser.mjs')
    await verifyVehiclePanel({page,check,shot,info,base,offline})
  }
  check('无写入请求及页面异常',!writes.length && !errors.length)
} catch(e) { errors.push(e.stack);console.error(e);await shot('error');process.exitCode=1 }
finally {
  console.log(JSON.stringify({checks:checks.length,errors,writes}))
  await writeFile(dir+'/browser.json',JSON.stringify({browser:browser.version(),checks,errors,writes},null,2))
  await browser.close();await server.close()
}
