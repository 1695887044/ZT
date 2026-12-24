<template>
  <div class="view-stack plc">
    <div v-if="error" class="banner err" role="alert">{{ failedSource ? '上次保存失败 · ' : '' }}{{ error }}<span class="spacer"></span><button class="btn small" :disabled="busy" @click="loadConfig">重新载入</button></div>
    <div v-else-if="corrected && dirty" class="banner" role="status">当前设备已通过离线校验，请重新保存配置。</div>
    <div v-if="!draft && !error" class="card card-body">正在加载通讯配置…</div>
    <fieldset v-if="draft" :disabled="busy" class="view-stack">
      <section class="card project-config">
        <div class="toolbar">
          <strong>{{ pageProjectName }}</strong>
          <span class="badge" :class="dirty ? 'warn' : 'muted'">{{ dirty ? '待保存' : applied ? '与后台一致' : hasSaved ? '已保存 · 未应用' : '未保存' }}</span>
          <span v-if="pendingPaste" class="badge warn">{{ pendingPaste }} 台有待追加文本 · 保存时不包含</span>
          <span v-if="pageProjectId !== editingId" class="badge blue" data-page-project-badge>正在查看{{ pageProjectId === collectionProjectId ? '后台采集项目' : '指定项目' }}配置，不影响编辑项目</span>
          <span class="spacer"></span>
          <label class="check"><input type="checkbox" v-model="draft.enabled" />启用 PLC 只读采集</label>
          <button class="btn" @click="loadConfig">重新载入</button>
          <button class="btn primary" data-save-plc :disabled="!dirty && hasSaved" @click="save">保存配置</button>
        </div>
        <div class="toolbar collection-row">
          <span class="note">保存只更新本项目。{{ isPageRunning ? '应用后更新当前 PLC 连接。' : '切换前，后台继续使用原项目。' }}</span>
          <span class="spacer"></span>
          <button class="btn" data-activate-plc :disabled="dirty || !hasSaved || !running || !!collectionError || applied || switching" @click="ask">
            {{ isPageRunning ? '应用已保存配置' : '切换采集到此项目' }}
          </button>
        </div>
      </section>
      <ProjectDialog v-if="confirmation" :title="confirmation.same ? '应用通讯配置' : '切换后台采集项目'"
        :busy="switching" :action="confirmation.same ? '确认应用' : '确认切换'" :error="switchError"
        @submit="confirmSwitch" @close="confirmation = null">
        <p v-if="!confirmation.same">将停止「{{ confirmation.from }}」的采集，断开当前设备与调试连接，切换到「{{ pageProjectName }}」。所有连接此服务的页面都会受影响。</p>
        <p v-else>将更新「{{ pageProjectName }}」的 PLC 采集设置。发生变化的设备将重新连接。</p>
        <strong>{{ draft.enabled ? '启用 ' + draft.sources.filter(s => s.enabled).length + ' 台 PLC 设备' : 'PLC 采集将关闭，TCP 报文监听保留' }}</strong>
      </ProjectDialog>
      <div v-if="!draft.sources.length" class="card welcome">
        <h3>添加通讯设备</h3>
        <p>选择协议配置连接，或用两个示例变量查看合并读。示例设备默认停用，预览不会连接设备。</p>
        <div class="choices">
          <section v-for="p in protocols" :key="p.id">
            <h4>{{ p.displayName }}</h4>
            <p>{{ p.editor?.addressHint || '通过 JSON 配置连接参数。' }}</p>
            <div class="btn-row">
              <button class="btn primary" @click="add(p)">＋ 添加 {{ p.displayName }}</button>
              <button class="btn" v-if="p.editor?.example?.length" @click="add(p, true)">试用 {{ p.editor.example.map(v => v.address).join(' / ') }}</button>
            </div>
          </section>
        </div>
      </div>
      <div class="workspace" v-else>
        <aside class="card sources">
          <div class="card-head"><h3>通讯设备</h3><span class="badge muted">{{ draft.sources.length }}</span></div>
          <div class="source-list">
            <button v-for="(s, i) in draft.sources" :key="i" class="source" :class="{ chosen: selected === i }" @click="selected = i">
              <span><b>{{ s.name || s.id || '未命名' }}</b><small :class="{ good: deviceOf(s)?.online }">{{ stateOf(s) }}</small></span>
              <span>{{ protocolOf(s)?.displayName || s.protocol }} · {{ s.variables.length }} 点</span>
              <span v-if="paste[i]?.trim()" class="badge warn">粘贴待追加</span>
              <span class="mono">{{ s.options.ip || s.id }}</span>
            </button>
          </div>
          <div class="add-list">
            <button v-for="p in protocols" :key="p.id" class="btn" @click="add(p)">＋ {{ p.displayName }}</button>
          </div>
        </aside>
        <div class="view-stack right" v-if="current">
          <section class="card">
            <div class="card-head">
              <h3>连接参数</h3><span class="badge blue">{{ protocol?.displayName || current.protocol }}</span>
              <button class="link" :aria-expanded="settingsOpen" @click="settingsOpen = !settingsOpen">{{ settingsOpen ? '收起 ▴' : '编辑连接 ▾' }}</button>
              <span class="spacer"></span>
              <label class="check"><input type="checkbox" v-model="current.enabled" />启用设备</label>
              <button class="btn small ghost" @click="removeSource">删除设备</button>
            </div>
            <div class="card-body" :class="{ compact: !settingsOpen }">
              <div v-if="settingsOpen" class="params">
                <label>设备名称<input v-model="current.name" placeholder="设备名称" /></label>
                <label title="设备 ID 用于关联监控绑定，修改后需重新绑定">设备 ID<input v-model="current.id" /></label>
                <label>采样周期 (ms)<input v-model.number="current.intervalMs" type="number" min="50" max="60000" /></label>
                <template v-for="field in fields" :key="field.key">
                  <label>{{ field.label }}
                    <select v-if="field.choices" :value="current.options[field.key] ?? field.defaultValue" @change="current.options[field.key] = $event.target.value">
                      <option v-for="(label, key) in field.choices" :key="key" :value="key">{{ label }}</option>
                    </select>
                    <input v-else :type="typeof field.defaultValue === 'number' ? 'number' : 'text'" :value="current.options[field.key] ?? field.defaultValue" @input="setOption(field, $event.target.value)" />
                  </label>
                </template>
              </div>
              <label class="json" v-if="settingsOpen && !protocol?.editor">通讯参数 JSON<textarea v-model="current.optionText" rows="4" /></label>
              <div class="footnote">
                <span v-if="!settingsOpen">{{ current.id }} · {{ current.options.ip || current.protocol }} · {{ current.intervalMs }} ms</span>
                <button class="link" v-if="settingsOpen && protocol?.editor?.fields.some(f => f.advanced)" @click="advanced = !advanced">{{ advanced ? '收起高级参数' : '高级参数' }} {{ advanced ? '▴' : '▾' }}</button>
                <span v-if="!current.enabled">设备已停用，可离线预览</span>
                <span v-else-if="!draft.enabled">总开关已关闭</span>
                <span v-else-if="!synced">待保存，暂不显示实时值</span>
                <span v-else-if="revisionMismatch">等待匹配的采样，若配置已在其他页面修改请重新载入</span>
                <span v-else>{{ stateOf(current) }} · {{ current.variables.length }} 个变量</span>
                <span class="spacer"></span>
                <button v-if="synced && live" class="link" @click="openMonitor">前往设备监控 →</button>
              </div>
              <p v-if="synced && live?.plc?.error" class="hint-line failure">{{ live.plc.error }}</p>
            </div>
          </section>
          <PlcVariables :key="pointKey" v-model:paste-text="paste[selected]" :points="current.variables" :types="protocol?.editor?.types" :samples="synced && current.enabled && draft.enabled ? live?.plc?.variables : []">
            <div class="help">{{ protocol?.editor?.addressHint }} 取消「合并读」可让该点独立读取。</div>
            <div class="read-plan" v-if="current.variables.length">
              <div class="failure" v-if="planError" role="alert">{{ planError }}</div>
              <span v-else-if="pending">正在校验读取计划…</span>
              <span v-else-if="!blocks">协议未提供离线分段预览</span>
              <template v-else>
                <button class="plan-toggle" @click="planOpen = !planOpen" :aria-expanded="planOpen">
                  <strong>合并读预览</strong>
                  <span>{{ current.variables.length }} 个变量 → 每轮 <b>{{ blocks.length }}</b> 次读取</span>
                  <span v-if="current.variables.length > blocks.length" class="saving">减少 {{ current.variables.length - blocks.length }} 次往返</span>
                  <span class="spacer"></span>{{ planOpen ? '收起 ▴' : '查看范围 ▾' }}
                </button>
                <div v-if="planOpen" class="segments">
                  <div v-for="(block, i) in blocks" :key="i" class="segment">
                    <b>{{ block.area }}</b><code>{{ block.start }}{{ block.count > 1 ? ' – ' + (block.start + block.count - 1) : '' }}</code>
                    <span>{{ block.count }} {{ block.unit }}</span><span>{{ block.variables.join('、') }}</span>
                  </div>
                </div>
              </template>
            </div>
          </PlcVariables>
          <span class="note">监控按设备 ID 和变量名绑定。更改后请核对 3D 遥测映射。预览按正常轮询计算，跨过的地址也需允许读取。</span>
        </div>
      </div>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, toRefs, watch } from 'vue'
