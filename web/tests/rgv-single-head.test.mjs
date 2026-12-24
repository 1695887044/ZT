import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'

// Node 下为两套工厂提供最小 canvas；不触碰真实浏览器或业务页面。
const drawnLabels = []
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas')
    return {
      width: 0,
      height: 0,
      getContext() {
        return {
          createLinearGradient: () => ({ addColorStop() {} }),
          fillRect() {},
          fillText(text) { drawnLabels.push(String(text)) }
        }
      }
    }
  }
}

const { RAIL_PROFILE, MM, runwayY } = await import('../src/components/track-models/railProfile.js')
const { PAYLOAD_MOUNT_Y } = await import('../src/components/track-models/payloadRegistry.js')
const { createRgvVehicle } = await import('../src/components/track-models/rgvVehicle.js')
const {
  createRgvSingleHeadVehicle,
  computeRgvSingleHeadLayout,
  RGV_SINGLE_HEAD_DIMENSIONS
} = await import('../src/components/track-models/rgvSingleHeadVehicle.js')

const here = path.dirname(fileURLToPath(import.meta.url))
const modulePath = path.resolve(here, '../src/components/track-models/rgvSingleHeadVehicle.js')

function near(actual, expected, epsilon = 1e-4, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon,
    `${message || '数值不符'}：actual=${actual} expected=${expected} eps=${epsilon}`)
}

function collectNamed(root) {
  const counts = new Map()
  root.traverse((object) => {
    if (object.name) counts.set(object.name, (counts.get(object.name) || 0) + 1)
  })
  return counts
}

function measure(root, excludeNames = ['cargo', 'payload-mount']) {
  root.updateMatrixWorld(true)
  const excluded = new Set()
  root.traverse((object) => {
    if (excludeNames.includes(object.name)) excluded.add(object)
  })
  const box = new THREE.Box3()
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return
    let ancestor = object
    while (ancestor && ancestor !== root.parent) {
      if (excluded.has(ancestor)) return
      ancestor = ancestor.parent
    }
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
    box.union(new THREE.Box3().copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld))
  })
  return box
}

function boxMm(box) {
  return {
    min: { x: box.min.x / MM, y: box.min.y / MM, z: box.min.z / MM },
    max: { x: box.max.x / MM, y: box.max.y / MM, z: box.max.z / MM },
    width: (box.max.x - box.min.x) / MM,
    height: (box.max.y - box.min.y) / MM,
    length: (box.max.z - box.min.z) / MM
  }
}

function meshBoxMm(mesh) {
  mesh.updateWorldMatrix(true, false)
  mesh.geometry.computeBoundingBox()
  return boxMm(new THREE.Box3().copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld))
}

function fakePayload() {
  return {
    group: new THREE.Group(),
    disposed: 0,
    cargoVisible: null,
    setCargoVisible(value) { this.cargoVisible = value },
    dispose() { this.disposed += 1 }
  }
}

test('原版实测包围盒保持基线；副本为独立重搭且不是整体缩放', () => {
  const original = createRgvVehicle(RAIL_PROFILE, { cargo: false })
  const copy = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false })
  const before = boxMm(measure(original.group))
  const after = boxMm(measure(copy.group))

  near(before.width, 216.855, 0.02, '原版总宽')
  near(before.length, 460.8, 0.02, '原版总长')
  near(before.height, 139.41, 0.02, '原版总高')
  near(before.min.y, 4.95, 0.02, '原版底脚底')
  near(before.max.y, 144.36, 0.02, '原版紧固件顶')

  near(after.width, 180.0, 0.02, '副本总宽')
  near(after.length, 230.4, 0.02, '副本总长')
  near(after.height, 139.55, 0.02, '副本总高')
  near(after.min.y, 4.95, 0.02, '副本底脚底')
  near(after.max.y, 144.5, 0.02, '副本紧固件顶')
  near(after.min.x, -90, 0.02)
  near(after.max.x, 90, 0.02)
  near(after.min.z, -115.2, 0.02)
  near(after.max.z, 115.2, 0.02)

  near(copy.layout.envelope.widthMm, 180)
  near(copy.layout.envelope.lengthMm, 230.4)
  near(copy.layout.envelope.heightMm, 139.55)

  const lengthRatio = after.length / before.length
  const widthRatio = after.width / before.width
  const heightRatio = after.height / before.height
  near(lengthRatio, 0.5, 0.001, '沿轨长度应约为原版一半')
  near(widthRatio, 0.83005, 0.001, '总宽约收至原版 83%')
  near(heightRatio, 1.001, 0.002, '高度基本保持')
  assert.ok(Math.abs(lengthRatio - widthRatio) > 0.2, '三向比例显著不同，不是统一缩放')
  assert.ok(Math.abs(heightRatio - 1) < 0.002)
  for (const axis of ['x', 'y', 'z']) near(copy.group.scale[axis], 1, 1e-12, '副本根节点不得缩放')
  for (const axis of ['x', 'y', 'z']) near(original.group.scale[axis], 1, 1e-12, '原版根节点保持')

  // 原版仍是双头四轮；副本创建后原版尺寸和轮组不受影响。
  assert.equal(original.wheels.length, 4)
  assert.equal(copy.wheels.length, 2)
  near(original.wheelBase, 1.32, 1e-12)
  assert.equal(copy.wheelBase, null)
  original.dispose()
  copy.dispose()
})

