// Launched by update-center.ps1 only. No system trust or Windows service changes.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { readFileSync, createReadStream, statSync, existsSync, readdirSync, writeFileSync, renameSync, mkdirSync, cpSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { request } from 'node:https'
import { setTimeout as sleep } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:net'

const [fixture, patch, browserFlag, fromVersion, toVersion] = process.argv.slice(2)
const work = resolve(fixture)
assert.equal(dirname(work), resolve('.build-tmp'))
assert.match(basename(work), /^center-test-[a-f0-9]+$/)
const app = join(work, '工程 测试'), center = join(app, 'update-center'), store = join(app, '.rgv-updates')
const json = p => JSON.parse(readFileSync(p, 'utf8'))
const service = json(join(app,'config/service.json')), settings = json(join(center,'settings.json'))
for (const entry of [service.web, service.tcp, settings]) assert.equal(entry.listenAddress, '127.0.0.1')
assert.equal(service.web.allowLan,false)
assert.equal(json(join(app,'config/plc.json')).enabled,false)
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex')
const mainURL = 'http://127.0.0.1:' + service.web.port
const url = 'https://127.0.0.1:' + settings.port
const tls = { ca:readFileSync(join(work,'server.pem')), passphrase:process.env.RGV_CENTER_PFX_PASSWORD }
const pfx = name => readFileSync(join(work, name + '.pfx'))
const headers = { Origin:url, 'X-Rgv-Update':'1' }
const children=[]
const start = (dir, name, args=[]) => {
  const child=spawn(join(dir,name+'.exe'),args,{cwd:dir,windowsHide:true,stdio:['ignore','pipe','pipe']})
  children.push(child)
  child.log=''
  for (const stream of [child.stdout,child.stderr]) stream.on('data',data=>{child.log=(child.log+data).slice(-4000)})
  child.on('error',e=>{child.log+=e.message})
  return child
}
async function waitFor(check, desc, count=160) {
  let last
  for(let i=0;i<count;i++) {
    try { const v=await check(); if(v) return v } catch(e) { last=e }
    await sleep(150)
  }
  throw Error(desc+' '+(last?.message||'')+' '+children.filter(c=>c.exitCode!=null).map(c=>c.log).join(' '))
}
function api(path, {method='GET', file, expect=200, cert='client', custom={}, plain=false}={}) {
  return new Promise((ok,fail)=>{
    const h={...(method==='POST'?headers:{}), ...custom}
    if(file) Object.assign(h,{'Content-Type':'application/octet-stream','Content-Length':statSync(file).size})
    const req=request(url+path,{ ...tls, pfx:cert?pfx(cert):undefined, method, headers:h, agent:false, timeout:35000 },res=>{
      let data=''
      res.setEncoding('utf8')
      res.on('data',b=>{data+=b})
      res.on('error',fail)
      res.on('end',()=>{
        try {
          assert.equal(res.statusCode,expect,path+' '+res.statusCode+' '+data.slice(0,240))
          ok(plain?data:data?JSON.parse(data):null)
        } catch(e) {fail(e)}
      })
    })
    req.on('error',fail)
    req.on('timeout',()=>req.destroy(Error('Request timed out')))
    if(file) createReadStream(file).on('error',fail).pipe(req); else req.end()
  })
}
const status=()=>api('/api/status')
const preview=(file,expect=200)=>api('/api/preview/upload',{file,method:'POST',expect})
const post=(path,expect=200,custom={},cert='client')=>api('/api/'+path,{method:'POST',expect,custom,cert})
const token=t=>({'X-Rgv-Confirm':t.token})
const approval=t=>({...token(t),'X-Rgv-Maintenance':'confirmed'})
const main=async(path='status',options={})=>{const res=await fetch(mainURL+'/api/'+path,{...options,signal:AbortSignal.timeout(3000)});assert.equal(res.status,200);return res.json()}
const waitDone=async id=>waitFor(async()=>{
  const s=await status(), entry=s.history.find(e=>e.id===id)
  if(s.busy || !entry || entry.state==='running' || !s.target) return false
  return s
},'job completion',500)
const done=async id=>{
  const s=await waitDone(id)
  assert.equal(s.history[0].state,'succeeded',JSON.stringify(s.history[0]))
  assert.ok(s.history[0].finished)
  assert.equal(s.history[0].actor.name,'Tester')
  return s
}
const files=()=>readdirSync(join(store,'center')).filter(f=>f.endsWith('.rgvupdate'))
let browser, manager
const openCenter=async()=>{
  manager=start(center,'RgvUpdateService')
  return waitFor(async()=>{const s=await status();return s.target && s},'mTLS listener startup')
}
async function stopCenter() {const exit=once(manager,'exit');manager.kill();await exit}
async function freePort(){const server=createServer().listen(0,'127.0.0.1');await once(server,'listening');const p=server.address().port;server.close();return p}
async function browserCheck() {
  const { chromium } = createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT || 'playwright')
  browser=await chromium.launch({channel:'msedge',headless:true})
  const context=await browser.newContext({ignoreHTTPSErrors:true,clientCertificates:[{origin:url,pfx:pfx('client'),passphrase:tls.passphrase}],viewport:{width:1320,height:900}})
  const errors=[]
  const page=await context.newPage()
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>errors.push(e.message))
  const mock=join(work,'platform-home');mkdirSync(join(mock,'config'),{recursive:true})
  cpSync(join(work,'site'),join(mock,'wwwroot'),{recursive:true})
  const web=await freePort(), tcp=await freePort()
  writeFileSync(join(mock,'config/service.json'),JSON.stringify({...service,web:{...service.web,port:web},tcp:{...service.tcp,port:tcp}}))
  writeFileSync(join(mock,'config/plc.json'),JSON.stringify({enabled:false,sources:[]}))
  const exeDir=join(work,'platform','bin','RgvCollector','release')
  start(exeDir,'RgvCollector',['--home='+mock])
  const entry='http://127.0.0.1:'+web
  await waitFor(async()=> (await fetch(entry+'/api/status')).ok,'portal startup')
  await page.goto(entry+'/#/upgrade')
  await page.getByText('尚未配置升级中心').waitFor()
  mkdirSync(join(mock,'update-center'))
  writeFileSync(join(mock,'update-center/settings.json'),JSON.stringify(settings))
  await page.getByRole('button',{name:'重新检查'}).click()
  const link=page.getByRole('link',{name:/打开升级中心/})
  await link.waitFor()
  assert.equal(await link.getAttribute('href'),url+'/?from=platform')
  const portalInfo=await (await fetch(entry+'/api/system/update-center')).json()
  assert.deepEqual(Object.keys(portalInfo).sort(),['address','configured','port'])
  await page.screenshot({path:join(work,'portal.png')})
  await link.click()
  await page.locator('#drop').waitFor()
  await page.screenshot({path:join(work,'center.png'),fullPage:true})
  await page.locator('#picker').setInputFiles(patch)
  await page.locator('#review').waitFor()
  assert.ok(await page.locator('#apply').isDisabled())
  await page.screenshot({path:join(work,'review.png'),fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true)
  await page.screenshot({path:join(work,'mobile.png'),fullPage:true})
  await page.reload()
  await page.locator('#review').waitFor()
  await page.locator('#confirm').check()
  await page.locator('#cancel').click()
  await page.locator('#drop').waitFor()
  assert.equal((await status()).preview,null)
  assert.deepEqual(errors,[])
  await context.close()
  console.log('PASS Edge portal, no config, HTTPS certificate, preview, consent, cancellation, mobile layout')
}
try {
  start(app,'RgvCollector',['--home='+app])
  const previous=await waitFor(async()=>{const s=await main();return s.tcp.listening && s},'collector startup')
  assert.equal(previous.version,fromVersion)
  await main('twin/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'保留项目'})})
  const initial=await openCenter()
  assert.equal(initial.target.version,fromVersion,JSON.stringify(initial.target))
  assert.equal(initial.target.mode,'免安装')
  assert.equal(initial.actor.name,'Tester')
  assert.equal(initial.platformPort,service.web.port)
  assert.match(await api('/',{plain:true}),/系统升级/)
  assert.match(await api('/update.js',{plain:true}),/选择/)
  await assert.rejects(api('/api/status',{cert:null}),e=>e.code==='ECONNRESET' || /certificate|socket hang up|tlsv13 alert/i.test(e.message))
  await post('preview/rollback',403,{Origin:'https://localhost'})
  await post('preview/rollback',403,{'X-Rgv-Update':'0'})
  await post('preview/rollback',400)
  await post('preview/start',400)
  console.log('PASS client certificate, same origin, action and target checks')
  const damaged=await preview(join(work,'damaged.rgvupdate'),400)
  assert.match(damaged.error,/文件校验失败/)
  assert.deepEqual(files(),[])
  assert.equal((await main()).processId,previous.processId)
  console.log('PASS invalid content rejected in preview, cleanup, no interruption')
  if(browserFlag==='True') await browserCheck()
  const before=hash(join(app,'config/service.json'))
  const pre=await preview(patch)
  assert.equal(pre.to,toVersion);assert.equal(pre.maintenance,true);assert.ok(pre.backupBytes>0)
  assert.equal(pre.source,undefined)
  assert.equal((await api('/api/status',{cert:'second'})).preview,null)
  await post('preview/rollback',409)
  await post('apply',409,approval(pre),'second')
  await post('apply',409,token(pre))
  await post('apply',409,{'X-Rgv-Confirm':'stale'})
  await post('cancel',200,token(pre));await post('apply',409,approval(pre))
  assert.deepEqual(files(),[])
  console.log('PASS reservation, owner, maintenance consent and single-use confirmation')
  const plan=await preview(patch)
  const job=await post('apply',202,approval(plan))
  await post('apply',409,approval(plan))
  const current=await done(job.id)
  assert.equal(current.target.version,toVersion);assert.deepEqual(files(),[])
  assert.equal(hash(join(app,'config/service.json')),before)
  const changed=await main()
  assert.notEqual(changed.processId,previous.processId);assert.equal(changed.version,toVersion);assert.equal(changed.tcp.listening,true)
  assert.ok((await main('twin/projects')).some(project=>project.name==='保留项目'))
  assert.equal(manager.exitCode,null)
  if (toVersion === '1.0.3') {
    assert.deepEqual(await main('system/update-center'),{configured:true,address:settings.listenAddress,port:settings.port})
    console.log('PASS upgraded platform publishes only the configured HTTPS endpoint')
  }
  const folder=readdirSync(store).find(d=>existsSync(join(store,d,'done')))
  assert.ok(existsSync(join(store,folder,'snapshot','data','twin.db')))
  console.log('PASS signed full upload '+fromVersion+' to '+toVersion+', new PID, TCP, independent status, backup and retained project')
  await preview(patch,400)
  await main('twin/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'升级后新建'})})
  const rollback=await post('preview/rollback')
  assert.equal(rollback.to,fromVersion)
  const back=await done((await post('apply',202,approval(rollback))).id)
  assert.equal(back.target.version,fromVersion)
  assert.ok((await main('twin/projects')).some(project=>project.name==='升级后新建'))
  console.log('PASS same version rejected, remote rollback retains new project')
  await stopCenter()
  const last=readdirSync(store).filter(d=>existsSync(join(store,d,'done'))).sort().at(-1)
  renameSync(join(store,last,'done'),join(store,last,'pending'))
  const journal=join(store,'center/history.json'), entries=json(journal)
  entries[0].state='running';writeFileSync(journal,JSON.stringify(entries))
  const restarted=await openCenter()
  assert.equal(restarted.target.recovery,true);assert.equal(restarted.history[0].state,'interrupted')
  const recovery=await post('preview/recover')
  const restored=await done((await post('apply',202,approval(recovery))).id)
  assert.equal(restored.target.version,toVersion);assert.equal(restored.target.recovery,false)
  assert.equal((await main()).tcp.listening,true)
  console.log('PASS persistent history, interruption detection, signed snapshot recovery and health checks')
} catch (e) {
  console.error(manager?.log?.slice(-2300));throw e
} finally {
  await browser?.close()
  if(manager && manager.exitCode==null) await stopCenter()
  for(const child of children){child.stdout.destroy();child.stderr.destroy();child.unref()}
}
