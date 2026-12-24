<script setup>
/**
 * 部件库：独立的前端模型演示页（#/parts）。
 * 左侧按分类列出小车、载荷、轨道与安装附件，右侧单个 Three.js 舞台按选中项重建内容。
 * 纯前端仿真：不读写监控 store、不调用调度接口、不连接任何设备。
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import * as THREE from 'three'
import { driverNames, materialField } from '../motion/registry.js'
import { previewMotionGroups } from '../motion/groups.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  PART_BADGES, PART_CATEGORIES, PARTS_CATALOG, VEHICLE_MARK_KINDS as markKinds, categoryLabel, getPart
} from '../parts-library/catalog.js'
import { buildPart } from '../parts-library/partModels.js'
import { partChoices } from '../parts-library/partChoices.js'
import TrackVariantPicker from '../components/track-models/TrackVariantPicker.vue'
import RackInstallation from '../parts-library/RackInstallation.vue'
import VehicleMountPanel from '../parts-library/VehicleMountPanel.vue'
import HoistControls from '../parts-library/HoistControls.vue'
import SceneSigns from '../components/signs/SceneSigns.vue'
import { previewSign, previewTargets } from '../components/signs/modelSigns.js'
import { defaultRackMarkers, rackMarkerError } from '../components/track-models/pinRackAttachments.js'
import { DEFAULT_FLIP_TRACK_LENGTH_MM, PARTS_MIN_TRACK_LENGTH_MM } from '../parts-library/partModels.js'
import { TRACK_MODULES, resolveParams, getTrackSymbol, variantRotationOffset } from '../components/track-models/trackRegistry.js'

const FLOOR_Y = -5.05
const DEFAULT_VIEW_DIR = new THREE.Vector3(0.66, 0.42, 0.74).normalize()
const FLIP_VIEW_DIR = new THREE.Vector3(0.78, 0.24, 0.68).normalize()
const SUSPENDED_VIEW_DIR = new THREE.Vector3(-1, -0.23, -0.27).normalize()
const SENSOR_VIEW_DIR = new THREE.Vector3(0.65, 0.9, 0.65).normalize()
const SERVO_VIEW_DIR = new THREE.Vector3(0, 1, 0.55).normalize()
const TELESCOPIC_VIEW_DIR = new THREE.Vector3(0.5, 1, 0.95).normalize()
const RACK_VIEW_DIR = new THREE.Vector3(1, 0.32, 0.48).normalize()
const RACK_DETAIL_DIR = new THREE.Vector3(1, 0.36, -0.31).normalize()

const stageRef = ref(null)
const canvasRef = ref(null)
const category = ref('all')
const props = defineProps({ initialPartId: String })
const requestedId = props.initialPartId || new URLSearchParams(window.location.search).get('part')
const selectedId = ref(getPart(requestedId)?.id ?? PARTS_CATALOG[0].id)
const autoRotate = ref(false)
const rackEditing = ref(false)
const showRackSupport = ref(false)
const rackHasSensor = ref(false)
const rackKey = 'rgv.parts.pin-rack.mounts.v1'
const rackMessage = ref('')
const rackMarkers = ref(readRackMarkers())
function readRackMarkers() {
  try {
    const stored = JSON.parse(localStorage.getItem(rackKey))
    if (!rackMarkerError(stored)) return stored
  } catch { /* 本地存储不可用时仍可预览 */ }
  return defaultRackMarkers()
}
function previewRack(rows) {
  instance.setMarkers(rows)
  signRevision.value++
  instance.root.getObjectByName('rack-attachments').traverse(setShadows)
  updateSupports()
  needsRender = true
}
function updateSupports() {
  const supports = instance.root.getObjectsByProperty('name', 'rack-support')
  rackHasSensor.value = supports.length > 0
  for (const support of supports) support.visible = showRackSupport.value
}
function toggleSupports() {
  showRackSupport.value = !showRackSupport.value
  updateSupports()
  frameInstance()
}
function closeRack(rows) {
  if (rows) {
    rackMarkers.value = rows.map(item => ({ ...item }))
    try {
      localStorage.setItem(rackKey, JSON.stringify(rows))
      rackMessage.value = '安装已保存到本机浏览器'
    } catch { rackMessage.value = '浏览器无法保存，本次仅在当前页面保留' }
  }
  previewRack(rackMarkers.value)
  rackEditing.value = false
  frameInstance()
}
const error = ref('')
const actionButtons = ref([])
const status = ref({ text: '', detail: '', live: false, warning: '' })
const trackLengthMm = ref(1200)
const slopeDeg = ref(0)
const slopeSpec = TRACK_MODULES.straight.params.slopeDeg
function setSlope(input) {
  const value = input.valueAsNumber
  if (!Number.isFinite(value) || value < slopeSpec.min || value > slopeSpec.max) {
    input.value = slopeDeg.value
    return
  }
  if (value === slopeDeg.value) return
  slopeDeg.value = value
  rebuild(selectedId.value)
}
const lengthInput = ref('1200')
const lengthDefinition = computed(() => TRACK_MODULES[current.value.moduleId]?.params?.length || null)
const lengthEditable = computed(() => selectedId.value === 'track-flip' || !!lengthDefinition.value)
const lengthMin = computed(() => selectedId.value === 'track-flip' ? PARTS_MIN_TRACK_LENGTH_MM : lengthDefinition.value?.min ?? PARTS_MIN_TRACK_LENGTH_MM)
const lengthMax = computed(() => selectedId.value === 'track-flip' ? Infinity : lengthDefinition.value?.max ?? Infinity)
const lengthLabel = computed(() => selectedId.value === 'track-flip' ? '轨道长度' : lengthDefinition.value?.label || '轨道长度')

