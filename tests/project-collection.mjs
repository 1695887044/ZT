// 在仓库根目录运行 node tests/project-collection.mjs [构建后的 wwwroot]。带目录时额外跑 Edge 操作。
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile, cp, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { simulator, modbusReply } from './plc-simulators.mjs'
import { buildTestUpFrame } from './rgv-test-frames.mjs'

const host = '127.0.0.1'
await mkdir('.build-tmp', { recursive: true })
const home = await mkdtemp(resolve('.build-tmp/collection-check-'))
console.log(home)
await mkdir(join(home, 'config'))
if (process.argv[2]) await cp(resolve(process.argv[2]), join(home, 'wwwroot'), { recursive: true })
const driver = process.env.RGV_TEST_DLL || resolve('src/RgvCollector/bin/Release/net9.0-windows/RgvCollector.dll')
const listen = port => ({listenAddress: host, port})
const ports = await Promise.all([simulator('reserve'), simulator('reserve')])
const base = 'http://' + host + ':' + ports[0].port
await writeFile(join(home,'config/service.json'), JSON.stringify({web:listen(ports[0].port),tcp:listen(ports[1].port),history:{enabled:true}}))
ports.forEach(p => p.close())
const counts = [0,0]
const sims = await Promise.all([111,222].map((value,i) => {
  const data = Buffer.alloc(16); data.writeUInt16BE(value)
  return simulator('modbus', req => { counts[i]++; return modbusReply(req, data, 1) })
}))
const sample = i => ({ enabled:true, sources:[{ id:'same', name:'输送线 ' + 'AB'[i], protocol:'ModbusTcp', intervalMs:120,
  options:{ip:host, port:sims[i].port, station:1, byteOrder:'ABCD'}, variables:[{name:'位置', address:'40001', type:'UInt16'}] }] })
