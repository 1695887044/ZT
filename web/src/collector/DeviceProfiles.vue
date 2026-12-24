<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { fmtTime, request } from '../api.js'
import { running } from '../platform/projects.js'
import { store, showToast } from '../store.js'
import { listParts } from '../parts-library/catalog.js'

const props = defineProps({ selected: String })
const emit = defineEmits(['profiles'])
const models = listParts('vehicle')
const review = { pending: '待认领', confirmed: '已确认', retired: '已停用' }
const label = p => p.reviewStatus === 'confirmed' ? models.find(m => m.id === p.modelId)?.name || '车型待复核' : review[p.reviewStatus]
const list = ref([]), dialog = ref(null), draft = ref(null), filter = ref('')
const error = ref(''), loadError = ref(''), saving = ref(false)
const pending = computed(() => list.value.filter(p => p.reviewStatus === 'pending').length)
const current = computed(() => list.value.find(p => p.deviceKey === draft.value?.deviceKey))
const visible = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return list.value.filter(p => [p.name, p.deviceKey, label(p), p.lastIp, ...p.macs, ...p.learnedMacs]
    .some(v => v.toLowerCase().includes(q)))
})
let seq = 0, timer
function stopRefresh() { clearInterval(timer) }
function publish(rows) {
  list.value = rows
  emit('profiles', new Map(rows.map(p => [p.deviceKey, { name: p.displayName, model: label(p) }])))
}
async function refresh() {
  const task = ++seq, run = running.value
  if (!run) return
  try {
    const rows = await request('/api/device-profiles?project=' + encodeURIComponent(run.projectId),
      { headers: { 'X-Rgv-Run': run.run } })
    if (task !== seq) return
    publish(rows)
    loadError.value = ''
  } catch (e) {
    if (task === seq) loadError.value = '档案读取失败，' + e.message
  }
}
watch(() => running.value?.run, () => {
  dialog.value?.close()
  draft.value = null
  publish([])
  refresh()
}, { immediate: true })
watch(() => JSON.stringify(store.devices.filter(d => !d.plc).map(d => [d.profileKey, d.online, d.identityConflict, !!d.frameCount])), refresh)
onBeforeUnmount(() => { seq++; clearInterval(timer) })

function select(p) {
  error.value = ''
  draft.value = p && { ...p, macs: p.macs.join('，'), capabilities: p.capabilities.join('，'), modelId: p.modelId || '' }
}
async function open() {
  filter.value = ''
  select(null)
  dialog.value.showModal()
  await refresh()
  if (!dialog.value?.open) return
  // 等待刷新时，用户可能已从缓存列表选车并开始编辑。
  if (!draft.value) {
    select(list.value.find(p => p.runtimeKey === props.selected) || list.value.find(p => p.reviewStatus === 'pending') || list.value[0])
  }
  timer = setInterval(refresh, 3000)
}
const items = s => s.split(/[,，;；\n]/).map(v => v.trim()).filter(Boolean)
async function save() {
  const p = draft.value, run = running.value
  if (!p || !run || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await request('/api/device-profiles/' + encodeURIComponent(p.deviceKey) + '?project=' + encodeURIComponent(run.projectId), {
      method: 'PUT', headers: { 'X-Rgv-Run': run.run },
      body: JSON.stringify({ displayName: p.displayName, modelId: p.modelId || null, serialNumber: p.serialNumber,
        hardwareUuid: p.hardwareUuid, macs: items(p.macs), capabilities: items(p.capabilities),
        reviewStatus: p.reviewStatus, expectedUpdatedAt: p.updatedAt })
    })
    if (running.value?.run !== run.run) return
    await refresh()
    if (running.value?.run !== run.run) return
    dialog.value.close()
    showToast('设备 ' + p.deviceKey + ' 的档案已保存')
  } catch (e) { error.value = e.message }
  finally { saving.value = false }
}
</script>

