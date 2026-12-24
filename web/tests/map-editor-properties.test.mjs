import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPortIndex, createDefaultMap } from '../src/components/track-models/trackRegistry.js'
import { updateMapModuleProperties } from '../src/components/map-editor/mapEditorProperties.js'

test('地图模块属性：名称可编辑，已连接模块位姿整体随动且端口配对保持', () => {
  const map = createDefaultMap()
  const before = buildPortIndex(map)
  const result = updateMapModuleProperties(map, 'm1', { name: '主线入口', x: map[0].x + 120 })
  assert.equal(result.ok, true)
  assert.equal(result.changed, true)
  assert.equal(result.instances.find((item) => item.id === 'm1').name, '主线入口')
  const after = buildPortIndex(result.instances)
  assert.deepEqual([...after.links], [...before.links])
  assert.equal(result.instances.length, map.length)
})

test('地图模块属性：非法名称和非有限坐标拒绝且不污染原图', () => {
  const map = createDefaultMap()
  const badName = updateMapModuleProperties(map, 'm1', { name: '' })
  assert.equal(badName.ok, false)
  assert.strictEqual(badName.instances, map)
  const badPosition = updateMapModuleProperties(map, 'm1', { z: Infinity })
  assert.equal(badPosition.ok, false)
  assert.strictEqual(badPosition.instances, map)
})
