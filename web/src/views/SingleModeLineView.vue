<template>
  <div
    class="single-page"
    data-single-line-view
    data-vehicle-model="rgv-pin-rack"
    :data-vehicle-length-mm="layout.vehicleLengthMm"
    :data-running="!paused"
    :data-online-count="metrics.onlineCount"
    :data-sim-time="simTime.toFixed(2)"
  >
    <header class="single-head">
      <div class="single-head-copy">
        <div class="single-eyebrow">齿轮线 · 端头横移往返闭环 · 本地仿真</div>
        <h2>11 辆齿轮车 · 双直轨往返</h2>
        <p>水平齿轮从侧面啮合上排圆销。端头活动轨载车横移，小车倒行返回。仅本地仿真，信息牌可只读显示 PLC 变量。</p>
      </div>
      <div class="single-actions">
        <button class="btn small ghost" type="button" data-payload-plugins @click="editingPayload = 0">负载插件</button>
        <button class="btn small ghost" type="button" :disabled="exporting" data-export-gear @click="exportGear">{{ exporting ? '正在打包…' : '导出 PLC Web 前端' }}</button>
        <button class="btn small ghost" type="button" data-single-action="reset" @click="resetSimulation">复位</button>
        <button class="btn small" :class="paused ? 'primary' : 'ghost'" type="button" data-single-action="pause" :aria-pressed="paused" @click="togglePause">{{ paused ? '继续' : '暂停' }}</button>
        <button class="btn small" :class="currentView === 'global' ? 'primary' : 'ghost'" type="button" data-single-action="global" :aria-pressed="currentView === 'global'" @click="fitView('global')">全景</button>
        <button class="btn small" :class="currentView === 'top' ? 'primary' : 'ghost'" type="button" data-single-action="top" :aria-pressed="currentView === 'top'" @click="fitView('top')">俯视</button>
        <button class="btn small" :class="currentView === 'drive' ? 'primary' : 'ghost'" type="button" data-single-action="drive" :aria-pressed="currentView === 'drive'" @click="fitView('drive')">啮合近景</button>
        <button class="btn small ghost metrics-toggle" type="button" aria-controls="single-metrics" :aria-expanded="metricsOpen" @click="metricsOpen=!metricsOpen">{{ metricsOpen ? '收起统计' : '展开统计' }}</button>
      </div>
    </header>

    <PayloadDialog v-if="editingPayload >= 0" :host="plugins" :count="layout.vehicleCount" />
    <div v-if="storageError" class="single-notice" role="alert">{{ storageError }}</div>
    <div v-if="notice" class="single-notice" role="status">{{ notice }}</div>

    <section id="single-metrics" class="single-metrics" :class="{open:metricsOpen}" aria-label="齿轮线实时指标">
      <article class="single-metric">
        <span>同时在线车辆</span>
        <strong data-metric="online">{{ metrics.onlineCount }}<small> / {{ layout.vehicleCount }} 辆</small></strong>
        <em class="ok">全部参与闭环调度</em>
      </article>
      <article class="single-metric">
        <span>最近整圈回流（含 2 次载车横移）</span>
        <strong data-metric="lap">{{ formatSeconds(metrics.lastLapSeconds) }}<small> s</small></strong>
        <em :class="lapPass ? 'ok' : 'wait'">目标 ≤ 54 s · 理论 {{ formatSeconds(metrics.theoreticalLapSeconds) }} s</em>
      </article>
      <article class="single-metric">
        <span>最大工位车头时距</span>
        <strong data-metric="headway">{{ formatSeconds(metrics.maxStationHeadwaySeconds) }}<small> s</small></strong>
        <em :class="headwayPass ? 'ok' : 'wait'">目标 ≤ 4 s · 实测统计</em>
      </article>
      <article class="single-metric">
        <span>最近派车响应（请求 → 到达）</span>
        <strong data-metric="response">{{ responseText }}<small v-if="metrics.lastResponseSeconds != null"> s</small></strong>
        <em :class="responsePass ? 'ok' : 'wait'">目标 ≤ 4 s · 下一辆在线车</em>
      </article>
    </section>

    <div class="single-body">
      <section class="single-stage" aria-label="齿轮线 3D 仿真场景">
        <div ref="host" class="single-canvas" data-single-canvas @pointerdown="beginPick" @pointerup="pickSign"></div>
        <SceneSigns ref="signLayer" scene-id="single" :cars="markCars" @marks="setBodyMarks" scope="齿轮线" :active="props.active" :targets="signDevices" :resolve="resolveSign" />
        <div v-if="sceneFailed" class="single-scene-failed">
          <b>3D 场景暂不可用</b>
          <span>当前浏览器未能启用 WebGL；请查看右侧实时数据或换用支持 WebGL 的浏览器。</span>
        </div>
        <div class="single-stage-top" data-sign-obstacle>
          <span class="single-chip"><i class="single-chip-dot"></i>{{ currentView === 'drive' ? '跟随 01 车 · 隐去车壳和上盖 · 销距 ' + PIN_RACK.pitch + ' mm' : '齿轮齿条板 · 窄型单车头 · 车长 230.4 mm · 轨距 250 mm' }}</span>
          <span class="single-chip subtle">{{ paused ? '已暂停 · 位置与切轨冻结' : '仿真运行中 · 420 mm/s（示意）' }}</span>
        </div>
        <div v-show="currentView !== 'drive'" class="single-transfer-strip" aria-label="端头切轨位置" data-sign-obstacle>
          <article
            v-for="item in transferViews"
            :key="item.instanceId"
            class="single-transfer"
            :data-transfer="item.side"
            :data-progress="item.progress.toFixed(3)"
            :data-stop="item.stopLabel"
          >
            <div class="single-transfer-head"><b>{{ item.label }}</b><span>{{ item.modeLabel }}</span></div>
            <div class="single-transfer-track" aria-hidden="true">
              <i :style="{ left: `${Math.max(0, Math.min(100, item.progress * 100))}%` }"></i>
            </div>
            <div class="single-transfer-foot">
              <span>1 号位</span>
              <em>{{ item.ownerCarId || '空载' }} · {{ item.stopLabel }}</em>
              <span>2 号位</span>
            </div>
          </article>
        </div>
        <div class="single-stage-hint" aria-hidden="true">拖动旋转 · 滚轮缩放 · 右键平移</div>
      </section>

      <aside class="single-side">
        <section class="single-card">
          <div class="single-card-head">
            <h3>工位派车</h3>
            <span>10 个目标工位</span>
          </div>
          <p class="single-card-hint">点击任一工位，向环线上最近的在线车辆发起请求；不打断正在端头横移的车辆。</p>
          <div class="single-stations">
            <button
              v-for="station in stationViews"
              :key="station.index"
              class="single-station"
              :class="{ active: metrics.activeRequest?.stationIndex === station.index, completed: station.completed }"
              type="button"
              :data-station-index="station.index"
              :disabled="!!metrics.activeRequest"
              :aria-label="`${station.label}，派最近在线车辆`"
              @click="requestStation(station.index)"
            >
              <b>{{ station.label }}</b>
              <small>X {{ station.x }} mm</small>
              <i v-if="station.completed">已响应</i>
            </button>
          </div>
          <div class="single-request" :class="{ active: !!metrics.activeRequest }" data-request-status role="status">{{ requestStatus }}</div>
        </section>

        <section class="single-card">
          <div class="single-card-head">
            <h3>节拍口径</h3>
            <span>前端仿真时间</span>
          </div>
          <dl class="single-facts">
            <div><dt>整圈路线</dt><dd>{{ metrics.routeLengthMm }} mm · 2 次载车横移</dd></div>
            <div><dt>最近整圈回流</dt><dd>{{ formatSeconds(metrics.lastLapSeconds) }} s（目标 ≤ 54 s）</dd></div>
            <div><dt>相邻工位直达</dt><dd>最大 {{ formatSeconds(metrics.maxAdjacentStationSeconds) }} s（{{ adjacentDistanceText }} mm）</dd></div>
            <div><dt>最远工位直达</dt><dd>{{ formatSeconds(metrics.maxAnyStationTravelSeconds) }} s · 不等于任意工位 ≤ 4 s</dd></div>
            <div><dt>派车实测最大响应</dt><dd>{{ metrics.maxResponseSeconds == null ? '等待发起请求' : `${formatSeconds(metrics.maxResponseSeconds)} s` }}</dd></div>
          </dl>
          <p class="single-caveat"><b>口径待确认：</b>4 s 目标在相邻工位直达 / 派车后下一辆在线车到达口径下验证；最远工位直达约 16.7 s。11 辆车均采用窄型单车头齿轮版，齿形及安装尺寸为示意值。端头切轨只平移，下行轨车辆倒行。仿真按车长 230.4 mm + 60 mm 净空校核中心距；不代替现场工位映射与实测节拍，运行逻辑只代表前端演示。</p>
        </section>

        <section class="single-card">
          <div class="single-card-head">
            <h3>在线车辆</h3>
            <span data-vehicle-total>{{ vehicleViews.length }} / {{ layout.vehicleCount }} 在线</span>
          </div>
          <div class="single-cars">
            <div
              v-for="(car,i) in vehicleViews"
              :key="car.id"
              class="single-car"
              :class="{ shifting: car.state === 'shifting', waiting: car.state === 'waiting' }"
              :data-car-id="car.id"
              :data-status="car.state"
            >
              <i :style="{ background: car.tone }"></i>
              <b>{{ car.id }}</b>
              <span class="single-car-state">{{ car.stateLabel }}</span>
              <span class="single-car-pos">{{ car.pos }}</span>
              <span class="single-car-lap">{{ car.laps }} 圈</span>
              <button v-if="payloadChoice[i] !== 'none'" class="single-payload" type="button" @click="editingPayload = i">{{ plugins.find(payloadChoice[i])?.name || payloadChoice[i] }} · {{ plugins.status(i) }}</button>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import * as THREE from 'three'
