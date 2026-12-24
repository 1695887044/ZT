<template>
  <div class="base3d" data-bind-3d :data-instance-ids="renderedIds" :style="{ height: height + 'px' }" :data-preview-modules="renderedCount"
    :data-highlight-instance="target?.instanceId || ''" :data-highlight-path="target?.pathId || ''"
    :data-highlight-offset="target?.offset ?? ''" :data-3d-start-instance="startPoint?.instanceId || ''"
    :data-3d-start-path="startPoint?.pathId || ''" :data-3d-start-offset="startPoint?.offset ?? ''" :data-scene-ready="ready ? '1' : '0'">
    <div ref="host" class="base3d-canvas"></div>
    <div v-if="targetTag.show" class="base3d-tag row-tag" :style="{ left: targetTag.x + 'px', top: targetTag.y + 'px', display: targetTag.offscreen ? 'none' : 'block' }">{{ targetTag.text }}</div>
    <div v-if="startTag.show" class="base3d-tag start-tag" :style="{ left: startTag.x + 'px', top: startTag.y + 'px', display: startTag.offscreen ? 'none' : 'block' }">{{ startTag.text }}</div>
    <div class="base3d-tools">
      <button type="button" class="btn small" data-3d-fit @click="fitAll">全局适配</button>
      <button type="button" class="btn small" data-3d-focus :disabled="!target?.instanceId" @click="focusTarget">定位当前行</button>
      <button type="button" class="btn small" data-3d-focus-start :disabled="!startPoint?.instanceId" @click="focusStart">定位起点</button>
      <button type="button" class="btn small" :class="{ primary: topMode }" data-3d-top @click="toggleTop">{{ topMode ? '恢复立体视角' : '俯视' }}</button>
    </div>
    <div class="base3d-legend">
      <span><i class="flag"></i>起点旗</span><span><i class="dot target"></i>当前行卡位</span><span><i class="line"></i>当前行轨道</span>
      <span>当前线路 {{ renderedCount }} 件轨道 · 点轨道设起点 · 左键旋转 / 右键平移 / 滚轮缩放</span>
    </div>
    <p v-if="failed" class="base3d-error" role="alert">当前环境无法初始化 3D WebGL，表格绑定不受影响。</p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  createTrackInstance, getModule, localToWorld, MAP_MARKER_KINDS, mapMarkerPaths, resolveParams, worldToLocalPoint
} from '../components/track-models/trackRegistry.js'
import {
  attachmentPaths, createMapAttachment, mountTrackAttachment, pathSegments, physicalRailPaths, sampleAttachment
} from '../components/track-models/trackAttachmentPlacement.js'
import { MM } from '../components/track-models/railProfile.js'

const props = defineProps({
  items: { type: Array, default: () => [] },
  target: { type: Object, default: null },
  startPoint: { type: Object, default: null },
  height: { type: Number, default: 245 }
})
const emit = defineEmits(['place'])
const host = ref(null), ready = ref(false), failed = ref(false), renderedCount = ref(0), renderedIds = ref(''), topMode = ref(false)
let renderer, scene, camera, controls, pmrem, envTexture, mapGroup, highlightGroup, startGroup, grid
let raf = 0, resizeObserver, downPoint = null, lastBox = new THREE.Box3(), fittedOnce = false
let targetBeacon = new THREE.Vector3(), startBeacon = new THREE.Vector3(), targetTop = new THREE.Vector3(), startTop = new THREE.Vector3()
const targetTag = reactive({ show: false, x: 0, y: 0, text: '' }), startTag = reactive({ show: false, x: 0, y: 0, text: '' })
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()

function disposeTree(root) {
  if (!root) return
  const geometries = new Set(), materials = new Set(), textures = new Set()
  root.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry)
    for (const m of [obj.material ?? []].flat()) {
      if (!m) continue
      if (m.map) textures.add(m.map)
      materials.add(m)
    }
  })
  root.removeFromParent()
  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
  for (const t of textures) t.dispose()
}

function clearSceneGroup(group) {
  while (group && group.children.length) disposeTree(group.children[group.children.length - 1])
}

function worldPoint(p, yExtra = 0) {
  return new THREE.Vector3(p.x * MM, (p.y || 0) * MM + yExtra, p.z * MM)
}

function physicalPathFor(item, pathId) {
  const def = getModule(item.moduleId, item.plateId)
  const params = resolveParams(def, item.params)
  return physicalRailPaths(def, params).find(p => p.id === pathId)
}

