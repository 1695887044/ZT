import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createPayload } from '../src/components/track-models/payloadRegistry.js'

function approx(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-6, message + '，实测 ' + actual)
}

test('lift_dual_belt：同组两条带对称分开，闭环带包覆同步轮，驱动不侵入带面', () => {
  const instance = createPayload('lift_dual_belt')
  const platform = instance.liftPlatform
  platform.updateWorldMatrix(true, true)
  const parts = (name) => platform.getObjectsByProperty('name', name)
  const belts = parts('belt-surface').sort((a, b) => a.position.z - b.position.z)
  const guides = parts('belt-guide').sort((a, b) => a.position.z - b.position.z)
  const rollers = parts('belt-roller')
  const cleats = parts('belt-cleat')
  const drives = parts('belt-drive')
  const box = (obj) => new THREE.Box3().setFromObject(obj)
  assert.equal(belts.length, 4)
  assert.equal(guides.length, 8)
  assert.equal(rollers.length, 8)
  assert.equal(cleats.length, 48)
  assert.equal(drives.length, 2)
  const centers = [-0.84, -0.52, 0.52, 0.84]
  for (const [index, belt] of belts.entries()) {
    const z = belt.position.z
    approx(z, centers[index], '绕各组中心对称排布')
    approx(box(belt).max.z - box(belt).min.z, 0.16, '单带宽度增加 60%')
    if (index % 2) approx(box(belt).min.z - box(belts[index - 1]).max.z, 0.16, '同组带面净隙')
    const localGuides = guides.filter((g) => Math.abs(g.position.z - z) < 0.12)
    assert.equal(localGuides.length, 2)
    for (const side of [-1, 1]) {
      const guide = localGuides.find((g) => Math.sign(g.position.z - z) === side)
      const gap = side > 0 ? box(guide).min.z - box(belt).max.z : box(belt).min.z - box(guide).max.z
      approx(gap, 0.007, '挡边与带面侧缘净隙')
      const roller = rollers.find((r) => r.parent.position.z === z && Math.sign(r.parent.position.x) === side)
      approx(roller.geometry.parameters.height, 0.16, '同步轮有效宽度')
      approx(roller.geometry.parameters.radiusTop * 2, 0.072, '同步轮直径减半')
      belt.geometry.computeBoundingBox()
      const loop = belt.geometry.boundingBox.clone().applyMatrix4(belt.matrixWorld)
      const pulley = box(roller)
      approx(loop.max.y - pulley.max.y, 0.014, '上行带厚度')
      approx(pulley.min.y - loop.min.y, 0.014, '下方回程带厚度')
      approx(side > 0 ? loop.max.x - pulley.max.x : pulley.min.x - loop.min.x, 0.014, '轮端半圆包覆厚度')
      approx(loop.min.y - platform.position.y - 0.0975, 0.032, '下带离台面距离保持不变')
      assert.ok(Math.abs(roller.parent.position.x) - roller.geometry.parameters.radiusTop > box(guide).max.x, '导向梁不遮盖轮面')
      assert.ok(Math.abs(roller.parent.position.x) + roller.geometry.parameters.radiusTop < 0.54, '端辊未超出平台')
    }
    const strips = cleats.filter((c) => c.parent === belt)
    assert.equal(strips.length, 12)
    for (const strip of strips) {
      strip.geometry.computeBoundingBox()
      approx(strip.geometry.boundingBox.getSize(new THREE.Vector3()).z, 0.146, '防滑条两侧各内收 0.007')
    }
  }
  assert.deepEqual(drives.map((d) => Math.sign(d.position.z)).sort(), [-1, 1])
  for (const drive of drives) {
    const bounds = box(drive)
    assert.ok(bounds.min.z > -1.46 && bounds.max.z < 1.46 && bounds.max.x < 0.52, '驱动组件在台面内')
    assert.ok(bounds.max.z < box(guides[0]).min.z || bounds.min.z > box(guides.at(-1)).max.z, '电机位于最外侧挡边之外')
  }
  instance.dispose()
})

