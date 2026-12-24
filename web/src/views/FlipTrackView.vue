<template>
  <div
    class="flip-page"
    data-flip-track-view
    :data-state="snap.state"
    :data-phase="view.phaseLabel"
    :data-paused="paused ? 'true' : 'false'"
    :data-auto="auto ? 'true' : 'false'"
    :data-direction="direction"
    :data-loaded="loaded ? 'true' : 'false'"
    :data-warning="snap.warning ? 'true' : 'false'"
    :data-scene-ready="sceneReady ? 'true' : 'false'"
  >
    <header class="flip-head">
      <div class="flip-head-copy">
        <div class="flip-eyebrow">DS-1214 · 独立运动学演示 · 不接入调度或真实设备</div>
        <h2>单轨翻转演示 <span>一根工字轨与小车同组 · 绕纵向轴同步翻转 180° · 轨底侧反向回流</span></h2>
        <p>现场只有一根工字轨。工字轨与小车（含车货）同组绕工字轨长度方向中心轴（<b>纵向 Z 轴</b>）同步做 180° 圆周运动，从轨顶侧转到轨底侧倒挂；车头始终朝 <b>+Z</b>，不调头、不镜像，到位后沿同一根工字轨的下方朝 <b>−Z</b> 反向送出。仅展示型材、小车与动作，不含支架或传动装饰。</p>
      </div>
      <div class="flip-head-actions">
        <button type="button" class="flip-btn ghost" data-flip-view-home @click="resetCamera">重置视角</button>
        <button
          type="button"
          class="flip-btn"
          :class="paused ? 'primary' : 'ghost'"
          data-flip-pause
          :aria-pressed="paused"
          @click="togglePause"
        >{{ paused ? '继续' : '暂停' }}</button>
        <button type="button" class="flip-btn ghost" data-flip-reset data-flip-action="RESET" @click="resetSimulation">复位</button>
      </div>
    </header>

    <section class="flip-metrics" aria-label="翻转轨实时读数">
      <article class="flip-metric" data-flip-metric="phase">
        <span>当前相位</span>
        <strong>{{ view.label }}<small>{{ view.phaseLabel }}</small></strong>
      </article>
      <article class="flip-metric" data-flip-metric="angle">
        <span>小车滚转角 · 绕工字轨纵向 Z 轴</span>
        <strong>{{ view.angleText }}<small>{{ direction > 0 ? 'Rz(+θ)' : 'Rz(−θ)' }}</small></strong>
      </article>
      <article class="flip-metric" data-flip-metric="position">
        <span>车体位置 Z · 1 单位 = 180 mm</span>
        <strong>{{ view.positionText }}<small>{{ snap.vehicleZ === 0 ? '座口' : snap.vehicleZ < 0 ? '−Z 轨底侧' : '+Z 回程' }}</small></strong>
      </article>
      <article class="flip-metric" data-flip-metric="lock">
        <span>夹持 / 车货状态</span>
        <strong>{{ view.lockText }}<small>{{ loaded ? '原货随车固定' : '空车 · 无货' }}</small></strong>
      </article>
    </section>

    <div class="flip-layout">
      <section class="flip-stage" aria-label="单轨翻转与轨底回流 3D 场景">
        <div ref="host" class="flip-canvas" data-flip-canvas></div>
        <div v-if="sceneFailed" class="flip-scene-failed" role="alert">
          <b>3D 场景暂不可用</b>
          <span>当前浏览器未能启用 WebGL。可查看右侧状态与安全提示，或改用支持 WebGL 的浏览器。</span>
        </div>
        <div class="flip-stage-top" aria-hidden="true">
          <span class="flip-chip config-chip" data-flip-chip="config">{{ loaded ? '载车 · 带货' : '空载 · 空车' }} · {{ direction > 0 ? '正向 +180°' : '反向 −180°' }}</span>
          <span class="flip-chip" :class="{ isolated: !snap.topEntryEnabled }" data-flip-chip="top"><i></i>{{ view.topText }}</span>
          <span class="flip-chip" :class="{ occupied: snap.undersideOccupied }" data-flip-chip="underside"><i></i>{{ view.undersideText }}</span>
        </div>
        <div class="flip-stage-bottom" aria-hidden="true">
          <div class="flip-legend">
            <span><i class="dot vehicle"></i>原双头车</span>
            <span><i class="dot cargo"></i>货物（载车时）</span>
            <span><i class="dot orbit"></i>工字轨、小车与车货 · 同组绕 Z 轴同步翻转</span>
            <span><i class="dot fixed"></i>单根工字轨 · 与小车同组</span>
          </div>
          <span class="flip-hint">拖动旋转 · 滚轮缩放 · 右键平移</span>
        </div>
      </section>

      <aside class="flip-side" aria-label="翻转轨演示控制">
        <section class="flip-card">
          <div class="flip-card-head">
            <h3>演示条件</h3>
            <small>{{ canConfigure ? '选择后重建本实例' : '复位到上轨后可切换' }}</small>
          </div>
          <div class="flip-seg" role="group" aria-label="翻转方向">
            <button
              type="button"
              data-flip-direction="1"
              :class="{ active: direction === 1 }"
              :aria-pressed="direction === 1"
              :disabled="!canConfigure"
              @click="selectDirection(1)"
            >正向 +180°</button>
            <button
              type="button"
              data-flip-direction="-1"
              :class="{ active: direction === -1 }"
              :aria-pressed="direction === -1"
              :disabled="!canConfigure"
              @click="selectDirection(-1)"
            >反向 −180°</button>
          </div>
          <div class="flip-seg" role="group" aria-label="初始载货条件">
            <button
              type="button"
              data-flip-load="true"
              :class="{ active: loaded }"
              :aria-pressed="loaded"
              :disabled="!canConfigure"
              @click="selectLoaded(true)"
            >载车 · 带货翻转</button>
            <button
              type="button"
              data-flip-load="false"
              :class="{ active: !loaded }"
              :aria-pressed="!loaded"
              :disabled="!canConfigure"
              @click="selectLoaded(false)"
            >空载 · 空车翻转</button>
          </div>
          <p class="flip-note">空载仍保留真实车模与工字轨同组翻转，只是隐藏货物。两种方向都绕纵向 Z 轴旋转：正向在横向 XY 平面内经 +X 侧，反向经 −X 侧，是相反转向而非视线镜射；车头始终朝 +Z，倒挂后沿轨底侧朝 −Z 为反向行驶。</p>
        </section>

        <section class="flip-card">
          <div class="flip-card-head">
            <h3>物流动作</h3>
            <small>默认等待 · 仅显式推进</small>
          </div>
          <button
            type="button"
            class="flip-primary"
            data-flip-primary
            :disabled="!primaryAction || paused"
            @click="runAction(primaryAction)"
          ><span>{{ primaryAction ? '下一步' : '动作进行中' }}</span>{{ primaryLabel }}</button>
          <div class="flip-secondary">
            <button type="button" class="flip-btn" :class="auto ? 'auto-on' : ''" data-flip-auto :aria-pressed="auto" @click="toggleAuto">
              {{ auto ? '■ 停止自动' : '▶ 自动演示' }}
            </button>
            <button type="button" class="flip-btn ghost" data-flip-step :disabled="paused || !primaryAction" @click="stepNext">单步推进 →</button>
          </div>
          <div class="flip-manual" role="group" aria-label="手动交接动作，灰显动作可点击查看拒绝警告">
            <button
              v-for="item in actionViews"
              :key="item.action"
              type="button"
              class="flip-manual-btn"
              :class="{ available: flipActionEnabled(snap, item.action) }"
              :data-flip-action="item.action"
              :aria-disabled="flipActionEnabled(snap, item.action) ? 'false' : 'true'"
              :title="item.hint"
              @click="runAction(item.action)"
            >{{ item.label }}</button>
          </div>
          <p class="flip-note">自动演示按“翻转 → 放车解锁 → 轨底送出 → 轨底回座 → 收车锁定 → 逆序回转”推进一轮后停在轨顶原位；暂停会冻结时间、位置与自动节拍。</p>
        </section>

        <section class="flip-card status-card">
          <div class="flip-progress-row">
            <span>{{ view.description }}</span>
            <b>{{ view.progressText }}</b>
          </div>
          <div class="flip-progress" aria-hidden="true"><i :style="{ width: `${view.progressPercent.toFixed(1)}%` }"></i></div>
          <p class="flip-safety" data-flip-safety>{{ flipSafetyHint(snap) }}</p>
          <div v-if="snap.warning" class="flip-warning" role="alert" data-flip-warning>⚠ {{ snap.warning }} · 姿态与进度保持，未执行该动作。</div>
          <p v-if="paused" class="flip-paused-note" role="status">已暂停：模拟时间不推进，可继续、复位或旋转观察。</p>
        </section>
      </aside>
    </div>

    <p class="flip-footnote" data-flip-assumptions><b>演示口径</b>　单根工字轨 1720 mm · 工字轨与小车同组绕轨道截面中心 y=0.345 的纵向 Z 轴同步翻转 180° · 轨底侧送出 588.6 mm。仅运动学仿真：假设车货已机械锁固、小车与工字轨保持约束，不脱挂、不坠落、不变形；刚性回转时未做轮缘与腹板/翼缘的净空、碰撞或驱动工程验证，不接入共享地图、调度、默认车线或真实设备。</p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RAIL_PROFILE } from '../components/track-models/railProfile.js'
