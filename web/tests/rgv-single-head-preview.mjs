import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RAIL_PROFILE } from '../src/components/track-models/railProfile.js'
import { createStaticRail, createRgvVehicle } from '../src/components/track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../src/components/track-models/rgvSingleHeadVehicle.js'

const ORIGINAL_X = -0.98
const COPY_X = 0.98
const RAIL_LENGTH_MM = 576
const END_RAIL_LENGTH_MM = 216
const VIEW_ORDER = ['compare', 'side', 'end', 'top']
const SCREEN_VALUES = ['12.5', '48.0', '88.8', '—']

const VIEWS = {
  compare: {
    position: [2.4, 2.8, 7.3],
    target: [0, 0.39, 0],
    fov: 20,
    up: [0, 1, 0],
    original: true,
    meta: {
      eyebrow: '01 / 04 · 同尺度参照',
      title: '原版双车头 与 窄型单车头副本',
      note: '左原版（4 轮 / 轴距 237.6 mm）　·　右副本（2 轮 / 单轴居中）　·　副本不含货 180 × 230.4 × 139.55 mm'
    }
  },
  side: {
    position: [COPY_X + 2.55, 0.67, 0.1],
    target: [COPY_X, 0.4, 0],
    fov: 30,
    up: [0, 1, 0],
    original: false,
    meta: {
      eyebrow: '02 / 04 · 操作侧正视',
      title: '唯一主头 · +X 操作面板',
      note: '长条状态灯嵌于银灰圆角侧盖；绿 / 红按钮、黑色读数屏与 USB 集中在主头一侧，另一侧不设面板。'
    }
  },
  end: {
    position: [COPY_X, 0.38, 2.35],
    target: [COPY_X, 0.34, 0],
    fov: 34,
    up: [0, 1, 0],
    original: false,
    copyRail: false,
    endRail: true,
    meta: {
      eyebrow: '03 / 04 · 端视骑轨（短轨剖开）',
      title: '单轴居中 · 工字轨两侧各一只承载轮',
      note: '端视仅展示轮下 216 mm 原结构直轨段以露出轮轨关系；保留原规格轮径与轮心横距，轮叉距轨顶翼缘 1.0 mm、底架距轨顶面 0.9 mm。'
    }
  },
  top: {
    position: [0, 8.2, 0.001],
    target: [0, 0.35, 0],
    fov: 30,
    up: [0, 0, -1],
    original: true,
    meta: {
      eyebrow: '04 / 04 · 俯视同尺度',
      title: '沿轨缩至单头，横向收窄顶板',
      note: '副本顶板 180 × 230.4 mm（原版 216 × 460.8 mm）；保留原顶面高度 143.1 mm 与载荷锚点。'
    }
  }
}

