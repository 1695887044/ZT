<template>
  <div class="app-shell" :data-workspace="workspace.id" :class="{ 'drawing-page': ['mapeditor','survey','equipment'].includes(active), 'drawing-focus': focused }">
    <component :is="narrow ? 'dialog' : 'aside'" id="sidebar" ref="sidebar" class="sidebar"
      :class="{ collapsed: compact }" aria-label="平台导航" @click.self="closeDrawer" @close="drawerOpen = false">
      <div class="sidebar-head">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 15h16" />
              <path d="M5 15c0-4 2.8-7 7-7s7 3 7 7" />
              <circle cx="8" cy="15" r="1.6" fill="currentColor" stroke="none" />
              <circle cx="16" cy="15" r="1.6" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <h1>RGV Platform</h1>
        </div>
        <button class="sidebar-toggle" type="button" :title="toggleLabel" :aria-label="toggleLabel"
          :aria-expanded="!compact" aria-controls="platform-nav" @click="toggleCollapse">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
          </svg>
        </button>
      </div>

      <SidebarNav ref="sideNav" :page="currentMeta" :compact="compact" @expand="toggleCollapse" @navigate="navigate" />

      <div class="sidebar-foot">
        <div class="sidebar-actions">
          <a class="workspace-popout" :href="isCollector ? demoHash : '#/monitor'" target="_blank" rel="noopener"
            @click="closeDrawer" :title="popoutLabel" :aria-label="popoutLabel">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5 M14 3h7v7 M21 3L10 14" />
            </svg>
            <span>{{ isCollector ? '另开 3D 演示' : '另开设备监控' }}</span>
          </a>
          <button
            class="theme-btn"
            type="button"
            :title="theme === 'dark' ? '切换到白天主题' : '切换到黑夜主题'"
            :aria-label="theme === 'dark' ? '切换到白天主题' : '切换到黑夜主题'"
            @click="toggleTheme"
          >
            <svg v-if="theme === 'dark'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.8A8.5 8.5 0 1111.2 3a6.6 6.6 0 009.8 9.8z" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2 M12 20v2 M2 12h2 M20 12h2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M19.1 4.9l-1.4 1.4 M6.3 17.7l-1.4 1.4" />
            </svg>
          </button>
        </div>
        <div v-if="isCollector" class="sys-card">
          <div class="sys-row">
            <span class="status-dot" :class="{ on: store.wsConnected }"></span>
            <b>{{ store.wsConnected ? '实时链路正常' : '链路连接中' }}</b>
            <span>TCP {{ store.status?.tcp?.listening ? store.status.tcp.runtimePort : 'OFF' }}</span>
          </div>
          <div v-if="store.status" class="sys-meta">
            <span>运行 {{ fmtDuration(store.status.uptimeSeconds) }}</span>
            <span>v{{ store.status.version }}</span>
          </div>
        </div>
      </div>
    </component>

    <div class="main">
      <header class="topbar">
        <button v-if="narrow" class="mobile-open" type="button" aria-label="打开导航" aria-controls="sidebar"
          aria-haspopup="dialog" :aria-expanded="drawerOpen" @click="openDrawer">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        </button>
        <h2 class="page-heading">
          <span>{{ currentMeta.group.label }}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          {{ currentMeta.label }}
        </h2>
        <ProjectBar>
          <span v-if="isCollector && active !== 'rfid'" class="workspace-status" :class="{ online: store.wsConnected }" title="在线设备 / 已发现设备">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="workspace.icon" /></svg>
            {{ store.wsConnected ? '在线 ' + onlineCount + ' / ' + store.devices.length : '链路连接中' }}
          </span>
          <span v-else-if="workspace.id === 'twin' && liveMotionActive" class="workspace-status live-label" title="读取当前项目后台采集的实时反馈，只读显示，不向设备下发指令">现场直播 · 只读</span>
          <span v-else-if="workspace.id === 'twin'" class="workspace-status simulation-label" title="仿真只在浏览器内运行，不向真实设备下发指令">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="workspace.icon" /></svg>
            本地仿真
          </span>
        </ProjectBar>
      </header>

      <main class="content">
        <div class="page">
          <div v-if="isCollector && store.status?.restartRequired" class="banner">
            <span class="status-dot warn"></span>
            <span>监听地址或端口已修改，重启服务后生效。</span>
            <span class="spacer"></span>
            <button class="btn small" @click="navigate('service')">前往服务配置</button>
          </div>
          <KeepAlive v-if="active === 'history' || active === 'debug'" :key="running?.run || 'legacy'" include="HistoryView">
            <component :is="currentComponent" :key="pageKey" v-bind="active === 'debug' ? { source: debugSource } : {}" @navigate="navigate" />
          </KeepAlive>
          <component v-else-if="currentMeta.plan" :is="views.get('mapeditor')" :key="'plan:' + editingId"
            :section="active" @navigate="navigate" @canvas-state="canvasState = $event" @motion-source-change="liveMotionActive = $event" />
          <component v-else :is="currentComponent" :key="pageKey" v-bind="active === 'projects' ? { initialTab: projectsInitialTab } : {}" @navigate="navigate" />
        </div>
      </main>
    </div>

    <div v-if="store.toast" class="toast">{{ store.toast }}</div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import ProjectBar from './platform/ProjectBar.vue'