import { get, post, put } from '../api'
import { store, showToast } from '../store'
import { editSource, newSource, packSource } from '../plcEditor'
import { usePlcDraft } from '../plcDrafts.js'
import PlcVariables from '../components/PlcVariables.vue'
import ProjectDialog from '../twin/ProjectDialog.vue'
import { editingId, pageProjectId, pageProjectName, collectionProjectId, projectUrl, running, collectionError, refreshCollection, isPageRunning, activate, switching } from '../platform/projects.js'

const project = pageProjectId.value
const configUrl = projectUrl('/api/plc/config', project)
const { state, dirty, pendingPaste, unsaved, syncDraft } = usePlcDraft(project)
const { draft, protocols, version, original, revisions, selected, hasSaved, paste, busy, error, failedSource, corrected } = toRefs(state)
const confirmation = ref(null), switchError = ref('')
const applied = computed(() => isPageRunning.value && !running.value.error && version.value === running.value.version && hasSaved.value)
function ask() {
  switchError.value = ''
  confirmation.value = { from: running.value.name, same: isPageRunning.value, run: running.value.run, version: version.value }
}
async function confirmSwitch() {
  const target = confirmation.value
  try {
    await activate(project, target.version, target.run)
    confirmation.value = null
    showToast('已应用「' + pageProjectName.value + '」的采集配置')
  } catch (e) {
    switchError.value = e.message
    await refreshCollection()
  }
}