function defaultTrackLength(id) {
  if (id === 'track-flip') return DEFAULT_FLIP_TRACK_LENGTH_MM
  const part = getPart(id)
  const def = part?.moduleId ? TRACK_MODULES[part.moduleId] : null
  if (def?.params?.length) return resolveParams(def, {}).length
  return PARTS_MIN_TRACK_LENGTH_MM
}

function setTrackLength(value) {
  const number = Number(value)
  if (String(value).trim() === '' || !Number.isFinite(number) || number < lengthMin.value || number > lengthMax.value) {
    lengthInput.value = String(trackLengthMm.value)
    return
  }
  if (number === trackLengthMm.value) return
  trackLengthMm.value = number
  lengthInput.value = String(number)
  rebuild(selectedId.value)
}

const choices = partChoices()
const categories = PART_CATEGORIES.map(cat => ({ ...cat, count: partChoices(cat.id).length }))
const filteredParts = computed(() => choices.filter(p => category.value === 'all' || p.category === category.value))
const current = computed(() => getPart(selectedId.value) || PARTS_CATALOG[0])
const currentSymbol = computed(() => getTrackSymbol(current.value.moduleId))
const currentCard = computed(() => choices.find(p => p.id === selectedId.value || p.variants?.some(v => v.partId === selectedId.value)))
function previewVariant(key) {
  const variant = currentCard.value?.variants?.find(v => v.key === key)
  if (variant) selectPart(variant.partId)
}
const signLayer=ref(null), signRevision=ref(0), signDock=ref(null)
const signDevices=computed(()=>{
  signRevision.value
  return instance?.id===current.value.id ? previewTargets(instance,current.value) : []
})
const resolveSign=t=>previewSign(instance,t)
const mountedLoads = shallowReactive([])
const motionGroups = computed(() => previewMotionGroups(current.value, mountedLoads))
const motionCount = computed(() => motionGroups.value.reduce((n, group) => n + group.fields.length, 0))
const markCars = computed(() => [{ id: selectedId.value, name: current.value.name, kind: markKinds[selectedId.value] }])
let partMarks, markOwner
function setBodyMarks(next) {
  partMarks = next
  markOwner = selectedId.value
  instance?.setBodyMarks?.(next, selectedId.value, () => { needsRender = true })
  needsRender = true
}
const trackTotal = choices.filter((part) => part.category === 'track').length

// ---- Three.js 运行时（非响应式，避免被 Vue 代理） ----
let renderer = null
let scene = null
let camera = null
let controls = null
let resizeObserver = null
let floor = null
let grid = null
let key = null
let rackFill = null
let studio = null
let instance = null
let followTool = false, sideView = ''
let instanceId = ''
let builtCount = 0
let disposedCount = 0
let raf = 0
let disposed = false
let needsRender = true
let frames = 0
let lastTime = 0
let lastLiveAt = 0
const lastSize = { w: 0, h: 0 }

function setCategory(id) {
  category.value = id
  if (!filteredParts.value.includes(currentCard.value)) {
    const first = filteredParts.value[0]
    if (first) selectedId.value = first.id
  }
}

function selectPart(id) {
  if (!getPart(id) || id === selectedId.value) return
  selectedId.value = id
}

function refreshLive() {
  if (!instance) {
    actionButtons.value = []
    status.value = { text: '', detail: '', live: false, warning: '' }
    return
  }
  actionButtons.value = instance.getControls()
  const snapshot = instance.getStatus()
  status.value = {
    text: snapshot.text || '',
    detail: snapshot.detail || '',
    hoistSettings: snapshot.hoistSettings,
    lift: snapshot.lift, faces: snapshot.faces, selected: snapshot.selected, payloadId: snapshot.payloadId,
    live: !!instance.isMoving(),
    warning: snapshot.warning || ''
  }
}

