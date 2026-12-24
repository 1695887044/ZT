import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { MM } from '../src/components/track-models/railProfile.js'
import { PIN_RACK } from '../src/components/track-models/pinRackTrack.js'
import { PIN_DRIVE, createRgvPinRackVehicle } from '../src/components/track-models/rgvPinRackVehicle.js'
import { createRgvSingleHeadVehicle } from '../src/components/track-models/rgvSingleHeadVehicle.js'
import { createGearLineTrack, GEAR_LINE_ZERO } from '../src/components/track-models/gearLineTrack.js'
import { buildRouteFromMap, createSingleModeLineMap } from '../src/components/track-models/trackRegistry.js'
import { createSingleModeSimulation, stepSingleModeSimulation, sampleSingleModeVehicles } from '../src/components/map-editor/singleModeLineSimulation.js'
import { buildPart } from '../src/parts-library/partModels.js'

function near(a, b, epsilon = 1e-6) {
  assert.ok(Math.abs(a - b) < epsilon, a + ' ≠ ' + b)
}

function pinsInWorld(track, row) {
  track.group.updateMatrixWorld(true)
  const pins = track.group.getObjectByName(row).getObjectByName('vertical-pins')
  const matrix = new THREE.Matrix4()
  return Array.from({ length: pins.count }, (_, i) => {
    pins.getMatrixAt(i, matrix)
    return new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(pins.matrixWorld).divideScalar(MM)
  }).sort((a, b) => a.x - b.x)
}

test('两条长轨和两端活动轨的上下排同向、等距，接缝前后共用齿相', () => {
  const [top, bottom, left, right] = createSingleModeLineMap().map(createGearLineTrack)
  for (const [index, track] of [top, bottom].entries()) {
    left.setProgress(1 - index)
    right.setProgress(index)
    for (const side of ['rack-upper', 'rack-lower']) {
      const row = [left, track, right].flatMap(part => pinsInWorld(part, side))
      assert.equal(row.length, 39 + 603 + 39)
      for (let i = 0; i < row.length; i++) {
        const pin = row[i]
        near(pin.z, (index ? 356 : 106) - PIN_RACK.pinX)
        near(pin.y, side === 'rack-upper' ? PIN_DRIVE.gearY : 2 * PIN_DRIVE.railY - PIN_DRIVE.gearY)
        near(pin.x, GEAR_LINE_ZERO + (i - 340 + 0.5) * PIN_RACK.pitch)
      }
    }
    const box = part => new THREE.Box3().setFromObject(part.group)
    near((box(track).min.x - box(left).max.x) / MM, 1, 0.01)
    near((box(right).min.x - box(track).max.x) / MM, 1, 0.01)
    assert.ok(box(track).min.y > 0)
  }
})

test('窄型副本独立装配，原车、载荷、灯带和销毁互不影响', () => {
  const original = createRgvSingleHeadVehicle()
  const car = createRgvPinRackVehicle()
  assert.ok(original.group.getObjectByName('single-head-wheel-right'))
  assert.equal(original.group.getObjectByName('drive-pinion'), undefined)
  assert.equal(car.group.getObjectByName('single-head-wheel-right'), undefined)
  assert.equal(car.group.getObjectByName('single-head-wheel-carrier-left'), undefined)
  assert.equal(car.group.getObjectsByProperty('name', 'drive-pinion').length, 1)
  assert.equal(car.lampStrips.length, 2)
  assert.equal(car.wheels.length, 2)
  const rest = car.pinion.rotation.y
  car.spinWheels(1)
  near(car.wheels[0].rotation.x, 1)
  assert.ok(car.pinion.rotation.y < rest)
  car.setTravel(0)
  near(car.pinion.rotation.y, rest)
  assert.equal(car.layout.envelope.lengthMm, 230.4)
  assert.equal(car.payloadMount.position.y, original.payloadMount.position.y)
  const oldLamp = original.stateMat.color.getHex()
  car.setLampColor('#f0a921')
  assert.equal(original.stateMat.color.getHex(), oldLamp)
  let disposed = 0
  car.mountPayload({ group: new THREE.Group(), dispose() { disposed++ } })
  assert.equal(original.getPayload(), null)
  const geometry = car.group.getObjectByName('pinion-teeth').geometry
  geometry.addEventListener('dispose', () => disposed++)
  car.dispose()
  car.dispose()
  assert.equal(disposed, 2)
  assert.ok(original.group.getObjectByName('single-head-control-panel'))
  original.dispose()
})