function init() {
  const stage = document.getElementById('stage')
  const loading = document.getElementById('loading')
  const captionEyebrow = document.getElementById('captionEyebrow')
  const captionTitle = document.getElementById('captionTitle')
  const captionNote = document.getElementById('captionNote')
  const viewButtons = [...document.querySelectorAll('.view-button')]
  const lampButtons = [...document.querySelectorAll('.swatch')]
  const screenCycle = document.getElementById('screenCycle')
  const screenValueEl = document.getElementById('screenValue')
  const cargoToggle = document.getElementById('cargoToggle')
  const spinToggle = document.getElementById('spinToggle')

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.domElement.setAttribute('aria-label', '原版双车头与窄型单车头 RGV 的三维渲染画布')
  stage.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xe8edf3)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = environment
  scene.environmentIntensity = 0.52
  pmrem.dispose()

  const hemi = new THREE.HemisphereLight(0xffffff, 0x9aaec4, 0.62)
  scene.add(hemi)
  const keyLight = new THREE.DirectionalLight(0xfff8ef, 2.15)
  keyLight.position.set(3.6, 6.4, 4.2)
  keyLight.target.position.set(0, 0.25, 0)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  keyLight.shadow.camera.left = -3.8
  keyLight.shadow.camera.right = 3.8
  keyLight.shadow.camera.top = 3.8
  keyLight.shadow.camera.bottom = -3.8
  keyLight.shadow.camera.near = 0.5
  keyLight.shadow.camera.far = 18
  keyLight.shadow.bias = -0.00025
  keyLight.shadow.normalBias = 0.012
  scene.add(keyLight, keyLight.target)
  const fillLight = new THREE.DirectionalLight(0xbfdcff, 0.62)
  fillLight.position.set(-4.2, 2.8, -2.6)
  scene.add(fillLight)
  const rimLight = new THREE.DirectionalLight(0xffffff, 0.48)
  rimLight.position.set(-2.2, 3.6, 4.2)
  scene.add(rimLight)

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0xe1e7ee, roughness: 0.94, metalness: 0.0 })
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = 0.018
  ground.receiveShadow = true
  scene.add(ground)
  const grid = new THREE.GridHelper(24, 48, 0x8da2b8, 0xb9c6d4)
  grid.position.y = 0.0185
  grid.material.transparent = true
  grid.material.opacity = 0.17
  grid.material.depthWrite = false
  scene.add(grid)

  const originalRail = createStaticRail(RAIL_PROFILE, { lengthMm: RAIL_LENGTH_MM, flow: false })
  originalRail.group.position.x = ORIGINAL_X
  scene.add(originalRail.group)
  const copyRail = createStaticRail(RAIL_PROFILE, { lengthMm: RAIL_LENGTH_MM, flow: false })
  copyRail.group.position.x = COPY_X
  scene.add(copyRail.group)
  // 仅端视使用的短轨样段：几何仍来自原静态轨工厂，缩短只为避免长轨端面遮挡轮轨关系。
  const endRail = createStaticRail(RAIL_PROFILE, { lengthMm: END_RAIL_LENGTH_MM, flow: false })
  endRail.group.position.x = COPY_X
  endRail.group.visible = false
  scene.add(endRail.group)

  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const original = createRgvVehicle(RAIL_PROFILE, { cargo: true, anisotropy, screenText: '12.5' })
  original.group.position.x = ORIGINAL_X
  scene.add(original.group)
  const copy = createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: true, anisotropy, screenText: '12.5' })
  copy.group.position.x = COPY_X
  scene.add(copy.group)

  const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.05, 80)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.enablePan = false
  controls.rotateSpeed = 0.55
  controls.zoomSpeed = 0.75
  controls.minDistance = 1.2
  controls.maxDistance = 13
  controls.minPolarAngle = 0
  controls.maxPolarAngle = Math.PI / 2 - 0.018

  const state = {
    view: 'compare',
    lamp: '#58616c',
    screenValue: '12.5',
    cargo: false,
    autoSpin: false,
    ready: false
  }
  let screenIndex = 0
  let lastTime = performance.now()

  function renderOnce() {
    controls.update()
    renderer.render(scene, camera)
  }

  function updateViewUi() {
    const view = VIEWS[state.view]
    captionEyebrow.textContent = view.meta.eyebrow
    captionTitle.textContent = view.meta.title
    captionNote.textContent = view.meta.note
    for (const button of viewButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.view === state.view))
    }
  }

  function setView(name) {
    const view = VIEWS[name]
    if (!view) return state.view
    state.view = name
    original.group.visible = view.original
    originalRail.group.visible = view.original
    copyRail.group.visible = view.copyRail !== false
    endRail.group.visible = !!view.endRail
    camera.up.fromArray(view.up)
    camera.position.fromArray(view.position)
    camera.fov = view.fov
    camera.updateProjectionMatrix()
    controls.target.fromArray(view.target)
    camera.lookAt(controls.target)
    updateViewUi()
    renderOnce()
    return state.view
  }

  function setLampColor(hex) {
    const next = String(hex || '#58616c')
    state.lamp = next
    copy.setLampColor(next)
    for (const button of lampButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.lamp.toLowerCase() === next.toLowerCase()))
    }
    renderOnce()
    return copy.stateMat.color.getHexString()
  }

  function setScreenValue(value) {
    state.screenValue = String(value)
    copy.setScreenValue(state.screenValue)
    screenValueEl.textContent = state.screenValue
    const match = SCREEN_VALUES.indexOf(state.screenValue)
    if (match >= 0) screenIndex = match
    renderOnce()
    return state.screenValue
  }

  function setCargoVisible(visible) {
    state.cargo = !!visible
    copy.setCargoVisible(state.cargo)
    cargoToggle.setAttribute('aria-pressed', String(state.cargo))
    renderOnce()
    return state.cargo
  }

  function setAutoSpin(enabled) {
    state.autoSpin = !!enabled
    spinToggle.setAttribute('aria-pressed', String(state.autoSpin))
    lastTime = performance.now()
    return state.autoSpin
  }

  function countName(root, name) {
    let count = 0
    root.traverse((object) => { if (object.name === name) count += 1 })
    return count
  }

  function countMaterial(root, material) {
    let count = 0
    root.traverse((object) => {
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      if (materials.includes(material)) count += 1
    })
    return count
  }

  function findCanvasTextureVersion(root) {
    let version = null
    root.traverse((object) => {
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      for (const material of materials) {
        if (material?.map?.isCanvasTexture) version = material.map.version
      }
    })
    return version
  }

  function getState() {
    const gl = renderer.getContext()
    const copyCargo = copy.group.getObjectByName('cargo')
    const originalCargo = original.group.getObjectByName('cargo')
    return {
      ready: state.ready,
      view: state.view,
      autoSpin: state.autoSpin,
      lampControl: state.lamp,
      copyLamp: copy.stateMat.color.getHexString(),
      originalLamp: original.stateMat.color.getHexString(),
      screenValue: state.screenValue,
      screenTextureVersionCopy: copy.screenTexture.version,
      screenTextureVersionOriginal: findCanvasTextureVersion(original.group),
      copyCargoVisible: copyCargo ? copyCargo.visible : null,
      originalCargoVisible: originalCargo ? originalCargo.visible : null,
      copyWheelRotationX: copy.wheels.map((wheel) => wheel.rotation.x),
      originalWheelRotationX: original.wheels.map((wheel) => wheel.rotation.x),
      copyWheels: copy.wheels.length,
      originalWheels: original.wheels.length,
      copyLampStrips: copy.lampStrips.length,
      originalLampStrips: countMaterial(original.group, original.stateMat),
      copyAxleCount: copy.axleCount,
      copyAxleZ: copy.axleZ,
      copyWheelBase: copy.wheelBase,
      copyAxleY: copy.axleY,
      copyPanelCount: countName(copy.group, 'single-head-control-panel'),
      copyEnvelopeMm: { ...copy.layout.envelope },
      originalWheelBase: original.wheelBase,
      originalPositionX: original.group.position.x,
      copyPositionX: copy.group.position.x,
      originalScale: original.group.scale.toArray(),
      copyScale: copy.group.scale.toArray(),
      originalVisible: original.group.visible,
      copyVisible: copy.group.visible,
      webgl: {
        width: renderer.domElement.width,
        height: renderer.domElement.height,
        pixelRatio: renderer.getPixelRatio(),
        contextLost: gl.isContextLost(),
        version: gl.getParameter(gl.VERSION)
      },
      camera: {
        fov: camera.fov,
        position: camera.position.toArray(),
        target: controls.target.toArray()
      }
    }
  }

  for (const button of viewButtons) {
    button.addEventListener('click', () => setView(button.dataset.view))
  }
  for (const button of lampButtons) {
    button.addEventListener('click', () => setLampColor(button.dataset.lamp))
  }
  screenCycle.addEventListener('click', () => {
    screenIndex = (screenIndex + 1) % SCREEN_VALUES.length
    setScreenValue(SCREEN_VALUES[screenIndex])
  })
  cargoToggle.addEventListener('click', () => setCargoVisible(!state.cargo))
  spinToggle.addEventListener('click', () => setAutoSpin(!state.autoSpin))
  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key >= '1' && event.key <= '4') setView(VIEW_ORDER[Number(event.key) - 1])
  })
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderOnce()
  })

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05)
    lastTime = now
    if (state.autoSpin) copy.spinWheels(dt * 3.2)
    renderer.render(scene, camera)
  })

  setLampColor('#58616c')
  setScreenValue('12.5')
  setCargoVisible(false)
  setAutoSpin(false)
  setView('compare')
  renderer.compile(scene, camera)
  renderOnce()
  state.ready = true
  loading.classList.add('is-hidden')

  window.__RGV_SINGLE_HEAD_PREVIEW__ = {
    get ready() { return state.ready },
    setView,
    setLampColor,
    setScreenValue,
    setCargoVisible,
    setAutoSpin,
    spinCopy(delta = 0.1) {
      copy.spinWheels(Number(delta) || 0)
      renderOnce()
      return copy.wheels.map((wheel) => wheel.rotation.x)
    },
    getState,
    renderOnce
  }
}

try {
  init()
} catch (error) {
  console.error('[RGV single-head preview]', error)
  window.__RGV_SINGLE_HEAD_PREVIEW_ERROR__ = String(error?.stack || error)
  const loading = document.getElementById('loading')
  if (loading) {
    loading.innerHTML = ''
    const card = document.createElement('div')
    card.className = 'error-card'
    card.textContent = `独立预览初始化失败：${error?.message || error}。请确认浏览器支持 WebGL，并重新打开本 HTML。`
    loading.appendChild(card)
  }
}
