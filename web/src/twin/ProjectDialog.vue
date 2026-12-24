<template>
  <dialog ref="popup" aria-labelledby="project-dialog-title" @cancel.prevent="cancel" @close="emit('close')">
    <form @submit.prevent="emit('submit')">
      <header><h3 id="project-dialog-title">{{ title }}</h3><button type="button" class="icon-btn" :disabled="busy" aria-label="关闭" @click="cancel">✕</button></header>
      <div class="fields"><slot /></div>
      <p v-if="error" role="alert" class="banner err">{{ error }}</p>
      <footer v-if="action">
        <button type="button" class="btn" :disabled="busy" @click="cancel">取消</button>
        <button type="submit" class="btn" :class="danger ? 'danger' : 'primary'" :disabled="busy">{{ busy ? '处理中…' : action }}</button>
      </footer>
    </form>
  </dialog>
</template>
<script setup>
import { onMounted, ref } from 'vue'
const props = defineProps({ title: String, error: String, action: String, danger: Boolean, busy: Boolean })
const emit = defineEmits(['submit','close'])
const popup = ref(null)
function cancel() { if (!props.busy) popup.value.close() }
onMounted(() => popup.value.showModal())
</script>
<style scoped>
dialog { width: min(472px, 94vw); max-height: 90dvh; margin: auto; border: 1px solid var(--line); border-radius: 14px; color: var(--text); background: var(--surface); box-shadow: var(--shadow-lg); padding: 22px; font-size: 13px; overflow-wrap: anywhere; }
dialog::backdrop { background: rgb(12 23 41 / 46%); }
header, footer { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; margin-bottom: 19px; }
h3 { margin: 0; font-size: 17px; }
footer { justify-content: flex-end; margin-top: 22px; }
.fields { display: grid; gap: 14px; min-width: 0; grid-template-columns: minmax(0,1fr); }
.fields :deep(label) { display: grid; gap: 6px; min-width: 0; color: var(--text-2); font-weight: 500; }
.fields :deep(input), .fields :deep(select), .fields :deep(textarea) { width: 100%; min-width: 0; font-weight: 400; }
.fields :deep(p) { margin: 0; line-height: 1.65; color: var(--muted); }
.banner { margin: 14px 0 0; white-space: normal; }
</style>