test('lift_dual_belt：缩小后的齿顶贴合带内圈，轮面开孔避开齿根和轮毂', () => {
  const instance = createPayload('lift_dual_belt')
  for (const drum of instance.liftPlatform.getObjectsByProperty('name', 'belt-roller')) {
    const details = drum.parent.children.filter((item) => item !== drum)
    const faces = details.filter((item) => item.geometry.type === 'ExtrudeGeometry')
    const hubs = details.filter((item) => item.geometry.type === 'CylinderGeometry')
    const hubRadius = Math.max(...hubs.map((hub) => hub.geometry.parameters.radiusTop))
    approx(hubRadius, 0.013, '轮毂外半径')
    assert.equal(faces.length, 2)
    for (const face of faces) {
      const shape = face.geometry.parameters.shapes
      const radii = shape.getPoints().map((p) => p.length())
      const root = Math.min(...radii)
      approx(Math.max(...radii), drum.geometry.parameters.radiusTop, '齿顶与轮面等径')
      assert.equal(shape.holes.length, 5)
      for (const hole of shape.holes) {
        assert.ok(hole.getPoints().every((p) => p.length() > hubRadius && p.length() < root))
      }
    }
  }
  instance.dispose()
})

test('lift_dual_belt：防滑条从轮顶绕过右端、沿下方返回并经过左轮，整圈不碰台面', () => {
  const instance = createPayload('lift_dual_belt', { beltSpeed: 1 })
  const platform = instance.liftPlatform
  const cleat = platform.getObjectByName('belt-cleat')
  const start = cleat.position.clone()
  const period = (2 * 0.82 + 2 * Math.PI * 0.036) / 0.644
  const hit = new Set()
  for (let i = 0; i < 240; i++) {
    instance.update(period / 240)
    const { x, y } = cleat.position
    const dx = Math.max(0, Math.abs(x) - 0.41)
    approx(Math.hypot(dx, y), 0.053, '直线段贴合带面，圆弧段绕轮心')
    cleat.updateWorldMatrix(true, false)
    const bounds = new THREE.Box3().setFromObject(cleat, true)
    assert.ok(bounds.min.y > platform.position.y + 0.0975, '回程防滑条与台面有间隙')
    hit.add(dx > 0 ? (x > 0 ? '右' : '左') : (y > 0 ? '上' : '下'))
  }
  assert.equal(hit.size, 4)
  approx(cleat.position.distanceTo(start), 0, '一圈后回到起点')
  instance.dispose()
})

test('lift_dual_belt：升降不改变四条带的相对位置，端辊与带面同步正转、反转和停止', () => {
  const instance = createPayload('lift_dual_belt')
  const platform = instance.liftPlatform
  const roller = platform.getObjectByName('belt-roller')
  const cleat = platform.getObjectByName('belt-cleat')
  const start = cleat.position.x
  const low = platform.position.y
  const centers = platform.getObjectsByProperty('name', 'belt-surface').map((belt) => belt.position.z)
  instance.setLiftTarget(true)
  instance.update(1)
  approx(platform.position.y - low, 0.28, '平台行程')
  assert.deepEqual(platform.getObjectsByProperty('name', 'belt-surface').map((belt) => belt.position.z), centers)
  instance.setBeltSpeed(1)
  instance.update(0.05)
  const travel = cleat.position.x - start
  assert.ok(travel > 0)
  approx(-roller.parent.rotation.z * roller.geometry.parameters.radiusTop, travel, '端辊弧长与带面位移相等')
  instance.setBeltSpeed(-1)
  instance.update(0.05)
  approx(cleat.position.x, start, '反转同样时间回到原位')
  instance.setBeltSpeed(0)
  instance.setLiftTarget(false)
  instance.update(1)
  approx(cleat.position.x, start, '下降时皮带保持停止')
  approx(roller.parent.rotation.z, 0, '端辊回到原角度并停止')
  approx(platform.position.y, low, '回到下降位')
  instance.dispose()
})
