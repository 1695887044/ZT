// 仅驱动当前设计器的本地运动副与物料。动作按设备、运动副、料位的稳定编号引用。
export const FLOW_TYPES = Object.freeze(['move','wait','condition','pick','release','convey','parallel'])
export const FLOW_LIMITS = Object.freeze({ steps:300, parallel:16, seconds:3600, speed:1000000 })
export const FLOW_NAMES = Object.freeze({
  move:'轴运动', wait:'延时', condition:'等待条件', pick:'抓取', release:'放至料位', convey:'输送', parallel:'并行组'
})
export const CONDITIONS = Object.freeze({ occupied:'料位有料', empty:'料位空闲', material:'指定物料到位' })
const check = (ok, message) => { if (!ok) throw Error(message) }
const positive = (value, max) => Number.isFinite(value) && value > 0 && value <= max
const axisKey = (model, joint) => model + '/' + joint

// 手动预览和动作流程使用同一限位。边界仅供用户确认，不直接覆盖输入。
export function axisIssue(axis, value) {
  if (Number.isFinite(value) && value >= axis.lo && value <= axis.hi) return null
  const unit = axis.kind === 'slide' ? 'mm' : '°'
  const finite = Number.isFinite(value), high = value > axis.hi
  const reason = finite ? '目标超出限位' : '目标无效'
  return {
    message: axis.name + '的' + reason + '，允许 ' + axis.lo + ' 至 ' + axis.hi + ' ' + unit,
    boundary: finite ? (high ? axis.hi : axis.lo) : null,
    label: high ? '上限' : '下限', unit
  }
}

// 与执行器的等待判定保持一致。允许保留超时用例，不作为方案校验错误。
export function conflictingWait(action) {
  const seconds = action.type === 'parallel'
    ? Math.max(0,...action.actions.filter(a => a.type === 'wait').map(a => a.seconds))
    : action.type === 'wait' ? action.seconds : 0
  return positive(action.timeout,FLOW_LIMITS.seconds) && positive(seconds,FLOW_LIMITS.seconds) && seconds > action.timeout + 1e-9 ? seconds : 0
}

export function validateFlow(flow, items) {
  check(Array.isArray(flow) && flow.length <= FLOW_LIMITS.steps, '动作流程应为列表，最多 ' + FLOW_LIMITS.steps + ' 步')
  const equipment = new Map(items.map(r => [r.model.id, r]))
  const slots = new Map(items.flatMap(r => (r.slots || []).map(s => [s.id, r])))
  function read(raw, position, nested = false) {
    const require = (ok, message) => check(ok, '动作流程第 ' + position + ' 步 · ' + message)
    require(raw && FLOW_TYPES.includes(raw.type) && !(nested && raw.type === 'parallel'), '动作类型无效或并行组嵌套')
    const { type, timeout, model, joint, to, speed, material, slot, seconds, condition } = raw
    require(positive(timeout,FLOW_LIMITS.seconds), '超时应大于 0 且不超过 3600 秒')
    const action = { type, timeout }
    if (type === 'parallel') {
      require(Array.isArray(raw.actions) && raw.actions.length >= 2 && raw.actions.length <= FLOW_LIMITS.parallel, '并行组需包含 2 至 16 个动作')
      const used = new Set()
      const actions = Array.from(raw.actions, (child, i) => {
        const entry = read(child, position + '.' + (i+1), true)
        const reserve = (key, label) => {
          require(!used.has(key), '并行动作不能操作同一' + label)
          used.add(key)
        }
        if (entry.type === 'move') reserve(axisKey(entry.model, entry.joint), '运动副')
        if (entry.type === 'pick') reserve(entry.model, '抓取点')
        if (entry.type !== 'condition') {
          if (entry.material) reserve(entry.material, '物料')
          if (entry.slot) reserve(entry.slot, '目标料位')
        }
        return entry
      })
      return { ...action, actions }
    }
    if (type === 'move') {
      const axis = equipment.get(model)?.model.joints.find(j => j.id === joint)
      require(axis, '设备或运动副不存在，请先修改引用该轴的步骤')
      const issue = axisIssue(axis,to)
      if (issue) require(false, issue.message)
      require(positive(speed,FLOW_LIMITS.speed), '速度应大于 0 且不超过 1000000')
      return { ...action, model, joint, to, speed }
    }
    if (type === 'wait') {
      require(positive(seconds,FLOW_LIMITS.seconds), '延时应大于 0 且不超过 3600 秒')
      return { ...action, seconds }
    }
    if (type === 'condition') require(typeof condition === 'string' && Object.hasOwn(CONDITIONS,condition), '料位条件无效')
    if (type !== 'condition' || condition === 'material') {
      require(equipment.get(material)?.kind === 'material', '物料不存在，请先修改引用该物料的步骤')
      action.material = material
    }
    if (type === 'pick') {
      require(equipment.get(model)?.kind === 'load', '抓取机构不存在，请先修改引用该机构的步骤')
      return { ...action, model }
    }
    const dock = slots.get(slot)
    require(dock?.kind === 'dock', '料位不存在，请先修改引用该料位的步骤')
    if (type === 'condition') action.condition = condition
    if (type === 'convey') require(dock.drive !== 'fixed' && dock.slots.length >= 2, '输送需有至少两个料位的动力台')
    return { ...action, slot }
  }
  return Array.from(flow, (raw, i) => read(raw, i+1))
}

