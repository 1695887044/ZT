<template>
  <section class="map-binding-page" data-map-bind-view>
    <div class="mb-top card">
      <div class="mb-top-title">
        <b>地图绑卡</b>
        <span>独立底图工作界面 · 先选地图和线路，再定义起点，最后绑定读卡 · 不控制车辆或切轨</span>
      </div>
      <div class="mb-top-controls">
        <span class="mb-pill" data-mb-map-label>{{ mapDisplayLabel }}</span>
        <button type="button" class="btn small" data-mb-open-map @click="openMapDialog">更换地图</button>
        <select :value="selectedLineId" data-mb-line-select aria-label="当前绑定线路" @change="switchLine($event.target.value)">
          <option value="" disabled>请选择线路</option>
          <option v-for="l in selectableLines" :key="l.id" :value="l.id">{{ l.name }} · {{ l.plateId === 'friction' ? '摩擦板' : '齿轮齿条板' }}（{{ lineItemCount(l.id) }} 件）</option>
        </select>
        <button type="button" class="btn small" data-mb-open-line @click="openLineDialog">线路绑定弹窗</button>
        <button type="button" class="btn small ghost" @click="emit('navigate', 'mapeditor')">返回地图编辑</button>
      </div>
    </div>

    <div v-if="!validSelectedLine" class="mb-empty card" data-mb-empty>
      <h3>还没有选择工作地图与线路</h3>
      <p>这里不需要车辆连接。请先选择一张底图地图，再在弹窗里绑定要作业的那条线路；3D 只会显示你选中的那一条线路。</p>
      <button type="button" class="btn primary" data-mb-start-select @click="openMapDialog">选择地图并绑定线路</button>
    </div>

    <div v-else class="mb-layout">
      <div class="mb-left">
        <div class="mb-card card">
          <div class="mb-card-head">
            <b>1. 3D 底图与起点定义</b>
            <span class="mb-badge" :class="cur.startPoint ? 'ok' : 'warn'" data-mb-start-state>{{ cur.startPoint ? '起点已定义' : '请先定义起点' }}</span>
          </div>
          <p class="mb-hint">当前只显示「<b>{{ selectedLineMeta?.name || selectedLineId }}</b>」这一条线路（{{ selectedLineItems.length }} 件轨道）。<b>直接点击 3D 中的轨道</b>可把点击位置设为起点，也可用下方参数精确指定；起点处允许没有 RFID 卡。</p>
          <BaseMap3DPreview :key="selectedLineId" :items="selectedLineItems" :target="activeTarget" :start-point="cur.startPoint" :height="360" @place="onPlaceFrom3d" />
          <div class="mb-start-form">
            <label class="mb-wide">起点轨道与路径
              <select :value="cur.startDraft.key" data-start-path @change="changeStartPath($event.target.value)">
                <option value="" disabled>请选择起点所在轨道与路径</option>
                <option v-for="p in pathsForLine" :key="p.key" :value="p.key">{{ p.instanceName }}（{{ p.instanceId }}）· {{ p.pathLabel }}（{{ Math.round(p.lengthMm) }} mm）</option>
              </select>
            </label>
            <label>起点里程（mm）
              <input :value="cur.startDraft.offset" type="number" step="any" data-start-offset @input="cur.startDraft.offset = $event.target.value">
            </label>
            <div class="mb-start-btn">
              <button type="button" class="btn small primary" data-apply-start @click="applyStartDraft">{{ cur.startPoint ? '更新起点位置' : '设为起点' }}</button>
            </div>
          </div>
          <p class="mb-hint" data-mb-start-summary>{{ startSummary }}</p>
          <p v-if="startError" class="mb-error" role="alert">{{ startError }}</p>
        </div>

        <div class="mb-card card mb-stats">
          <span>当前线路轨道 <b>{{ selectedLineItems.length }}</b> 件</span>
          <span>底图已有 RFID <b>{{ existingRfidCount }}</b> 个</span>
          <span>本次待新增 <b>{{ previewResult?.summary.proposed || 0 }}</b> 个</span>
          <span>未确认 <b :class="{ 'mb-warn-text': previewResult?.summary.unresolved }">{{ previewResult?.summary.unresolved || 0 }}</b></span>
        </div>
      </div>

      <div class="mb-right">
        <div class="mb-card card">
          <div class="mb-card-head"><b>2. 读卡序列来源</b><span class="mb-badge">车辆连接只是可选数据源之一</span></div>
          <label class="mb-source-label">数据来源
            <select v-model="cur.sourceType" data-mb-source @change="changeSource">
              <option value="manual">手动输入 / 粘贴 UID 序列（无车可直接测试）</option>
              <option value="import">本地读卡记录 JSON 文件（离线导入）</option>
              <option v-if="handoffRows.length" value="handoff">已带入的读卡记录（{{ handoffRows.length }} 条）</option>
              <option value="live">后台采集回报（只读 GET，有车连接时使用）</option>
            </select>
          </label>

          <div v-if="cur.sourceType === 'manual'" class="mb-source-body">
            <label class="mb-wide">UID 序列（每行一个，或用空格/逗号分隔，按行驶先后顺序）
              <textarea v-model="cur.manualText" rows="4" class="mb-mono" data-mb-manual placeholder="例如：&#10;2F000101&#10;2F000102&#10;2F000103" @input="schedulePreview"></textarea>
            </label>
            <p class="mb-hint">无需连接车辆。连续重复 UID 会折叠成一次经过；时间按顺序生成，仅用于顺序匹配，不推算轨道尺寸。</p>
          </div>

          <div v-else-if="cur.sourceType === 'import'" class="mb-source-body">
            <label>选择读卡记录 JSON<input type="file" accept=".json,application/json" data-mb-file @change="importJsonFile"></label>
            <p class="mb-hint">{{ cur.importName ? `已载入 ${cur.importName}（${cur.importedRows.length} 条记录）` : '支持记录数组或包含 rows 数组的 JSON（字段 rfid/uid、time、mark、dist）。' }}</p>
          </div>

          <div v-else-if="cur.sourceType === 'handoff'" class="mb-source-body">
            <p class="mb-hint">使用从读写卡页带入的 {{ handoffRows.length }} 条记录（车辆 {{ handoffData?.vehicle || '—' }}），只读不发送命令。</p>
          </div>

          <div v-else class="mb-source-body">
            <div class="mb-live-row">
              <select v-model="cur.connectionId" data-mb-conn aria-label="车辆连接（仅用于取回报）" @change="changeConnection">
                <option value="" disabled>选择有读卡回报的车辆连接</option>
                <option v-for="l in liveLinks" :key="l.connectionId" :value="l.connectionId">{{ l.title || ('RGV-' + l.carId) }}（连接 {{ l.connectionId }}）</option>
              </select>
              <button type="button" class="btn small" :disabled="liveLoading" data-mb-refresh @click="refreshLive">{{ liveLoading ? '读取中…' : '刷新回报' }}</button>
            </div>
            <p class="mb-hint">{{ liveLinks.length ? '仅执行 GET 读取后台缓存，不发送读卡或车控指令。' : '当前后台没有车辆连接：不影响上方 3D、线路切换与起点设置；可改用「手动输入」或「本地 JSON」离线绑卡。' }}<span v-if="liveTruncated"> 注意：后台缓存已截断较早回报。</span></p>
          </div>

          <div class="mb-range" v-if="cur.sourceType !== 'manual'">
            <label>起始行<input v-model.number="cur.first" type="number" min="1" :max="Math.max(1, rawRows.length)" data-mb-first @change="resetOverridesAndRun"></label>
            <label>结束行<input v-model.number="cur.last" type="number" min="1" :max="Math.max(1, rawRows.length)" data-mb-last @change="resetOverridesAndRun"></label>
            <span class="mb-hint">当前连接/数据源共 {{ rawRows.length }} 条原始记录</span>
          </div>
          <p v-if="sourceError" class="mb-error" role="alert">{{ sourceError }}</p>
          <p v-if="bindError" class="mb-error" role="alert">{{ bindError }}</p>
        </div>

        <div class="mb-card card">
          <div class="mb-card-head">
            <b>3. 卡位匹配与分支确认</b>
            <div class="mb-row-btns">
              <button type="button" class="btn small" data-mb-clear-overrides :disabled="!Object.keys(cur.overrides).length" @click="clearOverrides">清除人工调整</button>
              <button type="button" class="btn small" data-mb-export :disabled="!previewResult" @click="exportEvidence">导出证据 JSON</button>
            </div>
          </div>

          <p v-if="!cur.startPoint" class="mb-gate" data-mb-need-start>请先在左侧<b>定义起点</b>（点击 3D 轨道，或选好路径里程后点「设为起点」），然后才能开始顺序绑卡。</p>
          <p v-else-if="!rawRows.length" class="mb-gate">起点已就绪。当前数据源还没有读卡序列，可在上方输入 UID、导入 JSON 或刷新后台回报。</p>
          <template v-else-if="previewResult">
            <div class="mb-summary">
              <span>步骤 {{ previewResult.summary.total }}</span>
              <span>沿用底图 {{ previewResult.summary.existing }}</span>
              <span>待新增 {{ previewResult.summary.proposed }}</span>
              <span :class="{ 'mb-warn-text': previewResult.summary.unresolved }">未确认 {{ previewResult.summary.unresolved }}</span>
            </div>
            <div class="mb-table-wrap">
              <table class="mb-table">
                <thead><tr><th>步 / UID</th><th>状态</th><th>底图轨道与路径</th><th>里程 mm</th><th>依据</th></tr></thead>
                <tbody>
                  <tr v-for="step in previewResult.steps" :key="step.step" :data-mb-step="step.step" :data-mb-status="step.status" :class="{ active: cur.activeStep === step.step }" @click="cur.activeStep = step.step">
                    <td><b>#{{ step.order }}</b> <span class="mb-mono">{{ step.uid }}</span><small>{{ step.sourceRange }}</small></td>
                    <td>{{ statusText(step) }}</td>
                    <td>
                      <select :value="stepPathKey(step)" :disabled="step.status === 'existing'" data-mb-step-path @change="setStepPath(step, $event.target.value)">
                        <option value="" disabled>请选择轨道…</option>
                        <option v-for="opt in stepPathOptions(step)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                      </select>
                    </td>
                    <td><input :value="step.offset ?? ''" type="number" step="any" :disabled="step.status === 'existing' || !stepPathKey(step)" data-mb-step-offset @change="setStepOffset(step, $event.target.value)"></td>
                    <td class="mb-note">{{ step.message }}<span v-if="step.warning" class="mb-warn-text"> {{ step.warning }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <template v-if="previewResult.branches.length">
              <p class="mb-subhead"><b>切轨 / 变轨分支证据</b>（随证据 JSON 导出，不改轨道几何）</p>
              <ul class="mb-branches">
                <li v-for="(b, i) in previewResult.branches" :key="i">{{ b.instanceName }}（{{ b.instanceId }}）：{{ b.entryPort }} → <b>{{ b.exitPort }}</b>（{{ b.variantId }}），卡序 {{ b.fromUid }} → {{ b.toUid }}</li>
              </ul>
            </template>
          </template>

          <label class="mb-check"><input v-model="cur.checked" type="checkbox" data-mb-confirm>已核对上表 UID、里程与安装位置；仅写入当前线路的新增点位，不覆盖旧点</label>
          <div class="mb-apply-row">
            <button type="button" class="btn primary" data-mb-apply :disabled="!previewResult?.ready || !cur.checked || !previewResult?.summary.proposed" @click="applyWrite">写入当前线路点位{{ previewResult?.summary.proposed ? `（${previewResult.summary.proposed} 个）` : '' }}</button>
            <button type="button" class="btn ghost" @click="emit('navigate', 'mapeditor')">去地图编辑保存 / 撤销</button>
          </div>
          <p v-if="writeNotice" class="mb-success" role="status">{{ writeNotice }}</p>
          <p v-if="writeError" class="mb-error" role="alert">{{ writeError }}</p>
        </div>
      </div>
    </div>

    <ProjectDialog v-if="dialog === 'map'" title="选择要绑卡的地图" action="下一步：绑定线路" :error="dialogError" :busy="dialogBusy" @close="closeDialog" @submit="confirmMap">
      <p>这里只选底图地图，<b>不需要选择车辆</b>。选定地图后下一步再绑定里面的线路。</p>
      <div class="mb-map-list">
        <label class="mb-map-option" :class="{ selected: selectedMapKey === 'current' }">
          <input v-model="selectedMapKey" type="radio" value="current">
          <span><b>当前地图编辑草稿</b><small>{{ currentEditSummary }}</small></span>
        </label>
        <label v-for="m in savedMaps" :key="m.key" class="mb-map-option" :class="{ selected: selectedMapKey === m.key }">
          <input v-model="selectedMapKey" type="radio" :value="m.key">
          <span><b>{{ m.projectName }} / {{ m.name }}</b><small>已保存方案{{ m.revision ? ' · V' + m.revision : '' }}</small></span>
        </label>
      </div>
      <p v-if="mapListLoading" class="mb-hint">正在读取服务端方案列表…</p>
      <button type="button" class="btn small ghost" @click="loadSavedMaps">刷新方案列表</button>
    </ProjectDialog>

    <ProjectDialog v-if="dialog === 'line'" title="绑定工作线路" action="进入这条线路" :error="dialogError" @close="closeDialog" @submit="confirmLine">
      <p>地图「<b>{{ mapDisplayLabel }}</b>」中包含以下线路。一次只作业一条线，进入后 3D 也只显示选中的线路。</p>
      <div class="mb-map-list">
        <label v-for="l in selectableLines" :key="l.id" class="mb-map-option" :class="{ selected: selectedLineDraft === l.id }" :data-line-option="l.id">
          <input v-model="selectedLineDraft" type="radio" :value="l.id">
          <span><b>{{ l.name }} · {{ l.plateId === 'friction' ? '摩擦板' : '齿轮齿条板' }}</b><small>{{ lineItemCount(l.id) }} 件轨道 · {{ linePathCount(l.id) }} 条可标记路径</small></span>
        </label>
      </div>
      <p v-if="!selectableLines.length" class="mb-error">这张地图没有带可安装 RFID 轨道（实体路径）的线路，请先回地图编辑铺轨。</p>
    </ProjectDialog>
  </section>
</template><script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { editLines, editMap, editVehicleLinks, activeLineId } from '../components/map-editor/mapDocumentStore.js'
import { lineOf } from '../components/track-models/lineConfig.js'
import { editingId, running } from '../platform/projects.js'
import { downloadText, get, request } from '../api.js'
import { canReplace, current, designUrl, openDocument, saving } from '../twin/editorSession.js'
import { getReadings } from '../survey/session.js'
import { listBindablePaths, prepareMapBinding, proposeMapBindings } from '../survey/mapBinding.mjs'
import { mapBindingSession, getLineBindState } from '../survey/mapBindingSession.js'
import BaseMap3DPreview from '../survey/BaseMap3DPreview.vue'
import ProjectDialog from '../twin/ProjectDialog.vue'

const props = defineProps({ editor: { type: Object, required: true } })
const emit = defineEmits(['navigate'])

const pathKey = (instanceId, pathId) => JSON.stringify([instanceId, pathId])
const dialog = ref(''), dialogError = ref(''), dialogBusy = ref(false)
const selectedMapKey = ref(mapBindingSession.mapKey || 'current')
const selectedLineDraft = ref('')
const selectedLineId = ref(mapBindingSession.lineId || '')
const savedMaps = ref([]), mapListLoading = ref(false)
const previewResult = ref(null), startError = ref(''), bindError = ref(''), sourceError = ref('')
const writeNotice = ref(''), writeError = ref('')
const liveLinks = ref([]), liveRowsByConn = ref({}), liveLoading = ref(false), liveTruncated = ref(false)
let previewTimer = 0

const handoffData = getReadings(editingId.value).data || null
const handoffRows = computed(() => handoffData?.rows || [])
const cur = computed(() => getLineBindState(selectedLineId.value || '__unselected__'))
const selectableLines = computed(() => editLines.value.filter(l => linePathCount(l.id) > 0))
const validSelectedLine = computed(() => !!selectedLineId.value && selectableLines.value.some(l => l.id === selectedLineId.value))
const selectedLineMeta = computed(() => editLines.value.find(l => l.id === selectedLineId.value))
const selectedLineItems = computed(() => editMap.value.filter(i => lineOf(i) === selectedLineId.value))
const pathsForLine = computed(() => listBindablePaths(editMap.value, { lineId: selectedLineId.value }))
const existingRfidCount = computed(() => selectedLineItems.value.reduce((sum, i) => sum + (i.markers?.rfid?.length || 0), 0))

const currentEditSummary = computed(() => {
  const label = current.value ? `${current.value.projectName || ''} / ${current.value.name} V${current.value.version ?? current.value.revision ?? ''}` : '当前编辑草稿（临时地图）'
  return `${label} · ${editMap.value.length} 件轨道`
})
const mapDisplayLabel = computed(() => current.value ? `${current.value.projectName || ''} / ${current.value.name}` : '当前地图编辑草稿')
const startSummary = computed(() => {
  const s = cur.value.startPoint
  if (!s) return '尚未设置起点。设置后，第一张未绑定的卡将从该起点沿底图连接向后匹配。'
  const spec = pathsForLine.value.find(p => p.key === pathKey(s.instanceId, s.pathId))
  return `当前起点：${spec?.instanceName || s.instanceId}（${s.instanceId}）· ${spec?.pathLabel || s.pathId} · ${s.offset} mm；起点处有无 RFID 均可。`
})

const rawRows = computed(() => rowsForState(cur.value))
function rowsForState(st) {
  if (st.sourceType === 'manual') {
    return String(st.manualText || '').split(/[\s,;，、]+/).map(t => t.trim().toUpperCase()).filter(Boolean).map((rfid, i) => ({ rfid, time: 1000 * (i + 1), mark: 0, dist: 0 }))
  }
  if (st.sourceType === 'import') return st.importedRows || []
  if (st.sourceType === 'handoff') return handoffRows.value
  return liveRowsByConn.value[st.connectionId] || []
}

function lineItemCount(id) { return editMap.value.filter(i => lineOf(i) === id).length }
function linePathCount(id) { return listBindablePaths(editMap.value, { lineId: id }).length }

function ensureStartDraft() {
  const st = cur.value, specs = pathsForLine.value
  if (!specs.length) return
  if (st.startPoint && !st.startDraft.key) st.startDraft = { key: pathKey(st.startPoint.instanceId, st.startPoint.pathId), offset: st.startPoint.offset }
  if (!st.startDraft.key || !specs.some(p => p.key === st.startDraft.key)) {
    const spec = specs[0]
    st.startDraft = { key: spec.key, offset: Math.round((spec.minOffset + spec.maxOffset) / 2) }
  }
}

function changeStartPath(key) {
  const spec = pathsForLine.value.find(p => p.key === key)
  if (!spec) return
  cur.value.startDraft.key = key
  cur.value.startDraft.offset = Math.round((spec.minOffset + spec.maxOffset) / 2)
}

function commitStartPoint(point) {
  const spec = pathsForLine.value.find(p => p.key === pathKey(point.instanceId, point.pathId))
  if (!spec) throw Error('所选起点轨道不在当前选中线路内。')
  const offset = Number(point.offset)
  if (!Number.isFinite(offset) || offset < spec.minOffset - 1e-6 || offset > spec.maxOffset + 1e-6)
    throw Error(`起点里程须在 ${spec.minOffset}–${Math.round(spec.maxOffset * 1000) / 1000} mm 范围内。`)
  cur.value.startPoint = { instanceId: spec.instanceId, pathId: spec.pathId, offset: Math.round(offset * 1000) / 1000 }
  cur.value.startDraft = { key: spec.key, offset: cur.value.startPoint.offset }
  cur.value.overrides = {}
  cur.value.checked = false
  startError.value = ''
  runPreview()
}

function applyStartDraft() {
  startError.value = ''
  try {
    const [instanceId, pathId] = JSON.parse(cur.value.startDraft.key || '[]')
    commitStartPoint({ instanceId, pathId, offset: Number(cur.value.startDraft.offset) })
  } catch (e) { startError.value = e.message }
}

function onPlaceFrom3d(point) {
  try { commitStartPoint(point) } catch (e) { startError.value = e.message }
}

function runPreview() {
  bindError.value = ''
  if (!cur.value.startPoint || !validSelectedLine.value) { previewResult.value = null; return }
  const rows = rawRows.value
  if (!rows.length) { previewResult.value = null; return }
  let { first, last } = cur.value
  first = Number.isInteger(first) && first >= 1 ? first : 1
  last = Number.isInteger(last) && last >= first && last <= rows.length ? last : rows.length
  cur.value.first = first; cur.value.last = last
  try {
    previewResult.value = proposeMapBindings({
      items: editMap.value, lineId: selectedLineId.value, rows, first, last,
      startPoint: cur.value.startPoint, overrides: cur.value.overrides
    })
    if (cur.value.activeStep >= previewResult.value.steps.length) cur.value.activeStep = 0
  } catch (e) { previewResult.value = null; bindError.value = e.message }
}

function schedulePreview() {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(runPreview, 220)
}

function changeSource() {
  cur.value.overrides = {}; cur.value.checked = false; sourceError.value = ''; writeNotice.value = ''
  if (cur.value.sourceType === 'manual') { cur.value.first = 1; cur.value.last = 0; runPreview() }
  else if (cur.value.sourceType === 'live') refreshLive()
  else { cur.value.first = 1; cur.value.last = rawRows.value.length; runPreview() }
}
function resetOverridesAndRun() { cur.value.overrides = {}; runPreview() }
function clearOverrides() { cur.value.overrides = {}; runPreview() }
function changeConnection() { cur.value.overrides = {}; cur.value.first = 1; cur.value.last = rawRows.value.length; runPreview() }

async function refreshLive() {
  liveLoading.value = true; sourceError.value = ''
  try {
    const token = running.value?.run
    const data = await request('/api/rfid?after=0', { headers: token ? { 'X-Rgv-Run': token } : {} })
    const links = Array.isArray(data.links) ? data.links.filter(l => l.carId) : []
    liveLinks.value = links
    const grouped = {}
    for (const l of links) grouped[l.connectionId] = []
    for (const e of data.events || []) {
      if (e.kind !== 'readReport') continue
      const p = e.payload || {}
      ;(grouped[e.connectionId] ||= []).push({ rfid: p.rfid, time: e.time, mark: p.mark, dist: p.dist, seq: e.seq })
    }
    for (const list of Object.values(grouped)) list.sort((a, b) => (a.time - b.time) || ((a.seq || 0) - (b.seq || 0)))
    liveRowsByConn.value = grouped
    liveTruncated.value = Boolean(data.truncated)
    if (!links.some(l => l.connectionId === cur.value.connectionId)) cur.value.connectionId = links[0]?.connectionId ?? ''
    cur.value.first = 1; cur.value.last = rawRows.value.length
    runPreview()
  } catch (e) { sourceError.value = '只读获取后台回报失败：' + e.message }
  finally { liveLoading.value = false }
}

async function importJsonFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  sourceError.value = ''
  try {
    const text = await file.text()
    const json = JSON.parse(text)
    const list = Array.isArray(json) ? json : (json.rows || json.data?.rows)
    if (!Array.isArray(list) || !list.length) throw Error('JSON 中没有非空的读卡记录数组。')
    const rows = list.map((r, i) => ({
      rfid: String(r.rfid ?? r.uid ?? '').trim().toUpperCase(),
      time: Number.isFinite(Number(r.time)) ? Number(r.time) : (i + 1) * 1000,
      mark: Number(r.mark) || 0, dist: Number(r.dist) || 0
    }))
    cur.value.importedRows = rows; cur.value.importName = file.name
    cur.value.first = 1; cur.value.last = rows.length; cur.value.overrides = {}; cur.value.checked = false
    runPreview()
  } catch (e) { sourceError.value = '导入读卡 JSON 失败：' + e.message }
  event.target.value = ''
}

