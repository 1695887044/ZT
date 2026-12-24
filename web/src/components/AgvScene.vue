<template>
  <div ref="root" class="agv-stage" :class="{ fullscreen: isFull, 'panel-focus': panelFocus, compact }">
    <div ref="host" class="agv-canvas" aria-hidden="true"></div>
    <div v-if="sceneFailed" class="agv-fallback">
      <b>3D 车体暂不可用</b>
      <span>当前浏览器未能启用 WebGL，右侧遥测与报文解析仍可正常使用。</span>
    </div>

    <div v-if="!compact" class="agv-top">
      <div class="agv-badge">
        <span class="status-dot" :class="{ on: state.online }"></span>
        <b>{{ title || '未选择设备' }}</b>
        <span class="agv-badge-sep"></span>
        <span>{{ stateLabel }}</span>
      </div>
      <div class="agv-actions">
        <button v-if="!sceneFailed" class="agv-icon-btn agv-detail-btn" type="button" :aria-pressed="panelFocus" @click="togglePanel">
          {{ panelFocus ? '返回整车' : '面板特写' }}
        </button>
        <button class="agv-icon-btn" type="button" title="复位视角" aria-label="复位视角" @click="resetView">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7" />
            <path d="M3 4v5h5" />
          </svg>
        </button>
        <button class="agv-icon-btn" type="button" :title="isFull ? '退出大屏' : '聚焦大屏'" :aria-label="isFull ? '退出大屏' : '聚焦大屏'" @click="toggleFull">
          <svg v-if="!isFull" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 3H3v5 M16 3h5v5 M21 16v5h-5 M3 16v5h5" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 3v5H3 M16 3v5h5 M21 16h-5v5 M3 16h5v5" />
          </svg>
        </button>
      </div>
    </div>

    <div v-if="isFull" class="agv-full-panel">
      <div class="agv-full-head">
        <span class="agv-full-kicker">LIVE TELEMETRY</span>
        <b>{{ title || 'AGV' }}</b>
      </div>
      <div v-if="hud && hud.length" class="agv-full-grid">
        <div v-for="h in hud" :key="h.label" class="agv-full-item" :class="h.tone || ''">
          <span class="agv-full-k">{{ h.label }}</span>
          <b class="agv-full-v">{{ h.value }}</b>
          <small v-if="h.meta">{{ h.meta }}</small>
        </div>
      </div>
      <div class="agv-full-hint">拖拽旋转 · 滚轮缩放 · 双击复位 · Esc 退出大屏</div>
    </div>

    <div v-else-if="!compact" class="agv-hint">拖拽旋转 · 滚轮缩放 · 双击复位</div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { createStaticRail, createRgvVehicle } from './track-models/rgvVehicle.js'

const props = defineProps({
  state: {
    type: Object,
    default: () => ({ online: false, connected: false, motion: 'offline', direction: 0, running: false, speed: null })
  },
  title: { type: String, default: '' },
  hud: { type: Array, default: () => [] },
  // 多车监控墙：轻量渲染（关闭阴影/抗锯齿/交互/操作按钮，限制像素比与帧率）
  compact: { type: Boolean, default: false },
  // 是否允许自动旋转（监控墙可统一开关）
  autoRotate: { type: Boolean, default: true },
  // 暂停渲染（如全屏监控墙覆盖时，下面的单车 3D 不再逐帧渲染）
  paused: { type: Boolean, default: false }
})

const root = ref(null)
const host = ref(null)
const isFull = ref(false)
const panelFocus = ref(false)
const BODY_MIN_DISTANCE = 3.6
const sceneFailed = ref(false)

const stateLabel = computed(() => {
  if (isFull.value) return '实时车体 · 大屏'
  if (props.state?.connected === false && !props.state?.online) return '离线'
  const m = props.state?.motion || 'offline'
  return {
    offline: '离线',
    idle: '在线待机',
    running: '运行中',
    paused: '暂停',
    warning: '告警',
    error: '故障'
  }[m] || '在线'
})

/* ---------- Three.js 运行时状态 ---------- */
let renderer = null
let scene = null
let camera = null
let controls = null
let pmrem = null
let envTexture = null
let resizeObserver = null
let raf = 0
let alive = false
let hostElRef = null
// 监控墙卡片滚出视口时暂停渲染
let compactVisible = true
let visibilityObserver = null