import SidebarNav from './platform/SidebarNav.vue'
import { editingId, scopedProjectId, pageProjectId, isPageRunning, running } from './platform/projects.js'
import { fmtDuration, post } from './api.js'
import { store, showToast } from './store.js'
import { startCollectorSession } from './collector/session.js'
import { pages, resolveRoute, initialDestinations } from './platform/navigation.js'

const collapsed = ref(readStored('rgv.sidebar.collapsed') === '1')
const sideNav = ref(null)
const narrowScreen = window.matchMedia('(max-width: 860px)')
const narrow = ref(narrowScreen.matches)
const sidebar = ref(null)
const drawerOpen = ref(false)
const canvasState = ref({})
const focused = computed(() => active.value === 'mapeditor' && canvasState.value.focus)
const compact = computed(() => !narrow.value && (collapsed.value || (active.value === 'mapeditor' && !!canvasState.value.panel)))
const toggleLabel = computed(() => narrow.value ? '关闭导航' : compact.value ? '展开侧栏' : '收起侧栏')

function openDrawer() {
  sidebar.value.showModal()
  drawerOpen.value = true
  sideNav.value.reveal()
}

function closeDrawer() {
  if (sidebar.value?.open) sidebar.value.close()
  drawerOpen.value = false
}

function syncWidth() {
  closeDrawer()
  narrow.value = narrowScreen.matches
}

const theme = ref(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light')
store.theme = theme.value

function readStored(key) {
  try { return localStorage.getItem(key) || '' } catch { return '' }
}

function writeStored(key, value) {
  try { localStorage.setItem(key, value) } catch { }
}

function toggleCollapse() {
  if (narrow.value) return closeDrawer()
  if (active.value === 'mapeditor' && canvasState.value.panel) {
    canvasState.value.close?.()
    collapsed.value = false
    writeStored('rgv.sidebar.collapsed', '0')
    return
  }
  collapsed.value = !collapsed.value
  writeStored('rgv.sidebar.collapsed', collapsed.value ? '1' : '0')
}

function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.setAttribute('data-theme', theme.value)
  store.theme = theme.value
  writeStored('rgv.theme', theme.value)
}

const views = new Map(pages.map(page => [page.key, defineAsyncComponent(page.load)]))
// 只在本标签页恢复最近查看的演示场景。切换侧栏分组不改变路由。
const demoHash = ref(initialDestinations().twin)
const currentMeta = shallowRef()
const liveMotionActive = ref(false)
const projectsInitialTab = ref('projects')
const debugSource = shallowRef(null)
watch(() => running.value?.run, () => { debugSource.value = null }, { flush: 'sync' })
const active = computed(() => currentMeta.value.key)
const currentComponent = computed(() => views.get(active.value))
const workspace = computed(() => currentMeta.value.workspace)
const isCollector = computed(() => workspace.value.id === 'collector')
const pageKey = computed(() => {
  if (active.value === 'plc') return 'plc:' + pageProjectId.value
  if (['protocol', 'demo'].includes(active.value)) return active.value + ':' + editingId.value
  return isCollector.value ? active.value + ':' + (running.value?.projectId || 'legacy') : active.value
})
const popoutLabel = computed(() => '在新标签页打开' + (isCollector.value ? '3D 演示' : '设备监控'))
const onlineCount = computed(() => store.devices.filter(d => d.online).length)

function syncRoute() {
  closeDrawer()
  const { page, hash } = resolveRoute(location.hash)
  if (page.key !== 'debug') debugSource.value = null
  if (location.hash !== hash) history.replaceState(null, '', hash)
  if (page.key === 'demo') demoHash.value = hash
  const params = new URLSearchParams(hash.split('?')[1])
  scopedProjectId.value = page.key === 'plc' ? params.get('project') || '' : ''
  if (page.key !== 'simulation') liveMotionActive.value = false
  projectsInitialTab.value = params.get('tab') === 'designs' ? 'designs' : 'projects'
  currentMeta.value = page
  document.title = page.label + ' · ' + page.workspace.label + ' · RGV Platform'
}

function navigate(key, source) {
  closeDrawer()
  if (key === 'debug' && active.value === 'history') debugSource.value = source || null
  if (key === 'plc' || key === 'projects' || key === 'vehicles') location.hash = '#/' + key
  else if (key !== active.value && views.has(key)) location.hash = key === 'demo' ? demoHash.value : '#/' + key
}

syncRoute()
const subscription = computed(() => isCollector.value || active.value === 'service' || active.value === 'plc' && isPageRunning.value
  ? running.value?.projectId || '' : '')
watch(subscription, (id, previous, onCleanup) => {
  if (id) onCleanup(startCollectorSession(id))
}, { immediate: true })

onMounted(() => {
  const url = new URL(location.href)
  const check = url.searchParams.get('lanCheck')
  if (check && /^[0-9a-f-]{36}$/i.test(check)) {
    url.searchParams.delete('lanCheck')
    history.replaceState(history.state, '', url)
    post('/api/system/lan-check/' + check).then(() => showToast('内网访问成功，已通知部署电脑'))
      .catch(e => showToast('内网验证未完成，' + e.message, 6000))
  }
  narrowScreen.addEventListener('change', syncWidth)
  window.addEventListener('hashchange', syncRoute)
})

onBeforeUnmount(() => {
  narrowScreen.removeEventListener('change', syncWidth)
  window.removeEventListener('hashchange', syncRoute)
})
</script>
