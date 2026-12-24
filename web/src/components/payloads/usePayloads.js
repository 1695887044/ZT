import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { request } from '../../api.js'
import { usePayloadRead } from '../signs/signPlc.js'
import { getPayloadDef } from '../track-models/payloadRegistry.js'
import { makePayload } from '../../equipment/runtime.mjs'
import { createPluginInstance, describePlugin, fitsPlugin, loadPlugins } from './pluginHost.js'
import { makePacket, manualConfig } from './payloadData.js'

import { resolveFace, acceptsPayload } from '../track-models/vehicleMounts.js'
import { restoreVehicleMounts, saveMounts } from './mountSettings.js'

export function usePayloads({ scope, vehicleIds: ids, count, modelId, mount, design, bundled, reader, equipment, previewName, previewLoads = [] }) {
  const legacyKey = 'rgv.payloads.v1.' + scope
  const key = previewName ? 'rgv.payloads.v2.' + scope : legacyKey
  let saved
  const rows = shallowRef([]), choices = ref([]), bindings = ref([])
  const loading = ref(false), editing = ref(-1)
  const storageError = ref('')
  const installed = shallowRef(bundled ? [bundled] : []), errors = ref([]), failures = ref({})
  function restore(vehicles) {
    editing.value = -1
    failures.value = {}
    try {
      saved = design ? design.settings.value : JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(legacyKey))
      rows.value = restoreVehicleMounts(saved, vehicles)
      storageError.value = ''
    } catch (err) {
      storageError.value = '配置待复核，未自动装载。' + err.message
      saved = null
      rows.value = restoreVehicleMounts({ mounts: [] }, vehicles)
    }
    bindings.value = rows.value.map(r => r.bindings)
    choices.value = rows.value.map(r => r.payloadId)
  }
  // 更换线路、装配车型、撤销或打开其他方案后按车号重建挂点，不沿用旧行号。
  if (design) watch([design.vehicles, design.settings], ([vehicles]) => restore(vehicles), { immediate: true })
  else restore(ids.map(vehicleId => ({ vehicleId, modelId })))
  const vehicleIds = computed(() => rows.value.map(r => r.vehicleId))
  const faces = computed(() => rows.value.map(resolveFace))
  const authored = computed(() => (equipment?.value?.items ?? [])
    .filter(item => item.kind === 'load' && faces.value.some(face => face.modelId === item.model.host))
    .map(({ model }) => ({ ...describePlugin(makePayload(model)), host: model.host, name: model.name + ' · 设计器', file: '当前方案 · 顶板上表面' })))
  const definitions = computed(() => [...previewLoads, ...installed.value, ...authored.value.filter(d => !installed.value.some(p => p.id === d.id))])
  const pluginsFor = i => definitions.value.filter(d => fitsPlugin(faces.value[i], d))
  const find = (id, i) => (i == null ? definitions.value : pluginsFor(i)).find(d => d.id === id)
  function config(index, def) {
    const value = bindings.value[index]?.[def.id]
    if (['car', 'plc'].includes(value?.source?.kind)) return { source: value.source, fields: value.fields || {} }
    const manual = manualConfig(def.fields)
    for (const f of def.fields) {
      const input = value?.fields?.[f.key]
      if (input && Object.hasOwn(input, 'value')) manual.fields[f.key] = { value: input.value }
    }
    return manual
  }
  const slots = computed(() => rows.value.map((row, index) => computed(() => {
    if (index >= count()) return null
    const def = find(choices.value[index], index)
    return def ? { def, config: config(index, def) } : null
  })))
  const read = usePayloadRead(() => {
    const kinds = slots.value.map(s => s.value?.config.source.kind)
    return kinds.includes('car') ? 'car' : kinds.includes('plc') ? 'plc' : ''
  })
  const packets = computed(() => slots.value.map((slot, i) => computed(() => slot.value &&
    makePacket(vehicleIds.value[i], slot.value.def.fields, slot.value.config, reader?.(vehicleIds.value[i]) || read))))
  function status(i) {
    if (failures.value[i]) return failures.value[i]
    if (!slots.value[i].value && getPayloadDef(choices.value[i])) return ''
    const p = packets.value[i].value
    if (!p) return loading.value ? '读取中' : '插件未找到'
    if (!p.ready) {
      const missing = slots.value[i].value.def.fields.find(f => !f.optional && p.issues[f.key])
      return p.issues[missing?.key] || '等待读数'
    }
    return p.source === 'manual' ? '手动预览' : '实时只读'
  }
  function create(i) {
    const def = find(choices.value[i], i)
    delete failures.value[i]
    return def ? createPluginInstance(def, vehicleIds.value[i], faces.value[i], () => packets.value[i].value,
      message => { failures.value[i] = message }) : null
  }
  function apply(i, id, value) {
    const face = faces.value[i]
    const def = find(id, i) ?? getPayloadDef(id)
    if (!face || !def || (id !== 'none' && !acceptsPayload(face, id, def.anchor ?? 'payloadMount'))) {
      throw Error('所选负载与安装面不匹配')
    }
    const old = choices.value[i], previous = bindings.value[i][id]
    if (value) bindings.value[i][id] = value
    choices.value[i] = id
    delete failures.value[i]
    try { mount(i) } catch (err) {
      choices.value[i] = old
      if (previous) bindings.value[i][id] = previous
      else delete bindings.value[i][id]
      failures.value[i] = '装配失败，已保留原负载。' + err.message
      return false
    }
    try {
      const settings = saveMounts(rows.value.map((r, j) => ({ ...r, payloadId: choices.value[j], bindings: bindings.value[j] })), saved, !!design)
      if (design) {
        design.beforeApply?.()
        design.settings.value = settings
      }
      if (!design?.current.value) localStorage.setItem(key, JSON.stringify(settings))
      storageError.value = ''
    } catch { storageError.value = '浏览器未能保存，设置仅在本页有效' }
    return true
  }
  let controller
  async function refresh() {
    controller?.abort()
    controller = new AbortController()
    const { signal } = controller
    loading.value = true
    try {
      const entries = await request('/api/payload-plugins', { signal, cache: 'no-store' })
      if (signal.aborted) return
      const result = await loadPlugins(entries)
      if (signal.aborted) return
      const previous = choices.value.map(find)
      // 方案内可随时换型。保留已校验的目录，选择与实际装配仍按每个安装面实时筛选。
      const compatible = design ? result.definitions : result.definitions.filter(def => faces.value.some(f => fitsPlugin(f, def)))
      if (bundled && !compatible.some(d => d.id === bundled.id)) compatible.push(bundled)
      installed.value = compatible.map(def => {
        const old = installed.value.find(d => d.id === def.id)
        return old && old.version === def.version && old.file === def.file && old.hostIds?.join() === def.hostIds?.join() ? old : def
      })
      errors.value = result.errors.concat(authored.value.filter(d => compatible.some(p => p.id === d.id)).map(d => d.name + ' 与已安装插件同编号，使用已安装版本'))
      // 单件预览由面板监听插件和读数变化，线路演示沿用原有重建入口。
      if (!previewName) choices.value.forEach((id, i) => { if (i < count() && previous[i] !== find(id, i)) mount(i) })
    } catch {
      if (!signal.aborted) errors.value = ['无法读取插件目录，请检查采集服务版本和连接。']
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }
  watch(() => count() > 0, active => {
    if (active && !previewName) refresh()
    else { editing.value = -1; controller?.abort(); loading.value = false }
  }, { immediate: true })
  onBeforeUnmount(() => controller?.abort())
  return { choices, get faces() { return faces.value }, definitions, pluginsFor, find, get vehicleIds() { return vehicleIds.value },
    editing, config, apply, create, status, refresh, get packets() { return packets.value }, previewName,
    loading, errors, failures, storageError }
}
