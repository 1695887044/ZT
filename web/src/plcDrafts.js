import { computed, reactive, shallowReactive, watch } from 'vue'

// 草稿只保存在当前标签页内。页面卸载后仍须能提醒刷新，并保留未追加的粘贴文本。
export const plcDrafts = shallowReactive(new Map())

export function guardPlcDrafts(event) {
  if (!plcDrafts.size) return
  event.preventDefault()
  event.returnValue = true
}

export function usePlcDraft(project) {
  const state = plcDrafts.get(project) || reactive({
    draft: null, protocols: [], version: '', original: '', revisions: new Map(), selected: 0,
    busy: false, hasSaved: false, paste: [], error: '', failedSource: null, corrected: false
  })
  const dirty = computed(() => !!state.draft && JSON.stringify(state.draft) !== state.original)
  const pendingPaste = computed(() => state.paste.filter(text => text?.trim()).length)
  const unsaved = computed(() => dirty.value || pendingPaste.value > 0)
  function syncDraft() {
    if (unsaved.value) plcDrafts.set(project, state)
    else if (plcDrafts.get(project) === state) plcDrafts.delete(project)
  }
  watch(unsaved, syncDraft)
  return { state, dirty, pendingPaste, unsaved, syncDraft }
}
