<script setup>
import { computed, ref, watch } from 'vue'
import { HOIST_FIELDS, hoistSettings } from '../components/track-models/hoistSettings.js'
import { hoistTarget, readHoists } from '../twin/hoistProfiles.js'
import MotionDialog from '../motion/MotionDialog.vue'
import { current, hoists } from '../twin/editorSession.js'
import DesignBar from '../twin/DesignBar.vue'

const props = defineProps({ settings: { type: Object, required: true }, moving: Boolean })
const emit = defineEmits(['change'])
const standalone = window.location.protocol === 'file:'
const expanded = ref(false), selected = ref(''), newId = ref(''), message = ref('')
const saved = computed(() => hoists.value?.find(row => row.id === selected.value))
const binding = ref(false)
const draftSpeed = ref(null)
const changed = computed(() => saved.value && Object.keys(HOIST_FIELDS).some(k => saved.value[k] !== props.settings[k]))

function edit(key, input) {
  draftSpeed.value = null
  message.value = ''
  const patch = { [key]: input.valueAsNumber }
  if (key === 'travel' && patch.travel < props.settings.hoist) {
    patch.hoist = patch.travel
    message.value = '当前下放高度已随行程缩短到 ' + patch.travel + ' mm'
  }
  try {
    hoistSettings({ ...props.settings, ...patch })
    emit('change', patch)
  } catch (error) {
    input.value = props.settings[key]
    message.value = error.message
  }
}
function load(id) {
  binding.value = false
  selected.value = id
  newId.value = message.value = ''
  emit('change', hoistSettings(saved.value))
}
function apply() {
  const id = selected.value || newId.value.trim()
  const row = { ...saved.value, id, ...props.settings }
  const rows = hoists.value ?? []
  try {
    hoists.value = readHoists(saved.value ? rows.map(r => r.id === id ? row : r) : [...rows, row])
    selected.value = id
    newId.value = message.value = ''
  } catch (error) { message.value = error.message }
}
function applyBindings({ bindings }) {
  hoists.value = readHoists(hoists.value.map(r => r.id === selected.value ? { ...r, bindings } : r))
  binding.value = false
  message.value = '变量引用已更新，请保存方案。单件预览继续使用手动值。'
}
function remove() {
  if (!window.confirm('从当前方案移除 ' + selected.value + ' 的天车参数及变量引用？')) return
  const rest = hoists.value.filter(r => r.id !== selected.value)
  hoists.value = rest.length ? rest : undefined
  load('')
}
watch(() => current.value?.id, () => { if (selected.value && !saved.value) load('') })
</script>

<template>
  <div class="hoist" aria-label="天车升降参数">
    <div class="row">
      <label v-for="(field,key) in HOIST_FIELDS" :key="key">
        {{ field.label }}
        <span class="measure">
          <input :data-hoist="key" :aria-label="field.label" type="number" step="any" :min="field.min"
            :max="key === 'hoist' ? settings.travel : undefined" :disabled="moving && key !== 'speed'"
            :value="key === 'speed' ? draftSpeed ?? settings.speed : key === 'hoist' ? +settings.hoist.toFixed(3) : settings[key]"
            @input="key === 'speed' && (draftSpeed = $event.target.value)" @blur="draftSpeed = null"
            @change="edit(key, $event.target)" @keydown.enter="$event.target.blur()">
          {{ field.unit }}
        </span>
      </label>
      <button v-if="!standalone" type="button" class="btn small" :aria-expanded="expanded" data-hoist-design
        @click="expanded = !expanded">方案天车 · {{ hoists?.length || 0 }} {{ expanded ? '▴' : '▾' }}</button>
    </div>
    <div v-if="expanded" class="design">
      <div class="row">
        <label>天车编号<select :value="selected" @change="load($event.target.value)" aria-label="选择方案天车">
          <option value="">单件预览 / 新增</option>
          <option v-for="row in hoists" :key="row.id" :value="row.id">{{ row.id }}</option>
        </select></label>
        <input v-if="!saved" v-model="newId" aria-label="新天车编号" placeholder="输入天车编号" maxlength="64">
        <button class="btn small primary" type="button" data-hoist-apply :disabled="moving || (saved ? !changed : !newId.trim())"
          @click="apply">{{ saved ? '更新方案参数' : '添加到方案' }}</button>
        <button v-if="saved" class="btn small" type="button" @click="load(selected)">重新载入</button>
        <button v-if="saved" class="btn small" type="button" data-hoist-bind @click="binding = true">变量绑定 · {{ Object.keys(saved.bindings || {}).length }}/3</button>
        <button v-if="saved" class="btn small ghost" type="button" @click="remove">移除参数</button>
      </div>
      <p v-if="saved">{{ selected }} 已记录行程 {{ saved.travel }} mm、下放 {{ +saved.hoist.toFixed(3) }} mm、速度 {{ saved.speed }} mm/s。{{ changed ? '预览已变化，更新参数后再保存方案。' : '' }}</p>
      <p v-else>按编号保存当前三个参数。仅用于方案内的天车预览，未放入地图。</p>
      <DesignBar hide-speed :allow-web-visu="false" />
      <MotionDialog v-if="binding && saved" configure-only :targets="[hoistTarget(selected)]"
        :config="{ delay: 0, bindings: saved.bindings || {} }" @close="binding = false" @apply="applyBindings" />
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </div>
</template>

<style scoped>
.hoist { flex: 1 0 100%; min-width: 0; color: var(--text-2); font-size: 13px; }
.row, label, .measure { display: flex; align-items: center; gap: 7px; }
.row { flex-wrap: wrap; gap: 9px 20px; }
label { font-weight: 600; }
.measure { color: var(--muted); font-weight: 400; }
input, select { width: 132px; min-width: 0; height: 34px; font-size: 13px; font-variant-numeric: tabular-nums; }
input[type=number] { width: 94px; }
[data-hoist-design] { margin-left: auto; }
.design { margin-top: 10px; padding: 12px 12px 2px; background: var(--soft, #78889910); border: 1px solid var(--line); border-radius: 9px; }
.design :deep(.design-bar) { padding-inline: 0; border: 0; }
p { color: var(--muted); margin: 8px 0 0; line-height: 1.55; font-size: 12px; overflow-wrap: anywhere; }
p[role=status] { color: var(--warn-text); }
@media(max-width:720px){ label { flex: 1 0 100%; justify-content: space-between; } .measure { min-width: 138px; } [data-hoist-design] { margin: 0; } }
</style>
