<template>
  <div class="project-page">
    <header class="toolbar">
      <div><h2>项目与方案</h2><p>{{ designsOnly ? '浏览其他项目不会切换编辑内容。' : '选择项目仅切换编辑内容。' }}后台采集请在「通讯配置」中手动切换。</p></div>
      <div class="btn-row">
        <button class="btn" :disabled="busy" @click="run(refresh)">刷新</button>
        <button v-if="!designsOnly" class="btn" :disabled="busy" @click="projectFileInput.click()">导入项目</button>
        <button v-if="!designsOnly" class="btn primary" :disabled="busy" @click="projectForm()">＋ 新建项目</button>
      </div>
      <input ref="projectFileInput" hidden type="file" accept=".json" aria-label="项目文件" @change="importFile($event, true)" />
      <input ref="designFileInput" hidden type="file" accept=".json" aria-label="方案文件" @change="importFile($event, false)" />
    </header>
    <div class="manage-tabs" role="tablist" aria-label="项目与方案视图">
      <button type="button" role="tab" class="manage-tab" :class="{ on: !designsOnly }" :aria-selected="!designsOnly" data-tab="projects" @click="setTab('projects')">项目概览</button>
      <button type="button" role="tab" class="manage-tab" :class="{ on: designsOnly }" :aria-selected="designsOnly" data-tab="designs" @click="setTab('designs')">方案管理</button>
    </div>
    <div v-if="error && !modal" role="alert" class="banner err">{{ error }}</div>
    <div v-if="created && created.id !== selectedProject" class="working" role="status" data-project-created>
      <span>「{{ created.name }}」已创建，当前草稿已保留。要切换到新项目吗？</span>
      <button class="btn small" @click="created = null">{{ current ? '留在' + current.projectName : '保留临时地图' }}</button>
      <button class="btn small" :disabled="busy" @click="selectProject(created.id)">切换到新项目</button>
    </div>
    <div v-if="current || dirty" class="working">
      <span>{{ current ? '正在编辑 ' + current.projectName + ' / ' + current.name : '临时地图' }}{{ dirty ? ' · 未保存' : '' }}</span>
      <button class="link-btn" @click="emit('navigate', 'mapeditor')">继续编辑 →</button>
      <button v-if="current" class="link-btn" :disabled="busy" @click="leaveDesign">关闭方案</button>
    </div>
    <div class="project-layout">
      <aside class="card directory" :class="{ 'design-picker': designsOnly }">
        <header><h3>全部项目 <small>{{ projects.length }}</small></h3>
          <input v-model.trim="search" :disabled="busy" type="search" placeholder="搜索项目、编号、客户或现场" aria-label="搜索项目" />
        </header>
        <div class="project-scroll">
          <button v-for="p in filtered" :key="p.id" class="project-item" :class="{ 'view-chosen': designsOnly && p.id === project?.id }" :disabled="busy" :aria-current="p.id === project?.id ? 'true' : undefined" @click="chooseListProject(p)">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18" /></svg>
            <span><b>{{ p.name }}</b><small>{{ [p.code,p.customer].filter(Boolean).join(' · ') || '更新于 ' + date(p.updated) }}</small></span>
            <small>{{ p.designs.length }} 套</small>
          </button>
          <p v-if="!filtered.length">{{ busy ? '正在载入…' : projects.length ? '没有匹配的项目' : '暂无项目' }}</p>
        </div>
      </aside>
      <section v-if="project" class="card details">
        <header v-if="!designsOnly" class="project-info">
          <div class="toolbar">
            <h2>{{ project.name }}</h2>
            <div class="btn-row">
              <button class="btn small" :disabled="busy" @click="selectProject(project.id) && emit('navigate', 'plc')">通讯配置</button>
              <button v-if="!designsOnly" class="btn small" :disabled="busy" data-project-properties @click="projectForm(project)">项目属性</button>
              <button v-if="!designsOnly" class="btn small" :disabled="busy" title="包含所有方案的最新保存版，不含未保存的草稿" @click="exportProject">导出已保存项目</button>
              <button v-if="!designsOnly" class="btn small ghost remove" :disabled="busy || running?.projectId === project.id" @click="remove()">删除项目</button>
            </div>
          </div>
          <div class="metadata">
            <span v-if="project.code">编号 <b>{{ project.code }}</b></span><span v-if="project.customer">客户 <b>{{ project.customer }}</b></span>
            <span v-if="project.site">现场 <b>{{ project.site }}</b></span><span>最近更新 {{ date(project.updated) }}</span>
          </div>
          <p v-if="project.note" class="note">{{ project.note }}</p>
        </header>
        <div class="toolbar design-title">
          <div><h3>{{ designsOnly ? project.name + ' · 方案列表' : '设计方案' }} <small>{{ project.designs.length }}</small></h3><p v-if="designsOnly" style="margin:4px 0 0">打开或新建方案时会切换编辑项目。</p></div>
          <div class="btn-row">
            <button class="btn" :disabled="busy" @click="designFileInput.click()">导入方案或地图</button>
            <button class="btn primary" :disabled="busy" @click="newDesign">＋ 新建方案</button>
          </div>
        </div>
        <article v-for="d in project.designs" :key="d.id" class="design-row" :data-design="d.id">
          <div>
            <h3>{{ d.name }} <small>V{{ d.revision }}</small></h3>
            <p>{{ d.lines }} 条线路 · {{ d.modules }} 件轨道 · {{ date(d.updated) }}</p>
          </div>
          <div class="btn-row">
            <button class="btn small" :disabled="busy" @click="open(d)">{{ current?.id === d.id ? '重新打开' : '打开设计' }}</button>
            <button class="btn small" :disabled="busy" title="复制服务端最新保存版" @click="copyDesign(d)">复制</button>
            <button class="btn small ghost" :disabled="busy" @click="history(d)">版本</button>
            <button class="btn small ghost" :disabled="busy" @click="rename(d)">重命名</button>
            <button class="btn small ghost" :disabled="busy" @click="exportDesign(d)">导出已保存 V{{ d.revision }}</button>
            <button class="btn small ghost remove" :disabled="busy" @click="remove(d)">删除</button>
          </div>
        </article>
        <div v-if="!project.designs.length" class="empty">
          <h3>创建第一套设计方案</h3>
          <p>可以从空白地图开始，也可以导入已有文件。每套方案单独保存线路、车辆和绑定。</p>
        </div>
      </section>
      <section v-else class="card empty">
        <template v-if="designsOnly && filtered.length"><h3>请选择项目查看方案</h3><p>在左侧选择项目即可浏览方案，当前编辑内容会保留。</p></template>
        <template v-else-if="filtered.length">
          <h3>请选择要管理的项目</h3><p>搜索仅筛选列表。点选项目后才会切换编辑内容。</p>
          <button v-if="search" class="link-btn" @click="search = ''">清除搜索</button>
        </template>
        <template v-else-if="projects.length"><h3>没有匹配的项目</h3><button class="link-btn" @click="search = ''">清除搜索</button></template>
        <template v-else-if="!busy && !error">
          <svg viewBox="0 0 84 60" width="84" height="60" fill="none" aria-hidden="true"><path d="M9 46V12a4 4 0 0 1 4-4h20l7 7h28a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H13a4 4 0 0 1-4-5Z" fill="var(--accent-soft)" stroke="var(--accent-border)" stroke-width="2"/><path d="M9 24h63M35 37h12m-6-6v12" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>
          <h3>新建项目，开始第一套设计</h3><p>同一个项目可以保存多套独立方案。复制方案后，修改副本不会影响原设计。</p>
          <button class="btn primary" @click="projectForm()">新建项目</button>
        </template>
        <template v-else><h3>{{ busy ? '正在读取项目…' : '项目服务暂不可用' }}</h3><button v-if="!busy" class="btn" @click="emit('navigate', 'mapeditor')">前往地图编辑</button></template>
      </section>
    </div>
    <ProjectDialog v-if="modal" :title="modal.title" :action="modal.action" :danger="modal.kind === 'remove'" :busy="busy" :error="error" @close="modal = null; error = ''" @submit="submit">
      <template v-if="modal.kind === 'project'">
        <label>项目名称<input v-model.trim="form.name" autofocus required maxlength="80" placeholder="例如 众驼一期生产线" /></label>
        <label>项目编号<input v-model.trim="form.code" maxlength="80" /></label>
        <label>客户<input v-model.trim="form.customer" maxlength="80" /></label>
        <label>现场<input v-model.trim="form.site" maxlength="80" /></label>
        <label>备注<textarea v-model="form.note" rows="2" maxlength="1000"></textarea></label>
        <p v-if="form.designs">将新建项目并导入 {{ form.designs.length }} 套方案。原项目保持不变。</p>
      </template>
      <template v-else-if="modal.kind === 'design'">
        <p>所属项目 · {{ modal.project.name }}</p>
        <label>方案名称<input v-model.trim="form.name" autofocus required maxlength="80" placeholder="例如 摩擦轨道双车" /></label>
        <p>{{ modal.hint }}</p>
      </template>
      <template v-else-if="modal.kind === 'versions'">
        <p>载入历史版本后，可先预览再保存为新版本。已有版本会保留。</p>
        <div v-for="v in modal.rows" :key="v.revision" class="version">
          <span><b>V{{ v.revision }}</b> · {{ date(v.updated) }}<br />{{ v.lines }} 条线路 · {{ v.modules }} 件轨道</span>
          <button type="button" class="btn small" :disabled="busy" @click="open(modal.design, v.revision)">载入编辑</button>
        </div>
      </template>
      <p v-else>{{ modal.hint }}</p>
    </ProjectDialog>
  </div>
