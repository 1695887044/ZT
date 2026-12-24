// 车体自带的负载安装板。方向取车体局部坐标，工作面以板和面两个 ID 寻址。
import { SIDE_RGV } from './sideRgvDimensions.js'

const face = (id, label, normal, anchor, payloadIds) => Object.freeze({
  id, label, normal, anchor, capacity: 1, payloadIds: Object.freeze(payloadIds)
})
const plate = (id, label, widthMm, lengthMm, ...faces) => Object.freeze({
  id, label, widthMm, lengthMm, faces: Object.freeze(faces)
})
const deck = (w, l, ids) => [plate('deck', '顶板', w, l, face('top', '上表面', '+Y', 'payloadMount', ids))]
export const SIDE_ID = 'rgv-side-mounted'
export const LIFT_BOARD = Object.freeze({ plateWidth: 228, plateLength: 450, plateThickness: 22 })
export const SINGLE_BOARD = Object.freeze({ widthMm: 180, lengthMm: 230.4 })
const types = {
  'rgv-dual': deck(216, 460.8, ['pallet', 'three_axis', 'lift_dual_belt', 'xyz-stage']),
  'rgv-single-head': deck(SINGLE_BOARD.widthMm, SINGLE_BOARD.lengthMm, []),
  'rgv-pin-rack': deck(SINGLE_BOARD.widthMm, SINGLE_BOARD.lengthMm, ['xyz-stage']),
  'rgv-suspended': [plate('hoist', '升降板', LIFT_BOARD.plateWidth, LIFT_BOARD.plateLength,
    face('bottom', '下表面', '-Y', 'hoist-bottom', []))],
  [SIDE_ID]: ['a', 'b'].map((id, i) => plate('side-' + id, (i ? 'B' : 'A') + ' 侧板',
    SIDE_RGV.plateWidth, SIDE_RGV.plateHeight, face('outer', '外侧面', i ? '-X' : '+X', 'side-mount', ['side-lift'])))
}
export function mountingPlates(modelId) {
  if (!Object.hasOwn(types, modelId)) throw Error('未声明车型安装板')
  return types[modelId].slice()
}
export function mountFaces(modelId) {
  return mountingPlates(modelId).flatMap(p => p.faces.map(f => Object.freeze({
    modelId, plateId: p.id, faceId: f.id, label: p.label + ' · ' + f.label, normal: f.normal,
    widthMm: p.widthMm, lengthMm: p.lengthMm, anchor: f.anchor, capacity: f.capacity, payloadIds: f.payloadIds
  })))
}
export function resolveFace({ modelId, plateId, faceId } = {}) {
  const spec = mountFaces(modelId).find(f => f.plateId === plateId && f.faceId === faceId)
  if (!spec) throw Error('安装板或安装面未声明')
  return spec
}
// v1 顶装插件仍可在支持外接插件的顶板上人工选择。它们不会进入工程自动选型。
export function acceptsPayload(spec, id, anchor) {
  if (anchor !== spec.anchor || typeof id !== 'string') return false
  if (spec.payloadIds.includes(id)) return true
  return anchor === 'payloadMount' && ['rgv-dual', 'rgv-pin-rack'].includes(spec.modelId) &&
    !['side-lift', 'pallet', 'three_axis', 'lift_dual_belt', 'none'].includes(id) && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id)
}

// 车模提供每块板的实体和安装面节点。先校验新实例，失败时不卸旧件。
export function createMounts(modelId, nodes, changed = () => {}) {
  const faces = mountFaces(modelId)
  const slots = faces.map(spec => {
    const { plate, node } = nodes(spec)
    if (!plate?.parent?.parent || node?.parent !== plate.parent || node === plate) throw Error('缺少安装板或安装面节点')
    if (plate.parent.userData.plateId && plate.parent.userData.plateId !== spec.plateId) throw Error('不同安装板不能共用同一实体')
    plate.parent.userData.plateId = spec.plateId
    plate.userData.plateId = spec.plateId
    node.userData.mountFace = spec
    return { spec, plate, board: plate.parent, node, current: null }
  })
  if (new Set(slots.map(s => s.node)).size !== slots.length) throw Error('安装面节点重复')
  function slot(address) {
    const match = address === undefined && slots.length === 1 ? slots[0] : slots.find(({ spec }) =>
      address?.plateId === spec.plateId && address.faceId === spec.faceId && (!address.modelId || address.modelId === modelId))
    if (!match || !match.board.parent || match.plate.parent !== match.board || match.node.parent !== match.board) throw Error('请选择有效的安装板和安装面')
    return match
  }
  function replace(address, next, dispose = true) {
    const s = slot(address), old = s.current
    if (old === next) return old
    if (next) {
      const id = next.type ?? next.def?.id
      const anchor = next.def?.anchor ?? 'payloadMount'
      // 保留旧版顶板模型直接挂入未命名 Three.Group 的调用方式。
      if (!next.group?.isGroup || next.group.parent || anchor !== s.spec.anchor ||
          (next.def?.id && next.def.id !== id) ||
          (id != null && !s.spec.payloadIds.includes(id) && !next.mountFace) ||
          (id == null ? s.spec.anchor !== 'payloadMount' : !acceptsPayload(s.spec, id, anchor)) ||
          (next.mountFace && slot(next.mountFace) !== s)) throw Error('负载与安装面不匹配或已挂载')
    }
    if (old) s.node.remove(old.group)
    if (next) s.node.add(next.group)
    s.current = next
    changed(next, s.spec)
    if (dispose) old?.dispose?.()
    return old
  }
  return {
    mountFaces: Object.freeze(faces),
    getPayload: address => slot(address).current,
    mountPayload(next, { face, dispose = true } = {}) { replace(face, next ?? null, dispose); return next ?? null },
    unmountPayload({ face, dispose = true } = {}) { return replace(face, null, dispose) },
    clearPayloads() {
      for (const s of slots) {
        if (!s.current) continue
        const previous = s.current
        s.current = null
        previous.group.removeFromParent()
        previous.dispose?.()
      }
    }
  }
}
