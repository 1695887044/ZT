import test from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_MODES, describeMapReadiness, decideRunEntry } from '../src/components/map-editor/mapEditorReadiness.js'
import { buildPortIndex, buildRouteFromMap, createDefaultMap, parseMap } from '../src/components/track-models/trackRegistry.js'

function readinessFor(instances) {
  const assembled = buildRouteFromMap(instances)
  const routedCount = assembled ? new Set(assembled.steps.map((step) => step.instanceId)).size : 0
  return describeMapReadiness({
    moduleCount: instances.length,
    assembled,
    freePortCount: buildPortIndex(instances).free.length,
    routedCount
  })
}

test('三种演示模式标识固定，空图可预览但不能按当前图运行', () => {
  assert.deepEqual(DEMO_MODES, ['edit', 'preview', 'run'])
  const state = readinessFor([])
  assert.equal(state.state, 'empty')
  assert.equal(state.canRunCurrent, false)
  assert.match(state.previewDetail, /3D 预览不会启动小车/)
  const entry = decideRunEntry(state)
  assert.equal(entry.runSource, 'builtin')
  assert.equal(entry.notice.tone, 'warn')
  assert.match(entry.notice.text, /当前编辑图为空.*内置双车闭环/)
})

test('删除分岔切断唯一局部环：未形成闭环时只可静态查看，运行回退内置双车并明确提示', () => {
  const instances = createDefaultMap().filter((item) => item.id !== 'm17')
  const state = readinessFor(instances)
  assert.equal(state.moduleCount, 18)
  assert.equal(state.freePortCount, 3)
  assert.equal(state.routeLength, null)
  assert.equal(state.state, 'unrunnable')
  assert.equal(state.canRunCurrent, false)
  assert.match(state.chip, /未形成闭环/)
  assert.match(state.previewDetail, /仅可静态查看，不启动行车/)
  const entry = decideRunEntry(state)
  assert.equal(entry.runSource, 'builtin')
  assert.match(entry.notice.text, /尚未形成可运行闭环.*内置双车闭环/)
})

test('删除弯轨但局部环仍连通：预览标注仍有空闲口，运行当前局部环并提醒未全闭合', () => {
  const instances = createDefaultMap().filter((item) => item.id !== 'm14')
  const state = readinessFor(instances)
  assert.equal(state.state, 'partial')
  assert.equal(state.canRunCurrent, true)
  assert.equal(state.freePortCount, 2)
  assert.equal(state.routedCount, 12)
  assert.match(state.runEntryMessage, /未全闭合.*仅运行已连通的局部环 \d+ mm/)
})

test('默认全配对地图：预览共享编辑图；运行使用已连通局部环并提醒未覆盖支路', () => {
  const instances = createDefaultMap()
  const state = readinessFor(instances)
  assert.equal(state.moduleCount, 19)
  assert.equal(state.freePortCount, 0)
  assert.equal(state.state, 'partial-coverage')
  assert.equal(state.tone, 'warn')
  assert.equal(state.canRunCurrent, true)
  assert.equal(state.routedCount, 12)
  assert.match(state.chip, /端口已全配对 · 局部环 \d+ mm/)
  assert.match(state.runEntryMessage, /仅覆盖 12\/19 件.*其余支路 \/ 外圈不参与行车/)
  const entry = decideRunEntry(state)
  assert.equal(entry.runSource, 'custom')
  assert.equal(entry.notice.tone, 'warn')
  assert.match(entry.notice.text, /局部环 \d+ mm/)
})

test('有可运行局部环但仍有空闲端：标记未全闭合并保留运行当前局部环的能力', () => {
  const state = describeMapReadiness({
    moduleCount: 19,
    assembled: { length: 14352.566, steps: [{ instanceId: 'm1' }, { instanceId: 'm2' }] },
    freePortCount: 2,
    routedCount: 12
  })
  assert.equal(state.state, 'partial')
  assert.equal(state.tone, 'warn')
  assert.equal(state.canRunCurrent, true)
  assert.equal(state.fullyClosed, false)
  assert.match(state.previewDetail, /仍有 2 个空闲端口/)
  assert.match(state.runEntryMessage, /未全闭合.*仅运行已连通的局部环 14353 mm/)
  const entry = decideRunEntry(state)
  assert.equal(entry.runSource, 'custom')
  assert.match(entry.notice.text, /途经 12\/19 件/)
})

test('完整闭合且路线覆盖全部模块：运行直接采用当前拼装且不显示警告', () => {
  const state = describeMapReadiness({
    moduleCount: 12,
    assembled: { length: 8800.4, steps: [{ instanceId: 'm1' }, { instanceId: 'm2' }], jumps: [] },
    freePortCount: 0,
    routedCount: 12
  })
  assert.equal(state.state, 'closed')
  assert.equal(state.tone, 'ok')
  assert.equal(state.fullyClosed, true)
  assert.equal(state.canRunCurrent, true)
  assert.match(state.chip, /已完整闭合 · 8800 mm/)
  assert.match(state.previewDetail, /直接使用当前拼装闭环/)
  const entry = decideRunEntry(state)
  assert.equal(entry.runSource, 'custom')
  assert.equal(entry.notice, null)
})

test('旧图导入得到的闭合地图同样可静态查看并直接进入当前拼装运行', () => {
  const legacy = parseMap({
    version: 1,
    units: 'mm',
    modules: createDefaultMap().map((item) => ({
      id: item.id,
      moduleId: item.moduleId,
      name: item.name,
      params: item.params,
      x: item.x,
      y: item.y,
      z: item.z,
      rot: item.rot,
      station: item.station
    }))
  })
  assert.equal(legacy.error, null)
  const state = readinessFor(legacy.instances)
  assert.equal(state.canRunCurrent, true)
  assert.equal(state.freePortCount, 0)
  assert.equal(decideRunEntry(state).runSource, 'custom')
})
