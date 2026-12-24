import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { simulator, s7Reply, modbusReply } from './plc-simulators.mjs'
import { store, applyInitDevices, upsertDevice, expirePlc, removeDevice } from '../web/src/store.js'
import { computeRawTelemetry, computeMotion, TELEMETRY_DEFAULTS } from '../web/src/monitorModel.js'

const db = Buffer.from('010104d20000', 'hex')
const manage = process.argv.includes('--manage')
const registers = Buffer.alloc(2048)
Buffer.from('0001000242480000', 'hex').copy(registers)
const memory = Buffer.alloc(2048)
const requests = [], s7Requests = []
const s7 = await simulator('s7', r => {
  if (r[17] === 4 && r[5] !== 0xe0) s7Requests.push([r[27], r.readUIntBE(28, 3) / 8, r.readUInt16BE(23)])
  return s7Reply(r, db, memory)
})
let silent = false, bad = false
const modbus = await simulator('modbus', r => {
  requests.push([r[7], r.readUInt16BE(8), r.readUInt16BE(10)])
  return silent ? null : modbusReply(r, registers, 7, bad)
})
const web = await simulator('reserve'), tcp = await simulator('reserve')
mkdirSync('.build-tmp', { recursive: true })
const dir = mkdtempSync(path.resolve('.build-tmp', 'rgv-plc-'))
if (process.env.RGV_TEST_WEBROOT) cpSync(process.env.RGV_TEST_WEBROOT, path.join(dir, 'wwwroot'), { recursive: true })
const base = 'http://127.0.0.1:' + web.port
const source = JSON.parse(readFileSync('deploy/plc.example.json', 'utf8'))
assert.equal(source.enabled, false)
source.enabled = !manage && !process.argv.includes('--disabled')
const [a, b] = source.sources
Object.assign(a.options, { port: s7.port })
Object.assign(b.options, { port: modbus.port, station: 7, readTimeoutMs: 400, retryIntervalMs: 200 })
b.variables.push({ name: '开关', address: '00001', type: 'Bool' }, { name: '输入', address: 'x=4;1', type: 'Int16' })
source.sources.push({ ...a, id: 'invalid', variables: [{ name: '错误地址', address: '40001', type: 'Int16' }] })
source.sources.push({ ...b, id: 'duplicate', variables: [b.variables[0], b.variables[0]] })
source.sources.push({ ...a, enabled: false, id: 'off' })
source.sources.push({ ...a, id: 'cpu', options: { ...a.options, cpu: 'S500' } })
source.sources.push({ ...b, id: 'wrongBit', variables: [{ ...b.variables[0], bits: { 16: '越界' } }] })
mkdirSync(path.join(dir, 'config'))
const listen = port => ({ listenAddress: '127.0.0.1', port })
writeFileSync(path.join(dir, 'config/service.json'), JSON.stringify({ web: listen(web.port), tcp: listen(tcp.port) }))
if (!manage) writeFileSync(path.join(dir, 'config/plc.json'), JSON.stringify(source))
web.close()
tcp.close()
const child = spawn(process.env.RGV_TEST_EXE || 'src/RgvCollector/bin/Release/net9.0-windows/RgvCollector.exe', ['--home=' + dir], { windowsHide: true })
let output = '', ws
for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000) })
async function until(check, timeout = 9000) {
  const stop = Date.now() + timeout
  while (Date.now() < stop) {
    if (s7.errors.length || modbus.errors.length) throw s7.errors[0] || modbus.errors[0]
    if (child.exitCode != null) throw Error('采集器提前退出')
    const result = await check()
    if (result) return result
    await delay(60)
  }
  throw Error('等待超时 ' + check)
}
const get = async url => (await fetch(base + url)).json()
const device = id => store.devices.find(d => d.key === 'plc:' + id)
const raw = d => computeRawTelemetry(store.liveFrames[d.key], TELEMETRY_DEFAULTS)
const motion = d => computeMotion(raw(d), d.online)
try {
  await until(() => get('/api/status').catch(() => null), 20000)
  const status = (await get('/api/plc')).status
  assert.equal(status.configError, null)
  assert.equal(status.enabled, source.enabled)
  if (manage) {
    ws = new WebSocket(base.replace('http:', 'ws:') + '/ws')
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      if (m.type === 'init') applyInitDevices(m.devices)
      if (m.type === 'device') upsertDevice(m.device)
      if (m.type === 'plc-removed') removeDevice(m.deviceKey, true)
    }
    const { checkPlans } = await import('./plc-plans.mjs')
    await checkPlans({ base, a, b, get, until, device, registers, memory, requests, s7Requests })
    if (process.argv.includes('--preview')) {
      console.log(base + '/#/plc')
      console.log('Modbus station 7 port ' + modbus.port + ' · S7 port ' + s7.port)
      await Promise.race([once(process.stdin, 'data'), delay(900000, null, { ref: false })])
      process.stdin.pause()
    }
  } else if (!source.enabled) {
    assert.equal(status.count, 0)
    console.log('PASS 默认关闭')
  } else {
    await until(async () => (await get('/api/plc')).devices.filter(d => d.online).length === 2)
    ws = new WebSocket(base.replace('http:', 'ws:') + '/ws')
    let init
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      if (m.type === 'init') { init = m.devices; applyInitDevices(init) }
      if (m.type === 'device') upsertDevice(m.device)
    }
    await until(() => init)
    assert.equal(init.length, 6)
    assert.match(device('cpu').plc.error, /S500/)
    assert.match(device('wrongBit').plc.error, /位号/)
    assert.match(device('invalid').plc.error, /S7/)
    assert.match(device('duplicate').plc.error, /重复/)
    assert.equal(raw(device('line1')).speedValue, 123.4)
    assert.equal(raw(device('line2')).speedValue, 50)
    assert.equal(raw(device('line2')).dirValue, 2)
    assert.deepEqual(device('line2').plc.variables.slice(3).map(v => v.value), [false, true, 2])
    assert.equal(motion(device('line1')), 'running')
    const stamp = device('line1').lastFrameAt
    await until(() => device('line1').lastFrameAt > stamp)
    console.log('PASS 双协议读数、地址/重名隔离、WebSocket 初始快照、恒值刷新')
    if (process.argv.includes('--preview')) {
      console.log(base + '/#/monitor')
      await Promise.race([once(process.stdin, 'data'), delay(300000, null, { ref: false })])
      process.stdin.pause()
    }
    db[0] = 2
    registers[1] = 2
    await until(() => motion(device('line1')) === 'idle' && motion(device('line2')) === 'paused')
    bad = true
    await until(() => device('line2').plc.variables[3].quality === 'Uncertain')
    assert.equal(raw(device('line2')).warningFound, false)
    assert.equal(motion(device('line2')), 'offline')
    bad = false
    await until(() => device('line2').online)
    silent = true
    await until(() => !device('line2').connected)
    assert.equal(device('line1').online, true)
    assert.equal(raw(device('line2')).speedFound, false)
    silent = false
    await until(() => device('line2').online)
    expirePlc(false, Date.now() + 4000)
    assert.equal(motion(device('line2')), 'offline')
    assert.match(device('invalid').plc.error, /S7/)
    console.log('PASS 状态位变化、坏点降级、断线隔离、重连恢复、页面过期保护')
  }
} catch (e) {
  console.error(output, await get('/api/plc').then(x => JSON.stringify(x)).catch(() => ''))
  throw e
} finally {
  ws?.close()
  if (child.exitCode == null) { const ended = once(child, 'exit'); child.kill(); await ended }
  s7.close()
  modbus.close()
  rmSync(dir, { recursive: true, maxRetries: 3 })
}
