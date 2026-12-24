import { reactive, markRaw } from 'vue'

export const store = reactive({
  status: null,
  devices: [],
  bindings: [],
  liveFrames: {}, // deviceKey -> 最新帧数组（新在前，仅保留少量供实时遥测使用）
  samples: {}, // 只供当前读数使用，每个模板及方向仅保留本次连接的最新有效帧
  pendingHistoryDevice: '', // 从设备监控跳转报文历史时携带的设备筛选
  pendingMonitorDevice: '',
  lastMonitorDevice: '',
  protocolSample: null, // 从网络助手「作为示例帧」带到协议配置的示例报文：{ hex, note }
  assistantSessions: [],
  assistantActiveSessionId: '',
  assistantMaxSessions: 4,
  wsConnected: false,
  theme: 'light',
  protocolNames: {}, // id -> name
  toast: '',
  _toastTimer: null
})

export function showToast(msg, ms = 3200) {
  store.toast = msg
  if (store._toastTimer) clearTimeout(store._toastTimer)
  store._toastTimer = setTimeout(() => { store.toast = '' }, ms)
}

// PLC 每次推送全量点表。只保留当前快照，防止遥测查询回退到上一轮的有效值。
const plcReceived = new Map()

// 只在展示时收掉工程量换算产生的浮点尾差。保留整数、长编号和原始数值。
export function formatPlcValue(value) {
  if (value == null) return '—'
  if (typeof value === 'number' && !Number.isInteger(value)) return String(Number(value.toPrecision(15)))
  return String(value)
}

function applyPlc(device) {
  if (!device.plc) return
  if (device.connected) plcReceived.set(device.key, Date.now())
  else plcReceived.delete(device.key)
  const fields = device.plc.variables.filter(v => v.quality === 'Good' && v.value != null).map(v => {
    const num = Number(v.value)
    let bits = []
    if (v.bits && (typeof v.value === 'boolean' || /^-?[0-9]+$/.test(String(v.value)))) {
      const word = BigInt(v.value)
      bits = Object.entries(v.bits).map(([index, name]) => ({
        index: Number(index), name, value: Number((word >> BigInt(index)) & 1n)
      }))
    }
    return { name: v.name, type: v.type, unit: v.unit, bits, main: formatPlcValue(v.value),
      num: Number.isFinite(num) ? num : null }
  })
  store.liveFrames[device.key] = device.connected ? [markRaw({ templateId: 'plc', fields, timestamp: device.lastFrameAt })] : []
  store.samples[device.key] = store.liveFrames[device.key]
}

export function expirePlc(force = false, now = Date.now()) {
  for (const [key, received] of plcReceived) {
    if (!force && now - received < 3000) continue
    plcReceived.delete(key)
    const d = store.devices.find(x => x.key === key)
    if (!d?.plc) continue
    d.connected = d.online = false
    d.plc.state = 'Stale'
    d.plc.error = '实时推送中断，等待新的采集数据'
    for (const v of d.plc.variables) v.quality = 'Bad'
    clearLiveFrames(key)
  }
}

export function upsertDevice(device) {
  if (!device || !device.key) return
  const idx = store.devices.findIndex(d => d.key === device.key)
  const old = store.devices[idx]
  if (!device.plc) {
    if (old?.stateVersion && (!device.stateVersion || device.stateVersion <= old.stateVersion)) return
    if (device.online && (!old?.online || old.sessionVersion !== device.sessionVersion || old.connectedSince !== device.connectedSince)) {
      clearLiveFrames(device.key)
    } else if (!device.online) {
      pendingLiveFrames.delete(device.key)
      store.samples[device.key] = []
      if (device.lastFrame) applyLiveFrame(device.key, device.lastFrame, false)
    }
  } else applyPlc(device)
  if (idx >= 0) store.devices[idx] = device
  else store.devices.push(device)
}

export function applyInitDevices(list) {
  pendingLiveFrames.clear()
  store.liveFrames = {}
  store.samples = {}
  plcReceived.clear()
  store.devices = []
  if (Array.isArray(list)) for (const device of list) upsertDevice(device)
}

export function removeDevice(deviceKey, keepBinding = false) {
  if (!deviceKey) return
  plcReceived.delete(deviceKey)
  store.devices = store.devices.filter(d => String(d.key).toLowerCase() !== String(deviceKey).toLowerCase())
  if (!keepBinding) store.bindings = store.bindings.filter(b => String(b.key).toLowerCase() !== String(deviceKey).toLowerCase())
  clearLiveFrames(deviceKey)
}

const pendingLiveFrames = new Map()
let liveFlushTimer = null
const LIVE_FRAME_FLUSH_MS = 80

// 清理仅存在于本页的实时快照，服务端历史由采集服务管理。
export function resetLiveMonitor() {
  clearTimeout(liveFlushTimer)
  liveFlushTimer = null
  pendingLiveFrames.clear()
  plcReceived.clear()
  store.liveFrames = {}
  store.samples = {}
  store.devices = []
  store.bindings = []
  store.status = null
  store.wsConnected = false
}

