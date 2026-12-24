// node tests/rfid-collection.mjs [独立构建的 wwwroot]。测试只连接自己的随机回环端口。
import assert from 'node:assert/strict'
import net from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, cp, writeFile, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { simulator } from './plc-simulators.mjs'
import { checksum, previewFrame, trafficPreview, hex } from '../web/src/collector/rfidPreview.js'

const host = '127.0.0.1'
await mkdir('.build-tmp', { recursive: true })
const home = await mkdtemp(resolve('.build-tmp/rfid-check-'))
console.log(home)
await mkdir(join(home, 'config'))
if (process.argv[2]) await cp(resolve(process.argv[2]), join(home, 'wwwroot'), { recursive: true })
const dll = process.env.RGV_TEST_DLL || resolve('src/RgvCollector/bin/Release/net9.0-windows/RgvCollector.dll')
const [web, tcp] = await Promise.all([simulator('reserve'), simulator('reserve')])
const listen = p => ({ listenAddress: host, port: p.port, allowLan: false })
await writeFile(join(home, 'config/service.json'), JSON.stringify({ web: listen(web), tcp: listen(tcp), history: { enabled: true } }))
web.close(); tcp.close()
let browser, page, run, logs = ''
const sockets = []
const base = 'http://' + host + ':' + web.port
const child = spawn('dotnet', [dll, '--home=' + home], { cwd: home, windowsHide: true, stdio: ['ignore','pipe','pipe'] })
for (const pipe of [child.stdout, child.stderr]) pipe.on('data', part => { logs = (logs + part).slice(-3000) })
async function wait(fn) {
  for (let i = 0; i < 200; i++) {
    if (child.exitCode != null) throw Error(logs)
    if (await fn()) return
    await sleep(50)
  }
  throw Error('timeout ' + fn)
}
async function api(path, body, status = 200, token = run, method = body ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['X-Rgv-Run'] = token
  const r = await fetch(base + '/api/' + path, { method, headers, body: JSON.stringify(body) })
  const text = await r.text()
  assert.equal(r.status, status, path + ' ' + text.slice(0,220))
  return text ? JSON.parse(text) : null
}
const snapshot = () => api('rfid')
const link = async id => (await snapshot()).links.find(l => l.connectionId === id)
const post = async (id, action, params = {}, code) => {
  const { carId, revision } = await link(id)
  return api('rfid', { connectionId: id, carId, revision, action, ...params }, code)
}
const bytes = data => Buffer.from(data.hex.replaceAll(' ', ''), 'hex')
function seal(data) { data.set(checksum(data.subarray(0,-2)), data.length - 2); return data }
function beat(id, held = false, speed = 0) {
  const frame = Buffer.alloc(134)
  frame.set([0xf5,1,0,128,0,1]); frame.writeUInt16BE(id,6); frame.writeUInt32BE(0xf000a001,14)
  frame.writeInt16BE(speed,24); frame[32] = speed ? 2 : 0; frame[33] = held ? 8 : 0
  return seal(frame)
}
async function client() {
  const sock = net.connect(tcp.port, host)
  sockets.push(sock)
  await once(sock,'connect')
  let input = Buffer.alloc(0)
  sock.frames = []
  sock.on('error', () => {})
  sock.on('data', data => {
    input = Buffer.concat([input, data])
    while (input.length >= 4 && input.length >= input.readUInt16BE(2) + 6) {
      const size = input.readUInt16BE(2) + 6
      const frame = input.subarray(0,size); input = input.subarray(size)
      assert.equal(frame[0], 0xa5)
      assert.deepEqual([...frame.subarray(-2)], checksum(frame.subarray(0,-2)))
      sock.frames.push(frame)
      sock.respond?.(frame)
    }
  })
  sock.take = async () => { await wait(() => sock.frames.length); return sock.frames.shift() }
  await wait(async () => (await snapshot()).links.some(c => c.address.endsWith(':' + sock.localPort)))
  sock.id = (await snapshot()).links.find(c => c.address.endsWith(':' + sock.localPort)).connectionId
  return sock
}
const readReport = Buffer.from('f5090011000100011f000d0cff0000000700000001b902','hex')
const writeReport = Buffer.from('f50a000d00000001001f000c1200000001fec4','hex')
const batchReport = Buffer.from('f5a0000d00310001001f000d1300000001b3bb','hex')
const read = { mode: 2, speed: -218, start: '80000001', end: 'FFFFFFFF' }
const single = { start: 'FFFFFFFF', target: 'A0000001' }
const groups = Array.from({length:39},(_,i)=>({start:hex(i*4), end:hex(i*4+2), target:hex(i+300)}))
const model = { id:1, index:1, read, single, groups, flags:[true,false,true] }
try {
  await wait(async () => { try { run = (await api('collection')).run; return !!run } catch { return false } })
  assert.equal((await snapshot()).port, tcp.port)
  await api('rfid', undefined, 409, '')
  await api('rfid', { action:'holdAll' }, 409, 'expired')
  const legacy = await client(), a = await client(), b = await client()
  await api('rfid/stop',{action:'holdAll'},409,'')
  await api('rfid/stop',{action:'holdAll'},409,'stale')
  await api('rfid/stop?project=other',{action:'holdAll'},409)
  await api('rfid/stop',{action:'release'},400)
  const old = Buffer.alloc(38); old.set([0xd5,0x56,0,32,0,1,0,33]); seal(old)
  legacy.write(old)
  await wait(async()=> (await api('frames')).total > 0)
  await post(legacy.id, 'heartbeat', {confirmed:true}, 409)
  assert.equal(legacy.frames.length,0)
  const corrupt = beat(98); corrupt[10] ^= 1
  a.write(Buffer.concat([corrupt, Buffer.from('f501ffff','hex'), beat(1,false,-96).subarray(0,38)]))
  await sleep(80); assert.equal((await link(a.id)).carId,0)
  a.write(beat(1,false,-96).subarray(38))
  await wait(async()=> (await link(a.id)).carId === 1)
  assert.equal((await link(a.id)).speed,-96)
  assert.equal((await link(a.id)).uid,'F000A001')
  assert.equal(a.frames.length + b.frames.length,0)
  await post(b.id,'heartbeat',{},409)
  await post(b.id,'heartbeat',{confirmed:true})
  assert.equal((await b.take()).subarray(0,-2).toString('hex'),'a50100080001000000000001')
  b.write(beat(513))
  await wait(async()=> (await link(b.id)).fresh)
  console.log('PASS 自定义端口、旧协议采集、静默车查询、无自动发送、坏 CRC 和分包')
  await post(a.id,'read',{...read,carId:2},409)
  await post(a.id,'read',{...read,mode:3},400)
  await post(a.id,'read',{...read,speed:32768},400)
  await post(a.id,'read',read)
  assert.deepEqual(await a.take(),bytes(previewFrame(model,'09')))
  const badRead = Buffer.from(readReport); badRead[8] ^= 4
  a.write(Buffer.concat([old,badRead,readReport,readReport]))
  await wait(async()=> (await snapshot()).events.length === 3)
  const first = await snapshot()
  assert.deepEqual(first.events[1].payload,{rfid:'1F000D0C',mark:255,dist:7,count:1})
  assert.equal((await api('rfid?after='+first.cursor)).events.length,0)
  await post(a.id,'hold'); assert.deepEqual(await a.take(),bytes(trafficPreview(1,true)))
  assert.equal((await link(a.id)).pending,'hold')
  await post(a.id,'release',{confirmed:true},409)
  a.write(beat(1,true,5))
  await wait(async()=> (await link(a.id)).commandStop)
  assert.equal((await link(a.id)).running,true)
  assert.equal((await link(a.id)).readRequested,true)
  await post(a.id,'stopRead'); assert.deepEqual(await a.take(),bytes(previewFrame(model,'09',true)))
  await post(a.id,'read',read,409)
  await post(a.id,'release',{},400)
  await post(a.id,'release',{confirmed:true}); assert.deepEqual(await a.take(),bytes(trafficPreview(1,false)))
  a.write(beat(1)); await wait(async()=> !(await link(a.id)).pending)
  console.log('PASS 09 反向读取、混合粘包、重复计数、02 交管与独立停读、解除确认')
  const write = {groups:[single],confirmed:true}
  await post(a.id,'write',{groups:[single]},400)
  await post(a.id,'write',{...write, groups:[{start:'0000zzzz',target:'B0001000'}]},400)
  await post(a.id,'batch',{groups:[...groups,groups[0]],mode:5,confirmed:true},400)
  await post(a.id,'batch',{groups:[groups[0],groups[0]],mode:5,confirmed:true},400)
  const revision = (await link(a.id)).revision
  await post(a.id,'write',write)
  await post(a.id,'write',{...write,revision},409)
  assert.deepEqual(await a.take(),bytes(previewFrame(model,'0A')))
  a.write(writeReport)
  await wait(async()=> (await snapshot()).events.at(-1).kind==='writeReport')
  assert.equal((await link(a.id)).writePending,true)
  await post(a.id,'finishWrite',{confirmed:true})
  await post(a.id,'batch',{groups,mode:5,confirmed:true})
  assert.deepEqual(await a.take(),bytes(previewFrame(model,'A0')))
  a.write(batchReport)
  await wait(async()=> (await snapshot()).events.at(-1).index===49)
  assert.deepEqual((await snapshot()).events.at(-1).payload,{rfid:'1F000D13',count:1,byte6:0,byte8:0})
  await post(a.id,'finishWrite',{confirmed:true})
  console.log('PASS 0A、39 组 A0、越界拒绝、禁止重复写入、现场回报保留状态字节')
  const duplicate = await client(); duplicate.write(beat(1))
  await wait(async()=> (await link(a.id)).conflict)
  await post(a.id,'read',read,409)
  const all = await api('rfid',{action:'holdAll'})
  assert.equal(all.results.filter(r=>r.accepted).length,1)
  assert.deepEqual(await b.take(),bytes(trafficPreview(513,true)))
  duplicate.destroy(); await wait(async()=> !(await link(a.id)).conflict)
  b.destroy(); await wait(async()=> !(await link(b.id)))
  const c = await client(); c.write(beat(513)); await wait(async()=> (await link(c.id)).fresh)
  await api('rfid',{action:'hold',carId:513,connectionId:b.id},409)
  await wait(async()=> !(await link(a.id)).fresh)
  await post(a.id,'read',read,409)
  await api('rfid',{action:'holdAll'})
  assert.deepEqual(await a.take(),bytes(trafficPreview(1,true)))
  assert.deepEqual(await c.take(),bytes(trafficPreview(513,true)))
  assert.equal(legacy.frames.length,0)
  a.write(beat(1,true)); c.write(beat(513,true))
  for (const [client,id] of [[a,1],[c,513]]) {
    await wait(async()=> (await link(client.id)).commandStop)
    await post(client.id,'release',{confirmed:true}); await client.take()
    client.write(beat(id))
  }
  await wait(async()=> !(await link(a.id)).commandStop)
  console.log('PASS 重号拦截、重连隔离、心跳过期禁读、全部停车不影响普通采集连接')
  if (process.argv[2]) {
    const { chromium } = createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT || 'playwright')
    browser = await chromium.launch({channel:'msedge',headless:true})
    page = await browser.newPage({viewport:{width:1440,height:900}})
    page.setDefaultTimeout(6000)
    await browserChecks(page,a,c,legacy)
  }
  const newId = (await api('twin/projects',{name:'RFID 切换验证'})).id
  const path = 'plc/config?project=' + newId
  const saved = await api(path,{version:(await api(path)).version,config:{enabled:false,sources:[]}},200,run,'PUT')
  const active = await api('collection/activate',{projectId:newId,version:saved.version,expectedRun:run})
  await api('rfid',{action:'holdAll'},409)
  run = active.run
  assert.deepEqual((await snapshot()).links,[])
  assert.deepEqual((await snapshot()).events,[])
  console.log('PASS 切换项目后旧任务被拒绝，连接和回报隔离')
} catch(e) {
  if (page && !page.isClosed()) await page.screenshot({path:join(home,'failure.png'),fullPage:true}).catch(()=>{})
  console.error(logs)
  throw e
} finally {
  await browser?.close()
  sockets.forEach(s=>s.destroy())
  if(child.exitCode==null && !child.signalCode){ const done=once(child,'exit'); child.kill(); await done }
}