test('独立源码不含原工厂引用；结构只保留一套居中主头与左右两轮', () => {
  const source = fs.readFileSync(modulePath, 'utf8')
  assert.equal(/from\s+['"]\.\/rgvVehicle\.js['"]/.test(source), false)
  assert.equal(/\bcreateRgvVehicle\b/.test(source), false)

  const v = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: true })
  const counts = collectNamed(v.group)
  for (const name of [
    'single-head-top-plate', 'single-head-chassis', 'single-head-control-panel',
    'single-head-cover-left', 'single-head-cover-right',
    'single-head-rim-left', 'single-head-rim-right',
    'single-head-lamp-left', 'single-head-lamp-right',
    'single-head-frame-plusZ', 'single-head-frame-minusZ',
    'single-head-wheel-left', 'single-head-wheel-right',
    'single-head-wheel-carrier-left', 'single-head-wheel-carrier-right',
    'payload-mount', 'cargo'
  ]) assert.equal(counts.get(name), 1, `${name} 应唯一`)
  assert.equal(counts.get('single-head-carrier-link-left'), 2)
  assert.equal(counts.get('single-head-carrier-link-right'), 2)
  for (const key of counts.keys()) {
    assert.equal(/rear-head|secondary-head|front-wheel|rear-wheel/.test(key), false, `不应存在副头部件 ${key}`)
  }

  assert.equal(v.axleCount, 1)
  assert.equal(v.axleZ, 0)
  assert.equal(v.wheelBase, null)
  assert.equal(v.wheels.length, 2)
  assert.equal(v.lampStrips.length, 2)
  assert.equal(v.group.children.filter((child) => /^single-head-wheel-(left|right)$/.test(child.name)).length, 2)
  for (const wheel of v.wheels) {
    near(wheel.position.z, 0, 1e-12, '两轮同轴于 z=0')
    near(wheel.position.y, v.axleY, 1e-12)
  }
  assert.ok(v.wheels[0].position.x * v.wheels[1].position.x < 0, '左右各一只，分居轨两侧')
  near(Math.abs(v.wheels[0].position.x), 0.24, 1e-12, '保留原轮心横向位置')
  near(Math.abs(v.wheels[1].position.x), 0.24, 1e-12)

  const invisible = []
  v.group.traverse((object) => { if (object.visible === false) invisible.push(object.name) })
  assert.deepEqual(invisible, ['cargo'], '只允许内置货件默认隐藏，车体不得靠隐藏副头伪装')

  const panels = []
  v.group.traverse((object) => { if (object.name === 'single-head-control-panel') panels.push(object) })
  assert.equal(panels.length, 1)
  const panelWorld = panels[0].getWorldPosition(new THREE.Vector3())
  assert.ok(panelWorld.x > 0, '唯一操作面板在 +X 操作侧')
  near(panelWorld.x, 82 * MM, 1e-9)
  near(panels[0].rotation.y, Math.PI / 2, 1e-12)
  assert.ok(panels[0].children.length > 10, '面板插件保留按钮/屏/USB 等细节')
  v.dispose()
})

