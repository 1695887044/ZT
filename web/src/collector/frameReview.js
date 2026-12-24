// 历史模板可能由多套协议共用。已移除的采集协议不能自动替换成现用协议。
export function sourceProfile(source, profiles) {
  const candidates = profiles.filter(p => source.protocolId
    ? p.id === source.protocolId
    : source.templateId && p.templates?.some(t => t.id === source.templateId))
  return candidates.length === 1 ? candidates[0] : null
}

export function parseSummary(name, frames) {
  const matched = frames.filter(f => f.templateId).length
  const ok = frames.filter(f => f.crcStatus === 'ok').length
  const crc = frames.some(f => f.crcStatus) ? ' · CRC 通过 ' + ok + ' 帧' : ''
  return '协议「' + name + '」已匹配 ' + matched + ' 帧，未匹配 ' + (frames.length - matched) + ' 段' + crc
}

export function pendingQuery(filters, applied, failed) {
  return failed || Object.entries(filters).some(([k, v]) => applied[k] !== v)
}

// 删除范围固定为已查设备的全部历史。任一筛选未应用或请求未完成时都不提供目标。
export function clearTarget(applied, pending, busy) {
  if (busy || pending || !applied.deviceKey?.trim()) return ''
  return applied.deviceKey
}