import { createFlipTrack } from '../components/track-models/flipTrack.js'
import { createFlipState } from '../components/track-models/flipState.js'
import {
  FLIP_ACTION_VIEWS,
  flipActionEnabled,
  flipInMotion,
  flipPrimaryLabel,
  flipSafetyHint,
  flipStatusView,
  nextFlipAction,
  recordFlipFlow,
} from '../components/track-models/flipView.js'

const host = ref(null)
const direction = ref(1)
const loaded = ref(true)
const paused = ref(false)
const auto = ref(false)
const sceneReady = ref(false)
const sceneFailed = ref(false)
const snap = ref(createFlipState({ direction: 1, loaded: true }).get())
// 只用于演示的人工/自动交接策略，不进入底层状态机，也不改变任何安全守卫。
const flow = ref({ returned: false, collected: false })

const view = computed(() => flipStatusView(snap.value))
const primaryAction = computed(() => nextFlipAction(snap.value, flow.value))
const primaryLabel = computed(() => flipPrimaryLabel(snap.value, flow.value))
const canConfigure = computed(() => sceneReady.value && !sceneFailed.value && snap.value.state === 'topReady')
const actionViews = FLIP_ACTION_VIEWS

const HOME_POSITION = Object.freeze([9.4, 4.4, 11.2])
const HOME_TARGET = Object.freeze([0, -0.05, -0.15])
const AUTO_HOLD_SECONDS = 0.55