async function browserChecks(page,a,c,legacy) {
  const errors = [], actions = []
  page.on('pageerror',e => errors.push(e.message))
  page.on('request',r => { if (r.method() === 'POST' && r.url().includes('/api/rfid')) actions.push(r.postDataJSON().action) })
  const button = (name,scope=page) => scope.getByRole('button',{name,exact:true})
  const click = (name,scope) => button(name,scope).click()
  const field = label => page.getByLabel(label,{exact:true})
  const tab = name => page.getByRole('tab',{name,exact:true}).click()
  const dialog = page.locator('.rfid dialog[open]')
  const toolbar = page.locator('.rfid .switchbar')
  const screenshot = async name => {
    await page.mouse.move(0,0); await page.evaluate(()=>window.scrollTo(0,0)); await page.waitForTimeout(120)
    await page.screenshot({path:join(home,name+'.png'),fullPage:name!=='phone'})
  }
  const feedback = text => page.locator('.rfid .feedback').getByText(text,{exact:true}).waitFor()
  const fit = async () => {
    const widths = await page.evaluate(() => [document.documentElement,...document.querySelectorAll('.rfid .switchbar,.rfid .target,.rfid .settings')].map(el => el.scrollWidth - el.clientWidth))
    assert.ok(widths.every(w => w<=2),page.viewportSize().width + ' 宽度溢出 ' + widths)
    const visible = await button('本车停车',toolbar).evaluate(el=>{
      const b=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    })
    assert.ok(visible)
  }
  const silent=await client()
  await page.goto(base+'/#/rfid')
  await page.locator('.source-bar').getByText('原有配置 · TCP '+tcp.port).waitFor()
  assert.equal(await field('起始 UID').inputValue(),'')
  assert.equal(await field('读取速度 协议值').inputValue(),'')
  assert.equal(a.frames.length+c.frames.length+legacy.frames.length,0)
  await field('待识别连接').selectOption(String(silent.id))
  await click('查询车号'); await click('确认查询车号',dialog)
  assert.equal((await silent.take()).readUInt16BE(6),0)
  silent.destroy()
  await click('切换到本地模拟')
  await click('开始读卡'); await click('全部停车',toolbar)
  await page.waitForTimeout(300)
  assert.deepEqual(actions,['heartbeat'])
  await click('返回实车操作')
  await page.locator('.rfid .identity option',{hasText:'RGV-01'}).waitFor({state:'attached'})
  assert.equal(await field('起始 UID').inputValue(),'')
  let moving = false
  for(const [client,id] of [[a,1],[c,513]]) {
    client.respond = frame => {
      if(frame[1]===2) client.held = frame[8]===1
      if(frame[1]===1) client.write(beat(id,client.held, moving ? 118 : 0))
      if(frame[1]===9 && frame[8]) client.write(Buffer.concat([readReport,readReport]))
      if(frame[1]===10) client.write(writeReport)
      if(frame[1]===160) client.write(batchReport)
    }
  }
  await field('持续查询本车').check()
  await field('起始 UID').fill('1F000D0C'); await field('结束 UID').fill('1F000D10')
  await field('读取速度 协议值').fill('250')
  await click('开始读卡')
  await page.locator('.reads tbody tr').nth(1).waitFor()
  await page.locator('.run').getByText('停止读卡').waitFor()
  await screenshot('read')
  const [download] = await Promise.all([page.waitForEvent('download'),click('导出 JSON')])
  const exported = JSON.parse(await readFile(await download.path(),'utf8'))
  assert.deepEqual(exported.map(r => r.rfid),['1F000D0C','1F000D0C'])
  await click('停止读卡')
  await page.locator('.run').getByText('开始读卡').waitFor()
  await page.locator('.reads tbody tr').first().getByText('转写卡').click()
  assert.equal(await field('原 UID').inputValue(),'1F000D0C')
  await field('新起始 UID').fill('1F000F0C')
  await click('核对写入')
  moving = true
  await click('本车停车',dialog)
  await feedback('已交管 · 仍在运动')
  assert.equal(actions.includes('write'),false)
  moving=false
  await feedback('已交管 · 速度为零')
  await click('解除交管'); await click('确认解除（1 台）',dialog)
  await feedback('未交管')
  await field('持续查询本车').uncheck()
  await click('核对写入')
  await wait(async()=> !(await link(a.id)).fresh)
  await dialog.getByText('查询心跳',{exact:true}).waitFor()
  assert.equal(await button('确认实车写入',dialog).isDisabled(),true)
  await click('查询心跳',dialog)
  await click('确认实车写入',dialog)
  await field('持续查询本车').check()
  await page.locator('.logs .reports tbody tr').first().getByText('1F000C12',{exact:true}).waitFor()
  await screenshot('write')
  await click('核实写卡结束'); await click('已现场核实写卡结束',dialog)
  await click('多点批量 A0')
  await field('查找起始 UID').fill('1F000E01'); await field('查找结束 UID').fill('1F000E05'); await field('新起始 UID').fill('1F010E01')
  await click('核对写入（1 组）'); await click('确认实车写入',dialog)
  await page.locator('.logs .reports tbody tr').first().getByText('1F000D13',{exact:true}).waitFor()
  await click('全部停车',toolbar)
  await feedback('已交管 · 速度为零')
  await wait(async()=> (await link(c.id)).commandStop)
  await page.locator('.stop-results').getByText('RGV-513 · 已交管 · 速度为零').waitFor()
  await screenshot('hold')
  assert.equal(legacy.frames.length,0)
  assert.equal(actions.filter(a=>a==='write').length,1)
  assert.equal(actions.filter(a=>a==='batch').length,1)
  assert.equal(actions.filter(a=>a==='holdAll').length,1)
  for(const width of [1440,1230,1110,1040,960,850,620,390,320]) {
    await page.setViewportSize({width,height:700})
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
    await page.waitForTimeout(150)
    await fit()
    if(width===390) await page.screenshot({path:join(home,'phone.png')})
  }
  await page.setViewportSize({width:1440,height:900})
  await field('持续查询本车').uncheck()
  await field('目标小车').selectOption(String(c.id))
  await tab('读卡')
  assert.equal(await field('起始 UID').inputValue(),'')
  assert.equal(await page.locator('.reads tbody tr').count(),0)
  c.destroy()
  await feedback('已断开')
  assert.equal(await button('本车停车',toolbar).isDisabled(),true)
  assert.equal(await button('全部停车',toolbar).isDisabled(),false)
  assert.deepEqual(errors,[])
  await page.close()
  console.log('PASS Edge 核对识别、模拟隔离、真实收发、弹窗停车、连续心跳、人工核实、双车交管、断开和窄屏')
}
