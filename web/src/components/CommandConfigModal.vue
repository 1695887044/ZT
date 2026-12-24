<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal cmd-modal">
      <div class="modal-head">
        <h3>命令模板管理</h3>
        <span class="hint">模板参数不固定，发送时弹窗填写；可另存为固定参数的常用命令</span>
        <button class="btn small ghost" style="margin-left: auto" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body cmd-modal-body">
        <div class="cmd-manage-list">
          <div v-if="!local.length" class="empty" style="padding: 16px">还没有命令模板，点击下方「新增模板」创建</div>
          <div v-for="c in local" :key="c.id" class="cmd-manage-row">
            <div class="cmd-manage-main">
              <span class="badge blue">模板</span>
              <b>{{ c.name }}</b>
              <span class="mono cmd-summary">{{ summary(c) }}</span>
            </div>
            <div class="btn-row">
              <button class="btn small ghost" @click="edit(c)">编辑</button>
              <button class="btn small ghost" @click="removeTemplate(c.id)">删除</button>
            </div>
          </div>
        </div>

        <button v-if="!editing" class="btn" @click="startNew">＋ 新增模板</button>

        <div v-if="editing" class="cmd-form">
          <div class="cmd-form-title">{{ form.isNew ? '新增命令模板' : '编辑命令模板' }}</div>
          <div class="form-grid">
            <div class="fld span2">
              <label>模板名称</label>
              <input v-model="form.name" placeholder="例如：定位、前进、取消任务" />
            </div>
            <div class="fld">
              <label>协议</label>
              <select v-model="form.protocolId" @change="onProtocolChange">
                <option v-for="p in protocols" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <div class="fld">
              <label>帧模板</label>
              <select v-model="form.templateId" @change="onTemplateChange">
                <option v-for="t in formProfile?.templates || []" :key="t.id" :value="t.id">{{ t.name }}（{{ t.id }}）</option>
              </select>
            </div>
            <div class="fld">
              <label>帧长度（字节）</label>
              <input v-model.number="form.frameLength" type="number" min="2" max="4096" />
              <span class="hint">默认自动推算为 {{ autoLen }} 字节，可手动修改</span>
            </div>
          </div>

          <template v-if="formTemplate">
            <div class="byte-preview">
              <div class="byte-preview-head">
                <b>模板字节布局与实时预览</b>
                <span v-if="previewHex" class="badge blue">{{ previewBytes.length }} 字节</span>
                <span class="hint">修改模板、参数默认值或固定值后自动重新组装</span>
              </div>
              <div v-if="previewError" class="cmd-err">{{ previewError }}</div>
              <div v-else-if="previewBytes.length" class="byte-grid">
                <div
                  v-for="(b, i) in previewBytes"
                  :key="i"
                  class="byte-cell"
                  :class="byteRole(i)"
                  :title="byteTooltip(i)"
                >
                  <span class="off">{{ i }}</span>
                  <span class="val">{{ hex2(b) }}</span>
                </div>
              </div>
              <div class="byte-legend">
                <span><i class="lg param"></i>参数</span>
                <span><i class="lg fixed"></i>固定值</span>
                <span><i class="lg auto"></i>帧头 / 长度 / CRC</span>
                <span><i class="lg unused"></i>未使用</span>
              </div>
            </div>

            <div class="cmd-section-head">
              <b>模板参数</b>
              <span class="hint">勾选发送时需要在弹窗填写的字段；位字段可拆成单个开关（如 Mark 标志）</span>
            </div>
            <div v-if="!paramOptions.length" class="empty" style="padding: 14px">当前帧长度下没有可用字段</div>
            <div v-else class="cmd-param-cards">
              <div v-for="entry in paramOptions" :key="entry.key" class="cmd-param-card" :class="{ on: isSelected(entry.key) }">
                <div class="cmd-param-main">
                  <label class="cmd-pick">
                    <input type="checkbox" :checked="isSelected(entry.key)" @change="toggleParam(entry)" />
                  </label>
                  <div class="cmd-field-info">
                    <b>{{ entry.label }}</b>
                    <span class="hint">偏移 {{ entry.field.offset }} · {{ fieldSummary(entry.field) }}</span>
                  </div>
                  <template v-if="isSelected(entry.key)">
                    <input v-model="paramOf(entry.key).label" placeholder="弹窗显示标签" class="cmd-label-input" />
                    <div class="cmd-default-wrap">
                      <ParamInput
                        v-if="paramOf(entry.key).defaultMode !== 'param'"
                        v-model="paramOf(entry.key).defaultValue"
                        :param="paramOf(entry.key)"
                        :field="entry.field"
                        allow-empty
                      />
                      <span v-else class="hint">跟随引用参数</span>
                    </div>
                    <label class="cmd-required" title="必填"><input type="checkbox" v-model="paramOf(entry.key).required" /></label>
                    <button class="btn small ghost cmd-set-btn" @click="toggleSettings(entry.key)">{{ isSettingsOpen(entry.key) ? '收起' : '设置' }}</button>
                  </template>
                  <template v-else>
                    <span></span><span></span><span></span><span></span>
                  </template>
                </div>

                <div v-if="isSelected(entry.key) && isSettingsOpen(entry.key)" class="cmd-param-settings">
                  <div class="fld">
                    <label>默认值方式</label>
                    <select v-model="paramOf(entry.key).defaultMode">
                      <option value="value">固定默认值</option>
                      <option value="last">上次发送值（无历史时用固定默认值）</option>
                      <option value="param">引用其他参数</option>
                    </select>
                  </div>
                  <div v-if="paramOf(entry.key).defaultMode === 'last'" class="fld">
                    <label>初始默认值</label>
                    <ParamInput v-model="paramOf(entry.key).defaultValue" :param="paramOf(entry.key)" :field="entry.field" allow-empty />
                  </div>
                  <div v-if="paramOf(entry.key).defaultMode === 'param'" class="fld">
                    <label>引用参数</label>
                    <select v-model="paramOf(entry.key).defaultParamKey">
                      <option value="">请选择要引用的参数</option>
                      <option v-for="o in otherParamOptions(entry.key)" :key="o.key" :value="o.key">{{ o.label }}</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label>输入控件</label>
                    <select v-model="paramOf(entry.key).controlType">
                      <option value="">按字段自动</option>
                      <option value="number">数字输入</option>
                      <option value="hex">HEX 输入</option>
                      <option value="enum">下拉选择</option>
                      <option value="switch">开关</option>
                      <option value="text">文本输入</option>
                      <option value="bits">位复选组</option>
                    </select>
                  </div>
                  <div v-if="controlOf(entry) === 'enum'" class="fld span2">
                    <label>自定义下拉选项（值=显示名，分号或换行分隔；留空用协议枚举）</label>
                    <input v-model="paramOf(entry.key).enumOptions" placeholder="0=停止;1=前进;2=后退" />
                  </div>
                  <template v-if="controlOf(entry) === 'number'">
                    <div class="fld">
                      <label>最小值</label>
                      <input v-model="paramOf(entry.key).minValue" placeholder="不限制" />
                    </div>
                    <div class="fld">
                      <label>最大值</label>
                      <input v-model="paramOf(entry.key).maxValue" placeholder="不限制" />
                    </div>
                  </template>
                  <div class="fld span2">
                    <label>提示文字</label>
                    <input v-model="paramOf(entry.key).placeholder" placeholder="默认按字段类型自动提示" />
                  </div>
                </div>
              </div>
            </div>

            <div class="cmd-section-head">
              <b>固定字段值</b>
              <span class="hint">未作为模板参数的字段可在这里固定取值，发送时自动填入</span>
            </div>
            <div v-if="!form.fixedFields.length" class="hint" style="margin: 0">暂无固定字段（未配置的字段保持 0）</div>
            <div v-else class="cmd-fixed-list">
              <div v-for="(ff, i) in form.fixedFields" :key="i" class="cmd-fixed-row">
                <select v-model.number="ff.fieldIndex" @change="onFixedFieldChange(ff)">
                  <option v-for="cand in fixedCandidatesFor(ff.fieldIndex)" :key="cand.index" :value="cand.index">{{ cand.field.name }}（偏移 {{ cand.field.offset }}）</option>
                </select>
                <ParamInput
                  v-if="fixedFieldOf(ff)"
                  v-model="ff.value"
                  :param="fixedSyntheticParam()"
                  :field="fixedFieldOf(ff)"
                  allow-empty
                />
                <button class="btn small ghost" @click="form.fixedFields.splice(i, 1)">删除</button>
              </div>
            </div>
            <button class="btn small" style="align-self: flex-start" :disabled="!availableFixedCandidates.length" @click="addFixedField">＋ 添加固定字段</button>
          </template>

          <p v-if="formError" class="cmd-err">{{ formError }}</p>
          <div class="btn-row">
            <button class="btn primary" :disabled="saving" @click="saveForm">{{ saving ? '保存中…' : '保存模板' }}</button>
            <button class="btn" @click="cancelEdit">取消</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { post, put } from '../api'