function initScene() {
  const canvas = canvasRef.value
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x0a111b, 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0a111b)
  camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 200)
  camera.position.set(6, 4, 7)

  const hemi = new THREE.HemisphereLight(0xc6dcff, 0x1b2433, 1.9)
  key = new THREE.DirectionalLight(0xfff3df, 3.0)
  key.position.set(5, 10, 6)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.near = 0.5
  key.shadow.camera.far = 42
  const rim = new THREE.DirectionalLight(0x72b7ff, 1.8)
  rim.position.set(-6, 2, -7)
  const fill = new THREE.DirectionalLight(0xb5c7e4, 0.85)
  fill.position.set(-3, -1.5, 5)
  rackFill = new THREE.DirectionalLight(0xfff6e6, 2.1)
  rackFill.position.set(1, -7, -3)
  rackFill.visible = false
  scene.add(hemi, key, key.target, rim, fill, rackFill)

  floor = new THREE.Mesh(
    new THREE.PlaneGeometry(64, 64),
    new THREE.MeshStandardMaterial({ color: 0x0f1824, roughness: 0.94, metalness: 0.06 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = FLOOR_Y
  floor.receiveShadow = true
  scene.add(floor)

  grid = new THREE.GridHelper(60, 60, 0x2b415d, 0x1a2a3c)
  grid.position.y = FLOOR_Y + 0.01
  grid.material.transparent = true
  grid.material.opacity = 0.4
  scene.add(grid)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.autoRotate = false
  controls.autoRotateSpeed = 0.9
  controls.screenSpacePanning = true
  // Three.js OrbitControls 将滚轮缩放锚定在画布指针位置；保留旋转/平移映射和取景距离边界。
  controls.zoomToCursor = true
  controls.addEventListener('change', onControlsChange)
}

function onControlsChange() {
  needsRender = true
}

function resizeScene() {
  if (!renderer || !camera || !stageRef.value) return
  const w = Math.max(1, Math.floor(stageRef.value.clientWidth))
  const h = Math.max(1, Math.floor(stageRef.value.clientHeight))
  if (w === lastSize.w && h === lastSize.h) return
  lastSize.w = w
  lastSize.h = h
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (instance) frameInstance()
  needsRender = true
}

/** 根据当前模型的 Box3 自动取景：沿观察方向求恰好包住包围盒八个角点的相机距离。 */
function frameInstance(detail = '', marker = null) {
  if (!instance || !camera || !controls) return
  sideView = detail
  followTool = detail === 'side-tool'
  const pins = detail && instance.root.getObjectByName(detail)?.getObjectByName('vertical-pins')
  const box = new THREE.Box3().setFromObject(instance.root)
  const attachment = marker && instance.root.getObjectByName('rack-attachments')?.children.find(obj => obj.userData.attachmentId === marker.id)
  if (current.value.id === 'track-pin-rack' && !pins) {
    // Box3 默认计入隐藏件。常规视图排除隐藏机架，近景只看当前附件。
    box.makeEmpty()
    ;(attachment || instance.root).traverseVisible(obj => {
      if (obj.isMesh && !(attachment && obj.parent.name === 'rack-support')) box.expandByObject(obj)
    })
    if (attachment) box.expandByScalar(0.065)
  }
  if (pins) {
    box.setFromObject(pins)
    // 聚焦中部十个销距，保留夹板和槽口上下的观察空间。
    box.min.z /= 4
    box.max.z /= 4
    box.expandByVector(new THREE.Vector3(0.07, 0.11, 0))
  }
  if (typeof instance.getFrameBox === 'function') instance.getFrameBox(box, detail)
  if (box.isEmpty()) return
  floor.position.y = current.value.moduleId === 'straight' || instance.setHoist ? Math.min(FLOOR_Y, box.min.y - 0.5) : FLOOR_Y
  grid.position.y = floor.position.y + 0.01
  const center = box.getCenter(new THREE.Vector3())
  const dir = attachment ? new THREE.Vector3(marker.side === 'right' ? -1 : 1, marker.kind === 'photoelectric' ? 1.45 : 0.32, 0.32).normalize()
    : current.value.id === 'track-flip' ? FLIP_VIEW_DIR
    : current.value.id === 'track-pin-rack' ? (pins ? RACK_DETAIL_DIR.clone() : RACK_VIEW_DIR)
    : current.value.id === 'track-servo-three-way' ? SERVO_VIEW_DIR
    : current.value.id === 'track-telescopic-transfer' ? TELESCOPIC_VIEW_DIR
    : current.value.id === 'rgv-suspended' ? SUSPENDED_VIEW_DIR
    : current.value.id === 'rgv-side-mounted' ? (detail === 'side-tool'
      ? new THREE.Vector3(1, 0.26, -0.72) : detail === 'side-mount'
        ? new THREE.Vector3(1, -0.15, -0.57) : new THREE.Vector3(0.46, 0.13, -1)).normalize()
    : current.value.id === 'rgv-pin-rack' ? new THREE.Vector3(1, 1.15, 0.39).normalize()
    : current.value.id === 'attachment-sensor' && !instance.root.getObjectByName('attachment-reference-rail') ? SENSOR_VIEW_DIR : DEFAULT_VIEW_DIR
  if (detail && instance.getViewSign?.() === -1) { dir.x *= -1; dir.z *= -1 }
  if (pins && detail === 'rack-lower') dir.y *= -1
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
  const up = new THREE.Vector3().crossVectors(dir, right).normalize()
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const tanH = tanV * camera.aspect
  let dist = 0
  const v = new THREE.Vector3()
  for (let i = 0; i < 8; i += 1) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center)
    const x = Math.abs(v.dot(right))
    const y = Math.abs(v.dot(up))
    const z = v.dot(dir)
    dist = Math.max(dist, z + x / tanH, z + y / tanV)
  }
  const margin = current.value.id === 'rgv-side-mounted' && !detail && camera.aspect >= 1 ? 0.96
    : current.value.id === 'track-pin-rack' && !pins && !attachment ? 1.1 : 1.08
  dist = Math.max(1, dist * margin)
  camera.position.copy(center).addScaledVector(dir, dist)
  camera.near = Math.max(0.02, dist / 200)
  camera.far = dist * 30 + 30
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  controls.minDistance = dist * 0.22
  controls.maxDistance = dist * 4.5
  controls.update()
  needsRender = true
}

function setShadows(obj) {
  if (!obj.isMesh) return
  const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material
  obj.castShadow = !(mat && mat.transparent)
  obj.receiveShadow = true
}

function rebuild(id) {
  if (!scene || disposed) return
  mountedLoads.length = 0
  if (instance) {
    scene.remove(instance.root)
    try { instance.dispose() } catch { /* 旧模型释放异常不阻断切换 */ }
    instance = null
    disposedCount += 1
  }
  error.value = ''
  try {
    const next = buildPart(id, id === 'rgv-suspended' ? {} : id === 'track-pin-rack' ? { markers: rackMarkers.value } : id === 'track-flip'
      ? { railLengthMm: trackLengthMm.value }
      : { params: lengthDefinition.value ? {
          length: trackLengthMm.value,
          ...(id === 'track-straight' ? { slopeDeg: slopeDeg.value } : {})
        } : {} })
    if (currentSymbol.value) next.root.rotation.y = variantRotationOffset(current.value.moduleId)
    next.root.traverse(setShadows)
    instance = next
    signRevision.value++
    if (next.setBodyMarks && markOwner === id) setBodyMarks(partMarks)
    // 小尺寸销排用长焦减轻透视变形，并缩小阴影范围以分辨相邻的销。
    const isRack = id === 'track-pin-rack' || id === 'rgv-pin-rack'
    if (id === 'track-pin-rack') updateSupports()
    rackFill.visible = isRack
    const isSideRgv = id === 'rgv-side-mounted'
    // 只给侧挂车的金属导轨和机加工面增加环境反射，复用至本页卸载。
    if (isSideRgv && !studio) {
      const pmrem = new THREE.PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      try { studio = pmrem.fromScene(room, 0.035) }
      finally { room.dispose(); pmrem.dispose() }
    }
    scene.environment = isSideRgv ? studio.texture : null
    scene.environmentIntensity = isSideRgv ? 0.75 : 1
    renderer.toneMappingExposure = isSideRgv ? 0.98 : 1.12
    camera.fov = isRack ? 16 : isSideRgv || id === 'track-telescopic-transfer' ? 22 : 38
    const span = isRack ? 1.8 : isSideRgv ? 3.8 : 11
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.bias = isRack ? -0.00004 : -0.0004
    floor.visible = grid.visible = !isRack && !isSideRgv
    // 只展示活动轨时，避免远处地面的投影看起来像额外的轨道。
    floor.receiveShadow = id !== 'track-servo-three-way' && id !== 'track-telescopic-transfer'
    scene.add(instance.root)
    instanceId = `${id}-${++builtCount}`
    frameInstance()
  } catch (e) {
    instance = null
    error.value = `模型创建失败：${e?.message || e}`
  }
  lastLiveAt = 0
  refreshLive()
  needsRender = true
}

