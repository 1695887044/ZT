import { buildPortIndex, getModule, placeModuleAtPort, variantPlacementOptions } from '../track-models/trackRegistry.js'

export function oppositeTransferEntry(def, currentId) {
  const pair = def?.sidePairs?.find(ids => ids.includes(currentId))
  return pair?.find(id => id !== currentId)
}

/** 保持原接缝的实际位置和朝向。允许同一条线两端已接，禁止拆线或抢占别的端口。 */
export function flipTransferSide(instances, instanceId) {
  const reject = message => ({ ok: false, instances, message })
  const item = instances.find(m => m.id === instanceId)
  const def = item && getModule(item.moduleId, item.plateId)
  if (!def?.sidePairs) return reject('该轨道不支持横移换侧。')
  const before = buildPortIndex(instances)
  const connected = before.entries.filter(p => p.instance === item && before.links.has(p.key))
  if (!connected.length) return reject('请先把切轨接到轨道端口。')
  const anchor = connected[0]
  const entryId = oppositeTransferEntry(def, anchor.portId)
  if (!entryId) return reject('该接入端口不支持换侧。')
  // 使用切轨自身端面的反向切向，避免原有斜接或允许范围内的接缝误差被拉直。
  const { dirX, dirZ } = anchor.dir
  const { x, y, z, rot } = placeModuleAtPort(def.id, item.params, anchor.world, { dirX: -dirX, dirZ: -dirZ }, entryId)
  const next = instances.map(m => m === item ? { ...m, x, y, z, rot } : m)
  const after = buildPortIndex(next)
  const expected = new Map(before.links)
  // 双轨平移主干两端都已接入时，调头会互换这两个口，先移除再重建配对。
  for (const p of connected) expected.delete(p.key)
  for (const p of connected) {
    const key = instanceId + ':' + oppositeTransferEntry(def, p.portId)
    const peer = before.links.get(p.key)
    expected.set(key, peer)
    expected.set(peer, key)
  }
  if (after.links.size !== expected.size || [...expected].some(([key, peer]) => after.links.get(key) !== peer)) {
    return reject('换侧会断开原有连接或占用其他端口，请先检查另一侧的轨道。')
  }
  return { ok: true, instances: next, message: '已切换横移方向，原接缝位置不变。' }
}

/** 模块库的新放置参数：预览、端口接入和自由放置共用同一严格校验。 */
export function resolveEditorPlacement(def, draft = {}, { entryPortId = '', forceExtend = false } = {}) {
  const reject = (message) => ({ ok: false, params: null, options: null, message })
  if (!def) return reject('请选择要放置的轨道模块。')
  const params = {}
  for (const [key, spec] of Object.entries(def.params || {})) {
    const raw = Object.hasOwn(draft, key) ? draft[key] : spec.default
    if (raw === '' || raw == null || typeof raw === 'boolean' || !Number.isFinite(Number(raw))) {
      return reject(`${spec.label}必须是有限数值；未放置轨道。`)
    }
    const value = Number(raw)
    if (value < spec.min || value > spec.max) return reject(`${spec.label}须在 ${spec.min}–${spec.max} ${spec.unit || 'mm'} 内；未放置轨道。`)
    params[key] = value
  }
  if (def.id === 'translation' && params.opening > params.length - 20) {
    return reject('活动轨开口不得大于总长减 20 mm；请先减小开口或加长总长。')
  }
  const options = variantPlacementOptions(def, { forceExtend })
  if (entryPortId) {
    if (!def.ports(params).some((port) => port.id === entryPortId)) return reject('接入端口不存在，请重新选择。')
    options.entryPortId = entryPortId
  }
  return { ok: true, params, options, message: '' }
}
