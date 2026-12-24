<template>
  <div class="demo-page" :class="{ 'map-work': drawing, 'config-work': configuring || surveying || mapBinding }" :data-mode="mode" :data-page="props.page">
    <div class="card">
      <DesignBar v-if="!isDemoSurface && !canvasFocus && !surveying && !(configuring && !planScopeIsPlan)" :hide-speed="!showSimSpeed" :context-badge="designContextBadge" :delay-value="delayToolbarValue"
        :delay-lines="motionSource === 'live' ? editLines : []" :delay-line="delayLine?.id" @select-line="delayLineId = $event"
        @change-delay="motionEngine.setDelay($event, delayLine?.id)" />
      <SurveyView v-if="surveying && mapEditor" :key="current?.id || 'draft'" :editor="mapEditor" @back="emit('navigate','mapeditor')" @mapbind="emit('navigate','mapbind')" />
      <MapBindingView v-if="mapBinding && mapEditor" :editor="mapEditor" @navigate="emit('navigate', $event)" />
      <PlanConfig v-if="configuring && mapEditor" :key="section" :section="section" :editor="mapEditor" :targets="targets" @scope-change="planScopeIsPlan = $event"
        :cars="markCars" :plugins="plugins" :builtin-payloads="builtinPayloads"
        @motion="motionDialog = true" @back="emit('navigate','mapeditor')" />
      <div v-if="isDemoSurface || section === 'simulation'" class="card-head">
        <span class="badge" :class="motionSource === 'live' ? 'warn' : 'muted'">{{ motionSource ? motionTitle : isDemoSurface ? '3D 演示 · 双车闭环' : mode === 'edit' ? '地图编辑 · 端口吸附拼接' : mode === 'preview' ? '3D 静态预览 · 不启动行车' : '线路试运行' }}</span>
        <span class="hint demo-head-hint">{{ motionSource ? '只读显示 · 不向设备下发指令' : isDemoSurface ? '车辆运动为仿真，信息牌可只读显示 PLC 变量，不向真实设备下发指令' : mode === 'edit' ? '从空白放置首件轨道，再在端口接入切轨、弯轨；也可主动加载示例闭环。' : mode === 'preview' ? '预览整张地图的所有线路，可旋转和缩放查看。' : '按当前地图仿真行车，信息牌可只读显示 PLC 变量，不向真实设备下发指令' }}</span>
        <div class="demo-actions">
          <div v-if="!isDemoSurface" class="demo-mode" role="group" aria-label="演示模式">
            <button class="btn small ghost" type="button" @click="emit('navigate','mapeditor')">返回地图</button>
            <button class="btn small" :class="mode === 'preview' ? 'primary' : 'ghost'" type="button" @click="setMode('preview')">3D 预览</button>
            <button class="btn small" :class="mode === 'run' && !motionSource ? 'primary' : 'ghost'" type="button" @click="setMode('run')">试运行当前拼装</button>
          </div>
          <template v-if="!isDemoSurface">
            <button class="btn small ghost" data-open-motion type="button" @click="motionDialog = true">运行属性</button>
            <button v-if="motionEngine.hasCase.value" class="btn small primary" data-case-motion type="button" @click="setMotion('case')">案例回放</button>
            <button class="btn small" :class="motionSource === 'manual' ? 'primary' : 'ghost'" data-manual-motion type="button" @click="setMotion('manual')">手动调试</button>
            <button class="btn small" :class="motionSource === 'live' ? 'primary' : 'ghost'" data-live-motion type="button" @click="setMotion('live')">现场直播</button>
          </template>
          <template v-if="mode !== 'edit'">
            <button class="btn small ghost" type="button" :aria-pressed="viewMode === 'global'" @click="setView('global')">全局</button>
            <button class="btn small ghost" type="button" :aria-pressed="viewMode === 'top'" @click="setView('top')">俯视</button>
            <template v-if="mode === 'preview'">
              <button class="btn small ghost" type="button" @click="fitView">适配视图</button>
              <button v-if="previewRfids.length" type="button" class="btn small ghost" data-preview-rfids :aria-pressed="showRfidIds" @click="showRfidIds = !showRfidIds">{{ showRfidIds ? '隐藏' : '显示' }} RFID 编号</button>
              <div v-if="hasDualTransfer" class="demo-mode" role="group" aria-label="双轨平移切轨预览位置">
                <button v-for="n in [1, 2]" :key="n" class="btn small" :class="dualPosition === n ? 'primary' : 'ghost'"
                  type="button" :aria-pressed="dualPosition === n" :data-dual-position="n" @click="showDualPosition(n)"
                >双轨 {{ n }} 号位</button>
              </div>
            </template>
            <template v-else-if="!motionSource">
              <button class="btn small ghost" type="button" @click="togglePause">{{ paused ? '继续' : '暂停' }}</button>
              <button class="btn small ghost" type="button" @click="resetDemo">复位</button>
            </template>
          </template>
        </div>
      </div>
      <MotionDialog v-if="motionDialog" :targets="motionEngine.targets.value" :indexes="motionEngine.indexes.value" :config="motion" @apply="applyMotion" @close="motionDialog = false" />
      <div v-show="!configuring && !surveying && !mapBinding" class="card-body demo-body">
        <div class="demo-layout">
          <MapEditor2D
            v-if="!isDemoSurface && editorMounted"
            v-show="drawing"
            ref="mapEditor"
            v-model="editMap"
            :active="drawing"
            @change="onEditorMapChange"
            @canvas-state="onCanvasState"
            @navigate="emit('navigate', $event)"
            @cad-preview="emit('navigate', 'simulation')"
          />

          <MotionPanel v-if="motionSource" :key="motionSource" :source="motionSource" :delay="delayToolbarValue" :line="delayLine" :engine="motionEngine" />
          <div class="demo-stage" v-show="mode !== 'edit' || (sceneFailed && section === 'simulation')" :class="{ 'fleet-run': mode === 'run' && showLines && !motionSource }" :data-run-source="motionSource || runSource">
            <div ref="host" class="demo-canvas"></div>
            <RfidLabels v-if="mode === 'preview' && previewRfids.length && showRfidIds" ref="rfidLabels" @select="editPreviewRfid" />
            <SceneSigns v-if="isDemoSurface" ref="signLayer" scene-id="dual" :cars="markCars" @marks="setBodyMarks" scope="双车闭环" :active="props.active" :targets="targets" :resolve="resolveSign" />
            <SignLayer v-else-if="mode !== 'edit'" ref="signLayer" :key="mode + motionSource" :doc="editSigns" :targets="targets" :resolve="resolveSign" :read-at="motionReader()" />
            <div v-if="mode !== 'edit'" class="demo-overlay" :class="{ 'demo-preview-overlay': mode === 'preview' }" data-sign-obstacle>
              <template v-if="motionSource">
                <template v-if="motionSource==='live'">
                  <span class="demo-status-chip" role="status" :data-live-status="live.state"
                    :class="{ok:live.state==='valid',warn:live.state==='invalid'||live.state==='partial'}">{{ live.label }}</span>
                  <span class="demo-overlay-note" data-live-time>最后有效反馈 {{ lastFeedbackTime }}</span>
                </template>
                <span v-else class="demo-status-chip">{{ motionTitle }}</span>
                <span v-if="delayToolbarValue !== null" class="demo-overlay-note" data-display-delay>{{ delayLine?.name || '案例' }}延时 {{ delayToolbarValue }} 秒</span>
              </template>
              <template v-else-if="mode === 'preview'">
                <strong class="demo-preview-title">3D 静态预览</strong>
                <span v-if="!showLines" class="demo-status-chip" :class="mapReadiness.tone">{{ mapReadiness.chip }}</span>
                <span v-if="!showLines" class="demo-overlay-note demo-preview-detail">{{ mapReadiness.previewDetail }}</span>
              </template>
              <template v-else>
                <span class="demo-status-chip ok">{{ isDemoSurface ? '内置双车闭环' : showLines ? '线路试运行' : '当前拼装闭环' }}</span>
                <span class="demo-overlay-note">{{ runSourceLabel }}</span>
              </template>
              <div v-if="showLines && !motionSource" class="line-summary" :data-running-lines="mode === 'run' ? runnable.length : 0" :data-running-cars="mode === 'run' ? runningVehicles.length : 0">
                <div v-for="plan in linePlans" :key="plan.line.id" :data-plan-id="plan.line.id">
                  <button type="button" class="line-focus" :data-focus-line="plan.line.id" :disabled="!plan.items.length" title="聚焦这条线路" @click="frameSceneView(viewMode, { lineId: plan.line.id })">{{ plan.line.name }} ↗</button> · {{ driveName(plan.line.plateId) }} ·
                  <span v-if="plan.trialError" role="alert" class="line-warning">{{ plan.trialError }}</span>
                  <template v-else>{{ plan.route && mode === 'run' && paused ? '已暂停' : plan.state }}</template>
                  <span v-for="vehicle in plan.vehicles" :key="vehicle.id" :data-vehicle-id="vehicle.id" :data-model="vehicle.partId" class="line-vehicle">
                    {{ vehicle.id }} · {{ vehiclePart(vehicle).name }}
                    <span v-if="plan.route && !plan.trialError && mode === 'run'" :data-travel="plan.line.id">{{ linePositions[vehicle.id] }} mm</span>
                  </span>
                  <div v-for="car in plan.blocked" :key="car.id" :data-excluded-vehicle="car.id" class="vehicle-issue">{{ car.id }} · {{ car.reason }}，未参与运行</div>
                </div>
              </div>
              <div
                v-if="runStatusAlert"
                class="demo-overlay-alert"
                :class="runStatusAlert.tone"
                role="status"
              >{{ runStatusAlert.text }}</div>
            </div>
            <div v-if="mode === 'run' && payloadRowCount && !motionSource" class="demo-payload-panel" data-sign-obstacle @pointerdown.stop>
              <div class="demo-payload-title">顶板 · 上表面
                <button type="button" class="btn small ghost" data-payload-plugins @click="editingPayload = 0">负载插件</button>
              </div>
              <div v-if="storageError" role="alert">{{ storageError }}</div>
              <div v-for="row in payloadRowCount" :key="plugins.vehicleIds[row - 1]" class="demo-payload-row">
                <span class="demo-payload-car" :style="{ color: carTone(row - 1) }">{{ plugins.vehicleIds[row - 1] }}</span>
                <select
                  class="demo-payload-select"
                  :aria-label="plugins.vehicleIds[row - 1] + ' 载荷'"
                  :value="payloadChoice[row - 1]"
                  @change="onPayloadChoice(row - 1, $event)"
                >
                  <option v-for="type in builtinPayloads(row - 1)" :key="type.id" :value="type.id">{{ type.name }}</option>
                  <option v-for="def in plugins.pluginsFor(row - 1)" :key="def.id" :value="def.id">{{ def.name }} · 插件</option>
                  <option v-if="!getPayloadDef(payloadChoice[row-1]) && !plugins.find(payloadChoice[row-1],row-1)" :value="payloadChoice[row-1]" disabled>未找到 · {{ payloadChoice[row-1] }}</option>
                </select>
                <template v-if="!getPayloadDef(payloadChoice[row - 1])">
                  <button class="btn small ghost" type="button" data-bind-payload @click="editingPayload = row - 1">绑定变量</button>
                  <span class="payload-status" :title="plugins.status(row-1)">{{ plugins.status(row-1) }}</span>
                </template>
                <template v-if="payloadChoice[row - 1] === 'three_axis'">
                  <button class="btn small ghost" type="button" @click="toggleAxisDemo(row - 1)">
                    {{ payloadAxis[row - 1] ? '暂停三轴' : '三轴动作' }}
                  </button>
                </template>
                <template v-else-if="payloadChoice[row - 1] === 'lift_dual_belt'">
                  <button class="btn small ghost" type="button" @click="toggleLift(row - 1)">
                    {{ payloadLift[row - 1] ? '顶升下降' : '顶升' }}
                  </button>
                  <button class="btn small ghost" type="button" @click="cycleBelts(row - 1)">
                    {{ beltLabel(row - 1) }}
                  </button>
                </template>
              </div>
              <div class="demo-payload-hint">
                {{ payloadHint }}
              </div>
            </div>
            <PayloadDialog v-if="editingPayload >= 0" :host="plugins" :count="payloadRowCount" :in-design="!isDemoSurface && !!current" />
            <div
              v-if="mode === 'run' && !motionSource && selectedInfo && bubblePos.visible"
              class="demo-bubble"
              :style="{ left: `${bubblePos.x}px`, top: `${bubblePos.y}px` }"
            >
              <div class="demo-bubble-head">
                <span class="demo-dot" :style="{ background: selectedInfo.tone }"></span>
                <b>{{ selectedInfo.title }}</b>
                <span class="demo-bubble-kind">{{ selectedInfo.kind }}</span>
                <button class="demo-bubble-close" type="button" @click="clearSelection">×</button>
              </div>
              <div v-for="row in selectedInfo.rows" :key="row.label" class="demo-kv">
                <span>{{ row.label }}</span>
                <b>{{ row.value }}</b>
              </div>
            </div>
            <div v-if="sceneFailed" class="demo-fallback">
              <b>3D 演示暂不可用</b>
              <span>当前浏览器未能启用 WebGL；设备监控与单件预览不受影响。</span>
            </div>
            <div v-if="mode === 'preview' && !sceneFailed && !editMap.length" class="demo-empty-preview">
              <b>当前编辑图为空</b>
              <span>点击「返回地图」放置首件轨道后再查看静态 3D 预览。</span>
            </div>
          </div>
        </div>
        <div v-if="!drawing" class="demo-legend">
          <span class="demo-hint-tag">{{ motionSource ? '卡间位置为估算。更换反馈源会重新缓冲。' : isDemoSurface ? '点击场景中的小车、切轨、直轨或弯道可查看实时状态' : mode === 'edit' ? '2D 俯视编辑：模块库选形态 → 悬停空闲端口预览 → Tab 切 A/B → 点击落轨；「3D 预览」查看当前图，试运行会同时启动各条可用线路' : mode === 'preview' ? '3D 静态预览：不启动小车；未闭环也可查看。摩擦板按闭环运行，销齿直轨支持往返演示。' : '线路独立仿真，摩擦板按闭环运行，销齿车在同向连续直轨上往返。' }}</span>
          <div v-if="isDemoSurface" class="demo-note">
            D = 972.2 mm = R1 B 口端面高出主线 452.2 + 完整弯件台面 520（两端面弦长 = R + T）；T1 行程与原 400 mm 示意值相差 +572.2 mm。
            全部为几何推导与前端示意，未做现场尺寸核实。
          </div>
          <div v-else class="demo-note">
            切换页面会保留编辑图，刷新前请保存。试运行仅做前端仿真。
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import MapEditor2D from '../components/map-editor/MapEditor2D.vue'
import { drawingPreview } from '../twin/editorSession.js'
import DesignBar from '../twin/DesignBar.vue'
import PlanConfig from '../twin/PlanConfig.vue'
import { current, speed, payloads, motion, equipment } from '../twin/editorSession.js'
import { lineDelay } from '../motion/registry.js'
import MotionDialog from '../motion/MotionDialog.vue'
import MotionPanel from '../motion/MotionPanel.vue'
import { useMotion } from '../motion/useMotion.js'
import { applyFeedbackFrame } from '../motion/scene.js'
import RfidLabels from '../components/map-editor/RfidLabels.vue'
import { describeMapReadiness } from '../components/map-editor/mapEditorReadiness.js'
import { driveName, vehiclePart, vehicleMarks } from '../components/track-models/lineConfig.js'
import { planLineRuns } from '../components/track-models/lineRoutes.js'
import { advanceLineTraffic, createLineTraffic, planTraffic, singleHeadPose, SHUTTLE_SEC, WHEEL_SPAN } from '../components/track-models/lineTraffic.js'
import { acceptsPayload } from '../components/track-models/vehicleMounts.js'
import { mapVehicles } from '../components/payloads/mountSettings.js'
import { createRgvPinRackVehicle, PIN_DRIVE } from '../components/track-models/rgvPinRackVehicle.js'
import { editMap, editSigns, editLines, editVehicleLinks } from '../components/map-editor/mapDocumentStore.js'
import SignLayer from '../components/signs/SignLayer.vue'
import SceneSigns from '../components/signs/SceneSigns.vue'
import { stationKey, mountedTargets, withDormant, retainedMounts } from '../components/signs/signRegistry.js'
import { trackValues, attachmentCenter, markerValues, frameReadings, payloadSign, mechanismNode } from '../components/signs/modelSigns.js'
import { markerKey, signTargets } from '../components/signs/signModel.js'
import { RAIL_PROFILE, MM, runwayY } from '../components/track-models/railProfile.js'
import { createSlopeJoints } from '../components/track-models/slopeJoint.js'
import { attachmentPaths, createMapAttachment, mountTrackAttachment, sampleAttachment } from '../components/track-models/trackAttachmentPlacement.js'
import { createRgvVehicle } from '../components/track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../components/track-models/rgvSingleHeadVehicle.js'
import { PITCH, X_T1, buildRoute01, buildRoute02, sampleRoute } from '../components/track-models/loopLayout.js'
import { PAYLOAD_TYPES, getPayloadDef, createPayload } from '../components/track-models/payloadRegistry.js'
import { usePayloads } from '../components/payloads/usePayloads.js'
import PayloadDialog from '../components/payloads/PayloadDialog.vue'
import {
  MODULE_LIST,
  getModule,
  resolveParams,
  createTrackInstance,
  buildPortIndex,
  placeModuleAtPort,
  placeModuleAtPortToFill,
  placeModuleAtPortWithFit,
  fitStraightToGap,
  updateInstanceParamsWithLinkage,
  findAutoClosures,
  autoCloseGap,
  createDefaultMap,
  stationWorld,
  sampleMapRoute,
  sampleMapVehicle,
  straightRiseMm,
  MAP_MARKER_KINDS,
  nextInstanceId
} from '../components/track-models/trackRegistry.js'