function switchLine(lineId) {
  if (!lineId || lineId === selectedLineId.value) return
  selectedLineId.value = lineId
  mapBindingSession.lineId = lineId
  activeLineId.value = lineId
  previewResult.value = null; startError.value = ''; bindError.value = ''; writeNotice.value = ''
  ensureStartDraft()
  runPreview()
}

function statusText(step) {
  return ({ existing: '沿用底图', proposed: step.manual ? '人工指定' : '起点顺序匹配', ambiguous: '待选轨道/分支', unreachable: '待核对/不可达', blocked: '等待前序确认', 'needs-anchor': '需指定位置' })[step.status] || step.status
}
function stepPathKey(step) {
  const ov = cur.value.overrides[step.step]
  return ov ? pathKey(ov.instanceId, ov.pathId) : (step.instanceId ? pathKey(step.instanceId, step.pathId) : '')
}
function stepPathOptions(step) {
  const options = [], seen = new Set()
  for (const c of step.candidates || []) {
    const value = pathKey(c.instanceId, c.pathId)
    if (seen.has(value)) continue
    seen.add(value)
    options.push({ value, offset: c.offset, label: '可达候选 · ' + c.label })
  }
  for (const p of pathsForLine.value) {
    if (seen.has(p.key)) continue
    options.push({ value: p.key, offset: Math.round((p.minOffset + p.maxOffset) / 2), label: `${p.instanceName}（${p.instanceId}）· ${p.pathLabel}` })
  }
  return options
}
function setStepPath(step, value) {
  if (!value) return
  try {
    const [instanceId, pathId] = JSON.parse(value)
    const previous = cur.value.overrides[step.step]
    const option = stepPathOptions(step).find(o => o.value === value)
    const offset = previous && previous.instanceId === instanceId && previous.pathId === pathId ? previous.offset
      : (step.instanceId === instanceId && step.pathId === pathId && Number.isFinite(step.offset) ? step.offset : (option?.offset ?? 0))
    cur.value.overrides = { ...cur.value.overrides, [step.step]: { instanceId, pathId, offset } }
    runPreview()
  } catch (e) { bindError.value = e.message }
}
function setStepOffset(step, raw) {
  if (raw === '' || raw === null) return
  const key = stepPathKey(step)
  if (!key) return
  const [instanceId, pathId] = JSON.parse(key)
  cur.value.overrides = { ...cur.value.overrides, [step.step]: { instanceId, pathId, offset: Number(raw) } }
  runPreview()
}