import { showToast } from '../store'
import ParamInput from './ParamInput.vue'
import {
  defaultFrameLength, candidateFields, paramFieldOptions,
  paramKey, effectiveControl, defaultValueForField, extractHexBytes
} from '../assistant'

const props = defineProps({
  protocols: { type: Array, default: () => [] },
  templates: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'saved'])

const local = ref(JSON.parse(JSON.stringify(props.templates || [])))
const editing = ref(false)
const saving = ref(false)
const formError = ref('')
const openSettings = ref([])
const previewHex = ref('')
const previewError = ref('')
let previewTimer = null
let disposed = false

const form = reactive({
  isNew: true, id: '', name: '',
  protocolId: '', templateId: '', frameLength: 0, params: [], fixedFields: []
})

const formProfile = computed(() => (props.protocols || []).find(p => p.id === form.protocolId))
const formTemplate = computed(() => (formProfile.value?.templates || []).find(t => t.id === form.templateId))
const autoLen = computed(() => defaultFrameLength(formTemplate.value))
const effectiveLen = computed(() => Number(form.frameLength) || autoLen.value || 0)
const candidates = computed(() => candidateFields(formTemplate.value, effectiveLen.value))
const paramOptions = computed(() => paramFieldOptions(formTemplate.value, effectiveLen.value))
const previewBytes = computed(() => extractHexBytes(previewHex.value))

