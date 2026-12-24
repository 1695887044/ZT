import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MODULE_LIBRARY,
  MODULE_LIST,
  TRACK_MODULES,
  buildPortIndex,
  buildRouteFromMap,
  createDefaultMap,
  createTrackInstance,
  getLibraryEntry,
  getModule,
  parseMap,
  placeModuleAtPort,
  resolveParams,
  serializeMap,
  updateInstanceParamsWithLinkage,
  worldPaths,
  worldPorts
} from '../src/components/track-models/trackRegistry.js'
import { LIFT_MODULE, createLiftController, LIFT_ACTION, LIFT_PHASE } from '../src/components/track-models/liftTrack.js'

const PI = Math.PI
const clone = (value) => JSON.parse(JSON.stringify(value))
const snapshot = (value) => JSON.stringify(value)
const approx = (actual, expected, epsilon = 1e-6, label = '') => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${label}: 期望 ${expected}，实际 ${actual}`)
}

function straight(id, { x = 0, z = 0, rot = 0, length = 1200 } = {}) {
  const def = getModule('straight')
  return {
    id,
    moduleId: 'straight',
    name: def.name,
    params: resolveParams(def, { length }),
    x,
    y: 0,
    z,
    rot,
    station: null
  }
}

function liftAtPort(id, target, { length = 900, travel = 450 } = {}) {
  const pose = placeModuleAtPort('lift', { length, travel }, target.world, target.dir, 'in')
  assert.ok(pose, '提升切轨应能按入口端口解析落点')
  return {
    id,
    moduleId: 'lift',
    name: getModule('lift').name,
    params: { length: pose.params.length, travel: pose.params.travel },
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rot: pose.rot,
    station: null
  }
}

function placedStraightAfter(id, target, length = 800) {
  const pose = placeModuleAtPort('straight', { length }, target.world, target.dir, 'in')
  return {
    id,
    moduleId: 'straight',
    name: getModule('straight').name,
    params: { length },
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rot: pose.rot,
    station: null
  }
}

test('注册表接入：保留原七项顺序并追加 lift，模块库独立图标与沿轨默认直通契约', () => {
  assert.equal(MODULE_LIBRARY.length, 8)
  assert.deepEqual(MODULE_LIBRARY.map((item) => item.id), ['straight', 'curve', 'rotation', 'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'])
  const entry = getLibraryEntry('lift')
  assert.deepEqual({ ...entry }, { id: 'lift', moduleId: 'lift', uiKind: '提升切轨', tone: LIFT_MODULE.tone, icon: 'lift' })
  assert.equal('variants' in entry, false)
  assert.equal(MODULE_LIBRARY.filter((item) => item.id === 'lift').length, 1)
  assert.deepEqual(Object.keys(TRACK_MODULES), [
    'straight', 'curve-left', 'curve-right', 'rotation-left', 'rotation-right', 'translation', 'rot90_single', 'lift', 'end-transfer', 'dual-transfer'
  ])
  assert.equal(MODULE_LIST.includes(getModule('lift')), true)

  const def = getModule('lift')
  assert.equal(def.id, 'lift')
  assert.equal(def.kind, 'lift')
  assert.equal(def.uiKind, '提升切轨')
  assert.equal(def.editable, true)
  assert.equal(def.entryPort, 'in')
  assert.deepEqual(Object.keys(def.params), ['length', 'travel'])
  assert.deepEqual({ ...def.params.length }, { label: '活动轨长', unit: 'mm', min: 640, max: 4000, step: 20, default: 1200 })
  assert.deepEqual({ ...def.params.travel }, { label: '升降行程', unit: 'mm', min: 100, max: 2000, step: 10, default: 700 })
  assert.deepEqual(def.ports(resolveParams(def, {})).map((port) => [port.id, port.x, port.y, port.z, port.dirX, port.dirZ]), [
    ['in', 0, 0, -600, 0, -1],
    ['out', 0, 0, 600, 0, 1]
  ])
  assert.deepEqual(def.ports({ length: 1800, travel: 450 }).map((port) => [port.id, port.z]), [['in', -900], ['out', 900]])
  assert.equal(def.paths({ length: 1800, travel: 450 }).length, 1)
  assert.deepEqual({ ...def.paths({ length: 1800, travel: 450 })[0] }, {
    id: 'through',
    from: 'in',
    to: 'out',
    points: [{ x: 0, y: 0, z: -900 }, { x: 0, y: 0, z: 900 }],
    requiresUpperAligned: true,
    allowedPhases: ['upper-idle'],
    gate: 'runtime',
    activeProgress: [0, 0]
  })
  assert.deepEqual(def.actions.map((item) => item.id), ['UP', 'DOWN', 'RESET'])
  assert.deepEqual(def.actions.map((item) => item.control), ['direction', 'direction', 'reset'])
  assert.deepEqual(def.interlocks.map((item) => item.id), ['endpoint-motion-interlock', 'no-reversal-while-moving', 'car-follows-rail'])
  assert.deepEqual(def.interlocks.find((item) => item.id === 'endpoint-motion-interlock').ports, ['in', 'out'])
  assert.equal(def.interlocks.find((item) => item.id === 'no-reversal-while-moving').type, 'direction-switch-protection')
  const carRule = def.interlocks.find((item) => item.id === 'car-follows-rail')
  assert.equal(carRule.allowEmpty, true)
  assert.equal(carRule.allowLoaded, true)
  assert.equal(carRule.addOrRemoveVehicle, false)

  // 默认 19 件示例与旧路线不变，新增模块只出现在模块库与注册表末尾。
  const base = createDefaultMap()
  const baseBefore = snapshot(base)
  assert.equal(base.length, 19)
  assert.equal(base.some((item) => item.moduleId === 'lift'), false)
  const route = buildRouteFromMap(base)
  assert.equal(route.steps.length, 12)
  approx(route.length, 14352.566350559657, 1e-6, '默认路线长度')
  assert.equal(snapshot(base), baseBefore)
})

test('地图三维实例复用简版工厂：默认上位、不挂隐藏车，行程缩放只平移唯一活动总成', () => {
  const instance = {
    id: 'lift-3d',
    moduleId: 'lift',
    name: '提升切轨 3D',
    params: { length: 1000, travel: 420 },
    x: 180,
    y: 0,
    z: -360,
    rot: 0,
    station: null
  }
  const before = snapshot(instance)
  const built = createTrackInstance(instance)
  assert.equal(built.def.kind, 'lift')
  assert.equal(built.group.name, 'lift-lift-3d')
  assert.deepEqual(built.group.position.toArray(), [1, 0, -2])
  assert.deepEqual(built.group.children.map((child) => child.name), ['lift-moving-assembly'])
  assert.equal(built.vehicle, null)
  assert.equal(built.parts.vehicleGroup, null)
  assert.deepEqual(built.parts.movingAssembly.children.map((child) => child.name), ['lift-moving-rail'])
  assert.equal(built.parts.movingRailModel.group.name, 'lift-moving-rail-profile')
  assert.equal('carrierProfile' in built.parts, false)
  assert.equal(built.getVisualState().stage, 'ready')
  assert.equal(built.getVisualState().locked, false)
  assert.equal(built.getVisualState().vehicleVisible, false)
  assert.equal(built.getVisualState().movingAssemblyY, 0)
  built.setProgress(0.5)
  approx(built.parts.movingAssembly.position.y, -210 / 180, 1e-9, '中位 Y')
  approx(built.getVisualState().offsetMm, -210, 1e-9, '中位位移')
  built.setProgress(1)
  approx(built.parts.movingAssembly.position.y, -420 / 180, 1e-9, '下位 Y')
  assert.equal(built.getVisualState().stage, 'lower')
  assert.equal(built.group.getObjectByName('lift-carrier-profile'), undefined)
  assert.equal(built.parts.movingRail.position.y, 0)
  assert.equal(snapshot(instance), before, '实例化与纯进度设置不得改写地图实例')
  built.dispose()
  assert.equal(built.group.parent, null)
})

test('端口放置与沿轨方向：正向与 90° 旋转均只接一端，另一端口沿原行车方向延伸且路线经过提升切轨', () => {
  const base = [straight('s1', { rot: PI / 2 })]
  const baseBefore = snapshot(base)
  const target = buildPortIndex(base).free.find((item) => item.key === 's1:out')
  assert.ok(target)
  approx(target.world.x, 600, 1e-9)
  const lift = liftAtPort('lift-1', target, { length: 900, travel: 450 })
  approx(lift.x, 1050, 1e-9, '旋转 90° 后提升轨中心 X')
  approx(lift.z, 0, 1e-9, '提升轨中心 Z')
  approx(lift.rot, PI / 2, 1e-9, '沿轨方向随目标旋转')
  assert.equal(lift.y, 0)
  assert.deepEqual(lift.params, { length: 900, travel: 450 })
  assert.equal(lift.station, null)
  const map = [...base, lift]
  const index = buildPortIndex(map)
  assert.equal(index.links.get('s1:out'), 'lift-1:in')
  assert.equal(index.links.get('lift-1:out'), undefined)
  assert.equal(index.free.some((item) => item.key === 'lift-1:in'), false)
  assert.equal(index.free.some((item) => item.key === 'lift-1:out'), true)
  const ports = worldPorts(lift)
  assert.deepEqual(ports.map((port) => port.id), ['in', 'out'])
  approx(ports[0].world.x, 600, 1e-9)
  approx(ports[0].dir.dirX, -1, 1e-9)
  approx(ports[1].world.x, 1500, 1e-9)
  approx(ports[1].dir.dirX, 1, 1e-9)

  const paths = worldPaths(lift)
  assert.equal(paths.length, 1)
  assert.equal(paths[0].id, 'through')
  assert.equal(paths[0].from, 'in')
  assert.equal(paths[0].to, 'out')
  assert.deepEqual(paths[0].allowedPhases, ['upper-idle'])
  assert.equal(paths[0].gate, 'runtime')
  approx(paths[0].points[0].x, 600, 1e-9)
  approx(paths[0].points[1].x, 1500, 1e-9)
  assert.equal(paths[0].points.every((point) => point.y === 0), true)

  // 用同长同姿态的默认上位提升轨替换闭环中的 m1（1196 mm），连接与路线长度应保持原基线。
  const loop = createDefaultMap().map((item) => item.id === 'm1'
    ? { ...item, moduleId: 'lift', name: '载车提升切轨', params: { length: 1196, travel: 700 } }
    : item)
  const loopIndex = buildPortIndex(loop)
  assert.equal(loopIndex.free.length, 0, '上位直通替换后原闭环仍全部配对')
  assert.equal(loopIndex.links.size, 42)
  const route = buildRouteFromMap(loop)
  assert.ok(route, '旧路线规划应可把默认上位提升切轨当作直通段')
  assert.equal(route.steps.length, 12)
  const liftStep = route.steps.find((step) => step.instanceId === 'm1')
  assert.ok(liftStep, '路线经过提升切轨实例')
  assert.equal(loop[liftStep.instanceIndex].moduleId, 'lift')
  assert.equal(liftStep.variantId, 'through')
  approx(liftStep.endS - liftStep.startS, 1196, 1e-9, '只走完整直通段')
  approx(route.length, 14352.566350559657, 1e-6, '同长替换不改变闭环路线长度')
  assert.equal(snapshot(base), baseBefore, '放置解析与建图不得改写输入')

  // 独立状态机只做动作/门控，地图路线规划不订阅、不驱动它：运动中也不会自动播放升降。
  const controller = createLiftController({ length: 900, travel: 450 })
  assert.equal(controller.down().ok, true)
  const moving = controller.advance(0.5).state
  assert.equal(moving.phase, LIFT_PHASE.DESCENDING)
  assert.equal(moving.mainlineOpen, false)
  assert.deepEqual(worldPaths(lift)[0].allowedPhases, ['upper-idle'])
  assert.deepEqual(buildRouteFromMap(loop).steps.map((step) => step.instanceId), route.steps.map((step) => step.instanceId))
  assert.equal(controller.getState().direction, 'down')
  assert.equal(snapshot(base), baseBefore)
})

test('存档 JSON：提升轨参数往返保真，缺省取默认值，越界/非数值 lift 参数拒绝且不影响旧图', () => {
  const base = [straight('s1')]
  const target = buildPortIndex(base).free.find((item) => item.key === 's1:out')
  const map = [...base, liftAtPort('lift-1', target, { length: 920, travel: 360 })]
  const before = snapshot(map)
  const serialized = serializeMap(map, { name: '提升轨往返' })
  const raw = clone(serialized)
  const json = JSON.stringify(serialized)
  assert.equal(raw.version, 1)
  assert.equal(raw.units, 'mm')
  assert.deepEqual(raw.modules.find((item) => item.moduleId === 'lift').params, { length: 920, travel: 360 })
  const parsed = parseMap(json)
  assert.ok(parsed.instances)
  assert.equal(parsed.error, null)
  assert.deepEqual(parsed.instances, map)
  assert.deepEqual(serializeMap(parsed.instances, { name: '提升轨往返' }), raw)
  assert.equal(snapshot(map), before)

  const missing = clone(raw)
  delete missing.modules.find((item) => item.moduleId === 'lift').params
  const defaults = parseMap(JSON.stringify(missing))
  assert.ok(defaults.instances)
  assert.deepEqual(defaults.instances.find((item) => item.moduleId === 'lift').params, { length: 1200, travel: 700 })

  for (const bad of [
    { length: 639, travel: 700 },
    { length: 4001, travel: 700 },
    { length: 1200, travel: 99 },
    { length: 1200, travel: 2001 },
    { length: 'not-a-number', travel: 700 },
    { length: 1200, travel: null }
  ]) {
    const damaged = clone(raw)
    damaged.modules.find((item) => item.moduleId === 'lift').params = bad
    const result = parseMap(JSON.stringify(damaged))
    assert.equal(result.instances, null, `应拒绝 ${JSON.stringify(bad)}`)
    assert.match(result.error, /提升切轨参数无效/)
  }
  // 其他模块的旧存档仍按旧规则解析，输出没有额外 lift 字段。
  const oldJson = JSON.stringify(serializeMap(base))
  assert.equal(oldJson.includes('"lift"'), false)
  assert.deepEqual(parseMap(oldJson).instances, base)
})

test('参数调整与联动：行程只改高度不改端口，轨长改端口并带动相邻件；非法值整次拒绝且不污染输入', () => {
  const s1 = straight('s1')
  const lift = liftAtPort('lift-1', buildPortIndex([s1]).free.find((item) => item.key === 's1:out'), { length: 900, travel: 450 })
  const map = [s1, lift]
  const before = snapshot(map)
  const travelResult = updateInstanceParamsWithLinkage(map, 'lift-1', { travel: 520 })
  assert.equal(travelResult.ok, true)
  assert.equal(travelResult.params.travel, 520)
  const travelMap = travelResult.instances
  assert.equal(snapshot(map), before, '成功调整也不原地改写旧快照，撤销可回到旧数组')
  assert.deepEqual(worldPorts(travelMap[1]).map((port) => port.world), worldPorts(lift).map((port) => port.world))
  assert.equal(travelMap[1].params.length, 900)
  assert.equal(travelMap[0], s1)

  const lengthResult = updateInstanceParamsWithLinkage(travelMap, 'lift-1', { length: 1000 })
  assert.equal(lengthResult.ok, true)
  assert.equal(lengthResult.params.length, 1000)
  const lengthMap = lengthResult.instances
  // 中心保持原位，长度 900 → 1000 使两端各向外伸 50 mm；入口侧直轨随动 -50 mm 保持旧连接。
  assert.deepEqual(worldPorts(lengthMap[1]).map((port) => port.world.z), [550, 1550])
  approx(lengthMap[0].z, -50, 1e-6, '入口侧直轨随端口外移')
  assert.equal(lengthMap[1].params.travel, 520)
  const index = buildPortIndex(lengthMap)
  assert.equal(index.links.get('s1:out'), 'lift-1:in')
  assert.equal(index.free.some((item) => item.key === 'lift-1:out'), true)
  // 存档往返保留调整后的轨长与行程。
  assert.deepEqual(parseMap(JSON.stringify(serializeMap(lengthMap))).instances, lengthMap)

  for (const bad of [{ length: 600 }, { length: 4500 }, { travel: 50 }, { travel: 2100 }, { length: 'oops' }, { travel: NaN }]) {
    const beforeBad = snapshot(lengthMap)
    const rejected = updateInstanceParamsWithLinkage(lengthMap, 'lift-1', bad)
    assert.equal(rejected.ok, false, `应拒绝 ${JSON.stringify(bad)}`)
    assert.equal(rejected.instances, lengthMap, '拒绝保留原数组引用')
    assert.equal(snapshot(lengthMap), beforeBad)
  }

  // 提升轨两端都接上直轨：改长时相邻连通分量随端口平移，旧连接保持。
  const liftTarget = buildPortIndex([s1]).free.find((item) => item.key === 's1:out')
  const linkedLift = liftAtPort('lift-1', liftTarget, { length: 900, travel: 450 })
  const s2 = placedStraightAfter('s2', buildPortIndex([s1, linkedLift]).free.find((item) => item.key === 'lift-1:out'), 800)
  const chain = [s1, linkedLift, s2]
  const chainBefore = snapshot(chain)
  const chainIndexBefore = buildPortIndex(chain)
  assert.equal(chainIndexBefore.links.get('s1:out'), 'lift-1:in')
  assert.equal(chainIndexBefore.links.get('lift-1:out'), 's2:in')
  assert.equal(chainIndexBefore.free.length, 2)
  const chainResult = updateInstanceParamsWithLinkage(chain, 'lift-1', { length: 1000 })
  assert.equal(chainResult.ok, true)
  const chainAfter = chainResult.instances
  const chainIndexAfter = buildPortIndex(chainAfter)
  assert.equal(chainIndexAfter.links.get('s1:out'), 'lift-1:in')
  assert.equal(chainIndexAfter.links.get('lift-1:out'), 's2:in')
  assert.equal(chainIndexAfter.free.length, 2)
  approx(chainAfter[0].z, chain[0].z - 50, 1e-6, '入口侧直轨随端口向外移动')
  approx(chainAfter[1].z, chain[1].z, 1e-9, '提升轨中心保持原位，两侧伸出')
  approx(chainAfter[2].z, chain[2].z + 50, 1e-6, '出口侧直轨随端口移动')
  assert.equal(snapshot(chain), chainBefore, '旧地图/旧快照保持不变供撤销')
  assert.deepEqual(parseMap(JSON.stringify(serializeMap(chainAfter))).instances, chainAfter)
})
