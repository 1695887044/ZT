import { request } from '../api.js'
import {
  store, upsertDevice, removeDevice, applyInitDevices, expirePlc, expireTcpSamples, pushLiveFrame, setBindings,
  applyAssistantSessionsState, addAssistantSession, removeAssistantSession, setAssistantStatus,
  pushAssistantLog, clearAssistantLogs, resetLiveMonitor
} from '../store.js'

function dispatch(msg) {
  if (msg.type === 'init') applyInitDevices(msg.devices)
  else if (msg.type === 'device') upsertDevice(msg.device)
  else if (msg.type === 'plc-removed') removeDevice(msg.deviceKey, true)
  else if (msg.type === 'device-removed') removeDevice(msg.deviceKey)
  else if (msg.type === 'frame') pushLiveFrame(msg.deviceKey, msg.frame, msg.sessionVersion)
  else if (msg.type === 'assistant-status') setAssistantStatus(msg.sessionId, msg.status)
  else if (msg.type === 'assistant-log') pushAssistantLog(msg.sessionId, msg.entry)
  else if (msg.type === 'assistant-clear') clearAssistantLogs(msg.sessionId)
  else if (msg.type === 'assistant-session-created') addAssistantSession(msg.session)
  else if (msg.type === 'assistant-session-removed') removeAssistantSession(msg.sessionId)
}

// 只管理本标签页的实时订阅。TCP 监听、历史帧与原始报文写入由采集服务独立维护。
export function startCollectorSession(projectId) {
  const controller = new AbortController()
  const { signal } = controller
  let ws, retry

  async function read(path, apply) {
    try {
      const value = await request(path, { signal })
      if (!signal.aborted) apply(value)
    } catch { /* 切换工作区或服务暂不可用 */ }
  }

  const refreshStatus = () => read('/api/status', value => { store.status = value })
  function connect() {
    if (signal.aborted) return
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    try {
      ws = new WebSocket(`${proto}://${location.host}/ws` + (projectId ? '?project=' + encodeURIComponent(projectId) : ''))
    } catch {
      retry = setTimeout(connect, 2000)
      return
    }
    ws.onopen = () => {
      store.wsConnected = true
      read('/api/assistant/state', applyAssistantSessionsState)
    }
    ws.onclose = () => {
      store.wsConnected = false
      expirePlc(true)
      expireTcpSamples(true)
      if (!signal.aborted) retry = setTimeout(connect, 2000)
    }
    ws.onerror = () => ws.close()
    ws.onmessage = event => {
      let msg
      try { msg = JSON.parse(event.data) } catch { return }
      if (msg?.type === 'init' && projectId && msg.projectId !== projectId) return ws.close()
      if (msg) dispatch(msg)
    }
  }

  refreshStatus()
  read('/api/devices/bindings', setBindings)
  read('/api/protocols', doc => {
    store.protocolNames = Object.fromEntries((doc.profiles || []).map(p => [p.id, p.name]))
  })
  connect()
  const statusTimer = setInterval(refreshStatus, 5000)
  const sampleTimer = setInterval(() => { expirePlc(); expireTcpSamples() }, 1000)

  return () => {
    controller.abort()
    clearInterval(statusTimer)
    clearInterval(sampleTimer)
    clearTimeout(retry)
    if (ws) {
      ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null
      ws.close()
    }
    resetLiveMonitor()
  }
}