const SPEED = 420          // mm/s 巡航速度（示意值）
const CAR_TONES = ['#f59e0b', '#38bdf8']
const CAR_ROUTES = ['P 取货 → A 卸货', 'P 取货 → B 卸货']
const CAR_START = [0, 12000]
const STATION_TONES = { P: '#0ea5e9', A: '#f59e0b', B: '#10b981' }
// R1：01 走 A 直行（progress 0）、02 走 B 分支（1）；R2 反向：01 从 B 口驶来、02 从 A 口驶来。
const SWITCH_PLAN = [
  { mark: 'r1In', dirFor: [0, 1] },
  { mark: 'r2In', dirFor: [1, 0] }
]

const emit = defineEmits(['navigate', 'canvas-state', 'motion-source-change'])
const props = defineProps({
  section: { type: String, default: 'mapeditor' },
  page: { type: String, default: 'editor' },
  active: { type: Boolean, default: true }
})
const isDemoSurface = computed(() => props.page === 'demo')
const drawing = computed(() => !isDemoSurface.value && props.section === 'mapeditor')
const surveying = computed(() => !isDemoSurface.value && props.section === 'survey')
const mapBinding = computed(() => !isDemoSurface.value && props.section === 'mapbind')
const SurveyView = defineAsyncComponent(() => import('./SurveyView.vue'))
const MapBindingView = defineAsyncComponent(() => import('./MapBindingView.vue'))
const configuring = computed(() => !isDemoSurface.value && ['vehicles','signs','marks'].includes(props.section))
const planScopeIsPlan = ref(true)
watch(() => props.section, () => { planScopeIsPlan.value = true })
const canvasFocus = ref(false)
function onCanvasState(value) {
  canvasFocus.value = value.focus
  emit('canvas-state', value)
}

const host = ref(null)
const mapEditor = ref(null)
// 首次进入编辑时才挂载；之后切去 3D 运行仅隐藏，保留 2D 编辑器的撤销/重做栈与存档输入状态。
const editorMounted = ref(!isDemoSurface.value)
const sceneFailed = ref(false)
const paused = ref(false)
const viewMode = ref('global')
const mode = ref(isDemoSurface.value ? 'run' : 'edit')
const dualPosition = ref(1)
const hasDualTransfer = computed(() => editMap.value.some((item) => item.moduleId === 'dual-transfer'))
const runSource = ref('builtin')
const motionDialog = ref(false)
const motionSource = ref('')
const motionTitle = computed(()=>({live:'现场直播',manual:'手动调试',case:'案例回放 · 模拟数据'})[motionSource.value])
const showSimSpeed = computed(() => !isDemoSurface.value && !motionSource.value && props.section === 'simulation' && mode.value === 'run')
const delayLineId = ref('')
const delayLine = computed(() => motionSource.value === 'live'
  ? editLines.value.find(line => line.id === delayLineId.value) || editLines.value[0] : null)
const delayToolbarValue = computed(() => delayLine.value ? lineDelay(motion.value, delayLine.value.id)
  : motionSource.value === 'case' ? motion.value?.delay ?? 0 : null)
const designContextBadge = computed(() => {
  if (motionSource.value === 'live') return '现场反馈 · 延时随方案保存'
  if (motionSource.value === 'case') return '案例回放 · 模拟数据'
  if (motionSource.value === 'manual') return '本机手动调试 · 仅前端仿真'
  return props.section === 'simulation' ? '本机前端仿真' : ''
})
watch(motionSource, value => emit('motion-source-change', !isDemoSurface.value && value === 'live'), { flush: 'sync', immediate: true })
function motionReader(vehicleId) {
  if (motionSource.value==='case') return () => ({status:'回放不读取现场点位'})
  if (motionSource.value==='live') {
    if (!vehicleId) return motionEngine.readAt
    const lineId = motionEngine.targets.value.find(target => target.vehicle === vehicleId)?.lineId
    return point => motionEngine.readAt(point, lineId)
  }
}
const runNotice = ref(null)
const paletteChoice = ref('straight')
const selectedModuleId = ref(null)
const notice = ref('')
const noticeIsError = ref(false)
const forceExtend = ref(false)
const autoPickMode = ref(false)
const autoPickKeys = ref([])
const autoCandidates = ref([])
const freePortCount = ref(0)
const assembled = shallowRef(null)
const payloadLift = ref([false, false])
const payloadBelts = ref([0, 0])
const payloadAxis = ref([false, false])

const builtinMap = createDefaultMap()
const signLayer = ref(null)
const rfidLabels = ref(null)
const previewRfids = shallowRef([])
const showRfidIds = ref(true)
const targets = computed(() => {
  const map=isDemoSurface.value ? signTargets(builtinMap,['RGV-01','RGV-02']) : signTargets(editMap.value,undefined,editLines.value)
  const list=[...map,...mountedTargets(plugins,equipment.value)]
  return isDemoSurface.value ? list : withDormant(list,retainedMounts(editSigns.value.boards,editLines.value))
})
let readings=new Map()
function resolveSign(target) {
  const feedback=motionSource.value && readings.get(target.owner || target.key)
  if (target.station) {
    const group=stationGroup?.children.find(g=>g.userData.stationKey===target.key)
    return {group,values:{state:'已设置',host:target.station,value:target.offset}}
  }
  if (target.payloadId) {
    const car=cars.find(c=>c.vehicleId===target.vehicleId)
    if (!car?.veh.group.visible || mode.value!=='run') return
    const data=motionSource.value ? readings.get('payload:'+target.vehicleId) : {cargo:car.carrying}
    return payloadSign(target,car.payload,data)
  }
  if (target.parent) {
    const owner = moduleRuntimes.get(target.parent)
    const group=owner?.markerGroups?.get(target.key)
    return { group,point:group && attachmentCenter(group),values:markerValues(target,feedback,owner?.instance.name) }
  }
  if (target.moving) {
    const car = cars.find(c => c.vehicleId === target.id)
    if (!car || mode.value !== 'run' || !car.veh.group.visible) return null
    return { group: car.veh.group, values: { ...feedback, state: motionSource.value ? car.feedback || '等待定位' : paused.value ? '暂停' : carState(car), zone: carZone(car),
      load: motionSource.value ? (car.payload?.cargoRead ?? null) : Number(car.carrying), progress: Math.round(100 * car.s / car.route.length) } }
  }
  const runtime = moduleRuntimes.get(target.owner ? target.owner.slice(7) : target.id)
  if (!runtime) return null
  const p = runtime.progress
  const state = mode.value === 'preview' ? '静态预览' : p == null ? '固定轨道' : p <= 0 ? '起始位' : p >= 1 ? '目标位' : '切换中'
  const position=motionSource.value && !runtime.hasPosition ? null : p
  return { group: mechanismNode(runtime.group,target.subId), values: { ...trackValues(target.partId,runtime.params,position),
    ...feedback, state: motionSource.value ? runtime.feedback || '示意姿态' : state, length: runtime.params.length } }
}

const selectedTarget = ref(null)
const selectedInfo = ref(null)
const bubblePos = ref({ x: 0, y: 0, visible: false })

const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
const projVec = new THREE.Vector3()
let pickables = []
let downPos = null