let vehicle = null
let wheels = []
let wheelSpin = 0
let lidarGroup = null
let railMat = null
let railGrooveMat = null
let deckMat = null
let coverMat = null
let coverRimMat = null
let chassisMat = null
let tireMat = null
let metalMat = null
let screenMat = null
let carInstance = null
let lidarGlassMat = null
let stateMat = null
let lidarRingMat = null
let flowMat = null
let flowDots = []
let groundShadowMat = null
let keyLight = null
let fillLight = null
let hemiLight = null

let motionTarget = { online: false, connected: false, motion: 'offline', direction: 0, running: false }
let lastStateJson = ''
let currentTheme = 'light'
let themeObserver = null
let prefersReduced = false
let idleTimer = null
let userInteracting = false
let resetTween = null
let clock = null
let lastTime = 0
let lightPulse = 0

const CAM_HOME = new THREE.Vector3(5.1, 2.4, 2.25)
const TARGET_HOME = new THREE.Vector3(0, 0.48, 0)
const HOME_DIST = CAM_HOME.distanceTo(TARGET_HOME)
/// 监控墙卡片（compact）舞台更宽更矮，机位按比例拉近，让车体在短舞台里不至于太小
const COMPACT_DIST_SCALE = 0.76
function homeCamPos() {
  if (!props.compact) return CAM_HOME.clone()
  return CAM_HOME.clone().sub(TARGET_HOME).multiplyScalar(COMPACT_DIST_SCALE).add(TARGET_HOME)
}
const RAIL_PROFILE = Object.freeze({
  flangeWidth: 0.60,
  flangeThickness: 0.115,
  flangeRadius: 0.012,
  topFlangeY: 0.6125,
  bottomFlangeY: 0.0775,
  webWidth: 0.16,
  webHeight: 0.42,
  webY: 0.345,
  flangeSlotOffset: 0.155,
  flangeSlotWidth: 0.045,
  flangeSlotThickness: 0.006,
  topSlotY: 0.6705,
  bottomSlotY: 0.0195,
  webSlotOffset: 0.0805,
  webSlotWidth: 0.008,
  webSlotHeight: 0.085
})
const MAX_RENDER_PIXELS = 8_000_000
const BASE_OVERSAMPLE = 1.5
const MAX_ZOOM_OVERSAMPLE = 2.5
const MAX_PIXEL_RATIO = 4
const COMPACT_OVERSAMPLE = 2
const COMPACT_MAX_PIXEL_RATIO = 2.5
const COMPACT_MAX_RENDER_PIXELS = 4_000_000
let appliedCanvasSize = { w: 0, h: 0, ratio: 0 }

function readTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

function setupScene() {
  const el = host.value
  if (!el) return
  hostElRef = el
  currentTheme = readTheme()
  prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false

  renderer = new THREE.WebGLRenderer({ antialias: !props.compact, alpha: true, powerPreference: props.compact ? 'default' : 'high-performance' })
  renderer.setSize(el.clientWidth || 600, el.clientHeight || 420)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = !props.compact
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()

  pmrem = new THREE.PMREMGenerator(renderer)
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTexture

  camera = new THREE.PerspectiveCamera(31, 1, 0.1, 60)
  camera.position.copy(homeCamPos())

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.copy(TARGET_HOME)
  // 监控墙卡片同样支持拖拽旋转；但禁用手势缩放，避免抢占页面滚动
  controls.enabled = true
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  controls.enablePan = false
  controls.enableZoom = !props.compact
  controls.minDistance = BODY_MIN_DISTANCE
  controls.maxDistance = 10.5
  controls.minPolarAngle = 0.45
  controls.maxPolarAngle = Math.PI / 2 - 0.06
  controls.autoRotate = !prefersReduced && props.autoRotate
  controls.autoRotateSpeed = 0.4
  controls.update()

  controls.addEventListener('start', onControlStart)
  controls.addEventListener('end', onControlEnd)
  controls.addEventListener('change', onControlsChange)

  // 灯光
  hemiLight = new THREE.HemisphereLight(0xffffff, 0x8b95a8, 1.05)
  scene.add(hemiLight)

  keyLight = new THREE.DirectionalLight(0xffffff, 2.35)
  keyLight.position.set(4.5, 7.5, 5.5)
  keyLight.castShadow = !props.compact
  keyLight.shadow.mapSize.set(2048, 2048)
  keyLight.shadow.camera.left = -3.4
  keyLight.shadow.camera.right = 3.4
  keyLight.shadow.camera.top = 3.4
  keyLight.shadow.camera.bottom = -3.4
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 22
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.radius = 3
  keyLight.shadow.camera.updateProjectionMatrix()
  scene.add(keyLight)

  fillLight = new THREE.DirectionalLight(0xdbe7ff, 0.7)
  fillLight.position.set(-5, 3.2, -4)
  scene.add(fillLight)

  buildModel()
  applyTheme()
  applyStateColors()
  resize()

  resizeObserver = new ResizeObserver(() => resize())
  resizeObserver.observe(el)
  window.addEventListener('resize', onWindowResize)

  if (props.compact && typeof IntersectionObserver !== 'undefined') {
    visibilityObserver = new IntersectionObserver((entries) => {
      for (const e of entries) compactVisible = e.isIntersecting
    }, { rootMargin: '80px' })
    visibilityObserver.observe(el)
  }

  themeObserver = new MutationObserver(() => {
    currentTheme = readTheme()
    applyTheme()
    applyStateColors()
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  renderer.domElement.addEventListener('dblclick', resetView)
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false)
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false)

  clock = new THREE.Clock()
  lastTime = performance.now()
  alive = true
  animate()
}