let renderer = null
let scene = null
let camera = null
let controls = null
let track = null
let resizeObserver = null
let raf = 0
let disposed = false
let frames = 0
let renderCount = 0
let lastTime = 0
let autoHold = 0
let autoNeedsCycle = false
let instanceId = ''
const staticObjects = []

function renderScene() {
  if (disposed || !renderer || !scene || !camera) return
  renderer.render(scene, camera)
  renderCount += 1
}

function onControlsChange() {
  renderScene()
}

function resetCamera() {
  if (!camera || !controls) return
  camera.position.set(...HOME_POSITION)
  controls.target.set(...HOME_TARGET)
  controls.update()
  renderScene()
}

function resizeScene() {
  if (disposed || !renderer || !camera || !host.value) return
  const width = Math.max(240, host.value.clientWidth || 720)
  const height = Math.max(260, host.value.clientHeight || 420)
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderScene()
}

function initScene() {
  const el = host.value
  if (!el) throw new Error('缺少翻转轨画布容器')
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x0a111b, 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.className = 'flip-canvas-el'
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.setAttribute('aria-label', '单轨翻转三维场景：一根工字轨与原双头车、货物同组绕工字轨纵向轴同步翻转并沿轨底侧回流')
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0a111b)
  scene.fog = new THREE.Fog(0x0a111b, 15, 30)
  camera = new THREE.PerspectiveCamera(39, 1, 0.05, 80)
  camera.position.set(...HOME_POSITION)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(...HOME_TARGET)
  controls.enableDamping = false
  controls.minDistance = 4
  controls.maxDistance = 32
  controls.minPolarAngle = 0.08
  controls.maxPolarAngle = Math.PI * 0.86
  controls.addEventListener('change', onControlsChange)
  controls.update()

  scene.add(new THREE.HemisphereLight(0xc6dcff, 0x1b2433, 2.0))
  const key = new THREE.DirectionalLight(0xfff3df, 3.2)
  key.position.set(4, 8, 7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.1, far: 24 })
  key.shadow.bias = -0.0004
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x72b7ff, 2.1)
  rim.position.set(-6, 2, -7)
  scene.add(rim)
  const fill = new THREE.DirectionalLight(0xb5c7e4, 0.9)
  fill.position.set(-3, -1.5, 5)
  scene.add(fill)

  // 仅作为空间参照的暗色地面与网格，不属于翻转演示总成。
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshStandardMaterial({ color: 0x101926, roughness: 0.92, metalness: 0.08 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -2.25
  floor.receiveShadow = true
  floor.name = 'studio-reference-floor'
  scene.add(floor)
  staticObjects.push(floor)
  const grid = new THREE.GridHelper(32, 32, 0x2b415d, 0x1a2a3c)
  grid.position.y = -2.24
  grid.material.transparent = true
  grid.material.opacity = 0.38
  grid.name = 'studio-reference-grid'
  scene.add(grid)
  staticObjects.push(grid)

  resizeObserver = new ResizeObserver(resizeScene)
  resizeObserver.observe(el)
  resizeScene()
}

function buildTrack() {
  if (disposed || !scene) return
  if (track) {
    scene.remove(track.root)
    track.dispose()
    track = null
  }
  track = createFlipTrack(RAIL_PROFILE, { direction: direction.value, loaded: loaded.value })
  instanceId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  scene.add(track.root)
  track.root.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  sceneReady.value = true
  sceneFailed.value = false
  flow.value = { returned: false, collected: false }
  snap.value = track.state.get()
  lastTime = performance.now()
  renderScene()
}

function refreshSnapshot() {
  if (!track) return
  snap.value = track.state.get()
}

function clearAuto() {
  auto.value = false
  autoHold = 0
  autoNeedsCycle = false
}

function recordAccepted(action, before, next) {
  flow.value = recordFlipFlow(flow.value, action, before, next)
}

function runAction(action) {
  if (!track || disposed || !action) return null
  clearAuto()
  const before = track.state.get()
  const next = track.dispatch(action)
  recordAccepted(action, before, next)
  lastTime = performance.now()
  refreshSnapshot()
  renderScene()
  return next
}

function stepNext() {
  if (paused.value || !track) return
  const action = nextFlipAction(track.state.get(), flow.value)
  if (action) runAction(action)
}

function togglePause() {
  paused.value = !paused.value
  lastTime = performance.now()
  if (!paused.value) renderScene()
}

function toggleAuto() {
  if (!track || disposed) return
  if (auto.value) {
    clearAuto()
    return
  }
  auto.value = true
  autoHold = 0
  autoNeedsCycle = false
  if (paused.value) {
    paused.value = false
    lastTime = performance.now()
  }
}

function resetSimulation() {
  if (!track || disposed) return
  clearAuto()
  paused.value = false
  track.reset()
  flow.value = { returned: false, collected: false }
  lastTime = performance.now()
  refreshSnapshot()
  renderScene()
}

function rebuildForCondition() {
  clearAuto()
  paused.value = false
  buildTrack()
  resetCamera()
}

function selectDirection(value) {
  if (!canConfigure.value || direction.value === value) return
  direction.value = value
  rebuildForCondition()
}

function selectLoaded(value) {
  if (!canConfigure.value || loaded.value === value) return
  loaded.value = value
  rebuildForCondition()
}

function autoAdvance(dt) {
  if (!auto.value || !track) return
  const current = track.state.get()
  if (current.state !== 'topReady') autoNeedsCycle = true
  if (current.state === 'topReady' && autoNeedsCycle) {
    clearAuto()
    return
  }
  if (flipInMotion(current)) {
    autoHold = 0
    return
  }
  autoHold += dt
  if (autoHold < AUTO_HOLD_SECONDS) return
  autoHold = 0
  const action = nextFlipAction(current, flow.value)
  if (action) {
    const before = track.state.get()
    const next = track.dispatch(action)
    recordAccepted(action, before, next)
  }
}

function animate(now) {
  if (disposed) return
  raf = requestAnimationFrame(animate)
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000))
  lastTime = now
  if (paused.value || !track || dt <= 0) return
  track.update(dt)
  autoAdvance(dt)
  snap.value = track.state.get()
  frames += 1
  if (view.value.motion || auto.value) renderScene()
}