function summary(c) {
  const p = (props.protocols || []).find(x => x.id === c.protocolId)
  const t = (p?.templates || []).find(x => x.id === c.templateId)
  const names = (c.params || []).map(x => x.label || x.fieldName).filter(Boolean)
  return `${p?.name || c.protocolId}/${t?.name || c.templateId}${names.length ? ' · 参数：' + names.join('、') : ''}`
}

function fieldSummary(field) {
  const unit = field.unit ? ` ${field.unit}` : ''
  const scale = field.scale && Number(field.scale) !== 1 ? ` ×${field.scale}` : ''
  return `${field.type || 'u'}${field.size}${unit}${scale}`
}

function paramOf(key) {
  return form.params.find(p => paramKey(p) === key)
}
function isSelected(key) {
  return form.params.some(p => paramKey(p) === key)
}
function toggleParam(entry) {
  const key = entry.key
  const i = form.params.findIndex(p => paramKey(p) === key)
  if (i >= 0) { form.params.splice(i, 1); return }
  form.params.push({
    fieldIndex: entry.index,
    fieldName: entry.field.name,
    bitIndex: entry.bitIndex,
    label: entry.bitIndex >= 0 ? (entry.bit?.name || '') : '',
    defaultValue: entry.bitIndex >= 0 ? '0' : defaultValueForField(entry.field),
    required: true,
    controlType: '',
    enumOptions: '',
    minValue: '',
    maxValue: '',
    placeholder: '',
    defaultMode: 'value',
    defaultParamKey: ''
  })
  openSettings.value.push(key)
}
function isSettingsOpen(key) {
  return openSettings.value.includes(key)
}
function toggleSettings(key) {
  const i = openSettings.value.indexOf(key)
  if (i >= 0) openSettings.value.splice(i, 1)
  else openSettings.value.push(key)
}
function controlOf(entry) {
  return effectiveControl(paramOf(entry.key), entry.field)
}
function otherParamOptions(key) {
  return paramOptions.value
    .filter(o => o.key !== key && isSelected(o.key))
    .map(o => {
      const p = paramOf(o.key)
      return { key: o.key, label: `${p.label || o.label}（${o.field.name}）` }
    })
}

