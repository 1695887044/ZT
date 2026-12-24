import { Vector3 } from 'three'

const h = 28
function* positions({ x, y, w, vertical, radius }, width, height) {
  const gap = Math.max(46, radius + 22)
  const left = Math.max(8, Math.min(x - w / 2, width - w - 8))
  // 轨道在视口里接近竖直时，把编号放到两侧，避免把下一张卡盖住。
  if (vertical) {
    for (const sign of [1, -1]) {
      const lineX = x + sign * gap
      yield { left: sign > 0 ? lineX : lineX - w, t: y - h / 2, lineX, lineY: y }
    }
  }
  for (let distance = gap; distance < height; distance += h + 7) {
    yield { left, t: y - distance - h, lineX: left + w / 2, lineY: y - distance }
    yield { left, t: y + distance, lineX: left + w / 2, lineY: y + distance }
  }
}

// 在屏幕坐标排版，不随轨道的缩放改变文字大小。仅在排不下时优先保留选中的编号。
export function layoutRfidLabels(targets, camera, width, height, top, bottom, ends = []) {
  const visible = []
  const point = new Vector3()
  const pixelX = x => Math.round((x + 1) * width / 2)
  const pixelY = y => Math.round((1 - y) * height / 2)
  for (const { key, mesh, id, active, selected } of targets) {
    point.setFromMatrixPosition(mesh.matrixWorld).project(camera)
    if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue
    const x = pixelX(point.x), y = pixelY(point.y)
    const size = mesh.userData.labelSize ?? mesh.geometry.parameters
    point.set(size.width / 2, 0, 0).applyMatrix4(mesh.matrixWorld).project(camera)
    const vertical = Math.abs(pixelY(point.y) - y) > Math.abs(pixelX(point.x) - x) * 0.75
    point.set(0, size.height / 2, 0).applyMatrix4(mesh.matrixWorld).project(camera)
    const radius = Math.min(Math.round(Math.hypot(pixelX(point.x) - x, pixelY(point.y) - y)), height / 4)
    const textWidth = Array.from(id).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 15 : 9), 20)
    const w = Math.min(Math.max(74, textWidth), width - 16, 340)
    visible.push({ key, id, x, y, w, selected, active, vertical, radius })
  }
  function arrange() {
    const labels = []
    const obstacles = ends.map(p => ({ left: p.x - 56, t: p.y + (width <= 780 ? 32 : 52), w: 112, height: 16 }))
    for (const card of visible) {
      const { x, y, w, radius } = card
      for (const pos of positions(card, width, height)) {
        const { left, t, lineX, lineY } = pos
        if (left < 8 || left + w > width - 8 || t < top || t + h > height - bottom) continue
        if (obstacles.some(r => r.left < left + w + 5 && r.left + r.w + 5 > left && r.t < t + h + 5 && r.t + r.height + 5 > t)) continue
        if (visible.some(p => p.x > left - 8 && p.x < left + w + 8 && p.y > t - 8 && p.y < t + h + 8)) continue
        // 看近景时引线停在卡边，露出印在卡面上的完整编号。
        const ratio = radius > 14 ? radius / Math.hypot(lineX - x, lineY - y) : 0
        labels.push({ ...card, ...pos, x: x + (lineX - x) * ratio, y: y + (lineY - y) * ratio })
        obstacles.push({ left, t, w, height: h })
        break
      }
    }
    return { labels, hidden: visible.length - labels.length }
  }
  visible.sort((a, b) => a.x - b.x || a.y - b.y)
  const result = arrange()
  if (!result.hidden || !visible.some(card => card.selected)) return result
  const priority = a => a.active ? 2 : a.selected ? 1 : 0
  visible.sort((a, b) => priority(b) - priority(a))
  return arrange()
}
