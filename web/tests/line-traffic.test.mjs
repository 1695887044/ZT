import test from 'node:test'
import assert from 'node:assert/strict'
import sample from '../../docs/ai-engineering/examples/two-lines.map.json' with { type: 'json' }
import { parseMap } from '../src/components/track-models/trackRegistry.js'
import { createLineExample, planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { advanceLineTraffic, createLineTraffic, planTraffic, WHEEL_SPAN } from '../src/components/track-models/lineTraffic.js'
import { mapVehicles, restoreVehicleMounts, saveMounts, validateMountSettings, pruneMapPayloads } from '../src/components/payloads/mountSettings.js'
import { retainedVehicleLines } from '../src/components/map-editor/mapDocumentStore.js'

const wrap = (distance, length) => ((distance % length) + length) % length
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b)
function multiple(line, count) {
  const { vehicle, ...rest } = line
  return { ...rest, vehicles: Array.from({ length: count }, (_, i) => ({ ...vehicle, id: line.id + '-' + i })) }
}
function plans(n, example = parseMap(sample)) {
  return planLineRuns(example.instances, example.lines.map(line => multiple(line, n))).map(planTraffic)
}
const fleetFor = plan => createLineTraffic(plan, plan.vehicles.map(({ id }) => ({ vehicleId: id })))

function inspect(fleet) {
  const { route: { length }, cars, bridges, visits, spacing } = fleet
  cars.forEach((car, i) => {
    const ahead = cars[(i + 1) % cars.length]
    if (cars.length > 1) assert.ok(wrap(ahead.s - car.s, length) > spacing - 1e-6, '不追越前车')
    if (car.shuttle) assert.equal(bridges.get(car.shuttle.visit.id).owner, car.vehicleId)
  })
  for (const visit of visits) {
    const occupants = cars.filter(car => wrap(car.s - visit.entry, length) <= visit.width)
    assert.ok(occupants.length <= 1)
    const bridge = bridges.get(visit.id)
    if (!occupants.length) continue
    const [car] = occupants
    assert.equal(bridge.returning, false)
    assert.equal(bridge.owner, car.vehicleId)
    if (car.shuttle?.visit === visit) continue
    const after = visit.jump && wrap(car.s - visit.entry, length) >= visit.jump.s - visit.entry - 1e-8
    close(bridge.progress, after ? visit.jump.bridge.to : visit.from)
  }
}

test('摩擦线 8 车连续运行，前车横移时后车等待，所有车可重复通过同一切轨', () => {
  for (const example of [parseMap(sample), createLineExample()]) {
    const [plan] = plans(8, example)
    const fleet = fleetFor(plan)
    const initial = fleet.cars.map(c => c.s)
    const transfers = new Set()
    let waited = false
    for (let i = 0; i < 9600; i++) {
      advanceLineTraffic(fleet, 0.025, i < 4800 ? 420 : 10000)
      inspect(fleet)
      for (const car of fleet.cars) {
        if (car.shuttle) transfers.add(car.vehicleId + '/' + car.shuttle.visit.id)
        if (car.waiting) waited = true
      }
    }
    assert.equal(transfers.size, fleet.cars.length * plan.route.jumps.length)
    assert.ok(waited)
    const reset = createLineTraffic(plan, fleet.cars)
    assert.deepEqual(reset.cars.map(c => c.s), initial)
    assert.ok(reset.cars.every(c => !c.waiting && !c.shuttle))
    inspect(reset)
  }
})

test('600 mm 端头切轨在后轮完全离开前保持到位，驶离后才开始空载复位', () => {
  const [plan] = plans(2)
  const fleet = fleetFor(plan), [car] = fleet.cars
  const [visit] = plan.visits, bridge = fleet.bridges.get(visit.id)
  let departing = false, reset = false
  for (let i = 0; i < 2000; i++) {
    advanceLineTraffic(fleet, .01, 420)
    if (bridge.owner !== car.vehicleId && !departing) continue
    const distance = car.s - visit.jump.s
    if (car.shuttle || distance < 0) continue
    departing = true
    if (distance <= 300 + WHEEL_SPAN) {
      assert.equal(bridge.progress, visit.jump.bridge.to)
      assert.equal(bridge.owner, car.vehicleId)
      assert.equal(bridge.returning, false)
    } else if (bridge.returning) {
      assert.equal(bridge.owner, null)
      reset = true
    } else if (reset) break
  }
  assert.ok(departing && reset)
  assert.equal(bridge.progress, visit.from)
})