function applyLiveFrame(deviceKey, frame, live = true) {
  const list = store.liveFrames[deviceKey] || (store.liveFrames[deviceKey] = [])
  if (frame.id && list.some(f => f.id === frame.id)) return
  if (!frame.id && list.some(f => f.timestamp === frame.timestamp && f.rawHex === frame.rawHex)) return
  // 帧对象很大（fields/bits），无需深层响应式，避免 Vue 代理读取开销
  list.unshift(markRaw(frame))
  // 设备监控的「实时报文」可以选择最多显示 200 条，这里留足缓冲
  if (list.length > 600) list.length = 600
  if (!live) return
  // 旧帧仍可复制，但同一模板新报文缺字段或校验失败时，不再向前回找旧读数。
  const samples = (store.samples[deviceKey] || []).filter(f => f.templateId !== frame.templateId || f.direction !== frame.direction)
  if (frame.crcStatus !== 'fail' && !frame.errors?.length) samples.unshift(markRaw({ ...frame, receivedAt: Date.now() }))
  store.samples[deviceKey] = samples
}

// 与只读车辆反馈一致，以浏览器收帧时间判断 3 秒有效期，不依赖采集机和浏览器校时。
export function expireTcpSamples(force = false, now = Date.now()) {
  if (force) pendingLiveFrames.clear()
  for (const d of store.devices) {
    if (d.plc || !d.online) continue
    if (force) {
      d.connected = d.online = false
      d.linkLost = true
    }
    const samples = store.samples[d.key] || []
    const fresh = force ? [] : samples.filter(f => now - f.receivedAt < 3000)
    if (fresh.length !== samples.length) store.samples[d.key] = fresh
  }
}

function flushLiveFrames() {
  liveFlushTimer = null
  const entries = [...pendingLiveFrames.entries()]
  pendingLiveFrames.clear()
  for (const [key, frames] of entries) {
    for (const frame of frames) applyLiveFrame(key, frame)
  }
}

// 合并同一时刻连续到达的多帧（如 TX+RX 成对上报），避免界面在中间帧上闪现一次
export function pushLiveFrame(deviceKey, frame, sessionVersion) {
  if (!deviceKey || !frame) return
  const current = store.devices.find(d => d.key === deviceKey)
  if (sessionVersion && sessionVersion !== current?.sessionVersion) return
  if (current && (!current.online || frame.timestamp < current.connectedSince)) return
  const arr = pendingLiveFrames.get(deviceKey)
  if (arr) arr.push(frame)
  else pendingLiveFrames.set(deviceKey, [frame])
  if (!liveFlushTimer) liveFlushTimer = setTimeout(flushLiveFrames, LIVE_FRAME_FLUSH_MS)
}

export function clearLiveFrames(deviceKey) {
  if (!deviceKey) return
  pendingLiveFrames.delete(deviceKey)
  store.liveFrames[deviceKey] = []
  store.samples[deviceKey] = []
}

export function setBindings(list) {
  store.bindings = Array.isArray(list) ? list : []
}

const emptyAssistantStatus = { status: 'disconnected', connected: false, autoReconnect: true, recordToFile: false }

export function assistantSessionById(sessionId) {
  return store.assistantSessions.find(s => s.sessionId === sessionId)
}

export function ensureAssistantSession(sessionId) {
  let session = assistantSessionById(sessionId)
  if (!session) {
    session = { sessionId, status: { ...emptyAssistantStatus, sessionId }, logs: [] }
    store.assistantSessions.push(session)
  }
  return session
}

export function applyAssistantSessionsState(state) {
  const list = Array.isArray(state?.sessions) ? state.sessions : []
  store.assistantMaxSessions = Number(state?.maxSessions) || 4
  store.assistantSessions = list.map(s => ({
    sessionId: s.sessionId,
    status: s.status || { ...emptyAssistantStatus, sessionId: s.sessionId },
    logs: Array.isArray(s.logs) ? s.logs.slice(-300) : []
  }))
  if (!assistantSessionById(store.assistantActiveSessionId)) {
    store.assistantActiveSessionId = store.assistantSessions[0]?.sessionId || ''
  }
}

export function addAssistantSession(session) {
  if (!session?.sessionId) return
  const existing = assistantSessionById(session.sessionId)
  if (existing) {
    existing.status = session.status || existing.status
    existing.logs = Array.isArray(session.logs) ? session.logs.slice(-300) : existing.logs
  } else {
    store.assistantSessions.push({
      sessionId: session.sessionId,
      status: session.status || { ...emptyAssistantStatus, sessionId: session.sessionId },
      logs: Array.isArray(session.logs) ? session.logs.slice(-300) : []
    })
  }
}

export function removeAssistantSession(sessionId) {
  store.assistantSessions = store.assistantSessions.filter(s => s.sessionId !== sessionId)
  if (store.assistantActiveSessionId === sessionId) {
    store.assistantActiveSessionId = store.assistantSessions[0]?.sessionId || ''
  }
}

export function setAssistantStatus(sessionId, status) {
  if (!sessionId || !status) return
  ensureAssistantSession(sessionId).status = status
}

export function pushAssistantLog(sessionId, entry) {
  if (!sessionId || !entry) return
  const session = ensureAssistantSession(sessionId)
  if (entry.id && session.logs.some(l => l.id === entry.id)) return
  session.logs.push(entry)
  if (session.logs.length > 300) session.logs.splice(0, session.logs.length - 300)
}

export function clearAssistantLogs(sessionId) {
  if (!sessionId) return
  ensureAssistantSession(sessionId).logs = []
}
