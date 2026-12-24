<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal transfer-modal">
      <div class="modal-head">
        <h3>导入命令模板 / 常用命令</h3>
        <span class="hint">粘贴 JSON，或选择此前「导出」得到的 .json 文件</span>
        <button class="btn small ghost transfer-head-close" style="margin-left: auto" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body transfer-body">
        <textarea
          v-model="text"
          class="mono transfer-text"
          rows="9"
          spellcheck="false"
          placeholder='{ "format": "rgv-command-transfer", "kind": "library", … }'
          @input="scheduleParse"
        ></textarea>

        <div class="transfer-tools">
          <button class="btn small ghost" type="button" @click="fileInput?.click()">选择文件…</button>
          <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onFile" />
          <button class="btn small ghost" type="button" @click="selectAll">全选文本</button>
          <span class="hint">支持整库、单条模板、单条命令；导入不会覆盖同名的本地条目</span>
        </div>

        <p v-if="error" class="transfer-err">{{ error }}</p>

        <div v-if="preview" class="transfer-preview">
          <div class="transfer-preview-head">
            <span class="badge blue">{{ kindLabel }}</span>
            <span class="transfer-counts">
              新增模板 <b>{{ preview.summary.templates }}</b> · 新增常用命令 <b>{{ preview.summary.commands }}</b>
            </span>
          </div>
          <ul v-if="preview.warnings.length" class="transfer-warn">
            <li v-for="(w, i) in preview.warnings" :key="i">{{ w }}</li>
          </ul>
          <ul v-if="preview.skipped?.length" class="transfer-skip">
            <li v-for="(s, i) in preview.skipped" :key="i">跳过「{{ s.name }}」：{{ s.reason }}</li>
          </ul>
          <p v-else class="transfer-ok">引用关系已核对，可直接导入。</p>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn small" type="button" @click="emit('close')">取消</button>
        <button class="btn primary small" type="button" :disabled="!preview || importing" @click="confirm">
          {{ importing ? '导入中…' : '确认导入' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { buildImport, parseTransfer } from '../lib/commandTransfer'

const props = defineProps({
  protocols: { type: Array, default: () => [] },
  templates: { type: Array, default: () => [] },
  commands: { type: Array, default: () => [] },
  initialText: { type: String, default: '' }
})
const emit = defineEmits(['close', 'imported'])

const text = ref('')
const error = ref('')
const preview = ref(null)
const importing = ref(false)
const fileInput = ref(null)
let timer = 0

onMounted(() => {
  if (!props.initialText) return
  text.value = props.initialText
  runParse()
})

function selectAll() {
  const ta = document.querySelector('.transfer-text')
  if (!ta) return
  ta.focus()
  ta.select()
}

const kindLabel = computed(() => {
  const k = preview.value?.kind
  return k === 'library' ? '整库' : k === 'template' ? '单条命令模板' : '单条常用命令'
})

function runParse() {
  error.value = ''
  preview.value = null
  if (!text.value.trim()) return
  const parsed = parseTransfer(text.value)
  if (!parsed.ok) { error.value = parsed.error; return }
  const built = buildImport(parsed.data, {
    protocols: props.protocols,
    templates: props.templates,
    commands: props.commands
  })
  if (!built.templates.length && !built.commands.length) {
    error.value = '解析成功，但没有可导入的条目'
    return
  }
  preview.value = { ...built, kind: parsed.data.kind }
}

function scheduleParse() {
  clearTimeout(timer)
  timer = setTimeout(runParse, 220)
}

function onFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => { text.value = String(reader.result || ''); runParse() }
  reader.onerror = () => { error.value = '文件读取失败' }
  reader.readAsText(file, 'utf-8')
}

async function confirm() {
  if (!preview.value) return
  importing.value = true
  try {
    emit('imported', preview.value)
  } finally {
    importing.value = false
  }
}
</script>

<style scoped>
.transfer-modal { width: min(760px, calc(100vw - 32px)); }
.transfer-body { display: flex; flex-direction: column; gap: 10px; }
.transfer-text {
  width: 100%;
  resize: vertical;
  min-height: 150px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--input-bg);
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.6;
}
.transfer-text:focus { outline: none; border-color: var(--accent-border); box-shadow: 0 0 0 3px var(--accent-soft); }
.transfer-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.transfer-err { margin: 0; color: var(--err-text); font-size: 12.5px; }
.transfer-preview {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.transfer-preview-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.transfer-counts { font-size: 12.5px; color: var(--text-2); }
.transfer-counts b { color: var(--text); }
.transfer-warn { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--warn-text); }
.transfer-skip { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--muted); }
.transfer-ok { margin: 0; font-size: 12.5px; color: var(--ok-text); }
@media (max-width: 520px) {
  .modal-head { flex-wrap: wrap; row-gap: 4px; }
  .modal-head h3 { flex: 1 1 100%; }
  .modal-head .hint { flex: 1 1 100%; }
  .transfer-head-close { display: none; }
}
@supports (display: grid) {
  .transfer-warn { display: grid; gap: 4px; }
}
</style>