function selectMountFace(i) {
  if (!instance?.selectFace || i === (status.value.selected ?? 0)) return
  instance.selectFace(i)
  refreshLive()
  if (sideView) frameInstance(followTool && !status.value.lift ? 'side-mount' : sideView)
}

function bindVehiclePayload(modelId, packet, definition, i) {
  if (disposed || instance?.id !== modelId || !instance.setPayloadPacket) throw Error('当前车模不可用')
  const mounted = instance.setPayloadPacket(packet, definition, i)
  if (mounted || !definition) signRevision.value++
  mountedLoads[i] = definition
  if (mounted) mounted.traverse(setShadows)
  if (followTool && i === status.value.selected && (mounted || !definition)) frameInstance(definition ? 'side-tool' : 'side-mount')
  if (!instance.locateFace && (mounted || status.value.payloadId && !definition)) frameInstance()
  refreshLive()
  needsRender = true
}

function changeHoist(values) {
  const travel = status.value.hoistSettings.travel
  instance.setHoist(values)
  refreshLive()
  if (status.value.hoistSettings.travel !== travel) frameInstance()
  needsRender = true
}

function revealSidePreview() {
  if (selectedId.value !== 'rgv-side-mounted' || !stageRef.value) return
  const top = stageRef.value.getBoundingClientRect().top
  const header = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0
  if (top < header) window.scrollBy({ top: top - header - 8, behavior: 'instant' })
}

function runAction(id, value) {
  if (!instance || disposed) return
  revealSidePreview()
  const result = instance.invoke(id, value)
  if (result?.accepted && result.view) frameInstance(result.view === 'full' ? '' : result.view)
  if (result?.accepted && (id === 'view-mount' || id === 'drive-view')) frameInstance()
  lastLiveAt = 0
  refreshLive()
  needsRender = true
}

function resetView() {
  revealSidePreview()
  frameInstance()
}

function toggleAutoRotate() {
  revealSidePreview()
  autoRotate.value = !autoRotate.value
  if (controls) {
    controls.autoRotate = autoRotate.value
    controls.autoRotateSpeed = 0.9
  }
  needsRender = true
}

// 全景标注随车投影。正对一块板时另一块被遮挡，隐藏重叠标注。
const faceTags = []
const projections = [new THREE.Vector3(), new THREE.Vector3()]
function updateFaceTags() {
  if (!instance?.locateFace) return
  const { clientWidth: width, clientHeight: height } = stageRef.value
  const points = projections.map((p,i) => instance.locateFace(i, p).project(camera))
  const dx = (points[0].x - points[1].x) * width / 2
  points.forEach((p,i) => {
    const tag = faceTags[i]
    if (!tag) return
    const side = Math.sign(dx) * (i ? -1 : 1)
    const x = (p.x + 1) * width / 2 + side * 68, y = (1 - p.y) * height / 2
    tag.hidden = !!sideView || Math.abs(dx) < 12 || Math.abs(p.z) > 1 || x < 28 || x > width-28 || y < 54 || y > height-36
    if (tag.hidden) return
    tag.style.left = x + 'px'
    tag.style.top = y + 'px'
    tag.classList.toggle('right', side > 0)
  })
}

function animate(now) {
  if (disposed) return
  raf = requestAnimationFrame(animate)
  const dt = lastTime ? Math.min(0.1, Math.max(0, (now - lastTime) / 1000)) : 0
  lastTime = now
  if (instance) {
    if (instance.isMoving() && dt > 0) {
      const before = followTool ? instance.getToolHeight() : 0
      instance.update(dt)
      if (followTool) {
        const offset = instance.getToolHeight() - before
        camera.position.y += offset
        controls.target.y += offset
      }
      needsRender = true
      if (now - lastLiveAt > 80 || !instance.isMoving()) {
        lastLiveAt = now
        refreshLive()
      }
    }
  }
  if (autoRotate.value && controls) {
    controls.update(dt)
    needsRender = true
  }
  if (needsRender && renderer && scene && camera) {
    renderer.render(scene, camera)
    updateFaceTags()
    needsRender = false
    frames += 1
  }
  signLayer.value?.update(camera)
}