let child, browser, page, logs = '', checks = 0
const ok = label => { checks++; console.log('PASS', label) }
async function until(fn) {
  for(let n=0;n<150;n++) { if(await fn()) return; await sleep(80) }
  throw Error('timeout ' + fn)
}
async function api(path, method='GET', data, expected=200, headers={}) {
  const r = await fetch(base + '/api/' + path,{method,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)})
  const text = await r.text()
  assert.equal(r.status,expected,method+' '+path+' '+text.slice(0,200))
  return JSON.parse(text)
}
async function start() {
  child = spawn('dotnet',[driver,'--home='+home],{cwd:home,windowsHide:true,stdio:['ignore','pipe','pipe']})
  for (const pipe of [child.stdout,child.stderr]) pipe.on('data', bytes=>{logs=(logs+bytes).slice(-3500)})
  await until(async()=>{if (child.exitCode!=null) throw Error(logs); return api('collection').catch(()=>false)})
}
async function stop() {
  if (child && child.exitCode==null && !child.signalCode) {const done=once(child,'exit');child.kill();await done}
}
const cfg = id => 'plc/config?project='+id
const save = async (id, config) => api(cfg(id),'PUT',{version:(await api(cfg(id))).version,config})
const change = (id, version, run, code) => api('collection/activate','POST',{projectId:id,version,expectedRun:run},code)
const live = async value => until(async()=> (await api('plc')).devices.some(d=>d.plc.variables[0]?.value===value && d.online))
const sock = id => new WebSocket(base.replace('http:','ws:')+'/ws?project='+id)
const errors=[]
try {
  await start()
  const legacy = await api('collection')
  assert.equal(legacy.projectId,'legacy')
  const a=(await api('twin/projects','POST',{name:'A · 皮革输送线'})).id
  const b=(await api('twin/projects','POST',{name:'B · 电镀输送线'})).id
  const A = await save(a,sample(0))
  await api(cfg('missing'),'GET',undefined,404)
  assert.equal((await api(cfg(b))).config.sources.length,0)
  assert.equal((await api('plc/config')).config.enabled,false)
  assert.deepEqual(counts,[0,0]); ok('保存 A 不发起采集，B 和原有配置保持独立')
  const active = await change(a,A.version,legacy.run)
  await live(111); const startCount=counts[0]
  await api('twin/projects/'+a+'?revision=1','DELETE',undefined,409)
  const initial = await api('protocols?project='+a)
  const proto = await api('protocols?project='+b)
  proto.profiles[0].name='B 专用'
  await api('protocols?project='+b,'PUT',proto)
  assert.deepEqual((await api('protocols')).profiles.map(p=>p.name),initial.profiles.map(p=>p.name))
  await api('simulate/send','POST',{host,port:ports[1].port,hexText:buildTestUpFrame(9).toString('hex'),repeat:3,intervalMs:0})
  await until(async()=> (await api('frames')).total > 2)
  ok('A PLC 读到 111，手动发送的 TCP 报文进入历史，保护采集项目、协议隔离')
  const bad = sample(1);bad.sources[0].variables[0].address='invalid'
  await api(cfg(b),'PUT',{version:(await api(cfg(b))).version,config:bad},400)
  const badSet = await save(b,{enabled:true,sources:[]})
  await change(b,badSet.version,active.run,400)
  let B = await save(b,sample(1))
  await change(b,badSet.version,active.run,409)
  await change(b,B.version,legacy.run,409)
  await api(cfg(b),'PUT',{version:badSet.version,config:sample(1)},409)
  assert.equal((await api('collection')).run, active.run)
  assert.deepEqual(await api('devices?project='+b),[])
  await api('frames?project='+b,'GET',undefined,409)
  await api('devices/bindings?project='+b,'PUT',[],409)
  const blocked=sock(b);let leaked=false;blocked.onmessage=()=>{leaked=true}
  await once(blocked,'close'); assert.equal(leaked,false)
  ok('非法点表、空启用配置、旧版本及旧任务均被拒绝，B 不接收 A 实时样本')
  const stream=sock(a);const [msg]=await once(stream,'message');assert.equal(JSON.parse(msg.data).projectId,a)
  const ended=once(stream,'close')
  if (process.argv[2]) {
    const { chromium }=createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT||'playwright')
    browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
    const context=await browser.newContext({viewport:{width:1480,height:900}})
    page=await context.newPage()
    context.setDefaultTimeout(30000)
    page.on('pageerror',e=>errors.push(e.message))
    const choose=async id=>{await page.locator('[aria-label="编辑项目"]').selectOption(id);await until(async()=> (await page.locator('.project-config strong').innerText()).startsWith(id===a?'A':'B'))}
    await page.goto(base+'/#/plc?project='+b)
    await page.locator('.project-config strong').waitFor()
    await page.locator('.collection b').filter({hasText:'皮革'}).waitFor()
    assert.equal(await page.locator('.reading').count(),0)
    const variable=page.getByLabel('变量名 1',{exact:true})
    await variable.fill('B 的临时变量');await choose(a);assert.equal(await variable.inputValue(),'位置')
    await page.locator('.reading b').filter({hasText:'111'}).waitFor()
    await choose(b);assert.equal(await variable.inputValue(),'B 的临时变量');await variable.fill('位置')
    if (!await page.locator('.params').isVisible()) await page.getByText('编辑连接',{exact:false}).click()
    await page.getByLabel('采样周期 (ms)').fill('180')
    await page.locator('[data-save-plc]').click()
    await page.locator('[data-activate-plc]:enabled').waitFor()
    B=await api(cfg(b)); assert.equal(B.config.sources[0].intervalMs,180)
    await page.reload();await page.locator('[data-activate-plc]:enabled').waitFor()
    await page.locator('[data-activate-plc]').click();await page.getByRole('button',{name:'取消',exact:true}).click()
    await page.locator('dialog').waitFor({state:'hidden'})
    await page.screenshot({path:join(home,'editing-b.png')})
    ok('浏览器切换编辑、同 ID 草稿、保存、刷新及取消切换，A 持续采集')
    const before=counts[0]
    const monitor = await context.newPage()
    monitor.on('pageerror',e=>errors.push(e.message))
    await monitor.goto(base+'/#/monitor?project='+a)
    await monitor.locator('.collection b').filter({hasText:'皮革'}).waitFor()
    await page.bringToFront()
    await page.locator('[data-page=designs]').click()
    await page.locator('.design-title .primary').click()
    await page.locator('dialog input').first().fill('B 项目试运行')
    await page.locator('dialog button[type=submit]').click()
    await page.locator('.design-bar strong').filter({hasText:'B 项目试运行'}).waitFor()
    await page.locator('[title^="加载可撤销"]').first().click()
    // 水平直轨的 SVG 组高度为零。校验闭环包含的多个模块和试运行画面。
    await page.locator('[data-module-id]').nth(1).waitFor({state:'attached'})
    await page.getByLabel('仿真速度',{exact:true}).fill('360')
    await page.getByRole('button',{name:'试运行当前拼装',exact:true}).click()
    await page.getByText('当前拼装闭环',{exact:true}).waitFor()
    await page.locator('.demo-payload-select').first().waitFor()
    await page.getByRole('button',{name:'保存方案',exact:true}).click()
    await page.locator('.design-bar .saved').waitFor()
    const entry=(await api('twin/projects/'+b)).designs[0]
    const design=await api('twin/designs/'+entry.id)
    assert.equal(design.projectId,b)
    assert.equal(design.document.speed,360); assert.ok(design.document.map.modules.length>0)
    assert.equal((await api('twin/projects/'+a)).designs.length,0)
    assert.equal(await monitor.getByLabel('编辑项目').inputValue(),a)
    await page.screenshot({path:join(home,'simulation-b.png')})
    ok('双标签页独立选择项目，B 新建方案、加载地图、试运行、保存并从服务端复读')
    await until(()=>counts[0]>before+4)
    await page.locator('[data-page=plc]').click();await page.locator('[data-activate-plc]:enabled').waitFor()
    await page.setViewportSize({width:390,height:844});await sleep(450)
    await page.screenshot({path:join(home,'mobile.png')})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.setViewportSize({width:1480,height:900})
    await page.locator('[data-activate-plc]').click();await page.locator('dialog').waitFor()
    await page.screenshot({path:join(home,'confirm.png')})
    ok('B 工程仿真与 390 像素窄屏，后台 A 读数连续增长')
  }
  assert.ok(counts[0]>startCount);assert.equal(counts[1],0)
  assert.equal((await api('collection')).run,active.run)
  const history=(await api('frames')).total
  if (page) await page.getByRole('button',{name:'确认切换',exact:true}).click()
  else await change(b,B.version,active.run)
  await live(222);await ended
  assert.equal((await api('collection')).projectId,b)
  const frozen=counts[0];await sleep(550);assert.equal(counts[0],frozen)
  assert.equal((await api('frames')).total,0)
  assert.equal((await api('protocols')).profiles[0].name,'B 专用')
  await api('devices/bindings','PUT',[],409,{'X-Rgv-Run':active.run})
  ok('手动切换后 A 停读且旧 WebSocket 关闭，B 读到 222，无旧历史或旧协议')
  if(page){
    await page.locator('.reading b').filter({hasText:'222'}).waitFor()
    const monitor=page.context().pages().find(p=>p!==page)
    await monitor.locator('.collection b').filter({hasText:'电镀'}).waitFor({timeout:9500})
    assert.equal(await monitor.getByLabel('编辑项目').inputValue(),a)
    assert.equal(await page.getByLabel('编辑项目').inputValue(),b)
    await page.screenshot({path:join(home,'running-b.png')})
    assert.deepEqual(errors,[]);await browser.close();browser=null;page=null
    ok('浏览器显示同名点位的新值，无脚本异常')
  }
  const newer=sample(1);newer.enabled=false
  const saved=await save(b,newer)
  const count=counts[1]; await until(()=>counts[1]>count)
  await stop(); await start(); await live(222)
  const restarted=await api('collection');assert.equal(restarted.projectId,b);assert.equal(restarted.version,B.version)
  assert.equal((await api(cfg(b))).config.enabled,false)
  ok('保存与应用分离，重启只恢复 B 已应用版本，保留未应用配置')
  const stopped=await change(b,saved.version,restarted.run);assert.equal(stopped.enabled,false)
  await change(a,A.version,stopped.run);await live(111)
  assert.ok((await api('frames')).total>=history)
  const raw=await readdir(join(home,'data/projects',a,'data/raw'),{recursive:true});assert.ok(raw.some(f=>f.endsWith('.log')))
  assert.equal(sims.flatMap(s=>s.errors).length,0)
  ok('重新应用与切回 A，历史、原始报文与 PLC 读数按项目恢复')
  console.log('PASS',checks,'checks',counts)
} catch(e) {
  if(page){console.error(errors, (await page.locator('body').innerText()).slice(0,920)); await page.screenshot({path:join(home,'failed.png')})}
  console.error(logs);throw e
} finally {
  await browser?.close(); await stop();sims.forEach(s=>s.close())
}
