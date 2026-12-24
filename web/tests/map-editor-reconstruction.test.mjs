import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPortIndex, buildRouteFromMap, createDefaultMap, createSingleModeLineMap,
  getModule, parseMap, placeModuleAtPortWithFit, serializeMap, updateInstanceParamsWithLinkage
} from '../src/components/track-models/trackRegistry.js'
import { DUAL_LOOP_RECONSTRUCTION, SINGLE_LINE_RECONSTRUCTION } from './fixtures/map-reconstruction-steps.mjs'
import { resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'

function drawByPorts(plan) {
  let current = [structuredClone(plan.first)]
  for (const step of plan.steps) {
    const before = buildPortIndex(current)
    assert.ok(before.free.some((port) => port.key === step.target), `${step.id} 的目标 ${step.target} 应是空闲端口`)
    const def = getModule(step.moduleId)
    for (const [name, value] of Object.entries(step.params)) {
      const spec = def.params[name]
      assert.ok(Number.isFinite(value) && value >= spec.min && value <= spec.max, `${step.id}.${name} 应可从编辑器输入`)
    }
    const config = resolveEditorPlacement(def, step.params, {
      entryPortId: step.entry,
      // 普通接长必须遵守给定长度；只有最后 79 mm 补缺明确使用真实缺口自动拟合。
      forceExtend: step.moduleId === 'straight' && !step.fit
    })
    assert.equal(config.ok, true, config.message)
    const result = placeModuleAtPortWithFit(step.moduleId, config.params, step.target, current, config.options)
    assert.ok(['placed', 'fitted'].includes(result.status), `${plan.name} ${step.id}: ${result.message}`)
    if (step.fit) assert.equal(result.status, 'fitted')
    const { x, y, z, rot } = result.pose
    current = [...current, {
      id: step.id, moduleId: step.moduleId, name: step.name,
      params: result.params, x, y, z, rot, station: step.station || null
    }]
    const after = buildPortIndex(current)
    assert.equal(after.links.get(step.target), `${step.id}:${result.pose.entryPortId}`, `${step.id} 新模块必须接上指定源端口`)
    for (const [key, peer] of before.links) assert.equal(after.links.get(key), peer, `${step.id} 不得断开旧连接 ${key}`)
  }
  return current
}

function compareDrawnMap(drawn, expected) {
  assert.equal(drawn.length, expected.length)
  for (const target of expected) {
    const actual = drawn.find((item) => item.id === target.id)
    assert.ok(actual, `模块 ${target.id} 存在`)
    assert.equal(actual.moduleId, target.moduleId)
    for (const key of ['x', 'y', 'z']) assert.ok(Math.abs((actual[key] || 0) - (target[key] || 0)) < 1e-6, `${target.id}.${key}`)
    assert.ok(Math.abs(Math.sin(actual.rot - target.rot)) < 1e-9, `${target.id}.rot 正弦`)
    assert.ok(Math.abs(Math.cos(actual.rot - target.rot) - 1) < 1e-9, `${target.id}.rot 余弦`)
    for (const [key, value] of Object.entries(target.params)) assert.ok(Math.abs(actual.params[key] - value) < 1e-6, `${target.id}.params.${key}`)
    assert.deepEqual(actual.station, target.station)
  }
  const index = buildPortIndex(drawn)
  assert.equal(index.free.length, 0)
  assert.deepEqual([...index.links].sort(), [...buildPortIndex(expected).links].sort())
  const route = buildRouteFromMap(drawn)
  assert.ok(route)
  assert.ok(Math.abs(route.length - buildRouteFromMap(expected).length) < 1e-6)
  const roundtrip = parseMap(serializeMap(drawn))
  assert.equal(roundtrip.error, null)
  assert.equal(buildPortIndex(roundtrip.instances).free.length, 0)
}

test('从空图逐件拼出单模线：7240 mm 直轨→右端切轨→7240 mm 回程→左端切轨，几何与演示图一致', () => {
  const seed = { ...structuredClone(SINGLE_LINE_RECONSTRUCTION.first), params: { length: 1200 } }
  const edited = updateInstanceParamsWithLinkage([seed], seed.id, { length: 7240 })
  assert.equal(edited.ok, true, '单模线演示中的 7240 mm 必须能由属性栏输入')
  assert.equal(edited.params.length, 7240)
  compareDrawnMap(drawByPorts(SINGLE_LINE_RECONSTRUCTION), createSingleModeLineMap())
})

test('从空图逐件拼出双车闭环：只给首件位置，余下 18 件均按端口吸附，79 mm 短段由真实缺口闭合', () => {
  const drawn = drawByPorts(DUAL_LOOP_RECONSTRUCTION)
  assert.equal(drawn.find((item) => item.id === 'm7').params.length, 79)
  compareDrawnMap(drawn, createDefaultMap())
})
