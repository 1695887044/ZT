<template>
  <section class="ld-shell" aria-label="提升切轨独立升降演示" data-lift-demo>
    <header class="ld-head">
      <div class="ld-brand">
        <span class="ld-mark" aria-hidden="true">↕</span>
        <div class="ld-brand-copy">
          <div class="ld-title-row">
            <h2>提升切轨 · 独立升降演示</h2>
            <span class="ld-badge">纯前端仿真</span>
          </div>
          <p>一根固定工字轨携带可选模拟车，整组仅沿 Y 轴上升 / 下降；不接设备、不做调度。</p>
        </div>
      </div>
      <div class="ld-head-side">
        <span v-if="instanceName" class="ld-source">来源：{{ instanceName }}</span>
        <button type="button" class="ld-close" data-lift-close @click="emit('close')">
          返回地图与 3D 演示 <span aria-hidden="true">×</span>
        </button>
      </div>
    </header>

    <div class="ld-body">
      <aside class="ld-panel" aria-label="升降控制与状态">
        <div class="ld-panel-scroll">
          <section class="ld-summary" :data-stage="stageKey" aria-live="polite">
            <div class="ld-summary-kicker"><span class="ld-dot" aria-hidden="true"></span>{{ stageText }}</div>
            <h3>{{ phaseMeta.title }}</h3>
            <p>{{ phaseMeta.desc }}</p>
            <div class="ld-chips">
              <span class="ld-chip" :class="open ? 'ok' : 'blocked'">{{ open ? '● 两端开放' : '○ 两端禁行' }}</span>
              <span class="ld-chip" :class="open ? '' : 'blocked'">{{ open ? '主线可直通' : '禁止主线通行' }}</span>
              <span class="ld-chip" :class="state.occupant ? 'car' : ''">{{ carText }}</span>
              <span class="ld-chip" :class="moving ? 'moving' : ''">{{ directionText }}</span>
            </div>
          </section>

          <section class="ld-metrics" aria-label="升降读数">
            <div>
              <span>下降位移</span>
              <strong>{{ dropRounded }}<small> mm</small></strong>
            </div>
            <div>
              <span>轨面高度</span>
              <strong>{{ railTopNow }}<small> mm</small></strong>
            </div>
            <div>
              <span>单程进度</span>
              <strong>{{ progressRounded }}<small> %</small></strong>
            </div>
          </section>

          <section class="ld-level" aria-label="升降位置">
            <div class="ld-level-head">
              <span>升降位置</span>
              <b>{{ positionText }} · {{ dropRounded }} / {{ travel }} mm</b>
            </div>
            <div class="ld-rail-track" aria-hidden="true">
              <div class="ld-rail-fill" :style="{ width: percentCss }"></div>
              <span
                v-for="node in levelNodes"
                :key="node.key"
                class="ld-rail-node"
                :class="{ on: state.position === node.key }"
                :style="{ left: node.left }"
              ><i></i></span>
              <span class="ld-rail-marker" :style="{ left: percentCss }"></span>
            </div>
            <div class="ld-level-labels">
              <span>上位 · 0 mm</span>
              <span>中位 · -{{ halfTravel }} mm</span>
              <span>下位 · -{{ travel }} mm</span>
            </div>
          </section>

          <section class="ld-actions" aria-label="直接升降控制">
            <div class="ld-action-row">
              <button
                class="ld-btn ld-up"
                type="button"
                data-lift-action="up"
                :disabled="upDisabled"
                @click="act(LIFT_ACTION.UP)"
              >
                <span class="ld-btn-icon" aria-hidden="true">↑</span>
                <span class="ld-btn-copy"><b>上升</b><small>{{ upHint }}</small></span>
              </button>
              <button
                class="ld-btn ld-down"
                type="button"
                data-lift-action="down"
                :disabled="downDisabled"
                @click="act(LIFT_ACTION.DOWN)"
              >
                <span class="ld-btn-icon" aria-hidden="true">↓</span>
                <span class="ld-btn-copy"><b>下降</b><small>{{ downHint }}</small></span>
              </button>
            </div>
            <div class="ld-action-foot">
              <span>{{ actionHint }}</span>
              <button
                class="ld-reset"
                type="button"
                data-lift-action="reset"
                @click="act(LIFT_ACTION.RESET)"
              >复位到上位空轨</button>
            </div>
          </section>

          <div v-if="errorMessage" class="ld-error" role="alert">{{ errorMessage }}</div>

          <section class="ld-scenarios" aria-label="演示起点">
            <div class="ld-section-title">
              <span>演示起点</span>
              <span class="ld-soft">非升降动作 · 仅切换初始快照</span>
            </div>
            <div class="ld-scenario-row" role="group" aria-label="选择演示起点">
              <button
                v-for="item in SCENARIO_BUTTONS"
                :key="item.kind"
                type="button"
                class="ld-scenario"
                :class="{ active: activeScenario === item.kind }"
                :aria-pressed="activeScenario === item.kind"
                :data-lift-scenario="item.kind"
                :disabled="moving"
                @click="loadScenario(item.kind)"
              >{{ item.label }}</button>
            </div>
            <p class="ld-note">{{ scenarioHint }}</p>
          </section>

          <p class="ld-disclaimer">
            <b>演示边界：</b>只有上升 / 下降两个动作，空轨或载车都可直接动作；不检查空重、不要求停稳、不自动加车或卸车。
            运动中禁反转，到端自动停止。升降中与下位两端禁行，仅回到上位静止恢复直通；复位仅清空本次仿真。
            尺寸、行程与时长均为演示假设，不代表现场设备参数。
          </p>

          <section class="ld-log" aria-label="动作记录">
            <div class="ld-section-title">
              <span>动作记录</span>
              <span class="ld-soft">revision {{ state.revision }}</span>
            </div>
            <ol>
              <li v-for="item in logs" :key="item.id" :class="item.kind">
                <span class="ld-tick">{{ item.tick }}</span>
                <span>{{ item.message }}</span>
              </li>
              <li v-if="!logs.length" class="ld-empty-log">尚未执行动作。</li>
            </ol>
          </section>
        </div>
      </aside>

      <section ref="stageRef" class="ld-stage" aria-label="提升切轨三维模型视图">
        <canvas
          ref="canvasRef"
          class="ld-canvas"
          aria-label="一根工字活动轨的三维演示，整组只沿竖直方向上升或下降"
        ></canvas>
        <div class="ld-stage-top">
          <span class="ld-camera-tag">固定机位 · 不跟随升降</span>
          <span class="ld-live" :class="{ moving }" aria-live="polite">{{ viewportStatusText }}</span>
        </div>
        <div v-if="sceneFailed" class="ld-fallback" role="alert">
          <b>三维演示暂不可用</b>
          <span>当前浏览器未能启用 WebGL；状态与按钮仍保留，可返回原地图继续工作。</span>
        </div>
        <div class="ld-legend" aria-label="模型层次图例">
          <div class="ld-legend-head">
             <span>模型仅单根活动轨</span>
            <span>拖动旋转 · 滚轮缩放 · 双击复位视角</span>
          </div>
          <div class="ld-legend-items">
            <span><i class="ld-swatch rail"></i>唯一活动工字轨</span>
            <span><i class="ld-swatch car"></i>模拟 RGV（可选在轨）</span>
          </div>
             <div class="ld-legend-note">车挂在唯一固定工字轨上；整组只沿 Y 平移。无承载型材 / 支架 / 丝杠 / 托盘 / 框架灯。</div>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MM, RAIL_PROFILE } from '../track-models/railProfile.js'