/** 只读诊断探针（浏览器验收脚本读取画布像素与运行状态用，不参与业务）。 */
const probe = {
  info() {
    return {
      selectedId: selectedId.value,
      instanceId,
      frames,
      moving: instance ? instance.isMoving() : false,
      status: { ...status.value },
      actionIds: actionButtons.value.map((b) => b.id),
      disabledActions: actionButtons.value.filter((b) => b.disabled).map((b) => b.id),
      built: builtCount,
      disposedInstances: disposedCount,
      rafActive: raf !== 0 && !disposed,
      disposed,
      autoRotate: autoRotate.value,
      zoomToCursor: !!controls?.zoomToCursor,
      cameraPosition: camera ? camera.position.toArray() : null,
      cameraTarget: controls ? controls.target.toArray() : null,
      cameraDistance: camera && controls ? camera.position.distanceTo(controls.target) : null,
      canvasAttached: !!canvasRef.value && canvasRef.value.isConnected,
      canvasSize: renderer ? [renderer.domElement.width, renderer.domElement.height] : null,
      error: error.value,
      flip: instance && typeof instance.debug === 'function' ? instance.debug() : null
    }
  },
  sample() {
    if (!renderer || !scene || !camera) return null
    renderer.render(scene, camera)
    const gl = renderer.getContext()
    const w = gl.drawingBufferWidth
    const h = gl.drawingBufferHeight
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    let sum = 0
    let sumSq = 0
    let lit = 0
    const n = w * h
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i]
      const g = px[i + 1]
      const b = px[i + 2]
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      sum += lum
      sumSq += lum * lum
      if (Math.abs(r - 10) + Math.abs(g - 17) + Math.abs(b - 27) > 24) lit += 1
    }
    const mean = sum / n
    return {
      width: w,
      height: h,
      mean: +mean.toFixed(2),
      stddev: +Math.sqrt(Math.max(0, sumSq / n - mean * mean)).toFixed(2),
      nonBackgroundRatio: +(lit / n).toFixed(4)
    }
  }
}

watch(selectedId, (id) => {
  showRackSupport.value = false
  rackEditing.value = false
  rackMessage.value = ''
  trackLengthMm.value = defaultTrackLength(id)
  slopeDeg.value = slopeSpec.default
  lengthInput.value = String(trackLengthMm.value)
  rebuild(id)
})

onMounted(() => {
  initScene()
  resizeObserver = new ResizeObserver(() => resizeScene())
  resizeObserver.observe(stageRef.value)
  resizeScene()
  rebuild(selectedId.value)
  window.__partsLibraryApp = probe
  raf = requestAnimationFrame(animate)
})

onBeforeUnmount(() => {
  disposed = true
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  if (instance) {
    if (scene) scene.remove(instance.root)
    try { instance.dispose() } catch { /* 卸载时忽略释放异常 */ }
    instance = null
    disposedCount += 1
  }
  if (controls) {
    controls.removeEventListener('change', onControlsChange)
    controls.dispose()
    controls = null
  }
  for (const obj of [floor, grid]) {
    if (!obj || !scene) continue
    scene.remove(obj)
    obj.geometry?.dispose?.()
    if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.())
    else obj.material?.dispose?.()
  }
  floor = null
  studio?.dispose()
  studio = null
  key = null
  rackFill = null
  grid = null
  if (scene) scene.clear()
  if (renderer) {
    renderer.dispose()
    renderer.forceContextLoss?.()
    renderer = null
  }
  scene = null
  camera = null
  if (window.__partsLibraryApp === probe) delete window.__partsLibraryApp
})
</script>