function fixedSyntheticParam() {
  return { fieldIndex: -1, bitIndex: -1, controlType: '', enumOptions: '', minValue: '', maxValue: '', placeholder: '' }
}
function fixedFieldOf(ff) {
  const fields = formTemplate.value?.fields || []
  if (ff.fieldIndex >= 0 && fields[ff.fieldIndex]) return fields[ff.fieldIndex]
  return fields.find(f => f.name === ff.fieldName) || null
}
function fixedCandidatesFor(currentIndex) {
  const usedByFixed = new Set(form.fixedFields.map(x => x.fieldIndex))
  const usedByParam = new Set(form.params.filter(p => p.bitIndex < 0).map(p => p.fieldIndex))
  return candidates.value.filter(c => c.index === currentIndex || (!usedByFixed.has(c.index) && !usedByParam.has(c.index)))
}
const availableFixedCandidates = computed(() => fixedCandidatesFor(-1))
function addFixedField() {
  const cands = availableFixedCandidates.value
  if (!cands.length) return
  const entry = cands[0]
  form.fixedFields.push({
    fieldIndex: entry.index,
    fieldName: entry.field.name,
    bitIndex: -1,
    value: defaultValueForField(entry.field)
  })
}
function onFixedFieldChange(ff) {
  const f = fixedFieldOf(ff)
  if (f) {
    ff.fieldName = f.name
    ff.value = defaultValueForField(f)
  }
}

function onProtocolChange() {
  const p = formProfile.value
  form.templateId = p?.templates?.[0]?.id || ''
  onTemplateChange()
}
function onTemplateChange() {
  form.frameLength = autoLen.value
  form.params = []
  form.fixedFields = []
  openSettings.value = []
  formError.value = ''
}

function resetForm() {
  Object.assign(form, {
    isNew: true, id: '', name: '',
    protocolId: '', templateId: '', frameLength: 0, params: [], fixedFields: []
  })
  openSettings.value = []
  previewHex.value = ''
  previewError.value = ''
}
function startNew() {
  resetForm()
  const p = props.protocols?.[0]
  if (p) {
    form.protocolId = p.id
    form.templateId = p.templates?.[0]?.id || ''
    form.frameLength = defaultFrameLength(p.templates?.[0])
  }
  formError.value = ''
  editing.value = true
}
function edit(c) {
  resetForm()
  Object.assign(form, {
    isNew: false,
    id: c.id,
    name: c.name,
    protocolId: c.protocolId || '',
    templateId: c.templateId || '',
    frameLength: Number(c.frameLength) || 0,
    params: JSON.parse(JSON.stringify(c.params || [])),
    fixedFields: JSON.parse(JSON.stringify(c.fixedFields || []))
  })
  for (const p of form.params) {
    if (p.fieldIndex === undefined) p.fieldIndex = -1
    if (p.bitIndex === undefined) p.bitIndex = -1
    if (p.controlType === undefined) p.controlType = ''
    if (p.enumOptions === undefined) p.enumOptions = ''
    if (p.minValue === undefined) p.minValue = ''
    if (p.maxValue === undefined) p.maxValue = ''
    if (p.placeholder === undefined) p.placeholder = ''
    if (!p.defaultMode) p.defaultMode = 'value'
    if (p.defaultParamKey === undefined) p.defaultParamKey = ''
  }
  if (!form.frameLength) form.frameLength = autoLen.value
  formError.value = ''
  editing.value = true
}
function cancelEdit() {
  editing.value = false
  formError.value = ''
}

function previewValues() {
  const vals = {}
  const pending = []
  for (const p of form.params) {
    const key = paramKey(p)
    if (p.defaultMode === 'param' && p.defaultParamKey) pending.push(p)
    else vals[key] = String(p.defaultValue ?? '')
  }
  for (let pass = 0; pass < 2 && pending.length; pass++) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i]
      const key = paramKey(p)
      if (vals[p.defaultParamKey] !== undefined) {
        vals[key] = vals[p.defaultParamKey]
        pending.splice(i, 1)
      }
    }
  }
  for (const p of pending) vals[paramKey(p)] = String(p.defaultValue ?? '')
  return vals
}

function buildPreviewCommand() {
  return {
    id: form.id || '', name: form.name || '预览',
    protocolId: form.protocolId,
    templateId: form.templateId,
    frameLength: effectiveLen.value,
    params: form.params.map(p => ({ ...p })),
    fixedFields: form.fixedFields.map(f => ({ ...f })),
    lastValues: {}
  }
}

