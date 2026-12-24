import { computed, ref, shallowRef, watch } from 'vue'
import { get, post, setExpectedRun } from '../api.js'

// 工程选择只属于当前标签页。后台选择以服务返回值为准，永不从浏览器恢复采集任务。
const key = 'rgv.editingProject'
function initial() {
  try {
    const [page, params] = location.hash.split('?')
    const query = /^#\/?plc$/.test(page) ? null : new URLSearchParams(params).get('project')
    if (query === 'legacy' || /^[a-f0-9]{32}$/.test(query)) sessionStorage.setItem(key, query)
    const value = sessionStorage.getItem(key)
    return value === 'legacy' || /^[a-f0-9]{32}$/.test(value) ? value : ''
  } catch { return '' }
}
export const selectedProject = ref(initial())
// 页面级项目作用域（如「查看后台采集项目的通讯配置」）：不改标签页的全局编辑项目。
export const scopedProjectId = ref('')
export const editingId = computed(() => selectedProject.value || 'legacy')
export const directory = shallowRef([])
export const running = shallowRef(null)
watch(running, status => setExpectedRun(status?.run), { flush: 'sync' })
export const collectionError = ref('')
export const pageProjectId = computed(() => scopedProjectId.value || editingId.value)
export const pageProjectName = computed(() => pageProjectId.value === 'legacy' ? '原有配置' :
  directory.value.find(p => p.id === pageProjectId.value)?.name || '项目待刷新')
export const collectionProjectId = computed(() => running.value?.projectId || 'legacy')
export const isPageRunning = computed(() => !!running.value && running.value.projectId === pageProjectId.value)
export const editingName = computed(() => editingId.value === 'legacy' ? '原有配置' :
  directory.value.find(p => p.id === editingId.value)?.name || '项目待刷新')
export const isRunning = computed(() => !!running.value && running.value.projectId === editingId.value)
export const switching = ref(false)
const guards = new Set()
export function guardSelection(guard) {
  guards.add(guard)
  return () => guards.delete(guard)
}
export function selectProject(id) {
  if (id === editingId.value) return true
  if (switching.value || [...guards].some(guard => !guard(id))) return false
  selectedProject.value = id
  return true
}
watch(selectedProject, id => {
  try { sessionStorage.setItem(key, id || 'legacy') } catch { }
  if (id && id !== 'legacy' && !directory.value.some(p => p.id === id)) refreshDirectory()
}, { flush: 'sync' })
export function projectUrl(path, id = editingId.value) {
  return path + (path.includes('?') ? '&' : '?') + 'project=' + encodeURIComponent(id)
}
let listing = 0, sequence = 0
export async function refreshDirectory() {
  const ticket = ++listing
  try {
    const data = await get('/api/twin/projects')
    if (ticket === listing && Array.isArray(data)) directory.value = data
  } catch { /* 离线时保留上次列表和选择，禁止自动写入其他项目 */ }
}
export async function refreshCollection() {
  if (switching.value) return
  const ticket = ++sequence
  try {
    const status = await get('/api/collection')
    if (ticket !== sequence) return
    if (!running.value && !selectedProject.value && status.projectId !== 'legacy') selectProject(status.projectId)
    running.value = status
    collectionError.value = ''
  } catch (e) {
    if (ticket === sequence) collectionError.value = '采集状态不可用'
  }
}
export async function activate(projectId, version, expectedRun) {
  if (switching.value || !projectId || projectId !== pageProjectId.value || expectedRun !== running.value?.run)
    throw Error('项目或后台任务已变化，请重新确认。')
  switching.value = true
  sequence++
  try {
    running.value = await post('/api/collection/activate', { projectId, version, expectedRun })
    collectionError.value = ''
  } finally { switching.value = false }
}
