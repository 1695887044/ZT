import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const evidenceDir = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', '2026-12-22-demo-split')
const edgePath = [process.env.RGV_EDGE_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean).find(existsSync)
const checks = [], exceptions = [], consoleErrors = [], screenshots = []
const report = { status: 'failed', generatedAt: new Date().toISOString(), browser: edgePath, checks, exceptions, consoleErrors, screenshots }
const check = (name, passed, detail = '') => checks.push({ name, passed: !!passed, detail: String(detail).slice(0, 1200) })
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const deadline = (ms, label) => new Promise((_, reject) => setTimeout(() => reject(new Error(`deadline: ${label}`)), ms))
function freePort() { return new Promise((ok, fail) => { const s = createNetServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => ok(port)) }) }) }
let vite, browser, socket, profileDir, stub, stubSockets = [], seq = 0
const pending = new Map(), listeners = new Map()
function send(method, params = {}, timeoutMs = 45000) { return new Promise((ok, fail) => { const id = ++seq; const timer = setTimeout(() => { pending.delete(id); fail(new Error(`CDP timeout ${method}`)) }, timeoutMs); pending.set(id, { ok, fail, timer }); socket.send(JSON.stringify({ id, method, params })) }) }
async function evaluate(expression) { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value }
async function waitFor(fn, label, timeout = 90000) { const start = Date.now(); while (Date.now() - start < timeout) { try { const value = await fn(); if (value) return value } catch {} await wait(100) } throw new Error(`timeout: ${label}`) }
async function click(selector) { const r = await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height}})()`); if (!r || r.w < 1 || r.h < 1) throw new Error(`not visible: ${selector}`); await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:r.x,y:r.y}); await send('Input.dispatchMouseEvent',{type:'mousePressed',x:r.x,y:r.y,button:'left',buttons:1,clickCount:1}); await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:r.x,y:r.y,button:'left',buttons:0,clickCount:1}); await wait(180) }
async function shot(name) { const { data } = await send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}); const path=join(evidenceDir,name); await writeFile(path,Buffer.from(data,'base64')); screenshots.push(path) }
async function snap() { return evaluate(`(()=>{const $=s=>document.querySelector(s);const canvases=[...document.querySelectorAll('canvas')].map(c=>({w:c.width,h:c.height,display:getComputedStyle(c).display}));const d=window.__singleModeLineApp;const p=window.__demoApp;return {hash:location.hash,nav:$('.nav-btn.active')?.innerText.trim(),tabs:[...document.querySelectorAll('.demo-hub-tab')].map(x=>({text:x.innerText.trim(),selected:x.getAttribute('aria-selected')})),demo:!!$('.demo-page'),single:!!$('[data-single-line-view]'),singleTime:d?.simulation?.().time??null,paused:d?.simulation?.().paused??null,canvasCount:canvases.length,canvases,singleState:d?.simulation?.()||null,demoMode:p?.mode?.value||p?.mode||null,body:document.body.innerText}})()` ) }
try {
  if (!edgePath) throw new Error('未找到 Edge，可设置 RGV_EDGE_PATH')
  setTimeout(() => { report.error = 'global watchdog deadline'; void writeFile(join(evidenceDir, 'browser-verify.json'), JSON.stringify(report, null, 2) + '\n'); browser?.kill(); void vite?.close(); stub?.close(); process.exit(1) }, 150000).unref()
  await mkdir(evidenceDir,{recursive:true})
  stub=createHttpServer((req,res)=>{const path=new URL(req.url,'http://127.0.0.1').pathname;const body=path==='/api/status'?{version:'demo-split-offline-stub',tcp:{listening:false},uptimeSeconds:1}:path==='/api/devices/bindings'||path==='/api/connections'?[]:path==='/api/assistant/state'?{sessions:[],maxSessions:4}:path==='/api/protocols'?{profiles:[]}:{};res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body))})
  stub.on('upgrade',(req,sock)=>{const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();const accept=createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);stubSockets.push(sock);sock.on('close',()=>stubSockets=stubSockets.filter(s=>s!==sock))})
  await new Promise(ok=>stub.listen(0,'127.0.0.1',ok));const stubPort=stub.address().port;const port=await freePort();vite=await createViteServer({root:webRoot,logLevel:'error',server:{host:'127.0.0.1',port,strictPort:true,proxy:{'/api':{target:`http://127.0.0.1:${stubPort}`},'/ws':{target:`ws://127.0.0.1:${stubPort}`,ws:true}},watch:{ignored:['**/.tmp-build/**','**/node_modules/**']}}});await vite.listen()
  const cdpPort=await freePort();profileDir=await mkdtemp(join(tmpdir(),'rgv-demo-split-edge-'));browser=spawn(edgePath,['--headless=new',`--remote-debugging-port=${cdpPort}`,`--user-data-dir=${profileDir}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding','--hide-scrollbars','--window-size=1440,900','--force-device-scale-factor=1','--enable-webgl','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader','about:blank'],{stdio:'ignore',windowsHide:true})
  const page=await waitFor(async()=>{try{return await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then(r=>r.json()).then(a=>a.find(t=>t.type==='page'))}catch{return null}},'CDP page');socket=new WebSocket(page.webSocketDebuggerUrl)
  await Promise.race([new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true})}),deadline(12000,'CDP websocket open')]);socket.addEventListener('message',event=>{const m=JSON.parse(String(event.data));if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.fail(new Error(m.error.message)):p.ok(m.result)}return}if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')consoleErrors.push(m.params.args.map(x=>x.value||x.description||'').join(' '));for(const fn of listeners.get(m.method)||[])fn(m.params)})
  await Promise.race([send('Page.enable'),deadline(10000,'Page.enable')]);await Promise.race([send('Runtime.enable'),deadline(10000,'Runtime.enable')]);await Promise.race([send('Log.enable'),deadline(10000,'Log.enable')]);await Promise.race([send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false}),deadline(10000,'viewport')])
  const load=()=>new Promise(ok=>{const a=listeners.get('Page.loadEventFired')||[];a.push(ok);listeners.set('Page.loadEventFired',a)})
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/#/demo?scene=single`})
  let s=await waitFor(async()=>{const x=await snap();return x.single&&x.singleTime!==null&&x.canvasCount>=1?x:null},'single scene mount')
  check('直接打开 scene=single 保留 query 并选中齿轮线',s.hash==='#/demo?scene=single'&&s.tabs[1]?.selected==='true'&&s.nav?.includes('3D 演示'),JSON.stringify({hash:s.hash,tabs:s.tabs,nav:s.nav}));check('齿轮线实际创建非零 WebGL canvas',s.canvases.some(c=>c.w>400&&c.h>250),JSON.stringify(s.canvases));await shot('01-demo-single-direct.png')
  const gearState = () => evaluate('(()=>{const d=window.__singleModeLineApp;return {cars:d.vehicles(),tracks:d.tracks(),camera:d.camera(),sim:d.simulation()}})()')
  const first = await gearState()
  check('保留双车入口，原单模线指向齿轮线', s.tabs[0].text === '摩擦线' && s.tabs[1].text === '齿轮线')
  check('两长轨及两端头使用同向齿条板', first.tracks.length === 4 && first.tracks.every(t => t.plate === 'pin-rack' && t.pins > 0 && t.yaw === Math.PI / 2))
  check('11 辆齿轮版单车头', first.cars.length === 11 && first.cars.every(c => c.inScene && c.groupName === 'rgv-pin-rack-vehicle' && Number.isFinite(c.pinionAngle)))
  await click('[data-single-action="drive"]')
  await click('[data-single-action="pause"]')
  const stopped = await gearState()
  await wait(350)
  const again = await gearState()
  check('啮合近景跟随 01 车', stopped.camera.view === 'drive' && stopped.camera.distance > 0 && Math.abs(stopped.camera.target[0] - stopped.cars[0].position[0]) < 1e-6)
  check('暂停时位置及齿相冻结', stopped.sim.paused && JSON.stringify(stopped.cars) === JSON.stringify(again.cars))
  await shot('01-gear-detail.png')
  await click('[data-single-action="reset"]')
  await click('[data-single-action="global"]')
  const reset = await gearState()
  check('复位恢复运行及整车视图', !reset.sim.paused && reset.camera.view === 'global' && reset.camera.distance > 6)
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  await wait(300)
  const visibleRatio = () => evaluate('(()=>{const r=document.querySelector("[data-single-canvas] canvas").getBoundingClientRect();return (Math.min(innerHeight,r.bottom)-Math.max(0,r.top))/r.height})()')
  check('窄屏统计默认收起，八成以上画布可见',await visibleRatio()>=.8 && await evaluate('!document.querySelector(".single-metrics").offsetHeight'))
  await click('[data-single-action="drive"]');await click('[data-single-action="pause"]')
  check('近景暂停后仍能看见八成画布',await visibleRatio()>=.8 && (await gearState()).sim.paused)
  await click('[data-single-action="pause"]');await click('[data-single-action="global"]')
  await click('.metrics-toggle')
  check('统计可重新展开',await evaluate('document.querySelector(".single-metrics").offsetHeight>0'))
  await click('.metrics-toggle')
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
  const singleTime=s.singleState?.time;await click('.demo-hub-tab:nth-child(1)');s=await snap();check('切回双车后 URL 与 tab 同步，齿轮线容器保留',s.hash==='#/demo'&&s.tabs[0]?.selected==='true'&&s.canvases.length>=2,JSON.stringify({hash:s.hash,tabs:s.tabs,canvases:s.canvases,paused:s.singleState?.paused,singleTime:s.singleState?.time,previous:singleTime}));await wait(700);const paused=await snap();check('隐藏的齿轮线仿真时间不推进',paused.singleState?.time===s.singleState?.time,JSON.stringify({before:s.singleState?.time,after:paused.singleState?.time}));await shot('02-demo-builtin.png')
  await click('.demo-hub-tab:nth-child(2)');s=await snap();check('切回齿轮线仍复用已挂载场景且 canvas 数量不增加',s.hash==='#/demo?scene=single'&&s.tabs[1]?.selected==='true'&&s.canvasCount===paused.canvasCount&&s.singleState?.paused===false,JSON.stringify({hash:s.hash,canvasCount:s.canvasCount,previous:paused.canvasCount}));
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/#/mapeditor`});s=await waitFor(async()=>{const x=await snap();return x.nav?.includes('地图编辑')&&x.body.includes('编辑地图')?x:null},'map editor mount');check('地图编辑导航保留编辑与静态预览/试运行入口',s.nav?.includes('地图编辑')&&s.body.includes('编辑地图')&&s.body.includes('3D 预览')&&s.body.includes('试运行当前拼装'),JSON.stringify({nav:s.nav,text:s.body.slice(0,800)}));await shot('03-map-editor.png')
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/#/singleline`});s=await waitFor(async()=>{const x=await snap();return x.hash==='#/demo?scene=single'&&x.single&&x.tabs[1]?.selected==='true'?x:null},'legacy route');check('旧 #/singleline 重定向到齿轮线兼容入口且不新增导航项',s.hash==='#/demo?scene=single'&&s.nav?.includes('3D 演示')&&s.tabs[1]?.selected==='true',JSON.stringify({hash:s.hash,nav:s.nav}));await shot('04-legacy-route.png')
  report.status=checks.every(c=>c.passed)&&exceptions.length===0?'passed':'failed';report.url=`http://127.0.0.1:${port}`;report.viewport='1440x900';report.stub='loopback-only echo; no backend/device';report.checkCount=checks.length;await writeFile(join(evidenceDir,'browser-verify.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,checks,exceptions,consoleErrors,screenshots,report:join(evidenceDir,'browser-verify.json')},null,2));if(report.status!=='passed')process.exitCode=1
} catch(error) { report.error=error?.stack||String(error);await mkdir(evidenceDir,{recursive:true});await writeFile(join(evidenceDir,'browser-verify.json'),JSON.stringify(report,null,2)+'\n');console.error(report.error);process.exitCode=1 }
finally { for(const p of pending.values()){clearTimeout(p.timer);p.fail(new Error('cleanup'))};try{socket?.close()}catch{};for(const s of stubSockets)try{s.destroy()}catch{};if(browser&&!browser.killed){browser.kill();await new Promise(ok=>browser.once('exit',ok))};if(vite)await vite.close();if(stub)await new Promise(ok=>stub.close(ok));if(profileDir)await rm(profileDir,{recursive:true,force:true,maxRetries:5,retryDelay:300}) }
