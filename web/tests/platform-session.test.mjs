import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { startCollectorSession } from '../src/collector/session.js'
import { store } from '../src/store.js'
import { initialDestinations, resolveRoute, workspaces } from '../src/platform/navigation.js'
import { editMap, editHistory, resetEditMap } from '../src/components/map-editor/mapDocumentStore.js'
import { pushMapHistory } from '../src/components/map-editor/mapEditorHistory.js'

test('两级菜单的折叠键、页面路由分别唯一，所有直达链接都能定位两个父级', () => {
  const ids = new Set(), keys = new Set()
  assert.deepEqual(workspaces.map(w => w.label), ['工程区', '采集区', '公共设置'])
  for (const area of workspaces) {
    assert.equal(resolveRoute(initialDestinations()[area.id]).page.workspace, area)
    for (const item of [area, ...area.groups]) {
      assert.match(item.id, /^[a-z][a-z0-9-]*$/)
      assert.ok(!ids.has(item.id), item.id)
      ids.add(item.id)
    }
    for (const group of area.groups) {
      assert.ok(group.label && group.pages.length)
      for (const { key } of group.pages) {
        assert.ok(!keys.has(key), key)
        keys.add(key)
        const { page } = resolveRoute('#/' + key)
        assert.equal(page.key, key)
        assert.equal(page.workspace, area)
        assert.equal(page.group, group)
      }
    }
  }
  assert.equal(resolveRoute('#/singleline').page.group.id, 'twin-simulation')
  assert.equal(resolveRoute('#/designs').page.key, 'projects')
  assert.equal(resolveRoute('#/designs').hash, '#/projects?tab=designs')
  assert.equal(resolveRoute('#/rfid').page.group.id, 'collector-field')
  assert.equal(resolveRoute('#/unknown').page.group.id, 'collector-monitoring')
})

test('本页导航与另一标签页互不覆盖，旧书签仍指向单模线', () => {
  const here = initialDestinations()
  const other = initialDestinations()
  const { page, hash } = resolveRoute('#/singleline')
  here[page.workspace.id] = hash
  assert.equal(here.twin, '#/demo?scene=single')
  assert.deepEqual(other, { collector: '#/monitor', twin: '#/demo', settings: '#/protocol' })
})

test('退出监控取消请求、轮询、积压帧与重连，地图和撤销记录保持独立', async t => {
  const sockets = [], calls = []
  const originalSocket = globalThis.WebSocket
  const originalLocation = globalThis.location
  const late = Promise.withResolvers()
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  t.after(() => {
    globalThis.WebSocket = originalSocket
    if (originalLocation === undefined) delete globalThis.location
    else globalThis.location = originalLocation
    resetEditMap()
  })
  globalThis.location = { protocol: 'https:', host: 'localhost' }
  globalThis.WebSocket = class {
    constructor(url) { this.url = url; sockets.push(this) }
    close() { this.closed = true; this.onclose?.() }
    message(data) { this.onmessage?.({ data: JSON.stringify(data) }) }
  }
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    calls.push({ url, signal })
    if (url === '/api/status' && calls.length === 1) return late.promise
    return Response.json(url === '/api/status' ? { version: 'fresh' } : {})
  })
  editHistory.value = pushMapHistory(editHistory.value, { instances: [], signs: {} }, '放置轨道')
  editMap.value = [{ id: 'track-1' }]
  const first = startCollectorSession()
  const ws = sockets[0]
  assert.equal(ws.url, 'wss://localhost/ws')
  ws.onopen()
  ws.message({ type: 'init', devices: [{ key: 'car1', online: true }] })
  ws.message({ type: 'frame', deviceKey: 'car1', frame: { id: 1 } })
  t.mock.timers.tick(80)
  assert.equal(store.liveFrames.car1[0].id, 1)
  ws.message({ type: 'frame', deviceKey: 'car1', frame: { id: 2 } })
  ws.close()
  first()
  assert.ok(calls.every(c => c.signal.aborted))
  const before = calls.length
  t.mock.timers.tick(10000)
  assert.equal(sockets.length, 1)
  assert.equal(calls.length, before)
  assert.equal(store.wsConnected, false)
  assert.deepEqual(store.liveFrames, {})
  assert.deepEqual(store.devices, [])
  assert.equal(editMap.value[0].id, 'track-1')
  assert.equal(editHistory.value.past.length, 1)
  const second = startCollectorSession()
  assert.equal(sockets.length, 2)
  await setImmediate()
  late.resolve(Response.json({ version: 'stale' }))
  await setImmediate()
  assert.equal(store.status.version, 'fresh')
  sockets[1].onopen()
  assert.equal(store.wsConnected, true)
  second()
  assert.ok(sockets[1].closed)
  assert.equal(store.wsConnected, false)
  resetEditMap()
  assert.equal(editHistory.value.past.length, 0)
})
