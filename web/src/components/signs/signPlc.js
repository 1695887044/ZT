import { editingId, running, projectUrl } from '../../platform/projects.js'
import { ref, shallowReactive, watch } from 'vue'
import { createVehicleFrames } from '../payloads/vehicleFrames.js'

// 信息牌和背板共用只读连接。仅在背板需要时保留小车报文，不启动监控工作区的其他任务。
export function createSignPlcFeed(openSocket = () => {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return new WebSocket(scheme + '//' + location.host + projectUrl('/ws'))
}) {
  const listeners = new Set()
  let session = null
  const notify = key => { for (const fn of listeners) fn(key,session,read) }
  const devices = shallowReactive(new Map())
  const vehicles = createVehicleFrames()
  let vehicleUsers = 0
  const status = ref('等待连接')
  let users = 0, socket, reconnect, expiry

  function update(device) {
    if (vehicleUsers) vehicles.device(device)
    if (!device?.key?.startsWith('plc:') || !Array.isArray(device.plc?.variables)) return
    devices.set(device.key.slice(4), {
      received: Date.now(), connected: device.connected,
      points: new Map(device.plc.variables.map(v => [v.name, v]))
    })
  }
  function disconnected() {
    session = null
    notify(null)
    vehicles.clear()
    devices.clear()
    status.value = '连接中断，正在重连'
    reconnect = setTimeout(connect, 2000)
  }
  function connect() {
    try { socket = openSocket() } catch { disconnected(); return }
    const id = editingId.value
    const activeSocket = socket
    // 旧版独立信息牌允许从设备快照开始。收到任何初始化后，不再退回无项目模式。
    let legacy = id === 'legacy' && !running.value
    socket.onmessage = event => {
      if (id !== editingId.value || activeSocket !== socket) return
      let msg
      try { msg = JSON.parse(event.data) } catch { return }
      if (msg?.type === 'init') {
        legacy = false
        vehicles.clear()
        devices.clear()
        session = null
        if ((msg.projectId || 'legacy') !== id || (running.value &&
          (msg.projectId !== running.value.projectId || msg.runId !== running.value.run))) {
          status.value = '等待匹配当前采集任务'
          notify(null); return
        }
        session = { project: msg.projectId, run: msg.runId, offset: (msg.server?.wsTime || Date.now()) - Date.now() }
        for (const d of msg.devices || []) update(d)
        status.value = ''
      } else if (!session && (!legacy || running.value || listeners.size)) return
      else if (msg?.type === 'device') update(msg.device)
      else if (msg?.type === 'frame' && vehicleUsers) vehicles.receive(msg.deviceKey, msg.frame)
      else if (msg?.type === 'device-removed' && vehicleUsers) vehicles.remove(msg.deviceKey)
      else if (msg?.type === 'plc-removed' && msg.deviceKey?.startsWith('plc:')) devices.delete(msg.deviceKey.slice(4))
      else return
      notify(msg.type === 'init' ? null : msg.deviceKey || msg.device?.key)
    }
    socket.onclose = disconnected
    socket.onerror = () => socket.close()
  }
  function subscribe(withVehicles = false) {
    if (withVehicles) vehicleUsers++
    if (++users === 1) {
      connect()
      // 后端按采样周期判断单点质量。这里单独检测推送停滞，慢速采样和恒值也有心跳。
      expiry = setInterval(() => {
        const now = Date.now()
        if (vehicleUsers) vehicles.expire(now)
        for (const [id, d] of devices) {
          if (d.connected && now - d.received >= 3000) devices.set(id, { stale: true })
        }
      }, 500)
    }
    return () => {
      if (withVehicles && !--vehicleUsers) vehicles.clear()
      if (--users) return
      clearTimeout(reconnect)
      clearInterval(expiry)
      if (socket) {
        socket.onmessage = socket.onerror = socket.onclose = null
        socket.close()
        socket = null
      }
      session = null
      devices.clear()
      status.value = '等待连接'
    }
  }
  function read(binding) {
    const { deviceId, variable, bit } = binding
    if (!deviceId || !variable) return { status: '请选择设备和变量' }
    if (binding.kind === 'car') return vehicles.read(binding, status.value)
    const device = devices.get(deviceId)
    if (!device) return { status: status.value || '设备停用或未找到' }
    if (device.stale) return { status: '实时数据已过期' }
    if (!device.connected) return { status: '设备离线' }
    const point = device.points.get(variable)
    if (!point) return { status: '未找到变量' }
    if (point.quality !== 'Good' || point.value == null || !point.updatedAt) {
      return { status: point.quality === 'Uncertain' ? '数据质量可疑' : '读数无效' }
    }
    let value = point.value
    if (bit !== undefined) {
      if (!Object.hasOwn(point.bits || {}, bit) || !(typeof value === 'boolean' || /^-?[0-9]+$/.test(String(value)))) {
        return { status: '状态位不可用' }
      }
      value = Number((BigInt(value) >> BigInt(bit)) & 1n)
    }
    return { value, unit: bit === undefined ? point.unit || '' : '', updatedAt: point.updatedAt }
  }
  function observe(fn) {
    listeners.add(fn)
    const stop = subscribe(true)
    fn(null,session,read)
    return () => { listeners.delete(fn); stop() }
  }
  return { subscribe, read, observe }
}

// 设计预览、可见信息牌和启用自动弹出的报警控件共享连接。最后一位使用者退出时释放。
const feed = createSignPlcFeed()
export const observeMotion = listener => feed.observe(listener)
function subscribeToProject(enabled, cars = false) {
  watch([enabled, editingId, () => running.value?.projectId, () => running.value?.run], ([on, id, active], _, cleanup) => {
    if (on && (!active || active === id)) cleanup(feed.subscribe(cars && on === 'car'))
  }, { immediate: true, flush: 'sync' })
  return binding => running.value && running.value.projectId !== editingId.value
    ? { status: '本项目未接入采集' } : feed.read(binding)
}
export function useSignPlc(enabled) { return subscribeToProject(enabled) }
export function usePayloadRead(sourceKind) { return subscribeToProject(sourceKind, true) }
