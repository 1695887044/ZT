import test from 'node:test'
import assert from 'node:assert/strict'
import { hoistTarget, readHoists } from '../src/twin/hoistProfiles.js'
import { bindingKey } from '../src/motion/registry.js'
import { blankDesign, normalizeDocument, projectFile, readFile } from '../src/twin/designDocument.js'
import { snapshot, openDocument, closeDocument, hoists, dirty } from '../src/twin/editorSession.js'

const target = hoistTarget('H01')
const values = { id: 'H01', travel: 960, hoist: 120, speed: 125.5 }
const num = variable => ({ mode: 'number', points: { value: { kind: 'plc', deviceId: 'unit-1', variable } } })
const bindings = {
  [bindingKey(target, 'travel')]: num('最大行程'),
  [bindingKey(target, 'hoist')]: { ...num('下放位置'), mode: 'axis', min: 100, max: 0 },
  [bindingKey(target, 'speed')]: num('速度')
}

test('天车参数与变量按车、按方案回读，保留旧版方案和原地图', () => {
  const doc = blankDesign()
  const rows = [{ ...values, bindings }, { ...values, id: 'H02', travel: 250, speed: 15 }]
  const file = projectFile({ name: '天车', designs: [{ name: '原版', document: doc }, { name: '新方案', document: { ...doc, hoists: rows } }] })
  const [original, next] = readFile(JSON.stringify(file), 'rgv-project').designs
  assert.deepEqual(original.document, normalizeDocument(doc))
  assert.deepEqual(next.document, { ...original.document, hoists: rows })
  assert.equal(openDocument({ id: 'd1', projectId: 'legacy', document: next.document }), true)
  assert.equal(dirty.value, false)
  hoists.value = readHoists([{ ...hoists.value[0], speed: 88 }, hoists.value[1]])
  assert.equal(dirty.value, true)
  assert.deepEqual(snapshot().hoists, [{ ...rows[0], speed: 88 }, rows[1]])
  assert.deepEqual(next.document.hoists, rows)
  closeDocument()
  assert.ok(!('hoists' in snapshot()))
})

test('拒绝天车重复编号、跨车变量、非法行程和错误的变量类型', () => {
  for (const rows of [[values, values], [{ ...values, id: ' ' }], [{ ...values, hoist: 961 }], [{...values, speed: undefined}],
    [{ ...values, id: 'H02', bindings }], [{ ...values, travel: 0 }], [{ ...values, speed: '100' }],
    [{ ...values, bindings: { [bindingKey(target,'speed')]: { ...num('速度'), mode: 'flag' } } }]]) {
    assert.throws(() => normalizeDocument({ ...blankDesign(), hoists: rows }))
  }
})