import {
  LIFT_ACTION,
  LIFT_PHASE,
  LIFT_MODULE,
  computeLiftLayout,
  createLiftController,
  createLiftState,
  createLiftTrack,
  reduceLiftState
} from '../track-models/liftTrack.js'

const props = defineProps({
  length: { type: Number, default: 1200 },
  travel: { type: Number, default: 700 },
  instanceName: { type: String, default: '' }
})
const emit = defineEmits(['close'])

// ---------------------------------------------------------------------------
// 状态机：只有 UP / DOWN；空轨、载车都直接动作，不增删车、不自动往复。
// 演示起点仅重载“已在轨”的初始快照，不是额外动作。
// ---------------------------------------------------------------------------
const PHASE_META = Object.freeze({
  [LIFT_PHASE.UPPER_IDLE]: {
    title: '上位静止 · 两端开放',
    desc: '固定工字轨停在上位，轨面与两端端口对齐。空轨或载车都可停在这里；按「下降」让整段工字轨连同已在轨的车直接下行。'
  },
  [LIFT_PHASE.LOWER_IDLE]: {
    title: '下位静止 · 两端禁行',
    desc: '工字轨已停在下位，轨面未与上方主线对齐，两端保持禁行。空轨或载车都可停在这里；按「上升」让整段工字轨连同已在轨的车直接回到上位。'
  },
  [LIFT_PHASE.ASCENDING]: {
    title: '上升中 · 两端禁行',
    desc: '工字轨与已在轨的车作为同一个整体上升。不判断空车或载车，不中途反转，不自动加车或减车；到上位自动停止。'
  },
  [LIFT_PHASE.DESCENDING]: {
    title: '下降中 · 两端禁行',
    desc: '工字轨与已在轨的车作为同一个整体下降。不判断空车或载车，不中途反转，不自动加车或减车；到下位自动停止。'
  }
})
const STAGE_TEXT = Object.freeze({ ready: '上位静止', moving: '升降中', lower: '下位静止' })
const POSITION_TEXT = Object.freeze({ upper: '上位', middle: '中位', lower: '下位' })
const SCENARIO_LABEL = Object.freeze({
  empty: '空轨在上位',
  'upper-car': '模拟车已在上位',
  'lower-car': '模拟车已在下位'
})
const SCENARIO_BUTTONS = Object.freeze([
  Object.freeze({ kind: 'empty', label: '空轨 · 上位' }),
  Object.freeze({ kind: 'upper-car', label: '载车 · 上位' }),
  Object.freeze({ kind: 'lower-car', label: '载车 · 下位' })
])
// 只代表演示中“已在轨”的模拟车，不是可装卸动作或设备实体。
const DEMO_CAR = Object.freeze({ kind: 'simulated-rgv', centerMm: 0 })

