<template>
  <Teleport to="body">
    <dialog ref="dialog" class="sd" :aria-label="templateMode ? '信息牌设计器' : '信息牌配置与绑定'" @cancel.prevent="requestClose" @keydown.stop="keyDown" @input="error = ''" @change="error = ''">
      <header>
        <strong>{{ templateMode ? '编辑信息牌模板' : '信息牌配置与绑定' }}</strong><span>{{ scope }} · {{ resolved.items.some(i => i.plc) ? 'PLC 只读预览' : '仿真预览' }}</span>
        <div class="sd-actions"><button class="btn ghost" @click="requestClose">取消</button><button class="btn primary" data-sign-apply @click="apply">应用配置</button></div>
      </header>
      <div v-if="error || saveError" class="sd-error" role="alert">{{ error || saveError }}</div>
      <div class="sd-grid">
        <aside>
          <template v-if="!templateMode">
          <h3>设备与显示</h3>
          <input v-if="targets.length>12" type="search" v-model.trim="filter" aria-label="查找模型或机构" placeholder="搜索编号、设备或机构" />
          <section v-if="filter" class="sd-matches" aria-label="搜索结果">
            <p role="status">{{ matches.length ? '匹配 ' + matches.length + ' 项，点击切换编辑对象' : '无匹配，仍在编辑当前对象' }}</p>
            <button v-for="t in matches" :key="t.key" type="button" class="sd-link" :aria-pressed="t.key === target.key" @click="chooseTarget(t.key)">{{ t.caption || t.name || t.id }}</button>
          </section>
          <label>当前编辑对象<select :value="target.key" data-sign-target @change="chooseTarget($event.target.value)">
            <option v-for="t in choices" :key="t.key" :value="t.key">{{ t.caption || (t.moving ? '跟随 · ' + t.id : t.name + ' (' + t.id + ')') }}{{ assigned.has(t.key) ? ' ✓' : '' }}</option>
          </select></label>
          <p v-if="target.caption" class="sd-caption">{{ target.caption }}</p>
          <p v-if="target.dormant">此装配当前未加载，保留原配置。</p>
          <div class="sd-row"><select aria-label="当前信息牌" v-model="boardId" :disabled="!boards.length" @change="selected = ''">
            <option v-if="!boards.length" value="">尚未配置</option>
            <option v-for="(b,n) in boards" :key="b.id" :value="b.id">{{ n+1 }} · {{ templateName(b.templateId) }}{{ b.enabled ? '' : '（停用）' }}</option>
          </select><button class="btn small ghost" data-add-board :disabled="target.dormant" @click="addBoard">＋ 添加</button></div>
          <template v-if="board">
            <div class="sd-row"><label class="sd-check"><input type="checkbox" v-model="board.enabled">启用</label><button class="sd-link" @click="removeBoard">移除此牌</button></div>
            <div class="sd-row mode"><button v-for="(name,k) in signModes" :key="k" class="btn small" :class="board.mode === k ? 'primary':'ghost'" :aria-pressed="board.mode === k" @click="setMode(k)">{{ name }}</button></div>
            <label v-if="board.mode === 'timed'">显示时长（秒）<div class="sd-row"><input aria-label="显示秒数" type="number" min="1" max="86400" v-model.number="board.seconds"><button class="btn small ghost" @click="board.seconds = 30">30</button><button class="btn small ghost" @click="board.seconds = 60">60</button></div></label>
            <label v-if="board.mode==='near'">相机距离上限（mm）<input type="number" v-model.number="board.distanceMm" min="1" max="1000000" step="1"></label>
            <label>{{ board.mode !== 'always' ? '报警自动弹出' : '画面外报警提示' }}<select aria-label="报警自动弹出" :value="board.popup || 'warning'" @change="board.popup = $event.target.value">
              <option v-for="(label,k) in POPUPS" :key="k" :value="k">{{ label }}</option>
            </select></label>
            <p v-if="board.mode !== 'always' && board.popup !== 'off'">{{ layout.items.some(i => i.rules) ? '报警持续显示，恢复后按原策略收起。' : '请在信息牌模板中设置条件变色规则。' }}</p>
            <SignDevice v-if="candidates.length" :key="board.id + ':' + layout.id" :board="board" :layout="layout" :targets="targets" :candidates="candidates" :catalog="catalog" />
            <div class="sd-row"><label>向右 px<input type="number" v-model.number="board.x" min="-1000" max="1000"></label><label>向上 px<input type="number" v-model.number="board.y" min="-1000" max="1000"></label></div>
          </template>
          <p v-else-if="!target.dormant">点「添加」将当前模板挂到此设备。</p>
          </template>
          <p v-else>此处设计通用版式。变量和显示策略请在「小车管理 → 设备显示」中设置。</p>
          <h3>{{ templateMode ? '模板库' : '引用模板' }}</h3>
          <label>{{ board ? '此牌使用的模板' : '当前模板' }}<select :value="layout.id" data-sign-template @change="changeTemplate($event.target)">
            <option v-for="t in draft.templates" :key="t.id" :value="t.id">{{ labels.get(t.id) }} · {{ uses(t.id) }} 块</option>
          </select></label>
          <template v-if="templateMode">
          <div class="sd-row"><button class="btn small ghost" @click="newTemplate()">新建</button><button class="btn small ghost" @click="duplicate">复制</button><button class="btn small ghost" @click="library = !library">管理</button></div>
          <section v-if="library" class="sd-library">
            <div v-for="t in draft.templates" :key="t.id" class="sd-row"><span>{{ t.name }} · {{ uses(t.id) }}</span><button v-if="!uses(t.id) && draft.templates.length > 1" class="sd-link" @click="removeTemplate(t.id)">删除</button></div>
            <div class="sd-row"><button class="btn small ghost" @click="exportLayout">导出当前</button><button class="btn small ghost" @click="file.click()">导入模板</button></div>
            <input ref="file" hidden type="file" accept=".json" @change="importLayout">
            <p>导出布局和变色规则，不包含设备绑定。只能删除未使用的模板。</p>
          </section>
          <label>模板名称<input type="text" maxlength="48" v-model="layout.name"></label>
          <div class="sd-row"><label>宽 px<input type="number" min="100" max="640" :value="layout.width" @change="resize('width', $event)"></label><label>高 px<input type="number" min="40" max="480" :value="layout.height" @change="resize('height', $event)"></label></div>
          <div class="sd-row"><label>背景<input type="color" v-model="layout.background"></label><label>不透明度 %<input type="number" min="0" max="100" v-model.number="layout.opacity"></label></div>
          </template>
        </aside>
        <main>
          <p class="sd-shared">{{ templateMode ? '模板预览 · 已引用 ' + uses(layout.id) + ' 块' : !board ? '模板预览 · 尚未添加到当前对象' : '草稿预览 · 应用配置后生效' }}</p>
          <div v-if="templateMode" class="sd-palette"><button v-for="(name, type) in TYPES" :key="type" draggable="true" :data-add-item="type" @dragstart="$event.dataTransfer.setData('text/plain', type)" @click="addItem(type)">{{ name }}</button></div>
          <div class="sd-stage" ref="stage" @pointerdown.self="selected = ''" @dragover.prevent @drop.prevent="drop">
            <div ref="frame" :style="{width: layout.width * zoom + 'px',height: layout.height * zoom + 'px'}">
              <SignFace :style="{ transform: 'scale(' + zoom + ')',transformOrigin:'top left'}" :layout="resolved" :values="sample" :editable="templateMode && !preview" :selectable="!templateMode && !!board && !preview" :selected="preview ? '' : selected" @select="selected = $event" @geometry="geometry" />
            </div>
          </div>
          <div class="sd-row sd-tools"><span>{{ layout.width }} × {{ layout.height }} px · {{ Math.round(zoom * 100) }}%</span><button class="btn small ghost" @click="preview = !preview">{{ preview ? '返回' : '预览效果' }}</button></div>
          <p v-if="templateMode">点击或拖入控件，拖动右下角调整大小。方向键微调，Delete 删除。</p>
          <p v-else>点击动态控件或选择图层，为当前信息牌绑定变量。版式和变色规则请在「信息牌模板」中编辑。</p>
          <p v-if="templateMode && uses(layout.id)" class="sd-shared">应用后将同步更新 {{ uses(layout.id) }} 块牌的版式和变色规则。</p>
          <p v-else>{{ mapMode ? '应用后请保存方案。' : '应用后配置保存在当前浏览器。' }}实时值不随模板保存。</p>
        </main>
        <aside class="sd-props">
          <h3>{{ templateMode ? '控件属性' : '变量绑定' }}</h3>
          <select aria-label="选择图层" v-model="selected" @change="preview = false"><option value="">选择控件 · {{ layout.items.length }} 层</option>
            <option v-for="(i,n) in resolved.items" :key="i.id" :value="i.id">{{ n+1 }} · {{ TYPES[i.type] }} {{ layerLabel(i) }}</option>
          </select>
          <template v-if="!templateMode">
            <p v-if="!board">先添加信息牌，再为此设备配置变量。</p>
            <p v-else-if="!item">选择一个动态控件，设置仿真字段或 PLC 变量。</p>
            <p v-else-if="['text','line'].includes(item.type)">静态控件无需绑定。</p>
            <template v-else>
              <SignSource :fields="target.fields" :item="item" :doc="draft" :board="board" :catalog="catalog" />
              <div v-if="item.type==='number' && link?.plc" class="sd-row">
                <label>单位<input type="text" maxlength="20" :value="link.unit ?? item.unit" @input="link.unit=$event.target.value"></label>
                <label>小数位<input type="number" min="0" max="6" :value="link.decimals ?? item.decimals" @input="link.decimals=$event.target.valueAsNumber"></label>
              </div>
            </template>
          </template>
          <template v-else-if="item">
            <label v-if="item.type === 'text' || item.type === 'lamp'">{{ item.type === 'text' ? '显示文字' : '灯旁文字' }}<input type="text" maxlength="180" v-model="item.text"></label>
            <template v-if="!['text','line'].includes(item.type)">
              <label>默认仿真字段<select v-model="item.source" aria-label="默认仿真字段">
                <option v-if="!Object.hasOwn(SOURCES,item.source)" :value="item.source">{{ item.source }}</option>
                <option v-for="(caption,key) in SOURCES" :key="key" :value="key">{{ caption }}</option>
              </select></label>
              <label class="sd-check"><input type="checkbox" :checked="item.slot" @change="setSlot($event.target.checked)">未绑定时显示空值</label>
              <SignConditions :item="item" :binary="item.type === 'lamp'" />
            </template>
            <div class="sd-row" v-if="item.type === 'number'"><label>单位<input type="text" maxlength="20" :value="item.unit" @input="item.unit = $event.target.value"></label><label>小数位<input type="number" min="0" max="6" :value="item.decimals" @input="item.decimals = $event.target.valueAsNumber"></label></div>
            <label v-if="item.type === 'enum'">枚举映射<textarea v-model="item.choices" rows="2" maxlength="400" placeholder="0=空载,1=已载货"></textarea></label>
            <label v-if="item.type === 'bar'">满值<input type="number" min="1" max="1000000" v-model.number="item.max"></label>
            <div v-for="keys in [['x','y'],['w','h']]" :key="keys[0]" class="sd-row">
              <label v-for="k in keys" :key="k">{{ { x:'X', y:'Y', w:'宽', h:'高' }[k] }}<input type="number" :value="item[k]" @change="setGeometry(k,$event)"></label>
            </div>
            <div class="sd-row"><label>颜色<input type="color" v-model="item.color"></label><label v-if="typography">字号<input type="number" min="9" max="64" v-model.number="item.font"></label></div>
            <div v-if="typography" class="sd-row"><select aria-label="文字对齐" v-model="item.align"><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select><label class="sd-check"><input type="checkbox" v-model="item.bold">加粗</label></div>
            <div class="sd-row"><button class="btn small ghost" @click="reorder(false)">置底</button><button class="btn small ghost" @click="reorder(true)">置顶</button><button class="btn small ghost" @click="removeItem">删除</button></div>
          </template>
          <p v-else>在画布中选中控件，或从图层列表选择被遮挡的控件。</p>
        </aside>
      </div>
      <DraftExitDialog ref="exitDialog" title="信息牌草稿尚未应用" :detail="templateMode ? '放弃后，本次模板修改将丢失。' : '放弃后，本次设备显示和变量绑定修改将丢失。'" apply-label="应用配置" @apply="apply" @discard="emit('close')" />
    </dialog>
  </Teleport>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SOURCES, TYPES, clamp, copy, createBoard, fitItem, makeItem, nextId, starterTemplates } from './signModel.js'