import SceneSigns from '../components/signs/SceneSigns.vue'
import { mountedTargets } from '../components/signs/signRegistry.js'
import { payloadSign, mechanismNode, trackValues } from '../components/signs/modelSigns.js'
import { signTargets } from '../components/signs/signModel.js'
import { equipment, motion } from '../twin/editorSession.js'
import { createGearLineExport, gearLineMap } from '../codesys/exportModel.js'
import { collectOfflinePlugins } from '../codesys/offlinePlugins.js'
import { readScene } from '../components/signs/sceneStorage.js'
import { downloadWebVisu } from '../codesys/download.js'
import { usePayloads } from '../components/payloads/usePayloads.js'
import PayloadDialog from '../components/payloads/PayloadDialog.vue'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MM } from '../components/track-models/railProfile.js'
import { PIN_RACK } from '../components/track-models/pinRackTrack.js'
import { PIN_DRIVE, createRgvPinRackVehicle } from '../components/track-models/rgvPinRackVehicle.js'
import { createGearLineTrack, GEAR_LINE_ZERO } from '../components/track-models/gearLineTrack.js'
import { createSingleModeLineMap, buildRouteFromMap } from '../components/track-models/trackRegistry.js'
import { SINGLE_MODE_LINE_LAYOUT, SINGLE_MODE_LINE_STATIONS, singleModeAdjacentTravelSeconds } from '../components/track-models/singleModeLineLayout.js'
import {
  createSingleModeSimulation,
  stepSingleModeSimulation,
  sampleSingleModeVehicles,
  computeSingleModeMetrics,
  requestSingleModeStation
} from '../components/map-editor/singleModeLineSimulation.js'

