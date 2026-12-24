<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal proto-transfer-modal">
      <div class="modal-head">
        <h3>{{ mode === 'fields' ? '导入字段表' : '导入帧模板' }}</h3>
        <span class="hint">粘贴 JSON，或选择此前「{{ mode === 'fields' ? '导出字段' : '导出模板' }}」得到的 .json 文件</span>
        <button class="btn small ghost proto-transfer-close" style="margin-left: auto" type="button" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body proto-transfer-body">
        <textarea
          v-model="text"
          class="mono proto-transfer-text"
          rows="9"
          spellcheck="false"
          :placeholder="mode === 'fields'
            ? '{ &quot;format&quot;: &quot;rgv-field-table&quot;, &quot;kind&quot;: &quot;fields&quot;, … }'
            : '{ &quot;format&quot;: &quot;rgv-frame-template&quot;, &quot;kind&quot;: &quot;library&quot;, … }'"
          @input="scheduleParse"
        ></textarea>

        <div class="proto-transfer-tools">
          <button class="btn small ghost" type="button" @click="fileInput?.click()">选择文件…</button>
          <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onFile" />
          <button class="btn small ghost" type="button" @click="selectAll">全选文本</button>
          <span class="hint">支持导出的 .json、裸数组；不会覆盖已有{{ mode === 'fields' ? '字段' : '模板' }}</span>
        </div>

        <p v-if="error" class="proto-transfer-err">{{ error }}</p>

        <div v-if="preview" class="proto-transfer-preview">
          <div class="proto-transfer-preview-head">
            <span class="badge blue">{{ preview.kind === 'fields' ? '字段表' : '帧模板' }}</span>
            <span class="proto-transfer-counts" v-if="preview.kind === 'fields'">
              将{{ fieldMode === 'append' ? '追加' : '替换' }} <b>{{ preview.fields.length }}</b> 个字段 → 模板「{{ templateName || '未命名模板' }}」（现有 {{ existingFields.length }} 个）
            </span>
            <span class="proto-transfer-counts" v-else>
              将追加 <b>{{ preview.templates.length }}</b> 个帧模板 → 协议「{{ protocolName || '未命名协议' }}」
            </span>
          </div>
          <ul v-if="preview.warnings.length" class="proto-transfer-warn">
            <li v-for="(w, i) in preview.warnings" :key="i">{{ w }}</li>
          </ul>
          <p class="proto-transfer-names">{{ preview.names }}</p>
          <p v-if="preview.renamed.length" class="proto-transfer-note">
            重名已改为：{{ preview.renamed.map((r) => r.from + ' → ' + r.to).join('；') }}
          </p>
          <div v-if="preview.kind === 'fields'" class="proto-transfer-modes">
            <label><input v-model="fieldMode" type="radio" value="replace" /> 替换当前字段表（原有 {{ existingFields.length }} 个字段会被覆盖）</label>
            <label><input v-model="fieldMode" type="radio" value="append" /> 追加到当前字段表</label>
          </div>
          <p v-else class="proto-transfer-note">导入只改当前页面内容，仍需点击「保存并生效」才会写入服务。</p>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn small" type="button" @click="emit('close')">取消</button>
        <button class="btn primary small" type="button" :disabled="!preview" @click="confirm">确认导入</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { buildFieldImport, buildTemplateImport, parseTemplateTransfer } from '../lib/frameTemplateTransfer'

const props = defineProps({
  mode: { type: String, default: 'templates' },
  protocolName: { type: String, default: '' },
  templateName: { type: String, default: '' },
  existingTemplates: { type: Array, default: () => [] },
  existingFields: { type: Array, default: () => [] },
  initialText: { type: String, default: '' }
})
const emit = defineEmits(['close', 'apply'])

const text = ref('')
const error = ref('')
const parsed = ref(null)
const fieldMode = ref('replace')
const fileInput = ref(null)
let timer = 0

onMounted(() => {
  if (!props.initialText) return
  text.value = props.initialText
  runParse()
})

function selectAll() {
  const ta = document.querySelector('.proto-transfer-text')
  if (!ta) return
  ta.focus()
  ta.select()
}

function joinNames(list) {
  const shown = list.slice(0, 12).join('、')
  return list.length > 12 ? `${shown} 等 ${list.length} 个` : shown
}

function runParse() {
  error.value = ''
  parsed.value = null
  if (!text.value.trim()) return
  const res = parseTemplateTransfer(text.value)
  if (!res.ok) { error.value = res.error; return }
  parsed.value = res.data
}

function scheduleParse() {
  clearTimeout(timer)
  timer = setTimeout(runParse, 220)
}

const preview = computed(() => {
  const data = parsed.value
  if (!data) return null
  if (data.kind === 'fields') {
    const built = buildFieldImport(data, { existingFields: props.existingFields, mode: fieldMode.value })
    if (!built.fields.length) return null
    return {
      kind: 'fields',
      fields: built.fields,
      templates: [],
      renamed: built.renamed,
      warnings: data.warnings || [],
      names: '字段：' + joinNames(built.fields.map((f) => f.name || '未命名字段'))
    }
  }
  const built = buildTemplateImport(data, props.existingTemplates)
  if (!built.templates.length) return null
  return {
    kind: 'templates',
    fields: [],
    templates: built.templates,
    renamed: built.renamed,
    warnings: data.warnings || [],
    names: '模板：' + joinNames(built.templates.map((t) => t.name || '未命名模板'))
  }
})

function onFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => { text.value = String(reader.result || ''); runParse() }
  reader.onerror = () => { error.value = '文件读取失败' }
  reader.readAsText(file, 'utf-8')
}

function confirm() {
  if (!preview.value) return
  if (preview.value.kind === 'fields') {
    emit('apply', { kind: 'fields', fields: preview.value.fields, mode: fieldMode.value })
  } else {
    emit('apply', { kind: 'templates', templates: preview.value.templates })
  }
}
</script>

<style scoped>
.proto-transfer-modal { width: min(760px, calc(100vw - 32px)); }
.proto-transfer-body { display: flex; flex-direction: column; gap: 10px; }
.proto-transfer-text {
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
.proto-transfer-text:focus { outline: none; border-color: var(--accent-border); box-shadow: 0 0 0 3px var(--accent-soft); }
.proto-transfer-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.proto-transfer-err { margin: 0; color: var(--err-text); font-size: 12.5px; }
.proto-transfer-preview {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.proto-transfer-preview-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.proto-transfer-counts { font-size: 12.5px; color: var(--text-2); }
.proto-transfer-counts b { color: var(--text); }
.proto-transfer-warn { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--warn-text); }
.proto-transfer-names { margin: 0; font-size: 12.5px; color: var(--text-2); word-break: break-all; }
.proto-transfer-note { margin: 0; font-size: 12.5px; color: var(--muted); }
.proto-transfer-modes { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--text-2); }
.proto-transfer-modes label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
@media (max-width: 520px) {
  .modal-head { flex-wrap: wrap; row-gap: 4px; }
  .modal-head h3 { flex: 1 1 100%; }
  .modal-head .hint { flex: 1 1 100%; }
  .proto-transfer-close { display: none; }
}
</style>
