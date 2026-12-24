import { createDefaultMap } from '../src/components/track-models/trackRegistry.js'

// 左端已接通，上下轨的右端差 400 mm。下轨可保留一段已装好的右下弯轨。
export function openRailMap({ upper = 4800, lower = 5200, corner = true } = {}) {
  const ids = ['m1', 'm6', 'm9', 'm15', 'm16']
  if (corner) ids.push('m14')
  const items = createDefaultMap().filter(item => ids.includes(item.id))
  for (const item of items) {
    if (item.id === 'm14') item.x += lower - 4980
    if (!['m1', 'm6'].includes(item.id)) continue
    const length = item.id === 'm1' ? upper : lower
    item.params.length = length
    item.x = -800 + length / 2
  }
  items[0].markers = { rfid: [{ id: '0001', pathId: 'through', offset: 1200, side: 'left' }] }
  return items
}
