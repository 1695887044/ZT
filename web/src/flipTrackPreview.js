import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RAIL_PROFILE } from './components/track-models/railProfile.js'
import { createFlipTrack } from './components/track-models/flipTrack.js'

const viewport = document.getElementById('viewport')
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
renderer.setClearColor(0x0b111b, 1)
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.15
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
viewport.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.fog = new THREE.Fog(0x0b111b, 15, 30)
const camera = new THREE.PerspectiveCamera(39, 1, 0.05, 80)
const HOME = { position: new THREE.Vector3(9.4, 4.4, 11.2), target: new THREE.Vector3(0, -0.05, -0.15) }
camera.position.copy(HOME.position)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.copy(HOME.target)
controls.enableDamping = false
controls.minDistance = 4
controls.maxDistance = 32
controls.maxPolarAngle = Math.PI * 0.86
controls.update()

scene.add(new THREE.HemisphereLight(0xc6dcff, 0x1b2433, 2.0))
const key = new THREE.DirectionalLight(0xfff3df, 3.2)
key.position.set(4, 8, 7)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.1, far: 24 })
key.shadow.bias = -0.0004
scene.add(key)
const rim = new THREE.DirectionalLight(0x72b7ff, 2.1)
rim.position.set(-6, 2, -7)
scene.add(rim)
const fill = new THREE.DirectionalLight(0xb5c7e4, 0.9)
fill.position.set(-3, -1.5, 5)
scene.add(fill)

const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), new THREE.MeshStandardMaterial({ color: 0x101926, roughness: 0.92, metalness: 0.08 }))
floor.rotation.x = -Math.PI / 2
floor.position.y = -2.25
floor.receiveShadow = true
scene.add(floor)
const grid = new THREE.GridHelper(32, 32, 0x2b415d, 0x1a2a3c)
grid.position.y = -2.24
grid.material.transparent = true
grid.material.opacity = 0.38
scene.add(grid)

let direction = 1
let loaded = true
let track
function build() {
  if (track) track.dispose()
  track = createFlipTrack(RAIL_PROFILE, { direction, loaded })
  scene.add(track.root)
  track.root.traverse((obj) => { if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true } })
  track.getMetrics()
  updateUi()
}

const $ = (id) => document.getElementById(id)
const stateLabels = {
  topReady: '轨顶就绪', flipping: '翻转中', invertedReady: '轨底到位 · 已夹持', invertedFree: '轨底解锁 · 可送出',
  undersideExiting: '轨底送出中', undersideOut: '轨底远端停稳', undersideReturning: '轨底回座中', returning: '逆序回转中',
}
const phaseLabels = { top: 'TOP', flipping: 'ROLL', underside: 'UNDERSIDE', returning: 'RETURN' }
let auto = false
let paused = false
let autoHold = 0
let lastTime = performance.now()
let frameCount = 0
let renderCount = 0

function updateUi() {
  if (!track) return
  const s = track.state.get()
  const m = track.getMetrics()
  $('state-name').textContent = stateLabels[s.state] || s.state
  $('state-code').textContent = s.state
  $('angle').textContent = `${s.angleDeg.toFixed(1)}°`
  const travelProgress = ['undersideExiting', 'undersideReturning'].includes(s.state)
    ? Math.abs(s.vehicleZ) / track.layout.exitDistance
    : s.state === 'topReady' ? 0 : s.progress
  $('progress').textContent = `${Math.round(travelProgress * 100)}%`
  $('meter-fill').style.width = `${Math.max(4, Math.round(travelProgress * 100))}%`
  $('vehicle-z').textContent = `${s.vehicleZ.toFixed(2)} Z`
  $('cargo').textContent = loaded ? (s.cargoSecured ? '已锁固 · 随车' : '未锁定') : '空载车（无货）'
  $('lock').textContent = s.attached ? '演示夹持锁定' : '轨底行驶解锁'
  $('top-lock').textContent = s.topEntryEnabled ? '可入料' : '隔离 · 禁止通车'
  $('underside-lock').textContent = s.undersideReturnPath
    ? '轨底侧 · 行驶/占用'
    : s.state === 'invertedReady' ? '轨底侧 · 座口锁定' : '轨底侧 · 待命'
  $('phase-chip').textContent = phaseLabels[s.phase] || s.phase.toUpperCase()
  $('phase-chip').dataset.phase = s.phase
  document.querySelectorAll('[data-action]').forEach((button) => {
    const a = button.dataset.action
    const valid = a === 'RESET'
      || (a === 'START_FLIP' && s.state === 'topReady' && s.vehicleZ === 0)
      || (a === 'RELEASE' && s.state === 'invertedReady' && s.vehicleZ === 0)
      || (a === 'DRIVE' && s.state === 'invertedFree' && s.vehicleZ === 0)
      || (a === 'RETURN' && s.state === 'undersideOut')
      || (a === 'ATTACH' && s.state === 'invertedFree' && s.vehicleZ === 0)
      || (a === 'RETURN_FLIP' && s.state === 'invertedReady' && s.vehicleZ === 0 && s.attached)
    button.classList.toggle('available', valid)
    button.setAttribute('aria-disabled', valid ? 'false' : 'true')
  })
  const warn = $('warning')
  warn.hidden = !s.warning
  warn.textContent = s.warning ? `⚠ ${s.warning}。保持当前姿态与进度，未执行该动作。` : ''
  document.body.dataset.state = s.state
  document.body.dataset.warning = s.warning ? 'true' : 'false'
  document.body.dataset.auto = auto ? 'true' : 'false'
  $('auto-demo').textContent = auto ? '自动推进中…' : '一键演示'
  $('auto-demo').classList.toggle('running', auto)
}

