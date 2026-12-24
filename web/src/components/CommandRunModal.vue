<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal cmd-run-modal">
      <div class="modal-head">
        <h3>{{ modalTitle }}</h3>
        <span class="badge blue">{{ props.mode === 'editCommand' ? '常用命令' : '命令模板' }}</span>
        <button class="btn small ghost" style="margin-left: auto" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body cmd-run-body">
        <p class="hint cmd-run-tip">
          {{ props.mode === 'editCommand'
            ? '修改固定参数值后保存，点击列表中的常用命令即可直接发送，不再弹窗。'
            : '模板参数不固定：填写参数、实时预览报文，可直接发送，也可另存为固定参数的常用命令。' }}
        </p>

        <div v-if="!rows.length" class="empty" style="padding: 18px">该模板没有可填写参数，将按固定字段组装报文</div>

        <div v-for="row in rows" :key="row.key" class="cmd-run-fld" :class="{ error: !!rowErrors[row.key] }">
          <label>
            <span>{{ row.label }}<em v-if="row.param.required" class="req">*</em></span>
            <span class="hint">
              {{ row.field ? paramControlHint(row.param, row.field) : '协议字段已变更' }}
              <template v-if="row.param.defaultMode === 'param'"> · 跟随 {{ rowRefLabel(row.param) }}</template>
              <template v-else-if="row.param.defaultMode === 'last'"> · 默认取上次发送值</template>
            </span>
          </label>
          <template v-if="!row.field">
            <div class="cmd-run-fielderr">找不到字段「{{ row.param.fieldName }}」，请到命令模板中重新编辑该模板</div>
          </template>
          <ParamInput
            v-else
            v-model="values[row.key]"
            :param="row.param"
            :field="row.field"
            :disabled="row.param.defaultMode === 'param'"
            :allow-empty="!row.param.required"
          />
          <div v-if="rowErrors[row.key]" class="cmd-run-fielderr">{{ rowErrors[row.key] }}</div>
        </div>

        <div class="cmd-run-preview">
          <div class="cmd-run-preview-head">
            <b>报文预览</b>
            <span v-if="previewHex" class="badge blue">{{ previewBytesCount }} 字节</span>
          </div>
          <div v-if="previewError" class="cmd-run-fielderr">{{ previewError }}</div>
          <div v-else-if="previewHex" class="cmd-run-hex mono">{{ previewHex }}</div>
          <div v-else class="hint">填好参数后自动生成报文预览</div>
        </div>

        <div v-if="errMsg" class="cmd-run-fielderr">{{ errMsg }}</div>

        <div v-if="props.mode === 'template' && showSaveAs" class="cmd-run-saveas">
          <input v-model="saveAsName" placeholder="常用命令名称（例如：定位到 A 点）" @keyup.enter="confirmSaveAs" />
          <button class="btn primary small" :disabled="saving || !!errMsg || !previewHex" @click="confirmSaveAs">确认保存</button>
          <button class="btn small" @click="showSaveAs = false">取消</button>
        </div>

        <div class="btn-row cmd-run-foot">
          <template v-if="props.mode === 'template'">
            <button class="btn primary" :disabled="sending || !!errMsg || !previewHex" @click="sendNow">{{ sending ? '发送中…' : '生成并发送' }}</button>
            <button class="btn" :disabled="!!errMsg || !previewHex" @click="openSaveAs">另存为常用命令</button>
          </template>
          <template v-else>
            <button class="btn primary" :disabled="!!errMsg || !previewHex" @click="saveCommandValues">保存修改</button>
          </template>
          <button class="btn ghost" @click="emit('close')">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { get, post, put } from '../api'
import { showToast } from '../store'
import ParamInput from './ParamInput.vue'
import { paramKey, paramControlHint, validateParamValue } from '../assistant'

const props = defineProps({
  template: { type: Object, required: true },
  fixedCommand: { type: Object, default: null },
  allCommands: { type: Array, default: () => [] },
  mode: { type: String, default: 'template' },
  sessionId: { type: String, default: '' }
})
const emit = defineEmits(['close', 'sent', 'commandsChanged'])

