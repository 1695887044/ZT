<template>
  <div class="preview" ref="host"><span v-if="error">{{ error }}</span></div>
</template>
<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createRgvVehicle } from '../track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../track-models/rgvSingleHeadVehicle.js'
import { createRgvPinRackVehicle } from '../track-models/rgvPinRackVehicle.js'
import { createSuspendedRgv } from '../track-models/suspendedRgv.js'
import { buildPart } from '../../parts-library/partModels.js'
import { RAIL_PROFILE } from '../track-models/railProfile.js'
const props = defineProps({ car: Object, face: { type:String, default:'mainFront' }, doc: Object, overview: Boolean })
const host = ref(), error = ref('')
const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-2, 2, 1, -1, .01, 50)
let renderer, controls, observer, vehicle, frame
function render() {
  if (!renderer || frame) return
  frame = requestAnimationFrame(() => { frame = 0; renderer.render(scene, camera) })
}
function fit() {
  if (!renderer || !controls) return
  const { clientWidth: w, clientHeight: h } = host.value
  if (!w || !h) return
  const sky = props.car.kind === 'hoist'
  let size = Math.max(sky ? 1.6 : props.car.kind === 'side' ? .8 : .58, (['single','gear'].includes(props.car.kind) ? .87 : 1.52) * h / w)
  controls.target.set(0, sky ? -.58 : props.car.kind === 'side' ? RAIL_PROFILE.webY : .4, 0)
  const direction = new THREE.Vector3(props.face.endsWith('Front') ? 6 : -6, 0, 0)
  if (props.overview) {
    const box = new THREE.Box3().setFromObject(vehicle.group)
    box.getCenter(controls.target)
    direction.set(1, sky ? -.36 : .5, .62).normalize().multiplyScalar(12)
    camera.position.copy(controls.target).add(direction)
    camera.lookAt(controls.target)
    camera.updateMatrixWorld()
    const bounds = box.applyMatrix4(camera.matrixWorldInverse).getSize(new THREE.Vector3())
    size = Math.max(bounds.y, bounds.x * h / w) * .57
  }
  Object.assign(camera, { left: -size * w / h, right: size * w / h, top: size, bottom: -size, zoom: 1 })
  camera.updateProjectionMatrix()
  renderer.setSize(w, h, false)
  camera.position.copy(controls.target).add(direction)
  controls.update()
  render()
}
function rebuild() {
  if (!renderer) return
  if (vehicle) { scene.remove(vehicle.group); vehicle.dispose() }
  const options = { cargo: false, screenText: '01' }
  if (props.car.kind === 'side') {
    const part = buildPart('rgv-side-mounted')
    // 选型和车身标识只展示车体，不替用户在两个面上装配示例插件。
    for (const lift of part.signVehicle.lifts) lift.setPlugin(null)
    vehicle = { group: part.signVehicle.car, setBodyMarks: part.setBodyMarks, dispose() {
      part.root.add(part.signVehicle.car)
      part.dispose()
    } }
  } else vehicle = props.car.kind === 'hoist' ? createSuspendedRgv()
    : props.car.kind === 'gear' ? createRgvPinRackVehicle(options)
    : props.car.kind === 'single' ? createRgvSingleHeadVehicle(RAIL_PROFILE, options)
    : createRgvVehicle(RAIL_PROFILE, options)
  vehicle.setLampColor?.('#21c69b')
  renderer.domElement.dataset.model = vehicle.group.name
  scene.add(vehicle.group)
  vehicle.setBodyMarks(props.doc, props.car.id, render)
  fit()
}
onMounted(() => {
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) }
  catch { error.value = '无法打开 3D 预览，请返回编辑。'; return }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  host.value.appendChild(renderer.domElement)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.zoomToCursor = true
  controls.minZoom = .6
  controls.maxZoom = 12
  controls.addEventListener('change', render)
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe4edff, 2.3))
  for (const side of [-1,1]) {
    const light = new THREE.DirectionalLight(0xffffff, 1.7)
    light.position.set(side * 4, 4, 2)
    scene.add(light)
  }
  rebuild()
  observer = new ResizeObserver(fit)
  observer.observe(host.value)
})
watch(() => [props.car.id, props.car.kind], rebuild)
watch(() => props.face, fit)
onBeforeUnmount(() => {
  observer?.disconnect()
  controls?.dispose()
  cancelAnimationFrame(frame)
  vehicle?.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss()
})
</script>
<style scoped>
.preview{position:absolute;inset:0;background:radial-gradient(ellipse at 47% 36%,#58708b,#1b2a40 86%);display:grid;place-items:center;color:white}
.preview :deep(canvas){width:100%;height:100%;min-width:0;min-height:0}
</style>