const layout = SINGLE_MODE_LINE_LAYOUT
const stations = SINGLE_MODE_LINE_STATIONS
const instances = createSingleModeLineMap()
const route = buildRouteFromMap(instances)
const tones = ['#38bdf8', '#f59e0b', '#22d3ee', '#fb7185', '#a78bfa', '#34d399', '#fbbf24', '#60a5fa', '#f472b6', '#2dd4bf', '#fb923c']
// 窄型单车头只有一端有主车头；端头单条切轨是平移机构（不是旋转盘），不会让车身掉头。
// 因此车身朝向整圈保持不变：以上行长轨的行驶方向（世界 +X）为车头朝向，下行长轨上车辆倒行。
// 车头与四段齿条保持同向，驱动轮与销排用同一个世界 X 基准。
const SINGLE_HEAD_YAW = Math.PI / 2

const props = defineProps({
  active: { type: Boolean, default: true }
})

const host = ref(null)
const sceneFailed = ref(false)
const paused = ref(false)
const metricsOpen = ref(false)
const notice = ref('')
const exporting=ref(false)
async function exportGear() {
  exporting.value=true
  try {
    if (storageError.value) throw Error(storageError.value)
    const selected=Object.fromEntries(markCars.map((car,i)=>[car.id,payloadChoice.value[i]]))
    const signs=readScene('single','signs',signDevices.value).doc
    const bodyMarks=readScene('single','marks',markCars).doc
    const source={map:gearLineMap(),payloads:{selected},equipment:equipment.value}
    const offline=await collectOfflinePlugins(source)
    const model=createGearLineExport({selected,signs,bodyMarks,equipment:source.equipment,motion:motion.value,plugins:offline})
    await downloadWebVisu(model,offline)
    notice.value=model.warnings.join(' ') || '已导出 11 车、两端切轨、10 个工位及当前负载与信息牌。'
  } catch (e) { notice.value=e.message }
  finally { exporting.value=false }
}
const sim = shallowRef(createSingleModeSimulation({ route, instances, layout }))
const metrics = ref(computeSingleModeMetrics(sim.value))
const vehicleSamples = ref(sampleSingleModeVehicles(sim.value))
const signLayer = ref(null)
const signMap=signTargets(instances,vehicleSamples.value.map(s=>s.id))
for (const t of signMap) {
  if (t.moving) t.partId='rgv-pin-rack'
  if (t.partId==='track-straight') t.partId='track-pin-rack'
}
const signDevices=computed(()=>[...signMap,...mountedTargets(plugins,equipment.value),...stations.map(s=>({
  key:'work:'+s.index,id:'W'+String(s.index+1).padStart(2,'0'),name:s.label,station:s.label,mode:'timed',index:s.index,moving:false
}))])
const signGroups = new Map()
let pickStart = null
function beginPick(e) {
  pickStart = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
}
function pickSign(e) {
  if (!pickStart || !camera || Math.hypot(e.clientX - pickStart.x, e.clientY - pickStart.y) > 5) return
  pickStart = null
  const r = host.value.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.setFromCamera({ x: 2 * (e.clientX - r.left) / r.width - 1, y: 1 - 2 * (e.clientY - r.top) / r.height }, camera)
  let node = ray.intersectObjects([...signGroups.values()], true)[0]?.object
  if (signLayer.value?.openHit(node)) return
  while (node && !node.userData.signKey) node = node.parent
  if (node) signLayer.value?.open(node.userData.signKey)
}
function resolveSign(target) {
  if (target.payloadId) {
    const car=vehicleRuntimes[markCars.findIndex(c=>c.id===target.vehicleId)]
    return payloadSign(target,car?.getPayload(target.face))
  }
  const group = signGroups.get(target.owner || target.key)
  if (target.station) return {group,values:{state:sim.value.activeRequest?.stationIndex===target.index?'呼叫中':'待命',value:stations[target.index].x}}
  if (target.moving) {
    const v = vehicleViews.value.find(s => s.id === target.id)
    return v && { group, values: { state: paused.value ? '暂停' : v.stateLabel, zone: v.pos, progress: Math.round(100 * v.s / sim.value.routeLength) } }
  }
  const id=target.owner ? target.owner.slice(7) : target.id
  const t = transferViews.value.find(s => s.instanceId === id)
  return { group: target.subId==='bridge' ? group : group && mechanismNode(group,target.subId), values: { state: t?.modeLabel || '固定轨道',
    ...trackValues(target.partId,{pitch:layout.gaugeMm},t?.progress) } }
}
const simTime = ref(sim.value.time)

let scene = null
let camera = null
let renderer = null
let controls = null
let pmrem = null
let envTexture = null
let resizeObserver = null
let raf = 0
let lastFrame = 0
let uiAccumulator = 0
let renderedFrames = 0
let probeDisposed = false
const currentView = ref('global')
let seenCompletedId = 0
const rootObjects = []
const trackRuntimes = new Map()
const followDelta = new THREE.Vector3()
let stationGroup = null
const vehicleRuntimes = []
const markCars = vehicleSamples.value.map(s => ({ id: s.id, kind: 'gear' }))
let bodyMarks
function setBodyMarks(next) {
  bodyMarks = next
  vehicleRuntimes.forEach((veh,i) => veh.setBodyMarks(next,markCars[i].id))
}
const plugins = usePayloads({
  equipment,
  scope: 'single', vehicleIds: vehicleSamples.value.map(s => s.id),
  modelId: 'rgv-pin-rack', count: () => props.active ? layout.vehicleCount : 0,
  mount: i => vehicleRuntimes[i]?.mountPayload(plugins.create(i))
})
const { choices: payloadChoice, editing: editingPayload, storageError } = plugins
const stationMarkers = []