function markerBeaconPoint(item, pathId, offset) {
  const railPath = physicalPathFor(item, pathId)
  if (!railPath) return null
  const geom = pathSegments(railPath)
  const clamped = Math.max(0, Math.min(geom.length, Number(offset) || 0))
  const local = sampleAttachment(geom, clamped)
  return local ? worldPoint(localToWorld(item, local), 95 * MM) : null
}

function rebuildMap() {
  if (!mapGroup) return
  clearSceneGroup(mapGroup)
  let count = 0
  const ids = []
  for (const item of props.items || []) {
    if (!getModule(item.moduleId, item.plateId)) continue
    const runtime = createTrackInstance(item)
    runtime.setProgress?.(item.moduleId === 'translation' ? 1 : 0)
    if (runtime.flowParts?.flowMat) runtime.flowParts.flowMat.opacity = 0.35
    buildAttachments(runtime, item)
    runtime.group.userData.instanceId = item.id
    mapGroup.add(runtime.group)
    count++; ids.push(item.id)
  }
  renderedCount.value = count
  renderedIds.value = ids.join(',')
  lastBox.setFromObject(mapGroup)
  if (grid) { disposeTree(grid); grid = null }
  if (!lastBox.isEmpty()) {
    const size = lastBox.getSize(new THREE.Vector3()), center = lastBox.getCenter(new THREE.Vector3())
    const span = Math.max(size.x, size.z, 8) * 1.6
    grid = new THREE.GridHelper(span, 24, 0x94a3b8, 0xd7dee8)
    grid.position.set(center.x, lastBox.min.y - 0.03, center.z)
    grid.material.transparent = true; grid.material.opacity = 0.55
    scene.add(grid)
  }
  updateHighlight()
  updateStartMarker()
  if (!fittedOnce) { fitAll(); fittedOnce = true }
}

function buildAttachments(runtime, item) {
  if (!item.markers) return
  const paths = attachmentPaths(runtime)
  for (const kind of MAP_MARKER_KINDS) {
    for (const marker of item.markers[kind] || []) {
      const path = paths.get(marker.pathId)
      const point = path && sampleAttachment(path, marker.offset)
      if (!point) continue
      const group = createMapAttachment(kind, marker, runtime.def.railPlate)
      mountTrackAttachment(runtime, group, marker, point)
    }
  }
}

function updateHighlight() {
  if (!highlightGroup) return
  clearSceneGroup(highlightGroup)
  const t = props.target
  if (!t?.instanceId || !t?.pathId) { targetTag.show = false; return }
  const item = (props.items || []).find(i => i.id === t.instanceId)
  if (!item) return
  const railPath = physicalPathFor(item, t.pathId)
  if (!railPath) return
  const geom = pathSegments(railPath)
  const offset = Number.isFinite(Number(t.offset)) ? Math.max(0, Math.min(geom.length, Number(t.offset))) : geom.length / 2
  const points = railPath.points.map(p => worldPoint(localToWorld(item, p), 30 * MM))
  if (points.length >= 2) {
    const curve = new THREE.CurvePath()
    for (let i = 0; i < points.length - 1; i++) curve.add(new THREE.LineCurve3(points[i], points[i + 1]))
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(24, points.length * 4), 11 * MM, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.82, depthWrite: false })
    )
    tube.renderOrder = 5
    highlightGroup.add(tube)
  }
  const beacon = markerBeaconPoint(item, t.pathId, offset)
  if (!beacon) return
  targetBeacon = beacon
  const core = new THREE.Mesh(new THREE.SphereGeometry(26 * MM, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false }))
  core.position.copy(beacon); core.renderOrder = 12
  const halo = new THREE.Mesh(new THREE.SphereGeometry(48 * MM, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffa94d, transparent: true, opacity: 0.35, depthWrite: false }))
  halo.position.copy(beacon); halo.renderOrder = 11
  const ring = new THREE.Mesh(new THREE.TorusGeometry(55 * MM, 7 * MM, 10, 36), new THREE.MeshBasicMaterial({ color: 0xea580c, depthTest: false }))
  ring.rotation.x = Math.PI / 2; ring.position.copy(beacon).setY(beacon.y - 40 * MM); ring.renderOrder = 12
  highlightGroup.add(core, halo, ring)
  targetTop.copy(beacon).add(new THREE.Vector3(0, 0.35, 0))
  targetTag.text = `${t.label || '当前行'} · ${Math.round(offset)}mm`
  targetTag.show = true
}

