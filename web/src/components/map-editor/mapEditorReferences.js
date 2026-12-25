import { markerKey, signTargets } from '../signs/signModel.js'
import { stationKey } from '../signs/signRegistry.js'

// 只在本次拆分的原件与新件之间建立对应关系。不能用卡号在全图搜索，其他线路允许同号。
export function insertionReferences(original, pieces, signs, motion) {
  const moved = new Map()
  function record(from, to) {
    if (moved.has(from)) throw Error('拆分后无法唯一确定归属，请核对 ' + from)
    moved.set(from, to)
  }
  for (const piece of pieces) {
    if (piece.station) record(stationKey(original), stationKey(piece))
    for (const [kind, markers] of Object.entries(piece.markers || {})) {
      for (const marker of markers) record(markerKey(original, kind, marker), markerKey(piece, kind, marker))
    }
  }
  // 整段直轨被切轨取代时，不把原设备的属性或信号误接给另一种机构。
  const replacesHost = !pieces.some(piece => piece.moduleId === original.moduleId)
  const host = 'module:' + original.id
  const target = id => {
    if (replacesHost && id === host) throw Error('整段替换会使直轨 ' + original.id + ' 的信息牌或运行属性失效。请保留一段直轨或先解除关联。')
    return moved.get(id) ?? id
  }
  const boards = signs.boards.map(board => {
    const key = target(board.target)
    return key === board.target ? board : { ...board, target: key }
  })
  const nextSigns = { ...signs, boards }
  if (!motion) return { signs: nextSigns, motion }
  const bindings = {}
  for (const [key, binding] of Object.entries(motion.bindings)) {
    const [id, part, field] = JSON.parse(key)
    const nextId = target(id)
    const dest = nextId === id ? key : JSON.stringify([nextId, part, field])
    if (Object.hasOwn(bindings, dest)) throw Error('拆分后变量绑定冲突，请核对 ' + nextId)
    bindings[dest] = binding
  }
  const nextMotion = { ...motion, bindings }
  if (motion.properties) {
    const used = new Set()
    const instances = motion.properties.instances.map(item => {
      const id = target(item.id)
      const key = JSON.stringify([id, item.partId])
      if (used.has(key)) throw Error('拆分后实例属性冲突，请核对 ' + id)
      used.add(key)
      return id === item.id ? item : { ...item, id }
    })
    nextMotion.properties = { ...motion.properties, instances }
  }
  return { signs: nextSigns, motion: nextMotion }
}

export function removalImpact(items, ports, signs, motion) {
  const ids = new Set(items.map(item => item.id))
  const targets = signTargets(items, [])
  const keys = new Set(targets.map(t => t.key))
  const detached = ports?.entries.filter(e => ids.has(e.instance.id) && ports.links.has(e.key)).length
  const attachments = targets.filter(t => t.parent && t.kind).length
  const boards = signs.boards.filter(b => keys.has(b.target)).length
  const stations = items.filter(i => i.station).map(i => i.station.key)
  const taps = items.reduce((n, i) => n + (i.taps?.length || 0), 0)
  const bindings = Object.keys(motion?.bindings || {}).filter(k => keys.has(JSON.parse(k)[0])).length
  const properties = motion?.properties?.instances.filter(i => keys.has(i.id)).length
  return [detached && detached + ' 个已连接端口', stations.length && '工位 ' + stations.join('、'),
    attachments && attachments + ' 件附件', boards && boards + ' 块信息牌', taps && taps + ' 个 T 接驳口',
    bindings && bindings + ' 个变量绑定', properties && properties + ' 组实例属性'].filter(Boolean)
}

export function replacementImpact(payloads, motion) {
  // mounts 和 selected 可能为同一批安装面保留了两份兼容数据。
  const installed = payloads.mounts ? payloads.mounts.map(m => m.payloadId) : Object.values(payloads.selected || {})
  const loads = installed.filter(id => id && id !== 'none').length
  const points = payloads.mounts ? payloads.mounts.reduce((n, m) => n + Object.keys(m.bindings || {}).length, 0)
    : Object.keys(payloads.bindings || {}).length
  const bindings = Object.keys(motion?.bindings || {}).length
  const properties = motion?.properties?.instances.length
  return [loads && loads + ' 件负载', points && points + ' 组负载绑定', bindings && bindings + ' 个运行绑定',
    properties && properties + ' 组实例属性'].filter(Boolean)
}