function createScenarioState(kind) {
  const base = createLiftState({ length: props.length, travel: props.travel })
  if (kind === 'empty') return base
  let snapshot = { ...base, occupant: DEMO_CAR, carriesVehicle: true }
  if (kind === 'lower-car') {
    snapshot = reduceLiftState(snapshot, LIFT_ACTION.DOWN).state
    snapshot = reduceLiftState(snapshot, {
      type: LIFT_ACTION.ADVANCE,
      payload: { dt: snapshot.config.durationSec }
    }).state
  }
  return snapshot
}

const stageRef = ref(null)
const canvasRef = ref(null)
const sceneFailed = ref(false)
const errorMessage = ref('')
const activeScenario = ref('empty')
const logs = ref([])
const layoutView = shallowRef(computeLiftLayout(RAIL_PROFILE, { length: props.length, travel: props.travel }))
let controller = createLiftController({ initialState: createScenarioState('empty') })
const stateView = shallowRef(controller.getState())
const state = computed(() => stateView.value)
const phaseMeta = computed(() => PHASE_META[state.value.phase])
const moving = computed(() => state.value.direction !== 'idle')
const open = computed(() => state.value.mainlineOpen)
const stageKey = computed(() => moving.value ? 'moving' : state.value.position === 'lower' ? 'lower' : 'ready')
const stageText = computed(() => STAGE_TEXT[stageKey.value])
const positionText = computed(() => POSITION_TEXT[state.value.position])
const carText = computed(() => state.value.occupant
  ? `在轨模拟车 · 中心 ${state.value.occupant.centerMm === 0 ? 0 : state.value.occupant.centerMm.toFixed(1)} mm`
  : '空轨 · 无车')
const directionText = computed(() => state.value.direction === 'down' ? '↓ 下降' : state.value.direction === 'up' ? '↑ 上升' : '静止')
const viewportStatusText = computed(() => moving.value
  ? (state.value.direction === 'down' ? '下降中 · 两端禁行' : '上升中 · 两端禁行')
  : (state.value.position === 'lower' ? '下位静止 · 两端禁行' : '上位静止 · 两端开放'))
const dropRounded = computed(() => Math.round(state.value.dropMm))
const progressRounded = computed(() => Math.round(state.value.progress * 100))
const percentCss = computed(() => `${Math.min(100, Math.max(0, state.value.progress * 100))}%`)
const halfTravel = computed(() => Math.round(props.travel / 2))
const railTopNow = computed(() => (layoutView.value.railTopMm - state.value.dropMm).toFixed(1))
const levelNodes = computed(() => [
  { key: 'upper', left: '0%' },
  { key: 'middle', left: '50%' },
  { key: 'lower', left: '100%' }
])
const upDisabled = computed(() => state.value.phase !== LIFT_PHASE.LOWER_IDLE)
const downDisabled = computed(() => state.value.phase !== LIFT_PHASE.UPPER_IDLE)
const upHint = computed(() => upDisabled.value
  ? (moving.value ? '运动中禁止反转' : '仅下位静止可用')
  : '从下位回到上位')
const downHint = computed(() => downDisabled.value
  ? (moving.value ? '运动中禁止反转' : '仅上位静止可用')
  : '从上位直接下降')
const actionHint = computed(() => moving.value
  ? `${state.value.direction === 'up' ? '上升' : '下降'}中：两个方向按钮暂停，到端自动停止；可随时复位。`
  : state.value.phase === LIFT_PHASE.LOWER_IDLE
    ? '停在下位：可按「上升」原路返回，或复位到上位空轨。'
    : '停在上位：可按「下降」直接下行；两端当前开放。')
const scenarioHint = computed(() => moving.value
  ? '升降中不切换演示起点；可等待到位或先复位。'
  : '切换只重载演示起点快照，不是升降动作，也不会在运行中增删车。')

// ---------------------------------------------------------------------------
// 三维场景：固定机位、稳定取景；相机不随 progress 移动。
// ---------------------------------------------------------------------------
let renderer = null
let scene = null
let camera = null
let controls = null
let model = null
let envTexture = null
let resizeObserver = null
let unsubscribe = null
let raf = 0
let lastFrame = 0
let errorTimer = null
let previousDebug
let debugHandle = null
let nextLogId = 1
let viewScale = 1
let lastAspect = 0
const HOME_POSITION = new THREE.Vector3()
const HOME_TARGET = new THREE.Vector3()
const startedAt = performance.now()

function pushLog(message, kind = 'ok') {
  const tick = `+${((performance.now() - startedAt) / 1000).toFixed(1)}s`
  logs.value = [{ id: nextLogId++, tick, message, kind }, ...logs.value].slice(0, 5)
}

function showRejected(outcome) {
  errorMessage.value = `已拒绝 · ${outcome.code} — ${outcome.message}`
  clearTimeout(errorTimer)
  errorTimer = setTimeout(() => { errorMessage.value = '' }, 3200)
  pushLog(`拒绝（${outcome.code}）：${outcome.message}`, 'error')
}

function act(type, payload) {
  const outcome = controller.dispatch(type, payload)
  if (!outcome.ok) showRejected(outcome)
  return outcome
}