const CENTER = { x: ((4700 + (-1320)) / 2) * MM, z: (2700 / 2) * MM }
const CAM_HOME = new THREE.Vector3(CENTER.x - 2, 27, CENTER.z + 32)

let renderer = null
let scene = null
let camera = null
let controls = null
let pmrem = null
let envTexture = null
let raf = 0
let resizeObserver = null
let themeObserver = null
let cameraTween = null
let prefersReduced = false
let lastTime = 0
let cardTimer = 0
let flowPhase = 0

let cars = []
let fleets = []
const markCars = computed(() => isDemoSurface.value ? ['RGV-01','RGV-02'].map(id => ({ id, kind: 'dual' }))
  : vehicleMarks(editLines.value))
let builtinMarks
function setBodyMarks(next) {
  builtinMarks = next
  for (const car of cars) car.veh.setBodyMarks(next, carPickMeta(car).title)
}
let carInstances = []
let flowParts = []
let moduleRuntimes = new Map()
let portMarkers = []
let markerGroup = null
let stationGroup = null
let ground = null
let highlight = null
let dimLabel = null
let shared = null
let sharedMaterialSet = new Set()
const bridge = { owner: -1, t: 1 }

const selectedModule = computed(() => {
  if (!selectedModuleId.value) return null
  return editMap.value.find((item) => item.id === selectedModuleId.value) || null
})
const selectedDef = computed(() => (selectedModule.value ? getModule(selectedModule.value.moduleId) : null))
const routedModuleCount = computed(() => {
  if (!assembled.value) return 0
  return new Set(assembled.value.steps.map((step) => step.instanceId)).size
})
const loopStatus = computed(() => {
  if (!assembled.value) return freePortCount.value ? `未闭合 · 余 ${freePortCount.value} 空闲口` : '未闭合'
  const length = Math.round(assembled.value.length)
  if (freePortCount.value) return `局部环可运行 · ${length} mm · 仍有 ${freePortCount.value} 空闲口（未全闭合）`
  if (routedModuleCount.value < editMap.value.length) {
    return `端口已全配对 · 可跑局部环 ${length} mm（途经 ${routedModuleCount.value}/${editMap.value.length} 件）`
  }
  return `已完整闭合 · ${length} mm`
})
const loopCoverageNote = computed(() => {
  if (freePortCount.value) return `；目标缺口之外仍有 ${freePortCount.value} 个空闲端口，全图未闭合。`
  if (assembled.value && routedModuleCount.value < editMap.value.length) {
    return '；全图端口已配对，但当前行车路线只取其中一条局部环，其余支路 / 外圈轨道不在本次路线中。'
  }
  return '。'
})
const autoPickHint = computed(() => {
  if (!autoPickMode.value) return ''
  if (!autoPickKeys.value.length) return `请点选第 1 个空闲端口（场景中绿色圆环，共 ${freePortCount.value} 个）。`
  const first = autoPickKeys.value[0]
  return `已选第 1 个端口 ${autoPortLabel(first)}；请再点选另一个空闲端口，系统会立即尝试闭合（再次点击已选端口不会重复计入）。`
})
const linePositions = shallowRef({})
function reportTravel() {
  if (!showLines.value) return
  linePositions.value = Object.fromEntries(cars.map(car => [car.vehicleId, Math.round(car.s)]))
}
const linePlans = computed(() => isDemoSurface.value ? [] : planLineRuns(editMap.value, editLines.value, editVehicleLinks.value).map(planTraffic))
const runnable = computed(() => linePlans.value.filter(plan => plan.route && !plan.trialError))
// 反馈模式沿用实测位置，不套用试运行车距。无有效路径的车仍保留自己的装配。
const feedbackPlans = computed(() => [...runnable.value, ...linePlans.value.filter(p => p.route && p.trialError && p.vehicles.length)])
const runningPlans = computed(() => motionSource.value ? feedbackPlans.value : runnable.value)
const runningVehicles = computed(() => runningPlans.value.flatMap(plan => plan.vehicles))
// 运行车辆的单顶板排在前面，顺序与三维实例一致。未运行车辆和双侧安装面仍在方案内独立保存。
const payloadVehicles = computed(() => {
  if (isDemoSurface.value) return []
  const all = new Map(mapVehicles(editLines.value).map(v => [v.vehicleId, v]))
  const running = feedbackPlans.value.flatMap(p => p.vehicles.map(car => {
    const row = all.get(car.id)
    all.delete(car.id)
    return row
  }))
  return [...running, ...all.values()]
})
const showLines = computed(() => !isDemoSurface.value && (linePlans.value.length > 1 || linePlans.value.some(p => p.vehicles.length > 1 || p.blocked.length || p.vehicles[0]?.partId !== 'rgv-dual' || p.trialError)))
const runSourceLabel = computed(() => {
  if (runSource.value === 'builtin') return '972.2 mm 双线 · 双车'
  if (showLines.value) return runningVehicles.value.length + ' 辆仿真车 · 各线独立运行'
  return assembled.value ? `环长 ${Math.round(assembled.value.length)} mm · 单车` : '未闭合'
})
const paletteHint = computed(() => {
  if (mode.value !== 'edit') return ''
  if (autoPickMode.value) return `自动闭合点选中：${autoPickHint.value}`
  if (!freePortCount.value) return '当前没有空闲端口，请先删除或调整模块。'
  const def = getModule(paletteChoice.value)
  if (paletteChoice.value === 'straight' && forceExtend.value) {
    return `已选「${def?.name || ''}」：按默认长 ${resolveParams(def, {}).length} mm 普通延伸。闭合缺口请用上方「一键闭合」或「点选两个端口」。`
  }
  return `已选「${def?.name || ''}」，点击场景中的绿色空闲端口可吸附放置；只补齐缺口请用上方自动闭合。`
})
const payloadRowCount = computed(() => {
  if (mode.value !== 'run') return 0
  if (runSource.value === 'builtin') return 2
  return runningVehicles.value.length
})
const plugins = usePayloads({
  equipment,
  design: isDemoSurface.value ? null : { current, settings: payloads, vehicles: payloadVehicles, beforeApply: () => mapEditor.value?.recordPayloadChange() },
  scope: isDemoSurface.value ? 'dual' : 'map', vehicleIds: ['RGV-01', 'RGV-02'],
  modelId: 'rgv-dual', count: () => props.active ? payloadRowCount.value : 0,
  mount: resetCarPayload, reader: motionReader
})
const { choices: payloadChoice, editing: editingPayload, storageError } = plugins
const payloadByVehicle = computed(() => Object.fromEntries(plugins.vehicleIds.map((id, i) => {
  const choice = payloadChoice.value[i]
  return [id, plugins.find(choice, i) ?? choice]
})))
const motionEngine = useMotion({plans:linePlans,config:motion,payload:payloadByVehicle,signs:editSigns,source:motionSource})
const { live } = motionEngine
const feedbackClock = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const lastFeedbackTime = computed(()=>live.value.updatedAt==null ? '—' : feedbackClock.format(live.value.updatedAt))
function builtinPayloads(i) {
  return PAYLOAD_TYPES.filter(def => def.id === 'none' || acceptsPayload(plugins.faces[i], def.id, 'payloadMount'))
}
function carTone(i) {
  return plugins.faces[i]?.modelId === 'rgv-pin-rack' ? '#0d9488' : CAR_TONES[i % CAR_TONES.length]
}
function applyMotion(value) {
  mapEditor.value?.applyMotionSettings(value)
  motionDialog.value = false
  if (motionSource.value) {
    const previous=motionSource.value
    motionSource.value=''
    if (previous==='case' && !motionEngine.hasCase.value) setMode('preview')
    else setMotion(previous)
  }
}
const mapReadiness = computed(() => describeMapReadiness({
  moduleCount: editMap.value.length,
  assembled: assembled.value,
  freePortCount: freePortCount.value,
  routedCount: routedModuleCount.value
}))
const runStatusAlert = computed(() => {
  if (mode.value === 'preview' || motionSource.value) return runNotice.value
  if (mode.value !== 'run') return null
  if (runSource.value === 'custom') {
    if (showLines.value) return null
    const state = mapReadiness.value
    if (state.tone === 'ok' || !state.runEntryMessage) return null
    return { tone: 'warn', text: state.runEntryMessage }
  }
  return runNotice.value
})
const payloadHint = computed(() => {
  const count = payloadRowCount.value
  const ids = payloadChoice.value.slice(0, count)
  if (ids.some(id => !getPayloadDef(id))) return '小车行驶由仿真驱动。负载可手动预览，或绑定上行报文和 PLC 变量。'
  const names = ids.map(id => getPayloadDef(id).name)
  if (names.every((name) => name === '无')) {
    return '「无」沿用原有料箱显隐逻辑；切换载荷可演示背板扩展设备，动作仅为前端仿真。'
  }
  return `当前：${names.join(' / ')}；载荷随车体一起位移，顶升/皮带/三轴动作不向真实设备下发。顶升默认离地，两组皮带沿 X 轴面向两侧机台对接口。`
})

function readDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark'
}

function makeLabel(text, tone) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgba(12, 18, 28, 0.82)'
  if (ctx.roundRect) {
    ctx.beginPath()
    ctx.roundRect(8, 24, 496, 80, 26)
    ctx.fill()
  } else {
    ctx.fillRect(8, 24, 496, 80)
  }
  ctx.strokeStyle = tone || '#38bdf8'
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.fillStyle = '#f8fafc'
  ctx.font = '600 54px "Microsoft YaHei", system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 256, 66)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
}

function buildStationMarker(station) {
  const group = new THREE.Group()
  const tone = STATION_TONES[station.key] || '#38bdf8'
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.62, 64),
    new THREE.MeshBasicMaterial({ color: tone, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false })
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.004
  group.add(ring)
  const label = makeLabel(`${station.key} 工位`, tone)
  label.position.y = 1.2
  label.scale.set(2.4, 0.6, 1)
  group.add(label)
  group.position.set(station.world.x * MM, station.world.y * MM, station.world.z * MM)
  return group
}

// ---------- 场景与模型生命周期 ----------

function isSharedMaterial(material) {
  return !!material && sharedMaterialSet.has(material)
}

function disposeObject3D(root) {
  root.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose()
    obj.geometry?.dispose?.()
    const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
    for (const m of mats) {
      if (isSharedMaterial(m)) continue
      m.map?.dispose?.()
      m.dispose?.()
    }
  })
}

function clearChildren(group) {
  if (!group) return
  while (group.children.length) {
    const child = group.children.pop()
    disposeObject3D(child)
    group.remove(child)
  }
}

function buildModuleMeta(instance) {
  const def = getModule(instance.moduleId, instance.plateId)
  return {
    kind: 'module',
    instanceId: instance.id,
    title: instance.name || def?.name || instance.moduleId,
    tone: def?.tone || '#94a3b8',
    uiKind: def?.uiKind || '轨道模块',
    moduleKind: def?.kind || 'straight'
  }
}

function buildTrackAttachments(runtime, instance) {
  if (!instance.markers) return
  runtime.markerGroups = new Map()
  const paths = attachmentPaths(runtime)
  for (const kind of MAP_MARKER_KINDS) {
    for (const marker of instance.markers[kind] || []) {
      const path = paths.get(marker.pathId)
      const point = path && sampleAttachment(path, marker.offset)
      if (point) {
        const group = createMapAttachment(kind, marker, runtime.def.railPlate)
        const key = markerKey(instance, kind, marker)
        runtime.markerGroups.set(key, group)
        group.traverse(obj => { if (obj.isMesh) obj.userData.markerKey = key })
        mountTrackAttachment(runtime, group, marker, point)
      }
    }
  }
}

function addRuntime(instance, joints = []) {
  const def = getModule(instance.moduleId, instance.plateId)
  if (!def) return
  const runtime = createTrackInstance(instance, { materials: shared })
  for (const joint of joints) runtime.group.add(joint)
  runtime.instance = instance
  runtime.def = def
  if (runtime.setProgress) {
    const raw = runtime.setProgress.bind(runtime)
    runtime.progress = 0
    runtime.setProgress = (t) => {
      runtime.progress = t
      raw(t)
    }
    runtime.setProgress(def.kind === 'translation' ? 1 : 0)
  }
  if (runtime.flowParts) runtime.flowParts.flowMat.opacity = 0.45
  buildTrackAttachments(runtime, instance)
  scene.add(runtime.group)
  registerPickable(runtime.group, buildModuleMeta(instance))
  moduleRuntimes.set(instance.id, runtime)
}

