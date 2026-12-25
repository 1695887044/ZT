<script setup>
import { computed, ref } from 'vue'
import { allSigns, applyPlanSigns } from '../../twin/planSignSession.js'
import { layoutLabels, linkTemplate, unlinkBoard } from './planSigns.js'
import { displayUrl } from './displayReferences.js'
const props = defineProps({ target: { type: Object, required: true }, doc: Object, disabled: Boolean })
const emit = defineEmits(['apply'])
const doc = computed(() => props.doc || allSigns.value)
const labels = computed(() => layoutLabels(doc.value.templates))
const boards = computed(() => doc.value.boards.filter(b => b.target === props.target.key))
function boardLabel(board) {
  const name = labels.value.get(board.templateId)
  return boards.value.some(b => b !== board && b.templateId === board.templateId) ? name + ' · ' + board.id : name
}
const available = computed(() => doc.value.templates.filter(t => !boards.value.some(b => b.templateId === t.id)))
const error = ref('')
const title = computed(() => props.target.caption || props.target.name || props.target.id || props.target.key)
function apply(next) {
  error.value = ''
  try {
    if (props.doc) emit('apply', next)
    else applyPlanSigns(next)
  } catch (e) { error.value = e.message }
}
function reference(event) {
  const id = event.target.value
  event.target.value = ''
  if (id && !props.disabled) apply(linkTemplate(doc.value, [props.target], id))
}
function remove(b) {
  if (b.bindings?.length && !window.confirm('解除引用将移除此牌的变量绑定，其他对象不受影响。继续吗？')) return
  apply(unlinkBoard(doc.value, props.target.key, b.id))
}
</script>

<template>
  <div class="sign-ref" :data-sign-owner="target.key">
    <select v-if="available.length && !target.dormant" :aria-label="title + ' 引用信息牌'" :data-sign-reference="target.key" :disabled="disabled" @change="reference">
      <option value="" disabled selected>{{ boards.length ? '追加引用' : '引用信息牌' }}</option>
      <option v-for="t in available" :key="t.id" :value="t.id">{{ labels.get(t.id) }}</option>
    </select>
    <slot :boards="boards" :remove="remove">
      <span v-for="b in boards" :key="b.id" class="tag" :class="{off:!b.enabled}">
        <span :title="boardLabel(b)">{{ boardLabel(b) }}{{ b.enabled ? '' : '（停用）' }}</span>
        <button type="button" :aria-label="title+' 解除引用 '+boardLabel(b)" title="解除引用" :data-unlink-sign="b.id" :disabled="disabled" @click="remove(b)">×</button>
      </span>
    </slot>
    <a v-if="!props.doc && !disabled" :href="displayUrl(target.key)" :data-device-display="target.key" :aria-label="title+' 设备显示'">设备显示</a>
    <span v-if="error" role="alert">{{ error }}</span>
  </div>
</template>

<style scoped>
.sign-ref { display:flex; align-items:center; flex-wrap:wrap; gap:5px; min-width:0; max-width:100%; font-size:12px; line-height:1.4 }
.sign-ref a { color:var(--accent-text); text-decoration:none }
.sign-ref a:hover { text-decoration:underline }
.sign-ref select { min-width:0; width:128px; max-width:100%; height:31px; padding:4px 7px; border:1px solid var(--line-strong); border-radius:7px; background:var(--bg-card); color:var(--text-2); font:inherit; text-overflow:ellipsis; box-sizing:border-box }
.sign-ref .tag { display:inline-flex; align-items:center; min-width:0; max-width:100%; padding-inline-start:8px; color:var(--accent-text); background:var(--accent-soft); border-radius:6px; box-sizing:border-box }
.tag span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.sign-ref .off { color:var(--muted); background:var(--bg-subtle) }
.sign-ref .tag button { padding:0; min-width:26px; height:26px; line-height:1; color:inherit; background:none; border:none; font-size:16px; cursor:pointer }
.sign-ref .tag button:hover { color:var(--err-text) }
.sign-ref [role=alert] { color:var(--err-text) }
</style>
