import test from 'node:test'
import assert from 'node:assert/strict'
import { createDefaultMap } from '../src/components/track-models/trackRegistry.js'

test('编辑文档首次为空；重新进入编辑页复用当前图，不重新注入示例', async () => {
  const moduleUrl = new URL('../src/components/map-editor/mapDocumentStore.js?document-workflow', import.meta.url)
  const firstView = await import(moduleUrl.href)
  assert.deepEqual(firstView.editMap.value, [])
  const current = [{ id: 'm1', moduleId: 'straight', name: '首条轨道', x: 0, y: 0, z: 0, rot: 0, params: { length: 1200 }, station: null }]
  firstView.editMap.value = current
  const returningView = await import(moduleUrl.href)
  assert.equal(returningView.editMap, firstView.editMap)
  assert.deepEqual(returningView.editMap.value, current)

  // 默认演示工厂生成的节点不与当前编辑图共享；编辑首件不改变内置闭环。
  const builtin = createDefaultMap()
  const expectedBuiltin = structuredClone(builtin)
  returningView.editMap.value[0].params.length = 1800
  assert.deepEqual(builtin, expectedBuiltin)
  returningView.resetEditMap()
  assert.deepEqual(returningView.editMap.value, [])
  assert.deepEqual(builtin, expectedBuiltin)
})