const activeTarget = computed(() => {
  const steps = previewResult.value?.steps || []
  if (!steps.length) return null
  const step = steps[cur.value.activeStep] || steps[0]
  if (!step?.instanceId || !step?.pathId) return null
  return { instanceId: step.instanceId, pathId: step.pathId, offset: Number.isFinite(Number(step.offset)) ? Number(step.offset) : 0, label: `#${step.order} ${step.uid}` }
})

function applyWrite() {
  writeNotice.value = ''; writeError.value = ''
  try {
    if (saving.value) throw Error('方案正在保存，请稍后再写入。')
    if (!previewResult.value?.ready) throw Error('仍有未确认或不可达步骤，未写入任何点位。')
    if (!cur.value.checked) throw Error('请先勾选核对确认。')
    const plan = prepareMapBinding({ items: editMap.value, lines: editLines.value, vehicleLinks: editVehicleLinks.value }, previewResult.value)
    if (!props.editor.applySurveyBindings || !props.editor.applySurveyBindings(plan)) throw Error('地图编辑器未接收本次点位写入。')
    cur.value.checked = false
    cur.value.overrides = {}
    const count = plan.added
    runPreview()
    writeNotice.value = count ? `已把当前线路的 ${count} 个新 RFID 点位写入当前编辑图（可在地图编辑整步撤销；点顶部「保存方案」后持久化）。` : '所选 UID 均已在底图上，没有新增点位需要写入。'
  } catch (e) { writeError.value = e.message }
}

