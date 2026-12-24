<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal common-modal">
      <div class="modal-head">
        <h3>常用命令管理</h3>
        <span class="hint">参数固定 · 点击直接发送；绑定模板的命令可修改参数值</span>
        <button class="btn small ghost" style="margin-left: auto" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body common-body">
        <div class="hint common-tip">绑定模板的常用命令：在「命令模板」页签里点击模板，填好参数后点「另存为常用命令」即可添加。</div>

        <div v-if="!local.length" class="empty" style="padding: 18px">还没有常用命令，可点击下方「新建纯 HEX 命令」或从命令模板另存</div>
        <div v-for="c in local" :key="c.id" class="common-row">
          <span class="badge" :class="c.kind === 'template' ? 'blue' : ''">{{ c.kind === 'template' ? '模板' : 'HEX' }}</span>
          <input class="common-name" :value="c.name" @change="onRename(c, $event)" />
          <span class="mono common-summary" :title="summaryFull(c)">{{ summary(c) }}</span>
          <div class="btn-row">
            <button v-if="c.kind === 'template'" class="btn small ghost" :disabled="busy" @click="editTemplateValues(c)">修改参数</button>
            <button v-else class="btn small ghost" :disabled="busy" @click="editHex(c)">编辑</button>
            <button class="btn small ghost" :disabled="busy" @click="remove(c)">删除</button>
          </div>
        </div>

        <button v-if="!hexForm" class="btn" @click="startNewHex">＋ 新建纯 HEX 命令</button>

        <div v-if="hexForm" class="common-form">
          <div class="common-form-title">{{ hexForm.isNew ? '新建纯 HEX 常用命令' : '编辑纯 HEX 常用命令' }}</div>
          <div class="fld">
            <label>命令名称</label>
            <input v-model="hexForm.name" placeholder="例如：查询状态" />
          </div>
          <div class="fld">
            <label>HEX 报文</label>
            <textarea v-model="hexForm.hex" rows="3" class="mono" placeholder="输入要发送的 HEX，如 C5 56 01 00 ..."></textarea>
          </div>
          <p v-if="hexError" class="common-err">{{ hexError }}</p>
          <div class="btn-row">
            <button class="btn primary small" :disabled="saving" @click="saveHex">保存</button>
            <button class="btn small" @click="hexForm = null">取消</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { put } from '../api'
import { showToast } from '../store'

const props = defineProps({
  commands: { type: Array, default: () => [] },
  templates: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'changed', 'editTemplateCommand'])

const local = ref(JSON.parse(JSON.stringify(props.commands || [])))
const hexForm = ref(null)
const hexError = ref('')
const saving = ref(false)
// 一次只发一个 PUT：连点两条删除时，两个请求各自基于「发起时」的列表生成 body，
// 后到的那个会把先删掉的行又写回服务端，看起来就像「删除没效果」。
const busy = ref(false)

function templateOf(c) {
  return (props.templates || []).find(t => t.id === c.templateId) || null
}

function summaryFull(c) {
  if (c.kind !== 'template') return c.hex || ''
  const tpl = templateOf(c)
  if (!tpl) return '引用的模板已不存在'
  const parts = []
  for (const p of tpl.params || []) {
    const key = p.bitIndex >= 0 ? `${p.fieldIndex}.${p.bitIndex}` : String(p.fieldIndex)
    const label = p.label || p.fieldName || key
    const vit = (c.values || {})[key]
    if (vit !== undefined && vit !== '') parts.push(`${label}=${vit}`)
  }
  return `${tpl.name}：${parts.join('，')}`
}

function summary(c) {
  const s = summaryFull(c)
  return s.length > 70 ? s.slice(0, 70) + '…' : s
}

function cleanCommands(list) {
  return list.map(c => ({
    id: c.id, name: c.name, kind: c.kind, hex: c.hex || '', templateId: c.templateId || '',
    values: { ...(c.values || {}) }
  }))
}