async function refreshPreview() {
  if (!formTemplate.value) {
    previewHex.value = ''
    previewError.value = ''
    return
  }
  try {
    const res = await post('/api/assistant/templates/preview', { command: buildPreviewCommand(), values: previewValues() })
    if (disposed) return
    previewHex.value = res.hex
    previewError.value = ''
  } catch (e) {
    if (disposed) return
    previewHex.value = ''
    previewError.value = e.message
  }
}

function schedulePreview() {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(refreshPreview, 260)
}

watch(form, () => { if (editing.value) schedulePreview() }, { deep: true })
watch(editing, (v) => { if (v) nextTick(schedulePreview) })

function hex2(b) {
  return b.toString(16).toUpperCase().padStart(2, '0')
}

function rolesForBytes() {
  const len = previewBytes.value.length
  const roles = new Array(len).fill('unused')
  const labels = new Array(len).fill('')
  const tpl = formTemplate.value
  if (!tpl) return { roles, labels }
  const crcLen = Math.max(0, Number(tpl.crcLen) || 0)
  const matchLen = extractHexBytes(tpl.match || '').length
  const matchOffset = Math.max(0, Number(tpl.matchOffset) || 0)
  for (let i = matchOffset; i < Math.min(matchOffset + matchLen, len); i++) {
    if (i >= 0) { roles[i] = 'auto'; labels[i] = '匹配区域（自动）' }
  }
  for (const fc of tpl.fixedChecks || []) {
    const fl = extractHexBytes(fc?.hex || '').length
    const fo = Math.max(0, Number(fc?.offset) || 0)
    for (let i = fo; i < Math.min(fo + fl, len); i++) {
      if (i >= 0) { roles[i] = 'auto'; labels[i] = `固定匹配（自动）：${fc.name || fc.hex || ''}` }
    }
  }
  if ((Number(tpl.lenSize) || 0) > 0) {
    for (let i = tpl.lenOffset; i < tpl.lenOffset + tpl.lenSize && i < len; i++) {
      if (i >= 0) { roles[i] = 'auto'; labels[i] = '数据长度（自动计算）' }
    }
  }
  for (let i = len - crcLen; i < len; i++) {
    if (i >= 0) { roles[i] = 'auto'; labels[i] = 'CRC16（自动计算）' }
  }
  for (const ff of form.fixedFields) {
    const f = fixedFieldOf(ff)
    if (!f) continue
    for (let i = Number(f.offset); i < Number(f.offset) + Number(f.size) && i < len; i++) {
      if (i >= 0 && roles[i] !== 'param') { roles[i] = 'fixed'; labels[i] = `固定字段：${f.name}` }
    }
  }
  const seen = new Set()
  for (const p of form.params) {
    const fields = tpl.fields || []
    const f = fields[p.fieldIndex] || fields.find(x => x.name === p.fieldName)
    if (!f) continue
    const label = p.label || f.name
    const extra = seen.has(p.fieldIndex)
    for (let i = Number(f.offset); i < Number(f.offset) + Number(f.size) && i < len; i++) {
      if (i >= 0) {
        roles[i] = 'param'
        labels[i] = extra ? (labels[i] + '、' + label) : ('参数：' + label)
      }
    }
    seen.add(p.fieldIndex)
  }
  return { roles, labels }
}

let cachedRoleInfo = null
let cachedRoleKey = ''
function roleInfo() {
  const key = previewHex.value + '|' + JSON.stringify({
    p: form.params.map(p => [p.fieldIndex, p.label]),
    f: form.fixedFields,
    t: form.templateId,
    l: effectiveLen.value
  })
  if (cachedRoleKey !== key || !cachedRoleInfo) {
    cachedRoleKey = key
    cachedRoleInfo = rolesForBytes()
  }
  return cachedRoleInfo
}
function byteRole(i) {
  const r = roleInfo().roles[i]
  return r === 'param' ? 'role-param' : r === 'fixed' ? 'role-fixed' : r === 'auto' ? 'role-auto' : 'role-unused'
}
function byteTooltip(i) {
  const info = roleInfo()
  return `偏移 ${i}：0x${hex2(previewBytes.value[i] || 0)}${info.labels[i] ? ' · ' + info.labels[i] : ' · 未使用'}`
}

