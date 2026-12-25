import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview as createViteServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const lines = process.argv.includes('--lines')
const cad = process.argv.includes('--cad')
const cadBlocks = process.argv.includes('--cad-blocks')
const engineering = process.argv.includes('--engineering')
const rfid = process.argv.includes('--rfid')
const railPlate = process.argv.includes('--rail-plate')
const translationInsertion = process.argv.includes('--translation-insertion')
const evidenceDir = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', process.env.RGV_EVIDENCE_DIR || (translationInsertion ? '2026-12-24-translation-insertion' : engineering ? 'ai-engineering-v1' : cad ? 'rgv-cad-v1' : lines ? 'map-lines' : railPlate ? '2026-12-22-rail-plate' : rfid ? '2026-12-22-rfid-install' : '2026-12-22-attachment-install'))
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
try {
  if (!edgePath) throw new Error('未找到 Edge，可设置 RGV_EDGE_PATH')
  setTimeout(() => { report.error = 'global watchdog deadline'; void writeFile(join(evidenceDir, 'browser-verify.json'), JSON.stringify(report, null, 2) + '\n'); browser?.kill(); void vite?.close(); stub?.close(); process.exit(1) }, 150000).unref()
  await mkdir(evidenceDir,{recursive:true})
  await mkdir(join(webRoot,'..','.build-tmp'),{recursive:true})
  stub=createHttpServer((req,res)=>{const path=new URL(req.url,'http://127.0.0.1').pathname;const body=path==='/api/status'?{version:'attachment-offline-stub',tcp:{listening:false},uptimeSeconds:1}:path==='/api/devices/bindings'||path==='/api/connections'||path==='/api/twin/projects'?[]:path==='/api/assistant/state'?{sessions:[],maxSessions:4}:path==='/api/protocols'?{profiles:[]}:{};res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body))})
  stub.on('upgrade',(req,sock)=>{const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();const accept=createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);stubSockets.push(sock);sock.on('close',()=>stubSockets=stubSockets.filter(s=>s!==sock))})
  await new Promise(ok=>stub.listen(0,'127.0.0.1',ok));const stubPort=stub.address().port;const port=await freePort();vite=await createViteServer({root:webRoot,configFile:false,build:{outDir:process.env.RGV_TEST_DIST || '../src/RgvCollector/wwwroot'},logLevel:'error',preview:{host:'127.0.0.1',port,strictPort:true,proxy:{'/api':{target:`http://127.0.0.1:${stubPort}`},'/ws':{target:`ws://127.0.0.1:${stubPort}`,ws:true}}}})
  const cdpPort=await freePort();profileDir=await mkdtemp(join(webRoot,'..','.build-tmp','rgv-attachment-edge-'));browser=spawn(edgePath,['--headless=new',`--remote-debugging-port=${cdpPort}`,`--user-data-dir=${profileDir}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding','--hide-scrollbars','--window-size=1440,900','--force-device-scale-factor=1','--enable-webgl','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader','about:blank'],{stdio:'ignore',windowsHide:true})
  const page=await waitFor(async()=>{try{return await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then(r=>r.json()).then(a=>a.find(t=>t.type==='page'))}catch{return null}},'CDP page');socket=new WebSocket(page.webSocketDebuggerUrl)
  await Promise.race([new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true})}),deadline(12000,'CDP websocket open')]);socket.addEventListener('message',event=>{const m=JSON.parse(String(event.data));if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.fail(new Error(m.error.message)):p.ok(m.result)}return}if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')consoleErrors.push(m.params.args.map(x=>x.value||x.description||'').join(' '));for(const fn of listeners.get(m.method)||[])fn(m.params)})
  await Promise.race([send('Page.enable'),deadline(10000,'Page.enable')]);await Promise.race([send('Runtime.enable'),deadline(10000,'Runtime.enable')]);await Promise.race([send('Log.enable'),deadline(10000,'Log.enable')]);await Promise.race([send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false}),deadline(10000,'viewport')])
  await send('Page.navigate',{url:'http://127.0.0.1:'+port+'/#/mapeditor'})
  const count = s => evaluate('document.querySelectorAll('+JSON.stringify(s)+').length')
  const attr = (s,prop) => evaluate('document.querySelector('+JSON.stringify(s)+').'+prop)
  const rect = s => attr(s,'getBoundingClientRect().toJSON()')
  const input = async (s,value) => {await evaluate('(()=>{let e=document.querySelector('+JSON.stringify(s)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("input", {bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))})()');await wait(120)}
  const position = async (x,y,dx=0,dy=0,modifiers=0) => {
    const mouse = (type,x,y,buttons)=>send('Input.dispatchMouseEvent',{type,x,y,modifiers,button:buttons||type==='mouseReleased'?'left':'none',buttons,clickCount:1})
    await mouse('mouseMoved',x,y,0); await wait(80); await mouse('mousePressed',x,y,1)
    if (dx||dy) for(let i=1;i<=5;i++) await mouse('mouseMoved',x+dx*i/5,y+dy*i/5,1)
    await mouse('mouseReleased',x+dx,y+dy,0);await wait(190)
  }
  const key = async (key,modifiers=0) => {
    for(const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:key==='Escape'?27:key==='Delete'?46:key.toUpperCase().charCodeAt(0)})
    await wait(180)
  }
  const tool = kind => click('[data-install-kind="'+kind+'"]')
  const side = name => click('[data-install-side="'+name+'"]')
  const offset = '[data-install-offset]'
  const apply = '[data-install-apply]'
  const open = '[data-open-install]'
  const stage = '.install canvas'
  await waitFor(()=>count('.me-svg'),'map editor',15000)
  await wait(650)
  listeners.set('Page.javascriptDialogOpening', [e=>{
    const replacing = e.type === 'confirm' && e.message.includes('会替换当前地图、线路和信息牌')
    if (replacing || ((cad || cadBlocks) && e.type==='beforeunload')) void send('Page.handleJavaScriptDialog',{accept:true})
  }])
  if (cadBlocks) {
    const { testBlocks } = await import('./map-blocks-checks.mjs')
    await testBlocks({ check, evaluate, count, wait, waitFor, input, attr, shot, click, send, webRoot, profileDir })
  } else if (engineering) {
    const { testEngineering } = await import('./engineering-browser-checks.mjs')
    await testEngineering({ check, evaluate, count, wait, waitFor, input, attr, shot, click, send })
  } else if (cad) {
    const { testCad } = await import('./map-cad-checks.mjs')
    await testCad({ click, check, evaluate, count, wait, waitFor, attr, shot, send, webRoot, profileDir })
  } else if (lines) {
    const { testLines } = await import('./map-lines-checks.mjs')
    await testLines({ click, check, evaluate, count, wait, waitFor, input, attr, rect, position, shot, send })
  } else if (translationInsertion) {
    const { testTranslationInsertion } = await import('./map-editor-translation-insertion-checks.mjs')
    await testTranslationInsertion({ click, input, key, send, wait, waitFor, check, position, count, attr, rect, shot })
  } else {
  await click('[data-show-tools]')
  await click(railPlate ? '[data-library-id="end-transfer"]' : '[data-library-id="straight"]')
  await click('.me-svg')
  await click('[data-show-properties]')
  await shot('01-entry.png')
  await click(open)
  await waitFor(()=>count('dialog[open] canvas'),'3D 安装窗口',8000)
  await wait(440)
  check((railPlate ? '端头切轨' : '直轨') + '打开安装视图',await count('dialog[open] canvas')===1)
  if (railPlate) {
    const { testRailPlate } = await import('./rail-plate-checks.mjs')
    await testRailPlate({ check, click, wait, count, attr, rect, position, input, evaluate, shot, tool, side, offset, stage, apply, open })
  } else if (rfid) {
    const { testRfidInstallation } = await import('./rfid-install-checks.mjs')
    await testRfidInstallation({ click, key, send, wait, waitFor, check, position, count, attr, rect, input, evaluate, shot })
  } else {
  await tool('rfid')
  const c=await rect(stage), x=c.x+c.width/2, y=c.y+c.height/2
  await position(x+0.18*c.width,y)
  check('高亮带点击安装 RFID',await count('[data-installed-id]')===1,await attr(offset,'value'))
  await shot('02-rfid.png')
  const prev = await attr(offset,'value')
  await position(x+0.18*c.width,y,-0.08*c.width)
  check('拖动 RFID 改变里程',Math.abs(Number(await attr(offset,'value'))-Number(prev))>60,prev+' -> '+await attr(offset,'value'))
  await input(offset,230.5)
  await tool('mark')
  await position(x,y)
  check('顶槽点击安装 Mark',await count('[data-installed-id]')===2,await attr(offset,'value'))
  await shot('03-mark.png')
  const closeup = '[data-install-view="close"]'
  await click(closeup)
  await shot('03a-mark-close.png')
  await tool('photoelectric')
  await side('right')
  await position(x+c.width*0.2,y+31)
  check('右侧安装支架和本体',await count('[data-installed-id]')===3,await attr(offset,'value'))
  await shot('04-right.png')
  await click(closeup)
  await shot('04a-sensor-close.png')
  await side('left')
  await click('[data-install-view="overview"]')
  await shot('05-overview.png')
  await side('right')
  await click(apply)
  check('提交三个附件',await count('.me-attachment')===3)
  await shot('06-map.png')
  const track = await rect('.me-track-group')
  const card = await rect('[data-attachment-id="rfid-1"]')
  check('二维附件和直轨对齐',Math.abs(card.x+card.width/2-track.x-track.width/2-25)<1 && card.y>track.y && card.y<track.bottom,JSON.stringify({track,card}))
  await click('[data-attachment-id="rfid-1"]')
  check('二维点击附件进入对应三维编辑',await attr('[data-install-id]','value')==='rfid-1')
  await click(closeup)
  await shot('06a-rfid-close.png')
  await key('Escape')
  await key('z',2)
  check('一次撤销清除本批附件',await count('.me-attachment')===0 && await count(open)===1)
  await key('y',2)
  check('重做恢复三个附件',await count('.me-attachment')===3)
  await click(open)
  await click('[data-installed-id="photoelectric-1"]')
  check('重新打开保留右侧',await count('[data-install-side="right"][aria-pressed=true]')===1)
  await input(offset,1300)
  check('拦截越界偏移',await attr(apply,'disabled'))
  await input(offset,910)
  await input('[data-install-id]','rfid-1')
  check('拦截重复编号',await attr(apply,'disabled'))
  await input('[data-install-id]','sensor-new')
  await click('[data-install-delete]')
  await key('Escape')
  check('删除后按 Esc 先确认，不直接丢弃草稿', await count('.draft-exit[open]')===1)
  await click('[data-draft-discard]')
  check('取消删除保留原数据',await count('.me-attachment')===3 && !await count('dialog[open]'))
  await click('[data-show-preview]')
  await wait(420)
  await shot('07-preview.png')
  check('切换整图静态预览',await attr('.demo-canvas canvas','clientWidth')>0)
  await click('.demo-mode button:first-child')
  await click('[data-show-files]')
  await input('[data-save-name-input]','安装检查')
  await click('[data-save-current]')
  await click('[data-new-blank-map]')
  await click('[aria-label="恢复存档 安装检查"]')
  check('本地存档恢复后保留三件附件',await count('.me-attachment')===3)
  const byText = async text => {await evaluate('[...document.querySelectorAll("button")].find(b=>b.innerText.trim()==='+JSON.stringify(text)+').click()'); await wait(190)}
  await byText('导入 / 导出')
  const jsonBox = 'textarea[aria-label="地图 JSON"]'
  const raw=await attr(jsonBox,'value')
  check('导出保留安装面和左右侧',raw.includes('rail-side') && raw.includes('right') && raw.includes('230.5'))
  await input(jsonBox,raw.replace('rfid-1','RFID-000012'))
  await byText('导入')
  check('再次导入可选中修改后的编号',await count('[data-attachment-id="RFID-000012"]')===1)
  await click('[data-show-properties]')
  await click('[data-attachment-id="RFID-000012"]')
  await wait(300)
  await key('Escape')
  await click('[data-add-marker="photoelectric"]')
  check('按种类直接进入待安装状态',await count('[data-install-confirm]')===1)
  await input(offset,456)
  await click('[data-install-confirm]')
  await click(apply)
  check('精确里程添加',await count('.me-attachment')===4)
  await click(open)
  await send('Emulation.setDeviceMetricsOverride',{width:750,height:900,deviceScaleFactor:1,mobile:false})
  await wait(480)
  await shot('08-narrow.png')
  check('窄屏安装界面未横溢',await attr('.install','scrollWidth')<=await attr('.install','clientWidth'))
  }
  }
  report.status=checks.every(c=>c.passed)&&exceptions.length===0&&consoleErrors.length===0?'passed':'failed';report.url=`http://127.0.0.1:${port}`;report.viewport='1440x900';report.stub='loopback-only echo; no backend/device';report.checkCount=checks.length;await writeFile(join(evidenceDir,'browser-verify.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,checks,exceptions,consoleErrors,screenshots,report:join(evidenceDir,'browser-verify.json')},null,2));if(report.status!=='passed')process.exitCode=1
} catch(error) { await shot('failure.png').catch(()=>{}); console.log(checks,exceptions,consoleErrors);report.error=error?.stack||String(error);await mkdir(evidenceDir,{recursive:true});await writeFile(join(evidenceDir,'browser-verify.json'),JSON.stringify(report,null,2)+'\n');console.error(report.error);process.exitCode=1 }
finally { for(const p of pending.values()){clearTimeout(p.timer);p.fail(new Error('cleanup'))};try{socket?.close()}catch{};for(const s of stubSockets)try{s.destroy()}catch{};if(browser&&!browser.killed){browser.kill();await new Promise(ok=>browser.once('exit',ok))};if(vite)await vite.close();if(stub)await new Promise(ok=>stub.close(ok));if(profileDir)await rm(profileDir,{recursive:true,force:true,maxRetries:5,retryDelay:300}) }
