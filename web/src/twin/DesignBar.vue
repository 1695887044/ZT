<template>
  <div class="design-bar">
    <div class="path">
      <a href="#/projects">{{ current?.projectName || '项目与方案' }}</a><span>/</span>
      <strong>{{ current?.name || '临时地图' }}</strong>
      <span v-if="current">V{{ current.version }}</span>
      <span v-if="dirty" class="dirty">{{ current && current.version < current.revision ? '历史版本待保存' : '未保存' }}</span>
      <span v-else-if="current" class="saved">已存至服务端</span>
      <span v-if="contextBadge" class="context-badge" data-context-badge>{{ contextBadge }}</span>
    </div>
    <label v-if="!hideSpeed">仿真速度 <input aria-label="仿真速度" type="number" min="1" max="10000" step="any" :value="speed" @change="changeSpeed" /> mm/s</label>
    <label v-if="delayValue !== null && delayLines.length > 1">线路
      <select data-delay-line aria-label="直播延时线路" :value="delayLine" @change="emit('select-line', $event.target.value)">
        <option v-for="line in delayLines" :key="line.id" :value="line.id">{{ line.name }}</option>
      </select>
    </label>
    <label v-if="delayValue !== null" class="delay-label" :title="delayLine ? '补偿切轨进轨读卡位置偏差，随方案保存' : '调整案例回放的画面延时'">{{ delayLine ? '线路延时' : '案例延时' }} <input :aria-label="delayLine ? '线路延时' : '案例延时'" data-toolbar-delay type="number" min="0" :max="maxDelay" step="0.1" :value="delayValue" @change="changeDelay" /> 秒</label>
    <div class="btn-row">
      <button class="btn small" :disabled="saving" @click="exportCurrent">{{ dirty || !current ? '导出草稿' : '导出已保存 V' + current.version }}</button>
      <button v-if="current && dirty" class="btn small" :disabled="saving" @click="save(false, true)">保存后导出</button>
      <button class="btn small" :class="{ primary: !current }" :disabled="saving || loading" @click="chooseTarget">{{ current ? '另存为' : '存为方案' }}</button>
      <button v-if="current" class="btn small primary" :disabled="saving || !dirty" @click="save(false)">{{ saving ? '保存中…' : '保存方案' }}</button>
    </div>
    <div v-if="error && !dialog" role="alert" class="bar-error">{{ error }}</div>
    <ProjectDialog v-if="dialog" :title="current ? '另存为独立方案' : '存为方案'" :error="error" :busy="saving" action="保存并打开" @close="dialog = false; error = ''" @submit="save(true)">
      <label>所属项目<select v-model="targetId" aria-label="所属项目">
        <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        <option value="">＋ 新建项目</option>
      </select></label>
      <label v-if="!targetId">项目名称<input v-model.trim="projectName" required maxlength="80" /></label>
      <label>方案名称<input v-model.trim="name" autofocus required maxlength="80" /></label>
      <p>保存当前地图、轨道与车型关联、车身标识、信息牌、负载绑定、天车参数、设备设计、运行属性、线路延时和仿真速度。后续修改只影响新方案。</p>
    </ProjectDialog>
  </div>
</template>
<script setup>
import { ref } from 'vue'
import ProjectDialog from './ProjectDialog.vue'
import { current, dirty, saving, listProjects, selectedProject, snapshot, speed, saveDocument, downloadDesign } from './editorSession.js'
import { maxDelay } from '../motion/registry.js'
const props = defineProps({
  hideSpeed: Boolean,
  delayLine: String,
  delayLines: { type: Array, default: () => [] },
  contextBadge: { type: String, default: '' },
  delayValue: { type: Number, default: null }
})
const emit = defineEmits(['change-delay', 'select-line'])
const loading = ref(false), dialog = ref(false), projects = ref([]), error = ref('')
const targetId = ref(''), name = ref(''), projectName = ref('')
function changeSpeed(event) {
  const input = event.target
  if (!input.value || !input.validity.valid) {
    input.value = speed.value
    error.value = '请输入 1 至 10000 mm/s 的仿真速度。'
    return
  }
  speed.value = input.valueAsNumber
  error.value = ''
}
function changeDelay(event) {
  const input = event.target
  if (!input.value || !input.validity.valid) {
    input.value = props.delayValue
    error.value = '请输入 0 至 ' + maxDelay + ' 秒的线路延时，最多保留一位小数。'
    return
  }
  error.value = ''
  emit('change-delay', input.valueAsNumber)
}
function exportCurrent() {
  try { downloadDesign({ name: '临时地图', ...current.value, document: snapshot() }, dirty.value || !current.value) }
  catch (e) { error.value = e.message }
}
async function chooseTarget() {
  error.value = ''; loading.value = true
  try {
    projects.value = await listProjects()
    const preferred = current.value?.projectId || selectedProject.value
    targetId.value = (projects.value.find(p => p.id === preferred) || projects.value[0])?.id || ''
    projectName.value = ''
    name.value = current.value ? current.value.name.slice(0, 75) + ' 副本' : ''
    dialog.value = true
  } catch (e) { error.value = e.message }
  finally { loading.value = false }
}
async function save(asNew, exportSaved = false) {
  error.value = ''
  const p = projects.value.find(p => p.id === targetId.value)
  try {
    const saved = await saveDocument(asNew ? { name: name.value, projectId: p?.id, projectName: p?.name || projectName.value } : null)
    dialog.value = false
    if (exportSaved && saved) downloadDesign(saved)
  } catch (e) { error.value = e.message }
}
</script>
<style scoped>
.design-bar, .path, label { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--muted); font-size: 12px; }
.design-bar { border-bottom: 1px solid var(--line); padding: 9px 17px; column-gap: 18px; }
.path { margin-right: auto; min-width: 0; overflow-wrap: anywhere; }
.path strong, .path a { font-size: 13px; }
.path strong { color: var(--text); }
.path a { color: var(--accent-text); text-decoration: none; }
.path a:hover { text-decoration: underline; }
.context-badge { padding: 2px 8px; border-radius: 5px; background: var(--warn-soft); color: var(--warn-text); font-size: 11px; font-weight: 600; }
.design-bar > label select { max-width: 156px; height: 28px; }
.delay-label { color: var(--text-2); font-weight: 600; }
.dirty { color: var(--warn-text); }
.saved { color: var(--ok-text); }
input { width: 82px; height: 28px; padding: 3px 7px; font-variant-numeric: tabular-nums; }
.bar-error { color: var(--err-text); flex-basis: 100%; overflow-wrap: anywhere; }
</style>