test('双轨横移时按偏置 Mark 停车，后车等复位，越过环线零点仍持有活动轨', () => {
  const line = multiple({ id: 'A', name: '主线', plateId: 'friction', vehicle: { driveType: 'friction' } }, 5)
  const item = (id, moduleId, x, z, length, pitch, rot = 0) => ({ id, moduleId, lineId: line.id, x, y: 0, z, rot, params: { length, pitch } })
  const dual = item('D', 'dual-transfer', 0, 0, 760, 430)
  dual.markers = { mark: [{ pathId: 'main', offset: 315 }] }
  const items = [dual, item('in', 'straight', 0, -830, 900), item('out', 'straight', 430, 830, 900),
    item('front', 'end-transfer', 665, 1515, 470, 470, Math.PI), item('back', 'straight', 900, 0, 2560),
    item('rear', 'end-transfer', 450, -1515, 470, 900)]
  const plan = planTraffic(planLineRuns(items, [line])[0])
  close(plan.visits[0].jump.s, 315)
  const fleet = fleetFor(plan)
  const passed = new Set()
  for (let i = 0; i < 4000; i++) {
    advanceLineTraffic(fleet, .05, 10000)
    inspect(fleet)
    for (const car of fleet.cars) if (car.shuttle?.visit.id === 'D') passed.add(car.vehicleId)
  }
  assert.equal(passed.size, 5)
  dual.markers.mark[0].offset = 10
  assert.match(planTraffic(planLineRuns(items, [line])[0]).trialError, /轮组/)
})

test('销齿车整队往返，两端保留半车长度，车距不够拒绝该线仿真', () => {
  const [, plan] = plans(4, createLineExample())
  const fleet = fleetFor(plan)
  for (let i = 0; i < 5000; i++) {
    advanceLineTraffic(fleet, .05, 10000)
    const cars = fleet.cars
    assert.ok(cars[0].s >= plan.route.margin - 1e-6)
    assert.ok(cars.at(-1).s <= plan.route.length - plan.route.margin + 1e-6)
    for (let j = 1; j < cars.length; j++) close(cars[j].s - cars[j - 1].s, plan.spacing)
  }
  for (const blocked of plans(24, createLineExample())) {
    assert.match(blocked.trialError, /车距不足/)
    assert.throws(() => fleetFor(blocked), /车距不足/)
  }
})

test('按车保存顶装载荷及插件变量，换序无影响，删除和换板清理旧挂点、旧索引', () => {
  const lines = plans(2).map(p => p.line)
  const rows = restoreVehicleMounts({}, mapVehicles(lines))
  const [a, b, c, d] = rows
  a.payloadId = 'pallet'
  b.payloadId = 'three_axis'
  for (const row of [c, d]) {
    row.payloadId = 'xyz-stage'
    row.bindings['xyz-stage'] = { source: { kind: 'car', deviceId: row.vehicleId }, fields: {} }
  }
  const saved = saveMounts(rows, {}, true)
  validateMountSettings(saved, lines)
  assert.deepEqual(restoreVehicleMounts(saved, mapVehicles(lines).reverse()), [...rows].reverse())
  const changed = [{ ...lines[0], plateId: 'pin-rack' }, { ...lines[1], vehicles: lines[1].vehicles.slice(1) }]
  assert.throws(() => validateMountSettings(saved, changed), /车型/)
  // 显式型号不跟随换板。与地图提交一致，先按线路、板型、车号和原车型筛选可继承的车辆。
  assert.equal(mapVehicles(changed)[0].modelId, a.modelId)
  const retained = retainedVehicleLines(lines, changed)
  assert.deepEqual(mapVehicles(retained), [{ vehicleId: d.vehicleId, modelId: d.modelId }])
  const clean = pruneMapPayloads(saved, retained)
  validateMountSettings(clean, changed)
  assert.deepEqual(clean.mounts, [d])
  assert.deepEqual(Object.keys(clean.selected), [d.vehicleId])
  assert.deepEqual(Object.keys(clean.bindings), [d.vehicleId + '/xyz-stage'])
  assert.equal(saved.mounts.length, 4)
  assert.throws(() => saveMounts([{ ...d, payloadId: 'pallet' }], {}, true), /不匹配/)
})