function exportEvidence() {
  if (!previewResult.value) return
  const payload = {
    format: 'rgv-map-binding-evidence', version: 2, createdAt: new Date().toISOString(),
    projectId: editingId.value, design: current.value ? { id: current.value.id, name: current.value.name, version: current.value.version } : null,
    lineId: selectedLineId.value, startPoint: cur.value.startPoint, sourceType: cur.value.sourceType,
    ready: previewResult.value.ready,
    steps: previewResult.value.steps.map(s => ({ order: s.order, uid: s.uid, status: s.status, manual: !!s.manual, instanceId: s.instanceId, pathId: s.pathId, offset: s.offset, sourceRange: s.sourceRange, message: s.message })),
    branches: previewResult.value.branches
  }
  downloadText(`地图绑卡证据-${mapDisplayLabel.value.replace(/[\\/:*?"<>|\s]+/g, '_')}-${selectedLineMeta.value?.name || selectedLineId.value}.json`, JSON.stringify(payload, null, 2))
}

function closeDialog() { dialog.value = ''; dialogError.value = '' }

async function loadSavedMaps() {
  mapListLoading.value = true
  try {
    const list = await get('/api/twin/projects')
    const rows = []
    for (const p of Array.isArray(list) ? list : []) {
      for (const d of p.designs || []) rows.push({ key: 'design:' + d.id, designId: d.id, projectName: p.name, name: d.name, revision: d.revision ?? d.version })
    }
    savedMaps.value = rows
  } catch { dialogError.value = '读取服务端已保存方案失败，请检查采集服务连接；仍可选择当前地图编辑草稿。' }
  finally { mapListLoading.value = false }
}

