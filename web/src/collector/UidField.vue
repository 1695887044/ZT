<template>
  <label>
    <span>{{ label }}</span>
    <span class="input-wrap">
      <input type="text" class="mono" :aria-label="label" :disabled="disabled" :value="modelValue" placeholder="8 位十六进制"
        :list="choices?.length ? listId : undefined" autocomplete="off" spellcheck="false" :aria-invalid="!valid"
        @input="update" />
      <small v-if="!choices?.length">HEX</small>
      <datalist v-if="choices?.length" :id="listId"><option v-for="row in choices" :key="row.seq ?? row.count" :value="row.rfid" /></datalist>
    </span>
  </label>
</template>
<script setup>
import { computed, useId } from 'vue'
const listId = useId()
const props = defineProps({ modelValue: String, label: String, choices: Array, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const valid = computed(() => /^[0-9A-F]{8}$/.test(props.modelValue))
function update(event) {
  const input = event.target
  const value = input.value.trim().replace(/^0x/i, '').toUpperCase()
  if (value !== input.value) {
    const cursor = input.selectionStart - (input.value.length - value.length)
    input.value = value
    input.setSelectionRange(cursor, cursor)
  }
  emit('update:modelValue', value)
}
</script>
<style scoped>
label { display: grid; gap: 7px; color: var(--text-2); font-size: 13px; font-weight: 500; }
.input-wrap { position: relative; display: flex; align-items: center; }
input { width: 100%; height: 40px; font-size: 15px; letter-spacing: .45px; font-weight: 500; padding-inline: 12px; }
input:not([list]) { padding-right: 48px; }
input[aria-invalid=true] { border-color: var(--err); }
small { position: absolute; right: 13px; color: var(--muted); font: 12px var(--font-mono); pointer-events: none; }
</style>