function disposeMapObjects() {
  previewRfids.value = []
  for (const runtime of moduleRuntimes.values()) {
    scene.remove(runtime.group)
    disposeObject3D(runtime.group)
  }
  moduleRuntimes = new Map()
  flowParts = []
  clearPortMarkers()
  if (stationGroup) clearChildren(stationGroup)
  if (highlight) {
    scene.remove(highlight)
    highlight.dispose?.()
    highlight = null
  }
  if (dimLabel) {
    scene.remove(dimLabel)
    dimLabel.material?.map?.dispose?.()
    dimLabel.material?.dispose?.()
    dimLabel = null
  }
}

function buildSceneMap(instances) {
  disposeMapObjects()
  const joints = createSlopeJoints(instances, shared)
  for (const instance of instances) addRuntime(instance, joints.get(instance.id))
  flowParts = [...moduleRuntimes.values()].map((runtime) => runtime.flowParts).filter(Boolean)
  refreshStations()
  if (mode.value === 'edit') refreshPortMarkers()
  else clearPortMarkers()
  rebuildPickables()
}

// ---------- 空闲端口与闭环推导 ----------

function clearPortMarkers() {
  if (!markerGroup) return
  clearChildren(markerGroup)
  portMarkers = []
  rebuildPickables()
}

function makePortMarker(entry) {
  const group = new THREE.Group()
  const picked = autoPickMode.value && autoPickKeys.value.includes(entry.key)
  const color = picked ? 0xf59e0b : 0x22c55e
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(picked ? 0.17 : 0.15, picked ? 0.28 : 0.22, 32),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
  )
  ring.rotation.x = -Math.PI / 2
  ring.renderOrder = 12
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.2, 12),
    new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false })
  )
  cone.rotation.x = Math.PI / 2
  cone.position.z = 0.18
  cone.renderOrder = 12
  if (picked) cone.scale.set(1.35, 1.35, 1.35)
  // 绿色圆环是空心的、锥体又很细；给每个空闲端口补一片不可见的水平拾取面，
  // 让真实画布上的圆环中心及周围也能命中端口，而不必恰好点到环线或锥体。
  // 它不参与显示（opacity 0、不写颜色/深度），但仍由 Raycaster 正常拾取。
  const hitArea = new THREE.Mesh(
    new THREE.CircleGeometry(0.36, 32),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
  )
  hitArea.name = 'port-hit-area'
  hitArea.rotation.x = -Math.PI / 2
  hitArea.position.y = 0.002
  group.add(ring, cone, hitArea)
  group.position.set(entry.world.x * MM, (entry.world.y || 0) * MM + 0.05, entry.world.z * MM)
  group.rotation.y = Math.atan2(entry.dir.dirX, entry.dir.dirZ)
  const meta = { kind: 'port', key: entry.key, world: entry.world, dir: entry.dir }
  group.traverse((child) => {
    if (child.isMesh) child.userData.pickMeta = meta
  })
  return group
}

function refreshPortMarkers() {
  if (!markerGroup) return
  clearChildren(markerGroup)
  portMarkers = []
  const { free } = buildPortIndex(editMap.value)
  freePortCount.value = free.length
  for (const entry of free) {
    const marker = makePortMarker(entry)
    markerGroup.add(marker)
    portMarkers.push(marker)
  }
  assembled.value = runnable.value[0]?.route ?? null
  rebuildPickables()
}

function refreshAssemblyOnly() {
  const { free } = buildPortIndex(editMap.value)
  freePortCount.value = free.length
  assembled.value = runnable.value[0]?.route ?? null
}

function refreshStations() {
  if (!stationGroup) return
  clearChildren(stationGroup)
  const instances = mode.value === 'run'
    ? (runSource.value === 'builtin' ? builtinMap : editMap.value)
    : editMap.value
  for (const instance of instances) {
    const station = stationWorld(instance)
    if (station) {
      const group=buildStationMarker(station)
      group.userData.stationKey=stationKey(instance)
      stationGroup.add(group)
    }
  }
}

// ---------- 拾取 ----------

function registerPickable(root, meta) {
  root.traverse((child) => {
    if (child.isMesh) child.userData.pickMeta = meta
  })
}

function rebuildPickables() {
  pickables = []
  for (const runtime of moduleRuntimes.values()) pickables.push(runtime.group)
  for (const marker of portMarkers) pickables.push(marker)
  for (const car of cars) pickables.push(car.veh.group)
}

function clearSelection() {
  selectedTarget.value = null
  selectedInfo.value = null
  bubblePos.value.visible = false
}

function selectModule(id) {
  selectedModuleId.value = id
  refreshHighlight()
  clearSelection()
}

function refreshHighlight() {
  if (highlight) {
    scene.remove(highlight)
    highlight.dispose?.()
    highlight = null
  }
  if (mode.value !== 'edit' || !selectedModuleId.value) return
  const runtime = moduleRuntimes.get(selectedModuleId.value)
  if (!runtime) return
  highlight = new THREE.BoxHelper(runtime.group, 0xf59e0b)
  scene.add(highlight)
}

function syncSelectedInfo() {
  const sel = selectedTarget.value
  if (!sel) {
    selectedInfo.value = null
    return
  }
  if (sel.kind === 'vehicle') {
    const car = cars[sel.carIndex]
    if (!car) {
      selectedInfo.value = null
      return
    }
    selectedInfo.value = {
      title: sel.title,
      kind: sel.uiKind || 'RGV 小车',
      tone: sel.tone,
      rows: [
        { label: '状态', value: carState(car) },
        { label: '区段', value: carZone(car) },
        { label: '载荷', value: carPayloadInfo(car) },
        { label: '路线', value: car.line ? car.line.name + ' · ' + driveName(car.line.plateId) : CAR_ROUTES[car.index] },
        { label: '载货', value: car.carrying ? '已装载料箱' : '空载' },
        { label: '进度', value: `${Math.round((car.s / car.route.length) * 100)}%` }
      ]
    }
    return
  }
  if (sel.kind !== 'module') return
  const instances = mode.value === 'run'
    ? (runSource.value === 'builtin' ? builtinMap : editMap.value)
    : editMap.value
  const instance = instances.find((item) => item.id === sel.instanceId)
  if (!instance) {
    selectedInfo.value = null
    return
  }
  const def = getModule(instance.moduleId, instance.plateId)
  const params = resolveParams(def, instance.params)
  const runtime = moduleRuntimes.get(instance.id)
  const rows = []
  if (def?.kind === 'straight') {
    rows.push({ label: '有效长度', value: `${Math.round(params.length)} mm` })
    rows.push({ label: '坡度', value: `${params.slopeDeg ?? 0}°` })
    rows.push({ label: '出口相对入口', value: `${Number(straightRiseMm(params).toFixed(2))} mm` })
    rows.push({ label: '截面', value: def.railPlate.name })
    if (instance.station) rows.push({ label: '工位', value: `${instance.station.key} · 偏移 ${Math.round(instance.station.offset)} mm` })
  } else if (def?.kind === 'curve') {
    rows.push({ label: '规格', value: 'R300 · 90°' })
    rows.push({ label: '转向', value: instance.moduleId === 'curve-left' ? '左转' : '右转' })
    rows.push({ label: '两端直段', value: '220 mm' })
  } else if (def?.kind === 'rotation') {
    const p = runtime?.progress ?? 0
    rows.push({
      label: '当前档位',
      value: p < 0.15 ? 'A 口直行 (+30 / -1 mm)' : p > 0.85 ? 'B 口转弯 (-1 / +30 mm)' : `切换中 ${Math.round(p * 100)}%（禁止驶入）`
    })
    rows.push({ label: '动作机构', value: '三区域同步反向升降' })
    rows.push({ label: '互锁', value: '0<t<1 禁止驶入' })
  } else if (def?.kind === 'dualTransfer') {
    const progress = runtime?.progress ?? 0
    rows.push({ label: '当前位置', value: progress === 0 ? '1 号位 · 主轨直通' : progress === 1 ? '2 号位 · 副轨直通' : '双轨横移中' })
    rows.push({ label: '单根轨长', value: params.length + ' mm' }, { label: '中心距', value: params.pitch + ' mm' })
  } else if (def?.kind === 'translation') {
    const p = runtime?.progress ?? 0
    const busy = bridge.owner >= 0
    rows.push({
      label: '当前位置',
      value: busy ? `载 RGV-0${bridge.owner + 1} 横移中` : p < 0.5 ? '下位对接 (A 线)' : '上位对接 (B 线)'
    })
    rows.push({ label: '双线中心距', value: `${params.pitch} mm` })
    rows.push({ label: '总长 / 开口', value: `${params.length} / ${params.opening} mm` })
  }
  selectedInfo.value = {
    title: sel.title,
    kind: sel.uiKind || def?.uiKind || '轨道模块',
    tone: sel.tone,
    rows
  }
}

function updateBubblePosition() {
  const sel = selectedTarget.value
  const el = host.value
  if (mode.value !== 'run' || !sel || !camera || !el) {
    bubblePos.value.visible = false
    return
  }
  const runtime = sel.kind === 'module' ? moduleRuntimes.get(sel.instanceId) : cars[sel.carIndex]?.veh
  const root = sel.kind === 'module' ? runtime?.group : cars[sel.carIndex]?.veh?.group
  if (!root) {
    bubblePos.value.visible = false
    return
  }
  root.getWorldPosition(projVec)
  projVec.y += sel.kind === 'vehicle' ? 1.1 : 0.75
  projVec.project(camera)
  if (projVec.z > 1) {
    bubblePos.value.visible = false
    return
  }
  const w = el.clientWidth || 720
  const h = el.clientHeight || 520
  const x = Math.min(Math.max(110, (projVec.x * 0.5 + 0.5) * w), w - 110)
  const y = Math.min(Math.max(24, (-projVec.y * 0.5 + 0.5) * h), h - 24)
  bubblePos.value = { x, y, visible: true }
}

function onPointerDown(e) {
  downPos = { x: e.clientX, y: e.clientY }
}

function onPointerUp(e) {
  if (!downPos || !camera || !renderer) return
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(pickables, true)
  if (mode.value !== 'edit') {
    const station=stationGroup && raycaster.intersectObjects(stationGroup.children,true)[0]
    if (station && signLayer.value?.openHit(station.object)) { clearSelection(); return }
    if (signLayer.value?.openHit(hits.find(h=>h.object.isMesh)?.object)) { clearSelection(); return }
  }
  if (mode.value === 'preview') {
    editPreviewRfid(hits.find(hit => hit.object.isMesh)?.object.userData.markerKey)
    return
  }
  const portHit = hits.find((hit) => hit.object?.userData?.pickMeta?.kind === 'port')
  const hit = portHit || hits.find((item) => item.object?.userData?.pickMeta)
  if (!hit) {
    if (mode.value === 'edit') {
      selectedModuleId.value = null
      refreshHighlight()
    } else {
      clearSelection()
    }
    return
  }
  const meta = hit.object.userData.pickMeta
  if (mode.value === 'edit') {
    if (meta.kind === 'port') {
      if (autoPickMode.value) pickAutoPort(meta.key)
      else placeFromPort(meta)
    }
    else if (meta.kind === 'module') selectModule(meta.instanceId)
    return
  }
  const signKey = meta.kind === 'module' ? 'module:' + meta.instanceId : 'vehicle:' + cars[meta.carIndex]?.vehicleId
  const attachment = hit.object.userData.markerKey
  if ((attachment && signLayer.value?.open(attachment)) || signLayer.value?.open(signKey)) {
    clearSelection()
    return
  }
  selectedTarget.value = meta
  syncSelectedInfo()
  updateBubblePosition()
}

// ---------- 编辑操作 ----------

function showNotice(text) {
  notice.value = text
  noticeIsError.value = false
}

function showError(text) {
  notice.value = text
  noticeIsError.value = true
}