<template>
  <div class="parts-page">
    <header class="parts-head">
      <div class="parts-head-text">
        <h1 class="parts-title">部件库</h1>
        <p class="parts-sub">纯前端模型演示，不连接设备、不下发指令；小车、载荷、轨道与安装附件均复用既有工厂，可拖拽旋转、滚轮缩放查看细节。</p>
      </div>
      <span class="parts-tally">{{ choices.length }} 类部件 · 轨道 {{ trackTotal }} 种</span>
    </header>

    <div class="parts-toolbar">
      <div class="parts-tabs" role="group" aria-label="按类别筛选模型">
        <button
          v-for="cat in categories"
          :key="cat.id"
          type="button"
          class="parts-tab"
          :class="{ active: category === cat.id }"
          :aria-pressed="category === cat.id"
          :data-category="cat.id"
          @click="setCategory(cat.id)"
        >
          {{ cat.label }}<span class="parts-tab-count">{{ cat.count }}</span>
        </button>
      </div>
      <p class="parts-hint">点选下方模型卡片，右侧舞台即重建为该模型</p>
    </div>

    <div class="parts-body">
      <aside class="parts-list" aria-label="模型列表">
        <button
          v-for="part in filteredParts"
          :key="part.id"
          type="button"
          class="part-card"
          :class="{ selected: part === currentCard }"
          :aria-pressed="part === currentCard"
          :data-part-family="part.familyId"
          :data-part-id="part.id"
          @click="part !== currentCard && selectPart(part.id)"
        >
          <span class="part-card-top">
            <span class="part-name">{{ part.name }}</span>
            <span class="part-badge" :class="`badge-${part.badge}`">{{ PART_BADGES[part.badge] }}</span>
          </span>
          <span class="part-tagline">{{ part.tagline }}</span>
          <span class="part-meta">{{ categoryLabel(part.category) }}</span>
        </button>
      </aside>

      <section class="parts-main" aria-label="模型舞台">
        <div ref="stageRef" class="parts-stage">
          <SceneSigns v-if="signDevices.length" ref="signLayer" :key="selectedId" :scene-id="'part.'+selectedId" scope="部件库 · 单件预览"
            :targets="signDevices" :resolve="resolveSign" :dock="selectedId === 'rgv-side-mounted' ? signDock : null" auto-pick :cars="markKinds[selectedId] ? markCars : []" @marks="setBodyMarks" />
          <canvas ref="canvasRef" class="parts-canvas" aria-label="3D 模型展示画布"></canvas>
          <button v-for="(face,i) in status.faces" :key="face.plateId" :ref="el => faceTags[i] = el"
            class="face-tag" data-sign-obstacle type="button" :aria-label="'选择' + face.label" :aria-pressed="status.selected === i"
            @click="selectMountFace(i)">{{ face.plateId === 'side-a' ? 'A' : 'B' }}</button>
          <div class="parts-stage-top">
            <span class="parts-stage-name" data-sign-obstacle>{{ current.name }}</span>
            <span v-if="status.payloadId" class="stage-badge stage-action" data-sign-obstacle>{{ status.text }}</span>
            <span v-else class="stage-badge" data-sign-obstacle :class="`stage-${current.badge}`">{{ current.id === 'track-telescopic-transfer' ? status.text : PART_BADGES[current.badge] }}</span>
            <div v-if="status.lift" class="lift-readout" data-sign-obstacle>
              <b>{{ status.selected ? 'B' : 'A' }} 侧 · {{ Math.round(status.lift.height) }} / 1000 mm</b>
              <span v-for="(travel, i) in status.lift.stages" :key="i">{{ ['外', '中', '内'][i] }} {{ Math.round(travel) }}</span>
              <span>左 {{ Math.round(status.lift.left) }}　右 {{ Math.round(status.lift.right) }}</span>
            </div>
          </div>
          <div v-if="error" class="parts-error" role="alert">{{ error }}</div>
          <div class="parts-stage-hint" data-sign-obstacle>拖拽旋转 · 滚轮缩放 · 右键平移</div>
        </div>

        <div class="parts-controls" :class="{ 'side-controls': selectedId === 'rgv-side-mounted' }">
          <TrackVariantPicker v-if="currentSymbol" scope="preview" :family="currentSymbol.family"
            :current="currentSymbol.variant.key" @choose="previewVariant" />
          <VehicleMountPanel v-if="current.category === 'vehicle'" :key="selectedId" :vehicle="current"
            :selected="status.selected" :faces="status.faces" :mount="bindVehiclePayload" @select="selectMountFace" />
          <HoistControls v-if="status.hoistSettings" :settings="status.hoistSettings" :moving="status.live" @change="changeHoist" />
          <div v-if="lengthEditable" class="parts-actions parts-length-control" aria-label="轨道长度设置">
            <label for="parts-track-length">{{ lengthLabel }} (mm)</label>
            <input
              id="parts-track-length"
              data-testid="track-length"
              type="number"
              :min="lengthMin"
              :max="Number.isFinite(lengthMax) ? lengthMax : undefined"
              step="any"
              v-model="lengthInput"
              @change="setTrackLength($event.target.value)"
            >
            <small class="parts-length-range">允许范围：{{ lengthMin }}–{{ Number.isFinite(lengthMax) ? lengthMax : '不限' }} mm</small>
          </div>
          <div v-if="current.moduleId === 'straight'" class="parts-actions parts-length-control">
            <label for="parts-slope">坡度 (°)</label>
            <input id="parts-slope" type="number" data-testid="track-slope" :min="slopeSpec.min" :max="slopeSpec.max"
              :step="slopeSpec.step" :value="slopeDeg" @change="setSlope($event.target)" />
          </div>
          <div ref="signDock" class="sign-dock"></div>
          <div v-if="actionButtons.length" class="parts-actions model-actions" aria-label="模型动作">
            <template v-for="btn in actionButtons" :key="btn.id">
              <label v-if="btn.options" class="parts-choice">
                {{ btn.label }}
                <select class="parts-btn" :data-action="btn.id" :disabled="btn.disabled" :value="btn.value" @change="runAction(btn.id, $event.target.value)">
                  <option v-for="opt in btn.options" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <button
                v-else
                type="button"
                class="parts-btn"
                :class="[`tone-${btn.tone || 'default'}`, { 'is-disabled': btn.disabled }]"
                :disabled="btn.disabled"
                :data-action="btn.id"
                @click="runAction(btn.id)"
              >
                {{ btn.label }}
              </button>
            </template>
          </div>
          <div class="parts-actions parts-view-actions" aria-label="视角控制">
            <template v-if="selectedId === 'track-pin-rack'">
              <button type="button" class="parts-btn tone-default" data-action="rack-install" :disabled="!!error || rackEditing" @click="rackEditing = true; rackMessage = ''">安装属性</button>
              <button v-if="rackHasSensor" type="button" class="parts-btn tone-default" data-action="rack-support" :aria-pressed="showRackSupport" @click="toggleSupports">{{ showRackSupport ? '隐藏横梁' : '显示横梁' }}</button>
              <button type="button" class="parts-btn tone-default" data-action="rack-upper" @click="frameInstance('rack-upper')">上排近景</button>
              <button type="button" class="parts-btn tone-default" data-action="rack-lower" @click="frameInstance('rack-lower')">下排近景</button>
            </template>
            <button type="button" class="parts-btn tone-default" data-action="reset-view" @click="resetView">重置视角</button>
            <button
              type="button"
              class="parts-btn tone-default"
              :class="{ 'is-on': autoRotate }"
              :aria-pressed="autoRotate"
              data-action="auto-rotate"
              @click="toggleAutoRotate"
            >
              {{ autoRotate ? '停止自动旋转' : '自动旋转视角' }}
            </button>
          </div>
        </div>

        <RackInstallation v-if="rackEditing && selectedId === 'track-pin-rack'" :markers="rackMarkers"
          @preview="previewRack" @focus="frameInstance('', $event)" @save="closeRack" @cancel="closeRack()" />
        <span v-if="rackMessage" role="status" class="parts-status-detail">{{ rackMessage }}</span>
        <div class="parts-info">
          <div class="parts-info-head">
            <div class="parts-info-title-wrap">
              <h2 class="parts-info-title">{{ current.name }}</h2>
              <p class="parts-info-sub">{{ categoryLabel(current.category) }} · {{ current.tagline }}</p>
            </div>
            <span class="parts-status" :class="{ live: status.live }" role="status" aria-live="polite">{{ status.text }}</span>
          </div>
          <p class="parts-desc">{{ current.description }}</p>
          <details class="parts-motion">
            <summary>运行属性 · {{ motionCount }} 项</summary>
            <div class="motion-groups">
              <section v-for="group in motionGroups" :key="group.id" :data-motion-group="group.id" :aria-label="group.title || '运行属性'">
                <h3 v-if="group.title">{{ group.title }}<span>{{ group.fields.length }} 项</span></h3>
                <div v-for="load in group.loads || [group]" :key="load.id" class="motion-load">
                  <div v-if="load.name" class="motion-name">{{ load.name }}</div>
                  <div v-for="f in load.fields" :key="f.key" class="motion-row" :data-motion-field="f.key">
                    <b>{{ f.label }}</b><span>{{ driverNames[f.driver] }} {{ f.unit }}</span>
                  </div>
                  <div v-if="!load.fields.length" class="motion-empty">“{{ materialField.label }}”由负载反馈，当前无读数。</div>
                </div>
              </section>
            </div>
            <small>单件预览不连接设备。可建图部件在地图编辑中按实例绑定。</small>
          </details>
          <p v-if="status.detail" class="parts-status-detail">{{ status.detail }}</p>
          <p v-if="status.warning" class="parts-warning" role="alert">{{ status.warning }}</p>
          <ul class="parts-specs">
            <li v-for="spec in current.specs" :key="spec">{{ spec }}</li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.parts-motion { padding: 9px 12px; border-radius: 7px; background: var(--soft, #78889914); font-size: 13px; line-height: 1.85 }
.parts-motion summary { cursor: pointer; font-weight: 600 }
.motion-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 10px; margin: 7px 0 }
.motion-groups section { min-width: 0; padding: 9px 13px; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; overflow-wrap: anywhere }
.motion-groups h3, .motion-row { display: flex; align-items: baseline; justify-content: space-between; gap: 2px 12px; flex-wrap: wrap }
.motion-groups h3 { margin: 0 0 5px; padding-bottom: 5px; font-size: 14px; border-bottom: 1px solid var(--line) }
.motion-groups span, .motion-empty, .parts-motion small { color: var(--muted); font-weight: 400; font-size: 12px }
.motion-row b { font-weight: 500 }
.motion-name { font-weight: 600; color: var(--text-2) }
.motion-load + .motion-load { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--line) }
.parts-page {
  max-width: 1480px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--text);
}

