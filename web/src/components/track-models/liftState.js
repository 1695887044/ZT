/**
 * 提升切轨纯状态机（不依赖 three / DOM），只用于前端演示。
 *
 * 上升/下降都直接控制整段轨：空轨不造车，在轨模拟车不增删、不自动回原位。
 * 两端防护在运动中保持；静止时允许直接改变方向，不把驻留上下位当作换向锁。
 */

export const LIFT_ACTION = Object.freeze({
  UP: 'UP',
  DOWN: 'DOWN',
  ADVANCE: 'ADVANCE',
  RESET: 'RESET'
})

export const LIFT_PHASE = Object.freeze({
  UPPER_IDLE: 'upper-idle',
  LOWER_IDLE: 'lower-idle',
  ASCENDING: 'ascending',
  DESCENDING: 'descending'
})

export const LIFT_PHASES = Object.freeze(Object.values(LIFT_PHASE))
export const LIFT_PHASE_LABELS = Object.freeze({
  [LIFT_PHASE.UPPER_IDLE]: '上位静止 · 两端放开',
  [LIFT_PHASE.LOWER_IDLE]: '下位静止 · 两端禁止驶入',
  [LIFT_PHASE.ASCENDING]: '上升中 · 两端禁止驶入/驶出',
  [LIFT_PHASE.DESCENDING]: '下降中 · 两端禁止驶入/驶出'
})

/** 演示假设值（mm），不是现场设备参数。 */
export const LIFT_DEFAULT_LENGTH_MM = 1200
export const LIFT_MIN_LENGTH_MM = 640
export const LIFT_MAX_LENGTH_MM = 4000
export const LIFT_LENGTH_STEP_MM = 20
export const LIFT_DEFAULT_TRAVEL_MM = 700
export const LIFT_MIN_TRAVEL_MM = 100
export const LIFT_MAX_TRAVEL_MM = 2000
export const LIFT_TRAVEL_STEP_MM = 10
export const LIFT_DEFAULT_DURATION_SEC = 2.8
export const LIFT_MIN_DURATION_SEC = 0.1
export const LIFT_MAX_DURATION_SEC = 120
/** 车模顶板尺寸保留作接口/演示数据；升降运动不做车辆长度、速度或整车在段检查。 */
export const LIFT_VEHICLE_DECK_LENGTH_MM = 460.8
export const LIFT_VEHICLE_HALF_WIDTH_MM = 108

const EPSILON = 1e-12

function finiteNumber(value, name) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) throw new TypeError(`${name} 必须为有限数值`)
  return n
}

/** 校验并冻结演示参数。非法值直接抛错，避免模型和状态机悄悄跑偏。 */
export function normalizeLiftConfig(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('提升切轨参数必须为对象')
  }
  const length = finiteNumber(
    options.length === undefined ? LIFT_DEFAULT_LENGTH_MM : options.length, 'length')
  if (length < LIFT_MIN_LENGTH_MM || length > LIFT_MAX_LENGTH_MM) {
    throw new RangeError(`length 必须在 ${LIFT_MIN_LENGTH_MM}..${LIFT_MAX_LENGTH_MM} mm 内`)
  }
  const travel = finiteNumber(
    options.travel === undefined ? LIFT_DEFAULT_TRAVEL_MM : options.travel, 'travel')
  if (travel < LIFT_MIN_TRAVEL_MM || travel > LIFT_MAX_TRAVEL_MM) {
    throw new RangeError(`travel 必须在 ${LIFT_MIN_TRAVEL_MM}..${LIFT_MAX_TRAVEL_MM} mm 内`)
  }
  const durationSec = finiteNumber(
    options.durationSec === undefined ? LIFT_DEFAULT_DURATION_SEC : options.durationSec, 'durationSec')
  if (durationSec < LIFT_MIN_DURATION_SEC || durationSec > LIFT_MAX_DURATION_SEC) {
    throw new RangeError(`durationSec 必须在 ${LIFT_MIN_DURATION_SEC}..${LIFT_MAX_DURATION_SEC} s 内`)
  }
  const vehicleLengthMm = finiteNumber(
    options.vehicleLengthMm === undefined ? LIFT_VEHICLE_DECK_LENGTH_MM : options.vehicleLengthMm,
    'vehicleLengthMm')
  if (vehicleLengthMm <= 0) throw new RangeError('vehicleLengthMm 必须大于 0')
  return Object.freeze({ length, travel, durationSec, vehicleLengthMm })
}