async function persist(next) {
  saving.value = true
  try {
    const saved = await put('/api/assistant/templates', next)
    local.value = saved || next
    emit('saved', local.value)
    return true
  } catch (e) {
    formError.value = '保存失败：' + e.message
    return false
  } finally {
    saving.value = false
  }
}

async function saveForm() {
  formError.value = ''
  const name = form.name.trim()
  if (!name) { formError.value = '请填写模板名称'; return }
  if (!formTemplate.value) { formError.value = '请选择协议和帧模板'; return }
  const fl = Number(form.frameLength) || autoLen.value
  const crcLen = Math.max(0, Number(formTemplate.value.crcLen) || 0)
  if (fl <= crcLen) { formError.value = '帧长度必须大于 CRC 长度'; return }
  const optMap = new Map(paramOptions.value.map(o => [o.key, o]))
  const seen = new Set()
  const params = []
  for (const p of form.params) {
    const key = paramKey(p)
    if (seen.has(key)) continue
    seen.add(key)
    const opt = optMap.get(key)
    if (!opt) {
      formError.value = `参数「${p.label || p.fieldName || key}」在当前帧长度下放不下，请调整帧长度或取消勾选`
      return
    }
    if (p.defaultMode === 'param' && p.defaultParamKey) {
      if (!form.params.some(x => paramKey(x) === p.defaultParamKey)) {
        formError.value = `参数「${p.label || opt.label}」引用的参数不存在，请重新选择`
        return
      }
      if (p.defaultParamKey === key) {
        formError.value = `参数「${p.label || opt.label}」不能引用自身`
        return
      }
    }
    params.push({
      fieldIndex: opt.index,
      fieldName: opt.field.name,
      bitIndex: opt.bitIndex,
      label: (p.label || '').trim(),
      defaultValue: String(p.defaultValue ?? ''),
      required: !!p.required,
      controlType: p.controlType || '',
      enumOptions: (p.enumOptions || '').trim(),
      minValue: String(p.minValue ?? '').trim(),
      maxValue: String(p.maxValue ?? '').trim(),
      placeholder: (p.placeholder || '').trim(),
      defaultMode: p.defaultMode || 'value',
      defaultParamKey: p.defaultParamKey || ''
    })
  }
  const candMap = new Map(candidates.value.map(c => [c.index, c]))
  const fixedFields = []
  for (const ff of form.fixedFields) {
    const cand = candMap.get(ff.fieldIndex)
    if (!cand) continue
    fixedFields.push({ fieldIndex: cand.index, fieldName: cand.field.name, bitIndex: -1, value: String(ff.value ?? '') })
  }
  const cmd = {
    id: form.id || '',
    name,
    protocolId: form.protocolId,
    templateId: form.templateId,
    frameLength: fl,
    params,
    fixedFields,
    lastValues: {}
  }
  const next = local.value.slice()
  if (!cmd.id) cmd.id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
  const i = next.findIndex(c => c.id === cmd.id)
  if (i >= 0) {
    cmd.lastValues = next[i].lastValues || {}
    next.splice(i, 1, cmd)
  } else {
    next.push(cmd)
  }
  if (await persist(next)) {
    showToast('命令模板已保存')
    editing.value = false
  }
}

async function removeTemplate(id) {
  const next = local.value.filter(c => c.id !== id)
  saving.value = true
  try {
    const saved = await put('/api/assistant/templates', next)
    local.value = saved || next
    emit('saved', local.value)
    showToast('已删除模板')
  } catch (e) {
    showToast('删除失败：' + e.message)
  } finally {
    saving.value = false
  }
}

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(previewTimer)
})
</script>