function displayMm(value, digits = 3) {
  if (!Number.isFinite(value)) return '—'
  const rounded = Number(value.toFixed(digits))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function autoPortLabel(key) {
  const entry = buildPortIndex(editMap.value).entries.find((item) => item.key === key)
  return entry ? `${entry.instance.name || entry.instance.id}:${entry.portId}` : key
}

function resetAutoTools() {
  autoPickMode.value = false
  autoPickKeys.value = []
  autoCandidates.value = []
}

function toggleAutoPick() {
  if (autoPickMode.value) {
    resetAutoTools()
    refreshPortMarkers()
    showNotice('已取消端口点选；选择模块后点击绿色空闲端口仍可吸附放置。')
    return
  }
  if (freePortCount.value < 2) {
    resetAutoTools()
    refreshPortMarkers()
    showError(freePortCount.value === 0
      ? '当前没有空闲端口可点选；可以切换到运行演示。'
      : '当前只有一个空闲端口，至少还需要另一个空闲端才能点选闭合；请先补放缺失的轨道或恢复默认闭环。')
    return
  }
  autoPickMode.value = true
  autoPickKeys.value = []
  autoCandidates.value = []
  refreshPortMarkers()
  showNotice('已进入端口点选闭合：请依次点击两个空闲端口，系统会自动适配长度或缩短略超长的已接直轨，无需输入尺寸。')
}

function pickAutoPort(key) {
  if (!autoPickKeys.value.length) {
    autoPickKeys.value = [key]
    autoCandidates.value = []
    refreshPortMarkers()
    showNotice(`已选第 1 个端口 ${autoPortLabel(key)}；请再点选另一个空闲端口。`)
    return
  }
  const first = autoPickKeys.value[0]
  if (first === key) {
    showNotice(`${autoPortLabel(key)} 已是第 1 个端口，请点选另一个空闲端口。`)
    return
  }
  autoPickKeys.value = [first, key]
  refreshPortMarkers()
  applyAutoClose(first, key)
}

function applyAutoClose(fromKey, toKey) {
  const result = autoCloseGap(editMap.value, fromKey, toKey)
  if (result.status !== 'closed') {
    autoPickKeys.value = []
    refreshPortMarkers()
    showError(result.message || '两端无法自动闭合，地图未改动。请改选朝向彼此的空闲端口。')
    return
  }
  resetAutoTools()
  editMap.value = result.instances
  let focusId = null
  if (result.addedInstance) {
    const added = editMap.value.find((item) => item.id === result.addedInstance.id)
    if (added) {
      addRuntime(added)
      focusId = added.id
    }
  } else {
    // 自动缩短只替换已有直轨，不新增模块：按 changedIds 重建渲染与拾取对象。
    for (const id of result.changedIds || []) {
      const next = editMap.value.find((item) => item.id === id)
      if (next) rebuildRuntime(next)
    }
    focusId = result.repairedInstanceId || result.changedIds?.[0] || null
  }
  refreshPortMarkers()
  refreshStations()
  if (focusId) selectModule(focusId)
  showNotice(result.message)
}

function closeReadyGap() {
  resetAutoTools()
  const scan = findAutoClosures(editMap.value)
  if (scan.status === 'ready') {
    applyAutoClose(scan.candidates[0].fromKey, scan.candidates[0].toKey)
    return
  }
  refreshPortMarkers()
  if (scan.status === 'ambiguous') {
    autoCandidates.value = scan.candidates
    showNotice(`找到 ${scan.candidates.length} 个可闭合目标，未自动改动地图；请从列表中点选一个，或改为「点选两个端口」。`)
    return
  }
  if (scan.freeCount === 0) {
    showNotice('当前没有空闲端口，无需再闭合；可以切换到运行演示。')
    return
  }
  if (scan.freeCount < 2) {
    showError('当前只有一个空闲端口，至少还需要另一个空闲端才能自动闭合；请先补放缺失的轨道或恢复默认闭环。')
    return
  }
  const detail = scan.freeCount === 2 && scan.rejected.length === 1 ? ` ${scan.rejected[0].message}` : ''
    showError(`有 ${scan.freeCount} 个空闲端口，但没有可自动闭合的端口对。两端需分属不同轨道、同层并朝向缺口（补段 1–6000 mm、偏转不超过 30°；已单端接好的直轨越过目标不超过 30 mm 可自动缩短）。${detail} 可点「点选两个端口」检查具体原因，或先调整 / 删除明显错位的轨道。`)
}

function placeFromPort(portMeta) {
  const def = getModule(paletteChoice.value)
  if (!def) return
  const params = resolveParams(def, {})
  // 直轨默认按真实缺口拟合；过短、超长、多候选时明确拒绝，只有勾选「仅普通延伸」才跳过拟合。
  const result = placeModuleAtPortWithFit(def.id, params, portMeta.key, editMap.value, {
    forceExtend: paletteChoice.value === 'straight' && forceExtend.value
  })
  if (result.status !== 'fitted' && result.status !== 'placed') {
    showError(result.message || '无法在该端口放置模块，地图未改动。')
    return
  }
  const pose = result.pose
  const instance = {
    id: nextInstanceId(editMap.value),
    moduleId: def.id,
    name: def.name,
    params: result.params,
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rot: pose.rot,
    station: null
  }
  editMap.value.push(instance)
  addRuntime(instance)
  autoCandidates.value = []
  autoPickKeys.value = []
  refreshPortMarkers()
  selectModule(instance.id)
  showNotice(result.message)
}

function fitSelectedToGap() {
  const instance = selectedModule.value
  if (!instance) return
  const result = fitStraightToGap(editMap.value, instance.id)
  if (result.status !== 'fitted') {
    showError(result.message)
    return
  }
  editMap.value = result.instances
  autoCandidates.value = []
  autoPickKeys.value = []
  for (const id of result.changedIds || [instance.id]) {
    const next = result.instances.find((item) => item.id === id)
    if (next) rebuildRuntime(next)
  }
  refreshPortMarkers()
  refreshStations()
  showNotice(result.message)
}

function deleteSelected() {
  const id = selectedModuleId.value
  if (!id) return
  const index = editMap.value.findIndex((item) => item.id === id)
  if (index < 0) return
  const instance = editMap.value[index]
  editMap.value.splice(index, 1)
  autoCandidates.value = []
  autoPickKeys.value = []
  const runtime = moduleRuntimes.get(id)
  if (runtime) {
    scene.remove(runtime.group)
    disposeObject3D(runtime.group)
    moduleRuntimes.delete(id)
    flowParts = [...moduleRuntimes.values()].map((item) => item.flowParts).filter(Boolean)
  }
  selectedModuleId.value = null
  refreshHighlight()
  refreshPortMarkers()
  refreshStations()
  let hint = ''
  const autoScan = findAutoClosures(editMap.value)
  if (autoScan.status === 'ready') {
    hint = ` 检测到可自动闭合的缺口 ${autoScan.candidates[0].fromLabel} ↔ ${autoScan.candidates[0].toLabel}，点上方「一键闭合」即可自动适配。`
  } else if (autoScan.status === 'ambiguous') {
    hint = ` 检测到 ${autoScan.candidates.length} 个可闭合目标，点上方「一键闭合」查看并选择。`
  } else if (autoScan.freeCount >= 2) {
    hint = ' 当前没有可直接自动补段的端口对，可点「点选两个端口」检查具体原因。'
  }
  showNotice(`已删除选中模块「${instance.name || getModule(instance.moduleId)?.name || id}」。${hint}`)
}

function rebuildRuntime(instance) {
  const runtime = moduleRuntimes.get(instance.id)
  if (runtime) {
    scene.remove(runtime.group)
    disposeObject3D(runtime.group)
    moduleRuntimes.delete(instance.id)
  }
  addRuntime(instance)
  flowParts = [...moduleRuntimes.values()].map((item) => item.flowParts).filter(Boolean)
  refreshHighlight()
}

function onParamChange(key, event) {
  const instance = selectedModule.value
  const def = selectedDef.value
  if (!instance || !def?.params?.[key]) return
  const oldValue = resolveParams(def, instance.params)[key]
  const result = updateInstanceParamsWithLinkage(editMap.value, instance.id, { [key]: event.target.value })
  if (!result.ok) {
    // 拒绝时数据从未改动；把输入框恢复为实际生效值，避免界面显示一个没有落地的尺寸。
    event.target.value = displayMm(oldValue)
    showError(result.message)
    return
  }
  editMap.value = result.instances
  autoCandidates.value = []
  autoPickKeys.value = []
  for (const id of result.changedIds || []) {
    const next = result.instances.find((item) => item.id === id)
    if (next) rebuildRuntime(next)
  }
  refreshPortMarkers()
  refreshStations()
  event.target.value = displayMm(result.params[key])
  showNotice(result.message)
}

function toggleStation(key) {
  const instance = selectedModule.value
  const def = selectedDef.value
  if (!instance || !def?.params?.length) return
  if (instance.station?.key === key) {
    instance.station = null
  } else {
    for (const other of editMap.value) {
      if (other !== instance && other.station?.key === key) other.station = null
    }
    const half = resolveParams(def, instance.params).length / 2
    const offset = instance.station?.offset ?? Math.round(-half * 0.28)
    instance.station = { key, offset: Math.min(half, Math.max(-half, offset)) }
  }
  refreshStations()
  refreshAssemblyOnly()
  showNotice(instance.station ? `已标记 ${instance.station.key} 工位` : '已清除工位标记')
}

function clearStation() {
  const instance = selectedModule.value
  if (!instance) return
  instance.station = null
  refreshStations()
  refreshAssemblyOnly()
  showNotice('已清除工位标记')
}

function onStationOffset(event) {
  const instance = selectedModule.value
  const def = selectedDef.value
  if (!instance?.station || !def?.params?.length) return
  const half = resolveParams(def, instance.params).length / 2
  let value = Number(event.target.value)
  if (!Number.isFinite(value)) value = 0
  instance.station = { ...instance.station, offset: Math.min(half, Math.max(-half, value)) }
  refreshStations()
  refreshAssemblyOnly()
  event.target.value = instance.station.offset
}

// ---------- 地图文件 ----------

function toggleIo() {
  mapEditor.value?.toggleIo()
}

function restoreDefault() {
  mapEditor.value?.restoreDefault()
}

async function createBlankMap() {
  if (isDemoSurface.value) return
  if (mode.value !== 'edit') setMode('edit')
  editorMounted.value = true
  await nextTick()
  // 始终经编辑器提交到历史栈，切换模式也不会绕过撤销保护。
  mapEditor.value?.createBlankMap?.()
}

// ---------- 视图 ----------

/**
 * 按当前场景的真实包围盒与画布宽高比取景。
 * 相机沿固定的全局/俯视方向退到刚好容纳八个角点的距离，因而偏离默认中心的
 * 自定义地图、单件小图与窄屏画布都仍能看到完整轨道，而不是只围绕默认 CENTER。
 */
function computeSceneFraming(kind = 'global', lineId) {
  if (!camera || !controls) return null
  const box = new THREE.Box3()
  for (const runtime of moduleRuntimes.values()) {
    if (lineId && runtime.instance.lineId !== lineId) continue
    if (runtime.expandMotionBounds) runtime.expandMotionBounds(box)
    else box.expandByObject(runtime.group)
  }
  if (box.isEmpty()) return null
  const target = box.getCenter(new THREE.Vector3())
  if (ground) ground.position.y = Math.min(0, box.min.y - 0.01)
  const back = kind === 'top'
    ? new THREE.Vector3(0, 1, 0.0003).normalize()
    : new THREE.Vector3(-0.35, 1, 0.75).normalize()
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), back)
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0)
  right.normalize()
  const up = new THREE.Vector3().crossVectors(back, right).normalize()
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const tanH = tanV * Math.max(0.2, camera.aspect || 1.6)
  let required = 0
  const corner = new THREE.Vector3()
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).sub(target)
        const along = corner.dot(back)
        required = Math.max(
          required,
          along + Math.abs(corner.dot(right)) / tanH,
          along + Math.abs(corner.dot(up)) / tanV
        )
      }
    }
  }
  const distance = Math.max(7, required * 1.09 + 1)
  return {
    position: target.clone().addScaledVector(back, distance),
    target,
    distance, radius: box.getSize(new THREE.Vector3()).length()/2
  }
}

function frameSceneView(kind = 'global', { animate = false, lineId } = {}) {
  if (!camera || !controls) return false
  const framing = computeSceneFraming(kind, lineId)
  if (!framing) return false
  controls.maxDistance = Math.max(90, framing.distance * 1.8)
  camera.far = Math.max(260, controls.maxDistance + framing.radius + 10)
  camera.updateProjectionMatrix()
  if (animate) {
    cameraTween = {
      fromPos: camera.position.clone(),
      toPos: framing.position,
      fromTarget: controls.target.clone(),
      toTarget: framing.target,
      t: 0,
      dur: prefersReduced ? 0.001 : (kind === 'top' ? 0.55 : 0.5)
    }
  } else {
    cameraTween = null
    camera.position.copy(framing.position)
    controls.target.copy(framing.target)
    controls.update()
  }
  return true
}

function setView(next) {
  viewMode.value = next
  if (!camera || !controls) return
  frameSceneView(next, { animate: true })
}

function fitView() {
  if (mode.value === 'edit') {
    mapEditor.value?.fitView()
    return
  }
  if (!camera || !controls) return
  viewMode.value = 'global'
  frameSceneView('global', { animate: true })
}

// ---------- 小车 ----------