.parts-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.parts-head-text { min-width: 0; }
.parts-title {
  margin: 0;
  font-family: var(--font-display, var(--font-sans));
  font-size: 23px;
  font-weight: 650;
  letter-spacing: 0.2px;
  line-height: 1.25;
  color: var(--text);
}
.parts-sub {
  margin: 5px 0 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--muted);
  max-width: 78ch;
}
.parts-tally {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 5px 11px;
  white-space: nowrap;
}

.parts-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  flex-wrap: wrap;
}
.parts-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 3px;
  border-radius: 11px;
  background: var(--bg-subtle, var(--surface-2));
  border: 1px solid var(--line);
}
.parts-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 13px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.parts-tab:hover { background: var(--bg-hover); color: var(--text); }
.parts-tab.active {
  background: var(--surface);
  color: var(--accent-text);
  border-color: var(--accent-border);
  box-shadow: var(--shadow-sm);
}
.parts-tab-count {
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.parts-tab.active .parts-tab-count { color: var(--accent-text); }
.parts-hint {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}

.parts-body {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.parts-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: clamp(420px, calc(100vh - 330px), 640px);
  overflow-y: auto;
  padding: 2px 4px 2px 2px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}
.parts-list::-webkit-scrollbar { width: 8px; }
.parts-list::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 8px; }

.part-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  width: 100%;
  flex: none;
  text-align: left;
  padding: 10px 12px 9px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.part-card:hover { border-color: var(--line-strong); background: var(--bg-hover); }