function onControllerEvent({ state: nextState, outcome }) {
  model?.applyState(nextState)
  stateView.value = nextState
  if (outcome.code === 'reset') activeScenario.value = 'empty'
  if (['advancing', 'unchanged', 'not-moving'].includes(outcome.code)) return
  pushLog(outcome.message, 'ok')
}

function attachController(next) {
  unsubscribe?.()
  controller = next
  unsubscribe = controller.subscribe(onControllerEvent)
  model?.applyState(controller.getState())
  stateView.value = controller.getState()
  if (debugHandle) debugHandle.controller = controller
}

/** 只重载已有在轨快照；运动中禁用。不是 UP/DOWN，不参与车随轨运动。 */
function loadScenario(kind) {
  if (!(kind in SCENARIO_LABEL)) return false
  if (controller.getState().direction !== 'idle') return false
  activeScenario.value = kind
  attachController(createLiftController({ initialState: createScenarioState(kind) }))
  pushLog(`演示起点：${SCENARIO_LABEL[kind]}（仅重载快照，不是升降动作）`, 'ok')
  return true
}

function computeHome() {
  const stage = stageRef.value
  const width = Math.max(1, stage?.clientWidth || 1)
  const height = Math.max(1, stage?.clientHeight || 1)
  const aspect = width / height
  const narrowScale = aspect >= 0.9 ? 1 : Math.min(2.2, 0.9 / aspect)
  const fit = viewScale * narrowScale
  const layout = layoutView.value
  const centerY = ((layout.railTopMm + layout.railBottomMm - props.travel) / 2) * MM
  HOME_TARGET.set(0, centerY, 0)
  HOME_POSITION.set(
    HOME_TARGET.x + 1600 * MM * fit,
    HOME_TARGET.y + 1010 * MM * fit,
    HOME_TARGET.z + 2250 * MM * fit
  )
  return { aspect, fit }
}

function resetView() {
  if (!camera || !controls) return
  const { aspect, fit } = computeHome()
  camera.aspect = aspect
  camera.updateProjectionMatrix()
  camera.position.copy(HOME_POSITION)
  controls.target.copy(HOME_TARGET)
  controls.minDistance = 9 * fit
  controls.maxDistance = 40 * fit
  controls.update()
  lastAspect = aspect
}

function resizeStage() {
  const stage = stageRef.value
  if (!renderer || !camera || !stage) return
  const width = Math.max(1, stage.clientWidth)
  const height = Math.max(1, stage.clientHeight)
  renderer.setSize(width, height, false)
  const aspect = width / height
  camera.aspect = aspect
  camera.updateProjectionMatrix()
  if (Math.abs(aspect - lastAspect) > 0.01) resetView()
}

function initScene() {
  const stage = stageRef.value
  const canvas = canvasRef.value
  if (!stage || !canvas) return
  const layout = computeLiftLayout(RAIL_PROFILE, { length: props.length, travel: props.travel })
  layoutView.value = layout
  viewScale = Math.max(1, (props.travel + 165) / 865, props.length / 1200)
  const s = viewScale

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x07131f)
  scene.fog = new THREE.FogExp2(0x07131f, 0.016 / s)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  envTexture = pmrem.fromScene(room, 0.04).texture
  scene.environment = envTexture
  room.dispose?.()
  pmrem.dispose()

  camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100)
  controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = Math.PI * 0.495
  resetView()

  const centerY = ((layout.railTopMm + layout.railBottomMm - props.travel) / 2) * MM
  scene.add(new THREE.HemisphereLight(0xd4ebff, 0x0a1420, 1.15))
  const keyLight = new THREE.DirectionalLight(0xf2f8ff, 2.8)
  keyLight.position.set(1500 * MM * s, centerY + 2510 * MM * s, 1500 * MM * s)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  const shadowBound = Math.max(5.6 * s, props.length * MM * 0.55 + 1.5)
  keyLight.shadow.camera.left = -shadowBound
  keyLight.shadow.camera.right = shadowBound
  keyLight.shadow.camera.top = shadowBound
  keyLight.shadow.camera.bottom = -shadowBound
  keyLight.shadow.camera.near = 0.1
  keyLight.shadow.camera.far = 30 * s
  keyLight.shadow.bias = -0.00035
  keyLight.shadow.normalBias = 0.02
  keyLight.target.position.set(0, centerY, 0)
  scene.add(keyLight)
  scene.add(keyLight.target)
  const rimLight = new THREE.DirectionalLight(0x5fd8ff, 1.45)
  rimLight.position.set(-1750 * MM * s, centerY + 1360 * MM * s, -1650 * MM * s)
  scene.add(rimLight)
  const fillLight = new THREE.PointLight(0x39d8ff, 24 * s * s, 7 * s, 2)
  fillLight.position.set(-1.3 * s, centerY + 1.0 * s, 1.6 * s)
  scene.add(fillLight)

  // 仅作预览的承影台面，不属于提升轨模型，也不随模型升降。
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(6.4 * s, props.length * MM * 0.75 + 2), 96),
    new THREE.MeshStandardMaterial({ color: 0x0b1b2a, roughness: 0.92, metalness: 0.08 })
  )
  ground.name = 'preview-stage-ground'
  ground.rotation.x = -Math.PI / 2
  ground.position.y = (layout.railBottomMm - props.travel - 40) * MM
  ground.receiveShadow = true
  scene.add(ground)

  // 唯一模型：一段活动切轨与可复用的真实 RGV 车模。
  model = createLiftTrack(RAIL_PROFILE, {
    length: props.length,
    travel: props.travel,
    showCargo: false
  })
  scene.add(model.group)
  attachController(controller)

  debugHandle = {
    source: 'integrated-lift-demo',
    threeRevision: String(THREE.REVISION),
    mmPerSceneUnit: 1 / MM,
    module: LIFT_MODULE,
    controller,
    act,
    loadScenario,
    resetView,
    get model() { return model },
    get renderer() { return renderer },
    get scene() { return scene },
    get camera() { return camera },
    get controls() { return controls },
    getState: () => controller.getState(),
    getVisualState: () => model?.getVisualState() || null,
    getScenario: () => activeScenario.value,
    getPhaseMeta: () => ({ ...PHASE_META[controller.getState().phase] }),
    getListenerCount: () => controller.getListenerCount(),
    getLayout: () => model?.layout || layoutView.value,
    getCameraBaseline: () => ({ position: HOME_POSITION.toArray(), target: HOME_TARGET.toArray() }),
    getCanvasSize: () => ({ width: stage.clientWidth, height: stage.clientHeight })
  }
  window.__liftDemo = debugHandle

  canvas.addEventListener('dblclick', resetView)
  resizeStage()
  resizeObserver = new ResizeObserver(resizeStage)
  resizeObserver.observe(stage)
  pushLog('演示就绪：空轨在上位、两端开放；只有上升 / 下降两个动作。', 'ok')
  lastFrame = performance.now()
  raf = requestAnimationFrame(frame)
}

