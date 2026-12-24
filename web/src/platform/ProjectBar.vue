<template>
  <div class="project-bar">
    <div class="edit-project">
      <label for="editing-project">编辑项目</label>
      <div class="picker" ref="picker">
        <a href="#/projects" class="manage" aria-label="项目与方案管理" title="项目与方案管理">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18"/></svg>
        </a>
        <button id="editing-project" class="project-trigger" type="button" role="combobox" :title="editingName"
          aria-label="编辑项目" aria-haspopup="listbox" aria-autocomplete="none" aria-controls="editing-project-options"
          :aria-activedescendant="menuOpen ? 'editing-project-option-' + activeIndex : undefined"
          :aria-expanded="menuOpen" :disabled="switching" @click="toggleMenu" @keydown="navigateOptions">
          <span>{{ editingName }}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
        </button>
        <div v-if="menuOpen" id="editing-project-options" class="project-options" role="listbox" aria-label="选择编辑项目">
          <div v-for="(option, index) in projectOptions" :id="'editing-project-option-' + index" :key="option.id"
            class="project-option" :class="{ active: index === activeIndex }" role="option"
            :aria-selected="option.id === editingId" @pointerdown.prevent="activeIndex = index"
            @mouseenter="activeIndex = index" @click="chooseProject(option.id)">
            <span>{{ option.name }}</span>
            <svg v-if="option.id === editingId" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.5"/></svg>
          </div>
        </div>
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
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { plcDrafts, guardPlcDrafts } from '../plcDrafts.js'
import { editingId, editingName, directory, running, collectionError, switching, collectionProjectId, selectProject, refreshDirectory, refreshCollection } from './projects.js'
const draftProjects = computed(() => Array.from(plcDrafts.keys(), id => ({
  id, name: id === 'legacy' ? '原有配置' : directory.value.find(p => p.id === id)?.name || id
})))
const picker = ref(null)
const menuOpen = ref(false), activeIndex = ref(0)
const projectOptions = computed(() => [
  { id: 'legacy', name: '原有配置' },
  ...(editingId.value !== 'legacy' && !directory.value.some(p => p.id === editingId.value)
    ? [{ id: editingId.value, name: '项目待刷新' }] : []),
  ...directory.value.map(p => ({ id: p.id, name: p.name }))
])
function syncActiveOption() {
  const index = projectOptions.value.findIndex(option => option.id === editingId.value)
  activeIndex.value = index < 0 ? 0 : index
}
function openMenu() {
  if (switching.value) return
  refreshDirectory()
  syncActiveOption()
  menuOpen.value = true
}
function closeMenu() {
  menuOpen.value = false
}
function toggleMenu() {
  if (menuOpen.value) closeMenu()
  else openMenu()
}
function chooseProject(id) {
  if (selectProject(id) && location.hash.startsWith('#/plc?')) location.hash = '#/plc'
  closeMenu()
}
function navigateOptions(event) {
  const last = projectOptions.value.length - 1
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (menuOpen.value) activeIndex.value = Math.min(last, activeIndex.value + 1)
    else openMenu()
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (menuOpen.value) activeIndex.value = Math.max(0, activeIndex.value - 1)
    else openMenu()
  } else if (event.key === 'Home') {
    event.preventDefault()
    if (!menuOpen.value) openMenu()
    activeIndex.value = 0
  } else if (event.key === 'End') {
    event.preventDefault()
    if (!menuOpen.value) openMenu()
    activeIndex.value = last
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (!menuOpen.value) openMenu()
    else {
      const option = projectOptions.value[activeIndex.value]
      if (option) chooseProject(option.id)
    }
  } else if (event.key === 'Escape') {
    if (menuOpen.value) {
      event.preventDefault()
      closeMenu()
    }
  } else if (event.key === 'Tab') {
    closeMenu()
  }
}
function closeOnOutsidePointer(event) {
  if (menuOpen.value && !picker.value?.contains(event.target)) closeMenu()
}
watch(projectOptions, () => {
  if (menuOpen.value) syncActiveOption()
})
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
let timer
function refresh() { refreshDirectory(); refreshCollection() }
onMounted(() => {
  refresh()
  window.addEventListener('focus', refresh)
  window.addEventListener('beforeunload', guardPlcDrafts)
  document.addEventListener('pointerdown', closeOnOutsidePointer)
  timer = setInterval(refreshCollection, 4000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
  window.removeEventListener('beforeunload', guardPlcDrafts)
  document.removeEventListener('pointerdown', closeOnOutsidePointer)
})
</script>
<style scoped>
.project-bar { display: contents; }
.edit-project, .picker, .collection, .manage { display: flex; align-items: center; min-width: 0; }
.edit-project, .collection { gap: 10px; white-space: nowrap; color: var(--muted); font-size: 13px; }
.edit-project { flex: 1; }
.plc-drafts { flex: none; width: 114px; padding: 0 20px 0 8px; height: 32px; font-size: 12px; color: var(--warn-text); background-color: var(--warn-soft); border-color: var(--warn-border); }
.picker { position: relative; width: clamp(168px, 15vw, 250px); border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle); }
.picker:hover { border-color: var(--line-strong); }
.picker:focus-within { box-shadow: var(--focus-ring); border-color: var(--accent); }
.manage { flex: 0 0 34px; height: 34px; justify-content: center; color: var(--muted); border-radius: 7px; }
.manage:hover, .manage:focus-visible { color: var(--accent-text); background: var(--accent-soft); }
.project-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; flex: 1; height: 34px; padding: 0 9px 0 1px; color: var(--text); font-size: 13.5px; font-weight: 600; text-align: left; border: 0; background: transparent; box-shadow: none; cursor: pointer; }
.project-trigger span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.project-trigger svg { color: var(--muted); transition: transform 0.16s ease; }
.project-trigger[aria-expanded="true"] svg { transform: rotate(180deg); }
.project-trigger:disabled { opacity: 0.6; cursor: not-allowed; }
.project-options { position: absolute; z-index: 100; top: calc(100% + 4px); left: 34px; right: 0; max-height: min(320px, calc(100vh - 120px)); overflow: auto; padding: 4px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface); box-shadow: 0 10px 24px rgba(16, 24, 40, 0.16); outline: none; }
.project-option { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 34px; padding: 6px 9px; border-radius: 5px; color: var(--text); font-size: 13px; cursor: pointer; }
.project-option span { min-width: 0; overflow-wrap: anywhere; }
.project-option:hover, .project-option.active { background: var(--bg-hover); }
.project-option[aria-selected="true"] { color: var(--accent-text); font-weight: 600; background: var(--accent-soft); }
.project-option svg { width: 15px; height: 15px; color: var(--accent); }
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
