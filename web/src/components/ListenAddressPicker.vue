<template>
  <div class="ip-picker">
    <select :value="selectValue" @change="onSelect">
      <option value="0.0.0.0">所有网卡（0.0.0.0）</option>
      <option v-for="n in interfaces" :key="n.address" :value="n.address">
        {{ n.name }} · {{ n.address }}
      </option>
      <option v-if="isCustom" :value="modelValue">{{ modelValue }}（当前地址）</option>
      <option value="__custom__">自定义地址…</option>
    </select>
    <input
      v-if="customMode"
      ref="customInput"
      v-model="draft"
      class="ip-custom"
      placeholder="例如 192.168.1.188"
      @input="onInput"
      @blur="onBlur"
      @keyup.enter="onEnter"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: '0.0.0.0' },
  interfaces: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue'])

const known = computed(() => ['0.0.0.0', ...props.interfaces.map((n) => n.address)])
const isCustom = computed(() => !known.value.includes(props.modelValue || '0.0.0.0'))
const customMode = ref(isCustom.value)
const draft = ref(props.modelValue || '')
const customInput = ref(null)
const selectValue = computed(() => (customMode.value || isCustom.value ? '__custom__' : props.modelValue))

watch(
  () => props.modelValue,
  (v) => {
    draft.value = v || ''
    if (known.value.includes(v)) customMode.value = false
  },
)

function onSelect(e) {
  const v = e.target.value
  if (v === '__custom__') {
    customMode.value = true
    if (!draft.value) draft.value = props.modelValue || ''
    nextTick(() => customInput.value?.focus())
    return
  }
  customMode.value = false
  emit('update:modelValue', v)
}

function onInput() {
  emit('update:modelValue', draft.value.trim())
}

function onBlur() {
  if (!draft.value.trim()) {
    draft.value = '0.0.0.0'
    emit('update:modelValue', '0.0.0.0')
  }
}

function onEnter() {
  onBlur()
  customInput.value?.blur()
}
</script>

<style scoped>
.ip-picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
</style>