test('框架收口、底架、侧罩、顶板与紧固件按集中尺寸落位且不漂浮', () => {
  const v = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false })
  const L = v.layout
  const d = v.dimensions
  near(L.plate.topYMm, PAYLOAD_MOUNT_Y / MM, 1e-12)
  near(L.plate.topYMm, 143.1, 1e-9)
  near(L.plate.bottomYMm, 129.6, 1e-9)
  near(L.chassis.topYMm, L.plate.bottomYMm, 1e-9, '底架顶面贴顶板底面')
  near(L.chassis.bottomYMm, 121.5, 1e-9)
  near(L.rim.topYMm, L.plate.bottomYMm, 1e-9, '侧边框顶面贴顶板底面')
  near(L.frame.topYMm, L.plate.bottomYMm, 1e-9, '端框顶梁贴顶板底面')
  near(L.frame.innerZMm, L.chassis.endZMm, 1e-9, '端框内侧面与底架端面无缝对接')
  near(L.frame.footBottomYMm, 4.95, 1e-9)
  near(L.cover.outerHalfWidthMm, 82, 1e-9)
  near(L.cover.outerHalfWidthMm * 2, 164, 1e-9)
  near(L.plate.widthMm, 180, 1e-9)
  near(L.plate.lengthMm, 230.4, 1e-9)
  near(L.rim.innerHalfWidthMm, L.chassis.halfWidthMm, 1e-9, '底架两端与左右边框内侧相接')
  near(L.rim.outerHalfWidthMm, 78, 1e-9)
  near(L.rim.thicknessMm, 13.4, 1e-9)
  near(L.rim.centerXMm, 71.3, 1e-9)
  near(L.chassis.widthMm, 129.2, 1e-9)
  near(L.rim.centerYMm, d.rim.centerYMm)
  near(L.cover.centerYMm, d.cover.centerYMm)

  assert.ok(L.rim.bottomYMm > L.railTopFlangeTopYMm || L.rim.innerHalfWidthMm > L.railHalfWidthMm,
    '侧边框位于轨顶翼缘外侧')
  assert.ok(L.rim.innerHalfWidthMm > L.railHalfWidthMm)
  assert.ok(L.carrier.chassisAboveTopFlangeMm > 0.8 && L.carrier.chassisAboveTopFlangeMm < 1.0,
    '底架在轨顶翼缘上方留约 0.9 mm 间隙')
  near(L.carrier.chassisAboveTopFlangeMm, 0.9, 1e-9)
  assert.ok(L.carrier.forkToRailClearanceMm > 0, '轮叉内侧面不得穿入轨顶翼缘')
  assert.ok(L.carrier.forkToWheelClearanceMm > 0, '轮叉与承载轮之间须有装配间隙')
  near(L.carrier.forkToRailClearanceMm, 1.0, 1e-9)
  near(L.carrier.forkToWheelClearanceMm, 4.24, 1e-9)
  assert.ok(L.carrier.stubAxleToHubOverlapMm > 0, '短轴必须伸入轮毂')
  near(L.carrier.stubAxleToHubOverlapMm, 3.66, 1e-9)
  assert.ok(L.carrier.forkTopOuterHalfWidthMm <= L.chassis.halfWidthMm + 1e-9)
  assert.ok(L.carrier.bearingOuterHalfWidthMm <= L.chassis.halfWidthMm + 1e-9)

  const plateBox = meshBoxMm(v.group.getObjectByName('single-head-top-plate'))
  near(plateBox.min.y, 129.6, 0.01)
  near(plateBox.max.y, 143.1, 0.01)
  near(plateBox.width, 180, 0.01)
  near(plateBox.length, 230.4, 0.01)
  const chassisBox = meshBoxMm(v.group.getObjectByName('single-head-chassis'))
  near(chassisBox.min.y, 121.5, 0.01)
  near(chassisBox.max.y, 129.6, 0.01)
  near(chassisBox.length, 162, 0.01)
  for (const endName of ['plusZ', 'minusZ']) {
    const topBar = meshBoxMm(v.group.getObjectByName(`single-head-frame-top-bar-${endName}`))
    near(topBar.max.y, 129.6, 0.01, `${endName} 顶梁上沿贴顶板底面`)
    near(Math.abs(topBar.min.z + topBar.max.z) / 2, 85.5, 0.01)
  }

  assert.equal(L.fasteners.positions.length, 4)
  near(L.fasteners.ringBottomYMm, L.plate.topYMm, 1e-9)
  near(L.fasteners.holeTopYMm, 144.5, 1e-9)
  near(L.fasteners.holeBottomYMm, 143.9, 1e-9)
  for (let i = 1; i <= 4; i++) {
    const ring = v.group.getObjectByName(`single-head-fastener-ring-${i}`)
    const hole = v.group.getObjectByName(`single-head-fastener-socket-${i}`)
    assert.ok(ring && hole)
    const rb = meshBoxMm(ring)
    near(rb.min.y, 143.1, 0.01, '紧固件环底贴顶板上表面')
    near(rb.max.y, 144.1, 0.01)
    assert.ok(rb.min.x >= -90 && rb.max.x <= 90 && rb.min.z >= -115.2 && rb.max.z <= 115.2)
    assert.ok(hole.position.y > ring.position.y)
    near(hole.position.x, ring.position.x, 1e-12)
    near(hole.position.z, ring.position.z, 1e-12)
  }
  near(v.payloadMount.position.x, 0, 1e-12)
  near(v.payloadMount.position.y, PAYLOAD_MOUNT_Y, 1e-12)
  near(v.payloadMount.position.z, 0, 1e-12)
  assert.equal(v.payloadMount.children.length, 0)
  assert.equal(v.getPayload(), null)

  assert.ok(L.lamp.outerHalfWidthMm <= L.plate.halfWidthMm, '灯条外凸不得超出顶板')
  assert.ok(L.panel.outerHalfWidthMm <= L.plate.halfWidthMm, '操作面板外凸不得超出顶板')
  near(L.lamp.outerHalfWidthMm, 85.33, 1e-9)
  near(L.panel.outerHalfWidthMm, 86.545, 1e-9)
  near(L.plate.widthMm, 180)
  assert.ok(L.plate.widthMm >= d.cargo.palletWidthMm, '顶板须容纳既有标准托盘宽度')
  assert.ok(L.plate.lengthMm >= d.cargo.palletLengthMm, '顶板须容纳既有标准托盘长度')
  v.dispose()
})