const emit = defineEmits(['navigate'])
const settingsOpen = ref(true)
function openMonitor() {
  store.pendingMonitorDevice = live.value.key
  emit('navigate', 'monitor')
}
const advanced = ref(false)
const blocks = ref(null), pending = ref(false), planError = ref(''), planOpen = ref(true)
const pointKey = ref(0)
const current = computed(() => draft.value?.sources[selected.value])
const protocolOf = s => protocols.value.find(p => p.id === s?.protocol)
const protocol = computed(() => protocolOf(current.value))
const fields = computed(() => protocol.value?.editor?.fields.filter(f => advanced.value || !f.advanced) || [])
const devices = computed(() => new Map(store.devices.filter(d => d.plc).map(d => [d.key, d])))
const deviceOf = s => applied.value && !dirty.value ? devices.value.get('plc:' + s?.id) : null
const revisionMismatch = computed(() => {
  const d = deviceOf(current.value)
  return d && d.plc.revision !== revisions.value.get(current.value.id)
})
const live = computed(() => revisionMismatch.value ? null : deviceOf(current.value))
const saved = computed(() => original.value ? JSON.parse(original.value) : null)
const synced = computed(() => current.value && saved.value?.enabled === draft.value.enabled &&
  saved.value.sources.some(s => s.id === current.value.id && JSON.stringify(s) === JSON.stringify(current.value)))