function derive(config, base) {
  const { progress, phase } = base
  const moving = phase === LIFT_PHASE.ASCENDING || phase === LIFT_PHASE.DESCENDING
  const direction = !moving ? 'idle' : phase === LIFT_PHASE.DESCENDING ? 'down' : 'up'
  const position = progress <= EPSILON ? 'upper' : progress >= 1 - EPSILON ? 'lower' : 'middle'
  const upperOpen = phase === LIFT_PHASE.UPPER_IDLE
  const offsetMm = Math.abs(progress) <= EPSILON ? 0 : -config.travel * progress
  return Object.freeze({
    ...base,
    revision: base.revision,
    phase,
    progress,
    occupant: base.occupant,
    config,
    direction,
    position,
    // 两端驶入/驶出防护：仅上位静止对齐时两端放通；升降过程及下位两端均禁行。
    entryOpen: !moving && upperOpen,
    exitOpen: !moving && upperOpen,
    mainlineOpen: upperOpen,
    throughAllowed: upperOpen,
    accessBlocked: moving || position !== 'upper',
    dropMm: Math.abs(progress) <= EPSILON ? 0 : -offsetMm,
    offsetMm,
    carriesVehicle: base.occupant !== null,
    awaiting: null,
    allowedActions: moving
      ? Object.freeze([LIFT_ACTION.ADVANCE, LIFT_ACTION.RESET])
      : Object.freeze([LIFT_ACTION.UP, LIFT_ACTION.DOWN, LIFT_ACTION.RESET]),
    label: LIFT_PHASE_LABELS[phase]
  })
}

/** 初始状态：上位静止、默认空轨，可直通；实际在轨车由载入的模型携带。 */
export function createLiftState(options = {}) {
  return derive(normalizeLiftConfig(options), {
    revision: 0,
    phase: LIFT_PHASE.UPPER_IDLE,
    progress: 0,
    occupant: null
  })
}

function accepted(state, code, message, events, patch) {
  return {
    state: derive(state.config, { ...state, ...patch, revision: state.revision + 1 }),
    outcome: Object.freeze({ ok: true, code, message, events: Object.freeze(events) })
  }
}

function rejected(state, code, message) {
  return { state, outcome: Object.freeze({ ok: false, code, message, events: Object.freeze([]) }) }
}

function unchanged(state, code, message) {
  return { state, outcome: Object.freeze({ ok: true, code, message, events: Object.freeze([]) }) }
}

/**
 * 纯 reducer：`{ state, outcome }`。只接收 UP/DOWN（静止）、ADVANCE（运动中）、RESET（任意）。
 * 拒绝时 state 引用不变，不产生事件；运动/重复/提前换向不会替换状态，也不通知订阅者。
 */
export function reduceLiftState(state, action) {
  if (!state || typeof state.phase !== 'string' || !state.config) {
    throw new TypeError('reduceLiftState 需要 createLiftState 生成的状态')
  }
  const type = typeof action === 'string' ? action : action?.type
  const payload = typeof action === 'string' ? undefined : action?.payload

  if (type === LIFT_ACTION.RESET) {
    return {
      state: createLiftState(state.config),
      outcome: Object.freeze({
        ok: true, code: 'reset', message: '已复位到上位静止空轨', events: Object.freeze(['reset-upper'])
      })
    }
  }

  if (type === LIFT_ACTION.UP || type === LIFT_ACTION.DOWN) {
    const direction = type === LIFT_ACTION.UP ? 'up' : 'down'
    const moving = state.phase === LIFT_PHASE.ASCENDING || state.phase === LIFT_PHASE.DESCENDING
    if (moving) {
      if (state.direction === direction) return rejected(state, 'already-moving', '总成正在该方向运动，请勿重复触发')
      return rejected(state, 'direction-locked', '运动中不能反向，须先到达端位')
    }
    if ((direction === 'up' && state.position === 'upper') || (direction === 'down' && state.position === 'lower')) {
      return unchanged(state, 'at-destination', '已在目标端位，不重复启动或改写占用')
    }
    return accepted(
      state, direction === 'up' ? 'ascending' : 'descending',
      direction === 'up' ? '两端已隔离，承载型材托着切轨上升' : '两端已隔离，承载型材托着切轨下降',
      direction === 'up' ? ['both-ends-blocked', 'ascending'] : ['both-ends-blocked', 'descending'],
      { phase: direction === 'up' ? LIFT_PHASE.ASCENDING : LIFT_PHASE.DESCENDING }
    )
  }

  if (type === LIFT_ACTION.ADVANCE) {
    const dt = typeof payload?.dt === 'number' ? payload.dt : NaN
    if (!Number.isFinite(dt) || dt < 0) return rejected(state, 'invalid-delta', 'ADVANCE 需要非负有限 dt（秒）')
    if (state.phase !== LIFT_PHASE.ASCENDING && state.phase !== LIFT_PHASE.DESCENDING) {
      return unchanged(state, 'not-moving', '当前静止，不自动上升或下降')
    }
    if (dt === 0) return unchanged(state, 'unchanged', 'dt=0，状态不变')
    // progress：0=上位，1=下位。上升递减到 0，下降递增到 1。
    const raw = state.progress + (state.direction === 'up' ? -1 : 1) * dt / state.config.durationSec
    if (raw > EPSILON && raw < 1 - EPSILON) {
      return accepted(state, 'advancing', state.direction === 'up' ? '总成上升中' : '总成下降中', [], { progress: raw })
    }
    // 到位立即把剩余 dt 截为零，自动停到本端，不自动反向或继续下一程。
    const awaiting = { arrivedAt: state.direction === 'up' ? 'upper' : 'lower', autoReverse: false, autoAddOrRemove: false }
    if (state.direction === 'up') {
      return {
        ...accepted(state, 'upper-arrived', '总成已到上位并自动停止', ['upper-arrived', 'both-ends-released'], {
          phase: LIFT_PHASE.UPPER_IDLE, progress: 0
        }),
        outcome: Object.freeze({
          ok: true, code: 'upper-arrived', message: '总成已到上位并自动停止',
          events: Object.freeze(['upper-arrived', 'both-ends-released']), ...awaiting
        })
      }
    }
    return {
      ...accepted(state, 'lower-arrived', '总成已到下游位并自动停止，两端仍禁行', ['lower-arrived'], {
        phase: LIFT_PHASE.LOWER_IDLE, progress: 1
      }),
      outcome: Object.freeze({
        ok: true, code: 'lower-arrived', message: '总成已到下游位并自动停止，两端仍禁行',
        events: Object.freeze(['lower-arrived']), ...awaiting
      })
    }
  }
  return rejected(state, 'unknown-action', `未知动作：${String(type)}`)
}