const probe = {
  get instanceId() { return instanceId },
  get disposed() { return disposed },
  get state() { return track && !disposed ? track.state.get() : null },
  getMetrics: () => track && !disposed ? track.getMetrics() : null,
  dispatch: (action) => runAction(action),
  reset: () => resetSimulation(),
  setPaused: (value) => {
    paused.value = !!value
    lastTime = performance.now()
    return paused.value
  },
  advance: (seconds, dt = 1 / 60) => {
    if (!track || disposed || !(seconds >= 0) || !(dt > 0 && dt <= 0.25)) throw new RangeError('invalid advance')
    for (let elapsed = 0; elapsed < seconds - 1e-10; elapsed += dt) {
      const step = Math.min(dt, seconds - elapsed)
      track.update(step)
      autoAdvance(step)
    }
    snap.value = track.state.get()
    renderScene()
    return snap.value
  },
  info: () => ({
    instanceId,
    disposed,
    frames,
    renders: renderCount,
    paused: paused.value,
    auto: auto.value,
    direction: direction.value,
    loaded: loaded.value,
    trackPresent: !!track,
    canvasAttached: !!renderer?.domElement?.isConnected,
    renderer: renderer ? renderer.getContext().getParameter(renderer.getContext().VERSION) : null,
  }),
}

