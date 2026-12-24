import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MODULE_LIBRARY,
  TRACK_MODULES,
  buildPortIndex,
  createDefaultMap,
  getLibraryEntry,
  getModule,
  nextInstanceId,
  parseMap,
  placeModuleAtPort,
  placeModuleAtPortWithFit,
  resolveParams,
  serializeMap,
  variantPlacementOptions,
  worldPaths
} from '../src/components/track-models/trackRegistry.js'

const PI = Math.PI
const clone = (value) => JSON.parse(JSON.stringify(value))
const snapshot = (value) => JSON.stringify(value)
const targetOf = (index, key) => {
  const entry = index.free.find((item) => item.key === key)
  assert.ok(entry, `目标端口 ${key} 应为空闲端口`)
  return entry
}

function makeInstance(id, moduleId, { x = 0, z = 0, rot = 0 } = {}) {
  const def = getModule(moduleId)
  return {
    id,
    moduleId,
    name: def.name,
    params: resolveParams(def, {}),
    x,
    y: 0,
    z,
    rot,
    station: null
  }
}

function placedInstance(instances, def, result, id = nextInstanceId(instances)) {
  assert.ok(['placed', 'fitted'].includes(result.status), result.message)
  return {
    id,
    moduleId: def.id,
    name: def.name,
    params: { ...result.params },
    x: result.pose.x,
    y: result.pose.y,
    z: result.pose.z,
    rot: result.pose.rot,
    station: null
  }
}

test('模块库：固定弯轨、旋转切轨各只保留一个入口，A/B 映射到原模块标识', () => {
  assert.equal(MODULE_LIBRARY.length, 8)
  assert.deepEqual(MODULE_LIBRARY.map((entry) => entry.id), ['straight', 'curve', 'rotation', 'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'])
  const curve = getLibraryEntry('curve')
  const rotation = getLibraryEntry('rotation')
  assert.equal(MODULE_LIBRARY.filter((entry) => entry.id === 'curve').length, 1)
  assert.equal(MODULE_LIBRARY.filter((entry) => entry.id === 'rotation').length, 1)
  assert.equal(curve.uiKind, '固定弯轨')
  assert.equal(rotation.uiKind, '旋转切轨')
  assert.deepEqual(curve.variants.map((variant) => [variant.key, variant.moduleId, variant.label]), [
    ['A', 'curve-left', 'A 左弯'],
    ['B', 'curve-right', 'B 右弯']
  ])
  assert.deepEqual(rotation.variants.map((variant) => [variant.key, variant.moduleId, variant.label]), [
    ['A', 'rotation-left', 'A 左转分岔'],
    ['B', 'rotation-right', 'B 右转分岔']
  ])
  assert.ok(curve.variants.every((variant) => variant.hand && variant.hint))
  assert.ok(rotation.variants.every((variant) => variant.hand && variant.hint))
  // 原有注册标识与顺序不动，旧图仍按原 id 查找和渲染；新增模块只追加在末尾。
  assert.deepEqual(Object.keys(TRACK_MODULES), ['straight', 'curve-left', 'curve-right', 'rotation-left', 'rotation-right', 'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'])
  assert.equal(getLibraryEntry('lift').uiKind, '提升切轨')
  for (const moduleId of ['curve-left', 'curve-right', 'rotation-left', 'rotation-right']) {
    assert.equal(getModule(moduleId).id, moduleId)
    assert.equal(getModule(moduleId).entryPort === 'entry' || getModule(moduleId).entryPort === 'common', true)
  }
})