function openMapDialog() {
  dialogError.value = ''
  selectedMapKey.value = current.value ? 'current' : (mapBindingSession.mapKey || 'current')
  dialog.value = 'map'
  loadSavedMaps()
}

async function confirmMap() {
  dialogError.value = ''; dialogBusy.value = true
  try {
    if (selectedMapKey.value === 'current') {
      if (!editMap.value.length) throw Error('当前编辑图为空，请选择已保存方案地图，或先去地图编辑铺设轨道。')
      mapBindingSession.mapKey = 'current'
    } else {
      const m = savedMaps.value.find(x => x.key === selectedMapKey.value)
      if (!m) throw Error('请选择一张有效的地图方案。')
      if (current.value?.id !== m.designId) {
        if (!canReplace()) throw Error('已取消加载地图，原编辑草稿保留。')
        const record = await get(designUrl(m.designId))
        if (!openDocument(record)) throw Error('打开所选地图方案失败。')
      }
      mapBindingSession.mapKey = selectedMapKey.value
    }
    selectedMapKey.value = mapBindingSession.mapKey
    dialog.value = ''
    openLineDialog()
  } catch (e) { dialogError.value = e.message }
  finally { dialogBusy.value = false }
}

function openLineDialog() {
  dialogError.value = ''
  selectedLineDraft.value = validSelectedLine.value ? selectedLineId.value
    : (editLines.value.some(l => l.id === activeLineId.value && linePathCount(l.id) > 0) ? activeLineId.value : (selectableLines.value[0]?.id || ''))
  dialog.value = 'line'
}