// 只用于双台教学样例。变更示例时同步核对抓取高度、行程、料位及速度。
export function sampleFlow(items) {
  const [arm, source, dest, box] = items
  const material = box.model.id, model = arm.model.id
  const move = (joint,to,speed) => ({ type:'move', model, joint, to, speed, timeout:10 })
  const slot = dest.slots[0].id, target = dest.slots[1].id
  return validateFlow([
    { type:'condition', condition:'material', slot:source.slots[0].id, material, timeout:5 },
    move('axis1',350,300),
    { type:'pick', material, model, timeout:5 },
    move('axis2',60,125),
    move('axis1',-350,300),
    { type:'condition', condition:'empty', slot, timeout:5 },
    move('axis2',0,125),
    { type:'release', material, slot, timeout:5 },
    move('axis2',60,125),
    { type:'parallel', timeout:10, actions:[
      { type:'convey', material, slot:target, timeout:10 },
      move('axis1',0,300), move('axis2',0,125)
    ] },
    { type:'condition', condition:'material', material, slot:target, timeout:5 }
  ],items)
}

// step 使用秒。场景按相同时钟推进输送与物理求解，执行器只改姿态和请求抓放，避免重复推进。
export function createRunner(flow, items, { sim, pose }) {
  const program = validateFlow(flow,items)
  check(program.length, '请先添加动作')
  const values = new Map()
  const state = { status:'idle', index:0, elapsed:0, stepElapsed:0, error:'' }
  const snapshot = () => ({ ...state })
  let active, single = false
  function start(one) {
    if (state.status === 'idle' || state.status === 'paused') {
      single = one
      state.status = 'running'
    }
    return snapshot()
  }
  function task(action) {
    const { type, model, joint, material, slot, to, speed, timeout } = action
    const key = axisKey(model,joint), from = values.get(key) ?? 0
    let started = false, done = false
    const branches = action.actions?.map(task)
    function execute(t) {
      if (branches) {
        // 逐个求值后再合并结果，不因较慢的首个分支阻塞其他分支。
        return branches.map((run,i) => {
          try { return run(t) } catch (e) { throw Error('并行 ' + (i+1) + ' · ' + e.message) }
        }).every(Boolean)
      }
      if (type === 'move') {
        const reached = speed * t + 1e-9 >= Math.abs(to - from)
        const value = reached ? to : from + Math.sign(to - from) * speed * t
        pose(model,joint,value)
        values.set(key,value)
        return reached
      }
      if (type === 'wait') return t + 1e-9 >= action.seconds
      if (type === 'condition') {
        const owner = sim.occupant(slot)
        if (action.condition === 'empty') return !owner
        // 输送时两端都被预留，只有抵达后才能满足“有料”条件。
        return owner?.slot === slot && !owner.moving && (action.condition === 'occupied' || owner.id === material)
      }
      if (type === 'pick') {
        sim.pick(material,model)
        return true
      }
      if (type === 'release') {
        sim.release(material,slot)
        return true
      }
      if (!started) {
        sim.convey(material,slot)
        started = true
      }
      const box = sim.boxes.get(material)
      return !box.moving && box.slot === slot
    }
    return elapsed => {
      if (!done) done = execute(Math.min(timeout,elapsed))
      if (!done && elapsed + 1e-9 >= timeout) throw Error(FLOW_NAMES[type] + '超时（' + timeout + ' 秒）')
      return done
    }
  }
  function step(dt) {
    if (state.status !== 'running') return snapshot()
    try {
      check(Number.isFinite(dt) && dt >= 0, '预览时间无效')
      active ??= task(program[state.index])
      state.elapsed += dt
      state.stepElapsed += dt
      if (active(state.stepElapsed)) {
        active = null
        state.index++
        state.stepElapsed = 0
        if (state.index === program.length) state.status = 'done'
        else if (single) state.status = 'paused'
      }
    } catch (e) {
      state.status = 'error'
      state.error = '第 ' + (state.index+1) + ' 步 · ' + e.message
    }
    return snapshot()
  }
  return {
    get state() { return snapshot() }, step,
    run:() => start(false), single:() => start(true),
    pause() {
      if (state.status === 'running') state.status = 'paused'
      return snapshot()
    }
  }
}