function frame(now) {
  raf = requestAnimationFrame(frame)
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  if (controller.getState().direction !== 'idle') controller.advance(dt, now)
  controls?.update()
  if (renderer && scene && camera) renderer.render(scene, camera)
}

function onKeydown(event) {
  if (event.key === 'Escape' && !event.defaultPrevented) emit('close')
}

function cleanupScene() {
  cancelAnimationFrame(raf)
  raf = 0
  clearTimeout(errorTimer)
  resizeObserver?.disconnect()
  resizeObserver = null
  unsubscribe?.()
  unsubscribe = null
  window.removeEventListener('keydown', onKeydown)
  if (debugHandle && window.__liftDemo === debugHandle) {
    if (previousDebug === undefined) delete window.__liftDemo
    else window.__liftDemo = previousDebug
  }
  debugHandle = null
  canvasRef.value?.removeEventListener('dblclick', resetView)
  controls?.dispose()
  controls = null
  if (model) {
    model.dispose()
    model = null
  }
  if (scene) {
    const ground = scene.getObjectByName('preview-stage-ground')
    if (ground) {
      ground.geometry?.dispose?.()
      ground.material?.dispose?.()
      scene.remove(ground)
    }
    scene = null
  }
  envTexture?.dispose()
  envTexture = null
  if (renderer) {
    renderer.dispose()
    renderer.forceContextLoss?.()
    renderer = null
  }
  camera = null
}

onMounted(() => {
  previousDebug = window.__liftDemo
  window.addEventListener('keydown', onKeydown)
  try {
    initScene()
  } catch (err) {
    console.error('[lift-demo] 三维演示初始化失败', err)
    sceneFailed.value = true
    cleanupScene()
  }
})

onBeforeUnmount(() => {
  cleanupScene()
})
</script>