test('原轨左右两侧各一只承载轮落在下翼缘行走面，轮顶保留间隙', () => {
  const v = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false })
  const L = v.layout
  const runway = runwayY(RAIL_PROFILE)
  near(L.runwayScene, runway, 1e-12)
  near(L.axleYScene, 0.328, 1e-12, '保留原轮半径/轴高')
  near(L.wheelRadiusMm, 0.193 / MM, 1e-9)
  near(L.runwayYMm, 24.3, 1e-9)
  near(L.railTopFlangeTopYMm, 120.6, 1e-9)
  near(L.railHalfWidthMm, 54, 1e-9)
  assert.ok(L.carrier.wheelOuterHalfWidthMm < L.railHalfWidthMm, '整只轮位于下翼缘宽度内')
  near(L.carrier.wheelOuterHalfWidthMm, 50.76, 1e-9)

  for (const wheelGroup of v.wheels) {
    const box = boxMm(measure(wheelGroup, []))
    near(box.min.y, 24.3, 0.03, '轮底落在行走面 24.3 mm')
    near(box.max.y, 93.78, 0.03)
    assert.ok(box.max.y < L.ceilingScene / MM, '轮顶低于轨顶翼缘下表面')
    near(L.ceilingScene / MM - L.axleYMm - L.wheelRadiusMm, 6.12, 0.02, '轮顶与轨顶翼缘下表面间隙')
    if (wheelGroup.position.x < 0) {
      assert.ok(box.max.x < 0 && box.min.x > -54, '左轮在轨左侧下翼缘上')
    } else {
      assert.ok(box.min.x > 0 && box.max.x < 54, '右轮在轨右侧下翼缘上')
    }
    // 轮毂盖按原车结构只向轮外侧凸出，整组包围盒并非左右对称；轮心应以轮胎本体为准。
    const treadBox = boxMm(measure(wheelGroup.children[0], []))
    near((treadBox.min.x + treadBox.max.x) / 2, wheelGroup.position.x / MM, 0.02)
    near((treadBox.min.z + treadBox.max.z) / 2, 0, 0.02)
  }
  assert.equal(v.wheels.filter((wheel) => wheel.position.x < 0).length, 1)
  assert.equal(v.wheels.filter((wheel) => wheel.position.x > 0).length, 1)
  assert.ok(v.wheels.every((wheel) => Math.abs(wheel.position.z) < 1e-12))
  v.dispose()
})

