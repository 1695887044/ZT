import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { RAIL_PROFILE, MM } from '../src/components/track-models/railProfile.js'
import {
  LIFT_ACTION, LIFT_PHASE, LIFT_PHASES, LIFT_PHASE_LABELS,
  LIFT_DEFAULT_LENGTH_MM, LIFT_DEFAULT_TRAVEL_MM, LIFT_DEFAULT_DURATION_SEC,
  LIFT_MIN_LENGTH_MM, LIFT_MAX_LENGTH_MM, LIFT_MIN_TRAVEL_MM, LIFT_MAX_TRAVEL_MM,
  LIFT_LENGTH_STEP_MM, LIFT_TRAVEL_STEP_MM, LIFT_VEHICLE_DECK_LENGTH_MM,
  normalizeLiftConfig, createLiftState, reduceLiftState, createLiftController
} from '../src/components/track-models/liftState.js'
import * as LiftTrackModule from '../src/components/track-models/liftTrack.js'
const { LIFT_MODULE, computeLiftLayout, createLiftTrack } = LiftTrackModule

// 真实车模在 Node 中只缺少 Canvas2D；桩只提供绘制能力，不替代工厂/几何。
function installCanvasStub() {
  const previous = globalThis.document
  if (previous?.createElement) return () => {}
  const gradient = { addColorStop() {} }
  const context = new Proxy({}, {
    get(target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      return () => {}
    }
  })
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      return { width: 0, height: 0, getContext: () => context }
    }
  }
  return () => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
}
after(installCanvasStub())