const lapPass = computed(() => metrics.value.lastLapSeconds != null && metrics.value.lastLapSeconds <= 54)
const headwayPass = computed(() => metrics.value.maxStationHeadwaySeconds <= 4)
const responsePass = computed(() => metrics.value.lastResponseSeconds != null && metrics.value.lastResponseSeconds <= 4)
const responseText = computed(() => {
  const active = metrics.value.activeRequest
  if (active) return `${Math.max(0, simTime.value - active.requestedAt).toFixed(1)}`
  if (metrics.value.lastResponseSeconds != null) return metrics.value.lastResponseSeconds.toFixed(2)
  return '—'
})
const adjacentDistanceText = computed(() => Math.round(Math.max(...singleModeAdjacentTravelSeconds().map((item) => item.distanceMm))))
const transferViews = computed(() => metrics.value.transfers.map((transfer) => {
  const left = transfer.instanceId === 'm3'
  const modeLabels = { ready: '1 号位待命', shifting: '载车横移中', occupied: '2 号位已占', returning: '空载回 1 号位' }
  return {
    ...transfer,
    side: left ? 'left' : 'right',
    label: left ? '左端单条切轨' : '右端单条切轨',
    stopLabel: transfer.progress < 0.5 ? '1 号位' : '2 号位',
    modeLabel: modeLabels[transfer.mode] || transfer.mode
  }
}))
const vehicleViews = computed(() => vehicleSamples.value.map((sample) => ({
  ...sample,
  stateLabel: sample.state === 'shifting' ? `横移至${sample.stopLabel || '另一长轨'}` : (sample.state === 'waiting' ? '排队让行' : '沿轨行驶'),
  pos: `X ${Math.round(sample.x)} · Z ${Math.round(sample.z)}`,
  laps: sample.lapsCompleted
})))
const stationViews = computed(() => stations.map((station) => ({
  ...station,
  completed: sim.value.lastCompletedRequest?.stationIndex === station.index
})))
const requestStatus = computed(() => {
  const active = metrics.value.activeRequest
  if (active) {
    const station = stations[active.stationIndex]
    return `已派 ${active.assignedCarId} → ${station.label}，已等待 ${Math.max(0, simTime.value - active.requestedAt).toFixed(1)} s${paused.value ? '（已暂停）' : '…'}`
  }
  const done = sim.value.lastCompletedRequest
  if (done) {
    return `${stations[done.stationIndex].label} 已到达：${done.assignedCarId} · 响应 ${done.responseSeconds.toFixed(2)} s（目标 ≤ 4 s）`
  }
  return '尚未发起派车请求。选择任一工位，下一辆在线车到达即完成响应计时。'
})

function formatSeconds(value) {
  return Number.isFinite(value) ? Number(value).toFixed(2) : '—'
}

function refreshUi() {
  metrics.value = computeSingleModeMetrics(sim.value)
  simTime.value = sim.value.time
  vehicleSamples.value = sampleSingleModeVehicles(sim.value)
  const completed = sim.value.lastCompletedRequest
  if (completed && completed.id !== seenCompletedId) {
    seenCompletedId = completed.id
    notice.value = `${stations[completed.stationIndex].label} 已到达：${completed.assignedCarId}，响应 ${completed.responseSeconds.toFixed(2)} s。`
  }
  refreshStationHighlight()
}

function refreshStationHighlight() {
  const active = metrics.value.activeRequest?.stationIndex
  const completed = sim.value.lastCompletedRequest?.stationIndex
  for (const marker of stationMarkers) {
    const color = marker.index === active ? 0xf59e0b : (marker.index === completed ? 0x34d399 : 0x38bdf8)
    marker.material.color.setHex(color)
    marker.material.emissive.setHex(color)
    marker.material.emissiveIntensity = marker.index === active ? 1.15 : 0.55
  }
}

function togglePause() {
  paused.value = !paused.value
  lastFrame = performance.now()
  notice.value = paused.value ? '仿真已暂停：车辆、端头切轨与节拍计时保持不动。' : '仿真继续：11 辆车与两端切头恢复调度。'
}

function resetSimulation() {
  signLayer.value?.reset()
  sim.value = createSingleModeSimulation({ route, instances, layout })
  seenCompletedId = 0
  uiAccumulator = 0
  lastFrame = performance.now()
  paused.value = false
  updateTransferModels()
  updateVehicles(0)
  refreshUi()
  notice.value = '已复位：11 辆车回到稳态初相位，两端切轨回到 1 号位待命，统计清零。'
}

function requestStation(index) {
  if (metrics.value.activeRequest) return
  const request = requestSingleModeStation(sim.value, index)
  if (!request) return
  refreshUi()
  notice.value = `已派 ${request.assignedCarId} 前往 ${stations[index].label}；到达后记录下一辆在线车的响应时间。`
}

function updateTransferModels() {
  for (const transfer of sim.value.transfers) {
    trackRuntimes.get(transfer.instanceId)?.setProgress?.(transfer.progress)
  }
}

function updateVehicles(dt) {
  const samples = sampleSingleModeVehicles(sim.value)
  for (const sample of samples) {
    const veh = vehicleRuntimes[sample.index]
    if (!veh) continue
    if (dt > 0) veh.getPayload()?.update(dt)
    const follow = currentView.value === 'drive' && sample.index === 0
    if (follow) followDelta.copy(veh.group.position)
    veh.group.position.set(sample.x * MM, 0, sample.z * MM)
    if (follow) {
      followDelta.subVectors(veh.group.position, followDelta)
      camera.position.add(followDelta)
      controls.target.add(followDelta)
    }
    veh.group.rotation.y = SINGLE_HEAD_YAW
    veh.setLampColor(sample.state === 'shifting' ? '#f59e0b' : (sample.tone || tones[sample.index % tones.length]))
    veh.setTravel(sample.x - GEAR_LINE_ZERO)
  }
}

