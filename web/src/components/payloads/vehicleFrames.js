import { shallowReactive } from 'vue'

// 只缓存每个小车上行模板的最新一帧。方向以本项目的小车端为准，TX 为上行。
export function createVehicleFrames() {
  const cars = shallowReactive(new Map())
  const frames = shallowReactive(new Map())
  const key = (id, template) => JSON.stringify([id, template])
  function drop(id) {
    for (const [k, entry] of frames) if (entry.id === id) frames.delete(k)
  }
  function device(d) {
    if (!d?.key || d.key.startsWith('plc:')) return
    const old = cars.get(d.key)
    const status = d.identityConflict ? '设备身份冲突' : d.connected && d.online ? '' : '小车离线'
    if (old?.protocolId === d.protocolId && old?.status === status && old?.since === d.connectedSince) return
    drop(d.key)
    cars.set(d.key, { protocolId: d.protocolId, status, since: d.connectedSince })
  }
  function receive(id, frame) {
    const car = cars.get(id)
    if (!car || car.status || !frame?.templateId || frame.direction === 'RX' || (frame.deviceKey && frame.deviceKey !== id)) return
    const k = key(id, frame.templateId)
    const prev = frames.get(k)
    if (frame.timestamp < car.since || frame.timestamp < prev?.timestamp) return
    const invalid = !frame.timestamp || frame.errors?.length || frame.crcStatus === 'fail' || !Array.isArray(frame.fields)
    frames.set(k, { id, received: Date.now(), timestamp: frame.timestamp, fields: invalid ? null : frame.fields })
  }
  function expire(now) {
    for (const [k, f] of frames) {
      if (!f.stale && now - f.received >= 3000) frames.set(k, { id: f.id, timestamp: f.timestamp, stale: true })
    }
  }
  function read({ deviceId, protocolId, templateId, variable, bit, hex }, status) {
    const car = cars.get(deviceId)
    if (!car || car.status) return { status: car?.status || status || '未找到小车' }
    if (car.protocolId !== protocolId) return { status: '小车协议已更换' }
    const frame = frames.get(key(deviceId, templateId))
    if (!frame) return { status: '等待上行报文' }
    if (frame.stale) return { status: '报文已过期' }
    if (!frame.fields) return { status: '报文无效' }
    const matches = frame.fields.filter(f => f.name === variable)
    if (matches.length !== 1 || matches[0].missing) return { status: '字段缺失或重名' }
    const field = matches[0]
    const value = bit != null ? field.bits?.find(b => b.index === bit)?.value
      : hex && field.type === 'hex' ? field.main?.replace(/^0x/i, '') : field.num ?? field.main
    return value == null ? { status: '字段无效' } : { value, updatedAt: frame.timestamp }
  }
  return { device, receive, expire, read, remove(id) { cars.delete(id); drop(id) }, clear() { cars.clear(); frames.clear() } }
}
