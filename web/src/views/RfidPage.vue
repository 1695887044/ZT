<template>
  <RfidView v-if="demo || running?.run" :key="demo ? 'demo' : running.run" :run="demo ? '' : running.run"
    :project="running?.name" platform @toggle-mode="demo = !demo" @survey="openSurvey" />
  <div v-else class="card waiting">{{ collectionError || '正在获取后台采集项目…' }}
    <button class="btn" @click="demo = true">本地模拟</button>
    <button class="btn" @click="openSurvey()">巡线建图</button>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { running, collectionError, editingId } from '../platform/projects.js'
import { passReadings } from '../survey/session.js'
import { readSnapshot } from '../survey/records.mjs'
import { showToast } from '../store.js'
import RfidView from './RfidView.vue'
const demo = ref(false)
const emit = defineEmits(['navigate'])
function openSurvey(data) {
  if (data?.kind === 'live' && data.rows.length && running.value?.projectId !== editingId.value) {
    showToast('采集项目与编辑项目不同，请先切换到对应工程再带入记录。')
    return
  }
  const projectId = editingId.value
  passReadings(projectId, data ? readSnapshot({ ...data, projectId }) : null)
  emit('navigate', 'survey')
}
</script>
<style scoped>
.waiting { padding: 24px; display: flex; align-items: center; justify-content: space-between; }
</style>
