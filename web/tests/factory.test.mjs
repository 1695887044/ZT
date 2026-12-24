import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveRoute } from '../src/platform/navigation.js'
import {
  ringAt,
  mainAt,
  axlePose,
  gearAt,
  branchAt,
  loop,
  branch,
  fork,
  join,
  gearCycle,
  gearSpan,
  shift,
  gearZ,
  gap
} from '../src/components/factory/layout.js'
import { advance, createFactory, event, inBuffer } from '../src/components/factory/simulation.js'
const near = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, x + ' ≠ ' + y)
test('R300 弯轨上前后轮轴分别贴合中心线，方向相反', () => {
  const c = { s: fork, b: (0.3 * Math.PI) / 4 }
  const p = axlePose(c, [{}, {}])
  const x = ringAt(fork).x,
    z = ringAt(fork).z + 0.3
  for (const d of [-0.1188, 0.1188]) {
    near(Math.hypot(p.x + d * Math.sin(p.yaw) - x, p.z + d * Math.cos(p.yaw) - z), 0.3)
  }
  near(p.front, -p.rear)
  assert.ok(p.front < 0)
})
const cars = (s) => [...s.ring, ...s.lines.flatMap((l) => l.cars), s.hoist, s.rack]
function boxes(s) {
  return [
    ...cars(s).map((c) => c.box),
    ...s.lines.flatMap((l) => [...l.feed, ...l.out]),
    ...s.empty,
    ...s.qc
  ].filter(Boolean)
}
function checkBoxes(s) {
  const b = boxes(s)
  assert.equal(new Set(b.map((x) => x.id)).size, b.length)
  assert.equal(s.serial - 85, b.length + s.returned)
}
test('工厂是独立书签，仍可访问双车、齿轮线及旧书签', () => {
  for (const name of ['single', 'factory'])
    assert.equal(resolveRoute('#/demo?scene=' + name).hash, '#/demo?scene=' + name)
  assert.equal(resolveRoute('#/singleline').hash, '#/demo?scene=single')
  assert.equal(resolveRoute('#/demo').hash, '#/demo')
  const s = createFactory()
  assert.equal(new Set(cars(s).map((v) => v.id)).size, 32)
  assert.deepEqual(
    s.lines.map((l) => l.busy.length),
    [10, 10]
  )
  for (const p of ['simulation', 'layout', 'building', 'hardware', 'stage'])
    assert.doesNotMatch(
      readFileSync(new URL('../src/components/factory/' + p + '.js', import.meta.url), 'utf8'),
      /WebSocket|fetch[(]|[/]api[/]/
    )
})
test('轨道接点连续，端头倒行不转车头', () => {
  for (const [a, b] of [
    [ringAt(loop), ringAt(0)],
    [branchAt(0), ringAt(fork)],
    [branchAt(branch), ringAt(join)]
  ]) {
    near(a.x, b.x)
    near(a.z, b.z)
    near(a.yaw, b.yaw)
  }
  for (const k of [-1, 1])
    for (const t of [0, gearSpan, gearSpan + shift, gearCycle - shift, gearCycle]) {
      const a = gearAt((t + gearCycle - 1e-6) % gearCycle, k),
        b = gearAt((t + 1e-6) % gearCycle, k)
      near(a.x, b.x, 0.00001)
      near(a.z, b.z, 0.00001)
      near(a.yaw, b.yaw)
    }
})
test('两段伸缩、气缸回收和副轨通行联动', () => {
  const s = createFactory(),
    b = s.lines[1]
  let stage1 = false,
    stage2 = false,
    back = false,
    passed = false
  for (let i = 0; i < 4000; i++) {
    advance(s, 0.02)
    if (b.cylinder > 0) near(b.servo, 1)
    if (b.servo > 0 && b.servo < 1 && b.t < 1.1) stage1 = true
    if (b.cylinder > 0 && b.cylinder < 1 && b.t < 2.2) stage2 = true
    if (b.cylinder > 0 && b.t > 5.7) back = true
    if (
      s.lines.some(
        (l) =>
          l.servo === 1 && s.ring.some((c) => c.b == null && c !== l.owner && Math.abs(c.s - l.gate) < 0.25)
      )
    )
      passed = true
  }
  assert.ok(stage1 && stage2 && back && passed)
})
test('A07 满料禁止叫料，恢复后优先派送。故障停车持续到解除', () => {
  const s = createFactory()
  event(s, 'full')
  event(s, 'urgent')
  assert.equal(s.urgent, false)
  advance(s, 6)
  assert.equal(s.lines[0].feed.length, 0)
  event(s, 'restore')
  event(s, 'urgent')
  advance(s, 0.1)
  assert.ok(boxes(s).some((b) => b.urgent && b.line === 'A' && b.station === 6))
  event(s, 'fault')
  const stopped = mainAt(s.ring[2])
  advance(s, 20)
  assert.deepEqual(mainAt(s.ring[2]), stopped)
  event(s, 'restore')
  advance(s, 50)
  assert.notDeepEqual(mainAt(s.ring[2]), stopped)
  checkBoxes(s)
})
test('质检暂停分流，四位缓存有上限，恢复后出库，天车往返', () => {
  const s = createFactory()
  event(s, 'blocked')
  advance(s, 95)
  assert.equal(s.shipped, 0)
  assert.ok(inBuffer(s) > 0 && inBuffer(s) <= 4)
  event(s, 'restore')
  advance(s, 110)
  assert.ok(s.shipped > 0 && s.returned > 1)
  checkBoxes(s)
})
test('BOX-0086 的同一件物料经过配送、加工、质检、包装和空箱回库', () => {
  const s = createFactory(),
    b = s.ring[0].box,
    seen = new Set()
  assert.equal(b.id, 'BOX-0086')
  for (let i = 0; i < 3600; i++) {
    advance(s, 0.1)
    if (s.lines[0].cars.some((c) => c.box === b)) seen.add('production')
    if (s.rack.box === b) seen.add('qc')
    if (s.hoist.box === b) seen.add('hoist')
    if (s.lastReturned === b.id) {
      seen.add('return')
      break
    }
  }
  assert.deepEqual([...seen], ['production', 'qc', 'hoist', 'return'])
  assert.ok(b.done)
  checkBoxes(s)
})
for (const type of ['normal', 'lock', 'fault', 'blocked', 'full', 'combined'])
  test('五分钟跟驰与端头独占 / ' + type, () => {
    const s = createFactory()
    let count = 0
    for (let i = 0; i < 15000; i++) {
      if (i === 310)
        for (const k of type === 'combined' ? ['lock', 'fault', 'blocked', 'full'] : [type]) event(s, k)
      if (i === 3600) event(s, 'restore')
      if (i === 5700) event(s, 'urgent')
      if (i === 10000) count = s.shipped
      advance(s, 0.02)
      if (i % 50 === 0) checkBoxes(s)
      assert.ok(inBuffer(s) <= 4 && s.empty.length <= 3 && s.qc.length <= 2)
      for (const l of s.lines) {
        if (l.owner && l.servo < 1)
          for (const c of s.ring)
            if (c !== l.owner && c.b == null) assert.ok(Math.min(gap(c.s, l.gate), gap(l.gate, c.s)) > 0.83)
        for (const [j, t] of [gearSpan, gearCycle - shift].entries())
          for (const c of l.cars) {
            const d = gap(t, c.s, gearCycle)
            if (d > gearCycle - 0.345 || d < shift + 0.345)
              near(gearAt(c.s, l.sign).z, -l.sign * gearZ + l.sign * (l.bridges[j] - 0.5) * 0.25)
          }
      }
      for (const [poses, min] of [
        [s.ring.map(mainAt), 0.55],
        ...s.lines.map((l) => [l.cars.map((c) => gearAt(c.s, l.sign)), 0.24])
      ]) {
        for (let a = 0; a < poses.length; a++)
          for (let b = 0; b < a; b++)
            assert.ok(
              (poses[a].x - poses[b].x) ** 2 + (poses[a].z - poses[b].z) ** 2 > min ** 2,
              '中心距不足 ' + s.time
            )
      }
    }
    assert.ok(s.shipped > count && s.processed > 0)
    checkBoxes(s)
  })
