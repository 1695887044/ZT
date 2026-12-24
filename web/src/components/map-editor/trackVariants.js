import { buildPortIndex, getModule, getTrackSymbol, placeModuleAtPort, validateMapMarkers, variantRotationOffset } from '../track-models/trackRegistry.js'
import { trackPart } from '../signs/signRegistry.js'
import { bindingKey, motionFields } from '../../motion/registry.js'

// 绑定键包含具体型号。保持同一实例及其反馈变量，已有另一套绑定时不能覆盖。
function variantMotion(config, original, replacement) {
  if (!config) return config
  const id = 'module:' + original.id
  const before = trackPart(original), after = trackPart(replacement)
  const bindings = { ...config.bindings }
  for (const { key } of motionFields(before)) {
    const from = bindingKey({ id, partId: before }, key)
    const to = bindingKey({ id, partId: after }, key)
    if (Object.hasOwn(bindings, to)) return null
    if (!Object.hasOwn(bindings, from)) continue
    bindings[to] = bindings[from]
    delete bindings[from]
  }
  return { ...config, bindings }
}

/** 只修改选中实例，不移动相邻轨段，不允许以变体切换增删或调换端口配对。 */
export function changeTrackVariant(instances, instanceId, key, motion) {
  const reject = message => ({ ok: false, changed: false, instances, motion, message })
  const item = instances.find(m => m.id === instanceId)
  const symbol = item && getTrackSymbol(item.moduleId)
  const variant = symbol?.family.variants.find(v => v.key === key)
  if (!variant) return reject('该轨道没有这个符号变量。')
  const source = getModule(item.moduleId, item.plateId)
  const dest = getModule(variant.moduleId, item.plateId)
  if (!source || !dest) return reject('该符号变量不适配当前轨道板。')
  if (source === dest) return { ok: true, changed: false, instances, motion }

  const before = buildPortIndex(instances)
  const anchor = before.entries.find(p => p.instance === item && before.links.has(p.key))
  const replacement = { ...item, moduleId: dest.id }
  if (item.name === source.name) replacement.name = dest.name
  if (anchor) {
    // 以原切轨自身端面为准，保留反接、斜接和允许的接缝误差。
    const { dirX, dirZ } = anchor.dir
    const { x, y, z, rot } = placeModuleAtPort(dest.id, item.params, anchor.world, { dirX: -dirX, dirZ: -dirZ }, anchor.portId)
    Object.assign(replacement, { x, y, z, rot })
  } else {
    replacement.rot = (item.rot || 0) + variantRotationOffset(dest.id) - variantRotationOffset(source.id)
  }
  const markers = validateMapMarkers(replacement)
  if (markers.error) return reject(markers.error)
  const next = instances.map(m => m === item ? replacement : m)
  const after = buildPortIndex(next)
  for (const [port, peer] of before.links) {
    if (after.links.get(port) !== peer) return reject('切换会断开 ' + port + ' 与 ' + peer + ' 的连接，已保留原变量。')
  }
  if (after.links.size !== before.links.size) return reject('切换会占用其他空闲端口，已保留原变量。')
  const nextMotion = variantMotion(motion, item, replacement)
  if (motion && !nextMotion) return reject('另一变量已有运行属性绑定，切换会覆盖配置。')
  return { ok: true, changed: true, instances: next, motion: nextMotion,
    message: item.id + ' 已切换为' + symbol.family.uiKind + ' · ' + variant.label + '。' }
}
