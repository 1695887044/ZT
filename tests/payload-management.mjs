// 从项目根运行 node tests/payload-management.mjs <隔离构建的网页目录>。仅使用临时测试密钥和回环端口。
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { constants, generateKeyPairSync, sign } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { request as http } from 'node:http'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, cpSync, existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { checkExternalPayload } from '../web/engineering/validate.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const site = resolve(process.argv[2])
assert.ok(existsSync(join(site, 'index.html')))
mkdirSync('.build-tmp',{ recursive:true })
const work = mkdtempSync(resolve('.build-tmp/plugin-check-'))
const home = join(work, '客户 测试')
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pub = join(work,'test.pub')
writeFileSync(pub, publicKey.export({ format:'pem', type:'spki' }))
execFileSync('dotnet', ['build','src/RgvCollector/RgvCollector.csproj','-c','Release','--artifacts-path', work,
  '-p:RgvSeparateWeb=true','-p:RgvPluginPublicKey='+pub,'-p:NuGetAudit=false','-p:RestoreSources='+work], { stdio:'inherit', windowsHide:true })
const exe = join(work,'bin/RgvCollector/release/RgvCollector.exe')
const port = async () => {
  const listener = createServer().listen(0,'127.0.0.1')
  await once(listener,'listening')
  const value = listener.address().port
  listener.close()
  return value
}
const web = { port:await port(), listenAddress:'127.0.0.1', allowLan:false }
const tcp = { port:await port(), listenAddress:'127.0.0.1' }
assert.notEqual(web.port,tcp.port)
const base = 'http://127.0.0.1:'+web.port
const root = base+'/api/payload-plugins', url = root+'/management'
cpSync(site, join(home,'wwwroot'), {recursive:true})
for (const dir of ['config','payloads']) mkdirSync(join(home,dir))
writeFileSync(join(home,'config/service.json'),JSON.stringify({web,tcp}))
writeFileSync(join(home,'payloads/old.payload.js'),'throw Error("旧脚本不应执行")')
const part = JSON.parse(readFileSync('web/engineering/plugins/xyz-stage.json','utf8'))
part.id = part.display.previewId = 'fixture'
part.compatibility.hostIds = ['rgv-dual']
part.name = '安装测试台'
checkExternalPayload(part)
const module = readFileSync('deploy/payloads/xyz-stage.payload.js','utf8').replace('xyz-stage','fixture').replace('三轴取放台',part.name)
function pkg(version, extra = {}) {
  const content = Buffer.from(JSON.stringify({ format:'rgv.payload/1', platformMajor:1, version, notes:'回环测试', part,
    module:Buffer.from(module).toString('base64'), ...extra }))
  return JSON.stringify({content:content.toString('base64'), signature:sign('sha256', content,
    {key:privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64')})
}
const request = async (body, status, headers={}) => {
  const r = await fetch(url,{ method:'POST',body:JSON.stringify(body),headers:{ 'Content-Type':'application/json','X-Rgv-Plugin':'1',...headers } })
  const data = await r.json()
  assert.equal(r.status,status,JSON.stringify(data))
  return data
}
const list = async () => (await fetch(url)).json()
let child, browser
async function start() {
  child = spawn(exe,['--home='+home],{ windowsHide:true, cwd:home, stdio:'inherit' })
  for (let i=0; i<100; i++) {
    assert.equal(child.exitCode,null)
    try { if ((await (await fetch(base+'/api/status')).json()).processId === child.pid) return } catch {}
    await delay(150)
  }
  throw Error('服务启动失败')
}
async function stop() {
  if (child && child.exitCode == null && !child.signalCode) {
    const exit = once(child,'exit')
    child.kill()
    await exit
  }
}
try {
  await start()
  const initial = await list()
  assert.equal(initial.local,true)
  assert.deepEqual(initial.items.map(x=>x.plugin.id),['side-lift','xyz-stage'])
  assert.equal(initial.alerts[0].file,'old.payload.js')
  assert.equal((await fetch(root+'/old.payload.js')).status,404)
  await request({action:'preview',package:'{}'},400)
  await request({action:'preview',package:pkg('1.0.0',{platformMajor:2})},400)
  await request({action:'preview',package:pkg('1.0.0',{part:{...part,compatibility:{hostIds:['rgv-single-head']}}})},400)
  await request({action:'disable',id:'side-lift',expected:initial.items[0].revision},400)
  await request({},403,{'X-Rgv-Plugin':'0'})
  await request({},403,{Origin:'http://example.invalid'})
  const remoteHost = await new Promise((ok,fail) => {
    const req = http(url,{method:'POST', headers:{Host:'example.invalid','X-Rgv-Plugin':'1','Content-Type':'application/json'}},res => {
      res.resume()
      ok(res.statusCode)
    })
    req.on('error',fail).end('{}')
  })
  assert.equal(remoteHost,403)
  const preview = { action:'preview', package:pkg('1.0.0') }
  const altered = JSON.parse(preview.package)
  altered.content = Buffer.from('changed').toString('base64')
  await request({ action:'preview', package:JSON.stringify(altered) },400)
  console.log('PASS 内置、旧版隔离、签名、宿主、跨源与平台版本')
  browser = await chromium.launch({executablePath:process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
  const page = await browser.newPage({viewport:{width:1366,height:768}})
  const errors = []
  page.on('pageerror', e=>errors.push(e.message))
  page.setDefaultTimeout(8000)
  const button = name => page.getByRole('button',{name,exact:true}).click()
  const upload = (data) => page.locator('input[type=file]').setInputFiles({ name:'test.rgvplugin', mimeType:'application/octet-stream', buffer:Buffer.from(data) })
  const wait = text => page.getByText(text,{exact:false}).first().waitFor()
  await page.goto(base+'/#/plugins')
  await wait('旧版独立脚本')
  await upload('{}')
  await wait('签名无效')
  await upload(preview.package)
  await wait('签名及平台兼容性校验通过')
  assert.equal((await list()).items.length,2)
  await button('取消')
  await page.locator('.plugins dialog').waitFor({ state:'detached' })
  await upload(preview.package)
  await button('确认安装')
  await wait('已安装「')
  const v1 = (await list()).items[2]
  assert.equal(await (await fetch(root+'/fixture.payload.js?v='+v1.plugin.version)).text(),module)
  await request(preview,400)
  await button('停用')
  await button('确认停用')
  await wait('已停用「')
  assert.equal((await fetch(root+'/fixture.payload.js')).status,404)
  await request({ action:'enable',id:'fixture',expected:v1.revision },400)
  await upload(pkg('1.0.1'))
  await button('确认升级')
  await wait('已升级「')
  assert.equal((await list()).items[2].enabled,false)
  await button('启用')
  await button('确认启用')
  await wait('已启用「')
  assert.equal((await fetch(root+'/fixture.payload.js?v='+v1.plugin.version)).status,404)
  await page.screenshot({path:join(work,'plugins.png')})
  await page.setViewportSize({ width:390,height:844 })
  await button('恢复到 1.0.0')
  await button('确认恢复')
  await wait('已恢复「')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  await browser.close()
  await stop()
  await start()
  assert.equal((await list()).items[2].plugin.release,'1.0.0')
  assert.equal((await (await fetch(root)).json()).length,3)
  console.log('PASS Edge 导入、取消、升级、启停、冲突、窄屏恢复、重启后重读',work)
} finally { await browser?.close(); await stop() }