function disposeCars() {
  for (const car of cars) {
    if (car.veh?.group) scene.remove(car.veh.group)
    car.veh?.dispose?.()
  }
  cars = []
  fleets = []
  carInstances = []
  bridge.owner = -1
  bridge.t = 1
  rebuildPickables()
}

function carPickMeta(car) {
  return {
    kind: 'vehicle',
    carIndex: car.index,
    title: car.vehicleId,
    tone: car.tone,
    uiKind: 'RGV 小车'
  }
}

/** 按当前车号和安装面挂载或卸载载荷。 */
function mountCarPayload(index) {
  const car = cars[index]
  if (mode.value !== 'run' || !car || car.vehicleId !== plugins.vehicleIds[index]) return
  const type = payloadChoice.value[index] || 'none'
  const payload = getPayloadDef(type) ? createPayload(type, {}) : plugins.create(index)
  car.veh.mountPayload(payload)
  car.payload = payload
  if (!payload) return
  if (type === 'three_axis') payload.setDemo?.(!!payloadAxis.value[index])
  if (type === 'lift_dual_belt') {
    payload.setLiftTarget?.(!!payloadLift.value[index])
    payload.setBeltSpeed?.(payloadBelts.value[index] || 0)
  }
  payload.setCargoVisible?.(car.carrying)
  // 载荷挂在车体之后才创建，需要补注册拾取元数据，点击载荷仍弹出该车状态气泡。
  registerPickable(payload.group, carPickMeta(car))
}

function syncCarPayloads() {
  for (const car of cars) mountCarPayload(car.index)
}

function onPayloadChoice(index, event) {
  if (!plugins.apply(index, event.target.value)) event.target.value = payloadChoice.value[index]
}

function resetCarPayload(index) {
  payloadLift.value[index] = false
  payloadBelts.value[index] = 0
  payloadAxis.value[index] = false
  mountCarPayload(index)
  syncSelectedInfo()
}

function toggleLift(index) {
  const payload = cars[index]?.payload
  if (!payload?.toggleLift) return
  payloadLift.value[index] = payload.toggleLift()
  syncSelectedInfo()
}

function cycleBelts(index) {
  const payload = cars[index]?.payload
  if (!payload?.cycleBelts) return
  payloadBelts.value[index] = payload.cycleBelts()
  syncSelectedInfo()
}

function toggleAxisDemo(index) {
  const payload = cars[index]?.payload
  if (!payload?.toggleDemo) return
  payloadAxis.value[index] = payload.toggleDemo()
  syncSelectedInfo()
}

function beltLabel(index) {
  const dir = payloadBelts.value[index] || 0
  // 按钮文字表示下一次点击的动作，与顶升按钮的“顶升/顶升下降”保持一致。
  if (dir > 0) return '皮带反转'
  if (dir < 0) return '皮带停止'
  return '皮带正转'
}

function resetPayloadActions() {
  cars.forEach((car, index) => {
    payloadLift.value[index] = false
    payloadBelts.value[index] = 0
    payloadAxis.value[index] = false
    car.payload?.setLiftTarget?.(false)
    car.payload?.setBeltSpeed?.(0)
    car.payload?.setDemo?.(false)
  })
}

function buildCarsBuiltin() {
  const routes = [buildRoute01(), buildRoute02()]
  cars = routes.map((route, index) => {
    const veh = createRgvVehicle(RAIL_PROFILE, {
      cargo: true,
      anisotropy: renderer.capabilities.getMaxAnisotropy(),
      screenText: '—'
    })
    scene.add(veh.group)
    carInstances.push(veh)
    const car = {
      index,
      vehicleId: 'RGV-0' + (index + 1),
      kind: 'builtin',
      route,
      s: CAR_START[index],
      radius: Math.max(0.02, veh.axleY - runwayY(RAIL_PROFILE)),
      tone: CAR_TONES[index],
      veh,
      payload: null,
      shuttle: null,
      waiting: false,
      carrying: false
    }
    veh.setLampColor(car.tone)
    veh.setCargoVisible(false)
    veh.setBodyMarks(builtinMarks, carPickMeta(car).title)
    const p = sampleRoute(route, car.s)
    placeCar(car, p.x, p.z, Math.atan2(p.dx, p.dz))
    registerPickable(veh.group, carPickMeta(car))
    return car
  })
  syncCarPayloads()
  bridge.owner = -1
  bridge.t = 1
  setTranslationProgress(1)
  rebuildPickables()
}

function buildCarsCustom() {
  for (const plan of runningPlans.value) {
    const { line, items, route, vehicles } = plan
    const group = vehicles.map(({ id: vehicleId, partId }) => {
      const index = cars.length
      const screenText = vehicleId.slice(-2)
      const options = { cargo: partId === 'rgv-dual', anisotropy: renderer.capabilities.getMaxAnisotropy(), screenText }
      let veh
      if (partId === 'rgv-pin-rack') veh = createRgvPinRackVehicle(options)
      else if (partId === 'rgv-single-head') veh = createRgvSingleHeadVehicle(RAIL_PROFILE, options)
      else if (partId === 'rgv-dual') veh = createRgvVehicle(RAIL_PROFILE, options)
      else throw Error('没有该车型的线路仿真模型：' + partId)
      const car = {
        index, vehicleId, partId, kind: 'custom', line, items, route, veh,
        radius: route.rack ? null : Math.max(0.02, veh.axleY - runwayY(RAIL_PROFILE)),
        tone: carTone(index), payload: null, carrying: false, s: 0
      }
      scene.add(veh.group)
      carInstances.push(veh)
      veh.setBodyMarks(editSigns.value.bodyMarks, vehicleId)
      cars.push(car)
      if (motionSource.value) veh.group.visible = false
      registerPickable(veh.group, carPickMeta(car))
      return car
    })
    if (!motionSource.value) fleets.push(resetFleet(plan, group))
  }
  reportTravel()
  resetPayloadActions()
  syncCarPayloads()
  rebuildPickables()
}

function setTranslationProgress(t) {
  const runtime = findRuntimeByKind('translation')
  runtime?.setProgress?.(t)
}

function resetFleet(plan, cars) {
  const fleet = createLineTraffic(plan, cars)
  for (const step of plan.route.steps) {
    const runtime = moduleRuntimes.get(step.instanceId)
    if (runtime?.def?.kind === 'rotation') runtime.setProgress(step.variantId === 'b' ? 1 : 0)
  }
  displayFleet(fleet, true)
  return fleet
}

function findRuntimeByKind(kind) {
  for (const runtime of moduleRuntimes.values()) {
    if (runtime.def?.kind === kind) return runtime
  }
  return null
}

function rotationRuntimes() {
  return [...moduleRuntimes.values()].filter((runtime) => runtime.def?.kind === 'rotation')
}

function placeCar(car, x, z, heading, y = 0, pitch = 0) {
  car.veh.group.position.set(x * MM, y * MM, z * MM)
  car.veh.group.rotation.set(-pitch, heading, 0, 'YXZ')
}

function placeCustomCar(car) {
  if (car.partId === 'rgv-single-head') {
    const p = singleHeadPose(car.route, car.s)
    car.direction = p.direction
    placeCar(car, p.x, p.z, p.heading, p.y, p.pitch)
    car.veh.setSteer(0)
    return
  }
  const p = sampleMapVehicle(car.route, car.s, WHEEL_SPAN)
  placeCar(car, p.x, p.z, p.heading, p.y, p.pitch)
  car.veh.setSteer(wrapAngle(p.frontHeading - p.heading), wrapAngle(p.rearHeading - p.heading))
}

function carState(car) {
  if (car.shuttle) {
    if (car.shuttle.bridge) return `载车横移 ${Math.round(car.shuttle.t * 100)}%`
    return `路径横移 ${Math.round(car.shuttle.t * 100)}%`
  }
  if (car.waiting) return car.line ? car.waiting : '等待 T1'
  return car.carrying ? '载货行驶' : '空车行驶'
}

function carPayloadInfo(car) {
  const payload = car.payload
  if (!payload && car.route.rack) return '无 · 齿轮车示意'
  if (!payload) return '无（保留原料箱外观）'
  if (payload.type === 'pallet') return payload.isCargoVisible?.() ? '标准托盘 · 带料箱' : '标准托盘 · 空托盘'
  if (payload.type === 'three_axis') return payload.isDemo?.() ? '三轴设备 · 动作演示中' : '三轴设备 · 待机'
  if (payload.type === 'lift_dual_belt') {
    const lift = payload.isLiftUp?.() ? '顶升上位' : '顶升下位'
    const dir = payload.getBeltDir?.() || 0
    return `${lift} · ${dir > 0 ? '皮带正转' : dir < 0 ? '皮带反转' : '皮带停止'}`
  }
  return payload.def?.name || payload.type
}

function carZone(car) {
  if (car.shuttle?.visit) return car.shuttle.visit.id + ' 活动轨'
  if (car.shuttle) return car.shuttle.bridge ? 'T1 活动桥' : '拼装横移段'
  if (car.waiting && !car.line) return 'T1 桥前待避'
  if (car.kind === 'custom') {
    for (const step of car.route.steps) {
      if (car.s >= step.startS && car.s <= step.endS) {
        return moduleRuntimes.get(step.instanceId)?.instance?.name || '轨道模块'
      }
    }
    return '闭环行驶'
  }
  const m = car.route.marks
  const s = car.s
  if (s < m.pickup.s) return 'P 取货前'
  if (s < m.r1In.s) return '北线西段'
  if (s < m.xfer.s) return '分流 / 支线'
  if (s < m.station.s) return car.index === 0 ? '前往 A 卸货' : '前往 B 卸货'
  if (s < m.r2In.s) return '东侧转弯段'
  return '外环回程'
}

function wrapAngle(a) {
  let v = a
  while (v > Math.PI) v -= Math.PI * 2
  while (v < -Math.PI) v += Math.PI * 2
  return v
}

function inArc(s, from, to, total) {
  const u = ((s % total) + total) % total
  const a = ((from % total) + total) % total
  const b = ((to % total) + total) % total
  return a <= b ? (u >= a && u < b) : (u >= a || u < b)
}

function customCarrying(car) {
  const marks = car.route.marks
  if (!marks.P) return false
  const drop = marks.A || marks.B
  if (!drop) return false
  return inArc(car.s, marks.P.s, drop.s, car.route.length)
}

// ---------- 运行推进 ----------

function togglePause() {
  paused.value = !paused.value
}

function resetDemo() {
  signLayer.value?.reset()
  if (runSource.value === 'custom') {
    resetCustomRun()
    return
  }
  cars.forEach((car, index) => {
    car.s = CAR_START[index]
    car.shuttle = null
    car.waiting = false
    car.carrying = false
    car.veh.setCargoVisible(false)
    car.veh.setSteer(0, 0)
    car.veh.setLampColor(car.tone)
    const p = sampleRoute(car.route, car.s)
    placeCar(car, p.x, p.z, Math.atan2(p.dx, p.dz))
  })
  bridge.owner = -1
  bridge.t = 1
  setTranslationProgress(1)
  for (const runtime of rotationRuntimes()) runtime.setProgress(0)
  resetPayloadActions()
  paused.value = false
  setView('global')
  syncSelectedInfo()
}

function resetCustomRun() {
  fleets = fleets.map(fleet => resetFleet(fleet, fleet.cars))
  reportTravel()
  resetPayloadActions()
  paused.value = false
  syncSelectedInfo()
}

function updateSwitches(dt) {
  rotationRuntimes().forEach((runtime, i) => {
    const plan = SWITCH_PLAN[i]
    if (!plan) return
    let target = runtime.progress ?? 0
    let best = Infinity
    for (const car of cars) {
      const mark = car.route.marks[plan.mark]
      if (!mark) continue
      let d = mark.s - (car.s % car.route.length)
      if (d < 0) d += car.route.length
      if (d < best) {
        best = d
        target = plan.dirFor[car.index]
      }
    }
    if (best <= 3200 && runtime.progress !== target) {
      const step = dt / 0.85
      if (Math.abs(target - runtime.progress) <= step) runtime.setProgress(target)
      else runtime.setProgress(runtime.progress + Math.sign(target - runtime.progress) * step)
    }
  })
}

function startBuiltinShuttle(car) {
  const route = car.route
  const xf = route.marks.xfer.s
  const before = sampleRoute(route, xf - 1)
  const after = sampleRoute(route, xf + 1)
  bridge.owner = car.index
  car.shuttle = {
    t: 0,
    zFrom: before.z,
    zTo: after.z,
    tFrom: (PITCH - before.z) / PITCH,
    tTo: (PITCH - after.z) / PITCH,
    heading: Math.atan2(before.dx, before.dz),
    bridge: true
  }
  car.s = xf
  car.waiting = false
  placeCar(car, X_T1, before.z, car.shuttle.heading)
}