test('按实际齿面每 0.1 mm 采样，单个节距内上排圆销进出齿槽且不穿过齿面或夹板', () => {
  const car = createRgvPinRackVehicle()
  const gear = car.group.getObjectByName('pinion-teeth')
  car.group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(gear, true)
  near((box.max.y + box.min.y) / (2 * MM), PIN_DRIVE.gearY)
  assert.ok((box.max.y - box.min.y) / MM < PIN_RACK.gap - 1.6)
  assert.ok(box.min.x / MM < PIN_RACK.pinX && box.max.x / MM < car.layout.rim.innerHalfWidthMm)
  const pts = gear.geometry.getAttribute('position')
  const center = new THREE.Vector3()
  const vertex = new THREE.Vector3()
  const triangle = new THREE.Triangle()
  for (let i = 0; i <= 120; i++) {
    const travel = i / 10
    car.setTravel(travel)
    car.group.position.z = travel * MM
    car.group.updateMatrixWorld(true)
    const inverse = gear.matrixWorld.clone().invert()
    let nearest = Infinity
    for (const z of [-18, -6, 6, 18, 30]) {
      center.set(PIN_RACK.pinX, PIN_DRIVE.gearY, z).multiplyScalar(MM).applyMatrix4(inverse)
      for (let j = 0; j < pts.count; j += 3) {
        triangle.setFromAttributeAndIndices(pts, j, j + 1, j + 2)
        // 挤出体圆孔封口处可能有两顶点重合，零面积三角形无可测量的面。
        if (triangle.getArea() === 0) continue
        triangle.closestPointToPoint(center, vertex)
        nearest = Math.min(nearest, vertex.distanceToSquared(center))
      }
    }
    const gap = Math.sqrt(nearest) - PIN_RACK.diameter / 2
    assert.ok(gap > 0 && gap < 0.5, '位移 ' + travel + ' mm，最近销与实际齿面间隙 ' + gap)
  }
  car.dispose()
})

test('11 车跑完一圈，两端横移时车轨同心、驱动角固定，进出接缝与倒行连续', () => {
  const instances = createSingleModeLineMap()
  const route = buildRouteFromMap(instances)
  const sim = createSingleModeSimulation({ route, instances })
  const tracks = new Map(instances.map(item => [item.id, createGearLineTrack(item)]))
  const cars = sim.cars.map(() => createRgvPinRackVehicle({ cargo: false }))
  assert.equal(cars.length, 11)
  const seen = new Set()
  const previous = []
  for (let frame = 0; frame < 900; frame++) {
    stepSingleModeSimulation(sim, 0.05)
    for (const t of sim.transfers) tracks.get(t.instanceId).setProgress(t.progress)
    for (const sample of sampleSingleModeVehicles(sim)) {
      const { x, z, index, state, transferInstanceId } = sample
      const car = cars[index]
      car.setTravel(x - GEAR_LINE_ZERO)
      const angle = car.pinion.rotation.y
      const prev = previous[index]
      if (prev) near((angle - prev.angle) * PIN_DRIVE.pitchRadius, prev.x - x)
      if (state === 'shifting') {
        const track = tracks.get(transferInstanceId).group
        near(x, track.position.x / MM)
        near(z, track.position.z / MM)
        if (prev?.state === 'shifting') near(angle, prev.angle)
        seen.add(index + '-' + transferInstanceId)
      }
      previous[index] = { x, state, angle }
    }
  }
  assert.equal(seen.size, 22)
  for (const car of cars) car.dispose()
})

test('部件库在原车之外可剖视、往复及暂停齿轮版，恢复后外壳、上盖和下排均可见', () => {
  const part = buildPart('rgv-pin-rack')
  const pinion = part.root.getObjectByName('drive-pinion')
  const body = part.root.getObjectByName('pin-rack-body')
  const cover = part.root.getObjectByName('rack-upper').getObjectByName('outer-cheek')
  const lower = part.root.getObjectByName('rack-lower')
  assert.ok(part.invoke('drive-view').accepted)
  assert.ok(!body.visible && !cover.visible && pinion.visible && lower.visible)
  const start = pinion.rotation.y
  part.invoke('drive-run')
  part.update(Math.PI / 2)
  near(start - pinion.rotation.y, 3 * 2 * Math.PI / PIN_DRIVE.teeth)
  part.update(Math.PI)
  const reverse = pinion.rotation.y
  near(reverse - start, 3 * 2 * Math.PI / PIN_DRIVE.teeth)
  part.invoke('drive-run')
  part.update(1)
  near(pinion.rotation.y, reverse)
  part.invoke('drive-view')
  assert.ok(body.visible && cover.visible && pinion.visible && lower.visible)
  part.dispose()
})