function approx(actual, expected, epsilon = 1e-9, label = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${label} actual=${actual} expected=${expected} (±${epsilon})`)
}
function expectReject(controller, action, code) {
  const before = controller.getState()
  const res = controller.dispatch(action)
  assert.equal(res.ok, false, `${JSON.stringify(action)} 应被拒绝`)
  assert.equal(res.code, code)
  assert.ok(typeof res.message === 'string' && res.message.length > 0)
  assert.deepEqual(res.events, [])
  assert.strictEqual(res.state, before, '拒绝必须返回原引用')
  assert.strictEqual(controller.getState(), before)
  return res
}
function expectNoMotion(controller, action, code) {
  const before = controller.getState()
  const res = controller.dispatch(action)
  assert.equal(res.ok, true)
  assert.equal(res.code, code)
  assert.strictEqual(res.state, before)
  assert.deepEqual(res.events, [])
}
function expectGate(state, level, direction = 'idle') {
  const moving = direction !== 'idle'
  const upper = level === 'upper'
  assert.equal(state.direction, direction)
  const geometricLevel = state.progress <= 1e-9 ? 'upper' : state.progress >= 1 - 1e-9 ? 'lower' : 'middle'
  assert.equal(state.position, geometricLevel, '位置由实际进度判断，不看锁或运动方向')
  if (!moving) assert.equal(state.position, level)
  assert.equal('locked' in state, false, '没有静止阻挡升降的锁')
  assert.equal(state.entryOpen, !moving && upper, '仅上位静止入口开放；运动中及下位均禁入')
  assert.equal(state.exitOpen, !moving && upper, '仅上位静止出口开放；运动中及下位均禁出')
  assert.equal(state.mainlineOpen, !moving && upper)
  assert.equal(state.throughAllowed, !moving && upper)
  assert.equal(state.accessBlocked, moving || !upper)
  assert.equal(state.awaiting, null, '无人工放取/确认')
  assert.equal(state.cycle, undefined)
  assert.equal('lastCompleted' in state, false)
  assert.equal('waitingFor' in state, false)
}

test('模块接口：mm 参数/端口/唯一通路与直接升降动作均保留独立导出', () => {
  assert.equal(LIFT_MODULE.id, 'lift')
  assert.equal(LIFT_MODULE.kind, 'lift')
  assert.equal(LIFT_MODULE.uiKind, '提升切轨')
  assert.equal(LIFT_MODULE.editable, true)
  assert.equal(LIFT_MODULE.entryPort, 'in')
  assert.deepEqual(Object.keys(LIFT_MODULE.params), ['length', 'travel'])
  assert.deepEqual({ ...LIFT_MODULE.params.length }, {
    label: '活动轨长', unit: 'mm', min: LIFT_MIN_LENGTH_MM, max: LIFT_MAX_LENGTH_MM,
    step: LIFT_LENGTH_STEP_MM, default: LIFT_DEFAULT_LENGTH_MM
  })
  assert.deepEqual({ ...LIFT_MODULE.params.travel }, {
    label: '升降行程', unit: 'mm', min: LIFT_MIN_TRAVEL_MM, max: LIFT_MAX_TRAVEL_MM,
    step: LIFT_TRAVEL_STEP_MM, default: LIFT_DEFAULT_TRAVEL_MM
  })
  assert.equal(LIFT_DEFAULT_LENGTH_MM, 1200)
  assert.equal(LIFT_DEFAULT_TRAVEL_MM, 700)
  assert.deepEqual(LIFT_MODULE.ports().map(({ id, x, y, z, dirX, dirY, dirZ, label }) => ({
    id, x, y, z, dirX, dirY, dirZ, hasLabel: !!label
  })), [
    { id: 'in', x: 0, y: 0, z: -600, dirX: 0, dirY: 0, dirZ: -1, hasLabel: true },
    { id: 'out', x: 0, y: 0, z: 600, dirX: 0, dirY: 0, dirZ: 1, hasLabel: true }
  ])
  for (const [length, half] of [[640, 320], [1400, 700], [4000, 2000]]) {
    assert.deepEqual(LIFT_MODULE.ports({ length }).map((p) => p.z), [-half, half])
  }
  assert.equal(LIFT_MODULE.paths().length, 1)
  assert.deepEqual({ ...LIFT_MODULE.paths()[0] }, {
    id: 'through', from: 'in', to: 'out', points: [{ x: 0, y: 0, z: -600 }, { x: 0, y: 0, z: 600 }],
    requiresUpperAligned: true, allowedPhases: ['upper-idle'], gate: 'runtime', activeProgress: [0, 0]
  })
  assert.deepEqual(LIFT_MODULE.actions.map(({ id, control }) => [id, control]), [
    ['UP', 'direction'], ['DOWN', 'direction'], ['RESET', 'reset']
  ])
  assert.ok(LIFT_MODULE.actions.every((a) => a.label && a.control))
  assert.equal(LIFT_MODULE.actions.some((a) => a.id === LIFT_ACTION.ADVANCE), false)
  assert.deepEqual(LIFT_MODULE.interlocks.map((i) => i.id), [
    'endpoint-motion-interlock', 'no-reversal-while-moving', 'car-follows-rail'
  ])
  assert.deepEqual([...LIFT_MODULE.interlocks[0].ports], ['in', 'out'])
  assert.deepEqual([...LIFT_MODULE.interlocks[0].paths], ['through'])
  assert.deepEqual([...LIFT_MODULE.interlocks[0].activeProgress], [0, 0])
  assert.equal(LIFT_MODULE.interlocks[0].motionOnly, true)
  assert.equal(LIFT_MODULE.interlocks[0].requireRuntimeGate, true)
  assert.equal(LIFT_MODULE.interlocks[0].lowerStaticAllowed, false)
  assert.equal('requiredState' in LIFT_MODULE.interlocks[0], false)
  assert.deepEqual([...LIFT_MODULE.interlocks[1].actions], [LIFT_ACTION.ADVANCE])
  assert.equal(LIFT_MODULE.interlocks[2].addOrRemoveVehicle, false)
  assert.equal(LIFT_MODULE.interlocks[2].allowEmpty, true)
  assert.equal(LIFT_MODULE.interlocks[2].allowLoaded, true)
  assert.match(LIFT_MODULE.interlocks[2].description, /顶升/)
  assert.ok(Object.isFrozen(LIFT_MODULE))
})

test('模块参数非法直接拒绝，不生成悄悄越界的轨', () => {
  for (const bad of [
    { length: LIFT_MIN_LENGTH_MM - 0.1 }, { length: LIFT_MAX_LENGTH_MM + 0.1 },
    { length: NaN }, { length: Infinity }, { length: null }, { travel: LIFT_MIN_TRAVEL_MM - 0.1 },
    { travel: LIFT_MAX_TRAVEL_MM + 0.1 }, { travel: NaN }, { durationSec: 0.09 }, { durationSec: 121 },
    { durationSec: NaN }, { vehicleLengthMm: 0 }
  ]) {
    assert.throws(() => normalizeLiftConfig(bad), (err) => err instanceof TypeError || err instanceof RangeError,
      JSON.stringify(bad))
  }
  assert.throws(() => normalizeLiftConfig(null), TypeError)
  assert.throws(() => LIFT_MODULE.ports({ length: 100 }), RangeError)
  assert.throws(() => LIFT_MODULE.paths({ travel: 99999 }), RangeError)
  assert.throws(() => computeLiftLayout(RAIL_PROFILE, { length: 100 }), RangeError)
})
test('LIFT_MODULE.create 透传 mm 参数并返回独立简化模型', () => {
  const model = LIFT_MODULE.create({ length: 1600, travel: 520, durationSec: 1.25, withVehicle: false })
  try {
    assert.equal(model.group.name, 'lift-track')
    assert.equal(model.length, 1600)
    assert.equal(model.travel, 520)
    assert.deepEqual({ ...model.config }, { length: 1600, travel: 520, durationSec: 1.25, vehicleLengthMm: 460.8 })
    assert.ok(model.group.getObjectByName('lift-moving-rail-profile'))
    assert.equal(model.group.getObjectByName('lift-carrier-profile'), undefined)
    assert.equal(model.group.getObjectByName('lift-fixed-frame'), undefined)
    assert.equal(model.vehicle, null)
  } finally { model.dispose() }
})

test('初态上位静止默认直通，不造车不自动升降或切换方向，闸口按两端打开', () => {
  assert.deepEqual(LIFT_PHASES, ['upper-idle', 'lower-idle', 'ascending', 'descending'])
  assert.equal(LIFT_PHASES.length, 4)
  for (const phase of LIFT_PHASES) assert.ok(LIFT_PHASE_LABELS[phase])
  const s = createLiftState()
  assert.equal(s.phase, LIFT_PHASE.UPPER_IDLE)
  assert.equal(s.revision, 0)
  assert.equal(s.progress, 0)
  expectGate(s, 'upper')
  assert.equal(s.offsetMm, 0)
  assert.equal(s.dropMm, 0)
  assert.equal('locked' in s, false)
  assert.equal(s.carriesVehicle, false)
  assert.equal(s.occupant, null)
  assert.deepEqual([...s.allowedActions], [LIFT_ACTION.UP, LIFT_ACTION.DOWN, LIFT_ACTION.RESET])
  assert.match(s.label, /上位静止/)
  assert.equal(s.config.length, LIFT_DEFAULT_LENGTH_MM)
  assert.equal(s.config.travel, LIFT_DEFAULT_TRAVEL_MM)
  assert.equal(s.config.durationSec, LIFT_DEFAULT_DURATION_SEC)
  assert.equal(s.config.vehicleLengthMm, LIFT_VEHICLE_DECK_LENGTH_MM)
  assert.ok(Object.isFrozen(s) && Object.isFrozen(s.config) && Object.isFrozen(s.allowedActions))
  const c = createLiftController()
  for (const dt of [0, 0.1, 1, 60, 1e6]) expectNoMotion(c, { type: 'ADVANCE', payload: { dt } }, 'not-moving')
  assert.deepEqual({ ...c.getState() }, { ...createLiftState() })
  expectNoMotion(c, 'UP', 'at-destination')
  assert.deepEqual({ ...c.getState() }, { ...s })
})

test('无效命令/无效 dt 拒绝不改引用；静止下位拒绝重复下降但接受直接上升', () => {
  const c = createLiftController({ travel: 700, durationSec: 1 })
  c.down()
  const moving = c.getState()
  expectReject(c, 'UP', 'direction-locked')
  expectReject(c, 'DOWN', 'already-moving')
  expectReject(c, { type: 'ADVANCE', payload: {} }, 'invalid-delta')
  expectReject(c, { type: 'ADVANCE', payload: { dt: -0.1 } }, 'invalid-delta')
  expectReject(c, { type: 'ADVANCE', payload: { dt: NaN } }, 'invalid-delta')
  expectReject(c, { type: 'ADVANCE', payload: { dt: Infinity } }, 'invalid-delta')
  expectReject(c, { type: 'ADVANCE', payload: { dt: '0.5' } }, 'invalid-delta')
  for (const bad of ['NOT_A_REAL_ACTION', {}, 'START_BOARD', 'PLACE_CAR_LOWER', 'CONFIRM_LOADED',
    'STAGE_UPPER_CAR', 'START_OFFBOARD', 'CONFIRM_REMOVED']) expectReject(c, bad, 'unknown-action')
  assert.equal(c.getState(), moving)
  expectNoMotion(c, { type: 'ADVANCE', payload: { dt: 0 } }, 'unchanged')
  c.advance(1)
  const lower = c.getState()
  expectGate(lower, 'lower')
  expectNoMotion(c, 'DOWN', 'at-destination')
  const started = c.up()
  assert.equal(started.code, 'ascending')
  assert.equal(c.getState().phase, LIFT_PHASE.ASCENDING)
  assert.equal(c.getState().occupant, null)
  assert.equal(c.getState().revision, lower.revision + 1, '换向无须插入停靠、确认或复位')
})

test('下线直接在静止上位核发：下降全过程两端禁行，到底静止不自动回、不换向', () => {
  const c = createLiftController({ length: 1200, travel: 700, durationSec: 2 })
  const seen = []
  const off = c.subscribe(({ state, previousState, outcome }) => {
    seen.push({ type: outcome.code, prev: previousState.phase, next: state.phase, revision: state.revision })
  })
  const s0 = c.getState()
  const down = c.down()
  assert.equal(down.ok, true)
  assert.equal(down.code, 'descending')
  assert.deepEqual(down.events, ['both-ends-blocked', 'descending'])
  let s = c.getState()
  assert.equal(s.phase, LIFT_PHASE.DESCENDING)
  assert.equal(s.progress, 0)
  assert.equal(s.occupant, null)
  assert.equal(s.carriesVehicle, false)
  assert.equal(s.revision, 1)
  expectGate(s, 'upper', 'down')
  assert.deepEqual([...s.allowedActions], [LIFT_ACTION.ADVANCE, LIFT_ACTION.RESET])
  assert.equal(s0.progress, 0, '旧快照保持不可变')
  assert.equal(s0.direction, 'idle')
  assert.deepEqual(seen, [{ type: 'descending', prev: 'upper-idle', next: 'descending', revision: 1 }])
  expectReject(c, 'DOWN', 'already-moving')
  expectReject(c, 'UP', 'direction-locked')
  assert.equal(seen.length, 1, '非法动作不通知订阅者')

  const quarter = c.advance(0.5)
  assert.equal(quarter.code, 'advancing')
  assert.deepEqual(quarter.events, [])
  s = c.getState()
  approx(s.progress, 0.25)
  assert.equal(s.phase, LIFT_PHASE.DESCENDING)
  expectGate(s, 'middle', 'down')
  assert.equal(s.dropMm, 175)
  assert.equal(s.offsetMm, -175)
  assert.equal(s.revision, 2)
  expectReject(c, 'DOWN', 'already-moving')
  expectReject(c, 'UP', 'direction-locked')
  c.advance(1.5) // 0.5+0.75>=1，dt 不继续积累为反向位移
  s = c.getState()
  assert.equal(s.phase, LIFT_PHASE.LOWER_IDLE)
  assert.equal(s.progress, 1)
  assert.equal(s.direction, 'idle')
  assert.equal(s.carriesVehicle, false)
  assert.equal(s.occupant, null)
  expectGate(s, 'lower')
  assert.equal(s.dropMm, 700)
  assert.equal(s.offsetMm, -700)
  assert.deepEqual([...s.allowedActions], [LIFT_ACTION.UP, LIFT_ACTION.DOWN, LIFT_ACTION.RESET])
  for (const dt of [0.5, 10, 999]) expectNoMotion(c, { type: 'ADVANCE', payload: { dt } }, 'not-moving')
  assert.deepEqual({ ...c.getState() }, { ...s })
  expectNoMotion(c, 'DOWN', 'at-destination')
  assert.equal(c.getState().revision, 3)
  assert.deepEqual(seen.map((e) => e.revision), [1, 2, 3])
  assert.deepEqual(seen.at(-1), { type: 'lower-arrived', prev: 'descending', next: 'lower-idle', revision: 3 })
  off()
  assert.equal(c.getListenerCount(), 0)
  assert.equal(c.up().ok, true)
  assert.equal(c.getState().phase, LIFT_PHASE.ASCENDING)
})

test('上升直接在静止下位核发：从空轨到下位再上，两头不自动反向或增车', () => {
  const c = createLiftController({ durationSec: 1, travel: 700 })
  c.down(); c.advance(2)
  const lower = c.getState()
  const events = []
  c.subscribe(({ outcome }) => events.push(outcome.code))
  const up = c.up()
  assert.equal(up.ok, true)
  assert.equal(up.code, 'ascending')
  assert.deepEqual(up.events, ['both-ends-blocked', 'ascending'])
  let s = c.getState()
  assert.equal(s.phase, LIFT_PHASE.ASCENDING)
  assert.equal(s.progress, 1)
  assert.equal(s.occupant, null)
  expectGate(s, 'lower', 'up')
  assert.equal(s.offsetMm, -700)
  assert.equal(s.revision, lower.revision + 1)
  expectReject(c, 'UP', 'already-moving')
  expectReject(c, 'DOWN', 'direction-locked')
  const expectedDrops = []
  // durationSec=1 表示单程总时长 1s；从下位 progress=1 上升，progress 递减。
  for (const [dt, p, mm] of [[0.25, 0.75, 525], [0.5, 0.25, 175]]) {
    assert.equal(c.advance(dt).code, 'advancing')
    s = c.getState()
    assert.equal(s.phase, LIFT_PHASE.ASCENDING)
    approx(s.progress, p)
    expectGate(s, 'middle', 'up')
    approx(s.dropMm, mm)
    approx(s.offsetMm, -mm)
    expectedDrops.push(s.dropMm)
    assert.equal(s.occupant, null)
  }
  const arrived = c.advance(5)
  assert.equal(arrived.ok, true)
  assert.equal(arrived.code, 'upper-arrived')
  assert.equal(arrived.arrivedAt, 'upper')
  assert.equal(arrived.autoReverse, false)
  assert.equal(arrived.autoAddOrRemove, false)
  assert.deepEqual(arrived.events, ['upper-arrived', 'both-ends-released'])
  s = c.getState()
  assert.equal(s.phase, LIFT_PHASE.UPPER_IDLE)
  assert.equal(s.progress, 0)
  assert.equal(s.direction, 'idle')
  assert.equal(s.carriesVehicle, false)
  assert.equal(s.occupant, null)
  assert.equal(s.offsetMm, 0)
  assert.equal(s.dropMm, 0)
  expectGate(s, 'upper')
  assert.equal(s.revision, 6)
  assert.deepEqual(expectedDrops, [525, 175])
  for (const dt of [0.1, 10, 999]) expectNoMotion(c, { type: 'ADVANCE', payload: { dt } }, 'not-moving')
  assert.strictEqual(c.getState(), s)
  expectNoMotion(c, 'UP', 'at-destination')
  assert.equal(c.getState().revision, 6)
  assert.deepEqual(events, ['ascending', 'advancing', 'advancing', 'upper-arrived'])
  assert.equal(c.down().code, 'descending', '上位静止可以直接另一次下降，复用同一总成')
})

test('上下位反向直换向、反复使用与运行中目标已到达不越界', () => {
  const c = createLiftController({ length: 800, travel: 500, durationSec: 2 })
  const start = c.getState()
  c.down(); assert.equal(c.getState().phase, LIFT_PHASE.DESCENDING)
  c.advance(1)
  assert.equal(c.getState().phase, LIFT_PHASE.DESCENDING)
  approx(c.getState().progress, 0.5)
  c.advance(1)
  assert.equal(c.getState().phase, LIFT_PHASE.LOWER_IDLE)
  c.up(); assert.equal(c.getState().phase, LIFT_PHASE.ASCENDING)
  c.advance(0.5)
  expectReject(c, 'DOWN', 'direction-locked')
  const beforeArrive = c.getState()
  // 其余 dt 到上端，再确认不能以相邻帧自动再下降。
  assert.equal(c.advance(1000).code, 'upper-arrived')
  assert.equal(c.getState().phase, LIFT_PHASE.UPPER_IDLE)
  assert.notStrictEqual(beforeArrive, c.getState())
  expectNoMotion(c, 'UP', 'at-destination')
  for (const [dir, phase] of [['down', LIFT_PHASE.LOWER_IDLE], ['up', LIFT_PHASE.UPPER_IDLE]]) {
    assert.equal(c[dir]().code, dir === 'down' ? 'descending' : 'ascending')
    const startProgress = c.getState().progress
    const durationSec = c.getConfig().durationSec
    let arrived = false
    for (let i = 0; i < 28; i++) {
      const previous = c.getState()
      const res = c.advance(0.08)
      assert.ok(res.ok)
      if (dir === 'down') assert.ok(res.state.progress <= 1 && res.state.progress >= previous.progress)
      else assert.ok(res.state.progress >= 0 && res.state.progress <= previous.progress)
      if (res.state.phase === LIFT_PHASE.LOWER_IDLE || res.state.phase === LIFT_PHASE.UPPER_IDLE) {
        assert.equal(res.state.phase, phase)
        arrived = true
        break
      }
      const expected = startProgress + (dir === 'down' ? 1 : -1) * (i + 1) * 0.08 / durationSec
      approx(res.state.progress, expected, 1e-9, `${dir} 匀速 progress`)
    }
    assert.equal(arrived, true, `${dir} 在有限步内到位`)
    assert.equal(c.getState().phase, phase)
  }
  assert.equal(start.phase, LIFT_PHASE.UPPER_IDLE)
  assert.equal(start.progress, 0)
})

test('自定义行程/时长缩放正反向位置、方向、位移；独立控制器互不串扰', () => {
  const c = createLiftController({ length: 1500, travel: 500, durationSec: 2 })
  assert.equal(c.getConfig().travel, 500)
  c.down(); c.advance(2)
  assert.equal(c.getState().phase, LIFT_PHASE.LOWER_IDLE)
  c.up()
  assert.equal(c.getState().position, 'lower')
  expectGate(c.getState(), 'lower', 'up')
  for (const [dt, p, pos, mm] of [[0.5, 0.75, 'middle', 375], [0.5, 0.5, 'middle', 250], [0.9, 0.05, 'upper', 25]]) {
    c.advance(dt)
    const s = c.getState()
    assert.equal(s.phase, LIFT_PHASE.ASCENDING)
    approx(s.progress, p)
    approx(s.offsetMm, -mm)
    approx(s.dropMm, mm)
    expectGate(s, pos, 'up')
  }
  c.advance(0.1)
  c.advance(0.1)
  assert.equal(c.getState().phase, LIFT_PHASE.UPPER_IDLE)
  assert.equal(c.getState().offsetMm, 0)
  const small = createLiftController({ length: 900, travel: 100, durationSec: 1 })
  small.down(); small.advance(0.25)
  assert.equal(small.getState().progress, 0.25)
  assert.equal(small.getState().offsetMm, -25)
  assert.equal(small.getState().position, 'middle')
  assert.equal(c.getState().position, 'upper')
  assert.equal(small.getState().config.travel, 100)
  assert.equal(c.getState().config.travel, 500)
})

test('任意相位 RESET 都回上位静止空轨，配置保存、旧快照不变；自定义模型用各自数据', () => {
  const specs = [
    [LIFT_PHASE.UPPER_IDLE, []],
    [LIFT_PHASE.DESCENDING, [['DOWN'], ['ADVANCE', { dt: 0.2 }]]],
    [LIFT_PHASE.LOWER_IDLE, [['DOWN'], ['ADVANCE', { dt: 5 }]]],
    [LIFT_PHASE.ASCENDING, [['DOWN'], ['ADVANCE', { dt: 5 }], ['UP'], ['ADVANCE', { dt: 0.2 }]]]
  ]
  for (const [expected, steps] of specs) {
  const c = createLiftController({ length: 1100, travel: 360, durationSec: 2 })
    for (const [type, payload] of steps) assert.equal(c.dispatch({ type, payload }).ok, true)
    const before = c.getState()
    assert.equal(before.phase, expected)
    const r = c.reset()
    assert.equal(r.code, 'reset')
    assert.deepEqual(r.events, ['reset-upper'])
    const s = c.getState()
    assert.equal(s.phase, LIFT_PHASE.UPPER_IDLE)
    assert.equal(s.revision, 0)
    assert.equal(s.progress, 0)
    assert.equal(s.carriesVehicle, false)
    assert.equal(s.occupant, null)
    expectGate(s, 'upper')
    assert.deepEqual({ ...s.config }, { length: 1100, travel: 360, durationSec: 2, vehicleLengthMm: 460.8 })
    assert.equal(s.config.length, 1100, '复位保留本实例数据')
    assert.equal(before.phase, expected, '旧引用仍指向复位前快照')
    expectNoMotion(c, { type: 'ADVANCE', payload: { dt: 10 } }, 'not-moving')
  }
})

test('控制器支持载入已有在轨车；不增删、不检查空重/停稳/边界，可达再从下位升起', () => {
  const options = { length: 640, travel: 100, durationSec: 1 }
  // 车不是动作生成的。先有调用方带入的车快照；“不在全段内/没有停稳”不是升降拒绝条件。
  const car = Object.freeze({ kind: 'simulated-rgv', centerMm: 980, wholeOnActive: false, stopped: false, speedMmS: 9 })
  const seed = { ...createLiftState({ ...options }), occupant: car }
  const c = createLiftController({ initialState: seed })
  assert.strictEqual(c.getState(), seed)
  expectNoMotion(c, 'UP', 'at-destination')
  assert.strictEqual(c.getState().occupant, car)
  c.down(); c.advance(0.5)
  let s = c.getState()
  assert.strictEqual(s.occupant, car)
  assert.equal(s.carriesVehicle, true)
  assert.equal(s.position, 'middle')
  const arrived = c.advance(1)
  assert.equal(arrived.arrivedAt, 'lower')
  assert.equal(arrived.autoAddOrRemove, false)
  assert.strictEqual(c.getState().occupant, car)
  assert.equal(c.up().code, 'ascending')
  c.advance(1)
  s = c.getState()
  assert.equal(s.phase, LIFT_PHASE.UPPER_IDLE)
  assert.strictEqual(s.occupant, car)
  assert.throws(() => c.restore(null), RangeError, '普通快照载入不得增删已驻留车辆')
  assert.equal(c.restore(seed).occupant, car)
  assert.equal(c.down().code, 'descending', '显式恢复原状态后可继续操作；restore 不提供自动回原位')
  expectReject(c, 'UP', 'direction-locked')
  assert.throws(() => c.restore(seed), RangeError, '运动中不能借 restore 把车原地转成静止快照')
  c.advance(1)
  assert.equal(c.getState().phase, LIFT_PHASE.LOWER_IDLE)
  assert.strictEqual(c.getState().occupant, car)
  assert.equal(c.up().code, 'ascending', '到端静止后载车也可直接反向')
  c.advance(0.5)
  expectReject(c, 'DOWN', 'direction-locked')
  assert.throws(() => c.restore(seed), RangeError, '上升中同样不能原地驻留')
  c.advance(10)
  assert.strictEqual(c.getState().occupant, car)
  assert.equal(c.getState().phase, LIFT_PHASE.UPPER_IDLE)
  assert.equal(c.down().code, 'descending', '上位静止载车可直接再次下降')
  assert.throws(() => c.restore(null), RangeError, 'restore(null) 不能自动移除在轨车')
  assert.equal(c.reset().state.occupant, null)
  assert.throws(() => c.restore({}), TypeError)
  assert.strictEqual(c.restore(seed).occupant, car, '复位后 rev0 可按调用方初始快照载入既有在轨车')
  c.down(); c.advance(1)
  assert.equal(c.getState().phase, LIFT_PHASE.LOWER_IDLE)
  assert.strictEqual(c.getState().occupant, car)
  const initialCar = createLiftController({ initialState: { ...seed, revision: 4 } })
  assert.strictEqual(initialCar.getState().occupant, car, '演示起点可指定带车在轨，即使已有历史 revision')
  assert.throws(() => initialCar.restore(null), RangeError)
  assert.equal(initialCar.reset().state.occupant, null)
})

test('独立控制器/监听器/纯 reducer/帧保护：拒绝不改引用；停止帧防同帧 dt 推进', () => {
  const a = createLiftController({ length: 1000, travel: 200, durationSec: 2 })
  const b = createLiftController({ length: 1400, travel: 600, durationSec: 1 })
  const initialB = b.getState()
  assert.notStrictEqual(a.getState(), initialB)
  assert.notStrictEqual(a.getConfig(), b.getConfig())
  const aEvents = []
  const bEvents = []
  const offA = a.subscribe((e) => aEvents.push(e))
  b.subscribe((e) => bEvents.push(e))
  a.down(); a.advance(0.5)
  assert.equal(a.getState().progress, 0.25)
  assert.equal(a.getState().offsetMm, -50)
  assert.equal(a.getState().phase, LIFT_PHASE.DESCENDING)
  assert.strictEqual(b.getState(), initialB)
  assert.equal(bEvents.length, 0)
  assert.equal(aEvents.length, 2)
  const snapA = a.getState()
  expectReject(a, 'UP', 'direction-locked')
  assert.equal(aEvents.length, 2)
  expectReject(b, 'START_BOARD_BAD', 'unknown-action')
  b.down(); b.advance(0.5)
  assert.equal(b.getState().progress, 0.5)
  assert.equal(b.getState().offsetMm, -300)
  assert.strictEqual(a.getState(), snapA)
  assert.equal(bEvents.length, 2)
  offA()
  assert.equal(a.getListenerCount(), 0)
  assert.equal(b.getListenerCount(), 1)
  assert.equal(a.advance(1.5).code, 'lower-arrived')
  assert.equal(a.getState().progress, 1, '未收听者不影响动作')
  assert.equal(aEvents.length, 2, '取消订阅后不再收到事件')
  assert.equal(a.up().code, 'ascending')
  assert.equal(a.advance(2).code, 'upper-arrived')
  assert.equal(a.getState().progress, 0)
  assert.equal(aEvents.length, 2, '取消订阅后继续操作也不补发事件')
  const c = createLiftController({ durationSec: 2 })
  c.down(); c.advance(0.5)
  const input = c.getState()
  const next = reduceLiftState(input, { type: 'ADVANCE', payload: { dt: 1.5 } })
  assert.equal(next.outcome.ok, true)
  assert.equal(next.outcome.code, 'lower-arrived')
  assert.equal(next.state.progress, 1)
  assert.equal(next.state.phase, LIFT_PHASE.LOWER_IDLE)
  assert.notStrictEqual(next.state, input)
  assert.equal(input.progress, 0.25)
  assert.equal(c.getState().progress, 0.25)
  const bad = reduceLiftState(input, 'UNKNOWN')
  assert.equal(bad.state, input)
  assert.equal(bad.outcome.ok, false)
  assert.throws(() => reduceLiftState(null, 'RESET'), TypeError)
  assert.throws(() => a.subscribe(null), TypeError)
  // 新实例：同一帧静止阶段时钟先过，用户中途按 DOWN 后不得再消费该帧 dt。
  const f = createLiftController({ durationSec: 2 })
  assert.equal(f.advance(0.04, 86).code, 'not-moving')
  assert.equal(f.down().code, 'descending')
  assert.equal(f.advance(0.04, 86).code, 'frame-already-applied')
  assert.equal(f.getState().progress, 0)
  assert.equal(f.advance(0.04, 87).code, 'advancing')
  assert.equal(f.getState().progress, 0.02)
  const g = createLiftController({ durationSec: 2 })
  g.advance(0.04, 86)
  assert.equal(g.getState().progress, 0)
  g.down()
  assert.equal(g.advance(0.04, 86).code, 'frame-already-applied', '同 instance 停时帧号也要生效')
  assert.equal(g.getState().progress, 0)
  assert.equal(g.advance(0.04, 87).code, 'advancing')
  assert.equal(g.getState().progress, 0.02)
})

// ---------------------------------------------------------------------------
// 模型：复用截面/车模、刚体层次、行程、同步、独立实例、清理
// ---------------------------------------------------------------------------
function unionBox(root, include = () => true) {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3()
  root.traverse((obj) => {
    if (obj.isMesh && include(obj)) box.union(new THREE.Box3().setFromObject(obj))
  })
  return box
}
function boxMm(box) {
  const size = box.getSize(new THREE.Vector3())
  return {
    min: { x: box.min.x / MM, y: box.min.y / MM, z: box.min.z / MM },
    max: { x: box.max.x / MM, y: box.max.y / MM, z: box.max.z / MM },
    size: { x: size.x / MM, y: size.y / MM, z: size.z / MM }
  }
}
function assertBoxClose(actual, expected, epsilon = 1e-4, label = '') {
  for (const key of ['min', 'max', 'size']) {
    for (const axis of ['x', 'y', 'z']) {
      approx(actual[key][axis], expected[key][axis], epsilon, `${label} ${key}.${axis}`)
    }
  }
}
function boxInAssemblyMm(root, model, include = () => true) {
  model.group.updateMatrixWorld(true)
  const inverse = model.parts.movingAssembly.matrixWorld.clone().invert()
  const box = new THREE.Box3()
  root.traverse((obj) => {
    if (obj.isMesh && include(obj)) box.union(new THREE.Box3().setFromObject(obj).applyMatrix4(inverse))
  })
  return boxMm(box)
}
function applyVehicle(model, centerMm, visible = true) {
  return model.applyState({ ...createLiftState(model.config), occupant: visible ? { kind: 'simulated-rgv', centerMm } : null })
}

test('单根工字活动轨：截面、槽线、无支撑与升降包围盒', () => {
  const model=createLiftTrack(RAIL_PROFILE,{length:1200,travel:700,withVehicle:false})
  try {
    const {group,parts,layout}=model
    assert.equal(LiftTrackModule.LIFT_CARRIER_PROFILE_MM,undefined)
    assert.equal(Object.keys(layout).some(k=>k.startsWith('carrier')),false)
    assert.deepEqual(Object.keys(parts).sort(),['movingAssembly','movingRail','movingRailModel','vehicleGroup'])
    assert.deepEqual(group.children,[parts.movingAssembly])
    assert.deepEqual(parts.movingAssembly.children,[parts.movingRail])
    assert.equal(group.getObjectByName('lift-carrier-profile'),undefined)
    approx(layout.railBottomMm,3.6); approx(layout.railTopMm,120.6); approx(layout.railHeightMm,117)
    const mat=parts.movingRailModel.railMat
    assert.ok(parts.movingRailModel.grooveMat)
    const local=boxInAssemblyMm(parts.movingRail,model)
    const ids=[]; group.traverse(o=>ids.push(o.uuid))
    for(const progress of [0,0.5,1,0.5,0]) {
      model.setProgress(progress); group.updateMatrixWorld(true)
      const box=boxMm(unionBox(parts.movingRail,o=>o.isMesh&&o.material===mat))
      approx(box.size.x,108,1e-4); approx(box.size.y,117,1e-4); approx(box.size.z,1200,1e-4)
      approx(box.min.y,3.6-700*progress,1e-4); approx(box.max.y,120.6-700*progress,1e-4)
      assertBoxClose(boxInAssemblyMm(parts.movingRail,model),local,1e-4)
      assert.deepEqual(parts.movingAssembly.rotation.toArray().slice(0,3),[0,0,0])
      assert.deepEqual(parts.movingAssembly.scale.toArray(),[1,1,1])
      const now=[]; group.traverse(o=>now.push(o.uuid)); assert.deepEqual(now,ids)
    }
    assert.equal(model.setProgress(3),1); assert.equal(model.setProgress(-2),0)
    assert.throws(()=>model.setProgress(NaN),TypeError)
  } finally {model.dispose()}
})

test('真实车模复用：空轨不造车；在轨车与切轨同属一个活动总成，上下双向同步且相对位姿不变', () => {
  const c = createLiftController({ length: 1200, travel: 700, durationSec: 2 })
  const model = createLiftTrack(RAIL_PROFILE, { ...c.getConfig() })
  try {
    const { vehicle, parts, group } = model
    assert.ok(vehicle?.group, '默认应创建真实 createRgvVehicle 车模')
    assert.equal(vehicle.group.name, 'lift-sim-vehicle')
    assert.equal(vehicle.group.userData.liftRole, 'simulated-vehicle')
    assert.equal(vehicle.group.parent, parts.movingAssembly)
    assert.equal(vehicle.wheelBase, 1.32)
    assert.equal(vehicle.group.visible, false)
    assert.equal(parts.vehicleGroup, vehicle.group)
    assert.ok(vehicle.frontWheels.length > 0 && vehicle.wheels.length >= 4)
    assert.equal(group.children.length, 1)
    assert.deepEqual(parts.movingAssembly.children, [parts.movingRail, vehicle.group])
    const railMat = parts.movingRailModel.railMat
    const localRail = boxInAssemblyMm(parts.movingRailModel.group, model, (o) => o.isMesh && o.material === railMat)
    const carWorldMm = () => {
      model.group.updateMatrixWorld(true)
      const p = new THREE.Vector3().setFromMatrixPosition(vehicle.group.matrixWorld)
      return { x: p.x / MM, y: p.y / MM, z: p.z / MM }
    }
    const assemblyYmm = () => parts.movingAssembly.position.y / MM
    const assertRigidAt = (label, y) => {
      const car = carWorldMm()
      approx(car.y - assemblyYmm(), 0, 1e-6, `${label}：车与活动总成同高`)
      approx(assemblyYmm(), y, 1e-6, `${label}：世界高度不随相机或方向翻转`)
      assert.equal(vehicle.group.position.x, 0)
      assert.equal(vehicle.group.position.y, 0)
      assertBoxClose(boxInAssemblyMm(parts.movingRailModel.group, model, (o) => o.isMesh && o.material === railMat), localRail, 1e-4, `${label} 切轨相对位姿`)
    }
    const apply = () => model.applyState(c.getState())
    let visual = apply()
    assert.equal(visual.stage, 'ready')
    assert.equal(visual.locked, false)
    assert.equal(visual.vehicleVisible, false)
    assert.equal(vehicle.group.visible, false)
    assertRigidAt('空轨初态', 0)
    c.down(); apply()
    assert.equal(model.getVisualState().stage, 'moving')
    assert.equal(vehicle.group.visible, false)
    c.advance(5); apply()
    assert.equal(model.getVisualState().stage, 'lower')
    approx(parts.movingAssembly.position.y / MM, -700)
    assertRigidAt('空轨下端', -700)

    // 用一个示例已负载车快照验证模型驻留同步；不调用旧的人工增删动作或状态机装载方法。
    applyVehicle(model, -150)
    assert.equal(vehicle.group.visible, true)
    approx(vehicle.group.position.z / MM, -150)
    assert.equal(vehicle.group.position.y, 0)
    assert.equal(vehicle.group.position.x, 0)
    assert.equal(model.getVisualState().vehicleVisible, true)
    assert.ok(Math.abs(vehicle.group.rotation.x) < 1e-12 && Math.abs(vehicle.group.rotation.y) < 1e-12 &&
      Math.abs(vehicle.group.rotation.z) < 1e-12, '翻转未参与，车不镜像/不翻转')
    const localLoadedVehicle = boxInAssemblyMm(vehicle.group, model)
    const car = Object.freeze({ kind: 'simulated-rgv', centerMm: -150, stopped: false, wholeOnActive: false })
    // 调用方已有车在下位；只把它附到当前下位静止快照，不通过 UP/DOWN 造车或加车。
    assert.equal(c.getState().phase, LIFT_PHASE.LOWER_IDLE)
    let own = { ...c.getState(), occupant: car }
    const sync = (dir) => {
      const old = own
      const r = reduceLiftState(old, dir); assert.equal(r.outcome.ok, true); own = r.state
      assert.equal(own.occupant, car)
      model.applyState(own)
    }
    const travel = (dt) => { own = reduceLiftState(own, { type: 'ADVANCE', payload: { dt } }).state; model.applyState(own) }
    sync('UP'); assert.equal(vehicle.group.visible, true)
    assert.equal(model.getVisualState().stage, 'moving')
    approx(parts.movingAssembly.position.y / MM, -700)
    assertRigidAt('载车下端起步', -700)
    travel(1); assert.equal(vehicle.group.visible, true)
    assertRigidAt('载车上升中段', -350)
    assert.equal(model.getVisualState().position, 'middle')
    assertBoxClose(boxInAssemblyMm(vehicle.group, model), localLoadedVehicle, 1e-4, '载车上升刚体')
    travel(1); assert.equal(own.phase, LIFT_PHASE.UPPER_IDLE)
    assert.equal(vehicle.group.visible, true, '到上位自动停止但不撤车')
    assertRigidAt('载车到上位仍停轨', 0)
    assert.equal(model.getVisualState().stage, 'ready')
    sync('DOWN')
    assert.equal(model.getVisualState().stage, 'moving')
    assert.equal(vehicle.group.visible, true)
    assertRigidAt('载车从上位直接下降起步', 0)
    travel(1); assert.equal(vehicle.group.visible, true)
    assertRigidAt('载车下降中段', -350)
    assert.equal(model.getVisualState().position, 'middle')
    assertBoxClose(boxInAssemblyMm(vehicle.group, model), localLoadedVehicle, 1e-4, '载车下降刚体')
    travel(1); assert.equal(own.phase, LIFT_PHASE.LOWER_IDLE)
    assert.equal(vehicle.group.visible, true, '到下位自动停止但不撤车')
    assertRigidAt('载车到下位', -700)
    assert.equal(model.getVisualState().stage, 'lower')
    assert.equal(vehicle.group.visible, true)
    sync('UP'); travel(1)
    assert.equal(vehicle.group.visible, true)
    assertRigidAt('载车反向回到中段', -350)
    travel(1)
    assert.equal(own.phase, LIFT_PHASE.UPPER_IDLE)
    assert.equal(vehicle.group.visible, true)
    assertRigidAt('载车回上位', 0)
    c.reset(); apply()
    assert.equal(vehicle.group.visible, false)
    assert.equal(own.occupant, car, '状态机历史快照不自动移除车，复位仅是额外显式清空操作')
  } finally { model.dispose() }
})

test('模型 applyState 同步 running 视觉而不把静止锁定当运动闸口；不改任何材质', () => {
  const model = createLiftTrack(RAIL_PROFILE, { withVehicle: false })
  try {
    const materials = [model.parts.movingRailModel.railMat, model.parts.movingRailModel.grooveMat]
    const before = materials.map((m) => m.color.getHex())
    let v = model.applyState({ progress: 0, position: 'upper', direction: 'down', occupant: null })
    assert.equal(v.stage, 'moving')
    assert.equal(v.moving, true)
    assert.equal(v.movingAssemblyY, 0)
    assert.equal(v.offsetMm, 0)
    v = model.applyState({ progress: 1, position: 'lower', direction: 'idle', occupant: null })
    assert.equal(v.stage, 'lower')
    assert.equal(v.position, 'lower')
    assert.equal(v.moving, false)
    approx(v.movingAssemblyY / MM, -700)
    approx(v.offsetMm, -700)
    v = model.applyState({ progress: 0, position: 'upper', direction: 'idle', occupant: null })
    assert.equal(v.stage, 'ready')
    assert.equal(v.locked, false)
    assert.equal(v.movingAssemblyY, 0)
    v = model.applyState({ progress: 0.25 })
    assert.equal(v.position, 'middle')
    assert.equal(v.stage, 'moving')
    approx(v.movingAssemblyY / MM, -175)
    assert.equal('statusColor' in v, false)
    v = model.applyState({ progress: 0.25, occupant: { centerMm: 80 } })
    assert.equal(v.vehicleVisible, false)
    assert.equal(v.centerMm, 0)
    assert.deepEqual(materials.map((m) => m.color.getHex()), before, '状态切换不改材质颜色')
    assert.throws(() => model.applyState(null), TypeError)
    assert.throws(() => model.applyState({ progress: NaN }), TypeError)
  } finally { model.dispose() }
})

test('单轨模型实例独立且自有资源只释放一次', () => {
  const a=createLiftTrack(RAIL_PROFILE,{length:900,travel:200,withVehicle:false})
  const b=createLiftTrack(RAIL_PROFILE,{length:1500,travel:500,withVehicle:false})
  const root=new THREE.Group(); root.add(a.group,b.group)
  try {
    assert.notStrictEqual(a.parts.movingRail,b.parts.movingRail)
    assert.notStrictEqual(a.parts.movingRailModel.railMat,b.parts.movingRailModel.railMat)
    let n=0; a.parts.movingRailModel.railMat.addEventListener('dispose',()=>n++)
    a.setProgress(1); approx(a.parts.movingAssembly.position.y/MM,-200)
    a.dispose(); a.dispose(); assert.equal(n,1); assert.equal(a.group.parent,null); assert.equal(b.group.parent,root)
    b.setProgress(1); approx(b.parts.movingAssembly.position.y/MM,-500)
  } finally {a.dispose();b.dispose()}
})

test('最小参数载车单轨与外部共享材质释放边界', () => {
  const rail=new THREE.MeshStandardMaterial(); let n=0; rail.addEventListener('dispose',()=>n++)
  const model=createLiftTrack(RAIL_PROFILE,{length:640,travel:100,materials:{rail}})
  try {
    assert.deepEqual(model.parts.movingAssembly.children,[model.parts.movingRail,model.vehicle.group])
    assert.equal(model.vehicle.group.parent,model.parts.movingAssembly)
    model.setProgress(1); model.group.updateMatrixWorld(true)
    const box=boxMm(unionBox(model.parts.movingRail,o=>o.isMesh&&o.material===rail))
    approx(box.size.z,640,1e-4); approx(box.min.y,-96.4,1e-4); approx(box.max.y,20.6,1e-4)
    const ports=LIFT_MODULE.ports({length:640,travel:100}); approx(ports[0].z,box.min.z,1e-4); approx(ports[1].z,box.max.z,1e-4)
    model.dispose();model.dispose(); assert.equal(n,0)
  } finally {model.dispose();rail.dispose()}
})
