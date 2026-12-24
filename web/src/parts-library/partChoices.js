import { listParts } from './catalog.js'
import { getTrackSymbol } from '../components/track-models/trackRegistry.js'

// 展示按符号合并，预览工厂和工程文件保留每个变量各自的稳定 ID。
export function partChoices(category = 'all') {
  const parts = listParts(category)
  return parts.flatMap(part => {
    const symbol = getTrackSymbol(part.moduleId)
    if (!symbol) return [part]
    const { family, variant } = symbol
    if (variant !== family.variants[0]) return []
    const variants = family.variants.map(v => ({ ...v, partId: parts.find(p => p.moduleId === v.moduleId).id }))
    return [{ ...part, name: family.uiKind, tagline: variants.map(v => v.label).join(' · '), familyId: family.id, variants }]
  })
}