function stateOf(s) {
  if (dirty.value || !applied.value) return '未应用'
  if (!draft.value.enabled || !s.enabled) return '停用'
  const d = deviceOf(s)
  if (!d) return '待连接'
  return d.online ? '在线' : d.connected ? '部分异常' : '离线'
}
function setOption(field, text) {
  current.value.options[field.key] = typeof field.defaultValue === 'number' && text !== '' ? Number(text) : text
}
function add(p, example = false) {
  const list = draft.value.sources
  list.push(newSource(p, list, example))
  selected.value = list.length - 1
}
function removeSource() {
  const extra = paste.value[selected.value]?.trim() ? '及待追加的粘贴文本' : ''
  if (!window.confirm('从草稿移除设备「' + (current.value.name || current.value.id) + '」及其变量' + extra + '？保存后生效。')) return
  if (failedSource.value === current.value) resetError()
  // 粘贴内容跟随设备行，修改设备 ID 时不会串到其他设备，也不会进入保存请求。
  paste.value.splice(selected.value, 1)
  draft.value.sources.splice(selected.value, 1)
  selected.value = Math.max(0, Math.min(selected.value, draft.value.sources.length - 1))
}
function apply({ config, version: revision, revisions: ids }) {
  version.value = revision
  revisions.value = new Map(config.sources.map((s, i) => [s.id, ids[i]]))
  draft.value = { enabled: config.enabled, sources: config.sources.map(s => editSource(s, protocols.value)) }
  original.value = JSON.stringify(draft.value)
  selected.value = Math.max(0, Math.min(selected.value, draft.value.sources.length - 1))
  syncDraft()
}
function resetError() {
  error.value = ''
  failedSource.value = null
  corrected.value = false
}
async function loadConfig() {
  if (unsaved.value && !window.confirm('重新载入将放弃本项目未保存的通讯配置和待追加的粘贴文本，继续吗？')) return
  resetError()
  busy.value = true
  try {
    const res = await get(configUrl)
    hasSaved.value = res.saved
    protocols.value = res.protocols
    paste.value = []
    apply(res)
  } catch (e) { error.value = e.message }
  finally { busy.value = false }
}
async function save() {
  resetError()
  busy.value = true
  try {
    const config = { enabled: draft.value.enabled, sources: draft.value.sources.map(s => {
      try { return packSource(s) } catch (e) { throw Error('设备 ' + s.id + ' · ' + e.message) }
    }) }
    apply(await put(configUrl, { version: version.value, config }))
    hasSaved.value = true
    showToast('项目配置已保存，后台采集未切换' + (pendingPaste.value ? '。待追加文本仍保留在草稿中。' : ''))
  } catch (e) {
    error.value = e.message
    // 仅设备级校验失败可由该设备的新预览解除。项目版本冲突、网络及写盘错误继续保留。
    failedSource.value = draft.value.sources.find(s => e.message.startsWith('设备 ' + s.id + ' · ')) || null
  }
  finally { busy.value = false }
}
watch(current, () => {
  settingsOpen.value = !synced.value
  advanced.value = false
  planOpen.value = true
  pointKey.value++
}, { immediate: true })
watch(current, (source, _, onCleanup) => {
  blocks.value = null
  planError.value = ''
  corrected.value = false
  pending.value = !!source?.variables.length
  if (!pending.value) return
  let stale = false
  const timer = setTimeout(async () => {
    try {
      const data = await post('/api/plc/preview', packSource(source))
      if (stale) return
      blocks.value = data.blocks
      if (failedSource.value === source) {
        resetError()
        corrected.value = true
      }
    } catch (e) { if (!stale) planError.value = e.message }
    finally { if (!stale) pending.value = false }
  }, 280)
  onCleanup(() => { clearTimeout(timer); stale = true })
}, { deep: true, immediate: true })
onMounted(() => {
  if (!draft.value) loadConfig()
})
</script>

