import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkPlans({ base, a, b, get, until, device, registers, memory, requests, s7Requests }) {
  const endpoint = '/api/plc/config'
  const original = await get(endpoint)
  let version = original.version
  assert.deepEqual(original.config, { enabled: false, sources: [] })
  const submit = async (url, data, status = 200) => {
    const res = await fetch(base + url, { method: url === endpoint ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const result = await res.json()
    assert.equal(res.status, status, JSON.stringify(result))
    return result
  }
  const preview = async (source, status) => submit('/api/plc/preview', source, status)
  const save = async (config, code = 200) => {
    const result = await submit(endpoint, { version, config }, code)
    if (code === 200) version = result.version
    return result
  }
  const example = s => structuredClone(original.protocols.find(p => p.id === s.protocol).editor)
  a.variables = example(a).example
  b.variables = example(b).example
  assert.match((await preview(b, 400)).error, /M 地址映射/)
  Object.assign(b.options, example(b).exampleOptions)
  assert.deepEqual((await preview(b)).blocks, [
    { area: '站 7 · FC3', start: 100, count: 5, unit: '寄存器', variables: ['小车状态', '速度'] }
  ])
  assert.equal((await preview(a)).blocks[0].count, 6)
  const far = { name: '远端', address: 'x=3;400', type: 'UInt16' }
  const other = { ...far, name: '输入', address: 'x=4;100' }
  assert.equal((await preview({ ...b, variables: [...b.variables, far, other] })).blocks.length, 3)
  assert.equal((await preview({ ...a, variables: [...a.variables, { ...far, address: 'DB1.DBW100' }] })).blocks.length, 2)
  const cfg = { enabled: false, sources: [a, b] }
  await save(cfg)
  assert.equal((await get(endpoint)).version, version)
  await submit(endpoint, { version: original.version, config: cfg }, 409)
  await save({ ...cfg, sources: [a, a] }, 400)
  await save({ ...cfg, sources: [{ ...b, options: { ...b.options, mBase: 65535 } }] }, 400)
  await delay(400)
  assert.deepEqual([requests.length, s7Requests.length], [0, 0])
  console.log('PASS 空配置、离线预览、跨区和跨度上限、版本冲突、无效配置拒绝、关闭时零读取')
  registers.writeUInt16BE(21, 200)
  registers.writeUInt16BE(72, 208)
  memory.writeUInt16BE(23, 100)
  memory.writeUInt16BE(96, 104)
  cfg.enabled = true
  await save(cfg)
  await until(() => device(a.id)?.online && device(b.id)?.online && requests.length >= 3 && s7Requests.length >= 3)
  assert.deepEqual((await get(endpoint)).revisions, [device(a.id).plc.revision, device(b.id).plc.revision])
  assert.deepEqual(device(a.id).plc.variables.map(v => v.value), [23, 96])
  assert.deepEqual(device(b.id).plc.variables.map(v => v.value), [21, 72])
  for (const packet of requests) assert.deepEqual(packet, [3, 100, 5])
  for (const packet of s7Requests) assert.deepEqual(packet, [0x83, 100, 6])
  console.log('PASS 报文实测 Modbus FC03 [100,5]、S7 M [100,6]，每轮各 1 段且两点解码正确')
  const since = device(a.id).connectedSince
  b.variables[1].mergeAdjacentRead = false
  await save(cfg)
  requests.length = 0
  await until(() => requests.length >= 4)
  for (const packet of requests) assert.ok(packet[0] === 3 && [100, 104].includes(packet[1]) && packet[2] === 1)
  assert.deepEqual(new Set(requests.map(r => r[1])), new Set([100, 104]))
  assert.equal(device(a.id).connectedSince, since)
  b.options.mArea = 'FC1'
  b.options.mBase = 20
  b.variables = b.variables.map(v => ({ ...v, type: 'Bool', bits: null, mergeAdjacentRead: true }))
  await save(cfg)
  requests.length = 0
  await until(() => requests.length >= 3 && device(b.id)?.plc.variables[1]?.value === false)
  for (const packet of requests) assert.deepEqual(packet, [1, 120, 5])
  assert.equal(device(b.id).plc.variables[0].value, true)
  await save({ enabled: true, sources: [a] })
  await until(() => !device(b.id))
  assert.equal(device(a.id).connectedSince, since)
  await save({ enabled: false, sources: [] })
  await until(() => !device(a.id))
  const count = requests.length + s7Requests.length
  await delay(620)
  assert.equal(count, requests.length + s7Requests.length)
  assert.equal((await get('/api/plc')).devices.length, 0)
  console.log('PASS 独立读、FC01 合并与基址偏移、热更新不中断其他设备、删除同步、停采')
  if (process.argv.includes('--preview') && process.argv.includes('--populated')) {
    b.options.mArea = 'FC3'
    b.options.mBase = 0
    b.variables = example(b).example
    a.variables[1].scale = 0.1
    await save(cfg)
    await until(() => device(a.id)?.online && device(b.id)?.online)
  }
}