import { signModes } from './signRegistry.js'
import { layoutLabels } from './planSigns.js'
import { validateSigns } from './signDocument.js'
import SignFace from './SignFace.vue'
import DraftExitDialog from '../DraftExitDialog.vue'
import SignSource from './SignSource.vue'
import SignDevice from './SignDevice.vue'
import SignConditions from './SignConditions.vue'
import { bindingOf, setBinding, resolveLayout } from './signBindings.js'
import { POPUPS } from './signRules.js'
import { useSignCatalog } from './useSignCatalog.js'
const props = defineProps({ doc: Object, targets: Array, initial: String, initialBoard:String, scope: String, mapMode: Boolean,
  templateMode:Boolean, templateId:String, preset:Boolean, saveError:String })
const emit = defineEmits(['close', 'apply'])
const dialog = ref(), stage = ref(), frame = ref(), file = ref()
const draft = ref(copy(props.doc))
const catalog = useSignCatalog()
if (!draft.value.templates.length) draft.value.templates = starterTemplates()
const targetKey = ref(props.initial || props.targets[0]?.key)
const target = computed(() => props.templateMode ? { id:'01', name:'设备名称' } : props.targets.find(t => t.key === targetKey.value) || props.targets[0] || { key:'', name:'设备名称', id:'示例' })
const labels = computed(() => layoutLabels(draft.value.templates))
const filter=ref('')
const matches=computed(()=>{
  const q=filter.value.toLowerCase()
  if (!q) return props.targets
  return props.targets.filter(t=>[t.id,t.name,t.caption,t.partId].join(' ').toLowerCase().includes(q))
})
const choices = computed(() => matches.value.some(t => t.key === target.value.key) ? matches.value : [target.value, ...matches.value])
const boards = computed(() => draft.value.boards.filter(b => b.target === target.value.key))
const assigned = computed(() => new Set(draft.value.boards.map(b => b.target)))
const boardId = ref(props.templateMode ? '' : boards.value.find(b => b.id === props.initialBoard)?.id || boards.value[0]?.id || '')
const board = computed(() => boards.value.find(b => b.id === boardId.value))
const freeTemplate = ref(props.templateMode ? props.templateId || draft.value.templates[0].id : defaultTemplate())
const layout = computed(() => draft.value.templates.find(t => t.id === (board.value?.templateId || freeTemplate.value)) || draft.value.templates[0])
const selected = ref(''), error = ref(''), preview = ref(false), library = ref(false)
const item = computed(() => layout.value.items.find(i => i.id === selected.value))
const resolved = computed(() => props.templateMode ? layout.value : resolveLayout(layout.value, board.value))
const link = computed(() => item.value && bindingOf(board.value, item.value))
function setSlot(checked) {
  if (checked) item.value.slot = true
  else delete item.value.slot
}
const candidates = computed(() => draft.value.boards.filter(b => b.templateId === layout.value.id && b.bindings?.some(l => l.plc?.variable)))
const typography = computed(() => !['bar','line'].includes(item.value?.type))
const uses = id => draft.value.boards.filter(b => b.templateId === id).length
const templateName = id => labels.value.get(id)
function layerLabel(i) {
  if (i.plc) return i.plc.variable ? i.plc.deviceId + ' / ' + i.plc.variable : '请选择 PLC 变量'
  if (i.type === 'text') return i.text
  if (i.type === 'line') return ''
  const fields={...SOURCES,...target.value.fields}
  return Object.hasOwn(fields, i.source) ? fields[i.source] : i.source
}
const sample = computed(() => ({ name: target.value.name, id: target.value.id, state: target.value.moving ? '行驶中' : '静态预览',
  reading:target.value.kind==='photoelectric' || target.value.offset==null?null:target.value.offset+' mm',
  value:target.value.kind==='photoelectric'?null:target.value.offset, partId:target.value.partId, host:target.value.parent || target.value.vehicleId || target.value.equipmentId, lineId:target.value.lineId,
  zone: 'A 区入口', load: 1, progress: 68, length: target.value.length ?? 1200, offset: target.value.offset ?? 200 }))
