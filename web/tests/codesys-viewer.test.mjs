import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Mesh, PerspectiveCamera, Sprite, Vector3 } from 'three'
import { createRgvPinRackVehicle } from '../src/components/track-models/rgvPinRackVehicle.js'
import { createPinRackTrack } from '../src/components/track-models/pinRackTrack.js'
import { createViewerDetail } from '../src/codesys/viewerDetail.js'
import { pushMotion, sampleMotion } from '../src/codesys/viewerMotion.js'

test('连续 200ms 位置反馈只在样本间移动，中断后不外推，零点和反向均有效', () => {
  const m = {}, opts = { enabled: true, limit: 300, length: 15420 }
  assert.equal(pushMotion(m, 15380, 0, opts), true)
  assert.equal(pushMotion(m, 40, 200, opts), false)
  assert.equal(sampleMotion(m,300), 15420)
  assert.equal(sampleMotion(m,400), 40)
  assert.equal(pushMotion(m, 15380, 400, opts), false)
  assert.equal(sampleMotion(m,500), 0)
  assert.equal(sampleMotion(m,5000), 15380)
  assert.equal(pushMotion(m, 100, 5100, opts), true)
  assert.equal(pushMotion(m, 1000, 5300, opts), true)
  assert.equal(pushMotion(m, 1100, 5500, { ...opts, enabled: false }), true)
  assert.equal(sampleMotion(m,5500), 1100)
})

test('原地横移进度可以补帧，提前收到新值不倒退，最长补 250ms', () => {
  const m = {}, opts = { enabled: true, limit: 0.4 }
  pushMotion(m, 0, 0, opts)
  pushMotion(m, 0.2, 200, opts)
  assert.equal(sampleMotion(m, 300), 0.1)
  pushMotion(m, 0.4, 300, opts)
  assert.equal(sampleMotion(m, 300), 0.1)
  assert.equal(sampleMotion(m, 400), 0.4)
  pushMotion(m, 0.6, 700, opts)
  assert.equal(sampleMotion(m, 950), 0.6)
})

test('不跨越切轨插值，直线不把终点当作起点', () => {
  const opts = { enabled: true, limit: 300, length: 5000, transfers: [{ routePositionMm: 800 }, { routePositionMm: 4990 }] }
  for (const [a,b] of [[780,800],[800,820],[810,790],[4970,50],[50,4970]]) {
    const m = {}
    pushMotion(m,a,0,opts)
    assert.equal(pushMotion(m,b,200,opts),true)
    assert.equal(sampleMotion(m,200),b)
  }
  const straight = {}
  pushMotion(straight, 4900, 0, opts)
  assert.equal(pushMotion(straight, 20, 200, { ...opts, length: 0 }), true)
})

test('远景保留灯色、货物、负载和定制网格，近景及销毁恢复原几何与拾取层', () => {
  const detail = createViewerDetail()
  const car = createRgvPinRackVehicle({ cargo: true })
  const rack = createPinRackTrack(300)
  const overlay = new Mesh(), custom = new Group()
  custom.add(overlay)
  detail.vehicle(car)
  detail.track(rack)
  detail.vehicle({ ...car, group: custom, visual: {} })
  const load = new Mesh()
  car.payloadMount.add(load)
  car.setLampColor('#ef4444')
  car.setCargoVisible(true)
  const deck = car.group.getObjectByName('single-head-top-plate')
  const pins = rack.getObjectByName('vertical-pins')
  const geo = deck.geometry
  const camera = new PerspectiveCamera(34, 1, 0.1, 260)
  function at(distance, quality = 'auto') {
    camera.position.z = distance
    detail.update(camera, new Vector3(), 880, quality)
  }
  at(52)
  assert.equal(detail.count(),2)
  assert.notEqual(deck.geometry,geo)
  assert.equal(pins.layers.mask,0)
  assert.equal(car.group.getObjectByName('cargo').visible,true)
  for (const mesh of [car.lampStrips[0],overlay,load]) assert.equal(mesh.layers.mask,1)
  assert.equal(car.lampStrips[0].material.color.getHex(),0xef4444)
  at(21)
  assert.equal(detail.count(),2)
  at(8)
  assert.equal(detail.count(),0)
  assert.equal(deck.geometry,geo)
  at(21)
  assert.equal(detail.count(),0)
  at(52,'full')
  assert.equal(detail.count(),0)
  at(52)
  detail.dispose()
  assert.equal(deck.geometry,geo)
  assert.equal(pins.layers.mask,1)
  car.dispose()
})

test('近景工位标签限制投影宽度，回到全景恢复原尺寸', () => {
  const detail = createViewerDetail(), camera = new PerspectiveCamera(34,1,0.1,260)
  const group = new Group(), label = new Sprite()
  label.scale.set(2.4,0.6,1)
  group.add(label)
  detail.station(group)
  for (const z of [8,52]) {
    camera.position.z = z
    camera.updateMatrixWorld()
    detail.update(camera,new Vector3(),880,'auto')
    const width = 440 * camera.projectionMatrix.elements[5] * label.scale.x / z
    if (z===8) assert.ok(Math.abs(width-112)<0.001)
    else assert.equal(label.scale.x,2.4)
  }
})