function updateBuiltinCar(car, dt, v) {
  const route = car.route
  const xf = route.marks.xfer.s
  const total = route.length

  if (car.shuttle) {
    car.shuttle.t = Math.min(1, car.shuttle.t + dt / SHUTTLE_SEC)
    const t = car.shuttle.t
    const e = t * t * (3 - 2 * t)
    const z = car.shuttle.zFrom + (car.shuttle.zTo - car.shuttle.zFrom) * e
    bridge.t = car.shuttle.tFrom + (car.shuttle.tTo - car.shuttle.tFrom) * e
    setTranslationProgress(bridge.t)
    placeCar(car, X_T1, z, car.shuttle.heading)
    car.veh.setSteer(0, 0)
    if (t >= 1) {
      car.s = (xf + 0.5) % total
      car.shuttle = null
      if (bridge.owner === car.index) bridge.owner = -1
    }
    return
  }

  let sNext = car.s + v * dt
  if (sNext >= total) sNext -= total
  const crossed = car.s < xf && sNext >= xf

  if (crossed && bridge.owner === -1) {
    startBuiltinShuttle(car)
    return
  }
  if (crossed && bridge.owner !== -1) {
    car.s = xf - 0.5
    car.waiting = true
    const p = sampleRoute(route, car.s)
    placeCar(car, p.x, p.z, Math.atan2(p.dx, p.dz))
    car.veh.setSteer(0, 0)
    return
  }

  car.waiting = false
  car.s = sNext

  const front = sampleRoute(route, car.s + WHEEL_SPAN)
  const rear = sampleRoute(route, car.s - WHEEL_SPAN)
  if (Math.abs(car.s - xf) <= WHEEL_SPAN + 1) {
    const p = sampleRoute(route, car.s)
    placeCar(car, p.x, p.z, Math.atan2(p.dx, p.dz))
    car.veh.setSteer(0, 0)
  } else {
    const cx = (front.x + rear.x) / 2
    const cz = (front.z + rear.z) / 2
    const heading = Math.atan2(front.x - rear.x, front.z - rear.z)
    placeCar(car, cx, cz, heading)
    car.veh.setSteer(
      wrapAngle(Math.atan2(front.dx, front.dz) - heading),
      wrapAngle(Math.atan2(rear.dx, rear.dz) - heading)
    )
  }
  car.veh.spinWheels((v * dt * MM) / car.radius)

  const carrying = car.s > route.marks.pickup.s && car.s < route.marks.station.s
  if (carrying !== car.carrying) {
    car.carrying = carrying
    car.veh.setCargoVisible(carrying)
    car.veh.setLampColor(carrying ? '#10b981' : car.tone)
  }
}

// 每座桥每帧仅应用一次姿态，不会被同线下一辆车重置。
function displayFleet(fleet, reset = false) {
  for (const [id, bridge] of fleet.bridges) {
    const runtime = moduleRuntimes.get(id)
    if (runtime && runtime.progress !== bridge.progress) runtime.setProgress(bridge.progress)
  }
  for (const car of fleet.cars) {
    if (car.route.rack) {
      const { x, z, heading, y } = car.pose
      placeCar(car, x, z, heading, y - PIN_DRIVE.railY)
      car.veh.setTravel(car.s)
      continue
    }
    if (car.shuttle) {
      const { visit: { jump }, progress } = car.shuttle
      const p = car.partId === 'rgv-single-head' ? singleHeadPose(car.route, jump.s - 1) : sampleMapRoute(car.route, jump.s - 1)
      const x = jump.x + (jump.to.x - jump.x) * progress
      const z = jump.z + (jump.to.z - jump.z) * progress
      const y = jump.y + ((jump.to.y ?? 0) - jump.y) * progress
      placeCar(car, x, z, p.heading ?? Math.atan2(p.dx, p.dz), y)
      car.veh.setSteer(0, 0)
    } else placeCustomCar(car)
    if (car.travelled) car.veh.spinWheels(((car.direction ?? 1) * car.travelled * MM) / car.radius)
    const carrying = customCarrying(car)
    if (reset || carrying !== car.carrying) {
      car.carrying = carrying
      car.veh.setCargoVisible(carrying)
      car.veh.setLampColor(carrying ? '#10b981' : car.tone)
    }
  }
}

// ---------- 模式与重建 ----------

function buildEditScene() {
  disposeCars()
  buildSceneMap(editMap.value)
  refreshHighlight()
  paused.value = false
}

// 预览切换只改变当前场景的姿态，支轨、端口和地图文档保持原位。
function showDualPosition(n) {
  dualPosition.value = n
  for (const runtime of moduleRuntimes.values()) {
    if (runtime.def.kind === 'dualTransfer') runtime.setProgress(n - 1)
  }
  // 更新静态场景中的标签锚点。切换双轨位置时，相机可以保持不动。
  const targets = []
  for (const { instance, markerGroups } of moduleRuntimes.values()) {
    for (const marker of instance.markers?.rfid || []) {
      const key = markerKey(instance, 'rfid', marker)
      const mesh = markerGroups?.get(key)?.getObjectByName('rfid-label')
      if (mesh) targets.push({ key, id: marker.id, instanceId: instance.id, mesh })
    }
  }
  previewRfids.value = targets
}

function editPreviewRfid(key) {
  const target = previewRfids.value.find(item => item.key === key)
  if (!target || mode.value !== 'preview') return
  pendingRfid = target
  emit('navigate','mapeditor')
}

// 静态预览始终读取唯一 editMap：不创建小车、不推进切轨/平移/载荷/流动点。
function buildPreviewScene() {
  cameraTween = null
  disposeCars()
  buildSceneMap(editMap.value)
  showDualPosition(dualPosition.value)
  clearSelection()
  selectedTarget.value = null
  paused.value = true
  applyTheme()
  lastTime = performance.now()
}

function buildRunScene() {
  disposeCars()
  if (runSource.value === 'builtin') {
    buildSceneMap(builtinMap)
    dimLabel = makeLabel('972.2 mm', '#a78bfa')
    dimLabel.position.set((X_T1 - 300) * MM, 1.6, (PITCH / 2) * MM)
    scene.add(dimLabel)
    buildCarsBuiltin()
  } else {
    buildSceneMap(editMap.value)
    buildCarsCustom()
  }
  paused.value = false
  applyTheme()
  syncSelectedInfo()
}

function rebuildEditScene() {
  buildEditScene()
}

function setMotion(which) {
  if (isDemoSurface.value || !renderer || which === motionSource.value) return
  if (!editMap.value.length) {
    runNotice.value = { tone: 'warn', text: '当前编辑图为空，请返回地图放置轨道或加载示例。' }
    return
  }
  motionSource.value = which
  mode.value = 'run'
  runSource.value = 'custom'
  runNotice.value = null
  resetAutoTools()
  clearSelection()
  buildRunScene()
  resetPayloadActions()
  nextTick(() => { resize(); frameSceneView('global', { animate:false }) })
}
function setMode(next) {
  if (isDemoSurface.value) return
  if (sceneFailed.value && next !== 'edit') return
  if (next === mode.value && !motionSource.value) return
  if (next === 'run') {
    refreshAssemblyOnly()
    if (!assembled.value) {
      const blocked = linePlans.value.find(plan => plan.trialError)
      const message = '无法试运行当前拼装路线。' + (blocked ? blocked.line.name + '，' + blocked.trialError : '摩擦板需闭环，销齿直轨需连续且同向。')
      showError(message)
      mapEditor.value?.showError(message)
      runNotice.value = { tone: 'warn', text: !editMap.value.length
        ? '当前编辑图为空，无法试运行。请返回地图放置轨道或加载示例。' : message }
      return
    }
  }
  motionSource.value = ''
  mode.value = next
  cameraTween = null
  selectedModuleId.value = null
  clearSelection()
  resetAutoTools()
  if (next === 'edit') {
    editorMounted.value = true
    runNotice.value = null
    return
  }
  if (next === 'preview') {
    runNotice.value = null
    refreshAssemblyOnly()
    viewMode.value = 'global'
    buildPreviewScene()
    nextTick(() => resize())
    return
  }
  // 地图编辑页的试运行只使用当前编辑图，不在这里回退内置双车。
  runSource.value = 'custom'
  runNotice.value = null
  buildRunScene()
  nextTick(() => {
    resize()
    frameSceneView('global', { animate: false })
  })
}

function onEditorMapChange() {
  refreshAssemblyOnly()
}

function setRunSource(next) {
  if (isDemoSurface.value) {
    runSource.value = 'builtin'
    return
  }
  if (next !== 'custom') return
  if (next === 'custom' && !assembled.value) {
    showError('当前拼装未闭合，无法按拼装路径运行')
    runNotice.value = {
      tone: 'warn',
      text: mapReadiness.value.state === 'empty'
        ? '当前编辑图为空，无法按当前图试运行；请先放置轨道并形成闭合路线。'
        : '当前编辑图尚未形成可运行闭环，无法按当前图试运行；请返回编辑补齐缺口。'
    }
    return
  }
  runSource.value = next
  runNotice.value = null
  clearSelection()
  buildRunScene()
  nextTick(() => {
    resize()
    frameSceneView('global', { animate: false })
  })
}

// ---------- 主题与相机 ----------

function applyTheme() {
  const dark = readDark()
  if (shared) {
    shared.rail.color.setHex(dark ? 0x8f99a8 : 0xb9c2cf)
    shared.groove.color.setHex(dark ? 0x2f3742 : 0x6c7480)
  }
  for (const veh of carInstances) veh.applyTheme?.(dark)
}

// ---------- 初始化 ----------

function initScene() {
  const el = host.value
  if (!el) return
  prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setSize(el.clientWidth || 720, el.clientHeight || 520, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  pmrem = new THREE.PMREMGenerator(renderer)
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTexture

  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 260)
  camera.position.copy(CAM_HOME)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(CENTER.x, 0, CENTER.z)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  // OrbitControls 在透视投影下按滚轮指针位置保持场景锚点，而非只绕 target 推拉。
  controls.zoomToCursor = true
  controls.minDistance = 6
  controls.maxDistance = 90
  controls.maxPolarAngle = Math.PI / 2 - 0.05
  controls.update()

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8b95a8, 1.05))
  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.position.set(CENTER.x + 10, 17, CENTER.z + 8)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  for (const k of ['left', 'right', 'top', 'bottom']) key.shadow.camera[k] = k === 'left' || k === 'bottom' ? -24 : 24
  key.shadow.camera.near = 1
  key.shadow.camera.far = 70
  key.shadow.bias = -0.0006
  key.target.position.set(CENTER.x, 0, CENTER.z)
  key.shadow.camera.updateProjectionMatrix()
  scene.add(key)
  scene.add(key.target)
  const fill = new THREE.DirectionalLight(0xdbe7ff, 0.65)
  fill.position.set(CENTER.x - 12, 8, CENTER.z - 9)
  scene.add(fill)

  ground = new THREE.Mesh(new THREE.PlaneGeometry(48, 28), new THREE.ShadowMaterial({ opacity: 0.15 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(CENTER.x, 0, CENTER.z)
  ground.receiveShadow = true
  scene.add(ground)

  shared = {
    rail: new THREE.MeshStandardMaterial({ color: 0xb9c2cf, roughness: 0.3, metalness: 0.82, side: THREE.DoubleSide }),
    groove: new THREE.MeshStandardMaterial({ color: 0x6c7480, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide })
  }
  sharedMaterialSet = new Set(Object.values(shared))

  markerGroup = new THREE.Group()
  markerGroup.name = 'port-markers'
  scene.add(markerGroup)
  stationGroup = new THREE.Group()
  stationGroup.name = 'stations'
  scene.add(stationGroup)

  mode.value = isDemoSurface.value ? 'run' : 'edit'
  runSource.value = isDemoSurface.value ? 'builtin' : 'custom'
  editorMounted.value = !isDemoSurface.value
  refreshAssemblyOnly()
  if (isDemoSurface.value) buildRunScene()
  else buildEditScene()
  applyTheme()

  resize()
  resizeObserver = new ResizeObserver(() => resize())
  resizeObserver.observe(el)
  themeObserver = new MutationObserver(() => applyTheme())
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  window.addEventListener('resize', onWindowResize)

  lastTime = performance.now()
  raf = requestAnimationFrame(animate)
}

// ---------- 动画 ----------

function animate() {
  raf = requestAnimationFrame(animate)
  const now = performance.now()
  const dt = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now

  // 顶部场景标签切走后暂停隐藏场景的模拟与绘制，但保留车辆、切轨和统计状态。
  if (!props.active) return
  // 编辑模式由 2D 画布接管；隐藏的 3D 场景不绘制，避免后台空转占用 GPU。
  if (mode.value === 'edit') return

  if (cameraTween) {
    cameraTween.t = Math.min(1, cameraTween.t + dt / cameraTween.dur)
    const e = cameraTween.t * cameraTween.t * (3 - 2 * cameraTween.t)
    camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, e)
    controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, e)
    controls.update()
    if (cameraTween.t >= 1) cameraTween = null
  } else {
    controls?.update()
  }

  if (motionSource.value) {
    const rows=motionEngine.frame()
    readings=frameReadings(rows)
    applyFeedbackFrame({ rows, cars, runtimes:moduleRuntimes, dt,
      epoch:motionEngine.epoch.value, placeCustomCar, placeCar, manual:motionSource.value === 'manual' })
  }
  // 仿真时钟与直播时钟独立。
  if (mode.value === 'run' && !paused.value && !motionSource.value) {
    for (const fleet of fleets) {
      advanceLineTraffic(fleet, dt, speed.value)
      displayFleet(fleet)
    }
    for (const car of cars) {
      if (car.kind === 'builtin') updateBuiltinCar(car, dt, SPEED)
      car.payload?.update?.(dt)
    }
    if (runSource.value === 'builtin') updateSwitches(dt)

    flowPhase = (flowPhase + dt * 0.32) % 1
    for (const part of flowParts) {
      for (const dot of part.flowDots) {
        dot.mesh.position.z = -part.depth / 2 + (((dot.phase - flowPhase) % 1) + 1) % 1 * part.depth
      }
    }

    cardTimer += dt
    if (cardTimer > 0.35) {
      cardTimer = 0
      reportTravel()
      syncSelectedInfo()
    }
  }
  if (mode.value === 'run' && !motionSource.value) updateBubblePosition()

  renderer.render(scene, camera)
  rfidLabels.value?.update(camera, previewRfids.value)
  signLayer.value?.update(camera)
}