function confirmLine() {
  const id = selectedLineDraft.value
  if (!id || !selectableLines.value.some(l => l.id === id)) { dialogError.value = '请选择一条要绑定的线路。'; return }
  selectedLineId.value = id
  mapBindingSession.lineId = id
  activeLineId.value = id
  previewResult.value = null; startError.value = ''; bindError.value = ''
  ensureStartDraft()
  closeDialog()
  runPreview()
}

onMounted(() => {
  if (!validSelectedLine.value) openMapDialog()
  else { ensureStartDraft(); runPreview() }
})
onBeforeUnmount(() => clearTimeout(previewTimer))
</script><style scoped>
.map-binding-page{display:grid;gap:12px;min-width:0;flex:none}
.mb-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 16px}
.mb-top-title{display:grid;gap:3px;font-size:12px;color:var(--muted)}.mb-top-title b{font-size:16px;color:var(--text)}
.mb-top-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px}
.mb-pill{padding:5px 10px;border-radius:999px;background:var(--accent-soft);color:var(--accent-text);font-weight:600}
.mb-empty{padding:34px 24px;text-align:center;display:grid;justify-items:center;gap:10px}.mb-empty h3{margin:0}.mb-empty p{margin:0 0 8px;color:var(--muted);max-width:640px}
.mb-layout{display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);gap:12px;align-items:start}
.mb-left{display:grid;gap:12px;position:sticky;top:10px}
.mb-right{display:grid;gap:12px;min-width:0}
.mb-card{padding:14px 16px;display:grid;gap:10px;min-width:0}
.mb-card-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:14px}
.mb-badge{font-size:11px;padding:3px 8px;border-radius:999px;background:var(--bg-elev);color:var(--muted);font-weight:400}
.mb-badge.ok{background:#dcfce7;color:#166534}.mb-badge.warn{background:#fef3c7;color:#92400e}
.mb-hint{margin:0;font-size:12px;color:var(--muted);line-height:1.6}
.mb-start-form{display:grid;grid-template-columns:minmax(0,1fr) 140px auto;gap:8px;align-items:end}
.mb-start-form label,.mb-source-label{display:grid;gap:5px;font-size:12px;color:var(--muted);min-width:0}
.mb-start-btn .btn{height:34px}
.mb-stats{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12px;color:var(--muted)}
.mb-source-body{display:grid;gap:6px}.mb-mono{font-family:ui-monospace,Consolas,monospace}
.mb-live-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
.mb-range{display:flex;align-items:end;flex-wrap:wrap;gap:8px;font-size:12px}.mb-range label{display:grid;gap:4px;color:var(--muted)}.mb-range input{width:110px}
.mb-gate{margin:0;padding:10px 12px;border-radius:8px;background:var(--accent-soft);color:var(--accent-text);font-size:12px;line-height:1.6}
.mb-summary{display:flex;flex-wrap:wrap;gap:8px 16px;padding:7px 10px;border-radius:8px;background:var(--bg-elev);font-size:12px}
.mb-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
.mb-table{width:100%;min-width:680px;border-collapse:collapse;font-size:12px}
.mb-table th,.mb-table td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.mb-table td:nth-child(2){white-space:nowrap}
.mb-table th{background:var(--bg-elev);color:var(--muted);font-weight:600}
.mb-table tbody tr{cursor:pointer}.mb-table tbody tr.active td{background:rgba(37,99,235,.08)}
.mb-table small{display:block;color:var(--muted);margin-top:2px}.mb-table select,.mb-table input{min-width:110px;width:100%}
.mb-note{font-size:11px;color:var(--muted);line-height:1.45;max-width:220px}.mb-subhead{margin:0;font-size:12px}
.mb-branches{margin:0;padding-left:20px;font-size:12px;line-height:1.65;color:var(--text-2)}
.mb-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-2)}.mb-check input{width:15px;height:15px;flex:none}
.mb-apply-row,.mb-row-btns{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.mb-error{margin:0;color:var(--danger,#dc2626);font-size:12px;white-space:pre-wrap}
.mb-warn-text{color:var(--danger,#dc2626)}.mb-success{margin:0;color:#15803d;font-size:12px;font-weight:600}
.mb-map-list{display:grid;gap:8px;max-height:42dvh;overflow-y:auto}
.mb-map-list .mb-map-option.mb-map-option{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:9px;cursor:pointer}
.mb-map-option.selected{border-color:var(--accent);background:var(--accent-soft)}
.mb-map-list .mb-map-option.mb-map-option input{margin-top:3px;width:15px;height:15px;flex:none}.mb-map-list .mb-map-option.mb-map-option span{display:grid;gap:3px}.mb-map-option small{color:var(--muted)}
@media(max-width:1080px){.mb-layout{grid-template-columns:minmax(0,1fr)}.mb-left{position:static}.mb-start-form{grid-template-columns:minmax(0,1fr) 120px}.mb-start-btn{grid-column:1/-1}}
</style>