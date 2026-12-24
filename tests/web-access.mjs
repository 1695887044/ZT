// node tests/web-access.mjs [wwwroot]，仅使用临时目录和 127.0.0.1，保存开关后不在真实网卡启动。
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile, cp } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const host = '127.0.0.1'
const exe = process.env.RGV_TEST_EXE || resolve('src/RgvCollector/bin/Release/net9.0-windows/RgvCollector.exe')
await mkdir('.build-tmp', { recursive: true })
const home = await mkdtemp(resolve('.build-tmp/web-access-'))
console.log(home)
await mkdir(join(home,'config'))
if (process.argv[2]) await cp(resolve(process.argv[2]), join(home,'wwwroot'), { recursive: true })
async function freePort() {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  return port
}
const [webPort, tcpPort] = await Promise.all([freePort(), freePort()])
const base = 'http://' + host + ':' + webPort
const configFile = join(home,'config/service.json')
const initial = { web:{ listenAddress:host, port:webPort }, tcp:{ listenAddress:host, port:tcpPort } }
await writeFile(configFile, JSON.stringify(initial))
const child = spawn(exe, ['--home=' + home], { cwd:home, windowsHide:true, stdio:['ignore','pipe','pipe'] })
let browser, output = ''
for (const stream of [child.stdout, child.stderr]) stream.on('data', b => {output += b})
async function api(path, method='GET', body, status=200) {
  const r = await fetch(base + '/api/' + path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal(r.status,status,path + ' HTTP ' + r.status)
  return r.json()
}
try {
  for(let n=0;n<100;n++) {
    if (child.exitCode != null) throw Error(output)
    if (await api('status').catch(()=>false)) break
    await sleep(100)
  }
  const status = await api('status')
  assert.equal(status.home,home)
  assert.equal(status.web.runtimeAddress,host)
  assert.equal(status.web.runtimeLanAddresses,null)
  const cfg = await api('service/config')
  assert.equal(cfg.web.allowLan,false)
  const list = await api('system/network-interfaces')
  assert.ok(list.every(n=>!n.loopback && typeof n.isPrivate==='boolean'))
  const fw = await api('system/web-firewall')
  assert.equal(fw.port,webPort)
  assert.ok(Array.isArray(fw.profiles) || fw.reason === 'permission')
  console.log('PASS 只读防火墙检查，按实际端口返回',fw)
  const next = structuredClone(cfg)
  next.web.allowLan = true
  const saved = await api('service/config','PUT',next)
  assert.equal(saved.restartRequired,true)
  const persisted = JSON.parse(await readFile(configFile,'utf8'))
  assert.deepEqual(persisted.web,next.web)
  assert.deepEqual(persisted.tcp,cfg.tcp)
  assert.equal((await api('status')).web.runtimeLanAddresses,null)
  assert.equal((await api('status')).web.configAllowLan,true)
  await api('system/lan-check?address='+(list.find(n=>n.isPrivate)?.address || host),'POST',{},400)
  assert.equal((await api('service/config','PUT',cfg)).restartRequired,false)
  await api('service/config','PUT',{...cfg,web:{...cfg.web,port:65536}},400)
  await api('service/config','PUT',{...cfg,web:{...cfg.web,listenAddress:'bad-ip'}},400)
  assert.deepEqual((await api('service/config')).web,cfg.web)
  console.log('PASS 旧配置、保存和撤销、未生效地址禁用、无效地址和端口拦截、小车端口不变')
  if (process.argv[2]) {
    const { chromium }=createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT || 'playwright')
    browser=await chromium.launch({channel:'msedge', headless:true})
    const { testAccessPage }=await import('./web-access-page.mjs')
    await testAccessPage({browser,home,base,webPort,status,cfg,api})
  }
} catch(e) {
  console.error(output.slice(-2500))
  throw e
} finally {
  await browser?.close()
  if (child.exitCode==null) { const done=once(child,'exit');child.kill();await done }
}
