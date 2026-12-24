// 设备监控与多车监控墙共用的遥测计算逻辑（与 MonitorView 原有行为保持一致）
export const TELEMETRY_DEFAULTS = {
  statusField: '小车状态',
  directionField: '运动方向',
  currentRfidField: '当前RFID',
  targetRfidField: '目的地RFID',
  speedField: '速度',
  warningField: '小车警告',
  errorField: '小车报错',
  taskStatusField: '任务执行状态'
}

export const TELEMETRY_FIELDS = [
  { key: 'statusField', label: '小车状态字段', desc: '位域字段，用于读取运行中 / 暂停 / 到达等状态位' },
  { key: 'directionField', label: '运动方向字段', desc: '枚举字段，0=停止，1=正向，2=反向' },
  { key: 'currentRfidField', label: '当前 RFID 字段', desc: '小车当前所在站点 / RFID' },
  { key: 'targetRfidField', label: '目的地 RFID 字段', desc: '任务目的地 RFID' },
  { key: 'speedField', label: '速度字段', desc: '上行帧速度值，用于驱动车轮滚动与遥测显示' },
  { key: 'warningField', label: '告警字段', desc: '位域 / 数值字段，非 0 视为告警' },
  { key: 'errorField', label: '报错字段', desc: '位域 / 数值字段，非 0 视为故障' },
  { key: 'taskStatusField', label: '任务执行状态字段', desc: '任务状态枚举或数值' }
]

export function emptyOverride() {
  const o = {}
  for (const f of TELEMETRY_FIELDS) o[f.key] = ''
  return o
}

function toNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function hexMask(v) {
  const n = toNum(v)
  if (n === 0) return '0x0000'
  return '0x' + Math.round(n).toString(16).toUpperCase().padStart(4, '0')
}

export function findFieldIn(frames, name) {
  const target = String(name || '').trim().toLowerCase()
  if (!target) return null
  // 只看最近若干帧：遥测取的是“当前值”，600 帧全量扫描在 30 车监控墙下开销过大
  const list = frames || []
  const max = Math.min(list.length, FIELD_SCAN_LIMIT)
  for (let i = 0; i < max; i++) {
    const frame = list[i]
    const field = (frame.fields || []).find(x => !x.missing && String(x.name || '').trim().toLowerCase() === target)
    if (field) return { field, frame }
  }
  return null
}

const FIELD_SCAN_LIMIT = 40

/// 全局默认映射 + 单设备覆盖
export function resolveMapping(globalTelemetry, binding) {
  const g = { ...TELEMETRY_DEFAULTS, ...(globalTelemetry || {}) }
  const o = binding?.telemetry || {}
  const result = {}
  for (const k of Object.keys(TELEMETRY_DEFAULTS)) {
    const ov = String(o[k] || '').trim()
    result[k] = ov || g[k] || TELEMETRY_DEFAULTS[k]
  }
  return result
}

/// 展示属性：设备覆盖优先，否则全局默认
export function resolveDisplayItems(globalItems, binding) {
  const ov = binding?.monitorDisplay
  if (ov && ov.enabled) return Array.isArray(ov.items) ? ov.items : []
  return globalItems || []
}

export function resolveLampRules(globalRules, binding) {
  const display = binding?.monitorDisplay
  return display?.enabled && Array.isArray(display.lampRules) ? display.lampRules : (globalRules || [])
}

export function computeRawTelemetry(frames, map) {
  const findField = (name) => findFieldIn(frames, name)
  const statusHit = findField(map.statusField)
  const dirHit = findField(map.directionField)
  const curRfidHit = findField(map.currentRfidField)
  const tgtRfidHit = findField(map.targetRfidField)
  const speedHit = findField(map.speedField)
  const warnHit = findField(map.warningField)
  const errHit = findField(map.errorField)
  const taskHit = findField(map.taskStatusField)

  const statusBits = statusHit?.field.bits || []
  const bitOn = (name) => statusBits.some(b => b.value === 1 && b.name === name)
  const bitLike = (kw) => statusBits.some(b => b.value === 1 && String(b.name || '').includes(kw))

  const dirValue = dirHit ? toNum(dirHit.field.rawNum ?? dirHit.field.num) : 0
  const dirFallback = { 0: '停止', 1: '正向', 2: '反向' }[dirValue] || String(dirValue)
  const dirLabel = dirHit ? (dirHit.field.main && String(dirHit.field.main).trim() !== String(dirValue) ? dirHit.field.main : dirFallback) : '—'

  const speedValue = speedHit ? (speedHit.field.num ?? speedHit.field.rawNum ?? null) : null
  const speedText = speedHit ? (speedHit.field.main || '—') : '—'

  const warningMask = warnHit ? toNum(warnHit.field.rawNum ?? warnHit.field.num) : 0
  const errorMask = errHit ? toNum(errHit.field.rawNum ?? errHit.field.num) : 0

  const lost = bitOn('丢失位置')
  const paused = bitOn('暂停') || bitOn('手动停止') || bitOn('光电停止') || bitLike('暂停')
  const running = bitOn('运行中') || bitLike('运行')
  const arrived = bitOn('到达工作点') || bitOn('到达停车位') || bitLike('到达')

  const alarmText = !warnHit && !errHit
    ? '—'
    : (errorMask > 0 ? '设备报错' : (warningMask > 0 ? '设备告警' : '正常'))

  return {
    statusFound: !!statusHit,
    statusBits,
    running,
    paused,
    arrived,
    lost,
    directionFound: !!dirHit,
    dirValue,
    dirLabel,
    currentRfidFound: !!curRfidHit,
    currentRfid: curRfidHit?.field.main || '—',
    targetRfidFound: !!tgtRfidHit,
    targetRfid: tgtRfidHit?.field.main || '—',
    speedFound: !!speedHit,
    speedValue,
    speedText,
    warningFound: !!warnHit,
    warningMask,
    errorFound: !!errHit,
    errorMask,
    warningHex: warnHit ? hexMask(warningMask) : '—',
    errorHex: errHit ? hexMask(errorMask) : '—',
    taskFound: !!taskHit,
    taskText: taskHit?.field.main || '—',
    alarmText,
    alarmHit: errorMask > 0 || warningMask > 0
  }
}