const protocols = ref([])
const values = reactive({})
const sending = ref(false)
const saving = ref(false)
const errMsg = ref('')
const previewHex = ref('')
const previewError = ref('')
const showSaveAs = ref(false)
const saveAsName = ref('')
let syncing = false
let previewTimer = null
let disposed = false

const modalTitle = computed(() => {
  if (props.mode === 'editCommand' && props.fixedCommand) return `编辑常用参数 · ${props.fixedCommand.name}`
  return `填写参数 · ${props.template.name}`
})

const profile = computed(() => protocols.value.find(p => p.id === props.template.protocolId))
const frameTemplate = computed(() => {
  const p = profile.value
  if (!p) return null
  const ts = p.templates || []
  return ts.find(t => t.id === props.template.templateId) || ts.find(t => t.name === props.template.templateId) || null
})

function findField(p) {
  const fields = frameTemplate.value?.fields || []
  if (p.fieldIndex >= 0 && fields[p.fieldIndex] && (!p.fieldName || fields[p.fieldIndex].name === p.fieldName)) return fields[p.fieldIndex]
  return fields.find(f => f.name === p.fieldName) || null
}

const rows = computed(() => (props.template.params || []).map((p) => {
  const field = findField(p)
  return {
    key: paramKey(p),
    param: p,
    field,
    label: p.label || field?.name || p.fieldName || '参数'
  }
}))

const labelByKey = computed(() => {
  const m = {}
  for (const r of rows.value) m[r.key] = r.label
  return m
})

function rowRefLabel(p) {
  return labelByKey.value[p.defaultParamKey] || p.defaultParamKey || '参数'
}

const rowErrors = computed(() => {
  const errs = {}
  for (const r of rows.value) {
    if (!r.field) continue
    const v = values[r.key] ?? ''
    if (r.param.bitIndex >= 0) continue
    if (!r.param.required && String(v).trim() === '') continue
    const err = validateParamValue(r.param, r.field, v, { allowEmpty: !r.param.required })
    if (err) errs[r.key] = err
  }
  return errs
})

const fieldMissing = computed(() => rows.value.some(r => !r.field))

function initialValues() {
  const savedValues = props.fixedCommand?.values || {}
  const lastValues = props.template.lastValues || {}
  for (const r of rows.value) {
    const p = r.param
    const key = r.key
    if (props.mode === 'editCommand' && Object.prototype.hasOwnProperty.call(savedValues, key)) {
      values[key] = String(savedValues[key] ?? '')
      continue
    }
    if (p.defaultMode === 'param') {
      values[key] = ''
      continue
    }
    if (p.defaultMode === 'last' && lastValues[key] !== undefined && lastValues[key] !== '') {
      values[key] = String(lastValues[key])
    } else {
      values[key] = String(p.defaultValue ?? '')
    }
  }
}

function syncLinked() {
  if (syncing) return
  syncing = true
  try {
    let changed = true
    let guard = 0
    while (changed && guard++ < 10) {
      changed = false
      for (const r of rows.value) {
        const p = r.param
        if (p.defaultMode !== 'param' || !p.defaultParamKey) continue
        const nv = values[p.defaultParamKey] ?? ''
        if (values[r.key] !== nv) {
          values[r.key] = nv
          changed = true
        }
      }
    }
  } finally {
    syncing = false
  }
}

function buildValues() {
  const out = {}
  for (const r of rows.value) out[r.key] = String(values[r.key] ?? '')
  return out
}

const allErrors = computed(() => {
  const errs = Object.values(rowErrors.value)
  if (fieldMissing.value) errs.push('模板引用的字段在当前协议中不存在')
  return errs
})

watch(allErrors, (list) => {
  errMsg.value = list.length ? list[0] : ''
  if (list.length) {
    previewHex.value = ''
    previewError.value = ''
  }
})

watch(values, () => {
  if (syncing) return
  syncLinked()
  schedulePreview()
}, { deep: true })

function schedulePreview() {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(refreshPreview, 180)
}

