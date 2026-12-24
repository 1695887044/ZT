import { vehicleModels } from '../components/track-models/lineConfig.js'

const names = new Map(vehicleModels.map(part => [part.id, part.name]))
export const sourceKey = key => (key || '').toLowerCase()
export function sourceLabel(state) {
  const name = state.displayName && state.displayName !== state.deviceKey ? state.displayName + ' · ' : ''
  const model = state.reviewStatus === 'retired' ? '已停用' : names.get(state.modelId) || '车型待确认'
  return name + state.deviceKey + ' · ' + model + ' · ' + (state.online ? '在线' : '离线') +
    (state.identityConflict ? ' · 身份冲突' : '')
}
export function sourceNotice(partId, state) {
  if (!state) return '未找到现场设备，已保留来源，请核对项目与设备键。'
  const notes = []
  if (state.identityConflict) notes.push('设备身份冲突，请在采集区复核。')
  if (state.reviewStatus === 'retired') notes.push('设备已停用。')
  else if (!state.modelId) notes.push('现场车型待确认。')
  else if (state.modelId !== partId) notes.push('现场与工程车型不一致，请复核。工程车型保持不变。')
  if (state.quality === 'stale' && !state.identityConflict && state.reviewStatus !== 'retired')
    notes.push('等待有效上报，数据缺失或已过期。')
  return notes.join(' ')
}
export function sourceReadings(state) {
  if (!state?.online || state.identityConflict || state.reviewStatus === 'retired' || !['good', 'pending'].includes(state.quality)) return ''
  const values = [['状态', state.status], ['任务', state.taskStatus], ['当前 RFID', state.currentRfid],
    ['目标 RFID', state.targetRfid], ['速度', state.speed], ['方向', state.direction]]
  const text = values.filter(([,value]) => value != null && value !== '').map(([title,value]) => title + ' ' + value)
  if (state.warnings?.length) text.push('提示 ' + state.warnings.join('、'))
  if (state.errors?.length) text.push('故障 ' + state.errors.join('、'))
  return text.join(' · ')
}
