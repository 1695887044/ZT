import { collector } from '../collector/workspace.js'
import { twin } from '../twin/workspace.js'
import { settings } from './settings.js'

export const workspaces = [twin, collector, settings]
export const pages = workspaces.flatMap(workspace => workspace.groups.flatMap(group =>
  group.pages.map(page => ({ ...page, workspace, group }))
))
// 菜单排序可以变化，空地址与失效书签始终回到设备监控。
const defaultPage = pages.find(page => page.key === 'monitor')

// 保持既有书签有效，工作区从页面推导，避免网址与显示的菜单不一致。
export function resolveRoute(hash) {
  const [key, query] = hash.replace(/^#\/?/, '').split('?')
  const legacySingle = key === 'singleline'
  if (key === 'designs') return { page: pages.find(p => p.key === 'projects'), hash: '#/projects?tab=designs' }
  const page = pages.find(p => p.key === (legacySingle ? 'demo' : key)) || defaultPage
  const single = page.key === 'demo' && (legacySingle || new URLSearchParams(query).get('scene') === 'single')
  const params = new URLSearchParams(query)
  if (page.key === 'vehicles' && params.has('display')) {
    const display = new URLSearchParams()
    for (const k of ['display', 'scope', 'board', 'face']) if (params.has(k)) display.set(k, params.get(k))
    return { page, hash: '#/vehicles?' + display }
  }
  const queryProject = params.get('project')
  if (page.key === 'projects' && params.get('tab') === 'designs') return { page, hash: '#/projects?tab=designs' }
  if (['projects', 'plc'].includes(page.key) && (queryProject === 'legacy' || /^[a-f0-9]{32}$/.test(queryProject)))
    return { page, hash: '#/' + page.key + '?project=' + queryProject }
  if (page.key === 'demo' && params.get('scene') === 'factory') return { page, hash: '#/demo?scene=factory' }
  return { page, hash: single ? '#/demo?scene=single' : '#/' + page.key }
}

// 仅保存本标签页的入口。另一标签页可独立打开监控，不改变当前编辑页。
export function initialDestinations() {
  return Object.fromEntries(workspaces.map(w => [w.id, '#/' + (w.defaultPage || w.groups[0].pages[0].key)]))
}
