<template>
  <section class="swap">
    <button type="button" class="btn small" @click="toggle" :aria-expanded="open">按同名变量换设备 {{ open ? '▴' : '▾' }}</button>
    <template v-if="open">
      <label>沿用绑定<select v-model="fromId" aria-label="沿用绑定" @change="message = ''">
        <option v-for="b in candidates" :key="b.id" :value="b.id">{{ b.id === board.id ? '此牌' : names.get(b.target) }} · {{ b.id }}</option>
      </select></label>
      <label v-if="devices.length">目标通讯设备<select v-model="deviceId" aria-label="目标通讯设备" @change="message = ''">
        <option value="" disabled>选择设备</option>
        <option v-for="d in devices" :key="d.id" :value="d.id">{{ d.name ? d.name + ' · ' : '' }}{{ d.id }}{{ d.enabled ? '' : '（停用）' }}</option>
      </select></label>
      <p v-if="loading">正在读取点表…</p>
      <p v-else-if="!devices.length">无法加载设备列表，请检查通讯配置。<button type="button" class="retry" @click="load">重试</button></p>
      <template v-else>
        <p>仅更改此牌，按目标点表更新单位和小数位。请核对阈值和状态位含义。<button type="button" class="retry" @click="load">刷新点表</button></p>
        <div class="points">{{ points.join('、') }}</div>
        <button type="button" class="btn small primary" :disabled="!device || !points.length" @click="apply">套用到此牌</button>
      </template>
      <p v-if="message" role="status">{{ message }}</p>
    </template>
  </section>
</template>
<script setup>
import { computed, ref } from 'vue'
import { rebindDevice } from './signBindings.js'
const props = defineProps({ board: Object, candidates: Array, layout: Object, targets: Array, catalog: Object })
const open = ref(false), fromId = ref(''), deviceId = ref(''), message = ref('')
const { sources: devices, loading, load } = props.catalog
const device = computed(() => devices.value.find(d => d.id === deviceId.value))
const names = computed(() => new Map(props.targets.map(t => [t.key, t.caption || t.name || t.id])))
const from = computed(() => props.candidates.find(b => b.id === fromId.value))
const points = computed(() => (from.value?.bindings || []).filter(b => b.plc).map(b => b.plc.variable + (b.plc.bit == null ? '' : ' 位 ' + b.plc.bit)))
function toggle() {
  open.value = !open.value
  if (!open.value) return
  fromId.value = props.candidates.find(b => b.id === props.board.id)?.id || props.candidates[0].id
  deviceId.value = message.value = ''
  if (!devices.value.length) load()
}
function apply() {
  try {
    const count = rebindDevice(props.layout, from.value, props.board, device.value)
    message.value = '已更新 ' + count + ' 个控件，请应用配置。'
  } catch (e) { message.value = e.message }
}
</script>
<style scoped>
.swap{display:grid;gap:8px;grid-template-columns:minmax(0,1fr);font-size:12px}
.swap label{display:grid;gap:3px;color:var(--muted);grid-template-columns:minmax(0,1fr)}
.swap select{width:100%;font:inherit;padding:5px;appearance:auto;background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:6px}
p,.points{margin:0;line-height:1.5;overflow-wrap:anywhere;color:var(--muted)}
.points{color:var(--text);max-height:76px;overflow:auto}
.retry{font:inherit;color:var(--accent-text);border:0;background:none;cursor:pointer}
</style>