onMounted(async () => {
  await nextTick()
  try {
    initScene()
    buildTrack()
    window.__flipTrackApp = probe
    lastTime = performance.now()
    raf = requestAnimationFrame(animate)
  } catch (error) {
    console.error('单轨翻转演示场景初始化失败', error)
    sceneFailed.value = true
  }
})

onBeforeUnmount(() => {
  disposed = true
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  resizeObserver?.disconnect()
  resizeObserver = null
  if (controls) {
    controls.removeEventListener('change', onControlsChange)
    controls.dispose()
    controls = null
  }
  if (track) {
    scene?.remove(track.root)
    track.dispose()
    track = null
  }
  for (const object of staticObjects) {
    scene?.remove(object)
    object.geometry?.dispose?.()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) material?.dispose?.()
  }
  staticObjects.length = 0
  scene?.clear()
  scene = null
  camera = null
  if (renderer) {
    renderer.dispose()
    renderer.domElement.remove()
    renderer = null
  }
  sceneReady.value = false
  if (window.__flipTrackApp === probe) delete window.__flipTrackApp
})
</script>

<style scoped>
.flip-page {
  max-width: 1480px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 11px;
  color: var(--text);
  min-width: 0;
}
.flip-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.flip-head-copy { min-width: 0; flex: 1 1 520px; }
.flip-eyebrow { margin-bottom: 4px; color: var(--accent-text); font-size: 10.5px; font-weight: 800; letter-spacing: .09em; }
.flip-head h2 { margin: 0; font-family: var(--font-display); font-size: clamp(21px, 2vw, 27px); line-height: 1.22; letter-spacing: -.025em; }
.flip-head h2 span { margin-left: 8px; color: var(--muted); font-size: 12px; font-weight: 500; letter-spacing: 0; white-space: nowrap; }
.flip-head p { max-width: 830px; margin: 5px 0 0; color: var(--muted); font-size: 12px; line-height: 1.6; }
.flip-head p b { color: var(--text-2); font-weight: 650; }
.flip-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 14px; }
.flip-btn {
  min-height: 32px; padding: 0 13px; border-radius: 8px;
  border: 1px solid var(--line-strong); background: var(--surface); color: var(--text-2);
  font: inherit; font-size: 12px; font-weight: 650; white-space: nowrap; cursor: pointer;
  transition: background-color .15s ease, border-color .15s ease, color .15s ease;
}
.flip-btn:hover:not(:disabled) { background: var(--bg-hover); border-color: var(--accent-border); color: var(--accent-text); }
.flip-btn.ghost { background: transparent; border-color: var(--line); }
.flip-btn.primary { color: #fff; background: var(--accent-solid); border-color: var(--accent-solid); }
.flip-btn.auto-on { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-border); }
.flip-btn:disabled, .flip-primary:disabled { opacity: .46; cursor: not-allowed; }
.flip-btn:focus-visible, .flip-primary:focus-visible, .flip-seg button:focus-visible, .flip-manual-btn:focus-visible { outline: 2px solid var(--accent-border); outline-offset: 2px; }

