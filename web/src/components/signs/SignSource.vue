<template>
  <section class="source-picker">
    <label>数据源
      <select aria-label="数据源" :value="binding ? 'plc' : 'simulation'" @change="switchSource($event.target.value)">
        <option value="simulation">仿真字段</option>
        <option value="plc" :disabled="!board">PLC 变量</option>
      </select>
    </label>
    <template v-if="!binding">
      <label>仿真字段<select aria-label="仿真字段" :value="Object.hasOwn(options,source) ? source : ''" @change="source = $event.target.value">
        <option v-for="(label,key) in options" :key="key" :value="key">{{ label }}</option>
        <option value="">预留字段标识</option>
      </select></label>
      <label v-if="!Object.hasOwn(options,source)">标识（仅保存）<input v-model="source" maxlength="100" type="text" placeholder="如 battery"></label>
    </template>
    <template v-else>
      <div class="source-tools">
        <a :href="scoped('#/plc')" target="_blank" rel="noopener" title="在新标签页打开通讯配置">通讯配置 ↗</a>
        <button type="button" :disabled="loading" @click="load">{{ loading ? '读取中…' : '刷新点表' }}</button>
      </div>
      <p v-if="failure" class="warn" role="alert">无法读取点表。请检查采集服务，或手动填写已保存的绑定。</p>
      <p v-else-if="!loading && !sources.length" class="warn">暂无设备。请先在通讯配置中保存设备和变量，再刷新点表。</p>
      <template v-if="sources.length">
        <label>通讯设备<select aria-label="通讯设备" :value="binding.deviceId" @change="selectDevice($event.target.value)">
          <option disabled value="">选择设备</option>
          <option v-if="binding.deviceId && !device" :value="binding.deviceId">未找到 · {{ binding.deviceId }}</option>
          <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.name ? s.name + ' · ' : '' }}{{ s.id }}{{ s.enabled ? '' : '（停用）' }}</option>
        </select></label>
        <input v-if="device?.variables.length > 8" type="search" v-model="filter" placeholder="搜索名称或地址" aria-label="筛选变量">
        <label>变量<select aria-label="PLC 变量" :value="binding.variable" :disabled="!device" @change="selectVariable($event.target.value)">
          <option disabled value="">{{ device && !filtered.length ? '没有匹配的变量' : '选择变量' }}</option>
          <option v-if="binding.variable && !point" :value="binding.variable">未找到 · {{ binding.variable }}</option>
          <option v-for="p in filtered" :key="p.name" :value="p.name">{{ p.name }} · {{ p.address }} · {{ p.type }}</option>
        </select></label>
        <p v-if="device && !device.enabled" class="warn">采集已停用，可先保存绑定。</p>
      </template>
      <template v-else-if="!loading">
        <label>设备 ID<input aria-label="设备 ID" maxlength="256" :value="binding.deviceId" @input="selectDevice($event.target.value.trim())"></label>
        <label>变量名<input aria-label="变量名" maxlength="256" :value="binding.variable" @input="selectVariable($event.target.value.trim())"></label>
      </template>
      <label v-if="binding.bit != null || Object.keys(bits).length">读取内容
        <select aria-label="读取内容" :value="binding.bit ?? ''" @change="selectBit($event.target.value)">
          <option value="">完整变量值</option>
          <option v-if="binding.bit != null && !Object.hasOwn(bits,binding.bit)" :value="binding.bit">位 {{ binding.bit }} · 未匹配</option>
          <option v-for="(label, bit) in bits" :key="bit" :value="bit">位 {{ bit }} · {{ label }}</option>
        </select>
      </label>
      <div v-if="binding.variable" class="reading" :class="{ warn: reading.status }" :title="reading.updatedAt ? fmtTime(reading.updatedAt) : ''">
        <template v-if="reading.status">{{ reading.status }} · —</template>
        <template v-else><span>实时值</span><b>{{ formatPlcValue(reading.value) }} {{ reading.unit }}</b><span>{{ fmtTimeShort(reading.updatedAt) }}</span></template>
      </div>
      <p v-if="!link">此牌尚未绑定，显示「—」。</p>
      <button v-else class="unbind" type="button" @click="setBinding(board, item.id, null)">清除此牌绑定</button>
    </template>
    <p v-if="!board">先添加信息牌，再绑定设备变量。</p>
  </section>