</template>
<script setup>
import { computed, ref, shallowRef, onBeforeUnmount, watch } from 'vue'
import { get, post, put, del } from '../api.js'
import { selectProject, directory, running } from '../platform/projects.js'
const props = defineProps({ initialTab: { type: String, default: '' } })
const designsOnly = computed(() => props.initialTab === 'designs')
function setTab(tab) {
  location.hash = tab === 'designs' ? '#/projects?tab=designs' : '#/projects'
}
import ProjectDialog from '../twin/ProjectDialog.vue'
import { ProjectProperties } from '../twin/properties.js'
import { blankDesign, readFile } from '../twin/designDocument.js'
import { current, dirty, selectedProject, saving, listProjects, projectsUrl, designUrl, downloadDesign, downloadProject,
  saveProjectDesign, canReplace, openDocument, closeDocument } from '../twin/editorSession.js'

const emit = defineEmits(['navigate'])
const projects = shallowRef([]), search = ref(''), error = ref(''), pending = ref(false)
const busy = computed(() => pending.value || saving.value)
const modal = shallowRef(null), form = ref({}), projectFileInput = ref(null), designFileInput = ref(null)
const filtered = computed(() => projects.value.filter(p => [p.name,p.code,p.customer,p.site].some(v => v.toLowerCase().includes(search.value.toLowerCase()))))
const viewProjectId = ref('')
const project = computed(() => designsOnly.value
  ? filtered.value.find(p => p.id === (viewProjectId.value || selectedProject.value))
  : filtered.value.find(p => p.id === selectedProject.value))
