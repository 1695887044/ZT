<template>
  <div class="project-bar">
    <div class="edit-project">
      <label for="editing-project">编辑项目</label>
      <div class="picker">
        <a href="#/projects" class="manage" aria-label="项目与方案管理" title="项目与方案管理">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18"/></svg>
        </a>
        <select id="editing-project" :title="editingName" aria-label="编辑项目" :value="editingId" :disabled="switching" @focus="refreshDirectory" @change="choose">
          <option value="legacy">原有配置</option>
          <option v-if="editingId !== 'legacy' && !directory.some(p => p.id === editingId)" :value="editingId">项目待刷新</option>
          <option v-for="p in directory" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </div>
      <select v-if="draftProjects.length" class="plc-drafts" aria-label="打开未保存的通讯草稿"
        :title="'待保存的通讯草稿 · ' + draftProjects.map(p => p.name).join('、')" :disabled="switching" @change="openDraft">
        <option value="" disabled selected>通讯草稿 {{ draftProjects.length }}</option>
        <option v-for="p in draftProjects" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
    </div>
    <slot />
    <a :href="collectionHref" class="collection" :class="{ error: collectionError || running?.error }"
      data-open-collection :title="collectionTitle" :aria-label="collectionTitle">
      <span class="status-dot" :class="{on: running && !collectionError && !running.error}"></span>
      <span>后台采集</span><b data-collection-name>{{ collectionError || running?.name || '查询中…' }}</b>
      <small v-if="running && !collectionError">{{ running.error ? 'PLC 异常' : running.enabled ? 'PLC 已启用' : 'PLC 关闭' }}</small>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
    </a>
  </div>
</template>
<script setup>
import { computed, onMounted, onBeforeUnmount } from 'vue'
import { plcDrafts, guardPlcDrafts } from '../plcDrafts.js'
import { editingId, editingName, directory, running, collectionError, switching, collectionProjectId, selectProject, refreshDirectory, refreshCollection } from './projects.js'
const draftProjects = computed(() => Array.from(plcDrafts.keys(), id => ({
  id, name: id === 'legacy' ? '原有配置' : directory.value.find(p => p.id === id)?.name || id
})))
function openDraft(event) {
  const project = event.target.value
  event.target.value = ''
  if (project && selectProject(project)) location.hash = '#/plc'
}
const collectionHref = computed(() => running.value && !collectionError.value ? '#/plc?project=' + encodeURIComponent(collectionProjectId.value) : undefined)
const collectionTitle = computed(() => {
  const status = running.value
  if (collectionError.value || !status) return collectionError.value || '正在查询后台采集项目'
  const plc = status.error ? 'PLC 异常' : status.enabled ? 'PLC 已启用' : 'PLC 关闭'
  return '后台采集 · ' + status.name + ' · ' + plc + ' · 打开该项目的通讯配置（不改变编辑项目）'
})
function choose(event) {
  if (!selectProject(event.target.value)) event.target.value = editingId.value
  else if (location.hash.startsWith('#/plc?')) location.hash = '#/plc'
}
let timer
function refresh() { refreshDirectory(); refreshCollection() }
onMounted(() => {
  refresh()
  window.addEventListener('focus', refresh)
  window.addEventListener('beforeunload', guardPlcDrafts)
  timer = setInterval(refreshCollection, 4000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
  window.removeEventListener('beforeunload', guardPlcDrafts)
})
</script>
<style scoped>
.project-bar { display: contents; }
.edit-project, .picker, .collection, .manage { display: flex; align-items: center; min-width: 0; }
.edit-project, .collection { gap: 10px; white-space: nowrap; color: var(--muted); font-size: 13px; }
.edit-project { flex: 1; }
.plc-drafts { flex: none; width: 114px; padding: 0 20px 0 8px; height: 32px; font-size: 12px; color: var(--warn-text); background-color: var(--warn-soft); border-color: var(--warn-border); }
.picker { width: clamp(168px, 15vw, 250px); border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle); }
.picker:hover { border-color: var(--line-strong); }
.picker:focus-within { box-shadow: var(--focus-ring); border-color: var(--accent); }
.manage { flex: 0 0 34px; height: 34px; justify-content: center; color: var(--muted); border-radius: 7px; }
.manage:hover, .manage:focus-visible { color: var(--accent-text); background: var(--accent-soft); }
.picker select { min-width: 0; width: 100%; height: 34px; padding: 0 25px 0 1px; color: var(--text); font-size: 13.5px; font-weight: 600; text-overflow: ellipsis; border: 0; background-color: transparent; box-shadow: none; }
.collection { gap: 8px; padding: 6px 0; max-width: 35%; }
.collection:hover { color: var(--accent-text); text-decoration: none; }
.collection b { color: var(--text); overflow: hidden; text-overflow: ellipsis; }
.collection span, small, label { flex: none; }
.collection.error b, .collection.error small { color: var(--err-text); }
.collection.error .status-dot { background: var(--err); }
small { font-size: 11px; padding: 2px 6px; border-radius: 4px; background: var(--bg-hover); }
svg { flex: none; width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; }
.manage svg { width: 17px; height: 17px; }
@media (max-width: 1150px) {
  .collection { max-width: 41%; }
  .collection:not(.error) small, .collection svg { display: none; }
  .picker { width: 155px; }
}
@media (max-width: 680px) {
  .edit-project { order: 1; flex: 1 0 100%; }
  .picker { flex: 1; }
  .collection { margin-left: auto; max-width: calc(100% - 132px); font-size: 12px; }
  .collection small { display: none; }
}
</style>