.part-card.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: inset 3px 0 0 var(--accent), var(--shadow-sm);
}
.part-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.part-name {
  font-size: 14px;
  font-weight: 650;
  line-height: 1.4;
  color: var(--text);
  min-width: 0;
}
.part-card.selected .part-name { color: var(--accent-text); }
.part-badge {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-subtle, var(--surface-2));
  color: var(--muted);
  white-space: nowrap;
}
.part-badge.badge-action {
  color: var(--accent-text);
  background: var(--accent-soft);
  border-color: var(--accent-border);
}
.part-badge.badge-flip {
  color: var(--warn-text, #b54708);
  background: var(--warn-soft, #fffaeb);
  border-color: var(--warn-border, #fedf89);
}
.part-tagline {
  font-size: 12px;
  line-height: 1.5;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.part-card.selected .part-tagline { color: var(--text-2); }
.part-meta {
  font-size: 11px;
  line-height: 1.4;
  color: var(--muted);
  letter-spacing: 0.3px;
}

.parts-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.parts-stage {
  position: relative;
  height: clamp(400px, 47vh, 580px);
  min-height: 300px;
  border-radius: 15px;
  overflow: hidden;
  background: #0a111b;
  border: 1px solid rgba(148, 163, 184, 0.16);
  box-shadow: var(--shadow-md, 0 6px 18px rgba(16, 24, 40, 0.1));
}
.parts-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  outline: none;
  touch-action: none;
  cursor: grab;
}
.parts-canvas:active { cursor: grabbing; }

.parts-stage-top {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  pointer-events: none;
}
.parts-stage-name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
  color: #f2f6fc;
  background: rgba(10, 17, 27, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 8px;
  padding: 4px 10px;
  backdrop-filter: blur(4px);
}
.stage-badge {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(148, 163, 184, 0.16);
  color: #d5deea;
  white-space: nowrap;
}
.stage-badge.stage-action {
  border-color: rgba(56, 189, 248, 0.4);
  background: rgba(56, 189, 248, 0.16);
  color: #c7e9fb;
}
.stage-badge.stage-flip {
  border-color: rgba(245, 158, 11, 0.42);
  background: rgba(245, 158, 11, 0.16);
  color: #fde7b0;
}
.parts-stage-hint {
  position: absolute;
  left: 12px;
  bottom: 10px;
  font-size: 11px;
  line-height: 1.5;
  color: rgba(214, 224, 238, 0.72);
  background: rgba(10, 17, 27, 0.6);
  border-radius: 7px;
  padding: 2px 8px;
  pointer-events: none;
}
.parts-error {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 20px;
  text-align: center;
  color: #fecaca;
  font-size: 13px;
  background: rgba(10, 17, 27, 0.82);
}

.parts-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
}
.parts-controls .track-variants { width:min(100%, 220px); }
.parts-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}
.parts-length-control { align-items: center; color: var(--text-2); font-size: 13px; font-weight: 600; }
.parts-length-range { color: var(--muted); font-size: 11px; font-weight: 500; white-space: nowrap; }
.parts-length-control input { width: 112px; min-height: 34px; padding: 6px 9px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); color: var(--text); font: inherit; }
.parts-view-actions { margin-left: auto; }
.lift-readout {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px 8px;
  margin-left: auto;
  padding: 9px 12px;
  border: 1px solid #ffffff24;
  border-radius: 9px;
  background: #101c2cdb;
  color: #b6cadd;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.lift-readout b, .lift-readout span:last-child { grid-column: 1 / -1; color: #e6f4ff; }
.lift-readout b { font-size: 14px; color: #78ccff; }
@media (max-width: 760px) {
  .lift-readout { padding: 4px 7px; display: block; }
  .lift-readout span { display: none; }
  .lift-readout b { font-size: 11px; }
}
.face-tag { position: absolute; transform: translate(-50%, -50%); width: 26px; height: 26px; padding: 0; border-radius: 50%; background: #17293e; color: #cfe2fa; border: 1px solid #7294b5; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.face-tag[aria-pressed=true], .face-tag:hover { background: #2459d9; border-color: #8ec5ff; color: white; }
.face-tag::after { content: ''; position: absolute; width: 46px; left: 100%; top: 50%; border-top: 1px solid #91bdf2; pointer-events: none; }
.face-tag.right::after { left: auto; right: 100%; }
.side-controls .parts-view-actions { margin-left: 0; }
.side-controls .model-actions { order: -2; flex-basis: 100%; }
.sign-dock { order: -1; flex: 1 0 100%; display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.sign-dock:empty { display: none; }
@media (min-width: 901px) and (max-height: 830px) {
  .parts-main:has(.side-controls) .parts-stage { height: clamp(310px, calc(100dvh - 360px), 400px); }
}
.side-controls .parts-btn { font-size: 13px; padding: 7px 11px; }
.parts-choice { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--text-2); }
.parts-choice select.parts-btn { appearance: auto; padding: 5px 8px; }

.parts-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 7px 13px;
  border-radius: 9px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--text-2);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.parts-btn:hover:not(:disabled) {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.parts-btn.tone-primary {
  border-color: var(--accent-solid, var(--accent));
  background: var(--accent-solid, var(--accent));
  color: #ffffff;
}
.parts-btn.tone-primary:hover:not(:disabled) {
  border-color: var(--accent-hover, var(--accent));
  background: var(--accent-hover, var(--accent));
  color: #ffffff;
}
.parts-btn.tone-active,
.parts-btn.is-on {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.parts-btn:disabled,
.parts-btn.is-disabled {
  opacity: 0.46;
  cursor: not-allowed;
  box-shadow: none;
}
.parts-btn:focus-visible,
.parts-tab:focus-visible,
.part-card:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 2px;
}

.parts-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 13px 16px 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  min-width: 0;
}
.parts-info-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 14px;
  flex-wrap: wrap;
}
.parts-info-title-wrap { min-width: 0; }
.parts-info-title {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  line-height: 1.4;
  color: var(--text);
}
.parts-info-sub {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--muted);
}
.parts-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  max-width: 100%;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-subtle, var(--surface-2));
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.parts-status::before {
  content: '';
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--muted);
}
.parts-status.live {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.parts-status.live::before { background: var(--accent); }
.parts-desc {
  margin: 2px 0 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--text-2);
}
.parts-status-detail {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.parts-warning {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--warn-border, #fedf89);
  background: var(--warn-soft, #fffaeb);
  color: var(--warn-text, #b54708);
}
.parts-specs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}
.parts-specs li {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-2);
  padding: 3px 9px;
  border-radius: 7px;
  background: var(--bg-subtle, var(--surface-2));
  border: 1px solid var(--line-2, var(--line));
}

@media (max-width: 1100px) {
  .parts-body { grid-template-columns: 260px minmax(0, 1fr); }
}

/* 窄屏：上下堆叠，模型卡片横向滑动，舞台保持稳定高度 */
@media (max-width: 900px) {
  .parts-body {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
  .parts-list {
    flex-direction: row;
    max-height: none;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 2px 2px 8px;
    gap: 8px;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
  }
  .part-card {
    flex: 0 0 200px;
    width: 200px;
    scroll-snap-align: start;
    box-shadow: none;
  }
  .part-tagline { white-space: normal; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; }
  .parts-stage { height: clamp(330px, 46vh, 470px); min-height: 300px; }
  .parts-hint { display: none; }
  .parts-view-actions { margin-left: 0; }
}

@media (max-width: 640px) {
  .parts-title { font-size: 20px; }
  .parts-tabs { width: 100%; flex-wrap: wrap; }
  .parts-tab { flex: 1 1 0; justify-content: center; padding: 6px 6px; }
  .parts-tally { display: none; }
  .parts-stage { height: clamp(300px, 44vh, 420px); }
  .parts-btn { min-height: 36px; }
}

@media (max-width: 359px) {
  .parts-tabs { gap: 2px; }
  .parts-tab { flex-basis: auto; gap: 3px; padding-inline: 2px; }
}
</style>