const screenValue = computed(() => {
  const { online, speed } = props.state
  return online && Number.isFinite(speed) ? String(speed) : '—'
})

// 屏幕纹理由车体工厂维护：只在读数变化时重绘并上传。
function drawSpeed(value) {
  carInstance?.setScreenValue(value)
}
watch(screenValue, drawSpeed)

function buildModel() {
  vehicle = new THREE.Group()
  scene.add(vehicle)

  // 地面柔和投影（不显示底板，保留参考图的白底质感）
  groundShadowMat = new THREE.ShadowMaterial({ opacity: 0.16 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), groundShadowMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  ground.visible = !props.compact
  scene.add(ground)

  // 工字形铝型材直轨与车体分别由工厂生成：静轨不随车移动，车体可多台复用。
  const rail = createStaticRail(RAIL_PROFILE, { lengthMm: 1296 })
  vehicle.add(rail.group)
  railMat = rail.railMat
  railGrooveMat = rail.grooveMat
  flowMat = rail.flowMat
  flowDots = rail.flowDots

  // 车体工厂：灯色、轮组转向、货物显隐、屏幕读数都由实例自己持有。
  carInstance = createRgvVehicle(RAIL_PROFILE, {
    cargo: false,
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
    screenText: screenValue.value
  })
  vehicle.add(carInstance.group)
  wheels = carInstance.wheels
  deckMat = carInstance.materials.deckMat
  coverMat = carInstance.materials.coverMat
  coverRimMat = carInstance.materials.coverRimMat
  screenMat = carInstance.materials.screenMat
  chassisMat = carInstance.materials.chassisMat
  stateMat = carInstance.stateMat
}

function applyTheme() {
  if (!scene) return
  const dark = currentTheme === 'dark'

  if (deckMat) deckMat.color.set(dark ? 0x2a2e35 : 0x30343a)
  if (coverMat) coverMat.color.set(dark ? 0xdfe4ea : 0xe8ebef)
  if (coverRimMat) coverRimMat.color.set(dark ? 0x12151a : 0x1b1e23)
  if (railMat) railMat.color.set(dark ? 0xaeb7c4 : 0xc9cfd8)
  if (railGrooveMat) railGrooveMat.color.set(dark ? 0x3d4654 : 0x4e5663)
  if (chassisMat) chassisMat.color.set(dark ? 0x0f1319 : 0x171a1f)
  if (screenMat) screenMat.color.set(dark ? 0x0c1016 : 0x15181c)
  if (lidarGlassMat) lidarGlassMat.color.set(dark ? 0x0e1620 : 0x1c2833)
  if (groundShadowMat) groundShadowMat.opacity = dark ? 0.3 : 0.16

  if (hemiLight) {
    hemiLight.intensity = dark ? 0.72 : 1.05
    hemiLight.groundColor.set(dark ? 0x1a2230 : 0x8b95a8)
  }
  if (keyLight) keyLight.intensity = dark ? 1.9 : 2.35
  if (fillLight) fillLight.intensity = dark ? 0.55 : 0.7
  if (renderer) renderer.toneMappingExposure = dark ? 0.95 : 1.02
}

// WebGL 上下文丢失/恢复：浏览器上下文数量超限或 GPU 重置时会触发。
// 恢复后 PMREM 环境贴图内容已失效，必须重建，否则金属材质（型材轨道）会发黑。
function onContextLost(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault()
}

function onContextRestored() {
  try {
    if (envTexture) envTexture.dispose?.()
    if (pmrem) pmrem.dispose?.()
    pmrem = new THREE.PMREMGenerator(renderer)
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    if (scene) {
      scene.environment = envTexture
      scene.traverse((obj) => {
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
        for (const m of mats) m.needsUpdate = true
      })
    }
    if (renderer && scene && camera) renderer.render(scene, camera)
  } catch (err) {
    console.warn('恢复 WebGL 上下文失败', err)
  }
}

function statusColor(motion, online) {
  const dark = currentTheme === 'dark'
  if (!online) return { hex: dark ? '#5d6b80' : '#98a2b3', intensity: 0.05 }
  switch (motion) {
    case 'error': return { hex: dark ? '#f87171' : '#dc2626', intensity: 1.65 }
    case 'warning':
    case 'paused': return { hex: dark ? '#fbbf24' : '#d97706', intensity: 1.45 }
    case 'running': return { hex: dark ? '#7aa6ff' : '#2563eb', intensity: 1.85 }
    case 'idle':
    default: return { hex: dark ? '#34d399' : '#059669', intensity: 1.15 }
  }
}

function applyStateColors() {
  if (!scene) return
  const { online, motion, direction } = motionTarget
  const { hex, intensity } = statusColor(motion, online)
  const c = new THREE.Color(hex)

  stateMat?.color.set(motionTarget.lampColor || '#58616c')
  if (lidarRingMat) {
    lidarRingMat.color.copy(c)
    lidarRingMat.emissive.copy(c)
    lidarRingMat.userData.baseIntensity = intensity * 0.95
    lidarRingMat.emissiveIntensity = lidarRingMat.userData.baseIntensity
  }
  if (flowMat) {
    flowMat.color.set(direction === 2 ? (currentTheme === 'dark' ? '#fbbf24' : '#f59e0b') : (currentTheme === 'dark' ? '#7aa6ff' : '#2563eb'))
  }
}

function updateMotionTarget(state) {
  const s = state || {}
  const next = {
    online: !!s.online,
    connected: !!s.connected,
    motion: s.motion || 'offline',
    lampColor: s.lampColor,
    direction: Number(s.direction) || 0,
    running: !!s.running
  }
  const json = JSON.stringify(next)
  if (json === lastStateJson) return
  lastStateJson = json
  motionTarget = next
  applyStateColors()
  if (next.motion === 'running' && !userInteracting) scheduleAutoRotate(true)
}

watch(() => props.state, (s) => updateMotionTarget(s), { deep: true, immediate: true })

watch(() => props.autoRotate, (on) => {
  if (!on) {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
    if (controls) controls.autoRotate = false
  } else {
    scheduleAutoRotate(false)
  }
})

function onControlStart() {
  userInteracting = true
  if (controls) controls.autoRotate = false
  if (idleTimer) clearTimeout(idleTimer)
  resetTween = null
}

function onControlEnd() {
  userInteracting = false
  scheduleAutoRotate(false)
}

function onControlsChange() {
  updateRendererResolution()
}

function onWindowResize() {
  resize()
}

function scheduleAutoRotate(immediate) {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  if (prefersReduced || !props.autoRotate || panelFocus.value) return
  const delay = immediate ? 900 : 3200
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (alive && controls && !userInteracting && props.autoRotate && !panelFocus.value) controls.autoRotate = true
  }, delay)
}