function resize() {
  if (!props.active) return
  const el = host.value
  if (!el || !renderer || !camera) return
  const w = el.clientWidth || 720
  const h = el.clientHeight || 520
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  // 预览/运行按最新画布宽高比与场景包围盒重新取景，窄屏或窗口变化不裁切轨道。
  if ((mode.value === 'preview' || mode.value === 'run') && controls && !cameraTween && moduleRuntimes.size) {
    frameSceneView(viewMode.value, { animate: false })
  }
}

function onWindowResize() {
  resize()
}

watch(() => props.active, (active) => {
  if (active) nextTick(() => resize())
})

let pendingRfid = null
function enterSection() {
  if (isDemoSurface.value) return
  motionDialog.value = false
  editingPayload.value = -1
  if (props.section === 'simulation') {
    if (!sceneFailed.value) setMode('preview')
    return
  }
  if (mode.value !== 'edit') setMode('edit')
  if (configuring.value) plugins.refresh()
  if (drawing.value && pendingRfid) {
    const { instanceId, id } = pendingRfid
    pendingRfid = null
    nextTick(() => mapEditor.value?.editRfid(instanceId, id))
  }
}
watch(() => props.section, enterSection)
onMounted(() => {
  try {
    initScene()
  } catch (err) {
    console.error('[demo] 3D 演示初始化失败', err)
    sceneFailed.value = true
  }
  if (!isDemoSurface.value && drawingPreview.value && drawingPreview.value === current.value?.id) {
    drawingPreview.value = null
    emit('navigate', 'simulation')
  }
  enterSection()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  window.removeEventListener('resize', onWindowResize)
  renderer?.domElement?.removeEventListener('pointerdown', onPointerDown)
  renderer?.domElement?.removeEventListener('pointerup', onPointerUp)
  controls?.dispose()
  disposeCars()
  disposeMapObjects()
  markerGroup = null
  stationGroup = null
  scene?.traverse((obj) => {
    if (isSharedMaterial(obj.material)) return
    obj.geometry?.dispose?.()
    const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
    for (const m of mats) {
      m.map?.dispose?.()
      m.dispose?.()
    }
  })
  envTexture?.dispose()
  pmrem?.dispose()
  renderer?.dispose()
  renderer?.domElement?.remove()
  scene = null
  cars = []
  carInstances = []
  flowParts = []
  moduleRuntimes = new Map()
  shared = null
  sharedMaterialSet = new Set()
})
</script>

<style scoped>
.demo-page.map-work { height: calc(100dvh - 68px); min-height: 500px; }
.demo-page.map-work .demo-body { padding: 0; }
.demo-page.config-work { height: auto; min-height: 0; }
:global(.drawing-focus .demo-page.map-work) { height: 100dvh; min-height: 0; }
@media(max-width: 860px) { .demo-page.map-work {height: auto;} }
.demo-page {
  /* 顶栏 64 + 内容区上下留白 22/40；桌面端把编辑器锁在此高度内。 */
  height: calc(100dvh - 126px);
  min-height: 520px;
  display: flex;
  flex-direction: column;
}
.demo-page .card {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.demo-head-hint {
  margin-left: 8px;
  flex: 1 1 180px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.demo-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: wrap;
}
.demo-mode {
  display: inline-flex;
  gap: 4px;
  padding: 2px;
  border-radius: 8px;
  background: var(--bg-subtle);
  margin-right: 6px;
}
.demo-mode .btn {
  border: 0;
}
.demo-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}
.demo-layout {
  display: flex;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
.demo-panel {
  flex: 0 0 252px;
  width: 252px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
  padding-right: 2px;
}
.demo-panel-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  font-size: 12px;
}
.demo-panel-title {
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.02em;
}
.demo-palette {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.demo-palette-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.demo-palette-item.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.demo-panel-hint {
  color: var(--muted);
  line-height: 1.5;
}
.demo-notice {
  color: var(--ok-text);
}
.demo-error {
  color: var(--err-text);
  line-height: 1.4;
}
.demo-field {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
}
.demo-field > span {
  flex: 0 0 74px;
}
.demo-field input {
  flex: 1;
  min-width: 0;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: inherit;
}
.demo-field em {
  font-style: normal;
  color: var(--muted-2);
}
.demo-check {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  color: var(--muted);
  line-height: 1.45;
  cursor: pointer;
}
.demo-check input {
  margin: 2px 0 0;
  flex: 0 0 auto;
}
.demo-edit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.demo-auto-close {
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  border-radius: 10px;
  padding: 10px;
}
.demo-auto-pick {
  color: var(--accent-text);
}
.demo-auto-list {
  display: grid;
  gap: 6px;
}
.demo-candidate {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.demo-candidate:hover {
  border-color: var(--accent-border);
}
.demo-candidate em {
  color: var(--muted);
  font-size: 11px;
  font-style: normal;
}
.demo-panel .demo-edit-actions .danger {
  align-self: auto;
}
.demo-station-btns {
  display: flex;
  gap: 4px;
}
.demo-station-btns .btn {
  padding: 2px 8px;
}
.demo-panel .danger {
  align-self: flex-start;
}
.demo-panel textarea {
  width: 100%;
  min-height: 150px;
  resize: vertical;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: 11px/1.5 'Cascadia Mono', 'Consolas', monospace;
}
.demo-io-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.demo-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  background: radial-gradient(120% 100% at 30% 0%, var(--stage-bg-1), var(--stage-bg-2));
}

@media (max-width: 1100px) {
  .demo-page {
    height: auto;
    min-height: 0;
  }
  .demo-page .card,
  .demo-body,
  .demo-layout {
    flex: 0 0 auto;
  }
  .demo-layout {
    flex-direction: column;
    gap: 10px;
  }
  .demo-stage {
    flex: 0 0 auto;
    width: 100%;
    min-width: 0;
    height: clamp(380px, 58vh, 540px);
    min-height: 380px;
  }
}

@media (max-width: 860px) {
  /* 多车里程和装配列表上下分区，给中间的场景与常驻信息牌留出空间。 */
  .demo-stage.fleet-run { min-height: 720px; }
  .demo-stage.fleet-run .demo-payload-panel { max-height: 164px; }
  .demo-payload-panel {
    left: 8px;
    right: 8px;
    bottom: 8px;
    max-width: none;
    gap: 4px;
  }
  .demo-payload-panel .demo-payload-hint {
    display: none;
  }
}
.line-summary { flex-basis:100%; max-height:140px; overflow:auto; line-height:1.8; overflow-wrap:anywhere }
.line-focus { color:var(--accent-text); font:inherit; font-weight:600; padding:0; cursor:pointer; background:none; border:0; pointer-events:auto }
.line-focus:hover { text-decoration:underline }
.line-vehicle { display:inline-block; margin-left:10px; font-variant-numeric:tabular-nums; max-width:100%; }
.line-vehicle [data-travel] { color:var(--muted); }
.vehicle-issue { color:var(--err-text); font-weight:600; overflow-wrap:anywhere }
.line-warning { color:var(--warn-text); }
.demo-overlay {
  max-width: calc(100% - 24px);
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 10px;
  background: var(--overlay-bg);
  border: 1px solid var(--line);
  font-size: 12px;
}
.demo-overlay-note {
  color: var(--muted);
  margin-left: 2px;
}
.demo-preview-overlay {
  right: 12px;
  align-items: flex-start;
  max-width: 680px;
  flex-wrap: wrap;
}
.demo-preview-title {
  font-weight: 650;
  color: var(--text-2);
  white-space: nowrap;
}
.demo-status-chip {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.35;
}
.demo-status-chip.ok {
  color: var(--ok-text);
  border-color: var(--ok-border);
  background: var(--ok-soft);
}
.demo-status-chip.warn {
  color: var(--warn-text);
  border-color: var(--warn-border);
  background: var(--warn-soft);
}
.demo-preview-detail {
  flex: 1 1 100%;
  min-width: 0;
  color: var(--muted);
  margin-left: 0;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.demo-overlay-alert {
  flex: 1 1 100%;
  min-width: 0;
  padding-top: 6px;
  border-top: 1px solid var(--line);
  color: var(--text-2);
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
}
.demo-overlay-alert.warn {
  color: var(--warn-text);
}
.demo-empty-preview {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 96px 24px 24px;
  text-align: center;
  color: var(--muted);
  pointer-events: none;
}
.demo-empty-preview b {
  color: var(--text-2);
  font-size: 15px;
}
.demo-empty-preview span {
  max-width: 420px;
  line-height: 1.6;
  font-size: 12px;
}
.demo-payload-panel {
  position: absolute;
  max-height: 36%;
  overflow: auto;
  left: 12px;
  bottom: 12px;
  z-index: 6;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--overlay-bg);
  border: 1px solid var(--line);
  font-size: 12px;
  max-width: 420px;
}
.demo-payload-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 600;
  color: var(--text-2);
}
.demo-payload-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.demo-payload-car {
  min-width: 54px;
  overflow-wrap: anywhere;
  font-weight: 600;
}
.demo-payload-select {
  width: min(156px, 100%);
  padding: 3px 24px 3px 6px;
  border-radius: 6px;
  border: 1px solid var(--input-border);
  background-color: var(--input-bg);
  color: inherit;
  font: inherit;
}
.payload-status {
  max-width: 98px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}
.demo-payload-hint {
  color: var(--muted);
  line-height: 1.45;
}
.demo-bubble {
  position: absolute;
  transform: translate(-50%, -100%);
  min-width: 200px;
  max-width: 260px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--overlay-bg);
  box-shadow: var(--shadow-lg);
  font-size: 12px;
  pointer-events: auto;
  z-index: 4;
}
.demo-bubble-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 2px;
}
.demo-bubble-kind {
  font-size: 11px;
  color: var(--muted);
}
.demo-bubble-close {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
  padding: 0 2px;
}
.demo-kv {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  color: var(--muted);
}
.demo-kv b {
  color: inherit;
  font-weight: 500;
}
.demo-hint-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-text);
}
.demo-canvas {
  position: absolute;
  inset: 0;
}
.demo-canvas canvas,
.demo-canvas :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
}
.demo-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 18px;
  font-size: 13px;
  color: var(--muted);
}
.demo-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  font-size: 12px;
}
.demo-car {
  display: flex;
  align-items: center;
  gap: 6px;
}
.demo-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex: 0 0 8px;
}
.demo-line {
  color: var(--muted);
}
.demo-state {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--ok-soft);
  color: var(--ok-text);
}
.demo-state.warn {
  background: var(--warn-soft);
  color: var(--warn-text);
}
.demo-note {
  flex: 1 1 340px;
  color: var(--muted);
  line-height: 1.5;
}
</style>