function chooseListProject(p) {
  if (designsOnly.value) viewProjectId.value = p.id
  else selectProject(p.id)
}
const created = shallowRef(null)
watch(selectedProject, () => { created.value = null; viewProjectId.value = '' })
const date = ts => new Date(ts).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
let mounted = true
onBeforeUnmount(() => { mounted = false })
async function run(fn) {
  if (pending.value) return
  pending.value = true; error.value = ''
  try { await fn() } catch (e) { error.value = e.message }
  finally { pending.value = false }
}
async function refresh() {
  projects.value = await listProjects()
  if (!mounted) return
  directory.value = projects.value
  if (!designsOnly.value && !dirty.value && !projects.value.some(p => p.id === selectedProject.value) && selectedProject.value !== 'legacy')
    selectProject(projects.value[0]?.id || 'legacy')
  const parent = projects.value.find(p => p.id === current.value?.projectId)
  if (parent) current.value = { ...current.value, projectName: parent.name }
}
run(refresh)
function projectForm(p, imported) {
  error.value = ''
  form.value = { ...new ProjectProperties(p || imported), designs: imported?.designs }
  modal.value = { kind: 'project', project: p, title: p ? '项目属性' : imported ? '导入项目' : '新建项目', action: p ? '保存' : imported ? '导入为新项目' : '创建项目' }
}
function designForm(title, action, hint, data, { original, createAndOpen = false } = {}) {
  error.value = ''
  modal.value = { kind: 'design', project: project.value, title, action, hint, original, createAndOpen }
  form.value = data
}
function newDesign() {
  designForm('新建方案', '创建并打开', '从空白地图开始。可在编辑器中恢复本地存档、加载示例或导入 CAD。', { name: '', document: blankDesign() }, { createAndOpen: true })
}
function copyDesign(d) {
  run(async () => {
    const data = await get(designUrl(d.id))
    designForm('复制方案', '创建副本', '复制「' + data.name + '」已保存的 V' + data.revision + '，包含地图及绑定。',
      { name: data.name.slice(0, 75) + ' 副本', document: data.document })
  })
}
function rename(d) {
  designForm('重命名方案', '保存名称', '保留原有设计和版本记录。', { name: d.name }, { original: d })
}
function leaveDesign() { if (canReplace()) closeDocument() }
function remove(design) {
  const p = project.value
  modal.value = { kind: 'remove', title: design ? '删除方案' : '删除项目', action: '确认删除', design, project: p,
    hint: '将从采集服务永久删除' + (design ? '方案「' + design.name + '」及其所有版本' : '项目「' + p.name + '」及其 ' + p.designs.length + ' 套方案和全部版本') + '。其他电脑也将无法访问，建议先导出备份。' }
  error.value = ''
}
function open(d, version) {
  run(async () => {
    const data = await get(designUrl(d.id) + (version ? '?version=' + version : ''))
    if (mounted && openDocument(data)) { modal.value = null; emit('navigate', 'mapeditor') }
  })
}
function history(d) {
  run(async () => {
    const rows = await get(designUrl(d.id) + '/versions')
    if (!rows.length) throw new Error('方案已删除，请刷新项目列表。')
    modal.value = { kind: 'versions', title: d.name + ' · 历史版本', design: d, rows }
  })
}
function exportProject() { run(async () => downloadProject(await get(projectsUrl + '/' + project.value.id))) }
function exportDesign(d) { run(async () => downloadDesign(await get(designUrl(d.id) + '?version=' + d.revision))) }
function importFile(event, isProject) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  run(async () => {
    const data = readFile(await file.text(), isProject ? 'rgv-project' : 'rgv-design', file.name)
    if (isProject) projectForm(null, data)
    else designForm('导入方案', '导入为新方案', '将导入 ' + data.document.map.lines.length + ' 条线路、' + data.document.map.modules.length + ' 件轨道。请核对本服务的只读变量和负载插件。', data)
  })
}
function submit() {
  run(async () => {
    const { kind, project: p, original, design } = modal.value
    let select = p?.id
    if (kind === 'project') {
      const saved = p ? await put(projectsUrl + '/' + p.id, { ...form.value, revision: p.revision }) : await post(projectsUrl, form.value)
      // 新建已提交。当前仍有草稿时，切换项目作为单独的明确操作，沿用离开保护。
      if (!p && dirty.value) created.value = saved
      else select = saved.id
    } else if (kind === 'remove') {
      const active = design ? current.value?.id === design.id : current.value?.projectId === p.id
      if (active && !canReplace()) return
      await del((design ? designUrl(design.id) : projectsUrl + '/' + p.id) + '?revision=' + (design || p).revision)
      if (active && mounted) closeDocument()
    } else if (original) {
      const url = designUrl(original.id)
      const { document } = await get(url)
      const saved = await put(url, { name: form.value.name, revision: original.revision, document })
      const active = current.value
      if (active?.id === saved.id && active.revision === original.revision) {
        current.value = { ...active, ...saved, version: active.version === active.revision ? saved.revision : active.version }
      }
    } else {
      const { createAndOpen } = modal.value
      if (createAndOpen && !canReplace()) return
      const { saved, document, warning } = await saveProjectDesign(p.id, form.value)
      if (warning) window.alert(warning)
      if (mounted && createAndOpen) {
        // 用户已在发出创建请求前确认切换，等待期间编辑器处于卸载状态。
        closeDocument()
        openDocument({ ...saved, projectName: p.name, version: saved.revision, document })
        emit('navigate', 'mapeditor')
        return
      }
    }
    if (!mounted) return
    modal.value = null; search.value = ''
    if (!designsOnly.value && select && !(kind === 'remove' && !design)) selectProject(select)
    await refresh()
  })
}
</script>
<style scoped>
.project-page { display: grid; grid-template-columns: minmax(0,1fr); gap: 18px; font-size: 13px; color: var(--text); overflow-wrap: anywhere; }
h2, h3, p { margin: 0; }
h2 { font-size: 20px; font-weight: 650; }
h3 { font-size: 15px; font-weight: 600; }
p, small, .metadata { font-weight: 400; font-size: 12px; line-height: 1.65; color: var(--muted); }
p { margin-top: 5px; }
h3 small { font-size: 12px; margin-left: 5px; font-variant-numeric: tabular-nums; }
.toolbar, .working, .design-row, .version, .metadata { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; justify-content: space-between; }
.toolbar > *, .design-row > *, .working > *, .btn-row { min-width: 0; }
.working { padding: 10px 16px; background: var(--accent-soft); color: var(--accent-text); border: 1px solid var(--accent-border); border-radius: 10px; justify-content: start; }
.working span { margin-right: auto; font-weight: 500; }
.manage-tabs { display: inline-flex; align-self: start; gap: 4px; padding: 4px; border-radius: 10px; background: var(--bg-subtle); border: 1px solid var(--line); width: fit-content; }
.manage-tab { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 13px; font-weight: 600; padding: 7px 18px; border-radius: 7px; cursor: pointer; }
.manage-tab.on { background: var(--accent); color: #fff; box-shadow: 0 2px 6px rgba(37,99,235,.22); }
.project-item.view-chosen { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-border); }
.project-layout { display: grid; grid-template-columns: clamp(238px, 25%, 320px) minmax(0,1fr); gap: 18px; align-items: start; }
.directory { padding-bottom: 10px; }
.directory header { padding: 18px 16px 12px; }
.directory input { width: 100%; margin-top: 13px; font-size: 12px; }
.project-scroll { overflow-y: auto; max-height: calc(100dvh - 410px); min-height: 96px; padding: 0 9px; }
.project-scroll p { margin: 12px 8px; }
.project-item { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 10px; width: 100%; align-items: center; text-align: left; padding: 12px 10px; margin-bottom: 3px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--text-2); }
.project-item span { display: grid; gap: 4px; }
.project-item svg { color: var(--muted); }
.project-item:hover { background: var(--bg-hover); }
.project-item[aria-current] { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-border); }
.project-item[aria-current] svg { color: inherit; }
.project-info { padding: 23px; background: var(--surface-2); border-radius: 12px 12px 0 0; border-bottom: 1px solid var(--line); }
.metadata { justify-content: start; gap: 5px 22px; margin-top: 12px; }
.metadata b { margin-left: 4px; font-weight: 500; color: var(--text-2); }
.note { white-space: pre-line; color: var(--text-2); margin-top: 10px; }
.design-title { padding: 19px 23px; }
.design-row { border-top: 1px solid var(--line-2); margin: 0 23px; padding: 20px 0; }
.design-row h3 { font-size: 14px; }
.design-row .btn-row { gap: 4px; }
.design-row .btn:first-child { color: var(--accent-text); border-color: var(--accent-border); }
.btn.remove:hover { color: var(--err-text); background: var(--err-soft); }
.empty { min-height: 278px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 26px; text-align: center; }
.empty p { margin: 0; max-width: 350px; line-height: 1.8; }
.version { border-top: 1px solid var(--line); padding-top: 12px; font-size: 12px; line-height: 1.7; }
@media(max-width: 1020px) {
  .project-layout { grid-template-columns: minmax(0,1fr); gap: 14px; }
  .project-scroll { max-height: 192px; min-height: 0; }
  .project-info, .design-title { padding: 15px; }
  .design-row { margin: 0 15px; padding: 15px 0; }
}
@media(max-width: 560px) {
  .project-page { gap: 12px; }
  .btn-row { gap: 5px; }
  .btn, .btn.small { font-size: 12px; padding: 0 8px; }
  h2 { font-size: 17px; }
  .project-info, .design-title { padding: 12px; }
  .design-row { margin: 0 12px; }
}
</style>