<style scoped>
fieldset { min-width: 0; border: 0; padding: 0; margin: 0 }
.toolbar, .check, .footnote, .plan-toggle { display: flex; gap: 10px; align-items: center; flex-wrap: wrap }
.toolbar { padding: 12px 18px }
.project-config strong { font-size: 15px; overflow-wrap: anywhere }
.collection-row { border-top: 1px solid var(--line); background: var(--bg-subtle) }
.collection-row .btn { color: var(--accent-text) }
.check { cursor: pointer; font-size: 13px; font-weight: 600; gap: 7px }
.check input { width: 16px; height: 16px; margin: 0; accent-color: var(--accent); cursor: pointer }
.note, .footnote, .help, .segment { font-size: 12px; color: var(--muted); line-height: 1.65 }
.welcome { padding: 26px }
.welcome h3, .choices h4 { margin: 0; font-size: 16px }
.welcome p { margin: 8px 0 20px; line-height: 1.7; color: var(--muted); font-size: 13px }
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(316px,100%),1fr)); gap: 16px }
.choices section { border: 1px solid var(--line); border-radius: 10px; background: var(--bg-subtle); padding: 20px; display: flex; flex-direction: column }
.choices .btn-row { margin-top: auto }
.workspace { display: grid; grid-template-columns: 206px minmax(0,1fr); gap: 16px; align-items: start }
.source-list, .add-list { padding: 9px; display: grid; gap: 6px }
.source-list { max-height: 54vh; overflow: auto }
.add-list { border-top: 1px solid var(--line-2); padding: 12px }
.source { background: none; border-radius: 9px; padding: 12px; color: var(--muted); text-align: left; display: grid; gap: 5px; min-width: 0; font-size: 12px; border: 1px solid transparent }
.source:hover { background: var(--bg-hover) }
.source.chosen { border-color: var(--accent-border); background: var(--accent-soft) }
.source span { display: flex; align-items: center; gap: 5px; min-width: 0; justify-content: space-between; overflow-wrap: anywhere }
.source b { color: var(--text); font-size: 14px }
.source.chosen b, .link { color: var(--accent-text) }
.source small { flex-shrink: 0; font-size: 11px }
.good, .saving { color: var(--ok-text) }
.params { display: grid; grid-template-columns: repeat(auto-fit, minmax(136px,1fr)); gap: 12px }
.params label, .json { display: grid; gap: 5px; font-size: 12px; color: var(--text-2); min-width: 0 }
.params input, .params select { width: 100% }
.json, .footnote { margin-top: 12px }
.compact { padding: 10px 18px }
.compact .footnote { margin-top: 0 }
.link, .plan-toggle { border: 0; padding: 0; background: none; font-size: 12px; cursor: pointer }
.help { padding: 10px 18px }
.read-plan { background: var(--accent-soft); color: var(--accent-text); padding: 12px 18px; font-size: 12px }
.plan-toggle { width: 100%; color: inherit; font-size: 12px }
.plan-toggle strong { font-size: 13px }
.plan-toggle b { font-size: 14px }
.segments { display: grid; gap: 7px; margin-top: 9px; max-height: 158px; overflow-y: auto }
.segment { display: grid; grid-template-columns: 108px 122px 80px 1fr; gap: 12px; color: var(--text-2); align-items: baseline; overflow-wrap: anywhere }
.segment code { text-align: center; border: 1px solid var(--accent-border); color: var(--accent-text); background: var(--surface) }
.failure { color: var(--err-text); overflow-wrap: anywhere }
@media(max-width:1150px) {
  .workspace { grid-template-columns: minmax(0,1fr) }
  .sources { display: flex; flex-wrap: wrap; align-items: center }
  .sources .card-head { display: none }
  .source-list { flex: 1; display: flex; overflow-x: auto; min-width: 190px }
  .source { min-width: 170px; padding: 8px }
  .source .mono { display: none }
  .add-list { border: 0 }
  .collection-row .note { flex: 1 1 230px }
}
@media(max-width:640px) {
  .segment { grid-template-columns: auto 1fr auto }
  .segment span:last-child { grid-column: 1 / -1 }
  .add-list { display: flex; flex-wrap: wrap }
}
</style>
