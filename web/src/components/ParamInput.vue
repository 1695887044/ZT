<template>
  <label v-if="control === 'switch'" class="pi-switch">
    <input type="checkbox" :checked="isTruthy(modelValue)" :disabled="disabled" @change="onSwitch" />
    <span>{{ isTruthy(modelValue) ? '是' : '否' }}</span>
  </label>

  <select v-else-if="control === 'enum'" :value="modelValue" :disabled="disabled" @change="emit('update:modelValue', $event.target.value)">
    <option v-for="opt in enumOptions" :key="opt.value" :value="opt.value">{{ opt.value }} · {{ opt.label }}</option>
    <option v-if="allowEmpty && !enumOptions.some(o => o.value === modelValue)" value="">（留空）</option>
  </select>

  <div v-else-if="control === 'bits'" class="pi-bits">
    <label v-for="b in field?.bitList || []" :key="b.index" class="pi-bit">
      <input type="checkbox" :checked="isBitSet(modelValue, b.index)" :disabled="disabled" @change="emit('update:modelValue', toggleBit(modelValue, b.index))" />
      <span>{{ b.name || ('bit' + b.index) }}</span>
    </label>
  </div>

  <input
    v-else-if="control === 'number'"
    type="number"
    step="any"
    :value="modelValue"
    :min="minAttr"
    :max="maxAttr"
    :disabled="disabled"
    :placeholder="hint"
    @input="emit('update:modelValue', $event.target.value)"
  />

  <input
    v-else
    :value="modelValue"
    :disabled="disabled"
    :placeholder="hint"
    spellcheck="false"
    @input="emit('update:modelValue', $event.target.value)"
  />
</template>

<script setup>
import { computed } from 'vue'
import {
  effectiveControl, parseEnums, isTruthy, isBitSet, toggleBit, paramControlHint
} from '../assistant'

const props = defineProps({
  modelValue: { type: String, default: '' },
  param: { type: Object, default: () => ({}) },
  field: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
  allowEmpty: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])

const control = computed(() => effectiveControl(props.param, props.field))
const enumOptions = computed(() => {
  const custom = String(props.param?.enumOptions || '').trim()
  if (custom) return parseEnums(custom)
  return parseEnums(props.field?.enumText)
})
const hint = computed(() => paramControlHint(props.param, props.field))
const minAttr = computed(() => {
  const v = props.param?.minValue
  return v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : undefined
})
const maxAttr = computed(() => {
  const v = props.param?.maxValue
  return v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : undefined
})

function onSwitch(e) {
  emit('update:modelValue', e.target.checked ? '1' : '0')
}
</script>

<style scoped>
.pi-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  min-height: 30px;
}
.pi-switch input { width: 16px; height: 16px; accent-color: var(--accent); }
.pi-bits { display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg-subtle); }
.pi-bit { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--text-2); white-space: nowrap; }
.pi-bit input { width: 13px; height: 13px; accent-color: var(--accent); }
</style>
