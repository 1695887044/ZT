import { buildPortIndex, getModule } from '../track-models/trackRegistry.js'

const EPS = 1e-6
const degrees = (radians) => ((radians * 180 / Math.PI) % 360 + 360) % 360

/** 修改名称或安装位姿；已连接组件刚性随动，保留全部旧端口配对。 */
export function updateMapModuleProperties(instances, instanceId, updates = {}) {
  const source = instances.find((instance) => instance.id === instanceId)
  const reject = (message) => ({ ok: false, changed: false, instances, message })
  if (!source || !getModule(source.moduleId)) return reject('选中模块已不存在，请重新选择。')
  const allowed = ['name', 'x', 'z', 'rotationDeg']
  if (Object.keys(updates).some((key) => !allowed.includes(key))) return reject('存在不支持的模块属性。')
  const values = {}
  if (Object.hasOwn(updates, 'name')) {
    if (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 60) {
      return reject('模块名称须为 1–60 个字符；未改动地图。')
    }
    values.name = updates.name.trim()
  }
  for (const key of ['x', 'z', 'rotationDeg']) {
    if (!Object.hasOwn(updates, key)) continue
    if (updates[key] === '' || updates[key] == null || !Number.isFinite(Number(updates[key]))) {
      return reject('位置和角度必须是有限数值；未改动地图。')
    }
    values[key] = Number(updates[key])
  }
  const before = buildPortIndex(instances)
  const connected = new Set([instanceId])
  let expanded = true
  while (expanded) {
    expanded = false
    for (const entry of before.entries) {
      if (!connected.has(entry.instance.id)) continue
      const peerKey = before.links.get(entry.key)
      const peer = peerKey && before.entries.find((candidate) => candidate.key === peerKey)
      if (peer && !connected.has(peer.instance.id)) {
        connected.add(peer.instance.id)
        expanded = true
      }
    }
  }
  const dx = (values.x ?? source.x) - source.x
  const dz = (values.z ?? source.z) - source.z
  const delta = Object.hasOwn(values, 'rotationDeg')
    ? (values.rotationDeg - degrees(source.rot || 0)) * Math.PI / 180
    : 0
  const moves = Math.abs(dx) > EPS || Math.abs(dz) > EPS || Math.abs(delta) > EPS
  const renames = Object.hasOwn(values, 'name') && values.name !== source.name
  if (!moves && !renames) return { ok: true, changed: false, instances, changedIds: [], message: '属性未变化。' }
  const cos = Math.cos(delta)
  const sin = Math.sin(delta)
  const changedIds = []
  const next = instances.map((instance) => {
    if (!(moves && connected.has(instance.id)) && !(renames && instance.id === instanceId)) return instance
    const updated = { ...instance }
    if (moves && connected.has(instance.id)) {
      const x = instance.x - source.x
      const z = instance.z - source.z
      updated.x = source.x + dx + x * cos + z * sin
      updated.z = source.z + dz - x * sin + z * cos
      updated.rot = (instance.rot || 0) + delta
    }
    if (renames && instance.id === instanceId) updated.name = values.name
    changedIds.push(instance.id)
    return updated
  })
  const after = buildPortIndex(next)
  if (after.links.size !== before.links.size || [...before.links].some(([key, peer]) => after.links.get(key) !== peer)) {
    return reject('此位置或角度会改变原有端口连接；已保留原地图，请先移开附近轨道。')
  }
  return {
    ok: true, changed: true, instances: next, changedIds,
    message: moves
      ? `已调整「${values.name ?? source.name}」的安装位姿；${connected.size > 1 ? `相连的 ${connected.size} 件模块整体随动，` : ''}原有端口连接保持。`
      : '已更新模块名称。'
  }
}