function togglePanel() {
  if (!controls) return
  if (panelFocus.value) return resetView()
  clearTimeout(idleTimer)
  resetTween = null
  panelFocus.value = true
  controls.autoRotate = false
  // 清除上一次拖拽留下的惯性，将特写限制在面板外侧。
  controls.enableDamping = false
  controls.update()
  controls.enableDamping = true
  controls.minDistance = 0.34
  controls.maxDistance = 2.4
  controls.minAzimuthAngle = Math.PI / 2 - 0.85
  controls.maxAzimuthAngle = Math.PI / 2 + 0.85
  controls.minPolarAngle = 0.85
  controls.target.set(0.6, 0.19, 0.66)
  nextTick(resize)
}

function resetView() {
  if (!camera || !controls) return
  if (panelFocus.value) {
    panelFocus.value = false
    controls.minDistance = BODY_MIN_DISTANCE
    controls.maxDistance = 10.5
    controls.minAzimuthAngle = -Infinity
    controls.maxAzimuthAngle = Infinity
    controls.minPolarAngle = 0.45
    camera.position.copy(homeCamPos())
    controls.target.copy(TARGET_HOME)
    controls.update()
    nextTick(resize)
    scheduleAutoRotate(false)
    return
  }
  const fromPos = camera.position.clone()
  const fromTarget = controls.target.clone()
  resetTween = {
    t: 0,
    duration: 0.45,
    fromPos,
    toPos: homeCamPos(),
    fromTarget,
    toTarget: TARGET_HOME.clone()
  }
  if (controls) controls.autoRotate = false
  scheduleAutoRotate(false)
}

