import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { MM } from '../src/components/track-models/railProfile.js'
import { buildPart, PARTS_SWITCH_DURATION_SEC as duration } from '../src/parts-library/partModels.js'

const make = params => buildPart('track-telescopic-transfer', { params })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, a + ' ≠ ' + b)
const x = obj => obj.getWorldPosition(new Vector3()).x / MM

function inspect(part) {
  const main = part.root.getObjectByName('main-rail')
  const aux = part.root.getObjectByName('aux-rail')
  const mark = main.getObjectByName('track-attachment-mark')
  assert.equal(mark.parent, main)
  assert.equal(main.parent, aux.parent)
  assert.deepEqual(main.parent.children, [main, aux])
  part.root.traverse(obj => {
    if (obj.geometry) assert.ok(main.getObjectById(obj.id) || aux.getObjectById(obj.id))
  })
  return () => {
    const bounds = new Box3().setFromObject(part.root)
    const frame = part.getFrameBox(bounds.clone())
    near(frame.min.x / MM, -254)
    near(frame.max.x / MM, 454)
    assert.ok(frame.clone().expandByScalar(1e-6).containsBox(bounds))
    near(x(main), x(mark))
    near(bounds.getSize(new Vector3()).z / MM, 600)
    return [x(main), x(aux)]
  }
}

test('分步伸出先等距横移，副轨对准主干道后只有主轨和 Mark 继续移动', () => {
  const part = make()
  const sample = inspect(part)
  assert.equal(part.invoke('cylinder-out').accepted, false)
  assert.equal(part.invoke('retract').accepted, false)
  for (const [step, action] of ['servo-out', 'cylinder-out'].entries()) {
    assert.ok(part.invoke(action).accepted)
    for (let i = 0; i <= 100; i++) {
      const [main, aux] = sample()
      const t = i / 100
      const travel = 200 * t * t * (3 - 2 * t)
      near(main, 200 * step + travel)
      near(aux, step === 0 ? travel - 200 : 0)
      part.update(duration / 100)
    }
    assert.ok(!part.isMoving())
    assert.equal(part.invoke(action).accepted, false)
  }
  assert.match(part.getStatus().detail, /中心距 400 mm/)
  part.dispose()
})

for (const mode of ['cylinder-first', 'servo-first', 'together']) {
  test('回程 ' + mode + ' 全程位置、间距和手动/自动复位一致', () => {
    const part = make()
    const sample = inspect(part)
    assert.ok(part.invoke('return-mode', mode).accepted)
    for (const auto of [false, true]) {
      if (auto) assert.ok(part.invoke('cycle').accepted)
      else {
        for (const action of ['servo-out', 'cylinder-out']) {
          assert.ok(part.invoke(action).accepted)
          part.update(duration)
        }
        assert.ok(part.invoke('retract').accepted)
      }
      let full = false
      let mid = false
      let last = -Infinity
      for (let i = 0; i < 400 && part.isMoving(); i++) {
        const [main, aux] = sample()
        const servo = aux + 200
        const cylinder = main - servo
        assert.ok(main - aux >= 200 - 1e-5 && main - aux <= 400 + 1e-5)
        if (!full) {
          assert.ok(main >= last)
          near(servo, Math.min(200, main))
          if (main >= 400 - 1e-5) {
            near(main, 400)
            full = true
          }
        } else {
          assert.ok(main <= last + 1e-5)
          if (mode === 'cylinder-first') near(servo, Math.min(200, main))
          if (mode === 'servo-first') near(cylinder, Math.min(200, main))
          if (mode === 'together') near(servo, cylinder)
          if (main > 90 && main < 190) mid = true
        }
        last = main
        part.update(0.025)
      }
      assert.ok(full && mid && !part.isMoving())
      const [main, aux] = sample()
      near(main, 0)
      near(aux, -200)
      assert.equal(part.getControls().find(c => c.id === 'return-mode').value, mode)
    }
    part.dispose()
  })
}

test('两段可用不同的行程，先收伺服时气缸仍伸出，第一段后也可直接收回', () => {
  const part = make({ servoTravel: 230, cylinderTravel: 170, length: 850 })
  const main = part.root.getObjectByName('main-rail')
  const aux = part.root.getObjectByName('aux-rail')
  part.invoke('return-mode', 'servo-first')
  for (const [action, m, a] of [['servo-out',230,0], ['retract',0,-230], ['servo-out',230,0], ['cylinder-out',400,0], ['retract',170,-230]]) {
    assert.ok(part.invoke(action).accepted)
    part.update(duration)
    near(x(main), m)
    near(x(aux), a)
  }
  assert.match(part.getStatus().detail, /中心距 400 mm/)
  part.dispose()
  assert.throws(() => make({ cylinderTravel: 0 }), RangeError)
})

test('动作和中间停留均可暂停，不能跳过第一段或中途改动回程方式', () => {
  const part = make()
  const sample = inspect(part)
  assert.equal(part.invoke('return-mode', 'other').accepted, false)
  assert.ok(part.invoke('cycle').accepted)
  for (let i = 0; i < 2; i++) {
    part.update(duration / 2)
    const before = sample()
    assert.ok(part.invoke('pause').accepted)
    assert.equal(part.isMoving(), false)
    for (const action of ['cycle', 'servo-out', 'cylinder-out', 'retract', 'return-mode']) {
      assert.equal(part.invoke(action, 'together').accepted, false)
    }
    part.update(10)
    assert.deepEqual(sample(), before)
    assert.ok(part.invoke('pause').accepted)
    assert.ok(part.isMoving())
  }
  for (let n = 0; n < 160 && part.isMoving(); n++) part.update(0.05)
  assert.ok(!part.isMoving())
  near(sample()[0], 0)
  part.dispose()
})
