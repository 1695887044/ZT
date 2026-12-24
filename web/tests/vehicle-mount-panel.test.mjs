import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { buildPart } from '../src/parts-library/partModels.js'
import { previewLoads } from '../src/parts-library/previewPayloads.js'
import { getPayloadDef } from '../src/components/track-models/payloadRegistry.js'
import { SIDE_PLUGIN } from '../src/components/track-models/sideMountedRgv.js'
import { mountFaces } from '../src/components/track-models/vehicleMounts.js'
import { restoreMounts, saveMounts } from '../src/components/payloads/mountSettings.js'
import { describePlugin } from '../src/components/payloads/pluginHost.js'
import { manualConfig, makePacket } from '../src/components/payloads/payloadData.js'
import stage from '../../deploy/payloads/xyz-stage.payload.js'

// Node 下只替代车头显示屏的绘图接口。几何、装配、动作均由真实工厂创建。
test.before(() => {
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
})
test.after(() => { delete globalThis.document })

const xyz = describePlugin(stage)
function reading(id, x) {
  const cfg = manualConfig(xyz.fields)
  cfg.fields.axisX.value = x
  return makePacket(id, xyz.fields, cfg)
}
function vehicle(t, id) {
  const p = buildPart(id)
  t.after(() => p.dispose())
  return p
}

test('部件库 · 双头车在同一顶板换装内置负载，动作、卸载与切换互不残留', t => {
  const p = vehicle(t, 'rgv-dual')
  const mount = p.root.getObjectByName('payload-mount')
  const set = id => p.setPayloadPacket(null, getPayloadDef(id), 0)
  const pallet = set('pallet')
  assert.equal(pallet.parent, mount)
  const axis = set('three_axis')
  assert.equal(pallet.parent, null)
  assert.equal(mount.children.length, 1)
  assert.ok(p.invoke('demo-toggle').accepted)
  assert.ok(p.isMoving())
  p.update(0.1)
  const belt = set('lift_dual_belt')
  assert.equal(axis.parent, null)
  assert.ok(!p.isMoving())
  assert.ok(!p.invoke('demo-toggle').accepted)
  assert.ok(p.invoke('lift-toggle').accepted && p.invoke('belt-forward').accepted)
  p.update(0.1)
  assert.match(p.getStatus().text, /正转/)
  assert.throws(() => p.setPayloadPacket(null, SIDE_PLUGIN), /不匹配/)
  assert.equal(belt.parent, mount)
  p.setPayloadPacket(null, null)
  assert.deepEqual(mount.children, [])
  assert.deepEqual(p.getControls(), [])
  assert.ok(!p.isMoving())
})

for (const id of ['rgv-dual', 'rgv-pin-rack']) {
  test('部件库 · ' + id + ' 三轴插件原位响应、无效时冻结、重装恢复，不串车型', t => {
    const p = vehicle(t, id)
    const group = p.setPayloadPacket(reading(id, 1500), xyz)
    assert.equal(group.parent.userData.mountFace.modelId, id)
    assert.equal(group.parent.parent.userData.plateId, 'deck')
    const carriage = group.children.find(c => c.children.length)?.children.find(c => c.children.length)
    p.update(0.05)
    assert.ok(carriage.position.x > 0 && p.isMoving())
    const x = carriage.position.x
    p.setPayloadPacket(reading(id, null), xyz)
    p.update(2)
    assert.equal(carriage.position.x, x)
    assert.ok(!p.isMoving())
    assert.equal(p.setPayloadPacket(reading(id, -1500), xyz), null)
    p.update(2)
    assert.ok(carriage.position.x < -50.99 && !p.isMoving())
    if (id === 'rgv-pin-rack') {
      const pos = () => group.getWorldPosition(new Vector3()).z
      const z = pos()
      assert.ok(p.invoke('drive-run').accepted)
      p.update(0.5)
      assert.notEqual(pos(), z)
      assert.throws(() => p.setPayloadPacket(null, getPayloadDef('pallet')), /不匹配/)
    }
    assert.throws(() => p.setPayloadPacket(null, null, 1), /安装面/)
    assert.ok(group.parent)
    p.setPayloadPacket(null, null)
    assert.equal(group.parent, null)
    const cfg = manualConfig(xyz.fields)
    cfg.fields.axisY.value = 150
    const rows = restoreMounts(null, id, [id])
    Object.assign(rows[0], { payloadId:xyz.id, bindings:{ [xyz.id]:cfg } })
    assert.deepEqual(restoreMounts(saveMounts(rows), id, [id]), rows)
  })
}