function makeStationSprite(text) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgba(7, 17, 30, 0.9)'
  ctx.fillRect(8, 12, 240, 72)
  ctx.strokeStyle = '#38bdf8'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 12, 240, 72)
  ctx.fillStyle = '#e0f2fe'
  ctx.font = '700 44px "Segoe UI", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 49)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(0.5, 0.1875, 1)
  return sprite
}

function disposeTree(root) {
  root.traverse((object) => {
    if (object.isInstancedMesh) object.dispose()
    object.geometry?.dispose?.()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      if (!material) continue
      for (const value of Object.values(material)) {
        if (value && value.isTexture) value.dispose?.()
      }
      material.dispose?.()
    }
  })
}

function buildStationGroup() {
  const group = new THREE.Group()
  group.name = 'single-mode-stations'
  stations.forEach((station, index) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      metalness: 0.25,
      roughness: 0.35
    })
    const x = station.x * MM
    const z = (layout.upperRailZ - 62) * MM
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.022, 20), material)
    pad.position.set(x, 0.006, z)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 12), material)
    pole.position.set(x, 0.055, z)
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), material)
    beacon.position.set(x, 0.112, z)
    const sprite = makeStationSprite(`W${String(station.index + 1).padStart(2, '0')}`)
    sprite.position.set(x, 0.255, z)
    const marker=new THREE.Group()
    marker.position.set(x,0,z)
    for (const mesh of [pad,pole,beacon,sprite]) { mesh.position.sub(marker.position); marker.add(mesh) }
    group.add(marker)
    signGroups.set('work:'+index,marker)
    stationMarkers.push({ index, material })
  })
  return group
}

function buildScene() {
  const el = host.value
  if (!el) throw new Error('缺少齿轮线画布容器')
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setSize(el.clientWidth || 840, el.clientHeight || 520, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.className = 'single-canvas-el'
  renderer.domElement.setAttribute('aria-label', '齿轮线 11 车三维仿真')
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(38, 1, 0.05, 180)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = true
  // 与双车演示一致：滚轮以光标下的投影点为锚，OrbitControls 同步调整 target。
  controls.zoomToCursor = true
  controls.maxDistance = 180
  controls.maxPolarAngle = Math.PI * 0.49
  controls.target.set(4090 * MM, 0.04, 231 * MM)

  pmrem = new THREE.PMREMGenerator(renderer)
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTexture
  scene.add(new THREE.HemisphereLight(0xe6f2ff, 0x172033, 1.2))
  const key = new THREE.DirectionalLight(0xfff4e0, 2.45)
  const centerX = (layout.widthMm / 2) * MM
  const centerZ = (layout.heightMm / 2) * MM
  key.position.set(centerX - 8, 24, centerZ + 15)
  key.target.position.set(centerX, 0, centerZ)
  scene.add(key.target)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -28
  key.shadow.camera.right = 28
  key.shadow.camera.top = 13
  key.shadow.camera.bottom = -13
  key.shadow.camera.near = 1
  key.shadow.camera.far = 90
  key.shadow.bias = -0.0005
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xbfdcff, 0.7)
  fill.position.set(-10, 7, -8)
  scene.add(fill)

  const baseMaterial = new THREE.MeshStandardMaterial({ color: 0x17283b, metalness: 0.58, roughness: 0.46 })
  const base = new THREE.Mesh(new THREE.BoxGeometry(layout.widthMm * MM, 0.052, layout.heightMm * MM), baseMaterial)
  base.position.set(centerX, -0.036, centerZ)
  base.receiveShadow = true
  scene.add(base)
  rootObjects.push(base)
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(base.geometry),
    new THREE.LineBasicMaterial({ color: 0x5d8eb8, transparent: true, opacity: 0.8 })
  )
  edges.position.copy(base.position)
  scene.add(edges)
  rootObjects.push(edges)

  const laneGlow = new THREE.MeshStandardMaterial({ color: 0x0f2234, emissive: 0x0c4a6e, emissiveIntensity: 0.34, roughness: 0.7 })
  for (const railZ of [layout.upperRailZ, layout.lowerRailZ]) {
    const lane = new THREE.Mesh(new THREE.BoxGeometry((layout.longRailLengthMm + 60) * MM, 0.008, 0.24), laneGlow)
    lane.position.set(4090 * MM, -0.006, railZ * MM)
    lane.receiveShadow = true
    scene.add(lane)
    rootObjects.push(lane)
  }

  for (const instance of instances) {
    const runtime = createGearLineTrack(instance)
    runtime.group.userData.signKey = 'module:' + instance.id
    signGroups.set(runtime.group.userData.signKey, runtime.group)
    // 成排圆销的细节在全景阴影贴图中小于一个像素，只让轨身投影。
    runtime.group.traverse((object) => { if (object.isMesh && !object.isInstancedMesh) object.castShadow = true })
    scene.add(runtime.group)
    rootObjects.push(runtime.group)
    trackRuntimes.set(instance.id, runtime)
  }

  stationGroup = buildStationGroup()
  scene.add(stationGroup)
  rootObjects.push(stationGroup)

  const anisotropy = renderer.capabilities.getMaxAnisotropy()
  // 11 辆车均为独立的窄型单车头齿轮版。
  // cargo:true 只构建内置示意货件；与旧页面一致不调用 setCargoVisible 打开它，货件保持隐藏，不遮挡车头与状态灯。
  for (let index = 0; index < layout.vehicleCount; index++) {
    const veh = createRgvPinRackVehicle({
      cargo: true,
      anisotropy,
      screenText: String(index + 1).padStart(2, '0')
    })
    veh.setLampColor(tones[index % tones.length])
    veh.group.traverse((object) => { if (object.isMesh) object.castShadow = true })
    scene.add(veh.group)
    veh.group.userData.signKey = 'vehicle:' + vehicleSamples.value[index].id
    signGroups.set(veh.group.userData.signKey, veh.group)
    vehicleRuntimes.push(veh)
    veh.setBodyMarks(bodyMarks,markCars[index].id)
    if (plugins.find(payloadChoice.value[index])) veh.mountPayload(plugins.create(index))
  }

  resizeScene()
  resizeObserver = new ResizeObserver(resizeScene)
  resizeObserver.observe(el)
  applyCamera()
  updateTransferModels()
  updateVehicles(0)
  refreshUi()
}