function updateStartMarker() {
  if (!startGroup) return
  clearSceneGroup(startGroup)
  const s = props.startPoint
  if (!s?.instanceId || !s?.pathId) { startTag.show = false; return }
  const item = (props.items || []).find(i => i.id === s.instanceId)
  if (!item) return
  const pos = markerBeaconPoint(item, s.pathId, s.offset)
  if (!pos) return
  startBeacon = pos
  const baseY = pos.y - 95 * MM
  const poleH = 220 * MM
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(6 * MM, 6 * MM, poleH, 10), new THREE.MeshBasicMaterial({ color: 0x15803d, depthTest: false }))
  pole.position.set(pos.x, baseY + poleH / 2, pos.z); pole.renderOrder = 12
  const flag = new THREE.Mesh(new THREE.ConeGeometry(32 * MM, 75 * MM, 4), new THREE.MeshBasicMaterial({ color: 0x22c55e, depthTest: false }))
  flag.rotation.z = -Math.PI / 2; flag.position.set(pos.x + 35 * MM, baseY + poleH - 25 * MM, pos.z); flag.renderOrder = 12
  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(52 * MM, 9 * MM, 10, 36), new THREE.MeshBasicMaterial({ color: 0x16a34a, depthTest: false }))
  baseRing.rotation.x = Math.PI / 2; baseRing.position.set(pos.x, baseY + 20 * MM, pos.z); baseRing.renderOrder = 12
  startGroup.add(pole, flag, baseRing)
  startTop.set(pos.x, baseY + poleH + 25 * MM, pos.z)
  startTag.text = `起点 ${s.offset}mm`
  startTag.show = true
}

function projectOnSegments(geom, point) {
  let best = null
  for (const seg of geom.segments) {
    const dx = seg.b.x - seg.a.x, dy = (seg.b.y || 0) - (seg.a.y || 0), dz = seg.b.z - seg.a.z
    const len2 = dx * dx + dy * dy + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((point.x - seg.a.x) * dx + ((point.y || 0) - (seg.a.y || 0)) * dy + (point.z - seg.a.z) * dz) / len2))
    const qx = seg.a.x + t * dx, qy = (seg.a.y || 0) + t * dy, qz = seg.a.z + t * dz
    const distance = Math.hypot(point.x - qx, (point.y || 0) - qy, point.z - qz)
    const offset = seg.start + t * seg.length
    if (!best || distance < best.distance) best = { offset, distance }
  }
  return best
}

function onPointerUp(event) {
  if (!downPoint || !camera || !mapGroup || event.button !== 0) return
  const moved = Math.hypot(event.clientX - downPoint.x, event.clientY - downPoint.y)
  downPoint = null
  if (moved > 6 || !host.value) return
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  raycaster.setFromCamera(pointer, camera)
  const hit = raycaster.intersectObjects(mapGroup.children, true)[0]
  if (!hit) return
  let node = hit.object
  while (node && !node.userData.instanceId) node = node.parent
  const item = props.items.find(i => i.id === node?.userData.instanceId)
  if (!item) return
  const local = worldToLocalPoint(item, { x: hit.point.x / MM, y: hit.point.y / MM, z: hit.point.z / MM })
  let best = null
  for (const meta of mapMarkerPaths(item)) {
    const path = physicalPathFor(item, meta.id)
    if (!path) continue
    const p = projectOnSegments(pathSegments(path), local)
    if (p && (!best || p.distance < best.distance - 2 || (Math.abs(p.distance - best.distance) <= 2 && meta.id === props.target?.pathId))) {
      best = { pathId: meta.id, ...p }
    }
  }
  if (!best) return
  emit('place', { instanceId: item.id, pathId: best.pathId, offset: Math.round(best.offset) })
}

function applyCamera(center, radius, direction, targetPoint = center) {
  const dir = direction.clone().normalize()
  const dist = Math.max(radius * 2.25, 2.2)
  controls.target.copy(targetPoint)
  camera.position.copy(targetPoint).addScaledVector(dir, dist)
  camera.near = Math.max(0.02, radius / 300); camera.far = Math.max(200, radius * 40)
  camera.updateProjectionMatrix()
  controls.update()
}