test('同一端口显式入口：A/B 各自沿用所选形态，不再被自动换口抵消', () => {
  const base = [makeInstance('s1', 'straight')]
  const before = snapshot(base)
  const target = targetOf(buildPortIndex(base), 's1:out')
  for (const family of ['curve', 'rotation']) {
    const variants = getLibraryEntry(family).variants
    const poses = []
    for (const variant of variants) {
      const def = getModule(variant.moduleId)
      const params = resolveParams(def, {})
      const result = placeModuleAtPortWithFit(def.id, params, target.key, base, { entryPortId: def.entryPort })
      assert.equal(result.status, 'placed')
      assert.equal(result.reason, 'explicit-entry')
      assert.equal(result.pose.entryPortId, def.entryPort)
      assert.equal(result.entryLinked, true, `${variant.label} 应以自己的所选入口接上目标`)
      // 预览与落轨共用的结果，必须就是指定入口的解析姿态，而不是另一入口的自动试摆结果。
      const expected = placeModuleAtPort(def.id, params, target.world, target.dir, def.entryPort)
      for (const key of ['x', 'y', 'z', 'rot', 'entryPortId']) assert.equal(result.pose[key], expected[key])
      const instance = placedInstance(base, def, result, 'new-placement')
      const after = buildPortIndex([...base, instance])
      assert.equal(after.links.get(target.key), `new-placement:${def.entryPort}`)
      assert.equal(after.free.some((entry) => entry.key === target.key), false)
      poses.push({ def, result, paths: worldPaths(instance) })
    }
    assert.equal(snapshot(base), before, '纯试摆与预览几何不得写入或改动原地图')
    assert.notDeepEqual(
      [poses[0].result.pose.x, poses[0].result.pose.z, poses[0].result.pose.rot],
      [poses[1].result.pose.x, poses[1].result.pose.z, poses[1].result.pose.rot],
      `${family} A/B 姿态应不同`
    )
    if (family === 'curve') {
      // 朝 +Z 的直轨端口上，左弯在轴线右侧、右弯在左侧，出口方向互为镜像。
      assert.equal(poses[0].result.pose.x > 0, true)
      assert.equal(poses[1].result.pose.x < 0, true)
      assert.equal(poses[0].result.pose.z, poses[1].result.pose.z)
      const exitLeft = poses[0].paths[0].points.at(-1)
      const exitRight = poses[1].paths[0].points.at(-1)
      assert.equal(exitLeft.x > 0, true)
      assert.equal(exitRight.x < 0, true)
      assert.equal(exitLeft.z, exitRight.z)
      assert.equal(poses[0].paths[0].points[0].x, 0)
      assert.equal(poses[1].paths[0].points[0].x, 0)
    } else {
      // 左/右分岔的旋转姿态相差 90°，不能因为默认入口自动选择而落成同一形态。
      assert.ok(Math.abs(Math.abs(poses[0].result.pose.rot - poses[1].result.pose.rot) - PI / 2) < 1e-9)
    }
  }
})

test('默认地图删除 79 mm 短轨后：两种方向都能从缺口任一端以所选入口正确拼接', () => {
  const original = createDefaultMap()
  const originalBefore = snapshot(original)
  const gapMap = original.filter((instance) => instance.id !== 'm7')
  const gapBefore = snapshot(gapMap)
  const index = buildPortIndex(gapMap)
  assert.deepEqual(index.free.map((entry) => entry.key).sort(), ['m14:exit', 'm18:a'])
  for (const targetKey of ['m14:exit', 'm18:a']) {
    const target = targetOf(index, targetKey)
    for (const family of ['curve', 'rotation']) {
      for (const variant of getLibraryEntry(family).variants) {
        const def = getModule(variant.moduleId)
        const result = placeModuleAtPortWithFit(def.id, resolveParams(def, {}), target.key, gapMap, { entryPortId: def.entryPort })
        assert.equal(result.status, 'placed', `${variant.label} 应能接在 ${targetKey}`)
        assert.equal(result.entryLinked, true, `${variant.label} 在 ${targetKey} 应接上所选入口`)
        const instance = placedInstance(gapMap, def, result)
        const after = buildPortIndex([...gapMap, instance])
        assert.equal(after.links.get(target.key), `${instance.id}:${def.entryPort}`)
        assert.equal(snapshot(gapMap), gapBefore, '单次拼接不得修改原缺口地图')
      }
    }
  }
  assert.equal(snapshot(original), originalBefore)
})