async function saveList(next, okMsg) {
  busy.value = true
  saving.value = true
  try {
    const saved = await put('/api/assistant/commands', cleanCommands(next))
    local.value = saved || next
    emit('changed', local.value)
    if (okMsg) showToast(okMsg)
    return true
  } catch (e) {
    showToast('保存失败：' + e.message)
    return false
  } finally {
    saving.value = false
    busy.value = false
  }
}

async function persist(next, okMsg) {
  if (busy.value) return false
  return saveList(next, okMsg)
}

async function onRename(c, ev) {
  const name = String(ev.target.value || '').trim()
  if (!name) { ev.target.value = c.name; return }
  if (name === c.name) return
  const next = local.value.map(x => x.id === c.id ? { ...x, name } : x)
  if (!(await persist(next, '已重命名'))) ev.target.value = c.name
}

function editTemplateValues(c) {
  const tpl = templateOf(c)
  if (!tpl) { showToast('引用的模板已不存在，无法修改参数'); return }
  emit('editTemplateCommand', { command: c, template: tpl })
}

function editHex(c) {
  hexError.value = ''
  hexForm.value = { isNew: false, id: c.id, name: c.name, hex: c.hex || '' }
}

function startNewHex() {
  hexError.value = ''
  hexForm.value = { isNew: true, id: '', name: '', hex: '' }
}

async function saveHex() {
  hexError.value = ''
  const name = hexForm.value.name.trim()
  const hex = hexForm.value.hex.trim()
  if (!name) { hexError.value = '请填写命令名称'; return }
  const compact = hex.replace(/[^0-9a-fA-F]/g, '')
  if (!compact) { hexError.value = '请填写 HEX 报文'; return }
  if (compact.length % 2 !== 0) { hexError.value = 'HEX 报文长度必须为偶数个字符'; return }
  if (/[^0-9a-fA-F\s]/.test(hex)) { hexError.value = 'HEX 报文包含非法字符，只能包含 0-9、A-F 和空格'; return }
  const next = local.value.slice()
  if (hexForm.value.isNew) {
    next.push({
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name, kind: 'hex', hex: compact.toUpperCase().replace(/(..)/g, '$1 ').trim(), templateId: '', values: {}
    })
  } else {
    const i = next.findIndex(c => c.id === hexForm.value.id)
    if (i >= 0) next[i] = { ...next[i], name, hex: compact.toUpperCase().replace(/(..)/g, '$1 ').trim() }
  }
  if (await persist(next, '常用命令已保存')) hexForm.value = null
}

async function remove(c) {
  if (busy.value) return
  const prev = local.value
  // 先从界面移除再提交：网速慢或后端返回 400 时不至于点了没有任何回馈；失败再整表回滚。
  local.value = prev.filter(x => x.id !== c.id)
  if (!(await saveList(local.value, `已删除常用命令「${c.name}」`))) {
    local.value = prev
    return
  }
  if (hexForm.value && !hexForm.value.isNew && hexForm.value.id === c.id) hexForm.value = null
}
</script>

<style scoped>
.common-modal { width: min(96vw, 860px); max-width: 860px; }
.common-body { display: flex; flex-direction: column; gap: 10px; max-height: 76vh; overflow-y: auto; }
.common-tip { font-size: 12px; }
.common-row {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle);
}
.common-name { width: 130px; flex: none; height: 30px; font-size: 12px; }
.common-summary { flex: 1; min-width: 0; font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.common-form { border: 1px solid var(--line); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 9px; background: var(--bg-elev); }
.common-form-title { font-size: 13px; font-weight: 600; }
.common-form textarea { width: 100%; resize: vertical; font-size: 12px; }
.common-err { color: var(--err-text); margin: 0; font-size: 12px; }
@media (max-width: 700px) {
  .common-row { flex-wrap: wrap; }
  .common-name { flex: 1; width: auto; }
  .common-summary { flex-basis: 100%; order: 5; }
}
</style>