test('灯色、屏幕、主题、轮转与转向均只作用于当前实例', () => {
  const a = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false, screenText: '—' })
  const b = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false, screenText: '—' })
  assert.notEqual(a.stateMat, b.stateMat)
  assert.equal(a.lampStrips.length, 2)
  assert.ok(a.lampStrips.every((strip) => strip.material === a.stateMat))
  const defaultLamp = a.stateMat.color.getHex()
  a.setLampColor('#ff3b30')
  assert.equal(a.stateMat.color.getHexString(), 'ff3b30')
  assert.equal(b.stateMat.color.getHex(), defaultLamp)
  a.setLampColor('#34c759')
  assert.equal(a.lampStrips[0].material.color.getHexString(), '34c759')
  assert.equal(a.lampStrips[1].material.color.getHexString(), '34c759')
  assert.equal(b.stateMat.color.getHex(), defaultLamp)

  assert.notEqual(a.screenTexture, b.screenTexture)
  assert.notEqual(a.screenTexture.image, b.screenTexture.image)
  const aVersion = a.screenTexture.version
  const bVersion = b.screenTexture.version
  drawnLabels.length = 0
  a.setScreenValue('12.5')
  assert.ok(a.screenTexture.version > aVersion, '更新屏幕应触发 CanvasTexture 上传')
  assert.equal(b.screenTexture.version, bVersion, '另一实例屏幕版本不变')
  assert.ok(drawnLabels.includes('12.5'))
  const afterA = a.screenTexture.version
  b.setScreenValue('48')
  assert.equal(a.screenTexture.version, afterA)
  assert.ok(b.screenTexture.version > bVersion)
  assert.ok(drawnLabels.includes('48'))

  const bDeck = b.materials.deckMat.color.getHex()
  const bCover = b.materials.coverMat.color.getHex()
  a.applyTheme(true)
  assert.equal(a.materials.deckMat.color.getHex(), 0x2a2e35)
  assert.equal(a.materials.coverMat.color.getHex(), 0xdfe4ea)
  assert.equal(b.materials.deckMat.color.getHex(), bDeck)
  assert.equal(b.materials.coverMat.color.getHex(), bCover)
  a.applyTheme(false)
  assert.equal(a.materials.deckMat.color.getHex(), 0x30343a)
  assert.equal(a.materials.coverMat.color.getHex(), 0xe8ebef)

  a.spinWheels(0.25)
  assert.ok(a.wheels.every((wheel) => Math.abs(wheel.rotation.x - 0.25) < 1e-12))
  assert.ok(b.wheels.every((wheel) => Math.abs(wheel.rotation.x) < 1e-12))
  a.setSteer(0.18)
  assert.ok(a.wheels.every((wheel) => Math.abs(wheel.rotation.y - 0.18) < 1e-12))
  assert.ok(b.wheels.every((wheel) => Math.abs(wheel.rotation.y) < 1e-12))
  a.spinWheels(0.05)
  assert.ok(a.wheels.every((wheel) => Math.abs(wheel.rotation.x - 0.3) < 1e-12))
  assert.ok(a.wheels.every((wheel) => Math.abs(wheel.rotation.y - 0.18) < 1e-12))
  a.dispose()
  b.dispose()
})

