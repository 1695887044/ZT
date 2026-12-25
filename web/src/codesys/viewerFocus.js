import { Raycaster, Vector3 } from 'three'

// 车辆、工位均为场景的直接子节点。选择只操作本地相机，不依赖是否配置信息牌。
export function createViewerFocus({ cars, stations, targets, controls, camera, canvas, state, invalidate }) {
  const items = new Map(), roots = new Map()
  function add(key, group, moving, label) {
    items.set(key, { key, group, moving, label })
    roots.set(group, key)
  }
  for (const car of cars.values()) add('vehicle:' + car.id, car.veh.group, true, car.id)
  for (const [key, group] of stations) {
    const t = targets.get(key)
    add(key, group, false, [t?.lineId, t?.name || t?.id || key, t?.lineId && t.station].filter(Boolean).join(' · '))
  }

  const anchor = new Vector3()
  let selected, needsZoom = false
  function update() {
    if (!selected) return false
    const { group, moving } = selected
    state.waiting = !group.visible
    if (state.waiting) { needsZoom = true; return false }
    anchor.copy(group.position)
    anchor.y += moving ? 0.4 : 0.25
    if (!needsZoom && controls.target.equals(anchor)) return false
    camera.position.sub(controls.target)
    if (needsZoom) {
      const distance = (moving ? 8 : 11) / Math.min(1, Math.max(0.4, camera.aspect))
      camera.position.setLength(distance)
      needsZoom = false
    }
    camera.position.add(anchor)
    controls.target.copy(anchor)
    return true
  }
  function select(key) {
    selected = items.get(key)
    state.key = selected?.key || ''
    state.waiting = false
    needsZoom = !!selected
    controls.zoomToCursor = !selected
    update()
    controls.update()
    invalidate()
  }
  const ray = new Raycaster()
  function pick(event) {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    ray.setFromCamera({ x: 2 * (event.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (event.clientY - rect.top) / rect.height }, camera)
    const visible = [...roots.keys()].filter(g => g.visible)
    for (const hit of ray.intersectObjects(visible, true)) {
      for (let node = hit.object; node && node.visible; node = node.parent) {
        if (roots.has(node)) {
          select(roots.get(node))
          return
        }
      }
    }
  }
  canvas.addEventListener('dblclick', pick)
  return {
    options: [...items.values()].map(({ key, label, moving }) => ({ key, label, moving })),
    select, update,
    dispose() { canvas.removeEventListener('dblclick', pick) }
  }
}
