import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildPortIndex, getModule, parseMap, placeModuleAtPortWithFit, serializeMap, worldPorts } from '../src/components/track-models/trackRegistry.js'
import { flipTransferSide, oppositeTransferEntry, resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'

const rail = (id, x, z, rot = 0) => ({ id, moduleId: 'straight', name: id, params: { length: 1200 }, x, y: 50, z, rot, station: null })

function attach(base, moduleId, entryPortId) {
  const { params, pose } = placeModuleAtPortWithFit(moduleId, { pitch: 333 }, 's:out', [base], { entryPortId })
  const { x, y, z, rot } = pose
  return { id: 't', moduleId, params, name: '切轨一', x, y, z, rot, station: null, markers: getModule(moduleId).defaultMarkers?.(params) }
}

test('三种横移切轨各入口和任意朝向换侧，保持接缝、参数与附件，二次切换还原', () => {
  for (const id of ['end-transfer', 'translation', 'dual-transfer']) {
    const def = getModule(id)
    for (const rot of [0, Math.PI / 2, -Math.PI / 2, Math.PI, 0.43]) {
      const base = rail('s', 125, 555, rot)
      for (const { id: entry } of def.ports(resolveEditorPlacement(def).params)) {
        const side = oppositeTransferEntry(def, entry)
        assert.ok(side && side !== entry)
        const original = attach(base, id, entry)
        const expected = attach(base, id, side)
        const before = [base, original]
        const snapshot = structuredClone(before)
        const first = flipTransferSide(before, 't')
        assert.ok(first.ok, first.message)
        assert.equal(first.instances[0], base)
        assert.deepEqual(before, snapshot)
        assert.deepEqual(first.instances[1].markers, original.markers)
        assert.deepEqual(first.instances[1].params, original.params)
        assert.equal(buildPortIndex(first.instances).links.get('s:out'), 't:' + side)
        const saved = parseMap(JSON.stringify(serializeMap(first.instances)))
        assert.equal(saved.error, null)
        assert.equal(buildPortIndex(saved.instances).links.get('s:out'), 't:' + side)
        const second = flipTransferSide(first.instances, 't')
        assert.ok(second.ok)
        for (const [actual, wanted] of [[first.instances[1], expected], [second.instances[1], original]]) {
          const ports = worldPorts(wanted)
          worldPorts(actual).forEach(({ world }, i) => {
            for (const key of ['x','y','z']) assert.ok(Math.abs(world[key] - ports[i].world[key]) < 1e-6)
          })
        }
      }
    }
  }
})

test('双轨平移可保留两端主干，禁止断开另一侧或意外占口，非横移与孤件拒绝', () => {
  const base = rail('s',0,0)
  const dual = attach(base,'dual-transfer','main-in')
  const through = flipTransferSide([base, dual, rail('next',0,1200 + dual.params.length)],'t')
  assert.ok(through.ok)
  assert.equal(buildPortIndex(through.instances).links.get('next:in'),'t:main-in')
  const end = attach(base,'end-transfer','lane1')
  for (const map of [[end], [base, end, rail('other',333,0)], [base, end, rail('other',-333,0)]]) {
    const result = flipTransferSide(map,'t')
    assert.equal(result.ok, false)
    assert.equal(result.instances, map)
  }
  assert.equal(flipTransferSide([base], 's').ok, false)
  assert.equal(oppositeTransferEntry(getModule('lift'), 'in'), undefined)
})

test('新放置参数：保留默认，支持单模线 7240 mm，非法输入与平移开口冲突拒绝', () => {
  const straight = getModule('straight')
  assert.equal(resolveEditorPlacement(straight).params.length, 1200)
  assert.equal(resolveEditorPlacement(straight, { length: '7240' }).params.length, 7240)
  for (const length of ['', null, true, NaN, Infinity, 199, 10001]) {
    assert.equal(resolveEditorPlacement(straight, { length }).ok, false, String(length))
  }
  const transfer = getModule('translation')
  assert.equal(resolveEditorPlacement(transfer, { length: 400, opening: 390 }).ok, false)
  assert.equal(resolveEditorPlacement(transfer, { length: 400, opening: 380, pitch: 972.2 }).ok, true)
})

test('接入端口：自动规则保持，显式 b-rear/lane2 能从任意需要的一侧拼接', () => {
  const rail = [{ id: 'm1', moduleId: 'straight', name: '上行', params: { length: 669 }, x: 1435.5, y: 0, z: 0, rot: Math.PI / 2, station: null }]
  const transfer = getModule('translation')
  const config = resolveEditorPlacement(transfer, { pitch: 972.2, length: 860, opening: 600 }, { entryPortId: 'b-rear' })
  assert.equal(config.ok, true)
  const result = placeModuleAtPortWithFit(transfer.id, config.params, 'm1:out', rail, config.options)
  assert.equal(result.status, 'placed')
  assert.equal(result.pose.entryPortId, 'b-rear')
  assert.ok(Math.abs(result.pose.z - 486.1) < 1e-6)
  assert.equal(resolveEditorPlacement(transfer, {}, { entryPortId: 'unknown' }).ok, false)
  assert.equal(resolveEditorPlacement(getModule('curve-left')).options.entryPortId, 'entry')
  assert.equal(resolveEditorPlacement(getModule('end-transfer'), {}, { entryPortId: 'lane2' }).options.entryPortId, 'lane2')
})

test('新参数和接入端口由模块库输入，预览/端口接入/自由放置共用 placementConfig', () => {
  const source = readFileSync(new URL('../src/components/map-editor/MapEditor2D.vue', import.meta.url), 'utf8')
  assert.match(source, /data-placement-settings/)
  assert.match(source, /data-placement-param="key"/)
  assert.match(source, /data-placement-entry/)
  assert.match(source, /placementParamsByModule\[activeModuleId\.value\]/)
  assert.match(source, /placeModuleAtPortWithFit\(def\.id, config\.params,/)
  assert.match(source, /params: \{ \.\.\.placementConfig\.value\.params \}/)
  assert.match(source, /const params = \{ \.\.\.placementConfig\.value\.params \}/)
})