<style scoped>
.ld-shell {
  --ld-bg: #07131f;
  --ld-panel: #0d1b29;
  --ld-card: #102235;
  --ld-line: rgba(125, 211, 252, 0.16);
  --ld-text: #edf5ff;
  --ld-text-2: #c4d5e6;
  --ld-muted: #9db2c8;
  --ld-cyan: #22d3ee;
  --ld-cyan-soft: rgba(34, 211, 238, 0.13);
  --ld-teal: #2dd4bf;
  --ld-amber: #fbbf24;
  --ld-danger: #fca5a5;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  border: 1px solid rgba(125, 211, 252, 0.2);
  background: var(--ld-bg);
  color: var(--ld-text);
  box-shadow: 0 18px 48px -24px rgba(2, 12, 27, 0.65);
  font-family: var(--font-sans);
}
.ld-shell *,
.ld-shell *::before,
.ld-shell *::after {
  box-sizing: border-box;
}
.ld-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ld-line);
  background: linear-gradient(90deg, rgba(13, 34, 53, 0.98), rgba(7, 23, 37, 0.96));
  flex: 0 0 auto;
}
.ld-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}
.ld-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 11px;
  border: 1px solid rgba(34, 211, 238, 0.45);
  background: linear-gradient(145deg, rgba(34, 211, 238, 0.25), rgba(45, 212, 191, 0.08));
  color: #a5f3fc;
  font: 700 22px/1 var(--font-mono);
}
.ld-brand-copy {
  min-width: 0;
}
.ld-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ld-title-row h2 {
  margin: 0;
  font-size: 17px;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: var(--ld-text);
  font-weight: 680;
}
.ld-badge {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(34, 211, 238, 0.35);
  background: var(--ld-cyan-soft);
  color: #a5f3fc;
  font-size: 10.5px;
  font-weight: 650;
  white-space: nowrap;
}
.ld-brand-copy p {
  margin: 3px 0 0;
  color: var(--ld-muted);
  font-size: 11.5px;
  line-height: 1.45;
}
.ld-head-side {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: 0 0 auto;
}
.ld-source {
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ld-muted);
  font-size: 11px;
}
.ld-close {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid rgba(148, 197, 230, 0.32);
  background: rgba(15, 37, 57, 0.85);
  color: var(--ld-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.ld-close:hover {
  border-color: var(--ld-cyan);
  background: rgba(21, 52, 78, 0.95);
}
.ld-close span {
  font-size: 17px;
  line-height: 1;
  color: var(--ld-muted);
}
.ld-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(320px, 384px) minmax(0, 1fr);
}
.ld-panel {
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--ld-line);
  background: linear-gradient(180deg, var(--ld-panel), #0a1825);
  overflow: hidden;
}
.ld-panel-scroll {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 13px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-width: thin;
  scrollbar-color: rgba(125, 211, 252, 0.28) transparent;
}
.ld-summary {
  padding: 12px 13px;
  border-radius: 12px;
  border: 1px solid var(--ld-line);
  background: linear-gradient(145deg, rgba(19, 46, 70, 0.92), rgba(12, 30, 47, 0.92));
}
.ld-summary-kicker {
  display: flex;
  align-items: center;
  gap: 7px;
  color: #a5f3fc;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.04em;
}
.ld-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ld-teal);
  box-shadow: 0 0 0 3px rgba(45, 212, 191, 0.15);
}
.ld-summary[data-stage="moving"] .ld-dot {
  background: var(--ld-amber);
  box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.15);
}
.ld-summary[data-stage="lower"] .ld-dot {
  background: #fb923c;
  box-shadow: 0 0 0 3px rgba(251, 146, 60, 0.16);
}
.ld-summary h3 {
  margin: 6px 0 4px;
  font-size: 18px;
  line-height: 1.3;
  font-weight: 680;
  color: var(--ld-text);
}
.ld-summary p {
  margin: 0;
  color: var(--ld-text-2);
  font-size: 12px;
  line-height: 1.65;
}
.ld-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 10px;
}
.ld-chip {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 2px 8px;
  border-radius: 7px;
  border: 1px solid rgba(148, 197, 230, 0.2);
  background: rgba(8, 24, 39, 0.6);
  color: var(--ld-text-2);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.3;
}
.ld-chip.ok {
  border-color: rgba(45, 212, 191, 0.38);
  background: rgba(45, 212, 191, 0.12);
  color: #99f6e4;
}
.ld-chip.blocked {
  border-color: rgba(251, 146, 60, 0.4);
  background: rgba(251, 146, 60, 0.11);
  color: #fed7aa;
}
.ld-chip.car {
  border-color: rgba(125, 211, 252, 0.35);
  color: #bae6fd;
}
.ld-chip.moving {
  border-color: rgba(251, 191, 36, 0.42);
  background: rgba(251, 191, 36, 0.12);
  color: #fde68a;
}
.ld-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}
.ld-metrics > div {
  min-width: 0;
  padding: 8px 9px;
  border-radius: 10px;
  border: 1px solid var(--ld-line);
  background: rgba(16, 34, 53, 0.68);
}
.ld-metrics span {
  display: block;
  color: var(--ld-muted);
  font-size: 10px;
  white-space: nowrap;
}
.ld-metrics strong {
  display: block;
  margin-top: 3px;
  color: var(--ld-text);
  font: 650 17px/1.25 var(--font-mono);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.ld-metrics small {
  color: var(--ld-muted);
  font: 500 10px/1 var(--font-mono);
}
.ld-level {
  padding: 10px 12px 9px;
  border-radius: 11px;
  border: 1px solid var(--ld-line);
  background: rgba(12, 29, 46, 0.7);
}
.ld-level-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--ld-muted);
}
.ld-level-head b {
  color: var(--ld-text-2);
  font-weight: 600;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.ld-rail-track {
  position: relative;
  height: 8px;
  margin: 16px 7px 12px;
  border-radius: 999px;
  background: rgba(148, 197, 230, 0.17);
}
.ld-rail-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: inherit;
  background: linear-gradient(90deg, #2dd4bf, #38bdf8 55%, #fb923c);
  transition: width 0.08s linear;
}
.ld-rail-node {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  border: 2px solid #4b657e;
  background: #0b1b2a;
  z-index: 1;
}
.ld-rail-node.on {
  border-color: #a5f3fc;
  background: #22d3ee;
  box-shadow: 0 0 0 3px rgba(34, 211, 238, 0.18);
}
.ld-rail-node i {
  display: none;
}
.ld-rail-marker {
  position: absolute;
  top: 50%;
  width: 16px;
  height: 16px;
  margin: -8px 0 0 -8px;
  border-radius: 50%;
  background: #f8fbff;
  border: 3px solid #0ea5e9;
  box-shadow: 0 0 0 3px rgba(14, 165, 233, 0.22);
  z-index: 2;
  transition: left 0.08s linear;
}
.ld-level-labels {
  display: flex;
  justify-content: space-between;
  gap: 4px;
  color: var(--ld-muted);
  font-size: 10px;
  line-height: 1.3;
  white-space: nowrap;
}
.ld-level-labels span:nth-child(2) {
  transform: translateX(-3px);
}
.ld-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ld-action-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}
.ld-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 62px;
  padding: 9px 12px;
  border-radius: 12px;
  border: 1px solid transparent;
  color: #f8fbff;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: transform 0.12s ease, filter 0.15s ease, opacity 0.15s ease, box-shadow 0.15s ease;
}
.ld-up {
  background: linear-gradient(145deg, #0f766e, #0e7490);
  border-color: rgba(94, 234, 212, 0.46);
  box-shadow: 0 8px 18px -10px rgba(20, 184, 166, 0.75);
}
.ld-down {
  background: linear-gradient(145deg, #c2410c, #b45309);
  border-color: rgba(253, 186, 116, 0.46);
  box-shadow: 0 8px 18px -10px rgba(234, 88, 12, 0.65);
}
.ld-btn:hover:not(:disabled) {
  filter: brightness(1.09);
  transform: translateY(-1px);
}
.ld-btn:active:not(:disabled) {
  transform: translateY(0);
  filter: brightness(0.98);
}
.ld-btn:disabled {
  cursor: not-allowed;
  color: #9eb1c5;
  background: #162839;
  border-color: rgba(148, 197, 230, 0.14);
  box-shadow: none;
  opacity: 0.78;
}
.ld-btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.13);
  font: 700 24px/1 var(--font-mono);
}
.ld-btn:disabled .ld-btn-icon {
  background: rgba(148, 197, 230, 0.08);
}
.ld-btn-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ld-btn-copy b {
  font-size: 17px;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.ld-btn-copy small {
  font-size: 10px;
  line-height: 1.35;
  color: rgba(236, 248, 255, 0.86);
  white-space: nowrap;
}
.ld-btn:disabled .ld-btn-copy small {
  color: #8fa5bb;
}
.ld-action-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--ld-muted);
  font-size: 10.5px;
  line-height: 1.5;
}
.ld-action-foot > span {
  min-width: 0;
}
.ld-reset {
  flex: 0 0 auto;
  min-height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(148, 197, 230, 0.3);
  background: rgba(16, 34, 53, 0.8);
  color: var(--ld-text-2);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
}
.ld-reset:hover {
  border-color: var(--ld-cyan);
  color: var(--ld-text);
  background: rgba(21, 52, 78, 0.95);
}
.ld-error {
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid rgba(252, 165, 165, 0.5);
  background: rgba(127, 29, 29, 0.42);
  color: #fee2e2;
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.ld-scenarios {
  padding: 10px 11px;
  border-radius: 11px;
  border: 1px solid var(--ld-line);
  background: rgba(12, 29, 46, 0.62);
}
.ld-section-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--ld-text-2);
  font-size: 11.5px;
  font-weight: 650;
}
.ld-soft {
  color: var(--ld-muted);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.4;
  text-align: right;
}
.ld-scenario-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 8px;
}
.ld-scenario {
  min-height: 34px;
  padding: 5px 6px;
  border-radius: 8px;
  border: 1px solid rgba(148, 197, 230, 0.24);
  background: rgba(10, 25, 40, 0.75);
  color: var(--ld-text-2);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.ld-scenario:hover:not(:disabled) {
  border-color: rgba(34, 211, 238, 0.65);
  color: var(--ld-text);
}
.ld-scenario.active {
  border-color: rgba(34, 211, 238, 0.75);
  background: rgba(34, 211, 238, 0.14);
  color: #a5f3fc;
  box-shadow: inset 0 0 0 1px rgba(34, 211, 238, 0.22);
}
.ld-scenario:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ld-note {
  margin: 7px 0 0;
  color: var(--ld-muted);
  font-size: 10px;
  line-height: 1.55;
}
.ld-disclaimer {
  margin: 0;
  padding: 9px 11px;
  border: 1px solid rgba(34, 211, 238, 0.26);
  border-radius: 8px;
  background: rgba(12, 31, 48, 0.6);
  color: var(--ld-muted);
  font-size: 10.5px;
  line-height: 1.65;
}
.ld-disclaimer b {
  color: var(--ld-text-2);
  font-weight: 650;
}
.ld-log ol {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 7px 0 0;
  padding: 0;
}
.ld-log li {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 4px 7px;
  border-radius: 6px;
  background: rgba(10, 25, 40, 0.65);
  color: var(--ld-text-2);
  font-size: 10.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.ld-log li.error {
  background: rgba(127, 29, 29, 0.3);
  color: #fecaca;
}
.ld-log li.ld-empty-log {
  color: var(--ld-muted);
  background: transparent;
  padding-left: 0;
}
.ld-tick {
  flex: 0 0 auto;
  color: var(--ld-muted);
  font: 500 9.5px/1.5 var(--font-mono);
}
.ld-stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: radial-gradient(ellipse at 55% 46%, #12314a 0%, #0a1c2c 46%, #06111d 100%);
}
.ld-canvas {
  display: block;
  width: 100%;
  height: 100%;
  outline: none;
  cursor: grab;
  touch-action: none;
}
.ld-canvas:active {
  cursor: grabbing;
}
.ld-stage-top {
  position: absolute;
  top: 12px;
  left: 14px;
  right: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
}
.ld-camera-tag,
.ld-live {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 3px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 197, 230, 0.24);
  background: rgba(6, 20, 34, 0.78);
  color: #dbeafe;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.3;
  backdrop-filter: blur(6px);
}
.ld-live {
  border-color: rgba(45, 212, 191, 0.4);
  color: #99f6e4;
}
.ld-live.moving {
  border-color: rgba(251, 191, 36, 0.48);
  color: #fde68a;
}
.ld-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  text-align: center;
  background: rgba(6, 17, 29, 0.92);
  color: var(--ld-text-2);
  font-size: 12px;
  line-height: 1.6;
}
.ld-fallback b {
  color: var(--ld-text);
  font-size: 15px;
}
.ld-legend {
  position: absolute;
  left: 14px;
  bottom: 13px;
  max-width: min(470px, calc(100% - 28px));
  padding: 9px 11px 8px;
  border-radius: 11px;
  border: 1px solid rgba(148, 197, 230, 0.22);
  background: rgba(6, 20, 34, 0.82);
  color: #dbeafe;
  font-size: 10.5px;
  line-height: 1.45;
  backdrop-filter: blur(8px);
  pointer-events: none;
}
.ld-legend-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 5px;
  color: #a5f3fc;
  font-size: 10px;
  font-weight: 650;
}
.ld-legend-head span:last-child {
  color: var(--ld-muted);
  font-weight: 500;
  white-space: nowrap;
}
.ld-legend-items {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.ld-legend-items span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.ld-swatch {
  display: inline-block;
  width: 13px;
  height: 7px;
  border-radius: 2px;
  flex: 0 0 13px;
}
.ld-swatch.rail { background: #9ccbea; }
.ld-swatch.car { background: #2dd4bf; }
.ld-legend-note {
  margin-top: 4px;
  color: var(--ld-muted);
  font-size: 9.5px;
  line-height: 1.45;
}
.ld-shell button:focus-visible {
  outline: 2px solid #67e8f9;
  outline-offset: 2px;
}
.ld-close:focus-visible,
.ld-reset:focus-visible {
  outline-offset: 2px;
}
@media (max-width: 1050px) {
  .ld-body {
    grid-template-columns: minmax(300px, 346px) minmax(0, 1fr);
  }
  .ld-legend-head span:last-child {
    display: none;
  }
}
@media (max-width: 820px) {
  .ld-shell {
    overflow-y: auto;
    display: block;
    border-radius: 13px;
  }
  .ld-head {
    padding: 10px 12px;
    align-items: flex-start;
  }
  .ld-mark {
    width: 32px;
    height: 32px;
    flex-basis: 32px;
    font-size: 19px;
  }
  .ld-title-row h2 {
    font-size: 15px;
  }
  .ld-brand-copy p {
    font-size: 10.5px;
  }
  .ld-source {
    display: none;
  }
  .ld-close {
    min-height: 32px;
    padding: 0 9px;
    font-size: 11px;
  }
  .ld-body {
    display: flex;
    flex-direction: column;
  }
  .ld-panel {
    order: 2;
    border-right: 0;
    overflow: visible;
  }
  .ld-panel-scroll {
    height: auto;
    overflow: visible;
    padding: 11px 12px 14px;
  }
  .ld-stage {
    order: 1;
    flex: 0 0 auto;
    height: clamp(280px, 44dvh, 390px);
    border-bottom: 1px solid var(--ld-line);
  }
  .ld-legend {
    left: 10px;
    bottom: 9px;
    max-width: calc(100% - 20px);
    padding: 7px 9px 6px;
  }
  .ld-legend-note {
    display: none;
  }
  .ld-stage-top {
    top: 9px;
    left: 10px;
    right: 10px;
  }
  .ld-camera-tag,
  .ld-live {
    min-height: 24px;
    padding: 2px 7px;
    font-size: 9.5px;
  }
  .ld-disclaimer {
    font-size: 10px;
  }
}
@media (max-width: 480px) {
  .ld-head {
    gap: 8px;
  }
  .ld-brand {
    gap: 8px;
  }
  .ld-brand-copy p {
    display: none;
  }
  .ld-close {
    font-size: 10.5px;
    padding: 0 8px;
    gap: 4px;
  }
  .ld-legend-head span:first-child {
    display: none;
  }
  .ld-legend-head {
    display: none;
  }
  .ld-legend-items {
    gap: 3px 9px;
    font-size: 10px;
  }
  .ld-action-foot {
    flex-direction: column;
    align-items: stretch;
  }
  .ld-reset {
    width: 100%;
    min-height: 34px;
  }
  .ld-level-labels {
    font-size: 9.5px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ld-btn,
  .ld-rail-fill,
  .ld-rail-marker,
  .ld-close,
  .ld-reset,
  .ld-scenario {
    transition: none;
  }
}
</style>
