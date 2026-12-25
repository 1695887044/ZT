// 在 web 下提供 RGV_TEST_DIST 和 RGV_TEST_EXE 后运行。仅新建回环服务与独立数据目录。
// 指定 --live 时只在本机入口的隔离浏览器里模拟接口，不写在用项目。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { vehicleLinkExample } from './vehicle-links-fixture.mjs'
import { normalizeVehicleLinks } from '../src/components/track-models/lineConfig.js'

const { chromium } = createRequire(import.meta.url)('playwright')
const root = resolve(import.meta.dirname, '..')
const live = process.argv.includes('--live')
const dir = resolve(process.env.RGV_EVIDENCE_DIR || join(root, '.build-tmp/vehicle-link-browser'))
const project = vehicleLinkExample()
const original = project.designs[0].document
const report = { checks: [], errors: [], writes: [], screenshots: [] }
const check = (result,label) => { assert.ok(result,label); report.checks.push(label); console.log(label) }
const host = '127.0.0.1'
const port = () => new Promise((resolve,reject) => {
  const s = createServer().once('error',reject)
  s.listen(0,host,() => { const {port} = s.address(); s.close(() => resolve(port)) })
})
let backend, browser, page, base, designId, logs = ''
async function api(path, body) {
  assert.ok(!live && backend && backend.exitCode === null)
  const response = await fetch(base + '/api/twin/' + path, body ? { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) } : {})
  assert.ok(response.ok, '临时服务 ' + path + ' ' + response.status)
  return response.json()
}
async function start() {
  const home = await mkdtemp(join(root, '.build-tmp/links-service-'))
  const [web,tcp] = await Promise.all([port(),port()])
  base = 'http://' + host + ':' + web
  await mkdir(join(home,'config'))
  await writeFile(join(home,'config/service.json'),JSON.stringify({ tcp:{listenAddress:host,port:tcp},web:{listenAddress:host,port:web},plc:{enabled:false} }))
  await cp(resolve(process.env.RGV_TEST_DIST),join(home,'wwwroot'),{recursive:true})
  backend = spawn(resolve(process.env.RGV_TEST_EXE), ['--home='+home], { cwd:home, windowsHide:true, stdio:['ignore','pipe','pipe'] })
  backend.on('error',err => {logs += String(err)})
  for (const s of [backend.stdout,backend.stderr]) s.on('data',chunk => {logs = (logs+chunk).slice(-3000)})
  for (let i = 0; i < 100; i++) {
    if (backend.exitCode !== null) throw Error('临时服务退出 ' + logs)
    try { if ((await fetch(base+'/api/status')).ok) break } catch {}
    await wait(150)
  }
  const created = await api('projects',project)
  designId = created.firstDesign.id
  assert.deepEqual((await api('designs/'+designId)).document,original)
  check(true,'独立回环服务导入旧方案，原始数据一致')
}
const el = selector => page.locator(selector)
const click = selector => el(selector).click()
const button = name => page.getByRole('button',{name,exact:true}).click()
const shot = async name => {
  await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'})
  report.screenshots.push(name+'.png')
}
const row = id => el('[data-car="'+id+'"]')
const model = id => row(id).locator('[data-vehicle-model]')
const cell = (model,plate) => el('[data-link-model="'+model+'"] [data-link-plate="'+plate+'"]')
const many = () => el('[data-many-to-many]')
const links = async () => { await click('[data-edit-links]'); await el('[data-vehicle-links][open]').waitFor() }
const apply = async () => { await click('[data-apply-links]'); await el('[data-vehicle-links]').waitFor({state:'detached'}) }
const cancel = async () => { await el('dialog[open]').getByRole('button',{name:'取消',exact:true}).click(); await el('dialog[open]').waitFor({state:'hidden'}) }
const fleet = async () => {
  if (await el('[aria-label="展开侧栏"]').isVisible()) await click('[aria-label="展开侧栏"]')
  await button('小车管理')
  await el('[data-edit-links]').waitFor()
}
const line = id => el('[aria-label="管理线路"]').selectOption(id)
const red = async locator => locator.evaluate(node => {
  const actual = getComputedStyle(node).color, rgb = actual.match(/[0-9]+/g).map(Number)
  return rgb[0] > rgb[1] && rgb[0] > rgb[2]
})
const openStored = async () => {
  await page.goto(base+'/#/projects')
  await el('.project-item').filter({hasText:project.name}).click()
  await el('[data-design="'+designId+'"]').getByRole('button',{name:'打开设计',exact:true}).click()
  await el('.design-bar .saved').waitFor()
  await fleet()
}
const getDownload = async label => {
  const [download] = await Promise.all([page.waitForEvent('download'), button(label)])
  return JSON.parse(await readFile(await download.path(),'utf8'))
}
async function verifyDefaults() {
  check((await el('[data-link-summary]').innerText()).includes('一对多'),'默认一对多')
  await links()
  check(!await many().isChecked(),'多对多开关默认关闭')
  check(await el('[data-vehicle-links]').evaluate(node => getComputedStyle(node).backgroundColor.startsWith('rgb(')), '关联窗口有不透明背景')
  const defaults = normalizeVehicleLinks()
  for (const [plate,models] of Object.entries(defaults.byPlate)) {
    assert.deepEqual(await el('[data-link-plate="'+plate+'"]:checked').evaluateAll(nodes => nodes.map(n=>n.value)),models)
  }
  check(await cell('rgv-dual','pin-rack').isDisabled() && await cell('rgv-pin-rack','friction').isDisabled(),'默认关联为摩擦板两款、齿轮板一款，同款不能重复归属')
  check(await el('[data-apply-links]').isDisabled(),'未改动时不创建历史记录')
  await shot('default')
  await cell('rgv-single-head','friction').uncheck()
  check(await cell('rgv-single-head','pin-rack').isEnabled(),'取消原关联后可换归属')
  await cell('rgv-single-head','pin-rack').check()
  check(await cell('rgv-single-head','friction').isDisabled() && await el('[data-link-pending]').isVisible(),'驱动不匹配仅记选型')
  await cancel()
  await links()
  check(await cell('rgv-single-head','friction').isChecked() && !await cell('rgv-single-head','pin-rack').isChecked(),'取消不改变原关联')
  await many().check()
  await cell('rgv-pin-rack','friction').check()
  check(await cell('rgv-pin-rack','pin-rack').isChecked() && await cell('rgv-pin-rack','friction').isChecked(),'开启多对多允许同一型号跨轨道关联')
  await many().uncheck()
  check(await el('[data-apply-links]').isDisabled() && await el('[data-link-conflict]').isVisible(),'关闭时冲突标红并阻止提交')
  check(await cell('rgv-pin-rack','pin-rack').isChecked() && await cell('rgv-pin-rack','friction').isChecked(),'冲突不静默删除任一关联')
  await shot('conflict')
  await cell('rgv-pin-rack','friction').uncheck()
  check(!await el('[data-link-conflict]').count() && await cell('rgv-pin-rack','friction').isDisabled(),'保留一个归属后恢复一对多约束')
  await many().check()
  await cell('rgv-pin-rack','friction').check()
  await cell('rgv-suspended','friction').check()
  await cell('rgv-dual','friction').uncheck()
  check((await el('[data-link-impact]').innerText()).includes('RGV-01'),'应用前列出将暂停的原车')
  await shot('impact')
  await apply()
  check(await row('RGV-01').locator('[data-vehicle-issue]').isVisible() && await red(model('RGV-01')) && await red(row('RGV-01').locator('strong')),'原车保留，车号和型号均标红')
  check((await row('RGV-01').innerText()).includes('车型未关联'),'未关联与驱动冲突分开提示')
  await button('撤销')
  check(!await row('RGV-01').locator('[data-vehicle-issue]').count(),'一次撤销恢复所有关联')
  await button('重做')
  check(await row('RGV-01').locator('[data-vehicle-issue]').isVisible(),'重做恢复标红')
  await shot('vehicles')
}
async function verifyEditor() {
  await click('[data-add-vehicle]')
  check(await el('.vehicle-edit').evaluate(node => getComputedStyle(node).backgroundColor.startsWith('rgb(')), '车队编辑有不透明背景')
  const pending = el('[data-draft-model]').last()
  check(await pending.inputValue() === '' && await el('[data-save-vehicles]').isDisabled(),'取消默认车型后不自动改选手选车型')
  await pending.selectOption('rgv-pin-rack')
  check(await red(pending) && (await el('dialog[open]').innerText()).includes('不适配'),'编辑草稿中跨驱动车型标红')
  await pending.selectOption('rgv-suspended')
  check(await red(pending) && (await el('dialog[open]').innerText()).includes('待确认'),'手动关联的天车仍待确认')
  await pending.selectOption('rgv-single-head')
  check(!await red(pending) && await el('[data-save-vehicles]').isEnabled(),'已关联且驱动适配的窄型车可以手选')
  await cancel()
  await click('[data-open-motion]')
  await el('[data-motion-target]').selectOption('vehicle:RGV-01')
  check((await el('dialog[open] [role=alert]').first().innerText()).includes('未将该车型关联'),'运行属性保留原车并显示暂停原因')
  await cancel()
  await row('RGV-01').getByRole('button',{name:'RGV-01 预览车型'}).click()
  await el('.vehicle-preview canvas').waitFor()
  check((await el('.vehicle-preview[open]').innerText()).includes('未将该车型关联'),'标红车辆可打开三维单件预览')
  await el('.vehicle-preview').getByRole('button',{name:'关闭'}).click()
  await el('.vehicle-preview[open]').waitFor({state:'hidden'})
  await line(live ? 'line-2' : 'L02')
  check(!await el('[data-vehicle-issue]').count() && await model('RGV-02').inputValue() === 'rgv-pin-rack','齿轮线原车型与适配状态保留')
  await line(live ? 'line-1' : 'L01')
  if (!live) {
    check(await el('[aria-label="RGV-01 负载装配"]').inputValue() === 'pallet' && await model('RGV-03').inputValue() === 'rgv-single-head','被暂停车辆保留负载，同线窄型车仍可运行')
    await model('RGV-01').selectOption('rgv-single-head')
    check(await el('.vehicle-edit[open]').isVisible() && (await el('.vehicle-edit').innerText()).includes('换型将清除'),'真实换型才提示绑定与标识清理')
    await cancel()
    check(await model('RGV-01').inputValue() === 'rgv-dual','取消换型保留原车')
  }
}
async function verifySimulation() {
  await button('方案仿真')
  await el('[data-excluded-vehicle="RGV-01"]').waitFor()
  check(await red(el('[data-excluded-vehicle="RGV-01"]')),'静态预览显示红色排除原因')
  await button('试运行当前拼装')
  const count = live ? 1 : 3
  await el('[data-running-cars="'+count+'"]').waitFor()
  check(!await el('.line-summary [data-vehicle-id="RGV-01"]').count() && await el('[data-travel]').count()===count,'试运行仅创建适配的 '+count+' 辆车')
  const travel = el('[data-travel]').first()
  const pos = await travel.innerText()
  await page.waitForFunction(before => document.querySelector('[data-travel]')?.innerText !== before,pos)
  check(true,'适配小车继续行驶')
  await shot('trial')
  await click('[data-manual-motion]')
  await el('[data-test-target]').selectOption('vehicle:RGV-01')
  check(await el('[data-manual-issue]').isVisible() && !await el('[data-manual]').count(),'手动调试提示暂停，不提供该车读卡控件')
  await el('[data-test-target]').selectOption(live ? 'vehicle:RGV-02' : 'vehicle:RGV-03')
  check(await el('[data-manual="tag"] .tags button').count()>0,'另一辆适配车仍可调试本线卡点')
  await fleet()
}
async function verifyStorage() {
  // 样例 V1 仅有全局延时。打开后按既有格式迁移至各线路，数据库里的 V1 仍按原文档核对。
  const migrated = structuredClone(original)
  assert.equal(migrated.motion.delay,1)
  for (const line of migrated.map.lines) {
    assert.equal(line.liveDelay,undefined)
    line.liveDelay = 1
  }
  const expected = structuredClone(migrated)
  expected.map.vehicleLinks = { manyToMany:true, byPlate:{ friction:['rgv-single-head','rgv-pin-rack','rgv-suspended'], 'pin-rack':['rgv-pin-rack'] } }
  check(await el('.design-bar .dirty').isVisible(),'关联纳入未保存状态')
  assert.deepEqual((await getDownload('导出草稿')).document, expected)
  check(true,'旧延时迁移到每条线路，草稿其余字段仅新增关联配置')
  await button('保存方案')
  await el('.design-bar .saved').waitFor()
  const latest = await api('designs/'+designId)
  assert.deepEqual(latest.document,expected)
  assert.deepEqual((await api('designs/'+designId+'?version=1')).document,original)
  check(latest.revision===2,'临时库仅追加 V2，V1 的车号、隐式车型、标识、信息牌、装配和点位完整')
  await page.goto('about:blank')
  await openStored()
  check(await el('[data-vehicle-issue]').count()===1 && await el('.design-bar .saved').isVisible(),'重新打开服务端方案复现标红状态，未产生修改')
  await links()
  check(await many().isChecked() && !await cell('rgv-dual','friction').isChecked() && await cell('rgv-pin-rack','friction').isChecked(),'多对多开关和跨板关联随方案重开')
  await click('[data-reset-links]')
  check((await el('[data-link-impact]').innerText()).includes('恢复适配') && !await many().isChecked(),'恢复默认预告受影响车辆并关闭开关')
  await apply()
  assert.deepEqual((await getDownload('导出草稿')).document,migrated)
  check(true,'恢复默认后关联配置移除，保留各线的 1 秒延时')
  await button('撤销')
  check(await el('.design-bar .saved').isVisible(),'撤销恢复到保存版，未保存标记清除')
  await model('RGV-03').selectOption('rgv-pin-rack')
  check(await red(model('RGV-03')) && (await row('RGV-03').innerText()).includes('车头不适配'),'关联的齿轮车装在摩擦板上仍标红')
  await model('RGV-03').selectOption('rgv-side-mounted')
  check(await red(model('RGV-03')) && (await row('RGV-03').innerText()).includes('待确认'),'侧挂车可保留选型并提示待确认')
  await button('撤销'); await button('撤销')
  assert.deepEqual((await getDownload('导出已保存 V2')).document,expected)
  check(true,'两次换型撤销后导出与 V2 一致')
  await button('地图编辑')
  await el('.me-editor-root').waitFor()
  await click('[data-show-files]')
  await button('导入 / 导出')
  await button('读取当前')
  const io = el('[aria-label="地图 JSON"]')
  assert.deepEqual(JSON.parse(await io.inputValue()),expected.map)
  check(true,'独立地图导出携带相同配置')
  const bad = structuredClone(expected.map)
  bad.vehicleLinks.manyToMany=false
  await io.fill(JSON.stringify(bad)); await button('导入')
  check((await el('.me-notice.error').first().innerText()).includes('一对多'),'导入冲突文件显示拒绝原因')
  await button('读取当前')
  assert.deepEqual(JSON.parse(await io.inputValue()),expected.map)
  check(true,'拒绝后原图和关联配置均未改变')
  await el('[data-save-name-input]').fill('关联测试')
  await click('[data-save-current]')
  await click('[data-new-blank-map]')
  await fleet()
  check((await el('[data-link-summary]').innerText()).includes('一对多') && !await el('[data-vehicle-issue]').count(),'新建空白地图不继承前一方案的自定义关联')
  await button('地图编辑')
  if (!await el('[data-save-current]').isVisible()) await click('[data-show-files]')
  await click('[aria-label="恢复存档 关联测试"]')
  await fleet()
  check((await el('[data-link-summary]').innerText()).includes('多对多') && await red(model('RGV-01')),'恢复浏览器命名存档时保留多对多和原车')
  await button('撤销'); await button('撤销')
  check(await el('.design-bar .saved').isVisible(),'撤销整图替换保留服务端保存版及完整绑定')
}
async function verifyLayout() {
  await links()
  for (const width of [1366,1024,760,560,390,320]) {
    const height = width>800 ? 768 : 720
    await page.setViewportSize({width,height})
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    const fit = await page.evaluate(() => {
      const dialog=document.querySelector('dialog[open]'), content=dialog.querySelector('.content')
      const footer=dialog.querySelector('footer').getBoundingClientRect()
      return [document.documentElement,dialog,content].every(n => n.scrollWidth <= n.clientWidth + 1) && footer.bottom <= innerHeight + 1
    })
    check(fit,width+' 像素关联面板无横向溢出，应用按钮可见')
    if ([390,1366].includes(width)) await shot('layout-'+width)
  }
  await page.keyboard.press('Escape')
  await el('[data-vehicle-links]').waitFor({state:'detached'})
  check(await red(model('RGV-01')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),'窄屏车辆行仍标红，Esc 保留已应用配置')
  await page.setViewportSize({width:1366,height:860})
  await click('.theme-btn')
  await links()
  await shot('dark')
  await cancel()
  check(await red(model('RGV-01')),'暗色主题仍显示红色适配提示')
}
async function verifyNewLine() {
  await button('地图编辑')
  if (!await el('[data-add-line]').isVisible()) await click('[data-show-tools]')
  await click('[data-add-line]')
  const first = el('[aria-label="首车型号"]')
  check(await first.inputValue()==='' && await el('[data-save-line]').isDisabled(),'新线默认型号已解除关联，必须明确选车')
  await first.selectOption('rgv-single-head')
  await click('[data-save-line]')
  await fleet()
  check(await el('[data-car]').count()===1 && await el('[data-vehicle-model]').inputValue()==='rgv-single-head','新线首车可手选已确认的型号')
}
try {
  await mkdir(dir,{recursive:true})
  if (live) {
    const value = Number(process.env.RGV_TEST_PORT)
    assert.ok([30010,30120,5174].includes(value))
    base = 'http://' + host + ':' + value
  } else await start()
  browser = await chromium.launch({executablePath:process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']})
  const context = await browser.newContext({ viewport:{width:1440,height:900},serviceWorkers:'block' })
  page = await context.newPage()
  page.on('dialog', d => d.type() === 'confirm' && /会替换当前地图、线路和信息牌|读取当前地图会覆盖/.test(d.message())
    ? d.accept() : d.dismiss())
  page.setDefaultTimeout(12500)
  page.on('pageerror',e => report.errors.push(String(e)))
  page.on('console',msg => { if (msg.type()==='error') report.errors.push(msg.text()) })
  await context.route('**/*', route => {
    const req=route.request(), url=new URL(req.url()), path=url.pathname
    if(url.origin!==base) return route.abort()
    if(req.method()!=='GET') {
      report.writes.push(req.method()+' '+path)
      if(live || req.method()!=='PUT' || path!=='/api/twin/designs/'+designId) return route.abort()
    }
    if (!live || !path.startsWith('/api/')) return route.continue()
    const data={'/api/payload-plugins':[], '/api/status':{version:'local',tcp:{listening:false},uptimeSeconds:1},
      '/api/collection':{projectId:'legacy',run:1},'/api/devices':[], '/api/plc/config':{config:{sources:[]}},
      '/api/devices/bindings':[],'/api/connections':[],'/api/assistant/state':{sessions:[],maxSessions:4},
      '/api/twin/projects':[], '/api/protocols':{profiles:[]} }
    return route.fulfill({json:data[path] ?? {}})
  })
  await context.routeWebSocket('**/ws**',()=>{})
  if (live) {
    await page.goto(base+'/#/mapeditor')
    await click('[data-show-files]')
    await click('[data-lines-example]')
    await fleet()
  } else await openStored()
  report.bundle = await el('script[type=module][src]').first().getAttribute('src')
  report.mode = live ? '本机静态网页和模拟接口 ' + base : '临时本机项目服务与独立数据'
  await verifyDefaults()
  await verifyEditor()
  await verifySimulation()
  if (!live) {
    await verifyStorage()
    await verifyLayout()
    await verifyNewLine()
  } else {
    await links(); await click('[data-reset-links]'); await apply()
    check(!await el('[data-vehicle-issue]').count(),'实际网页恢复默认关联')
  }
  assert.deepEqual(report.writes, live ? [] : ['PUT /api/twin/designs/'+designId])
  check(!report.errors.length,'无前端错误或设备写请求')
  report.passed = true
} catch (error) {
  console.error(error,report.errors)
  report.failure = String(error); process.exitCode=1
  if (page) await shot('error').catch(()=>{})
} finally {
  await writeFile(join(dir,'browser.json'),JSON.stringify(report,null,2))
  await browser?.close()
  if (backend && backend.exitCode === null) backend.kill()
}