function resizeScene() {
  if (!props.active) return
  if (!renderer || !camera || !host.value) return
  const width = Math.max(240, host.value.clientWidth || 840)
  const height = Math.max(240, host.value.clientHeight || 520)
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  applyCamera()
}

function applyCamera() {
  if (!camera || !controls) return
  const detail = currentView.value === 'drive'
  renderer.toneMappingExposure = detail ? 0.65 : 1.04
  scene.environmentIntensity = detail ? 0.44 : 1
  if (detail) {
    const car = vehicleRuntimes[0].group.position
    controls.minDistance = 0.26
    const focus = (PIN_RACK.pinX + PIN_DRIVE.gearX) / 2
    controls.target.set(car.x, PIN_DRIVE.gearY * MM, car.z - focus * MM)
    camera.position.copy(controls.target).add(new THREE.Vector3(0.17, 0.72, -0.41).multiplyScalar(Math.max(1, 1.15 / camera.aspect)))
    controls.update()
    return
  }
  controls.minDistance = 6
  const tx = layout.widthMm / 2 * MM
  const ty = PIN_DRIVE.railY * MM
  const tz = layout.transferCenterZ * MM
  const aspect = camera.aspect || 1.6
  controls.target.set(tx, ty, tz)
  if (currentView.value === 'top') {
    camera.position.set(tx, ty + Math.max(26, 74 / aspect), tz + 0.02)
  } else {
    // 从齿条开口侧斜看，沿轨偏向近端，抵消透视带来的两端大小差。
    const dir = new THREE.Vector3(0.55, 0.64, -0.54).normalize()
    const distance = Math.max(44, 57 / aspect)
    const offset = 2 * dir.x * tx * tx / (distance + Math.hypot(distance, 2 * dir.x * tx))
    controls.target.x += offset
    camera.position.copy(controls.target).addScaledVector(dir, distance)
  }
  controls.update()
}

function fitView(view) {
  currentView.value = view
  const detail = view === 'drive'
  vehicleRuntimes[0]?.setCutaway(detail)
  for (const track of trackRuntimes.values()) track.setCutaway(detail)
  if (stationGroup) stationGroup.visible = !detail
  applyCamera()
}

function animate(now) {
  raf = requestAnimationFrame(animate)
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  // 隐藏的顶部标签不推进仿真也不绘制，切回时保留原状态。
  if (!props.active) return
  if (!paused.value) {
    stepSingleModeSimulation(sim.value, dt)
    updateTransferModels()
    updateVehicles(dt)
    uiAccumulator += dt
    if (uiAccumulator >= 0.1) {
      uiAccumulator = 0
      refreshUi()
    }
  }
  controls?.update()
  renderer?.render(scene, camera)
  signLayer.value?.update(camera)
  renderedFrames += 1
}

watch(() => props.active, (active) => {
  if (active) nextTick(() => resizeScene())
})

// 只读诊断探针：供隔离浏览器回归核对实际挂载的车模、间距参数与镜头状态；不提供任何写入或调度入口。
const inspectionProbe = {
  get vehicleModel() { return 'rgv-pin-rack' },
  get disposed() { return probeDisposed },
  get frames() { return renderedFrames },
  tracks() {
    return Array.from(trackRuntimes, ([id, { group }]) => ({
      id, plate: group.userData.plateId, position: group.position.toArray(), yaw: group.rotation.y,
      pins: group.getObjectByName('vertical-pins').count
    }))
  },
  vehicles() {
    return vehicleRuntimes.map((veh) => {
      let cargo = null
      veh.group.traverse((object) => { if (object.name === 'cargo') cargo = object })
      return {
        groupName: veh.group.name,
        axleCount: veh.axleCount,
        axleZ: veh.axleZ,
        wheelBase: veh.wheelBase,
        wheelCount: veh.wheels.length,
        pinionAngle: veh.pinion.rotation.y,
        envelopeLengthMm: veh.layout?.envelope?.lengthMm ?? null,
        envelopeWidthMm: veh.layout?.envelope?.widthMm ?? null,
        lampStripCount: veh.lampStrips?.length ?? 0,
        lampColor: `#${veh.stateMat?.color?.getHexString?.() ?? ''}`,
        cargoBuilt: !!cargo,
        cargoVisible: cargo ? cargo.visible : null,
        inScene: !!scene && veh.group.parent === scene,
        position: veh.group.position.toArray(),
        yaw: veh.group.rotation.y
      }
    })
  },
  simulation() {
    const current = sim.value
    return {
      carLength: current.carLength,
      minGap: current.minGap,
      minCenterGap: current.minCenterGap,
      guardDistance: current.guardDistance,
      carCount: current.cars.length,
      time: current.time,
      speed: current.speed,
      shiftSeconds: current.shiftSeconds,
      resetSeconds: current.resetSeconds,
      paused: paused.value
    }
  },
  transfers() {
    return sim.value.transfers.map((transfer) => ({
      instanceId: transfer.instanceId,
      progress: transfer.progress,
      mode: transfer.mode,
      ownerCarId: transfer.owner == null ? null : sim.value.cars[transfer.owner]?.id ?? null,
      shiftsCompleted: transfer.shiftsCompleted,
      resetCompleted: transfer.resetCompleted
    }))
  },
  metrics() {
    const current = computeSingleModeMetrics(sim.value)
    return {
      onlineCount: current.onlineCount,
      lastLapSeconds: current.lastLapSeconds,
      maxLapSeconds: current.maxLapSeconds,
      maxStationHeadwaySeconds: current.maxStationHeadwaySeconds,
      theoreticalLapSeconds: current.theoreticalLapSeconds,
      theoreticalStationHeadwaySeconds: current.theoreticalStationHeadwaySeconds,
      requestsCompleted: current.requestsCompleted,
      lastResponseSeconds: current.lastResponseSeconds,
      maxResponseSeconds: current.maxResponseSeconds
    }
  },
  camera() {
    if (!camera || !controls) return null
    return {
      view: currentView.value,
      position: camera.position.toArray(),
      target: controls.target.toArray(),
      distance: camera.position.distanceTo(controls.target)
    }
  }
}