<template>
  <button type="button" class="btn small" data-open-profiles :disabled="!running" @click="open">
    设备档案<span v-if="loadError" class="badge err">读取失败</span><span v-else-if="pending" class="badge warn">待认领 {{ pending }}</span>
  </button>
  <Teleport to="body">
    <dialog ref="dialog" class="profiles" aria-labelledby="profiles-title" @close="stopRefresh" @cancel="saving && $event.preventDefault()">
      <header>
        <h3 id="profiles-title">设备档案</h3><span>{{ running?.name }} · {{ list.length }} 台</span>
        <button class="btn small" :disabled="saving" @click="dialog.close()">关闭</button>
      </header>
      <p v-if="loadError" role="alert">{{ loadError }} <button class="btn small" @click="refresh">重试</button></p>
      <div class="body">
        <aside>
          <input v-model="filter" type="search" placeholder="搜索车号、车型或地址" aria-label="搜索设备档案">
          <div class="choices">
            <button v-for="p in visible" :key="p.deviceKey" type="button" :data-profile="p.deviceKey"
              :disabled="saving" :aria-pressed="current?.deviceKey === p.deviceKey" @click="select(p)">
              <b>{{ p.name }}</b><small>{{ p.deviceKey }} · {{ p.online ? '在线' : '离线' }}</small>
              <span :class="{ attention: p.identityConflict || p.reviewStatus === 'pending' }">{{ p.identityConflict ? '身份冲突' : label(p) }}</span>
            </button>
            <p v-if="!visible.length">{{ filter ? '没有匹配的档案' : '暂无设备档案' }}</p>
          </div>
        </aside>
        <form v-if="current && draft" @submit.prevent="save">
          <section>
            <b>{{ current.deviceKey }}</b> · {{ current.connected ? '已连接' : '离线' }} · {{ current.protocolId || '暂无协议' }}
            <div>最近 IP {{ current.remoteIp || current.lastIp || '—' }} · 当前 MAC {{ current.mac || '—' }}</div>
            <div>首次发现 {{ fmtTime(current.firstSeenAt) }} · 最近上报 {{ fmtTime(current.lastSeenAt) }}</div>
            <div>已学习 MAC {{ current.learnedMacs.join('、') || '—' }} · 协议别名 {{ current.aliases.join('、') || '—' }}</div>
          </section>
          <p v-if="current.identityConflict" role="alert">{{ current.identityConflict }}</p>
          <fieldset :disabled="saving">
            <label>显示名称<input v-model.trim="draft.displayName" maxlength="128" :placeholder="current.deviceKey" data-profile-name></label>
            <label>小车型号
              <select v-model="draft.modelId" data-profile-model @change="draft.reviewStatus = draft.modelId ? 'confirmed' : 'pending'">
                <option value="">暂未确认</option>
                <option v-for="m in models" :key="m.id" :value="m.id">{{ m.name }}</option>
              </select>
            </label>
            <label>设备序列号<input v-model.trim="draft.serialNumber" maxlength="128" placeholder="设备铭牌编号"></label>
            <label>硬件 UUID<input v-model.trim="draft.hardwareUuid" maxlength="38" placeholder="可选"></label>
            <label class="wide">补充 MAC 地址<input v-model="draft.macs" placeholder="多个地址用逗号分隔，如 02-11-22-33-44-55" data-profile-macs></label>
            <label>已确认能力<input v-model="draft.capabilities" placeholder="多个能力用逗号分隔"></label>
            <label>档案状态<select v-model="draft.reviewStatus">
              <option v-for="(name, id) in review" :key="id" :value="id" :disabled="id === 'confirmed' && !draft.modelId">{{ name }}</option>
            </select></label>
          </fieldset>
          <small>选择车型并保存即可认领。停用只影响工程区的状态读取，采集继续运行。清理离线设备会保留档案。</small>
          <p v-if="error" role="alert">{{ error }}</p>
          <footer>
            <button type="button" class="btn" :disabled="saving" @click="select(current)">还原</button>
            <button class="btn primary" :disabled="saving || !!loadError" data-save-profile>{{ saving ? '保存中…' : '保存档案' }}</button>
          </footer>
        </form>
        <p v-else>选择左侧设备查看或编辑。小车首次上报有效数据后会显示在这里。</p>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.profiles { width:min(900px,96vw); max-height:90dvh; padding:0; background:var(--bg-elev); color:var(--text); border:1px solid var(--line); border-radius:14px; font-size:13px; overflow-wrap:anywhere }
.profiles::backdrop { background:#10182866 }
header,footer { display:flex; align-items:center; gap:10px }
header { padding:14px 20px; border-bottom:1px solid var(--line) }
header h3 { margin:0 }
header span,small,section,aside span { color:var(--muted); font-size:12px }
header button { margin-left:auto }
.body { display:grid; grid-template-columns:230px minmax(0,1fr) }
aside { padding:14px; background:var(--bg-subtle); min-width:0 }
.choices { margin-top:10px; max-height:52dvh; overflow:auto }
.choices button { display:grid; gap:4px; width:100%; text-align:left; padding:10px; background:transparent; color:var(--text); border:1px solid transparent; border-radius:8px }
.choices button:hover { background:var(--bg-hover) }
.choices button[aria-pressed=true] { background:var(--accent-soft); border-color:var(--accent-border) }
form { padding:18px 20px }
section { line-height:1.8; background:var(--bg-subtle); border-radius:8px; padding:10px 14px }
section b { color:var(--text); font-size:14px }
fieldset { margin:16px 0; border:0; padding:0; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px }
label { display:grid; gap:6px; min-width:0 }
input,select { width:100%; min-width:0 }
.wide { grid-column:1/-1 }
p { margin:14px }
[role=alert],.attention { color:var(--warn-text) }
footer { justify-content:flex-end; margin-top:16px }
@media(max-width:720px) {
  .body,fieldset { grid-template-columns:minmax(0,1fr) }
  .choices { max-height:150px }
}
</style>