test('删除默认弯轨/分岔后：从每个缺口端还原，旋转切轨在手性内选最能复原的入口，A/B 几何始终可区分', () => {
  // 实际 UI 采用的策略：固定弯轨锁镜像入口，旋转切轨只锁 left/right 手性并在 common/a/b 内择优。
  const expectedFree = {
    // 默认地图全部弯轨（m11 为左弯，m12–m16 为右弯）及两只旋转切轨。
    m11: { 'm4:in': { A: 2, B: 0 }, 'm17:b': { A: 0, B: 2 } },
    m12: { 'm5:out': { A: 2, B: 0 }, 'm10:in': { A: 0, B: 2 } },
    m13: { 'm3:out': { A: 2, B: 0 }, 'm8:in': { A: 0, B: 2 } },
    m14: { 'm7:out': { A: 0, B: 2 }, 'm8:out': { A: 2, B: 0 } },
    m15: { 'm6:in': { A: 2, B: 0 }, 'm9:out': { A: 0, B: 2 } },
    m16: { 'm1:in': { A: 0, B: 2 }, 'm9:in': { A: 2, B: 0 } },
    m17: {
      'm1:out': { A: 2, B: 0 },
      'm2:in': { A: 2, B: 0 },
      'm11:entry': { A: 4, B: 0 }
    },
    m18: {
      'm6:out': { A: 0, B: 2 },
      'm7:in': { A: 0, B: 2 },
      'm10:out': { A: 0, B: 4 }
    }
  }
  const round5 = (value) => Math.round(value * 1e5) / 1e5
  // 只比较实际铺出的世界坐标点集合，忽略路径遍历方向（从不同端补回时同一条弧会反向）。
  const geometrySignature = (instance) => worldPaths(instance)
    .flatMap((path) => path.points.map((point) => `${round5(point.x)},${round5(point.z)}`))
    .sort()
    .join('|')
  const placedGeometry = (remaining, def, result, id) => {
    const instance = {
      id,
      moduleId: def.id,
      name: def.name,
      params: { ...result.params },
      x: result.pose.x,
      y: result.pose.y,
      z: result.pose.z,
      rot: result.pose.rot,
      station: null
    }
    return { instance, signature: geometrySignature(instance) }
  }
  const originalMap = createDefaultMap()
  const originalSnapshot = snapshot(originalMap)
  let restoredCases = 0
  for (const [removedId, targetExpectations] of Object.entries(expectedFree)) {
    const original = originalMap.find((instance) => instance.id === removedId)
    const family = getLibraryEntry(original.moduleId.startsWith('curve-') ? 'curve' : 'rotation')
    const remaining = originalMap.filter((instance) => instance.id !== removedId)
    const remainingBefore = snapshot(remaining)
    const freeBefore = buildPortIndex(remaining).free.map((entry) => entry.key).sort()
    assert.deepEqual(freeBefore, Object.keys(targetExpectations).sort(), `${removedId} 的缺口端应完整列出`)
    for (const [targetKey, byVariant] of Object.entries(targetExpectations)) {
      const byHand = {}
      for (const variant of family.variants) {
        const def = getModule(variant.moduleId)
        const options = variantPlacementOptions(def)
        const result = placeModuleAtPortWithFit(def.id, resolveParams(def, {}), targetKey, remaining, options)
        assert.equal(result.status, 'placed', `${removedId} / ${targetKey} / ${variant.label} 应可拼接`)
        assert.equal(result.entryLinked, true)
        assert.equal(result.freeCountAfter, byVariant[variant.key], `${removedId} / ${targetKey} / ${variant.label} 空闲数`)
        const after = buildPortIndex([...remaining, placedGeometry(remaining, def, result, `restore-${variant.key}`).instance])
        assert.equal(after.free.some((entry) => entry.key === targetKey), false, '目标端口必须离开空闲集合')
        assert.equal(after.free.length, result.freeCountAfter)
        if (family.id === 'curve') {
          assert.equal(result.pose.entryPortId, 'entry', '固定弯轨两形态都应从自己的镜像入口接入同一端口')
          assert.equal(result.reason, 'explicit-entry')
        } else {
          // 旋转切轨不锁死 common：入口必须是当前手性内实际能补齐的最优解，而不是固定回 common。
          assert.ok(['common', 'a', 'b'].includes(result.pose.entryPortId))
        }
        const built = placedGeometry(remaining, def, result, `restore-${variant.key}`)
        byHand[variant.key] = { result, ...built, def }
      }
      assert.notEqual(
        byHand.A.signature,
        byHand.B.signature,
        `${removedId} / ${targetKey} 的 A/B 必须画出不同的实际轨道，而非只换标签`
      )
      const closing = [byHand.A, byHand.B].filter((item) => item.result.freeCountAfter === 0)
      assert.equal(closing.length, 1, `${removedId} / ${targetKey} 应恰有一种形态完整复原`)
      const restored = closing[0]
      assert.equal(restored.result.fullClosed, true)
      assert.equal(restored.result.targetClosed, true, '目标端口应与新件成对连接')
      assert.equal(restored.signature, geometrySignature(original), `${removedId} / ${targetKey} 复原出的世界几何应等于原轨`)
      if (family.id === 'rotation') {
        assert.equal(restored.def.id, original.moduleId, '旋转切轨只有原来的手性可完整复原')
        assert.ok(Math.abs(restored.result.pose.x - original.x) < 1e-6)
        assert.ok(Math.abs(restored.result.pose.z - original.z) < 1e-6)
        assert.ok(Math.abs(Math.cos(restored.result.pose.rot) - Math.cos(original.rot)) < 1e-9)
        assert.ok(Math.abs(Math.sin(restored.result.pose.rot) - Math.sin(original.rot)) < 1e-9)
      }
      const open = byHand.A.result.freeCountAfter === 0 ? byHand.B : byHand.A
      assert.notEqual(open.result.freeCountAfter, 0, '另一种形态应保留可见的悬空分岔/外侧弯段')
      restoredCases += 1
    }
    assert.equal(snapshot(remaining), remainingBefore, '试摆与预览不得改写剩余地图')
  }
  assert.equal(restoredCases, 18)
  assert.equal(snapshot(originalMap), originalSnapshot)
})