/** 可订阅控制器；initialState/restore 只注入调用方已有在轨快照，不能凭空生成一辆车。
 * `dispatch` 返回 outcome + state；同一帧内 lastAdvanceFrame 防止 rAF 双渲染推进。 */
export function createLiftController(options = {}) {
  let state = options?.initialState ?? createLiftState(options)
  let lastAdvanceFrame = null
  const listeners = new Set()
  function dispatch(typeOrAction, payload) {
    const action = typeof typeOrAction === 'string' ? { type: typeOrAction, payload } : typeOrAction
    const previousState = state
    const { state: nextState, outcome } = reduceLiftState(previousState, action)
    state = nextState
    if (nextState !== previousState) {
      const event = { state, previousState, outcome }
      for (const listener of [...listeners]) listener(event)
    }
    return { ...outcome, state }
  }
  return {
    getState: () => state,
    getConfig: () => state.config,
    restore: (snapshot) => {
      const next = snapshot === null ? createLiftState(state.config) : snapshot
      if (!next || typeof next.phase !== 'string' || !next.config) throw new TypeError('restore 需要 null 或有效状态快照')
      const finalPhase = next.phase
      const finalProgress = next.progress
      const valid = Object.values(LIFT_PHASE).includes(finalPhase) &&
        (finalProgress === 0 || finalProgress === 1) &&
        ((finalPhase === LIFT_PHASE.UPPER_IDLE && finalProgress === 0) ||
          (finalPhase === LIFT_PHASE.LOWER_IDLE && finalProgress === 1)) &&
        (!next.occupant || (typeof next.occupant === 'object' && Number.isFinite(next.occupant.centerMm)))
      const hasCar = !!next.occupant
      if (!valid) {
        throw new RangeError('restore 只接受调用方已有的端位静止在轨快照；运动中不能原地驻留或添加/移除车')
      }
      if (state.phase === LIFT_PHASE.ASCENDING || state.phase === LIFT_PHASE.DESCENDING) {
        throw new RangeError('总成正在升降，不能用 restore 把在轨车原地转成静止快照')
      }
      const sameCar = state.occupant === next.occupant
      if (state.occupant && !sameCar) {
        throw new RangeError('已在轨的车只能随总成升降，普通快照不能移除或替换它；RESET 才清空。')
      }
      if (!state.occupant && hasCar) {
        // 仅在明确是空轨且调用方带来初始在轨车时可建立演示起点；不提供装载动作。
        if (state.revision !== 0) throw new RangeError('运行中不能借 restore 增车；空轨初始化由 initialState 完整带入。')
      }
      const previousState = state
      state = next
      if (next !== previousState) {
        lastAdvanceFrame = null
        const outcome = Object.freeze({
          ok: true, code: 'state-loaded', message: '已载入完整的端位在轨快照，不改变空重条件；之后直接 UP/DOWN 即可。',
          events: Object.freeze(['state-loaded'])
        })
        for (const listener of [...listeners]) listener({ state, previousState, outcome })
      }
      return state
    },
    dispatch,
    up: () => dispatch(LIFT_ACTION.UP),
    down: () => dispatch(LIFT_ACTION.DOWN),
    advance: function advance(dtSec, frame = null) {
      if (frame !== null && Number.isFinite(frame)) {
        if (frame === lastAdvanceFrame) return unchanged(state, 'frame-already-applied', '该渲染帧已推进').outcome
        // 停止时也记住帧号，防止同一帧直线按钮启动后再次推进 dt。
        lastAdvanceFrame = frame
      }
      return dispatch({ type: LIFT_ACTION.ADVANCE, payload: { dt: dtSec } })
    },
    reset: () => {
      lastAdvanceFrame = null
      return dispatch(LIFT_ACTION.RESET)
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('订阅者必须为函数')
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getListenerCount: () => listeners.size
  }
}
