<template>
  <div class="demo-hub">
    <div class="demo-hub-head">
      <div class="demo-hub-copy">
        <h2>3D 演示</h2>
        <p>摩擦线双车闭环、齿轮线多车往返和智能物流工厂。自定义线路请前往「地图编辑」。</p>
      </div>
      <div class="demo-hub-tabs" role="tablist" aria-label="3D 演示场景">
        <button
          class="demo-hub-tab"
          type="button"
          role="tab"
          :aria-selected="scene === 'builtin'"
          :class="{ active: scene === 'builtin' }"
          @click="selectScene('builtin')"
        >摩擦线</button>
        <button
          class="demo-hub-tab"
          type="button"
          role="tab"
          :aria-selected="scene === 'single'"
          :class="{ active: scene === 'single' }"
          @click="selectScene('single')"
        >齿轮线</button>
        <button class="demo-hub-tab" type="button" role="tab"
          :aria-selected="scene === 'factory'" :class="{ active: scene === 'factory' }"
          @click="selectScene('factory')">智能物流工厂</button>
      </div>
    </div>
    <div class="demo-hub-body">
      <FactoryView v-if="mountedScenes.has('factory')" v-show="scene === 'factory'" :active="scene === 'factory'" />
      <DemoView
        v-if="mountedScenes.has('builtin')"
        v-show="scene === 'builtin'"
        page="demo"
        :active="scene === 'builtin'"
      />
      <SingleModeLineView
        v-if="mountedScenes.has('single')"
        v-show="scene === 'single'"
        :active="scene === 'single'"
      />
    </div>
  </div>
</template>

<script setup>
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'

import DemoView from './DemoView.vue'
import SingleModeLineView from './SingleModeLineView.vue'
const FactoryView = defineAsyncComponent(() => import('./FactoryView.vue'))

function sceneFromHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '')
  const [key, query = ''] = raw.split('?')
  if (key === 'singleline') return 'single'
  if (new URLSearchParams(query).get('scene') === 'factory') return 'factory'
  return new URLSearchParams(query).get('scene') === 'single' ? 'single' : 'builtin'
}

const scene = ref(sceneFromHash())
const mountedScenes = ref(new Set([scene.value]))

function ensureMounted(next) {
  if (!mountedScenes.value.has(next)) {
    mountedScenes.value = new Set([...mountedScenes.value, next])
  }
}

function selectScene(next) {
  if (!['builtin', 'single', 'factory'].includes(next)) return
  scene.value = next
  ensureMounted(next)
  const nextHash = next === 'single' ? '#/demo?scene=single' : next === 'factory' ? '#/demo?scene=factory' : '#/demo'
  if (location.hash !== nextHash) location.hash = nextHash
}

function onHashChange() {
  const next = sceneFromHash()
  if (next !== scene.value) {
    scene.value = next
    ensureMounted(next)
  }
}

onMounted(() => window.addEventListener('hashchange', onHashChange))
onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
</script>

<style scoped>
.demo-hub {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.demo-hub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--bg-subtle);
}
.demo-hub-copy { min-width: 0; flex: 1 1 520px; }
.demo-hub-copy h2 { margin: 0; font-size: 20px; line-height: 1.3; letter-spacing: -.01em; }
.demo-hub-copy p { max-width: 78ch; margin: 5px 0 0; color: var(--muted); font-size: 12px; line-height: 1.65; }
.demo-hub-tabs {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}
.demo-hub-tab {
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  padding: 7px 14px;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.demo-hub-tab:hover { color: var(--text); background: var(--bg-subtle); }
.demo-hub-tab.active { color: #fff; background: var(--accent); }
.demo-hub-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.demo-hub-body { min-width: 0; }
@media (max-width: 640px) {
  .demo-hub-head { align-items: flex-start; gap:8px; padding:10px 12px; }
  .demo-hub-copy p { display:none; }
  .demo-hub-tabs { width: 100%; flex-wrap: wrap; }
  .demo-hub-tab { flex: 1; }
}
</style>