function render() {
  controls.update()
  renderer.render(scene, camera)
  renderCount++
  document.body.dataset.frames = String(renderCount)
}

function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight
  if (!w || !h) return
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  render()
}
new ResizeObserver(resize).observe(viewport)
window.addEventListener('resize', resize)

for (const el of document.querySelectorAll('[data-action]')) {
  el.addEventListener('click', () => {
    auto = false; autoHold = 0
    track.dispatch(el.dataset.action)
    updateUi(); render()
  })
}
for (const el of document.querySelectorAll('[data-direction]')) {
  el.addEventListener('click', () => {
    direction = Number(el.dataset.direction)
    document.querySelectorAll('[data-direction]').forEach((b) => b.classList.toggle('active', b === el))
    auto = false; build(); render()
    $('home').click()
  })
}
$('loaded').addEventListener('change', (event) => { loaded = event.target.checked; auto = false; build(); render() })
$('reset').addEventListener('click', () => { auto = false; autoHold = 0; track.reset(); updateUi(); render() })
$('home').addEventListener('click', () => { camera.position.copy(HOME.position); controls.target.copy(HOME.target); controls.update(); render() })
$('auto-demo').addEventListener('click', () => {
  if (auto) { auto = false; updateUi(); return }
  if (!['topReady', 'invertedReady', 'invertedFree'].includes(track.state.get().state)) { track.reset() }
  auto = true; autoHold = 0; updateUi(); render()
})

function autoAdvance(dt) {
  if (!auto) return
  const state = track.state.get().state
  if (['flipping', 'undersideExiting', 'undersideReturning', 'returning'].includes(state)) { autoHold = 0; return }
  autoHold += dt
  if (autoHold < 0.7) return
  autoHold = 0
  if (state === 'topReady') track.dispatch('START_FLIP')
  else if (state === 'invertedReady') track.dispatch('RELEASE')
  else if (state === 'invertedFree') track.dispatch('DRIVE')
  else if (state === 'undersideOut') { track.reset(); auto = false }
  updateUi()
}

function animate(now) {
  requestAnimationFrame(animate)
  if (paused) { lastTime = now; return }
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000))
  lastTime = now
  if (!track) return
  if (dt > 0) { track.update(dt); autoAdvance(dt); updateUi() }
  render()
  frameCount++
}

// 独立演示控制面：仅操作本实例；供真实浏览器检查分步推进与读取变换，不接入业务调度。
window.flipPreview = {
  get state() { return track.state.get() },
  getMetrics: () => track.getMetrics(),
  dispatch: (action) => { auto = false; const s = track.dispatch(action); updateUi(); render(); return s },
  advance: (seconds, dt = 1 / 60) => {
    if (!(seconds >= 0 && dt > 0 && dt <= 0.25)) throw new RangeError('invalid advance')
    for (let elapsed = 0; elapsed < seconds - 1e-10; elapsed += dt) { track.update(Math.min(dt, seconds - elapsed)); autoAdvance(dt) }
    updateUi(); render(); return track.state.get()
  },
  configure: (options = {}) => {
    if (typeof options.direction === 'number') direction = options.direction
    if (typeof options.loaded === 'boolean') loaded = options.loaded
    document.querySelectorAll('[data-direction]').forEach((b) => b.classList.toggle('active', Number(b.dataset.direction) === direction))
    $('loaded').checked = loaded
    auto = false; build(); render(); return track.getMetrics()
  },
  setPaused: (value) => { paused = !!value; lastTime = performance.now(); return paused },
  resetView: () => { camera.position.copy(HOME.position); controls.target.copy(HOME.target); controls.update(); render() },
  info: () => ({ frames: frameCount, renders: renderCount, auto, paused, renderer: renderer.getContext().getParameter(renderer.getContext().VERSION) }),
}

build()
resize()
requestAnimationFrame(animate)
