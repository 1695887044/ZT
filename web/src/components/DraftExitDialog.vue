<template>
  <dialog ref="popup" class="draft-exit" :aria-label="title" @keydown.stop @cancel.stop>
    <h3>{{ title }}</h3>
    <p>{{ detail }}</p>
    <p v-if="!canApply">{{ blockedHint }}</p>
    <div class="btn-row">
      <button type="button" class="btn" autofocus data-draft-continue @click="popup.close()">继续编辑</button>
      <button type="button" class="btn primary" data-draft-apply :disabled="!canApply" @click="finish('apply')">{{ applyLabel }}</button>
      <button type="button" class="btn danger" data-draft-discard @click="finish('discard')">放弃草稿</button>
    </div>
  </dialog>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'
defineProps({
  title: { type: String, required: true },
  detail: { type: String, required: true },
  canApply: { type: Boolean, default: true },
  applyLabel: { type: String, default: '应用并返回地图' },
  blockedHint: { type: String, default: '请继续编辑并修正错误，再应用修改。' }
})
const emit = defineEmits(['apply', 'discard'])
const popup = ref(null)
function finish(action) {
  popup.value.close()
  emit(action)
}
defineExpose({ showModal: () => popup.value.showModal() })
onBeforeUnmount(() => popup.value?.close())
</script>

<style scoped>
.draft-exit { width: min(430px, 94vw); max-height: 92dvh; margin: auto; padding: 20px; border: 1px solid var(--line); border-radius: 12px; color: var(--text); background: var(--bg-elev); font-size: 13px; }
.draft-exit::backdrop { background: #0f172a86; }
.draft-exit h3 { font-size: 16px; margin: 0; }
.draft-exit p { line-height: 1.65; margin: 12px 0; overflow-wrap: anywhere; }
.draft-exit .btn-row { justify-content: end; flex-wrap: wrap; margin-top: 20px; }
</style>
