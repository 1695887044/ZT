// 在 web 下使用隔离的构建与测试浏览器。点表和接口均在本机模拟。
import { createRequire } from 'node:module'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright')
const dir = '../docs/code-changes/assets/2026-12-23-motion-groups/'
await mkdir(dir,{recursive:true})
const server = await preview({ configFile:false, build:{outDir:process.env.RGV_TEST_DIST || '.build-tmp/motion-groups/dist'}, preview:{host:'127.0.0.1',port:4271} })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({executablePath:process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']})
const page = await browser.newPage({viewport:{width:1600,height:1060}})
page.setDefaultTimeout(13000)
const checks=[], errors=[], writes=[]
let legacy
const check = (ok,name) => { assert.ok(ok,name); checks.push(name); console.log(name) }
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
await page.routeWebSocket('**/ws**',()=>{})
await page.route('**/api/**',async route=>{
  const req=route.request(), path=new URL(req.url()).pathname
  if (req.method()!=='GET') writes.push(path)
  if (path==='/api/payload-plugins/xyz-stage.payload.js') return route.fulfill({contentType:'text/javascript',body:await readFile('../deploy/payloads/xyz-stage.payload.js')})
  const data = {'/api/payload-plugins':[{file:'xyz-stage.payload.js',version:'test'}],'/api/collection':{projectId:'legacy',run:1},
    '/api/devices':[], '/api/protocols':{profiles:[]}, '/api/twin/projects':[], '/api/connections':[], '/api/devices/bindings':[],
    '/api/status':{version:'offline',tcp:{listening:false},uptimeSeconds:5}, '/api/assistant/state':{sessions:[],maxSessions:4},
    '/api/plc/config':{config:{enabled:true,sources:[{id:'S1',name:'模拟点表',enabled:true,variables:[{name:'托盘有料'}]}]}}}
  if (legacy) {
    data['/api/twin/projects']=[{id:legacy.projectId,name:legacy.projectName,code:'',customer:'',site:'',designs:[legacy]}]
    data['/api/twin/designs/'+legacy.id]=legacy
  }
  return route.fulfill({json:data[path]??{}})
})
const el=s=>page.locator(s)
const shot=async (name,sel)=>el(sel).screenshot({path:dir+name+'.png',animations:'disabled'})
const select=async id=>{await el('[data-part-id="'+id+'"]').click();await page.waitForFunction(id=>window.__partsLibraryApp?.info().selectedId===id,id)}
const install=id=>page.getByLabel('当前安装面负载').selectOption(id)
const fields=root=>root.locator('[data-motion-field]').evaluateAll(nodes=>nodes.map(n=>n.dataset.motionField).join(','))
const body=el('[data-motion-group=vehicle]'), load=el('[data-motion-group=payload]')
const button=name=>page.getByRole('button',{name,exact:true})
try {
  await page.goto(base+'?part=rgv-single-head#/parts')
  await page.waitForFunction(()=>window.__partsLibraryApp?.info()?.frames>0)
  await el('.parts-motion summary').click()
  check(await fields(body)==='tag,fault' && await fields(load)==='' && (await load.innerText()).includes('未安装负载'),'窄型单头空车只列两项车体属性，保留空的负载组')
  await shot('single','.parts-info')
  await select('rgv-dual'); await install('pallet')
  check(await fields(body)==='tag,fault' && await fields(load)==='cargo' && (await load.innerText()).includes('有无物料'),'托盘物料开关仅属于负载')
  await shot('pallet','.parts-info')
  await install('three_axis')
  check(await fields(load)==='x,y,z,cargo','换装三轴后显示三个轴和物料开关')
  await shot('axes','.parts-info')
  await install('lift_dual_belt'); check(await fields(load)==='lift,belt,cargo','换装双皮带后更新负载组')
  await install('none'); check(await fields(load)==='' && await fields(body)==='tag,fault','卸载不保留旧字段')
  await select('rgv-suspended'); check(await fields(body)==='tag,fault,travel,hoist,speed' && await fields(load)==='','升降机构属于倒吊车本体')
  await select('rgv-pin-rack'); await install('xyz-stage');check(await fields(load)==='axisX,axisY,axisZ,grip,cargo','齿轮版插件变量与物料反馈分开')
  await select('rgv-side-mounted'); await load.locator('[data-motion-field=cargo]').nth(1).waitFor()
  check(await load.locator('.motion-load').count()===2 && await body.locator('[data-motion-field=cargo]').count()===0,'双侧负载各有物料反馈')
  await shot('side','.parts-motion')
  await install('none'); check(await fields(load.locator('.motion-load').first())==='' && (await fields(load.locator('.motion-load').last())).endsWith('cargo'),'只卸下 A 侧')
  await page.setViewportSize({width:390,height:900}); await shot('mobile','.parts-motion')
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'390 像素宽度无横向溢出')
  await page.setViewportSize({width:1600,height:1060})
  await select('payload-pallet'); check(await body.count()===0 && await fields(load)==='cargo','独立负载只有负载属性')
  await select('track-straight'); check(await fields(el('.parts-motion'))==='occupied' && await load.count()===0,'轨道保留原有属性')
  await page.goto(base+'#/mapeditor'); await el('[data-lines-example]').click()
  await button('试运行当前拼装').click()
  await el('.demo-payload-select').first().selectOption('pallet')
  await el('.demo-payload-select').nth(1).selectOption('xyz-stage')
  await el('[data-open-motion]').click()
  const target=el('[data-motion-target]'), dialog=el('.motion-dialog'), group=dialog.locator('[aria-label="负载属性"]')
  await target.selectOption('vehicle:RGV-01')
  check(await fields(dialog.locator('[aria-label="小车自身属性"]'))==='tag,fault' && await fields(group)==='cargo','地图选择一辆车即显示两组绑定')
  const cargo=group.locator('[data-motion-field=cargo]')
  await cargo.locator('select').first().selectOption('flag')
  await cargo.locator('.point select').first().selectOption('0')
  await target.selectOption('vehicle:RGV-02');await el('[data-motion-apply]').click()
  check(await target.inputValue()==='vehicle:RGV-01' && await dialog.locator('.error').isVisible(),'漏选变量时定位回对应车的负载')
  await cargo.locator('.point select').nth(1).selectOption('0'); await shot('dialog','.motion-dialog')
  await target.selectOption('vehicle:RGV-02');check(await fields(group)==='cargo' && await cargo.locator('select').first().inputValue()==='','第二辆车的插件不继承第一辆车的点位')
  await el('[data-motion-apply]').click();await dialog.waitFor({state:'hidden'})
  const download=page.waitForEvent('download');await button('导出草稿').click()
  const doc=JSON.parse(await readFile(await (await download).path(),'utf8')).document
  const id=JSON.stringify(['payload:RGV-01','payload-pallet','cargo'])
  check(Object.keys(doc.motion.bindings).length===1 && doc.motion.bindings[id]?.points.value.variable==='托盘有料','导出在托盘实例下保存点位')
  await el('[data-manual-motion]').click();await el('[data-test-target]').selectOption('vehicle:RGV-01')
  await el('[aria-label="负载属性"] [data-manual=cargo] input').check()
  await page.waitForFunction(id=>[...document.querySelectorAll('[data-feedback]')].some(n=>n.dataset.feedback===id && n.dataset.value==='true'),id)
  check(await el('[aria-label="小车自身属性"] [data-manual=cargo]').count()===0,'手动调试反馈也使用负载实例键')
  await shot('manual','[data-motion-panel]')
  await el('[data-manual=cargo] input').uncheck()
  await el('[data-feedback]').filter({hasText:'手动 无料'}).waitFor()
  check(true,'关闭物料开关后显示无料')
  // 将刚导出的托盘点位改成旧版整车键，只从模拟服务读入，验证迁移需要明确选择。
  const old=JSON.stringify(['vehicle:RGV-01','rgv-dual','cargo'])
  doc.motion.bindings={[old]:doc.motion.bindings[id]}
  legacy={projectId:'a'.repeat(32),projectName:'离线样例',id:'b'.repeat(32),name:'旧版方案',version:1,revision:1,document:doc}
  await page.goto(base+'?legacy=1#/projects')
  await button('打开设计').click();await el('[data-open-motion]').click()
  await target.selectOption('vehicle:RGV-01')
  check(await cargo.locator('select').first().inputValue()==='' && (await group.innerText()).includes('旧版载货点位已暂停'),'旧版整车点位保留并暂停')
  await button('将旧版载货点位移到此负载').click();await el('[data-motion-apply]').click();await dialog.waitFor({state:'hidden'})
  const moved=page.waitForEvent('download');await button('导出草稿').click()
  const saved=JSON.parse(await readFile(await (await moved).path(),'utf8')).document.motion.bindings
  check(Object.keys(saved).length===1 && saved[id]?.points.value.variable==='托盘有料','手动迁移后只保留负载键，原点位不变')
  check(!writes.length && !errors.length,'无接口写入或控制台错误')
} catch(e) {
  console.error(e, errors);process.exitCode=1
  await page.screenshot({path:dir+'error.png'}).catch(()=>{})
} finally {
  await writeFile(dir+'browser.json',JSON.stringify({passed:!process.exitCode,checks,errors,writes},null,2))
  await browser.close();await server.close()
}
