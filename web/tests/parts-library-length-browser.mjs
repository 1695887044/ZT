import { spawn } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as netServer } from 'node:net'
import { createServer as httpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', `2026-12-22-parts-length-browser-${Date.now()}`)
const edge = ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(existsSync)
const freePort = () => new Promise(ok => { const s=netServer(); s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))}) })
const wait = ms => new Promise(r=>setTimeout(r,ms))
const checks=[]; const check=(name,ok,detail='')=>checks.push({name,passed:!!ok,detail:String(detail)})
let seq=0,sock,vite,browser,profile,stub
const consoleEntries=[],exceptions=[],stubSockets=[]
const pending=new Map()
const send=(method,params={})=>new Promise((ok,fail)=>{const id=++seq;const t=setTimeout(()=>{pending.delete(id);fail(new Error(`timeout ${method}`))},30000);pending.set(id,{ok,fail,t});sock.send(JSON.stringify({id,method,params}))})
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value}
const info=()=>evaluate('window.__partsLibraryApp?.info()')
const ui=()=>evaluate(`(() => ({ id: window.__partsLibraryApp?.info()?.selectedId, detail: document.querySelector('.parts-status-detail')?.innerText||'', input: document.querySelector('[data-testid="track-length"]')?.value||null, min: document.querySelector('[data-testid="track-length"]')?.min||null, max: document.querySelector('[data-testid="track-length"]')?.max||null, count: document.querySelectorAll('[data-testid="track-length"]').length, cards: [...document.querySelectorAll('.part-card')].map(x=>x.dataset.partId), errors: document.querySelector('.parts-error')?.innerText||'' }))()`)
const click=async sel=>evaluate(`document.querySelector(${JSON.stringify(sel)})?.click()`)
const setValue=async val=>evaluate(`(()=>{const e=document.querySelector('[data-testid="track-length"]');if(!e)return false;e.value=${JSON.stringify(String(val))};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)
const screenshot=async name=>{const r=await send('Page.captureScreenshot',{format:'png',fromSurface:true});await writeFile(join(out,name),Buffer.from(r.data,'base64'))}
const waitFor=async(fn,label,ms=12000)=>{const start=Date.now();while(Date.now()-start<ms){const v=await fn();if(v)return v;await wait(80)}throw Error(`timeout ${label}`)}
try {
 if(!edge) throw Error('Edge not found')
 await mkdir(out,{recursive:true})
 stub=httpServer((req,res)=>{const path=new URL(req.url,'http://127.0.0.1').pathname;const body=path==='/api/status'?{version:'length-offline-stub',tcp:{listening:false,runtimePort:null},uptimeSeconds:42}:path==='/api/devices/bindings'||path==='/api/connections'?[]:path==='/api/assistant/state'?{sessions:[],maxSessions:4}:path==='/api/protocols'?{profiles:[]}:{};res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body))})
 stub.on('upgrade',(req,s)=>{const key=req.headers['sec-websocket-key'];if(!key)return s.destroy();s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);stubSockets.push(s);s.on('error',()=>{})})
 await new Promise(ok=>stub.listen(0,'127.0.0.1',ok));const stubPort=stub.address().port
 const port=await freePort(); vite=await createViteServer({root:webRoot,logLevel:'error',server:{watch:{ignored:['**/.build-tmp/**','**/.build-tmp*/**','**/node_modules/**']},host:'127.0.0.1',port,strictPort:true,proxy:{'/api':{target:`http://127.0.0.1:${stubPort}`},'/ws':{target:`ws://127.0.0.1:${stubPort}`,ws:true}}}}); await vite.listen()
 const cdp=await freePort(); profile=join(tmpdir(),`parts-length-edge-${Date.now()}`)
 browser=spawn(edge,['--headless=new',`--remote-debugging-port=${cdp}`,`--user-data-dir=${profile}`,'--no-first-run','--disable-extensions','--window-size=1440,900','--enable-webgl','--ignore-gpu-blocklist','--use-angle=swiftshader', 'about:blank'],{stdio:['ignore','ignore','ignore'],windowsHide:true})
 let page
 for(let i=0;i<100&&!page;i++){try{page=(await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find(x=>x.type==='page')}catch{};if(!page)await wait(100)}
 if(!page)throw Error('CDP page unavailable')
 sock=new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok,fail)=>{sock.addEventListener('open',ok,{once:true});sock.addEventListener('error',fail,{once:true})}); sock.addEventListener('message',raw=>{const m=JSON.parse(String(raw.data));if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.t);m.error?p.fail(Error(m.error.message)):p.ok(m.result)};if(m.method==='Runtime.consoleAPICalled')consoleEntries.push({type:m.params.type,text:m.params.args.map(a=>a.value??a.description??'').join(' ')});if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);if(m.method==='Log.entryAdded')consoleEntries.push(m.params.entry)})
 await send('Page.enable'); await send('Runtime.enable');await send('Log.enable'); await send('Page.navigate',{url:`http://127.0.0.1:${port}/#/parts`}); await waitFor(async()=> (await info())?.frames>0,'部件库首帧',30000)
 await evaluate('window.scrollTo(0,0)')
 const tracks=['track-straight','track-translation','track-dual-transfer','track-rot90','track-lift','track-end-transfer','track-flip']
 for(const id of tracks){
   await click(`.part-card[data-part-id="${id}"]`); await wait(500); const before=await info(); const u=await ui();
   check(`${id} 显示长度输入`,!!u.input&&u.count===1,JSON.stringify(u))
   check(`${id} 默认读数可见`,u.detail.length>0,u.detail)
   const old=before.built; const value=id==='track-flip'? '521.25' : id==='track-rot90' ? '1150' : '760'; await setValue(value); await wait(500); const after=await info(); const u2=await ui();
   check(`${id} 自定义长度提交后仅重建一次`,after.built===old+1,JSON.stringify({old,after:after.built}))
   check(`${id} 状态显示实际读数`,u2.detail.includes(value),u2.detail)
   const now=after.built; await setValue(value); await wait(300); const same=await info(); check(`${id} 重复同值不重建`,same.built===now,`${now}->${same.built}`)
   const bad=u2.input; for(const badValue of ['1','',...(u2.max?[String(Number(u2.max)+1)]:[])]){await setValue(badValue); await wait(160); const invalid=await info(); const uiBad=await ui(); check(`${id} 无效值 ${JSON.stringify(badValue)} 恢复且不重建`,invalid.built===now&&uiBad.input===bad,JSON.stringify({built:invalid.built,input:uiBad.input,detail:uiBad.detail}))}
   const action={ 'track-dual-transfer':['to-b','to-a'], 'track-translation':['to-b','to-a'], 'track-rot90':['to-90','to-0'], 'track-lift':['to-lower','to-upper'], 'track-end-transfer':['to-b','to-a'], 'track-flip':['flip-reverse','reset']}[id]
   if(action){
      const start=await info();await click(`.parts-actions [data-action="${action[0]}"]`);await waitFor(async()=>{const x=await info();return x.moving},`${id} motion start`);const mid=await info();await waitFor(async()=>!(await info()).moving,`${id} motion stop`);const done=await info();
      check(`${id} 自定义长度后动作正常且无重建`,done.built===now&&done.status.detail.includes(value)&&done.status.detail!==start.status.detail,JSON.stringify({start:start.status,mid:mid.status,done:done.status,flip:done.flip}))
      if(id==='track-flip')check('翻转仍为原位 -180 度、无轨下送出',done.flip?.state==='invertedReady'&&done.flip?.angleDeg<=-179.9&&done.flip?.vehicleZ===0,JSON.stringify(done.flip))
      await click(`.parts-actions [data-action="${action[1]}"]`);await wait(180);await waitFor(async()=>!(await info()).moving,`${id} return stop`);const back=await info();check(`${id} 返程/复位保留自定义读数`,back.built===now&&back.status.detail.includes(value),JSON.stringify(back.status))
   }else check('普通直轨没有运动按钮',!before.actionIds.some(x=>!['reset-view','auto-rotate'].includes(x)),JSON.stringify(before.actionIds))
 }
 for(const family of ['curve','rotation']) {
   await click('[data-part-family="'+family+'"]')
   for (const [key,hand] of [['A','left'],['B','right']]) {
     const id='track-'+family+'-'+hand
     await click('[data-part-variant="'+key+'"]');await wait(350)
     const u=await ui()
     check(id+' 非直轨不显示长度控件',u.id===id&&u.input===null&&u.count===0,JSON.stringify(u))
   }
 }
 await click('.part-card[data-part-id="track-straight"]'); await wait(350);check('切换回普通直轨恢复1200默认、不串值',(await ui()).input==='1200',JSON.stringify(await ui()));await setValue('888.5');await wait(250);await screenshot('01-track-straight-custom-length.png'); await click('.part-card[data-part-id="track-flip"]'); await wait(350);check('切换回翻转轨恢复520.8默认、不串值',(await ui()).input==='520.8',JSON.stringify(await ui())); await screenshot('02-track-flip-default-length.png')
 const sm=await evaluate('window.__partsLibraryApp.sample()');check('真实WebGL画布非空',sm?.stddev>2&&sm?.width>400,JSON.stringify(sm))
 const final=await ui(); check('页面模型错误为空',!final.errors,final.errors)
 check('控制台 error 与未捕获异常为空',!exceptions.length&&!consoleEntries.some(x=>['error','assert'].includes(x.type)||x.level==='error'),JSON.stringify({consoleEntries,exceptions}))
 const report={status:checks.every(x=>x.passed)?'passed':'failed',checks,consoleEntries,exceptions,screenshots:['01-track-straight-custom-length.png','02-track-flip-default-length.png']}; await writeFile(join(out,'length-browser-report.json'),JSON.stringify(report,null,2)); console.log(JSON.stringify({out,status:report.status,total:checks.length,passed:checks.filter(x=>x.passed).length,failed:checks.filter(x=>!x.passed),warnings:consoleEntries.filter(x=>x.level==='warning')},null,2)); process.exitCode=report.status==='passed'?0:1
} catch(e){console.error(e.stack||e);process.exitCode=1} finally {try{sock?.close()}catch{}try{browser?.kill()}catch{}for(const s of stubSockets)s.destroy();try{await new Promise(ok=>stub?stub.close(ok):ok())}catch{}try{await vite?.close()}catch{}try{if(profile)await rm(profile,{recursive:true,force:true})}catch{}}