function effectivePixelRatio(w, h) {
  const dpr = Math.max(1, window.devicePixelRatio || 1)
  if (props.compact) {
    // 卡片尺寸变小后按超采样渲染（默认 1.5×，最多 2.5×，单画布不超过 4M 像素），
    // 避免大车体在 1× 下锯齿、发糊；预算按画布面积自适应，大卡片自动降采样。
    const budgetRatio = Math.sqrt(COMPACT_MAX_RENDER_PIXELS / Math.max(1, w * h))
    const ratio = Math.min(dpr * COMPACT_OVERSAMPLE, COMPACT_MAX_PIXEL_RATIO, budgetRatio)
    return Math.max(1, Math.round(ratio * 20) / 20)
  }
  let oversample = BASE_OVERSAMPLE
  if (camera && controls) {
    const dist = camera.position.distanceTo(controls.target)
    const zoomT = THREE.MathUtils.clamp(
      (HOME_DIST - dist) / Math.max(0.01, HOME_DIST - controls.minDistance),
      0,
      1
    )
    oversample = BASE_OVERSAMPLE + zoomT * (MAX_ZOOM_OVERSAMPLE - BASE_OVERSAMPLE)
  }
  const budgetRatio = Math.sqrt(MAX_RENDER_PIXELS / Math.max(1, w * h))
  const ratio = Math.min(dpr * oversample, MAX_PIXEL_RATIO, budgetRatio)
  return Math.max(1, Math.round(ratio * 20) / 20)
}

function updateRendererResolution() {
  const el = hostElRef || host.value
  if (!el || !renderer || !camera) return
  const w = Math.max(1, el.clientWidth)
  const h = Math.max(1, el.clientHeight)
  const ratio = effectivePixelRatio(w, h)
  const sizeChanged = w !== appliedCanvasSize.w || h !== appliedCanvasSize.h
  if (sizeChanged || ratio !== appliedCanvasSize.ratio) {
    appliedCanvasSize = { w, h, ratio }
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
  }
  const aspect = w / h
  if (camera.aspect !== aspect) {
    camera.aspect = aspect
    camera.updateProjectionMatrix()
  }
}

function resize() {
  updateRendererResolution()
  if (!panelFocus.value || !camera || !controls) return
  // 留出约两成边距，窄屏按宽度取景，宽屏按高度取景。
  const halfHeight = Math.max(0.122, 0.25 / camera.aspect)
  const distance = halfHeight / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  camera.position.set(1, 0.13, 0.12).setLength(distance).add(controls.target)
  controls.update()
}

function toggleFull() {
  isFull.value = !isFull.value
  document.body.classList.toggle('agv-fullscreen-open', isFull.value)
  nextTick(() => {
    resize()
    if (isFull.value && !panelFocus.value) {
      resetView()
    }
    setTimeout(resize, 60)
  })
}

function exitFull() {
  if (!isFull.value) return
  isFull.value = false
  document.body.classList.remove('agv-fullscreen-open')
  nextTick(() => {
    resize()
    setTimeout(resize, 60)
  })
}

function onKeydown(e) {
  if (e.key === 'Escape' && isFull.value) exitFull()
}

