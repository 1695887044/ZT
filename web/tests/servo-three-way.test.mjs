import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { MM, RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { buildPart, PARTS_SWITCH_DURATION_SEC } from '../src/parts-library/partModels.js'

const make = () => buildPart('track-servo-three-way')
const offset = 1e-5
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < offset, actual + ' ≠ ' + expected)

function stops(model) {
  const arrived = []
  for (let i = 0; model.isMoving() && i < 600; i++) {
    model.update(0.025)
    const { text } = model.getStatus()
    if (text.endsWith('到位') && text !== arrived.at(-1)) arrived.push(text)
  }
  assert.equal(model.isMoving(), false)
  return arrived
}

test('三轨同轴，底部无支架或驱动件，三个工作位的轨顶色带在公共端重合', () => {
  const part = make()
  const [rotor] = part.root.children
  assert.equal(part.root.children.length, 1)
  assert.deepEqual(rotor.children.map(c => c.name), ['left-curve', 'center-straight', 'right-curve'])
  const box = new Box3().setFromObject(part.root)
  near(box.min.y, RAIL_PROFILE.bottomSlotY - RAIL_PROFILE.flangeSlotThickness / 2)
  near(box.max.y, RAIL_PROFILE.topSlotY + RAIL_PROFILE.flangeSlotThickness / 2)
  near(box.getCenter(new Vector3()).z, 0)
  const local = rotor.children.map(c => c.matrix.clone())
  for (const [action,degree,rail,x,z] of [[null,0,1,0,480],['to-left',-90,0,-415,-180],['to-right',90,2,415,-180]]) {
    if (action) { part.invoke(action); stops(part) }
    near(rotor.rotation.y, degree * Math.PI / 180)
    part.root.updateMatrixWorld(true)
    rotor.children.forEach((c,i) => assert.ok(c.matrix.equals(local[i])))
    const stripe = rotor.children[rail].children.find(c => c.material.isMeshBasicMaterial)
    const positions = stripe.geometry.attributes.position
    const vertices = Array.from({length: positions.count}, (_,i) => new Vector3().fromBufferAttribute(positions,i).applyMatrix4(stripe.matrixWorld).divideScalar(MM))
    const entry = vertices.filter(pt => Math.abs(pt.z + 480) < 0.001)
    assert.ok(entry.length > 0)
    const entryBox = new Box3().setFromPoints(entry)
    near(entryBox.getCenter(new Vector3()).x, 0)
    near(entryBox.max.x - entryBox.min.x, 15)
    const exit = vertices.filter(pt => Math.abs(degree ? pt.x - x : pt.z - z) < 0.001)
    assert.ok(exit.length > 0)
    const center = new Box3().setFromPoints(exit).getCenter(new Vector3())
    assert.ok(Math.abs(center.x - x) < 0.001 && Math.abs(center.z - z) < 0.001)
  }
  part.dispose()
})

test('左转、右转之间先回中并保持，完整一轮回归中位', () => {
  const part = make()
  const rotor = part.root.children[0]
  assert.equal(part.invoke('unknown').accepted, false)
  assert.equal(part.invoke('to-center').accepted, false)
  assert.ok(part.invoke('to-left').accepted)
  part.update(PARTS_SWITCH_DURATION_SEC / 2)
  near(rotor.rotation.y, -Math.PI / 4)
  assert.deepEqual(stops(part), ['左转到位'])
  assert.ok(part.invoke('to-right').accepted)
  part.update(PARTS_SWITCH_DURATION_SEC)
  near(rotor.rotation.y, 0)
  part.update(.3)
  near(rotor.rotation.y, 0)
  assert.ok(part.isMoving())
  assert.deepEqual(stops(part), ['直行到位','右转到位'])
  part.invoke('to-left')
  assert.deepEqual(stops(part), ['直行到位','左转到位'])
  part.invoke('to-center'); stops(part)
  assert.ok(part.invoke('cycle').accepted)
  assert.equal(part.invoke('cycle').accepted, false)
  assert.deepEqual(stops(part), ['左转到位','直行到位','右转到位','直行到位'])
  near(rotor.rotation.y, 0)
  part.dispose()
})

test('中途改选按实际角度回中，不跳位，退出时释放共用资源', () => {
  const part = make()
  const rotor = part.root.children[0]
  part.invoke('cycle'); part.update(.5)
  const angle = rotor.rotation.y
  assert.ok(angle < 0)
  assert.ok(part.invoke('to-right').accepted)
  near(rotor.rotation.y, angle)
  assert.deepEqual(stops(part), ['直行到位','右转到位'])
  part.invoke('cycle'); part.update(PARTS_SWITCH_DURATION_SEC)
  assert.ok(part.invoke('to-center').accepted)
  assert.equal(part.isMoving(), false)
  const assets = new Set()
  rotor.traverse(c => { if (c.isMesh) { assets.add(c.geometry); assets.add(c.material) } })
  let released = 0
  for (const a of assets) a.addEventListener('dispose', () => { released++ })
  part.dispose(); part.dispose()
  assert.equal(released, assets.size)
  assert.equal(part.root.children.length, 0)
})