test('内置货物贴合顶板/托盘/纸箱层级；外部载荷挂载、替换、卸载与清理符合接口', () => {
  const v = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: true })
  const cargo = v.group.getObjectByName('cargo')
  assert.ok(cargo)
  assert.equal(cargo.visible, false)
  const pallet = cargo.children[0]
  const carton = cargo.children[1]
  const bands = cargo.children.slice(2)
  const palletBox = meshBoxMm(pallet)
  const cartonBox = meshBoxMm(carton)
  near(palletBox.min.y, 143.1, 0.01, '托盘底面贴顶板上表面')
  near(palletBox.max.y, 152.1, 0.01)
  near(palletBox.width, 176.4, 0.01)
  near(palletBox.length, 223.2, 0.01)
  near(cartonBox.min.y, palletBox.max.y, 0.01, '纸箱底面贴托盘上表面')
  near(cartonBox.max.y, 213.3, 0.01)
  near(cartonBox.width, 147.6, 0.01)
  near(cartonBox.length, 190.8, 0.01)
  assert.equal(bands.length, 2)
  for (const band of bands) {
    const bandBox = meshBoxMm(band)
    assert.ok(bandBox.min.y < cartonBox.max.y && bandBox.max.y > cartonBox.max.y, '打包带跨过纸箱顶面')
    near(bandBox.max.y, 214.56, 0.02)
  }
  assert.ok(palletBox.width <= v.layout.plate.widthMm)
  assert.ok(palletBox.length <= v.layout.plate.lengthMm)

  v.setCargoVisible(true)
  assert.equal(cargo.visible, true)
  const p1 = fakePayload()
  v.mountPayload(p1)
  assert.equal(v.getPayload(), p1)
  assert.equal(p1.group.parent, v.payloadMount)
  assert.equal(cargo.visible, false, '外部载荷优先，内置货件让位')
  const p2 = fakePayload()
  v.mountPayload(p2)
  assert.equal(p1.disposed, 1, '替换载荷时清理旧载荷')
  assert.equal(v.getPayload(), p2)
  assert.equal(p1.group.parent, null)
  v.setCargoVisible(false)
  assert.equal(p2.cargoVisible, false)
  assert.equal(cargo.visible, false)
  v.setCargoVisible(true)
  assert.equal(p2.cargoVisible, true)
  assert.equal(cargo.visible, false)

  const removed = v.unmountPayload()
  assert.equal(removed, p2)
  assert.equal(p2.disposed, 1)
  assert.equal(v.getPayload(), null)
  assert.equal(v.payloadMount.children.length, 0)
  assert.equal(cargo.visible, true, '卸载后恢复先前请求的内置货物可见性')

  const p3 = fakePayload()
  v.mountPayload(p3, { dispose: false })
  const kept = v.unmountPayload({ dispose: false })
  assert.equal(kept, p3)
  assert.equal(p3.disposed, 0, 'dispose:false 时由调用方负责载荷资源')
  assert.equal(v.payloadMount.children.length, 0)
  assert.equal(v.getPayload(), null)
  v.dispose()
})

test('dispose 幂等清理全部自有几何/材质/纹理与已挂载荷，不误伤另一实例', () => {
  const a = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: true })
  const b = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: true })
  let screenDisposed = 0
  let geometryDisposed = 0
  let materialDisposed = 0
  let bMaterialDisposed = 0
  a.screenTexture.addEventListener('dispose', () => { screenDisposed += 1 })
  a.group.getObjectByName('single-head-top-plate').geometry.addEventListener('dispose', () => { geometryDisposed += 1 })
  a.materials.deckMat.addEventListener('dispose', () => { materialDisposed += 1 })
  b.materials.deckMat.addEventListener('dispose', () => { bMaterialDisposed += 1 })
  const payload = fakePayload()
  a.mountPayload(payload)

  a.dispose()
  assert.equal(payload.disposed, 1)
  assert.equal(payload.group.parent, null)
  assert.equal(screenDisposed, 1)
  assert.equal(geometryDisposed, 1)
  assert.equal(materialDisposed, 1)
  assert.equal(bMaterialDisposed, 0)
  a.dispose()
  assert.equal(payload.disposed, 1, '重复 dispose 不重复清理载荷')
  assert.equal(screenDisposed, 1)
  assert.equal(geometryDisposed, 1)
  assert.equal(materialDisposed, 1)

  // b 的实例资源保持可用。
  b.setLampColor('#0a84ff')
  assert.equal(b.stateMat.color.getHexString(), '0a84ff')
  b.spinWheels(0.1)
  assert.ok(b.wheels.every((wheel) => Math.abs(wheel.rotation.x - 0.1) < 1e-12))
  b.setScreenValue('77')
  assert.ok(b.screenTexture.version > 0)
  const extra = fakePayload()
  b.mountPayload(extra)
  assert.equal(b.getPayload(), extra)
  b.dispose()
  assert.equal(extra.disposed, 1)
  assert.equal(bMaterialDisposed, 1)
})