const _sphere = new THREE.Sphere()
function fitAll() {
  if (!camera || lastBox.isEmpty()) return
  topMode.value = false
  lastBox.getBoundingSphere(_sphere)
  applyCamera(_sphere.center, _sphere.radius, new THREE.Vector3(1, 0.88, 1.2))
}
function focusTarget() {
  if (!camera || !props.target?.instanceId) return
  topMode.value = false
  applyCamera(targetBeacon, 1.5, new THREE.Vector3(1, 1.05, 1.4), targetBeacon)
}
function focusStart() {
  if (!camera || !props.startPoint?.instanceId) return
  topMode.value = false
  applyCamera(startBeacon, 1.5, new THREE.Vector3(1, 1.05, 1.4), startBeacon)
}
function toggleTop() {
  if (!camera || lastBox.isEmpty()) return
  if (topMode.value) { fitAll(); return }
  topMode.value = true
  lastBox.getBoundingSphere(_sphere)
  applyCamera(_sphere.center, _sphere.radius, new THREE.Vector3(0, 1, 0.001))
}
const _proj = new THREE.Vector3()
function placeTag(pos, tag) {
  if (!tag.show || !host.value) return
  const w = host.value.clientWidth, h = host.value.clientHeight
  _proj.copy(pos).project(camera)
  const x = Math.round((_proj.x * 0.5 + 0.5) * w), y = Math.round((-_proj.y * 0.5 + 0.5) * h)
  tag.x = x; tag.y = y
  tag.offscreen = !(_proj.z > -1 && _proj.z < 1 && x >= 12 && x <= w - 12 && y >= 24 && y <= h - 12)
}
function syncTags() {
  placeTag(targetTop, targetTag)
  placeTag(startTop, startTag)
}

function resize() {
  if (!renderer || !host.value) return
  const w = host.value.clientWidth, h = host.value.clientHeight
  if (!w || !h) return
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}

onMounted(() => {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    host.value.appendChild(renderer.domElement)
    scene = new THREE.Scene()
    pmrem = new THREE.PMREMGenerator(renderer)
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTexture
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdbe4ee, 1.35))
    const sun = new THREE.DirectionalLight(0xffffff, 1.8)
    sun.position.set(18, 32, 14)
    scene.add(sun)
    camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500)
    camera.position.set(15, 14, 18)
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.zoomToCursor = true
    controls.maxDistance = 500
    mapGroup = new THREE.Group(); highlightGroup = new THREE.Group(); startGroup = new THREE.Group()
    scene.add(mapGroup, highlightGroup, startGroup)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    resize()
    resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(host.value)
    ready.value = true
    rebuildMap()
    const loop = () => {
      if (!renderer) return
      controls?.update()
      renderer.render(scene, camera)
      syncTags()
      raf = requestAnimationFrame(loop)
    }
    loop()
  } catch (e) {
    failed.value = true
    console.warn('底图 3D 预览初始化失败', e)
  }
})
function onPointerDown(event) { if (event.button === 0) downPoint = { x: event.clientX, y: event.clientY } }

watch(() => props.items, rebuildMap, { deep: true })
watch(() => props.target, updateHighlight, { deep: true })
watch(() => props.startPoint, updateStartMarker, { deep: true })
watch(() => [props.target?.instanceId, props.target?.pathId], (next, prev) => {
  if (fittedOnce && next.join('|') !== (prev || []).join('|')) focusTarget()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObserver?.disconnect()
  renderer?.domElement?.removeEventListener('pointerdown', onPointerDown)
  renderer?.domElement?.removeEventListener('pointerup', onPointerUp)
  controls?.dispose()
  clearSceneGroup(mapGroup)
  clearSceneGroup(highlightGroup)
  clearSceneGroup(startGroup)
  if (grid) disposeTree(grid)
  envTexture?.dispose()
  pmrem?.dispose()
  renderer?.dispose()
  renderer?.domElement?.remove()
  renderer = null
})
defineExpose({ fitAll, focusTarget, focusStart })
</script>

<style scoped>
.base3d{position:relative;width:100%;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:linear-gradient(180deg,#f8fafc,#e9eff7)}
.base3d-canvas{position:absolute;inset:0}.base3d-canvas :deep(canvas){display:block;width:100%;height:100%;touch-action:none}
.base3d-tag{position:absolute;transform:translate(-50%,-100%);padding:3px 9px;border-radius:999px;font-size:12px;line-height:1.4;font-weight:600;color:#fff;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,.2);z-index:1}
.row-tag{background:rgba(23,37,84,.9)}.start-tag{background:rgba(21,128,61,.94)}
.base3d-tools{position:absolute;top:10px;left:10px;display:flex;flex-wrap:wrap;gap:6px;z-index:2}
.base3d-legend{position:absolute;left:10px;bottom:8px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:4px 9px;border-radius:6px;background:rgba(255,255,255,.88);font-size:11px;color:#475569;pointer-events:none}
.base3d-legend i{display:inline-block;vertical-align:middle;margin-right:5px}.base3d-legend .flag{width:8px;height:14px;background:#16a34a;border-radius:1px}.base3d-legend .dot{width:10px;height:10px;border-radius:50%}.base3d-legend .dot.target{background:#ff7a1a}.base3d-legend .line{width:18px;height:4px;border-radius:2px;background:#06b6d4}
.base3d-error{position:absolute;top:48px;left:12px;color:var(--danger,#dc2626);font-size:12px}
@media(max-width:700px){.base3d-legend{font-size:10px}}
</style>