export function computeStatusChips(statusBits) {
  return (statusBits || [])
    .filter(b => b.name && !/^bit\d+$/i.test(b.name))
    .slice()
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .slice(0, 10)
}

export function computeMotion(raw, online) {
  if (!online) return 'offline'
  if (raw.errorMask > 0) return 'error'
  if (raw.lost) return 'warning'
  if (raw.paused) return 'paused'
  if (raw.warningMask > 0) return 'warning'
  if (raw.running) return 'running'
  return 'idle'
}

export function computeStateInfo(raw, motion, waiting = false) {
  if (waiting && motion !== 'offline') return { title: '等待有效报文', detail: '收到有效读数后更新遥测', tone: 'muted', icon: 'M12 4v8 M12 16v.01' }
  if (motion === 'offline') {
    return {
      title: '设备离线',
      detail: 'TCP 连接已断开，等待小车重新连接',
      tone: 'muted',
      icon: 'M12 4v8 M12 16v.01 M10.3 3.2L2.6 17a2 2 0 001.8 3h15.2a2 2 0 001.8-3L13.7 3.2a2 2 0 00-3.4 0z'
    }
  }
  if (motion === 'error') {
    return { title: '设备报错', detail: `报错掩码 ${raw.errorHex}，请检查小车故障信息`, tone: 'err', icon: 'M12 8v5 M12 16v.01 M12 3l9 16H3z' }
  }
  if (motion === 'warning') {
    return {
      title: raw.lost ? '位置丢失' : '设备告警',
      detail: raw.lost ? '状态位提示小车丢失位置或基准' : `告警掩码 ${raw.warningHex}，请留意现场状态`,
      tone: 'warn',
      icon: 'M12 8v5 M12 16v.01 M12 3l9 16H3z'
    }
  }
  if (motion === 'paused') {
    return { title: '运动暂停', detail: '暂停 / 停止状态位已置位，车体保持静止', tone: 'warn', icon: 'M9 5v14 M15 5v14' }
  }
  if (motion === 'running') {
    const speed = raw.speedFound ? ` · 速度 ${raw.speedText}` : ''
    return { title: '正在运行', detail: `${raw.dirLabel}行驶${speed}`, tone: 'accent', icon: 'M5 12h14 M13 6l6 6-6 6' }
  }
  return {
    title: raw.arrived ? '到达工位 · 待机' : '在线待机',
    detail: raw.arrived ? '小车已到达目标点，等待后续任务' : '心跳正常，等待调度指令',
    tone: 'ok',
    icon: 'M5 12l5 5L20 7'
  }
}

export function computeAgvState(device, raw, motion, lampColor) {
  return {
    online: !!device?.online,
    lampColor,
    connected: !!device?.connected,
    motion,
    direction: raw.directionFound ? raw.dirValue : 0,
    running: raw.running,
    speed: raw.speedValue
  }
}

/// 多车监控墙：为单台设备一次性算好渲染所需的全部数据
export function buildCarView(device, frames, { globalTelemetry, globalDisplayItems, globalLampRules, binding, evaluateDisplayItems, evaluateLamp }) {
  const mapping = resolveMapping(globalTelemetry, binding)
  const raw = computeRawTelemetry(frames, mapping)
  const online = !!device?.online
  const motion = computeMotion(raw, online)
  const items = resolveDisplayItems(globalDisplayItems, binding)
  const displayResults = evaluateDisplayItems(items, frames)
  const lampColor = evaluateLamp(resolveLampRules(globalLampRules, binding), frames, frames.length ? motion : 'offline').color
  const stateInfo = computeStateInfo(raw, motion, !frames.length)
  const agvState = computeAgvState(device, raw, motion, lampColor)
  return { device, raw, online, motion, stateInfo, displayResults, agvState }
}