test('内置载荷沿用已声明变量，读数缺失冻结、恢复续动，只读时拒绝动作按钮', t => {
  const p = vehicle(t, 'rgv-dual')
  const set = (id, values, source = 'plc') => {
    const def = previewLoads.find(d => d.id === id)
    const fields = Object.fromEntries(def.fields.map(f => [f.key, {variable:f.key}]))
    const packet = makePacket(p.id, def.fields, { source:{kind:source}, fields }, ({variable})=>({ value:values[variable] }))
    return p.setPayloadPacket(packet, def)
  }
  const pallet = set('pallet', {cargo:true})
  const box = pallet.getObjectByName('payload-pallet-crate')
  assert.ok(box.visible)
  set('pallet', {cargo:false})
  assert.equal(box.visible, false)
  set('three_axis', {x:-40,y:15,z:30})
  assert.match(p.getStatus().detail, /X -40 mm · Y 15 mm · Z 30 mm/)
  assert.equal(p.invoke('demo-toggle').accepted, false)
  set('three_axis', {x:0,y:0})
  assert.match(p.getStatus().detail, /X -40 mm/)
  set('lift_dual_belt', {lift:25.2,belt:0})
  assert.match(p.getStatus().detail, /中间位 .*50%/)
  assert.ok(!p.isMoving())
  assert.equal(p.invoke('belt-forward').accepted, false)
  set('lift_dual_belt', {lift:50.4,belt:1})
  assert.ok(p.isMoving())
  set('lift_dual_belt', {belt:1})
  assert.ok(!p.isMoving())
  assert.match(p.getStatus().detail, /100%/)
})

test('部件库 · 未确认的窄型车和倒吊天车拒绝顶装、侧挂及旧存档，空板仍能随动', t => {
  for (const id of ['rgv-single-head','rgv-suspended']) {
    const p = vehicle(t, id)
    const [face] = mountFaces(id)
    assert.deepEqual(face.payloadIds, [])
    for (const def of [xyz, SIDE_PLUGIN, getPayloadDef('pallet')]) {
      assert.throws(() => p.setPayloadPacket(reading(id, 0), def), /不匹配/)
      assert.throws(() => restoreMounts({ selected:{ [id]:def.id } }, id, [id]), /复核/)
    }
    p.setPayloadPacket(null, null)
    assert.equal(p.getStatus().payloadId, undefined)
    if (id === 'rgv-suspended') {
      const node = p.root.getObjectByName('suspended-payload-mount')
      const y = () => node.getWorldPosition(new Vector3()).y
      const start = y()
      assert.ok(p.invoke('lower').accepted)
      p.update(4)
      assert.ok(y() < start && !node.children.length)
    }
  }
})

test('部件库 · 插件创建异常保留原装配，旧版逐帧动画继续，卸载只释放一次', t => {
  const p = vehicle(t, 'rgv-dual')
  const old = p.setPayloadPacket(null, getPayloadDef('pallet'))
  let released = 0, ticks = 0
  const custom = { ...xyz, id:'extra', create: () => ({ group:new Group(), onData(){}, update(dt){ if (dt) ticks++ }, dispose(){ released++ } }) }
  const packet = reading(p.id, 0)
  assert.throws(() => p.setPayloadPacket(packet, { ...custom, create(){ throw Error('创建失败') } }), /创建失败/)
  assert.ok(old.parent)
  const next = p.setPayloadPacket(packet, custom)
  assert.equal(old.parent, null)
  assert.ok(p.isMoving())
  p.update(0.1)
  assert.equal(ticks, 1)
  p.setPayloadPacket(null, null)
  assert.equal(next.parent, null)
  p.dispose()
  assert.equal(released, 1)
})