async function refreshPreview() {
  if (disposed) return
  if (allErrors.value.length) return
  if (!props.template.id) { previewHex.value = ''; previewError.value = '模板尚未保存'; return }
  try {
    const res = await post('/api/assistant/templates/build', { id: props.template.id, values: buildValues() })
    if (disposed) return
    previewHex.value = res.hex
    previewBytesCount.value = res.bytes
    previewError.value = ''
  } catch (e) {
    if (disposed) return
    previewHex.value = ''
    previewError.value = e.message
  }
}
const previewBytesCount = ref(0)

async function sendNow() {
  if (allErrors.value.length) return
  sending.value = true
  errMsg.value = ''
  try {
    const res = await post('/api/assistant/templates/execute', { id: props.template.id, values: buildValues(), sessionId: props.sessionId })
    if (res?.warning) showToast(`已发送「${props.template.name}」${res.bytes} 字节，但${res.warning}`, 6000)
    else showToast(`已发送「${props.template.name}」${res.bytes} 字节`)
    emit('sent', res)
    emit('close')
  } catch (e) {
    errMsg.value = '发送失败：' + e.message
  } finally {
    sending.value = false
  }
}

function openSaveAs() {
  saveAsName.value = props.template.name
  showSaveAs.value = true
}

async function confirmSaveAs() {
  if (allErrors.value.length) return
  const name = saveAsName.value.trim()
  if (!name) { errMsg.value = '请填写常用命令名称'; return }
  saving.value = true
  try {
    const cmd = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name,
      kind: 'template',
      hex: '',
      templateId: props.template.id,
      values: buildValues()
    }
    const next = [...(props.allCommands || []), cmd]
    const saved = await put('/api/assistant/commands', next)
    showToast(`已保存常用命令「${name}」`)
    emit('commandsChanged', saved || next)
    emit('close')
  } catch (e) {
    errMsg.value = '保存失败：' + e.message
  } finally {
    saving.value = false
  }
}

async function saveCommandValues() {
  if (!props.fixedCommand || allErrors.value.length) return
  saving.value = true
  try {
    const target = props.fixedCommand
    if (!target.templateId) target.templateId = props.template.id
    target.values = buildValues()
    const next = (props.allCommands || []).map(c => c.id === target.id ? target : c)
    const saved = await put('/api/assistant/commands', next)
    showToast(`已更新常用命令「${target.name}」`)
    emit('commandsChanged', saved || next)
    emit('close')
  } catch (e) {
    errMsg.value = '保存失败：' + e.message
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  try {
    const doc = await get('/api/protocols')
    protocols.value = Array.isArray(doc) ? doc : (doc.profiles || [])
  } catch (e) {
    errMsg.value = '读取协议失败：' + e.message
    return
  }
  initialValues()
  syncLinked()
  await refreshPreview()
})
</script>

<style scoped>
.cmd-run-modal { width: min(94vw, 560px); max-width: 560px; }
.cmd-run-body { display: flex; flex-direction: column; gap: 12px; max-height: 76vh; overflow-y: auto; }
.cmd-run-tip { margin: 0; font-size: 12px; }
.cmd-run-fld { display: flex; flex-direction: column; gap: 4px; }
.cmd-run-fld > label { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; font-size: 12px; font-weight: 500; }
.cmd-run-fld > label .hint { font-weight: 400; font-size: 11px; color: var(--muted); }
.cmd-run-fld .req { color: var(--err-text); font-style: normal; margin-left: 2px; }
.cmd-run-fielderr { color: var(--err-text); font-size: 11.5px; line-height: 1.5; }
.cmd-run-preview { border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; background: var(--bg-subtle); display: flex; flex-direction: column; gap: 6px; }
.cmd-run-preview-head { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.cmd-run-hex {
  font-size: 12px; line-height: 1.55; word-break: break-all;
  background: var(--bg-elev); border: 1px solid var(--line); border-radius: 6px; padding: 8px 9px;
}
.cmd-run-saveas { display: flex; gap: 6px; align-items: center; }
.cmd-run-saveas input { flex: 1; min-width: 0; height: 31px; }
.cmd-run-foot { margin-top: 2px; }
</style>
