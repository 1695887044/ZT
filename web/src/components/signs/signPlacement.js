import { clamp } from './signModel.js'

// 优先保留用户偏移。遇到遮挡，试放到障碍物四周，选择遮挡面积最小、离原位置最近的一处。
export function placeSign(ax, ay, w, h, board, layout, occupied, alarm = false) {
  const scale = Math.min(1, (w - 16) / layout.width, (h - 48) / layout.height)
  if (scale <= 0) return null
  const width = layout.width * scale, height = layout.height * scale
  const cap = board.mode === 'timed' || alarm ? 26 : 0
  const x0 = ax + board.x - width / 2, y0 = ay - board.y - height
  let best, bestArea = Infinity, bestDist = Infinity
  function test(tx, ty) {
    const x = clamp(tx, 8, w - width - 8), y = clamp(ty, cap + 8, h - height - 8)
    let area = 0
    for (const r of occupied) {
      const dx = Math.min(x + width, r.right + 8) - Math.max(x, r.left - 8)
      const dy = Math.min(y + height, r.bottom + 8) - Math.max(y - cap, r.top - 8)
      if (dx > 0 && dy > 0) area += dx * dy
    }
    const dist = (x - x0) ** 2 + (y - y0) ** 2
    if (area < bestArea || (area === bestArea && dist < bestDist)) {
      bestArea = area
      bestDist = dist
      best = { x, y, scale, left: x, right: x + width, top: y - cap, bottom: y + height }
    }
  }
  test(x0, y0)
  if (bestArea) {
    for (const x of [8, w - width - 8]) {
      for (const y of [cap + 8, h - height - 8]) test(x, y)
    }
    test(x0, ay + 30 + cap)
    for (const r of occupied) {
      test(x0, r.top - height - 9)
      test(x0, r.bottom + cap + 9)
      test(r.left - width - 9, y0)
      test(r.right + 9, y0)
      for (const x of [8, w - width - 8]) {
        test(x, r.top - height - 9)
        test(x, r.bottom + cap + 9)
      }
    }
  }
  return best
}