test('尺寸集中且可调；修改顶板/侧罩尺寸会推导出新布局，默认常量保持冻结', () => {
  assert.ok(Object.isFrozen(RGV_SINGLE_HEAD_DIMENSIONS))
  assert.ok(Object.isFrozen(RGV_SINGLE_HEAD_DIMENSIONS.plate))
  assert.ok(Object.isFrozen(RGV_SINGLE_HEAD_DIMENSIONS.carrier.linkCenterYMm))
  assert.equal(Object.isFrozen(RGV_SINGLE_HEAD_DIMENSIONS) && (() => {
    try { RGV_SINGLE_HEAD_DIMENSIONS.plate.widthMm = 999 } catch {}
    return RGV_SINGLE_HEAD_DIMENSIONS.plate.widthMm === 180
  })(), true)

  const custom = structuredClone(RGV_SINGLE_HEAD_DIMENSIONS)
  custom.plate.widthMm = 188
  custom.plate.lengthMm = 240
  custom.cover.outerHalfWidthMm = 86
  const layout = computeRgvSingleHeadLayout(RAIL_PROFILE, custom)
  near(layout.rim.outerHalfWidthMm, 82, 1e-9)
  near(layout.cover.centerXMm, 82, 1e-9)
  near(layout.lamp.outerHalfWidthMm, 89.33, 1e-9)
  near(layout.panel.outerHalfWidthMm, 90.545, 1e-9)
  near(layout.envelope.widthMm, 188, 1e-9)
  near(layout.envelope.lengthMm, 240, 1e-9)
  near(layout.envelope.heightMm, 139.55, 1e-9)

  const v = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false, dimensions: custom })
  const box = boxMm(measure(v.group))
  near(box.width, 188, 0.02)
  near(box.length, 240, 0.02)
  near(box.height, 139.55, 0.02)
  near(v.group.getObjectByName('single-head-top-plate').position.y / MM, 136.35, 1e-9)
  near(v.payloadMount.position.y, PAYLOAD_MOUNT_Y, 1e-12)
  near(v.group.getObjectByName('single-head-lamp-right').children[2].position.x / MM, 88.25, 1e-9)
  near(v.group.getObjectByName('single-head-control-panel').position.x / MM, 86, 1e-9)
  assert.equal(v.dimensions, custom)
  v.dispose()
})

test('交付的独立预览 HTML 自含、无外部脚本/样式/字体依赖', () => {
  const htmlPath = path.join(here, 'rgv-single-head-preview.html')
  assert.ok(fs.existsSync(htmlPath), '应先运行 rgv-single-head-build-preview.mjs 生成离线预览')
  const html = fs.readFileSync(htmlPath, 'utf8')
  assert.ok(html.length > 300_000, '应内联 three.js 与两套车模的真实运行包')
  assert.ok(html.includes('__RGV_SINGLE_HEAD_PREVIEW__'))
  assert.equal(html.includes('/*__PREVIEW_BUNDLE__*/'), false)
  assert.equal(/<script\b[^>]*\bsrc\s*=/i.test(html), false)
  assert.equal(/<link\b[^>]*\bhref\s*=/i.test(html), false)
  assert.equal(/<img\b[^>]*\bsrc\s*=\s*['"]https?:/i.test(html), false)
  assert.equal(/@import\s+(?:url\()?['"]?https?:/i.test(html), false)
  assert.equal(/<script\b[^>]*\btype\s*=\s*['"]module['"]/i.test(html), false, 'file:// 下使用 IIFE，不依赖模块跨域加载')
})