const area = ref({ w: 400, h: 300 })
const zoom = computed(() => Math.max(.1, Math.min(2, (area.value.w - 42) / layout.value.width, (area.value.h - 44) / layout.value.height)))
let observer
onMounted(() => {
  dialog.value.showModal()
  observer = new ResizeObserver(([entry]) => { area.value = { w: entry.contentRect.width, h: entry.contentRect.height } })
  observer.observe(stage.value)
})
onBeforeUnmount(() => { observer?.disconnect(); dialog.value?.close() })
watch(layout, () => { selected.value = ''; preview.value = false })
function setMode(mode) {
  board.value.mode=mode
  if (mode==='near') board.value.distanceMm ??= 1500
}
function defaultTemplate() {
  if (target.value.subId || target.value.parent || target.value.equipmentId || target.value.payloadId || target.value.station) {
    if (draft.value.templates.some(t => t.id === 'model-info')) return 'model-info'
  }
  const wanted = target.value.moving ? 'car' : 'track'
  return draft.value.templates.find(t => t.id === wanted)?.id || draft.value.templates[0].id
}
function chooseTarget(key) {
  filter.value=''
  targetKey.value = key
  freeTemplate.value = defaultTemplate()
  boardId.value = boards.value[0]?.id || ''
  selected.value = ''
}
function addBoard() {
  if (target.value.dormant) return
  const b = createBoard(draft.value, target.value, layout.value.id)
  draft.value.boards.push(b)
  boardId.value = b.id
}
// 首次打开直接给出一块可编辑草稿，取消不写入地图。
if (props.templateMode) {
  if (props.preset) {
    const template = starterTemplates()[1]
    template.items.push(makeItem('text','l3',{text:'读数',y:104,w:54,color:'#aec1da'}),
      makeItem('field','v3',{source:'reading',x:73,y:104,w:147,align:'right'}))
    draft.value.templates.push({ ...template, id:'model-info', name:'模型与机构', height:140 })
    useTemplate('model-info')
  } else if (!props.templateId) newTemplate()
} else if (!boards.value.length && (props.initial || !draft.value.boards.length)) addBoard()
const initialDraft = copy(draft.value)
const exitDialog = ref(null)
function requestClose() {
  if (JSON.stringify(initialDraft) === JSON.stringify(draft.value)) emit('close')
  else exitDialog.value.showModal()
}
function removeBoard() {
  if (board.value.bindings?.length && !window.confirm('移除此牌将清除它的变量绑定，是否继续？')) return
  freeTemplate.value = layout.value.id
  draft.value.boards = draft.value.boards.filter(b => b.id !== boardId.value)
  boardId.value = boards.value[0]?.id || ''
}
// 切换模板时保留草稿，不能因控件 ID 碰巧相同而绑定到新模板。
const cached = new WeakMap()
function changeTemplate(select) {
  if (board.value?.bindings?.length && !window.confirm('更换模板后，当前牌的原有绑定将不再使用。继续吗？')) {
    select.value = layout.value.id
    return
  }
  useTemplate(select.value)
}
function useTemplate(id) {
  const b = board.value
  if (b && b.templateId !== id) {
    if (!cached.has(b)) cached.set(b, new Map())
    const saved = cached.get(b)
    saved.set(layout.value, b.bindings)
    const dest = draft.value.templates.find(t => t.id === id)
    const restored = saved.get(dest)
    delete b.bindings
    if (restored?.length) b.bindings = restored
    b.templateId = id
  }
  freeTemplate.value = id
}
function newTemplate(seed) {
  const id = nextId(draft.value.templates, 't')
  draft.value.templates.push({ ...(seed || { ...starterTemplates()[0], name: '新模板 ' + id, items: [] }), id })
  useTemplate(id)
}
function duplicate() {
  newTemplate({ ...copy(layout.value), name: layout.value.name.slice(0, 44) + ' 副本' })
}
function removeTemplate(id) {
  if (uses(id) || draft.value.templates.length === 1) return
  draft.value.templates = draft.value.templates.filter(t => t.id !== id)
  if (freeTemplate.value === id) freeTemplate.value = draft.value.templates[0].id
}
function exportLayout() {
  try {
    const safe = validateSigns({ templates: [layout.value], boards: [] }, [])
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' }))
    a.download = layout.value.name + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    error.value = ''
  } catch (e) { error.value = e.message }
}
async function importLayout(e) {
  const input = e.target, data = input.files?.[0]
  if (!data) return
  try {
    const raw = JSON.parse(await data.text())
    if (raw.templates?.length !== 1 || raw.boards?.length !== 0) throw new Error('请选择单个信息牌模板')
    const doc = validateSigns(raw, [])
    if (!layout.value.items.length && !props.doc.templates.some(t => t.id === layout.value.id)) {
      Object.assign(layout.value, doc.templates[0], { id:layout.value.id })
    } else newTemplate(doc.templates[0])
    error.value = ''
  } catch { error.value = '导入失败，请选择从设计器导出的单个模板 JSON。' }
  input.value = ''
}
function resize(key, e) {
  const el = e.target
  el.value = layout.value[key] = clamp(Math.round(el.valueAsNumber || layout.value[key]), Number(el.min), Number(el.max))
  layout.value.items.forEach(i => fitItem(i, layout.value))
}
function addItem(type, pos) {
  const t = layout.value
  const i = makeItem(type, nextId(t.items, 'i'))
  if (pos) Object.assign(i, pos)
  else {
    const bottom = Math.max(0, ...t.items.map(v => v.y + v.h))
    i.y = bottom + 8
    if (i.y + i.h + 8 > t.height) t.height = Math.min(480, i.y + i.h + 8)
  }
  fitItem(i, t)
  t.items.push(i)
  selected.value = i.id
  preview.value = false
}
function drop(e) {
  if (!props.templateMode) return
  const type = e.dataTransfer.getData('text/plain')
  if (!Object.hasOwn(TYPES, type)) return
  const rect = frame.value.getBoundingClientRect()
  addItem(type, { x: (e.clientX - rect.left) / zoom.value, y: (e.clientY - rect.top) / zoom.value })
}
function geometry(patch) {
  if (item.value) fitItem(Object.assign(item.value, patch), layout.value)
}
function setGeometry(k, e) {
  if (Number.isFinite(e.target.valueAsNumber)) geometry({ [k]: e.target.valueAsNumber })
  e.target.value = item.value[k]
}
function removeItem() {
  const count = draft.value.boards.filter(b => b.templateId === layout.value.id && bindingOf(b, item.value)).length
  if (count && !window.confirm('删除此控件会同时移除 ' + count + ' 块牌上的对应绑定，是否继续？')) return
  for (const b of draft.value.boards) {
    if (b.templateId === layout.value.id) setBinding(b, selected.value, null)
  }
  layout.value.items = layout.value.items.filter(i => i.id !== selected.value)
  selected.value = ''
  error.value = ''
}
function reorder(front) {
  const items = layout.value.items, i = item.value
  items.splice(items.indexOf(i), 1)
  if (front) items.push(i)
  else items.unshift(i)
}
function keyDown(e) {
  if (!props.templateMode || !item.value || preview.value || e.target.closest('input,select,textarea')) return
  if (e.key === 'Delete') removeItem()
  const delta = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] }[e.key]
  if (!delta) return
  e.preventDefault()
  geometry({ x: item.value.x + delta[0], y: item.value.y + delta[1] })
}
function apply() {
  const empty = draft.value.templates.find(t => !t.items.length && !props.doc.templates.some(old => old.id === t.id && !old.items.length))
  if (empty) {
    error.value = '模板「' + empty.name + '」还没有控件。请添加控件，或在模板库中删除空模板。'
    return
  }
  for (const b of draft.value.boards) {
    const missing = b.bindings?.find(l => l.plc && (!l.plc.deviceId.trim() || !l.plc.variable.trim()))
    if (!missing) continue
    const t = draft.value.templates.find(t => t.id === b.templateId)
    const index = t.items.findIndex(i => i.id === missing.id)
    error.value = '请为「' + props.targets.find(t => t.key === b.target)?.name + ' · ' + t.name + '」第 ' + (index + 1) + ' 层选择设备和变量，或清除绑定。'
    if (b === board.value) selected.value = missing.id
    return
  }
  try { emit('apply', validateSigns(draft.value, props.targets)) }
  catch (e) { error.value = e.message }
}
</script>
<style scoped>
.sd-matches{display:grid;gap:5px;max-height:160px;overflow:auto}
.sd-matches .sd-link{padding:6px;text-align:left;background:var(--bg-subtle);border:1px solid var(--line);border-radius:6px;overflow-wrap:anywhere}
.sd-matches .sd-link:hover,.sd-matches .sd-link[aria-pressed=true]{background:var(--accent-soft)}
.sd{width:min(1160px,96vw);height:min(800px,94vh);max-height:none;max-width:none;padding:0;border:1px solid var(--line);border-radius:15px;color:var(--text);background:var(--surface);box-shadow:0 20px 70px #06152f44;overflow:hidden}
.sd[open]{display:flex;flex-direction:column}.sd::backdrop{background:#08152b82}
.sd header,.sd-row,.sd-palette,.sd-actions,.sd-check{display:flex;align-items:center;gap:7px}
.sd header{padding:13px 18px;border-bottom:1px solid var(--line);font-size:12px;gap:12px;flex-wrap:wrap;color:var(--muted)}
.sd header strong{color:var(--text);font-size:17px}.sd-actions{margin-left:auto}
.sd-grid{display:grid;grid-template-columns:240px minmax(0,1fr) 268px;flex:1;min-height:0}
.sd aside,.sd main{min-width:0;display:flex;flex-direction:column;gap:12px;padding:16px;overflow:auto}
.sd main{margin:0;background:var(--bg-subtle);border-inline:1px solid var(--line);align-items:stretch;width:auto}
.sd h3{font-size:14px;margin:0;font-weight:650}.sd h3:not(:first-child){border-top:1px solid var(--line);padding-top:14px}
.sd label,.sd p,.sd-tools,.sd-library{color:var(--muted);font-size:12px;margin:0;line-height:1.55}
.sd label:not(.sd-check){display:grid;gap:4px;min-width:0;grid-template-columns:minmax(0,1fr)}.sd-row>label{flex:1}.sd aside>*{flex-shrink:0}
.sd input:not([type=checkbox]),.sd select,.sd textarea{display:block;width:100%;min-width:0;border:1px solid var(--line-strong);background:var(--surface);color:var(--text);font:inherit;font-size:13px;padding:6px 8px;border-radius:6px;box-sizing:border-box;min-height:32px}
.sd input[type=color]{padding:2px;cursor:pointer}.sd input[hidden]{display:none}.sd input[type=checkbox]{width:15px;height:15px;accent-color:var(--accent);margin:0}
.sd-row{justify-content:space-between}.sd .mode{display:grid;grid-template-columns:1fr 1fr}.sd .mode button{min-width:0}.sd .btn{white-space:nowrap}.sd-check{white-space:nowrap}
.sd select{appearance:auto}.sd .sd-caption{overflow-wrap:anywhere;margin-top:-6px;color:var(--text-2)}
.sd-link{background:none;color:var(--accent-text);border:none;font-size:12px;cursor:pointer;padding:3px 0;flex-shrink:0}
.sd-library{display:grid;gap:8px}.sd-library span{overflow-wrap:anywhere}
.sd-palette{flex-wrap:wrap}.sd-palette button{border:1px solid var(--line-strong);padding:6px 10px;font-size:12px;color:var(--text-2);border-radius:6px;background:var(--surface);cursor:grab}
.sd-palette button:hover{color:var(--accent-text);border-color:var(--accent-border)}
.sd-stage{min-height:230px;flex:1;display:grid;place-items:center;overflow:hidden;background-color:var(--bg);background-image:radial-gradient(var(--line-strong) 1px,transparent 1px);background-size:16px 16px;border-radius:10px;border:1px solid var(--line)}
.sd-error{font-size:13px;padding:8px 16px;background:var(--bg);color:var(--danger-text,#d04747)}.sd p.sd-shared{color:var(--accent-text)}
@media(max-width:890px){.sd-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);overflow:auto}.sd main{grid-column:1/-1;grid-row:1;min-height:410px}.sd aside{overflow:visible}.sd .sd-props{border-left:1px solid var(--line)}}
@media(max-width:510px){.sd-grid{display:block}.sd header span{display:none}.sd header{padding:10px}.sd .sd-actions{gap:4px}.sd main{min-height:460px}}
</style>
