<template>
  <nav id="platform-nav" ref="nav" class="nav" aria-label="功能导航" @scroll="positionMenu">
    <div v-for="area in workspaces" :key="area.id" class="nav-area"
      @pointerenter="openMenu(area.id, $event)" @pointerleave="leaveMenu(area.id, $event)"
      @focusout="leaveFocus(area.id, $event)">
      <button type="button" class="nav-toggle nav-area-title" :aria-label="area.label"
        :class="{ current: page.workspace.id === area.id }" :data-area="area.id"
        :aria-expanded="areaVisible(area.id)" :aria-controls="'nav-' + area.id"
        @focus="openMenu(area.id, $event)" @keydown.right="enterMenu(area.id)"
        @click="toggleArea(area.id)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="area.icon" /></svg>
        <span v-if="!compact">{{ area.label }}</span>
      </button>
      <div v-show="areaVisible(area.id)" :id="'nav-' + area.id" class="nav-groups"
        :class="{ 'nav-flyout': compact }" :style="compact ? menuPosition : null"
        role="group" :aria-label="area.label">
        <div class="nav-sections">
          <div v-if="compact" class="nav-flyout-title">{{ area.label }}</div>
          <div v-for="group in area.groups" :key="group.id" class="nav-group">
            <div v-if="compact" class="nav-flyout-group">{{ group.label }}</div>
            <button v-else type="button" class="nav-toggle nav-group-title"
              :class="{ current: page.group.id === group.id }" :data-group="group.id"
              :aria-expanded="expanded.has(group.id)" :aria-controls="'nav-' + group.id"
              @click="toggle(group.id)">
              {{ group.label }}
            </button>
            <div v-show="compact || expanded.has(group.id)" :id="'nav-' + group.id" class="nav-pages"
              role="group" :aria-label="group.label">
              <button v-for="item in group.pages" :key="item.key" type="button" class="nav-btn"
                :class="{ active: page.key === item.key }" :data-page="item.key"
                :title="compact ? undefined : item.label" :aria-label="item.label"
                :aria-current="page.key === item.key ? 'page' : undefined"
                @click="navigate(item.key)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
                <span class="nav-txt">{{ item.label }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </nav>
</template>

<script setup>
import { nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { workspaces } from './navigation.js'

const props = defineProps({ page: { type: Object, required: true }, compact: Boolean })
const emit = defineEmits(['navigate', 'expand'])
const nav = ref(null)
const storageKey = 'rgv.sidebar.expanded'

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(saved)) return saved.filter(id => typeof id === 'string')
  } catch { /* 本地存储不可用时仍可在当前页面折叠 */ }
  return ['twin', 'twin-design', 'twin-config', 'twin-parts', 'twin-simulation', 'collector', 'collector-monitoring', 'collector-field']
}

const expanded = reactive(new Set(restore()))
// 只临时显示分组，不改变整栏展开时用户记住的折叠状态。
const menu = ref('')
const menuPosition = ref(null)
const areaVisible = id => props.compact ? menu.value === id : expanded.has(id)
let closeTimer

function positionMenu() {
  if (!menu.value) return
  const panel = nav.value.querySelector('#nav-' + menu.value)
  const trigger = panel.previousElementSibling.getBoundingClientRect()
  menuPosition.value = { left: trigger.right + 'px', '--nav-top': Math.max(8, trigger.top) + 'px' }
}

function openMenu(id, event) {
  if (!props.compact || event.pointerType === 'touch') return
  clearTimeout(closeTimer)
  menu.value = id
}

function closeMenu() {
  clearTimeout(closeTimer)
  menu.value = ''
}

function leaveMenu(id, event) {
  if (menu.value !== id || event.currentTarget.matches(':focus-within')) return
  closeTimer = setTimeout(closeMenu, 180)
}

function leaveFocus(id, event) {
  if (menu.value === id && !event.currentTarget.contains(event.relatedTarget)) closeMenu()
}

async function enterMenu(id) {
  if (!props.compact) return
  menu.value = id
  await nextTick()
  nav.value.querySelector('#nav-' + id + ' .nav-btn')?.focus()
}

function escapeMenu(event) {
  if (event.key !== 'Escape') return
  const panel = nav.value.querySelector('#nav-' + menu.value)
  if (panel.contains(document.activeElement)) panel.previousElementSibling.focus()
  closeMenu()
}

watch(menu, (id, _, cleanup) => {
  if (!id) return
  positionMenu()
  const observer = new ResizeObserver(positionMenu)
  observer.observe(nav.value)
  window.addEventListener('keydown', escapeMenu)
  window.addEventListener('blur', closeMenu)
  cleanup(() => {
    observer.disconnect()
    window.removeEventListener('keydown', escapeMenu)
    window.removeEventListener('blur', closeMenu)
  })
}, { flush: 'post' })
watch([() => props.compact, () => props.page], closeMenu)
onBeforeUnmount(closeMenu)

function navigate(key) {
  closeMenu()
  emit('navigate', key)
}

watch(expanded, () => {
  try { localStorage.setItem(storageKey, JSON.stringify([...expanded])) } catch { }
})

function toggle(id) {
  if (expanded.has(id)) expanded.delete(id)
  else expanded.add(id)
}

async function toggleArea(id) {
  if (!props.compact) return toggle(id)
  // 整栏收起时点图标只打开分区，不跳转或打断当前页面。
  expanded.add(id)
  emit('expand')
  await nextTick()
  scrollToMenuItem(nav.value?.querySelector('[data-area="' + id + '"]'))
}

async function reveal() {
  expanded.add(props.page.workspace.id)
  expanded.add(props.page.group.id)
  await nextTick()
  scrollToMenuItem(nav.value?.querySelector('[aria-current="page"]'))
}

function scrollToMenuItem(item) {
  // 只滚动菜单，避免移动正在编辑的主页面。
  const el = nav.value
  if (!item?.offsetHeight) return
  const { top, bottom } = item.getBoundingClientRect()
  const frame = el.getBoundingClientRect()
  if (top < frame.top) el.scrollTop += top - frame.top
  else if (bottom > frame.bottom) el.scrollTop += bottom - frame.bottom
}

watch(() => props.page, reveal, { immediate: true })
defineExpose({ reveal })
</script>