function animate() {
  if (!alive) return
  raf = requestAnimationFrame(animate)
  const now = performance.now()
  // 被覆盖/不可见时跳过整帧渲染，只保留 rAF 心跳
  if (props.paused || document.hidden || (props.compact && !compactVisible)) {
    lastTime = now
    return
  }
  // 监控墙多实例：限制到约 30fps，降低多路 WebGL 同时渲染的压力
  if (props.compact && now - lastTime < 32) return
  const dt = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now
  lightPulse += dt

  const reduce = prefersReduced
  const moving = !reduce && motionTarget.online && motionTarget.motion === 'running' && (motionTarget.direction === 1 || motionTarget.direction === 2)

  // 车轮滚动
  const dirSign = motionTarget.direction === 2 ? -1 : 1
  const targetSpin = moving ? 4.2 * dirSign : 0
  wheelSpin += (targetSpin - wheelSpin) * Math.min(1, dt * 6)
  if (!reduce) {
    for (const w of wheels) w.rotation.x += wheelSpin * dt
  }

  // 轨道槽口流光（与运动方向相反，增强前进/后退的直观感受）
  if (flowMat) {
    const targetOpacity = moving ? 0.7 : 0
    flowMat.opacity += (targetOpacity - flowMat.opacity) * Math.min(1, dt * 5)
    if (flowMat.opacity > 0.01) {
      const flow = (motionTarget.direction === 2 ? 1 : -1) * 0.42
      for (const d of flowDots) {
        d.phase = (d.phase + dt * flow + 1) % 1
        d.mesh.position.z = -3.6 + d.phase * 7.2
      }
    }
  }

  // 激光雷达旋转扫描与状态呼吸灯
  if (lidarGroup && !reduce && motionTarget.online) {
    lidarGroup.rotation.y += dt * 1.1
  }
  if (lidarRingMat) {
    const base = lidarRingMat.userData.baseIntensity || 1.2
    const pulse = motionTarget.online ? 0.82 + Math.sin(lightPulse * 2.6) * 0.18 : 0.25
    lidarRingMat.emissiveIntensity = base * pulse
  }

  // 复位视角补间
  if (resetTween) {
    resetTween.t += dt
    const k = Math.min(1, resetTween.t / resetTween.duration)
    const e = 1 - Math.pow(1 - k, 3)
    camera.position.lerpVectors(resetTween.fromPos, resetTween.toPos, e)
    controls.target.lerpVectors(resetTween.fromTarget, resetTween.toTarget, e)
    if (k >= 1) resetTween = null
  }

  if (controls) controls.update()
  if (renderer && scene && camera) renderer.render(scene, camera)
}

onMounted(() => {
  try {
    setupScene()
  } catch (err) {
    sceneFailed.value = true
    console.warn('3D 场景初始化失败', err)
  }
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  alive = false
  if (raf) cancelAnimationFrame(raf)
  if (idleTimer) clearTimeout(idleTimer)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onWindowResize)
  document.body.classList.remove('agv-fullscreen-open')
  if (resizeObserver) resizeObserver.disconnect()
  if (visibilityObserver) visibilityObserver.disconnect()
  if (themeObserver) themeObserver.disconnect()
  if (controls) {
    controls.removeEventListener('start', onControlStart)
    controls.removeEventListener('end', onControlEnd)
    controls.removeEventListener('change', onControlsChange)
    controls.dispose()
  }
  if (renderer) {
    if (renderer.domElement) {
      renderer.domElement.removeEventListener('dblclick', resetView)
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored)
    }
    if (hostElRef && renderer.domElement?.parentNode === hostElRef) {
      hostElRef.removeChild(renderer.domElement)
    }
    renderer.dispose()
  }
  if (scene) {
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose?.()
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
      for (const m of mats) m.dispose?.()
    })
  }
  carInstance?.dispose()
  if (envTexture) envTexture.dispose?.()
  if (pmrem) pmrem.dispose?.()
})
</script>

<style scoped>
.agv-top {
  flex-wrap: wrap;
}

.agv-top .agv-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-left: auto;
}

.agv-top .agv-badge {
  flex-shrink: 1;
}

@media (max-width: 520px), (max-height: 540px) {
  .agv-actions .agv-detail-btn {
    padding: 0 6px;
  }

  .agv-top .agv-badge {
    max-width: 100%;
  }
}
</style>