onMounted(async () => {
  await nextTick()
  try {
    buildScene()
    window.__singleModeLineApp = inspectionProbe
    lastFrame = performance.now()
    raf = requestAnimationFrame(animate)
  } catch (error) {
    console.error('齿轮线 3D 场景初始化失败', error)
    sceneFailed.value = true
  }
})

onBeforeUnmount(() => {
  probeDisposed = true
  cancelAnimationFrame(raf)
  resizeObserver?.disconnect()
  controls?.dispose()
  for (const veh of vehicleRuntimes) {
    scene?.remove(veh.group)
    veh.dispose()
  }
  vehicleRuntimes.length = 0
  for (const root of rootObjects) {
    scene?.remove(root)
    disposeTree(root)
  }
  rootObjects.length = 0
  stationMarkers.length = 0
  stationGroup = null
  trackRuntimes.clear()
  signGroups.clear()
  envTexture?.dispose()
  pmrem?.dispose()
  renderer?.dispose()
  renderer?.domElement?.remove()
  scene = null
  camera = null
  renderer = null
  controls = null
  pmrem = null
  envTexture = null
  if (window.__singleModeLineApp === inspectionProbe) delete window.__singleModeLineApp
})
</script>

<style scoped>
.single-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  color: var(--text);
}
.single-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background:
    radial-gradient(120% 160% at 0% 0%, rgba(56, 189, 248, 0.13), transparent 54%),
    var(--bg-subtle);
}
.single-head-copy { min-width: 0; flex: 1 1 520px; }
.single-eyebrow { margin-bottom: 5px; color: var(--accent-text); font-size: 11px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.single-head h2 { margin: 0; font-size: 22px; line-height: 1.25; letter-spacing: -.01em; }
.single-head p { max-width: 880px; margin: 6px 0 0; color: var(--muted); font-size: 12px; line-height: 1.65; }
.single-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.single-actions .metrics-toggle { display:none }
.single-notice {
  padding: 8px 12px;
  border: 1px solid var(--accent-border);
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 12px;
  line-height: 1.5;
}
.single-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.single-metric {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: var(--bg-subtle);
}
.single-metric > span { color: var(--muted); font-size: 11px; line-height: 1.35; }
.single-metric strong { font-size: 24px; font-weight: 760; line-height: 1.1; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.single-metric strong small { font-size: 12px; font-weight: 600; color: var(--muted); letter-spacing: 0; }
.single-metric em { align-self: flex-start; padding: 2px 6px; border-radius: 5px; font-size: 10.5px; font-style: normal; line-height: 1.4; }
.single-metric em.ok { color: var(--ok-text); background: rgba(16, 185, 129, 0.11); }
.single-metric em.wait { color: var(--accent-text); background: var(--accent-soft); }
.single-body { display: grid; grid-template-columns: minmax(0, 1fr) 356px; gap: 12px; align-items: start; }
.single-stage {
  position: relative;
  height: clamp(430px, calc(100vh - 345px), 640px);
  min-height: 430px;
  overflow: hidden;
  border: 1px solid rgba(125, 170, 220, 0.23);
  border-radius: 17px;
  background: radial-gradient(ellipse at 50% 8%, #1c3149 0%, #0c1828 56%, #070e19 100%);
  box-shadow: 0 14px 36px rgba(2, 8, 18, 0.2);
}
.single-canvas { position: absolute; inset: 0; overflow: hidden; }
.single-canvas :deep(canvas) { display: block; width: 100% !important; height: 100% !important; outline: none; }
.single-scene-failed {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  color: #dbeafe;
  text-align: center;
  background: #0b1525;
}
.single-scene-failed span { max-width: 420px; color: #9fb6cf; font-size: 12px; line-height: 1.6; }
.single-stage-top {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  pointer-events: none;
}
.single-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border: 1px solid rgba(125, 190, 235, 0.28);
  border-radius: 8px;
  background: rgba(7, 17, 30, 0.72);
  color: #d9ecff;
  font-size: 10.5px;
  line-height: 1.35;
  backdrop-filter: blur(8px);
}
.single-chip.subtle { color: #9dc4e5; border-color: rgba(125, 190, 235, 0.16); }
.single-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: #34d399; box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.16); }
.single-transfer-strip {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  gap: 8px;
  max-width: calc(100% - 24px);
  pointer-events: none;
}
.single-transfer {
  width: 198px;
  padding: 8px 10px 7px;
  border: 1px solid rgba(125, 190, 235, 0.24);
  border-radius: 10px;
  background: rgba(7, 17, 30, 0.82);
  color: #dceeff;
  backdrop-filter: blur(8px);
}
.single-transfer-head, .single-transfer-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.single-transfer-head b { font-size: 11px; font-weight: 700; }
.single-transfer-head span { color: #7dd3fc; font-size: 10px; }
.single-transfer-track { position: relative; height: 4px; margin: 8px 3px 6px; border-radius: 99px; background: linear-gradient(90deg, rgba(56, 189, 248, 0.4), rgba(245, 158, 11, 0.45)); }
.single-transfer-track i { position: absolute; top: 50%; width: 10px; height: 10px; border-radius: 50%; background: #f8fafc; border: 2px solid #38bdf8; transform: translate(-50%, -50%); box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.18); }
.single-transfer-foot { color: #8ba7c0; font-size: 9.5px; }
.single-transfer-foot em { color: #fde68a; font-style: normal; }
.single-stage-hint { position: absolute; right: 12px; bottom: 12px; color: rgba(184, 213, 236, 0.62); font-size: 10px; pointer-events: none; }
.single-side {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: clamp(430px, calc(100vh - 345px), 640px);
  min-height: 430px;
  padding-right: 3px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.single-card {
  padding: 12px 13px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: var(--bg-subtle);
}
.single-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
.single-card-head h3 { margin: 0; font-size: 13px; font-weight: 750; }
.single-card-head span { color: var(--muted); font-size: 10.5px; white-space: nowrap; }
.single-card-hint { margin: 0 0 8px; color: var(--muted); font-size: 11px; line-height: 1.55; }
.single-stations { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.single-station {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-width: 0;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--panel, var(--bg));
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease, transform .16s ease;
}
.single-station:hover:not(:disabled) { border-color: var(--accent-border); background: var(--accent-soft); transform: translateY(-1px); }
.single-station:focus-visible { outline: 2px solid var(--accent-border); outline-offset: 2px; }
.single-station:disabled { cursor: default; opacity: .55; }
.single-station b { font-size: 11.5px; font-weight: 700; }
.single-station small { color: var(--muted); font-size: 9.5px; font-variant-numeric: tabular-nums; }
.single-station i { position: absolute; top: 6px; right: 6px; color: var(--ok-text); font-size: 9px; font-style: normal; font-weight: 700; }
.single-station.active { border-color: rgba(245, 158, 11, 0.72); background: rgba(245, 158, 11, 0.09); opacity: 1; }
.single-station.completed { border-color: rgba(52, 211, 153, 0.55); }
.single-request { margin-top: 8px; padding: 7px 9px; border: 1px dashed var(--line); border-radius: 8px; color: var(--muted); font-size: 11px; line-height: 1.55; }
.single-request.active { border-color: rgba(245, 158, 11, 0.55); border-style: solid; background: rgba(245, 158, 11, 0.07); color: var(--text); }
.single-facts { display: flex; flex-direction: column; gap: 5px; margin: 4px 0 8px; }
.single-facts > div { display: flex; justify-content: space-between; gap: 10px; padding-bottom: 5px; border-bottom: 1px solid var(--line); font-size: 11px; line-height: 1.45; }
.single-facts > div:last-child { border-bottom: 0; padding-bottom: 0; }
.single-facts dt { color: var(--muted); flex: 0 0 auto; }
.single-facts dd { margin: 0; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.single-caveat { margin: 0; padding: 8px 9px; border-radius: 8px; background: var(--accent-soft); color: var(--muted); font-size: 10.5px; line-height: 1.65; }
.single-caveat b { color: var(--accent-text); }
.single-cars { display: flex; flex-direction: column; gap: 4px; max-height: 228px; overflow-y: auto; padding-right: 2px; }
.single-car {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 8px 44px minmax(0, 1fr) auto 34px;
  align-items: center;
  gap: 6px;
  min-height: 25px;
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: rgba(127, 150, 180, 0.055);
  font-size: 10.5px;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
}
.single-car > i { width: 7px; height: 7px; border-radius: 50%; }
.single-payload { grid-column: 2 / -1; color: var(--accent-text); background: none; border: 0; padding: 0; font: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.single-car b { font-size: 10.5px; }
.single-car-state { min-width: 0; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.single-car-pos { color: var(--muted); font-size: 9.5px; white-space: nowrap; }
.single-car-lap { color: var(--muted); font-size: 9.5px; text-align: right; white-space: nowrap; }
.single-car.shifting { border-color: rgba(245, 158, 11, 0.42); background: rgba(245, 158, 11, 0.075); }
.single-car.shifting .single-car-state { color: var(--accent-text); font-weight: 650; }
.single-car.waiting .single-car-state { color: var(--err-text); }
@media (max-width: 1180px) {
  .single-body { grid-template-columns: minmax(0, 1fr); }
  .single-stage { height: clamp(400px, 56vh, 560px); }
  .single-side { height: auto; min-height: 0; overflow: visible; padding-right: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  .single-card:last-child { grid-column: 1 / -1; }
}
@media (max-width: 780px) {
  .single-head { padding: 10px 12px; gap: 8px; }
  .single-head h2 { font-size: 18px; }
  .single-head p { display:none }
  .single-actions .metrics-toggle { display:inline-flex }
  .single-metrics:not(.open) { display:none }
  .single-notice[role="status"] { order:1 }
  .single-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
  .single-metric { padding: 9px 10px; }
  .single-metric strong { font-size: 20px; }
  .single-stage { height: clamp(330px, 52vh, 440px); min-height: 330px; }
  .single-stage-top { top: 8px; left: 8px; right: 8px; }
  .single-chip.subtle { display: none; }
  .single-transfer-strip { left: 8px; right: 8px; bottom: 8px; max-width: none; gap: 6px; }
  .single-transfer { flex: 1 1 0; width: auto; min-width: 0; padding: 6px 7px; }
  .single-transfer-head { align-items: flex-start; flex-direction: column; gap: 1px; }
  .single-transfer-foot { font-size: 9px; }
  .single-stage-hint { display: none; }
  .single-side { display: flex; }
  .single-card:last-child { grid-column: auto; }
}
</style>