</template>
<script setup>
import { editingId, projectUrl } from '../../platform/projects.js'
const editorProject = editingId.value
const scoped = path => projectUrl(path, editorProject)

import { computed, ref, watch } from 'vue'
import { fmtTime, fmtTimeShort } from '../../api.js'
import { formatPlcValue } from '../../store.js'
import { SOURCES } from './signModel.js'
import { useSignPlc } from './signPlc.js'
import { assignPoint, bindingOf, setBinding, pointFormat } from './signBindings.js'

const props = defineProps({ fields:Object, item: { type: Object, required: true }, board: Object, doc: Object, catalog: Object })
const options = computed(()=>({...SOURCES,...props.fields}))
const link = computed(() => bindingOf(props.board, props.item))
const binding = computed(() => link.value ? link.value.plc : props.item.slot && props.board ? { deviceId: '', variable: '' } : null)
const source = computed({
  get: () => link.value?.source ?? props.item.source,
  set: value => {
    if (props.board) setBinding(props.board, props.item.id, { source: value })
    else props.item.source = value
  }
})
const { sources, loading, failure, load } = props.catalog
const filter = ref('')
const device = computed(() => sources.value.find(s => s.id === binding.value?.deviceId))
const point = computed(() => device.value?.variables.find(p => p.name === binding.value.variable))
const bits = computed(() => point.value?.bits || {})
const filtered = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  return (device.value?.variables || []).filter(p => !needle || p === point.value || (p.name + ' ' + p.address).toLowerCase().includes(needle))
})
const read = useSignPlc(() => !!binding.value?.deviceId && !!binding.value.variable)
const reading = computed(() => read(binding.value))
watch(() => !!binding.value, enabled => { if (enabled && !sources.value.length) load() }, { immediate: true })
watch([() => props.item, () => props.board], () => { filter.value = '' })
function switchSource(mode) {
  const item = props.item
  if (mode === 'plc') {
    assignPoint(props.doc, props.board, item, { deviceId: '', variable: '' })
  } else {
    source.value = item.source
  }
}
function selectDevice(deviceId) {
  filter.value = ''
  if (!sources.value.length && link.value?.plc) {
    binding.value.deviceId = deviceId
    return
  }
  assignPoint(props.doc, props.board, props.item, { deviceId, variable: '' })
}
function selectVariable(variable) {
  if (!link.value) selectDevice('')
  binding.value.variable = variable
  selectBit('')
  filter.value = ''
}
function selectBit(bit) {
  if (bit === '') delete binding.value.bit
  else binding.value.bit = Number(bit)
  if (props.item.type !== 'number') return
  Object.assign(link.value, pointFormat(point.value, binding.value.bit))
}
</script>
<style scoped>
.source-picker{display:grid;gap:8px;min-width:0;grid-template-columns:minmax(0,1fr);padding:11px;border:1px solid var(--line);border-radius:9px;background:var(--bg-subtle);font-size:12px}
.source-picker label{display:grid;gap:4px;color:var(--muted);min-width:0;line-height:1.45}
.source-picker select,.source-picker input{width:100%;min-width:0;border:1px solid var(--line-strong);background:var(--surface);color:var(--text);font:inherit;font-size:13px;padding:6px 7px;border-radius:6px;box-sizing:border-box;min-height:32px}
.source-picker p{margin:0;color:var(--muted);line-height:1.5}
.source-picker select{appearance:auto}
.unbind{padding:0;text-align:left;cursor:pointer;color:var(--accent-text);border:0;background:none;font:inherit}
.source-tools,.reading{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}
.source-tools :is(button,a){background:none;border:0;padding:0;cursor:pointer;color:var(--accent-text);font:inherit;text-decoration:none}
.source-tools :is(button,a):hover{text-decoration:underline}
.reading{color:var(--ok-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.source-picker .warn{color:var(--warn-text)}
</style>
