
import { projectUrl } from '../../platform/projects.js'
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { request } from '../../api.js'

// 单控件选点和整牌换设备在本次设计期间共用一份点表，切换控件不重复请求。
export function useSignCatalog() {
  const sources = shallowRef([]), loading = ref(false), failure = ref(false)
  const controller = new AbortController()
  onBeforeUnmount(() => controller.abort())
  async function load() {
    if (loading.value) return
    loading.value = true
    failure.value = false
    try {
      const { config } = await request(projectUrl('/api/plc/config'), { signal: controller.signal, cache: 'no-store' })
      sources.value = config.sources.map(({ id, name, variables, enabled }) => ({
        id, name, enabled: config.enabled && enabled, variables: variables || []
      }))
    } catch {
      sources.value = []
      failure.value = true
    } finally { loading.value = false }
  }
  return { sources, loading, failure, load }
}