.flip-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.flip-metric {
  min-width: 0; padding: 9px 12px 8px; border: 1px solid var(--line); border-radius: 11px;
  background: var(--surface); box-shadow: var(--shadow-xs, 0 1px 2px rgba(16, 24, 40, .04));
}
.flip-metric > span { display: block; color: var(--muted); font-size: 10.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.flip-metric strong { display: flex; align-items: baseline; gap: 6px; margin-top: 3px; color: var(--text); font-size: 17px; font-weight: 700; line-height: 1.3; letter-spacing: -.01em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.flip-metric strong small { color: var(--muted); font-size: 10.5px; font-weight: 550; letter-spacing: 0; overflow: hidden; text-overflow: ellipsis; }
.flip-metric[data-flip-metric="angle"] strong { color: var(--accent-text); }

.flip-layout { display: grid; grid-template-columns: minmax(0, 1fr) 338px; gap: 12px; align-items: start; min-width: 0; }
.flip-stage {
  position: relative; min-width: 0; overflow: hidden; border-radius: 15px;
  border: 1px solid rgba(96, 134, 180, .28); background: #0a111b;
  box-shadow: 0 10px 28px rgba(8, 17, 31, .16);
}
.flip-canvas { position: relative; width: 100%; height: clamp(410px, 48vh, 520px); }
.flip-canvas :deep(canvas) { display: block; width: 100% !important; height: 100% !important; touch-action: none; }
.flip-scene-failed { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; padding: 24px; text-align: center; color: #d6e1ef; background: #0d1724; font-size: 12px; line-height: 1.6; }
.flip-scene-failed b { font-size: 16px; }
.flip-stage-top { position: absolute; top: 12px; left: 12px; right: 12px; display: flex; flex-wrap: wrap; gap: 6px; pointer-events: none; }
.flip-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border: 1px solid rgba(138, 168, 204, .24); border-radius: 999px; color: #c8d8ec; background: rgba(11, 22, 37, .76); backdrop-filter: blur(8px); font-size: 10.5px; font-weight: 550; line-height: 1.35; white-space: nowrap; }
.flip-chip i { width: 5px; height: 5px; border-radius: 50%; background: #45c5a0; box-shadow: 0 0 0 2px rgba(69, 197, 160, .16); }
.flip-chip.isolated { color: #ffd096; border-color: rgba(240, 166, 78, .28); }
.flip-chip.isolated i { background: #f5a54f; box-shadow: 0 0 0 2px rgba(245, 165, 79, .16); }
.flip-chip.occupied i { background: #73b6ff; box-shadow: 0 0 0 2px rgba(115, 182, 255, .16); }
.flip-chip.config-chip { color: #e4ecf6; }
.flip-stage-bottom { position: absolute; left: 13px; right: 13px; bottom: 10px; display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; pointer-events: none; }
.flip-legend { display: flex; flex-wrap: wrap; gap: 5px 11px; color: #a7b8cc; font-size: 10px; line-height: 1.4; }
.flip-legend span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.dot { width: 6px; height: 6px; border-radius: 2px; display: inline-block; }
.dot.vehicle { background: #69aef7; }
.dot.cargo { background: #e8bb77; }
.dot.orbit { background: #f0a45c; }
.dot.fixed { background: #bcc8d8; }
.flip-hint { color: #8599b2; font-size: 10px; white-space: nowrap; }

.flip-side { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.flip-card { padding: 11px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); min-width: 0; }
.flip-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.flip-card-head h3 { margin: 0; font-size: 13px; font-weight: 700; color: var(--text); letter-spacing: -.01em; }
.flip-card-head small { color: var(--muted); font-size: 10px; text-align: right; }
.flip-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
.flip-seg button { height: 31px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-subtle); color: var(--text-2); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: background-color .15s ease, border-color .15s ease, color .15s ease; }
.flip-seg button:hover:not(:disabled):not(.active) { border-color: var(--accent-border); color: var(--accent-text); }
.flip-seg button.active { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent-text); font-weight: 700; }
.flip-seg button:disabled { opacity: .52; cursor: not-allowed; }
.flip-note { margin: 7px 0 0; color: var(--muted); font-size: 10.5px; line-height: 1.55; }
.flip-primary { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 38px; padding: 6px 12px; border: 0; border-radius: 9px; background: var(--accent-solid); color: #fff; font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; box-shadow: 0 4px 10px rgba(37, 99, 235, .17); transition: background-color .15s ease, transform .15s ease; }
.flip-primary:hover:not(:disabled) { background: var(--accent-hover); transform: translateY(-1px); }
.flip-primary span { padding: 2px 6px; border-radius: 5px; background: rgba(255, 255, 255, .17); font-size: 10px; font-weight: 600; letter-spacing: .02em; }
.flip-secondary { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
.flip-secondary .flip-btn { width: 100%; padding: 0 8px; }
.flip-manual { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin-top: 8px; }
.flip-manual-btn { min-height: 29px; padding: 3px 5px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg-subtle); color: var(--text-2); font: inherit; font-size: 10.5px; font-weight: 600; cursor: pointer; white-space: nowrap; opacity: .6; transition: background-color .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease; }
.flip-manual-btn.available { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent-text); opacity: 1; }
.flip-manual-btn:hover { opacity: 1; border-color: var(--accent-border); color: var(--accent-text); }
.status-card { background: var(--bg-subtle); }
.flip-progress-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: var(--text-2); font-size: 11px; line-height: 1.45; }
.flip-progress-row span { min-width: 0; }
.flip-progress-row b { flex: 0 0 auto; color: var(--accent-text); font-size: 11px; font-variant-numeric: tabular-nums; }
.flip-progress { height: 4px; margin: 7px 0 8px; overflow: hidden; border-radius: 999px; background: var(--line); }
.flip-progress i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent-solid), #6aa7ff); transition: width .08s linear; }
.flip-safety { margin: 0; color: var(--muted); font-size: 10.5px; line-height: 1.6; }
.flip-warning { margin-top: 7px; padding: 7px 8px; border: 1px solid #f1b4ae; border-radius: 7px; background: #fff1f0; color: #a32d25; font-size: 10.5px; font-weight: 550; line-height: 1.55; }
.flip-paused-note { margin: 7px 0 0; padding-top: 6px; border-top: 1px dashed var(--line); color: var(--accent-text); font-size: 10.5px; line-height: 1.5; }
.flip-footnote { margin: 0; color: var(--muted); font-size: 10.5px; line-height: 1.65; }
.flip-footnote b { color: var(--text-2); font-weight: 650; }

@media (max-width: 1180px) {
  .flip-layout { grid-template-columns: minmax(0, 1fr); }
  .flip-side { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  .flip-side .status-card { grid-column: 1 / -1; }
  .flip-canvas { height: clamp(390px, 48vw, 500px); }
}
@media (max-width: 860px) {
  .flip-head-actions { padding-top: 0; }
  .flip-canvas { height: 400px; }
}
@media (max-width: 640px) {
  .flip-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .flip-side { display: flex; }
  .flip-head h2 span { display: block; margin: 3px 0 0; }
  .flip-manual { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .flip-hint { display: none; }
  .flip-canvas { height: 360px; }
}
</style>