<style scoped>
.cmd-modal { width: min(96vw, 960px); max-width: 960px; }
.cmd-modal-body { display: flex; flex-direction: column; gap: 14px; max-height: 78vh; overflow-y: auto; }
.cmd-manage-list { display: flex; flex-direction: column; gap: 7px; }
.cmd-manage-row {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle);
}
.cmd-manage-main { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.cmd-manage-main b { font-size: 13px; }
.cmd-summary { font-size: 11.5px; color: var(--muted); word-break: break-all; }
.cmd-form { border: 1px solid var(--line); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 12px; background: var(--bg-elev); }
.cmd-form-title { font-size: 13px; font-weight: 600; }
.cmd-section-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.cmd-section-head b { font-size: 12.5px; }
.cmd-section-head .hint { font-size: 11.5px; color: var(--muted); }
.byte-preview { border: 1px solid var(--line); border-radius: 9px; padding: 10px 12px; background: var(--bg-subtle); display: flex; flex-direction: column; gap: 8px; }
.byte-preview-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.byte-preview-head .hint { font-size: 11px; color: var(--muted); }
.byte-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 4px; }
.byte-cell { display: flex; flex-direction: column; align-items: center; border: 1px solid var(--line); border-radius: 5px; padding: 2px 0 3px; font-family: var(--font-mono); }
.byte-cell .off { font-size: 9px; color: var(--muted); line-height: 1.1; }
.byte-cell .val { font-size: 12px; font-weight: 600; line-height: 1.25; }
.byte-cell.role-param { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent-text); }
.byte-cell.role-fixed { border-color: var(--warn-text); background: var(--warn-soft); color: var(--warn-text); }
.byte-cell.role-auto { border-color: var(--ok-border); background: var(--ok-soft); color: var(--ok-text); }
.byte-cell.role-unused { background: var(--bg-elev); color: var(--muted); }
.byte-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: var(--muted); }
.byte-legend span { display: inline-flex; align-items: center; gap: 4px; }
.byte-legend i.lg { width: 10px; height: 10px; border-radius: 2px; display: inline-block; border: 1px solid var(--line); }
.byte-legend i.lg.param { background: var(--accent-soft); border-color: var(--accent-border); }
.byte-legend i.lg.fixed { background: var(--warn-soft); border-color: var(--warn-text); }
.byte-legend i.lg.auto { background: var(--ok-soft); border-color: var(--ok-border); }
.byte-legend i.lg.unused { background: var(--bg-elev); }
.cmd-param-cards { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; padding-right: 2px; }
.cmd-param-card { border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle); overflow: hidden; }
.cmd-param-card.on { border-color: var(--accent-border); background: var(--accent-soft); }
.cmd-param-main {
  display: grid; grid-template-columns: 26px minmax(120px, 1.2fr) minmax(90px, 0.9fr) minmax(130px, 1.2fr) 34px 52px;
  gap: 8px; align-items: center; padding: 6px 9px; font-size: 12px;
}
.cmd-param-main > input, .cmd-param-main select { height: 30px; }
.cmd-pick, .cmd-required { display: flex; justify-content: center; }
.cmd-pick input, .cmd-required input { accent-color: var(--accent); }
.cmd-field-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.cmd-field-info b { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmd-field-info .hint { font-size: 11px; color: var(--muted); }
.cmd-label-input { min-width: 0; }
.cmd-default-wrap { min-width: 0; }
.cmd-default-wrap :deep(input), .cmd-default-wrap :deep(select) { width: 100%; height: 30px; }
.cmd-set-btn { padding-left: 4px; padding-right: 4px; }
.cmd-param-settings {
  border-top: 1px dashed var(--line);
  padding: 9px 10px;
  background: var(--bg-elev);
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px;
}
.cmd-param-settings .fld.span2 { grid-column: span 2; }
.cmd-param-settings .fld label { font-size: 11px; }
.cmd-param-settings .fld input, .cmd-param-settings .fld select { height: 30px; font-size: 12px; }
.cmd-fixed-list { display: flex; flex-direction: column; gap: 6px; }
.cmd-fixed-row { display: grid; grid-template-columns: minmax(140px, 1fr) minmax(150px, 1.4fr) auto; gap: 8px; align-items: center; }
.cmd-fixed-row select, .cmd-fixed-row input { width: 100%; height: 31px; }
.cmd-err { color: var(--err-text); font-size: 12px; margin: 0; }
@media (max-width: 760px) {
  .cmd-param-main { grid-template-columns: 26px 1fr 40px 52px; }
  .cmd-param-main > :nth-child(3), .cmd-param-main > :nth-child(4) { grid-column: 2 / span 3; }
  .cmd-param-settings { grid-template-columns: 1fr; }
  .cmd-fixed-row { grid-template-columns: 1fr; }
}
</style>
