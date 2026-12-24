// 在仓库根目录执行 node --test tests/device-profile-contract.mjs。所有连接仅指向本次创建的回环实例。
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createServer, createConnection } from 'node:net'
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { buildTestUpFrame, buildTestDownFrame } from './rgv-test-frames.mjs'

const host = '127.0.0.1'
const driver = resolve(process.env.RGV_TEST_DLL || 'src/RgvCollector/bin/Debug/net9.0-windows/RgvCollector.dll')
async function reserve() {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  return server
}
test('两辆回环小车从自动发现到清理、重启、项目切换', { timeout: 60000 }, async t => {
  await mkdir('.build-tmp', { recursive: true })
  const home = await mkdtemp(resolve('.build-tmp/vehicle-api-'))
  const [http, tcp] = await Promise.all([reserve(), reserve()])
  const port = tcp.address().port
  const url = 'http://' + host + ':' + http.address().port + '/api/'
  await mkdir(join(home, 'config'))
  await writeFile(join(home, 'config/service.json'), JSON.stringify({
    tcp: { listenAddress: host, port }, web: { listenAddress: host, port: http.address().port, allowLan: false }
  }))
  http.close()
  tcp.close()
  let child, log = ''
  const connections = []
  async function api(path, method = 'GET', body, status = 200, headers = {}) {
    const r = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const text = await r.text()
    assert.ok([status].flat().includes(r.status), method + ' ' + path + ' ' + r.status + ' ' + text.slice(0, 300))
    return text && r.ok ? JSON.parse(text) : null
  }
  async function until(condition) {
    for (let i = 0; i < 160; i++) {
      if (child.exitCode != null) throw Error(log)
      if (await condition()) return
      await delay(80)
    }
    throw Error('超时 ' + condition + ' ' + log)
  }
  async function start() {
    child = spawn('dotnet', [driver, '--home=' + home], { cwd: home, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', buf => { log = (log + buf).slice(-1600) })
    await until(() => api('collection').catch(() => false))
  }
  async function stop() {
    connections.forEach(s => s.destroy())
    if (child && child.exitCode == null && !child.signalCode) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  }
  t.after(stop)
  await start()
  const legacy = await api('collection')
  for (const id of [11, 22]) {
    const socket = createConnection({ host, port })
    connections.push(socket)
    await once(socket, 'connect')
    if (id === 11) {
      const invalid = buildTestUpFrame(99)
      invalid[31] ^= 1
      socket.write(invalid)
    }
    socket.write(buildTestUpFrame(id))
  }
  const profiles = () => api('device-profiles')
  const state = async (id = '11') => (await api('vehicle-states')).find(x => x.deviceKey === id)
  await until(async () => (await profiles()).length === 2)
  assert.deepEqual((await profiles()).map(p => p.deviceKey).sort(), ['11', '22'], '首帧 CRC 异常不能锁定错误车号')
  assert.ok((await profiles()).every(p => p.online && p.reviewStatus === 'pending' && p.lastIp === host))
  assert.equal((await state()).quality, 'pending')
  assert.equal((await state()).modelId, null)
  const a = { displayName: '甲', modelId: 'rgv-dual', macs: ['02:00:00:00:00:11'], serialNumber: 'SN11', capabilities: ['举升'] }
  const b = { displayName: '乙', modelId: 'rgv-single-head' }
  const put = (id, body, status = 200) => api('device-profiles/' + id, 'PUT', body, status)
  assert.deepEqual((await put('11', a)).macs, ['02-00-00-00-00-11'])
  await put('22', { ...b, macs: ['020000000011'] }, 409)
  await put('22', { ...b, serialNumber: 'sn11' }, 409)
  await put('22', { ...b, modelId: 'bogus' }, 400)
  await put('22', { ...b, lastIp: '192.0.2.1' }, 400)
  await put('22', { ...b, deviceKey: '11' }, 400)
  await put('22', b)
  await put('999', a, 404)
  await api('vehicle-states', 'PUT', {}, [404, 405])
  await api('device-profiles/11', 'PUT', b, 409, { 'X-Rgv-Run': 'obsolete' })
  const models = JSON.parse(await readFile('docs/ai-engineering/parts.json', 'utf8')).parts.filter(p => p.category === 'vehicle')
  for (const { id } of models) await put('22', { ...b, modelId: id })
  await put('22', b)
  await api('devices/bindings', 'PUT', [{ key: '11', telemetry: { targetRfidField: '目标RFID' } }])
  connections[0].write(buildTestUpFrame(11, 2))
  await until(async () => (await state()).quality === 'good')
  const s = await state()
  assert.equal(s.targetRfid, '0x1F000C0B')
  assert.equal(s.currentRfid, null)
  assert.equal(s.speed, 6)
  assert.equal(s.direction, '正向')
  assert.deepEqual(s.capabilities, ['举升'])
  for (const k of ['macs', 'lastIp', 'remoteIp', 'serialNumber', 'hardwareUuid', 'rawHex', 'fields']) assert.ok(!(k in s))
  const bad = buildTestUpFrame(11, 3)
  bad[31] ^= 1
  connections[0].write(bad)
  await until(async () => (await state()).quality === 'stale')
  assert.equal((await state()).speed, null)
  connections[0].write(buildTestUpFrame(11, 4))
  await until(async () => (await state()).quality === 'good')
  await until(async () => (await state()).quality === 'stale')
  assert.equal((await state()).speed, null)
  connections[0].write(buildTestUpFrame(11, 5))
  await until(async () => (await state()).quality === 'good')
  connections[0].write(buildTestDownFrame(11))
  await until(async () => (await state()).currentRfid === '0x12345678')
  const combined = await state()
  assert.equal(combined.status, '运行中')
  assert.equal(combined.targetRfid, '0x1F000C0B')
  assert.equal(combined.speed, 6)
  assert.ok(combined.warnings.length && combined.errors.length)
  await put('11', { ...a, reviewStatus: 'retired' })
  assert.equal((await state()).speed, null)
  await put('11', a)
  connections.forEach(s => s.end())
  await until(async () => (await profiles()).every(d => !d.online))
  assert.equal((await state()).quality, 'offline')
  assert.equal((await state()).speed, 6)
  await api('devices/clear-offline', 'POST', {})
  assert.deepEqual(await api('devices'), [])
  assert.equal((await profiles()).length, 2)
  assert.equal((await state()).speed, null)
  await stop()
  await start()
  assert.equal((await state()).modelId, 'rgv-dual')
  assert.equal((await state('22')).modelId, 'rgv-single-head')
  const project = (await api('twin/projects', 'POST', { name: '另一个项目' })).id
  for (const path of ['device-profiles', 'vehicle-states']) await api(path + '?project=' + project, 'GET', undefined, 409)
  await put('11?project=' + project, b, 409)
  const cfg = 'plc/config?project=' + project
  const config = await api(cfg, 'PUT', { version: (await api(cfg)).version, config: { enabled: false, sources: [] } })
  await api('collection/activate', 'POST', { projectId: project, version: config.version, expectedRun: (await api('collection')).run })
  assert.deepEqual(await profiles(), [])
  assert.deepEqual(await api('vehicle-states'), [])
  await api('vehicle-states?project=' + legacy.projectId, 'GET', undefined, 409)
  await stop()
  const broken = join(home, 'data/projects', project, 'config/device-profiles.json')
  await writeFile(broken, '{')
  await start()
  assert.equal((await api('collection')).projectId, project)
  assert.ok((await api('status')).tcp.listening)
  const probe = createConnection({ host, port })
  connections.push(probe)
  await once(probe, 'connect')
  probe.write(buildTestUpFrame(33))
  await until(async () => (await api('devices')).some(d => d.key === '33' && d.online))
  await api('device-profiles', 'GET', undefined, 503)
  await api('vehicle-states', 'GET', undefined, 503)
  await put('11', a, 503)
  assert.equal(await readFile(broken, 'utf8'), '{')
})
