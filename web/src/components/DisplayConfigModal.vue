<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal dcm-modal">
      <div class="modal-head">
        <div>
          <h3>监控展示属性配置</h3>
          <p class="hint-line" style="margin: 4px 0 0">
            普通模式实时遥测卡片与 3D 大屏属性清单共用；支持协议字段、派生表达式与多条告警高亮规则
          </p>
        </div>
        <button class="icon-btn" aria-label="关闭" @click="emit('close')">✕</button>
      </div>
      <div class="modal-body dcm-body">
        <div class="dcm-tabs">
          <button type="button" class="dcm-tab" :class="{ active: scope === 'global' }" @click="scope = 'global'">全局默认</button>
          <button type="button" class="dcm-tab" :class="{ active: scope === 'device' }" @click="scope = 'device'">
            当前设备覆盖（{{ deviceName }}）
          </button>
          <span class="spacer"></span>
          <span class="hint">{{ scope === 'global' ? '应用于所有未开启独立配置的设备' : '仅对当前设备生效' }}</span>
        </div>

        <template v-if="scope === 'device'">
          <div class="dcm-device-bar">
            <label class="switch-line">
              <input type="checkbox" v-model="deviceEnabled" @change="onDeviceEnabledChange" />
              <span>启用当前设备独立展示属性（关闭则跟随全局默认）</span>
            </label>
            <span class="hint">设备标识：<code>{{ device?.key || '—' }}</code></span>
          </div>
          <div v-if="!deviceEnabled" class="empty" style="padding: 18px">
            当前设备未启用独立配置，跟随全局默认的 {{ globalDraft.length }} 项展示属性；勾选上方开关后可单独定制。
          </div>
        </template>

        <template v-if="scope === 'global' || deviceEnabled">
          <details class="dcm-lamp">
            <summary>车头三色灯 · RGB 规则（{{ lampRules.length }}）
              <span class="lamp-swatch" :style="{ backgroundColor: lampPreview.color }"></span>
              <span class="hint">{{ lampPreview.label }} · {{ lampPreview.color }}</span>
            </summary>
            <label v-if="scope === 'device'" class="dcm-toolbar">
              <input type="checkbox" v-model="inheritLamp" /> 灯色跟随全局规则
            </label>
            <p class="hint">按顺序取第一条匹配的颜色。未匹配时，报错亮红灯，告警或暂停亮黄灯，运行或待机亮绿灯。离线始终熄灯。</p>
            <template v-if="!followingGlobal">
              <div v-for="(rule, i) in lampRules" :key="i" class="dcm-toolbar lamp-row">
                <span class="dcm-index">{{ i + 1 }}</span>
                <input class="mono lamp-condition" v-model="rule.condition" maxlength="500" :aria-label="`第 ${i+1} 条灯色条件`" placeholder="例如 num('小车报错') > 0" />
                <input type="color" v-model="rule.color" :aria-label="`第 ${i+1} 条 RGB 颜色`" />
                <span class="mono">{{ rule.color.toUpperCase() }}</span>
                <button class="btn small" :disabled="i === 0" aria-label="上移" @click="moveLamp(i, -1)">↑</button>
                <button class="btn small" :disabled="i === lampRules.length-1" aria-label="下移" @click="moveLamp(i, 1)">↓</button>
                <button class="btn small" @click="lampRules.splice(i, 1)">删除</button>
              </div>
              <div class="dcm-toolbar">
                <button class="btn small" :disabled="lampRules.length >= 12" @click="lampRules.push({condition: '', color: '#ff3030'})">＋ 添加灯色规则</button>
                <span class="hint">最多 12 条。例：motion == 'running' 或 num('速度') > 5。使用 true 可设置兜底颜色。</span>
              </div>
              <span v-if="lampError" class="dcm-err">{{ lampError }}</span>
            </template>
          </details>
          <div class="dcm-toolbar">
            <span class="hint">共 {{ activeItems.length }} 项（最多 24 项） · 预览使用当前设备最近实时帧</span>
            <span class="spacer"></span>
            <button type="button" class="btn small" :disabled="activeItems.length >= 24" @click="addItem">＋ 添加展示属性</button>
          </div>

          <div v-if="!activeItems.length" class="empty" style="padding: 18px">还没有展示属性，点击「添加展示属性」开始配置</div>
          <div v-else class="dcm-list">
            <div v-for="(item, idx) in activeItems" :key="item.id" class="dcm-item">
              <div class="dcm-item-head">
                <span class="dcm-index">{{ idx + 1 }}</span>
                <input v-model="item.label" class="dcm-label" placeholder="显示名称，如 背负温度" maxlength="40" />
                <div class="dcm-actions">
                  <button type="button" class="icon-btn" :disabled="idx === 0" title="上移" @click="moveItem(idx, -1)">↑</button>
                  <button type="button" class="icon-btn" :disabled="idx === activeItems.length - 1" title="下移" @click="moveItem(idx, 1)">↓</button>
                  <button type="button" class="icon-btn danger" title="删除该属性" @click="removeItem(idx)">✕</button>
                </div>
              </div>

              <div class="dcm-grid">
                <div class="fld">
                  <label>数据来源</label>
                  <select v-model="item.sourceType">
                    <option value="field">协议字段</option>
                    <option value="expr">派生表达式</option>
                  </select>
                </div>

                <template v-if="item.sourceType !== 'expr'">
                  <div class="fld">
                    <label>所属帧模板</label>
                    <select v-model="item.templateId" @change="onTemplateChange(item)">
                      <option value="">任意帧（按字段名自动匹配）</option>
                      <option v-for="t in templateOptions" :key="t.id" :value="t.id">{{ templateLabel(t) }}</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label>字段</label>
                    <select v-model="item.fieldName">
                      <option value="">（请选择字段）</option>
                      <option v-for="f in fieldOptionsFor(item)" :key="f.name" :value="f.name">{{ f.label }}</option>
                    </select>
                  </div>
                </template>

                <div v-else class="fld dcm-expr-fld">
                  <label>派生表达式</label>
                  <textarea
                    v-model="item.expression"
                    rows="2"
                    spellcheck="false"
                    class="dcm-expr"
                    placeholder="如 num('速度') * 10 或 bit('小车状态', 5) == 1 ? '运行中' : '停止'"
                  ></textarea>
                  <div v-if="allFieldNames.length" class="dcm-field-chips">
                    <span class="hint">点击字段插入：</span>
                    <button
                      v-for="f in allFieldNames.slice(0, 16)"
                      :key="f.name"
                      type="button"
                      class="dcm-chip"
                      @click="insertField(item, f.name)"
                    >
                      {{ f.name }}
                    </button>
                  </div>
                </div>

                <div class="fld">
                  <label>显示格式</label>
                  <select v-model="item.format">
                    <option value="auto">自动（按字段/结果类型）</option>
                    <option value="number">数值</option>
                    <option value="text">文本</option>
                    <option value="hex">十六进制</option>
                  </select>
                </div>
                <div class="fld">
                  <label>小数位（-1 自动）</label>
                  <input v-model.number="item.decimals" type="number" min="-1" max="6" step="1" />
                </div>
                <div class="fld">
                  <label>单位（可选）</label>
                  <input v-model="item.unit" placeholder="如 ℃、mm、rpm" maxlength="16" />
                </div>
              </div>

              <div v-if="item.sourceType === 'expr'" class="dcm-expr-hint">
                函数：<code>num("字段")</code> 数值、<code>text("字段")</code> 文本、<code>raw("字段")</code> 原始值、<code>bit("字段", 位号)</code> 状态位；
                两参数写法可按模板限定，如 <code>num("上行帧", "速度")</code>。运算符：<code>+ - * / %</code>、<code>== != &gt; &gt;= &lt; &lt;=</code>、<code>&amp;&amp; || !</code>、三元 <code>?:</code>；
                基础函数：<code>abs / min / max / round / floor / ceil / int</code>。
              </div>

              <div class="dcm-rules-head">
                <span>告警高亮规则（按顺序匹配，命中第一条生效；条件里可用 <code>value</code> 表示当前属性值）</span>
                <button type="button" class="btn small ghost" :disabled="(item.rules?.length || 0) >= 6" @click="addRule(item)">＋ 添加规则</button>
              </div>
              <div v-if="item.rules && item.rules.length" class="dcm-rules">
                <div v-for="(r, ri) in item.rules" :key="ri" class="dcm-rule-row">
                  <input v-model="r.condition" placeholder="条件，如 value > 80 或 bit('小车状态', 5) == 1" />
                  <select v-model="r.level">
                    <option value="warn">警告（黄）</option>
                    <option value="err">错误（红）</option>
                    <option value="ok">正常（绿）</option>
                  </select>
                  <input v-model="r.text" placeholder="命中后提示文案（可选）" maxlength="60" />
                  <button type="button" class="icon-btn danger" title="删除规则" @click="removeRule(item, ri)">✕</button>
                </div>
              </div>
              <div v-else class="hint" style="font-size: 11.5px">未配置规则时按普通样式展示</div>

              <div class="dcm-preview" :class="previews[idx]?.tone ? 'tone-' + previews[idx].tone : ''">
                <span class="dcm-preview-k">实时预览</span>
                <b>{{ previews[idx]?.valueText ?? '—' }}</b>
                <span v-if="previews[idx]?.ruleText" class="dcm-preview-rule">{{ previews[idx].ruleText }}</span>
                <span class="hint">{{ previews[idx]?.hint || '' }}</span>
                <span class="spacer"></span>
                <span v-if="previewErrors[idx]" class="dcm-err">{{ previewErrors[idx] }}</span>
              </div>
            </div>
          </div>
        </template>

        <p v-if="error" class="dcm-err" style="margin-top: 10px">{{ error }}</p>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="saving || saveDisabled" @click="save">{{ saving ? '保存中…' : '保存配置' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { put } from '../api'
import { store, showToast } from '../store'
import { defaultDisplayItems, evaluateDisplayItem, validateDisplayItem, validateExpression, evaluateLamp, evaluateExpression } from '../monitorDisplay'

const props = defineProps({
  device: { type: Object, default: null },
  protocols: { type: Array, default: () => [] },
  globalItems: { type: Array, default: () => [] },
  globalLampRules: { type: Array, default: () => [] },
  motion: { type: String, required: true },
  bindings: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'saved'])

function cloneItems(list) {
  const src = Array.isArray(list) && list.length ? list : defaultDisplayItems()
  return JSON.parse(JSON.stringify(src)).map((it, i) => ({
    id: it.id || 'md-' + Date.now().toString(36) + i + Math.random().toString(36).slice(2, 5),
    label: it.label || '',
    sourceType: it.sourceType === 'expr' ? 'expr' : 'field',
    templateId: it.templateId || '',
    fieldName: it.fieldName || '',
    expression: it.expression || '',
    format: it.format || 'auto',
    decimals: it.decimals ?? -1,
    unit: it.unit || '',
    rules: Array.isArray(it.rules)
      ? it.rules.map(r => ({ condition: r.condition || '', level: r.level || 'warn', text: r.text || '' }))
      : []
  }))
}

function emptyTelemetry() {
  return {
    statusField: '', directionField: '', currentRfidField: '', targetRfidField: '',
    speedField: '', warningField: '', errorField: '', taskStatusField: ''
  }
}

const deviceName = computed(() => props.device?.name || props.device?.key || '未选择设备')
const existingBinding = computed(() => (props.bindings || []).find(b => b.key === props.device?.key) || null)
const existingOverride = computed(() => existingBinding.value?.monitorDisplay || null)
const initialDeviceEnabled = ref(!!existingOverride.value?.enabled)

const scope = ref('global')
const globalDraft = ref(cloneItems(props.globalItems))
const deviceEnabled = ref(initialDeviceEnabled.value)
const deviceDraft = ref(cloneItems(existingOverride.value?.items?.length ? existingOverride.value.items : props.globalItems))
const saving = ref(false)
const error = ref('')

const activeItems = computed(() => (scope.value === 'global' ? globalDraft.value : deviceDraft.value))
const globalLamps = ref(props.globalLampRules.map(r => ({ ...r })))
const inheritLamp = ref(existingOverride.value?.lampRules == null)
const deviceLamps = ref((existingOverride.value?.lampRules ?? props.globalLampRules).map(r => ({ ...r })))
const followingGlobal = computed(() => scope.value === 'device' && inheritLamp.value)
const lampRules = computed(() => followingGlobal.value ? props.globalLampRules : scope.value === 'global' ? globalLamps.value : deviceLamps.value)
const liveFrames = computed(() => store.samples[props.device?.key] || [])
const lampPreview = computed(() => evaluateLamp(lampRules.value, liveFrames.value, props.motion))
const lampError = computed(() => {
  for (const [i, rule] of lampRules.value.entries()) {
    const prefix = `三色灯第 ${i + 1} 条：`
    if (!rule.condition.trim()) return prefix + '请输入条件'
    try {
      evaluateExpression(rule.condition, { frames: liveFrames.value, variables: { motion: props.motion } })
    } catch (err) {
      return prefix + err.message
    }
  }
  return ''
})

function moveLamp(index, delta) {
  const rules = lampRules.value
  rules.splice(index + delta, 0, rules.splice(index, 1)[0])
}
const saveDisabled = computed(() => scope.value === 'device' && !deviceEnabled.value && !initialDeviceEnabled.value)

const templateOptions = computed(() => {
  const out = []
  if (props.device?.plc) out.push({ id: 'plc', name: 'PLC 变量', fields: props.device.plc.variables })
  for (const p of props.protocols || []) {
    for (const t of p.templates || []) {
      out.push({
        id: t.id,
        name: t.name || t.id,
        direction: t.direction || '',
        profileName: p.name || '',
        fields: Array.isArray(t.fields) ? t.fields : []
      })
    }
  }
  return out
})

const allFieldNames = computed(() => {
  const map = new Map()
  for (const t of templateOptions.value) {
    for (const f of t.fields) {
      if (f?.name && !map.has(f.name)) map.set(f.name, f)
    }
  }
  return [...map.values()].map(f => ({
    name: f.name,
    label: `${f.name}（${f.type || 'u'}${f.unit ? ' · ' + f.unit : ''}）`
  }))
})

function templateLabel(t) {
  return `${t.profileName ? t.profileName + ' / ' : ''}${t.name}${t.direction ? `（${t.direction}）` : ''}`
}

function fieldOptionsFor(item) {
  if (item.templateId) {
    const t = templateOptions.value.find(x => x.id === item.templateId)
    const list = t ? t.fields : []
    const seen = new Set()
    const out = []
    for (const f of list) {
      if (!f?.name || seen.has(f.name)) continue
      seen.add(f.name)
      out.push({ name: f.name, label: `${f.name}（${f.type || 'u'}${f.unit ? ' · ' + f.unit : ''}）` })
    }
    return out
  }
  return allFieldNames.value
}

function onTemplateChange(item) {
  const opts = fieldOptionsFor(item)
  if (item.fieldName && !opts.some(f => f.name === item.fieldName)) item.fieldName = ''
}

function insertField(item, name) {
  const ref = `num("${name}")`
  const cur = String(item.expression || '')
  if (!cur.trim()) item.expression = ref
  else if (/[\s(+\-*/%<>=&|!?:,]$/.test(cur)) item.expression = cur + ref
  else item.expression = cur + ' ' + ref
}

function newId() {
  return 'md-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function addItem() {
  if (activeItems.value.length >= 24) return
  activeItems.value.push({
    id: newId(),
    label: '新属性',
    sourceType: 'field',
    templateId: '',
    fieldName: '',
    expression: '',
    format: 'auto',
    decimals: -1,
    unit: '',
    rules: []
  })
}

function removeItem(idx) {
  activeItems.value.splice(idx, 1)
}

function moveItem(idx, delta) {
  const list = activeItems.value
  const next = idx + delta
  if (next < 0 || next >= list.length) return
  const tmp = list[idx]
  list[idx] = list[next]
  list[next] = tmp
}

function addRule(item) {
  if (!Array.isArray(item.rules)) item.rules = []
  if (item.rules.length >= 6) return
  item.rules.push({ condition: '', level: 'warn', text: '' })
}

function removeRule(item, idx) {
  if (!Array.isArray(item.rules)) return
  item.rules.splice(idx, 1)
}

function onDeviceEnabledChange() {
  if (deviceEnabled.value && !deviceDraft.value.length) {
    deviceDraft.value = cloneItems(globalDraft.value)
  }
}

const previews = computed(() => {
  return activeItems.value.map(item => evaluateDisplayItem(item, liveFrames.value))
})

const previewErrors = computed(() => {
  if (scope.value === 'device' && !deviceEnabled.value) return []
  return activeItems.value.map(item => {
    const errs = []
    if (item.sourceType === 'expr' && String(item.expression || '').trim()) {
      const res = validateExpression(item.expression)
      if (!res.ok) errs.push('表达式：' + res.error)
    }
    for (let i = 0; i < (item.rules || []).length; i++) {
      const cond = String(item.rules[i]?.condition || '').trim()
      if (!cond) continue
      const res = validateExpression(cond)
      if (!res.ok) errs.push(`规则 ${i + 1}：${res.error}`)
    }
    return errs.join('；')
  })
})

function cleanItems(list) {
  return (list || []).map(it => ({
    id: it.id || newId(),
    label: String(it.label || '').trim(),
    sourceType: it.sourceType === 'expr' ? 'expr' : 'field',
    templateId: String(it.templateId || '').trim(),
    fieldName: String(it.fieldName || '').trim(),
    expression: String(it.expression || '').trim(),
    format: ['number', 'text', 'hex'].includes(it.format) ? it.format : 'auto',
    decimals: Math.max(-1, Math.min(6, Number.isFinite(Number(it.decimals)) ? Math.trunc(Number(it.decimals)) : -1)),
    unit: String(it.unit || '').trim(),
    rules: (Array.isArray(it.rules) ? it.rules : [])
      .filter(r => String(r?.condition || '').trim() !== '')
      .map(r => ({
        condition: String(r.condition || '').trim(),
        level: ['ok', 'warn', 'err'].includes(r.level) ? r.level : 'warn',
        text: String(r.text || '').trim()
      }))
  }))
}

function validateAll(items) {
  for (let i = 0; i < items.length; i++) {
    const errs = validateDisplayItem(items[i])
    if (errs.length) return `第 ${i + 1} 项「${items[i].label || '未命名'}」：${errs.join('；')}`
  }
  return ''
}

async function save() {
  error.value = ''
  if (scope.value === 'device' && !deviceEnabled.value && !initialDeviceEnabled.value) return
  if (!followingGlobal.value && lampError.value) { error.value = lampError.value; return }
  const rules = followingGlobal.value ? null : lampRules.value
  const rawList = scope.value === 'global' ? globalDraft.value : deviceDraft.value
  const items = cleanItems(rawList)
  const validateMsg = validateAll(items)
  if (validateMsg) { error.value = validateMsg; return }

  saving.value = true
  try {
    if (scope.value === 'global') {
      const res = await put('/api/monitor/display', { items, lampRules: rules })
      const savedItems = res?.items || items
      showToast('全局默认展示属性已保存')
      emit('saved', { globalItems: savedItems, lampRules: res.lampRules })
    } else {
      if (!props.device?.key) { error.value = '未选择设备'; return }
      const list = (props.bindings || []).map(b => ({ ...b }))
      let idx = list.findIndex(b => b.key === props.device.key)
      let entry
      if (idx >= 0) {
        entry = { ...list[idx], telemetry: { ...emptyTelemetry(), ...(list[idx].telemetry || {}) } }
      } else {
        entry = {
          key: props.device.key,
          name: '',
          protocolId: '',
          identityMode: '',
          identityField: '',
          telemetry: emptyTelemetry(),
          monitorDisplay: { enabled: false, items: [] }
        }
      }
      entry.monitorDisplay = { enabled: deviceEnabled.value, items, lampRules: rules }
      if (idx >= 0) list[idx] = entry
      else { idx = list.length; list.push(entry) }
      const saved = await put('/api/devices/bindings', list)
      showToast(deviceEnabled.value ? '当前设备展示属性已保存' : '已恢复跟随全局默认')
      emit('saved', { bindings: saved })
    }
  } catch (e) {
    error.value = '保存失败：' + e.message
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.dcm-modal { width: min(980px, 96vw); max-height: 90vh; }
.dcm-body { display: flex; flex-direction: column; gap: 12px; max-height: 76vh; overflow-y: auto; }
.dcm-tabs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dcm-tab {
  height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line);
  background: var(--surface); color: var(--text-2); font-size: 12.5px; font-weight: 500;
}
.dcm-tab:hover { background: var(--bg-hover); color: var(--text); }
.dcm-tab.active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent-text); }
.dcm-device-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 9px 11px; border: 1px solid var(--line-2); border-radius: 9px; background: var(--bg-subtle);
}
.dcm-device-bar .switch-line { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-2); cursor: pointer; }
.dcm-device-bar input[type='checkbox'] { width: 15px; height: 15px; accent-color: var(--accent-solid); }
.dcm-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dcm-lamp { background: var(--bg-subtle); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
.dcm-lamp summary { cursor: pointer; font-weight: 600; }
.dcm-lamp .dcm-toolbar { margin-top: 10px; }
.lamp-swatch { display: inline-block; width: 32px; height: 10px; margin: 0 6px; border: 1px solid var(--line-strong); border-radius: 3px; }
.lamp-condition { flex: 1 1 260px; min-width: 0; padding: 7px; border: 1px solid var(--input-border); background: var(--input-bg); border-radius: 6px; }
.lamp-row input[type="color"] { cursor: pointer; padding: 1px; border: 1px solid var(--line-strong); background: var(--surface); width: 44px; height: 32px; border-radius: 5px; }
.dcm-list { display: flex; flex-direction: column; gap: 10px; }
.dcm-item { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; background: var(--surface-2); display: flex; flex-direction: column; gap: 9px; }
.dcm-item-head { display: flex; align-items: center; gap: 8px; }
.dcm-index {
  width: 22px; height: 22px; border-radius: 6px; display: inline-grid; place-items: center;
  background: var(--accent-soft); color: var(--accent-text); font-size: 11px; font-weight: 700; flex: 0 0 auto;
}
.dcm-label { flex: 1; min-width: 0; height: 32px; font-weight: 600; }
.dcm-actions { display: flex; align-items: center; gap: 2px; }
.dcm-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
.dcm-grid .fld > label { font-size: 11.5px; }
.dcm-grid input, .dcm-grid select { height: 32px; font-size: 12.5px; }
.dcm-expr-fld { grid-column: span 2; }
.dcm-expr {
  width: 100%; min-height: 56px; font-family: var(--font-mono); font-size: 12px; line-height: 1.45;
  padding: 7px 9px; resize: vertical;
}
.dcm-field-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.dcm-field-chips .hint { font-size: 11px; }
.dcm-chip {
  height: 21px; padding: 0 7px; border-radius: 5px; border: 1px solid var(--line-2);
  background: var(--bg-subtle); color: var(--text-2); font-size: 10.5px;
}
.dcm-chip:hover { border-color: var(--accent-border); color: var(--accent-text); background: var(--accent-soft); }
.dcm-expr-hint {
  padding: 7px 9px; border-radius: 7px; border: 1px dashed var(--line); background: var(--bg-subtle);
  font-size: 11px; line-height: 1.65; color: var(--muted);
}
.dcm-expr-hint code { font-size: 10.5px; }
.dcm-rules-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted); }
.dcm-rules { display: flex; flex-direction: column; gap: 5px; }
.dcm-rule-row { display: grid; grid-template-columns: minmax(0, 1.5fr) 118px minmax(0, 1fr) 28px; gap: 6px; align-items: center; }
.dcm-rule-row input, .dcm-rule-row select { height: 30px; font-size: 12px; width: 100%; }
.dcm-preview {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 7px 9px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--surface);
  font-size: 11.5px;
}
.dcm-preview-k { color: var(--muted); font-size: 11px; }
.dcm-preview b { font-size: 13px; font-weight: 650; color: var(--text); }
.dcm-preview.tone-warn { border-color: var(--warn-border); background: var(--warn-soft); }
.dcm-preview.tone-warn b { color: var(--warn-text); }
.dcm-preview.tone-err { border-color: var(--err-border); background: var(--err-soft); }
.dcm-preview.tone-err b { color: var(--err-text); }
.dcm-preview.tone-ok { border-color: var(--ok-border); background: var(--ok-soft); }
.dcm-preview.tone-ok b { color: var(--ok-text); }
.dcm-preview-rule { color: var(--text-2); font-weight: 500; }
.dcm-err { color: var(--err-text); font-size: 11.5px; margin: 0; }
@media (max-width: 760px) {
  .dcm-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dcm-expr-fld { grid-column: span 2; }
  .dcm-rule-row { grid-template-columns: 1fr; }
}
</style>
