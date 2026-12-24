export function payloadSources(devices, protocols, plc) {
  const sources = []
  function point(p, bit, label) {
    const binding = { variable: p.name }
    if (bit != null) binding.bit = bit
    return { ...binding, label: bit != null ? p.name + ' · 位 ' + bit + ' ' + label : p.name + (p.unit ? ' (' + p.unit + ')' : '') }
  }
  for (const d of devices) {
    if (d.key.startsWith('plc:')) continue
    const profile = protocols.profiles.find(p => p.id === d.protocolId)
    for (const t of profile?.templates || []) {
      if (t.direction === 'RX' || !t.id) continue
      sources.push({
        source: { kind: 'car', deviceId: d.key, protocolId: profile.id, templateId: t.id },
        label: (d.name || d.key) + ' · ' + d.key + ' / ' + (t.name || t.id) + (d.online ? '' : '（离线）'),
        points: t.fields.flatMap(f => [point(f), ...(f.bitList || []).map(b => point(f, b.index, b.name))])
      })
    }
  }
  for (const p of plc?.sources || []) {
    sources.push({
      source: { kind: 'plc', deviceId: p.id },
      label: (p.name || 'PLC') + ' · ' + p.id + (plc.enabled && p.enabled ? '' : '（停用）'),
      points: (p.variables || []).flatMap(v => [point(v), ...Object.entries(v.bits || {}).map(([i, label]) => point(v, Number(i), label))])
    })
  }
  return sources
}

export function manualConfig(fields) {
  return { source: { kind: 'manual' }, fields: Object.fromEntries(fields.map(f => [f.key,
    { value: f.type === 'boolean' ? false : f.type === 'number' ? 0 : '' }])) }
}

export function matchFields(fields, device) {
  const bindings = {}
  for (const f of fields) {
    const matches = device.points.filter(p => p.bit == null && (p.variable === f.key || p.variable === f.label))
    if (matches.length === 1) bindings[f.key] = { variable: matches[0].variable }
  }
  return { source: device.source, fields: bindings }
}

function typedValue(type, value) {
  if (value == null) return null
  if (type === 'boolean') return [false, 0, '0'].includes(value) ? false : [true, 1, '1'].includes(value) ? true : null
  if (type === 'string') return String(value)
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) && (!Number.isInteger(n) || Number.isSafeInteger(n)) ? n : null
}

export function makePacket(vehicleId, fields, config, read) {
  const { source, fields: links } = config
  const manual = source.kind === 'manual'
  let ready = true, timestamp = null, online = false
  const data = {}, issues = {}
  for (const f of fields) {
    const link = links[f.key]
    const sample = manual ? link : link?.variable ? read({ ...source, variable: link.variable, bit: link.bit }) : null
    if (sample?.updatedAt) {
      timestamp = Math.max(timestamp || 0, sample.updatedAt)
      online = true
    }
    const value = typedValue(f.type, sample?.value)
    data[f.key] = value
    if (value == null) {
      issues[f.key] = sample?.status || (sample ? '类型不匹配' : '未绑定')
      if (!f.optional) ready = false
    }
  }
  return Object.freeze({ vehicleId, deviceId: source.deviceId || null, source: source.kind, online, ready, timestamp,
    data: Object.freeze(data), issues: Object.freeze(issues) })
}
