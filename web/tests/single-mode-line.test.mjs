import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MODULE_LIBRARY,
  TRACK_MODULES,
  getModule,
  getLibraryEntry,
  resolveParams,
  worldPorts,
  worldPaths,
  buildPortIndex,
  buildRouteFromMap,
  createSingleModeLineMap,
  createDefaultMap,
  serializeMap,
  parseMap,
  tapTransitionsFrom
} from '../src/components/track-models/trackRegistry.js'
import {
  SINGLE_MODE_LINE_LAYOUT as L,
  SINGLE_MODE_LINE_STATIONS,
  singleModeAdjacentTravelSeconds
} from '../src/components/track-models/singleModeLineLayout.js'
import {
  createSingleModeSimulation,
  stepSingleModeSimulation,
  sampleSingleModeVehicles,
  computeSingleModeMetrics,
  requestSingleModeStation
} from '../src/components/map-editor/singleModeLineSimulation.js'
import { RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import {
  RGV_SINGLE_HEAD_DIMENSIONS,
  computeRgvSingleHeadLayout
} from '../src/components/track-models/rgvSingleHeadVehicle.js'

function near(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应接近 ${expected}`)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const viewPath = path.resolve(here, '../src/views/SingleModeLineView.vue')

test('straight / translation：长度可自定义且 length 最小值统一为 200 mm', () => {
  const straight = getModule('straight')
  const translation = getModule('translation')
  assert.equal(straight.params.length.min, 200)
  assert.equal(translation.params.length.min, 200)
  assert.equal(resolveParams(straight, { length: 680 }).length, 680)
  const translated = resolveParams(translation, { length: 840 })
  assert.equal(translated.length, 840)
  assert.deepEqual(translation.paths(translated)[2].points, [
    { x: -486.1, y: 0, z: -420 }, { x: -486.1, y: 0, z: 420 }
  ])
})

test('端头单条切轨：追加注册而不破坏原模块，1/2 号位与跳段可逆', () => {
  assert.equal(MODULE_LIBRARY.length, 8)
  assert.equal(MODULE_LIBRARY[6].id, 'end-transfer')
  assert.deepEqual(Object.keys(TRACK_MODULES), [
    'straight', 'curve-left', 'curve-right', 'rotation-left', 'rotation-right',
    'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'
  ])
  const entry = getLibraryEntry('end-transfer')
  assert.equal(entry.moduleId, 'end-transfer')
  assert.equal(entry.icon, 'endTransfer')
  const def = getModule('end-transfer')
  assert.equal(def.kind, 'endTransfer')
  assert.equal(def.params.length.min, 200, '端头切轨活动轨统一最小长度为 200 mm')
  assert.equal(def.params.length.default, 470)
  const customLength = resolveParams(def, { length: 620 })
  assert.equal(customLength.length, 620, '端头切轨长度可自定义')
  assert.deepEqual(def.paths(customLength)[0].points, [
    { x: -125, y: 0, z: 310 }, { x: -125, y: 0, z: 0 },
    { x: 125, y: 0, z: 0 }, { x: 125, y: 0, z: 310 }
  ])
  assert.equal(def.uiKind, '端头切轨')
  assert.equal(def.entryPort, 'lane1')
  assert.deepEqual(resolveParams(def, {}), { pitch: 250, length: 470 })
  const ports = def.ports(resolveParams(def, {}))
  assert.deepEqual(ports.map((port) => [port.id, port.x, port.z, port.dirX, port.dirZ]), [
    ['lane1', -125, 235, 0, 1],
    ['lane2', 125, 235, 0, 1]
  ])
  const path = def.paths(resolveParams(def, {}))[0]
  assert.equal(path.id, 'transfer')
  assert.equal(path.from, 'lane1')
  assert.equal(path.to, 'lane2')
  assert.deepEqual(path.jumps, [{ index: 1, bridge: { from: 0, to: 1 } }])
  const reverse = tapTransitionsFrom({ id: 'x', moduleId: 'end-transfer', x: 0, z: 0, rot: 0, params: {} }, 'lane2')[0]
  assert.equal(reverse.reversed, true)
  assert.deepEqual(reverse.jumps[0], { index: 1, bridge: { from: 1, to: 0 } })
})

test('独立单模线地图：8180×510 包络、轨距 250、端头中点切换，四件配对成 15420 mm 行车环', () => {
  const map = createSingleModeLineMap()
  assert.equal(map.length, 4)
  assert.deepEqual(map.map((item) => [item.id, item.moduleId]), [
    ['m1', 'straight'], ['m2', 'straight'], ['m3', 'end-transfer'], ['m4', 'end-transfer']
  ])
  assert.deepEqual(L.stationX, [490, 1310, 2040, 2890, 3410, 4010, 4610, 5210, 6210, 7510])
  assert.equal(SINGLE_MODE_LINE_STATIONS.length, 10)
  assert.equal(L.widthMm, 8180)
  assert.equal(L.heightMm, 510)
  assert.equal(L.gaugeMm, 250)
  assert.equal(L.topMarginMm, 106)
  assert.equal(L.lowerRailZ - L.upperRailZ, 250)
  const ports = Object.fromEntries(map.flatMap((item) => worldPorts(item).map((port) => [`${item.id}:${port.id}`, port.world])))
  const close = (a, b) => { near(a.x, b.x, 1e-6); near(a.z, b.z, 1e-6); return true }
  assert.ok(close(ports['m1:in'], { x: 470, z: 106 }))
  assert.ok(close(ports['m1:out'], { x: 7710, z: 106 }))
  assert.ok(close(ports['m2:in'], { x: 470, z: 356 }))
  assert.ok(close(ports['m2:out'], { x: 7710, z: 356 }))
  assert.ok(close(ports['m3:lane1'], { x: 470, z: 356 }))
  assert.ok(close(ports['m3:lane2'], { x: 470, z: 106 }))
  assert.ok(close(ports['m4:lane1'], { x: 7710, z: 106 }))
  assert.ok(close(ports['m4:lane2'], { x: 7710, z: 356 }))
  const index = buildPortIndex(map)
  assert.equal(index.free.length, 0)
  assert.equal(index.links.size, 8)
  const route = buildRouteFromMap(map)
  assert.ok(route)
  // 端头切轨在活动轨中点横移，每端只计入两段半长直行。
  near(route.length, 15420, 1e-6)
  assert.deepEqual(route.steps.map((step) => `${step.instanceId}:${step.variantId}`), [
    'm1:through', 'm4:transfer', 'm2:through', 'm3:transfer'
  ])
  assert.equal(route.jumps.length, 2)
  assert.deepEqual(route.jumps.map((jump) => [jump.instanceIndex, Math.round(jump.s), jump.bridge]), [
    [3, 7475, { from: 0, to: 1 }],
    [2, 15185, { from: 0, to: 1 }]
  ])
  assert.deepEqual(route.jumps.map((jump) => map[jump.instanceIndex]?.id), ['m4', 'm3'])
  const rightJump = route.jumps[0]
  near(rightJump.x, 7945, 1e-6)
  near(rightJump.z, 106, 1e-6)
  near(rightJump.to.x, 7945, 1e-6)
  near(rightJump.to.z, 356, 1e-6)
  const leftJump = route.jumps[1]
  near(leftJump.x, 235, 1e-6)
  near(leftJump.z, 356, 1e-6)
  near(leftJump.to.x, 235, 1e-6)
  near(leftJump.to.z, 106, 1e-6)
  const allPaths = map.flatMap((item) => worldPaths(item))
  assert.equal(allPaths.length, 4)
})

test('旧图兼容：默认 19 件图与原模块标识不变，新模块可序列化并往返', () => {
  const original = createDefaultMap()
  assert.equal(original.length, 19)
  assert.equal(original.some((item) => item.moduleId === 'end-transfer'), false)
  const legacyRoundtrip = parseMap(serializeMap(original))
  assert.equal(legacyRoundtrip.error, null)
  assert.equal(legacyRoundtrip.instances.length, 19)
  assert.equal(legacyRoundtrip.instances.find((item) => item.id === 'm11').moduleId, 'curve-left')
  assert.equal(legacyRoundtrip.instances.find((item) => item.id === 'm17').moduleId, 'rotation-right')
  const map = createSingleModeLineMap()
  const parsed = parseMap(JSON.stringify(serializeMap(map)))
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances, parseMap(serializeMap(map)).instances)
  assert.equal(parsed.instances.filter((item) => item.moduleId === 'end-transfer').length, 2)
})

test('11 辆同时在线：稳态车头时距≤4s、整圈≤54s、无追尾且端头切轨独占', () => {
  const map = createSingleModeLineMap()
  const route = buildRouteFromMap(map)
  const sim = createSingleModeSimulation({ route, instances: map, layout: L })
  assert.equal(sim.cars.length, 11)
  assert.equal(sim.transfers.length, 2)
  assert.equal(sim.stations.length, 10)
  // 窄型单车头车长 230.4 mm + 60 mm 净空假设 = 290.4 mm 最小中心距。
  assert.equal(sim.carLength, 230.4)
  assert.equal(sim.minGap, 60)
  near(sim.minCenterGap, 290.4, 1e-6)
  near(sim.guardDistance, 470 / 2 + 230.4 / 2 + 0.5, 1e-6)
  let sawShifting = false
  let minGap = Infinity
  for (let frame = 0; frame < 60 * 130; frame++) {
    stepSingleModeSimulation(sim, 1 / 60)
    const samples = sampleSingleModeVehicles(sim)
    assert.equal(samples.length, 11)
    for (const sample of samples) assert.ok(Number.isFinite(sample.x) && Number.isFinite(sample.z) && Number.isFinite(sample.heading))
    const positions = sim.cars.map((car) => car.s).sort((a, b) => a - b)
    for (let i = 0; i < positions.length; i++) {
      const next = i === positions.length - 1 ? positions[0] + sim.routeLength : positions[i + 1]
      minGap = Math.min(minGap, next - positions[i])
    }
    const shifting = sim.cars.filter((car) => car.state === 'shifting')
    if (shifting.length) sawShifting = true
    assert.ok(shifting.length <= 2)
    for (const transfer of sim.transfers) {
      assert.ok(transfer.progress >= -1e-9 && transfer.progress <= 1 + 1e-9)
      assert.ok(shifting.filter((car) => car.shuttle?.transferIndex === transfer.transferIndex).length <= 1)
    }
  }
  assert.ok(sawShifting, '应观察到载车横移')
  assert.ok(minGap >= 290.4 - 1e-6, `最小中心距 ${minGap} 不得小于 290.4 mm`)
  assert.ok(minGap - sim.carLength >= 60 - 1e-6, `车头到前车车尾净空 ${minGap - sim.carLength} 不得小于 60 mm`)
  const metrics = computeSingleModeMetrics(sim)
  assert.equal(metrics.onlineCount, 11)
  assert.equal(metrics.vehicleCount, 11)
  assert.equal(metrics.routeLengthMm, 15420)
  assert.ok(metrics.lastLapSeconds > 0 && metrics.lastLapSeconds <= 54, `最近圈时 ${metrics.lastLapSeconds}`)
  assert.ok(metrics.maxLapSeconds <= 54, `最大圈时 ${metrics.maxLapSeconds}`)
  assert.ok(metrics.maxStationHeadwaySeconds <= 4, `最大工位车头时距 ${metrics.maxStationHeadwaySeconds}`)
  near(metrics.theoreticalLapSeconds, 15420 / 420 + 2, 1e-9)
  near(metrics.theoreticalStationHeadwaySeconds, metrics.theoreticalLapSeconds / 11, 1e-9)
  for (const car of sim.cars) assert.ok(car.lapsCompleted >= 2, `${car.id} 应至少完成两圈`)
  for (const transfer of sim.transfers) {
    assert.ok(transfer.shiftsCompleted >= 2)
    assert.ok(transfer.resetCompleted >= 2)
  }
  assert.equal(sim.activeRequest, null)
})

test('工位请求：任意单工位下一辆在线车响应≤4s，不把最远直达 16.7s 混作 4s', () => {
  const map = createSingleModeLineMap()
  const route = buildRouteFromMap(map)
  const sim = createSingleModeSimulation({ route, instances: map, layout: L })
  for (let frame = 0; frame < 60 * 100; frame++) stepSingleModeSimulation(sim, 1 / 60)
  let maxResponse = 0
  for (let index = 0; index < 10; index++) {
    const request = requestSingleModeStation(sim, index)
    assert.ok(request)
    assert.equal(request.stationIndex, index)
    assert.equal(sim.activeRequest.id, request.id)
    assert.match(request.assignedCarId, /^car-\d\d$/)
    let frames = 0
    while (!request.completed && frames < 60 * 10) {
      stepSingleModeSimulation(sim, 1 / 60)
      frames++
    }
    assert.equal(request.completed, true, `工位 ${index} 应在 4s 内完成下一辆到达`)
    assert.ok(request.responseSeconds > 0 && request.responseSeconds <= 4, `工位 ${index} 响应 ${request.responseSeconds}`)
    maxResponse = Math.max(maxResponse, request.responseSeconds)
    assert.equal(sim.activeRequest, null)
    assert.equal(sim.lastCompletedRequest.id, request.id)
    assert.equal(sim.lastCompletedRequest.completed, true)
  }
  const metrics = computeSingleModeMetrics(sim)
  assert.equal(metrics.requestsCompleted, 10)
  assert.ok(metrics.maxResponseSeconds <= 4)
  assert.ok(Math.abs(metrics.lastResponseSeconds - sim.lastCompletedRequest.responseSeconds) < 1e-9)
  assert.ok(maxResponse <= 4)
  const adjacent = singleModeAdjacentTravelSeconds()
  assert.equal(adjacent.length, 9)
  assert.ok(Math.max(...adjacent.map((item) => item.seconds)) <= 4)
  near(metrics.maxAdjacentStationSeconds, 1300 / 420, 1e-9)
  near(metrics.maxAnyStationTravelSeconds, (7510 - 490) / 420, 1e-9)
  assert.ok(metrics.maxAnyStationTravelSeconds > 4)
})

test('确定性与控制：暂停/零步长不推进，复位还原初相位，非法参数不污染状态', () => {
  const map = createSingleModeLineMap()
  const route = buildRouteFromMap(map)
  const a = createSingleModeSimulation({ route, instances: map, layout: L })
  const b = createSingleModeSimulation({ route, instances: map, layout: L })
  assert.deepEqual(sampleSingleModeVehicles(a), sampleSingleModeVehicles(b))
  for (let frame = 0; frame < 300; frame++) {
    stepSingleModeSimulation(a, 1 / 60)
    stepSingleModeSimulation(b, 1 / 60)
  }
  assert.deepEqual(sampleSingleModeVehicles(a), sampleSingleModeVehicles(b))
  const before = JSON.stringify(sampleSingleModeVehicles(a))
  const timeBefore = a.time
  stepSingleModeSimulation(a, 0)
  stepSingleModeSimulation(a, -1)
  assert.equal(a.time, timeBefore)
  assert.equal(JSON.stringify(sampleSingleModeVehicles(a)), before)
  assert.equal(requestSingleModeStation(a, 99), null)
  assert.equal(a.requests.length, 0)
  const c = createSingleModeSimulation({ route, instances: map, layout: L })
  assert.deepEqual(sampleSingleModeVehicles(c), sampleSingleModeVehicles(createSingleModeSimulation({ route, instances: map, layout: L })))
  for (const vehicle of sampleSingleModeVehicles(c)) {
    assert.ok(vehicle.x >= -1e-6 && vehicle.x <= 8180 + 1e-6)
    assert.ok(vehicle.z >= 106 - 1e-6 && vehicle.z <= 356 + 1e-6)
  }
})

test('窄型单车头接入：仿真车长与已交付车模外形一致，视图 11 辆车改挂齿轮版单车头且不触碰通用双头车', () => {
  // 1) 仿真/布局车长直接对齐已交付车模的计算外形，不再保留通用双头车的 460.8 mm。
  const modelLayout = computeRgvSingleHeadLayout(RAIL_PROFILE, RGV_SINGLE_HEAD_DIMENSIONS)
  assert.equal(L.vehicleLengthMm, 230.4)
  assert.equal(L.vehicleLengthMm, RGV_SINGLE_HEAD_DIMENSIONS.plate.lengthMm)
  near(modelLayout.envelope.lengthMm, L.vehicleLengthMm, 1e-9, '单车头不含货外形长度应等于仿真车长')
  assert.ok(modelLayout.envelope.widthMm < L.gaugeMm, '窄型车体宽度应小于轨距 250 mm')
  assert.equal(L.minGapMm, 60)
  // 既有仿真参数不被车模切换改动：11 车、420 mm/s、载车横移 1.0 s、空载回位 0.25 s。
  assert.equal(L.vehicleCount, 11)
  assert.equal(L.speedMmPerSec, 420)
  assert.equal(L.shiftSeconds, 1.0)
  assert.equal(L.resetSeconds, 0.25)
  // 内置示意货件足印不超出 230.4 mm 顶板长度：含货时外形长度仍取 230.4 mm。
  assert.ok(RGV_SINGLE_HEAD_DIMENSIONS.cargo.palletLengthMm <= L.vehicleLengthMm)
  assert.ok(RGV_SINGLE_HEAD_DIMENSIONS.cargo.cartonLengthMm <= L.vehicleLengthMm)
  // 由 layout 派生的最小中心距、端头 guard 与仿真内部一致。
  const map = createSingleModeLineMap()
  const sim = createSingleModeSimulation({ route: buildRouteFromMap(map), instances: map, layout: L })
  near(sim.minCenterGap, 230.4 + 60, 1e-9)
  near(sim.guardDistance, L.transferLengthMm / 2 + 230.4 / 2 + 0.5, 1e-9)

  // 2) 视图层：11 辆同时在线车全部由窄型单车头齿轮版工厂创建，不再引用通用双头车工厂。
  const source = fs.readFileSync(viewPath, 'utf8')
  assert.ok(source.includes("import { PIN_DRIVE, createRgvPinRackVehicle } from '../components/track-models/rgvPinRackVehicle.js'"))
  assert.equal(/\bcreateRgvVehicle\b/.test(source), false, '单模线视图不应再引用通用双头车工厂')
  assert.equal(source.includes('rgvVehicle.js'), false, '单模线视图不应再导入 rgvVehicle.js')
  assert.ok(source.includes('for (let index = 0; index < layout.vehicleCount; index++)'))
  assert.ok(source.includes('const veh = createRgvPinRackVehicle({'))
  // 编号沿用 01..11 的屏幕文本；灯色、阴影、销毁沿用原调用链。
  assert.ok(source.includes("screenText: String(index + 1).padStart(2, '0')"))
  assert.ok(source.includes('veh.setLampColor(tones[index % tones.length])'))
  assert.ok(source.includes('veh.setLampColor(sample.state === \'shifting\' ? \'#f59e0b\' : (sample.tone || tones[sample.index % tones.length]))'))
  assert.ok(source.includes('veh.setTravel(sample.x - GEAR_LINE_ZERO)'))
  assert.ok(source.includes('veh.dispose()'))
  assert.ok(source.includes('window.__singleModeLineApp = inspectionProbe'))
  assert.ok(source.includes('if (window.__singleModeLineApp === inspectionProbe) delete window.__singleModeLineApp'))
  // 内置货件只构建、保持隐藏（旧页面同样未调用 setCargoVisible(true)）。
  assert.ok(source.includes('cargo: true'))
  assert.equal(/setCargoVisible\(\s*true\s*\)/.test(source), false, '单模线默认不显示内置货件')
  assert.equal(/\.setCargoVisible\s*\(/.test(source), false, '单模线视图不调用 setCargoVisible 打开内置货件')
  // 3) 朝向：单车头只有一端主车头，端头切轨只平移不旋转；车身朝向固定 +X，不随行驶方向翻转。
  assert.ok(source.includes('const SINGLE_HEAD_YAW = Math.PI / 2'))
  assert.ok(source.includes('veh.group.rotation.y = SINGLE_HEAD_YAW'))
  assert.equal(/veh\.group\.rotation\.y\s*=\s*sample\.heading/.test(source), false)
  assert.ok(source.includes('const runtime = createGearLineTrack(instance)'))
})