test('显式入口校验：不存在的入口直接拒绝，不改图也不静默回退自动选口', () => {
  const base = [makeInstance('s1', 'straight')]
  const before = snapshot(base)
  const target = targetOf(buildPortIndex(base), 's1:out')
  const result = placeModuleAtPortWithFit('curve-left', {}, target.key, base, { entryPortId: 'not-a-port' })
  assert.equal(result.status, 'rejected')
  assert.equal(result.reason, 'unknown-entry-port')
  assert.equal(snapshot(base), before)
})

test('未显式指定入口时保持既有自动适配入口的行为和不可变性', () => {
  const base = [makeInstance('s1', 'straight')]
  const before = snapshot(base)
  const target = targetOf(buildPortIndex(base), 's1:out')
  const result = placeModuleAtPortWithFit('curve-right', {}, target.key, base)
  assert.equal(result.status, 'placed')
  assert.equal(result.entryLinked, true)
  assert.equal(result.pose.entryPortId, 'entry')
  assert.equal(snapshot(base), before)
})

test('旧图读写回归：curve-left/curve-right 与既有已放置轨道原样往返，不写入 A/B 或预览元数据', () => {
  const map = createDefaultMap()
  const before = snapshot(map)
  const text = JSON.stringify(serializeMap(map))
  const parsed = parseMap(text)
  assert.equal(parsed.error, null)
  assert.equal(parsed.instances.length, 19)
  assert.deepEqual(parsed.instances.map((item) => item.moduleId), map.map((item) => item.moduleId))
  assert.deepEqual(parsed.instances.filter((item) => item.moduleId.startsWith('curve-')).map((item) => [item.id, item.moduleId]), [
    ['m11', 'curve-left'],
    ['m12', 'curve-right'],
    ['m13', 'curve-right'],
    ['m14', 'curve-right'],
    ['m15', 'curve-right'],
    ['m16', 'curve-right']
  ])
  assert.deepEqual(parsed.instances.filter((item) => item.moduleId.startsWith('rotation-')).map((item) => [item.id, item.moduleId]), [
    ['m17', 'rotation-right'],
    ['m18', 'rotation-left']
  ])
  for (const item of parsed.instances) {
    const original = map.find((source) => source.id === item.id)
    assert.deepEqual(Object.keys(item).sort(), ['id', 'moduleId', 'name', 'params', 'rot', 'station', 'x', 'y', 'z'])
    assert.deepEqual(item.params, original.params)
    assert.deepEqual(item.station, original.station)
    assert.equal(item.name, original.name)
    assert.ok(Math.abs(item.x - original.x) < 1e-6)
    assert.ok(Math.abs(item.y - original.y) < 1e-6)
    assert.ok(Math.abs(item.z - original.z) < 1e-6)
    assert.ok(Math.abs(item.rot - original.rot) < 1e-9)
  }
  const routeBefore = buildPortIndex(map)
  const routeAfter = buildPortIndex(parsed.instances)
  assert.equal(routeAfter.free.length, 0)
  assert.deepEqual([...routeAfter.links.entries()], [...routeBefore.links.entries()])
  assert.equal(JSON.parse(text).version, 1)
  assert.equal(JSON.stringify(JSON.parse(text)).includes('__variant-placement-preview__'), false)
  assert.equal(snapshot(map), before)
})

test('预览临时实例只用于几何计算：导出只包含已提交模块', () => {
  const base = [makeInstance('s1', 'straight')]
  const target = targetOf(buildPortIndex(base), 's1:out')
  const result = placeModuleAtPortWithFit('curve-left', {}, target.key, base, { entryPortId: 'entry' })
  const preview = placedInstance(base, getModule('curve-left'), result, '__variant-placement-preview__')
  const previewBefore = snapshot(preview)
  assert.equal(worldPaths(preview).length > 0, true)
  assert.equal(snapshot(preview), previewBefore)
  assert.equal(serializeMap(base).modules.length, 1)
  assert.equal(serializeMap(base).modules.some((item) => item.id === preview.id), false)
  assert.deepEqual(clone(base), base)
})
