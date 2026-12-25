// 平台主视图与离线 WebVisu 共用的真实场景构建入口。
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { createRgvVehicle } from './rgvVehicle.js'
import { createRgvSingleHeadVehicle } from './rgvSingleHeadVehicle.js'
import { createRgvPinRackVehicle } from './rgvPinRackVehicle.js'
import { createSuspendedRgv } from './suspendedRgv.js'
import { createSideMountedRgv } from './sideMountedRgv.js'
import { createTrackInstance, MAP_MARKER_KINDS } from './trackRegistry.js'
import { attachmentPaths, createMapAttachment, mountTrackAttachment, sampleAttachment } from './trackAttachmentPlacement.js'
import { markerKey } from '../signs/signModel.js'
import { makePayload } from '../../equipment/runtime.mjs'

export const SCENE_CENTER = { x: ((4700 - 1320) / 2) * MM, z: (2700 / 2) * MM }

export function createSceneVisuals(host) {
  const center = SCENE_CENTER
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setSize(host.clientWidth || 720, host.clientHeight || 520, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;'
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const envTexture = pmrem.fromScene(room, 0.04).texture
  room.dispose()
  scene.environment = envTexture
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 260)
  camera.position.set(center.x - 2, 27, center.z + 32)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(center.x, 0, center.z)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.zoomToCursor = true
  controls.minDistance = 6
  controls.maxDistance = 90
  controls.maxPolarAngle = Math.PI / 2 - 0.05
  controls.update()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8b95a8, 1.05))
  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.position.set(center.x + 10, 17, center.z + 8)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  for (const k of ['left', 'right', 'top', 'bottom']) key.shadow.camera[k] = k === 'left' || k === 'bottom' ? -24 : 24
  key.shadow.camera.near = 1
  key.shadow.camera.far = 70
  key.shadow.bias = -0.0006
  key.target.position.set(center.x, 0, center.z)
  key.shadow.camera.updateProjectionMatrix()
  scene.add(key, key.target)
  const fill = new THREE.DirectionalLight(0xdbe7ff, 0.65)
  fill.position.set(center.x - 12, 8, center.z - 9)
  scene.add(fill)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(48, 28), new THREE.ShadowMaterial({ opacity: 0.15 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(center.x, 0, center.z)
  ground.receiveShadow = true
  scene.add(ground)
  const shared = {
    rail: new THREE.MeshStandardMaterial({ color: 0xb9c2cf, roughness: 0.3, metalness: 0.82, side: THREE.DoubleSide }),
    groove: new THREE.MeshStandardMaterial({ color: 0x6c7480, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide })
  }
  return { scene, camera, renderer, controls, pmrem, envTexture, ground, shared }
}

// 外形使用设备设计器相同的毫米装配。保留底层车架、端口及挂点变换，
// 只将原有网格移出相机和拾取层。随后添加的附件与负载不受影响。
export function applyModelVisual(runtime, visual) {
  if (!visual) return runtime
  const { model, axes } = visual
  const rig = makePayload(model, true).create({ THREE, mm:MM })
  runtime.group.traverse(node => {
    if (node.isMesh || node.isLine || node.isSprite || node.isPoints) node.layers.disableAll()
  })
  runtime.group.add(rig.group)
  const channels = model.joints.map(j => 'custom_' + axes[j.id])
  const pose = channels.map(() => 0)
  runtime.visual = {
    id:model.id, parts:rig.meshes.length, values:rig.jointValues,
    update(data) {
      let changed=false
      for (let i=0; i<channels.length; i++) {
        const x=data?.[channels[i]]
        if (Number.isFinite(x) && pose[i]!==x) { pose[i]=x; changed=true }
      }
      if (changed) rig.pose(pose)
    }
  }
  const dispose = runtime.dispose?.bind(runtime)
  if (dispose) runtime.dispose = () => { rig.group.removeFromParent(); rig.dispose(); dispose() }
  return runtime
}

export function createSceneTrack(instance, { materials, joints = [], visual } = {}) {
  const runtime = createTrackInstance(instance, { materials })
  applyModelVisual(runtime,visual)
  for (const joint of joints) runtime.group.add(joint)
  runtime.instance = instance
  if (runtime.setProgress) {
    const apply = runtime.setProgress.bind(runtime)
    runtime.setProgress = t => { runtime.progress = t; apply(t) }
    runtime.setProgress(runtime.def.kind === 'translation' ? 1 : 0)
  }
  if (runtime.flowParts) runtime.flowParts.flowMat.opacity = 0.45
  runtime.markerGroups = new Map()
  const paths = attachmentPaths(runtime)
  for (const kind of MAP_MARKER_KINDS) for (const marker of instance.markers?.[kind] || []) {
    const path = paths.get(marker.pathId)
    const point = path && sampleAttachment(path, marker.offset)
    if (!point) continue
    const group = createMapAttachment(kind, marker, runtime.def.railPlate)
    const key = markerKey(instance, kind, marker)
    runtime.markerGroups.set(key, group)
    group.traverse(obj => { if (obj.isMesh) obj.userData.markerKey = key })
    mountTrackAttachment(runtime, group, marker, point)
  }
  return runtime
}

export function createSceneVehicle(partId, options = {}) {
  return applyModelVisual(baseVehicle(partId,options),options.visual)
}

function baseVehicle(partId, options) {
  if (partId === 'rgv-pin-rack') return createRgvPinRackVehicle(options)
  if (partId === 'rgv-suspended') return createSuspendedRgv(RAIL_PROFILE, options)
  if (partId === 'rgv-side-mounted') return createSideMountedRgv(options)
  if (partId === 'rgv-single-head') return createRgvSingleHeadVehicle(RAIL_PROFILE, options)
  if (partId === 'rgv-dual') return createRgvVehicle(RAIL_PROFILE, options)
  throw Error('没有该车型的线路仿真模型：' + partId)
}

export function sceneFraming(box, camera, kind = 'global') {
  if (box.isEmpty()) return null
  const target = box.getCenter(new THREE.Vector3())
  const back = kind === 'top' ? new THREE.Vector3(0, 1, 0.0003).normalize() : new THREE.Vector3(-0.35, 1, 0.75).normalize()
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), back).normalize()
  const up = new THREE.Vector3().crossVectors(back, right).normalize()
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const tanH = tanV * Math.max(0.2, camera.aspect || 1.6)
  let required = 0
  const corner = new THREE.Vector3()
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    corner.set(x, y, z).sub(target)
    required = Math.max(required, corner.dot(back) + Math.abs(corner.dot(right)) / tanH, corner.dot(back) + Math.abs(corner.dot(up)) / tanV)
  }
  const distance = Math.max(7, required * 1.09 + 1)
  return { position: target.clone().addScaledVector(back, distance), target, distance, radius: box.getSize(new THREE.Vector3()).length() / 2 }
}

export function makeSceneLabel(text, tone = '#38bdf8') {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgba(12, 18, 28, 0.82)'
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(8, 24, 496, 80, 26); ctx.fill() }
  else ctx.fillRect(8, 24, 496, 80)
  ctx.strokeStyle = tone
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

export function createSceneStation(station) {
  const group = new THREE.Group()
  const tone = ({ P: '#0ea5e9', A: '#f59e0b', B: '#10b981' })[station.key] || '#38bdf8'
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 64), new THREE.MeshBasicMaterial({ color: tone, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.004
  group.add(ring)
  const label = makeSceneLabel(station.label || `${station.key} 工位`, tone)
  label.position.y = 1.2
  label.scale.set(2.4, 0.6, 1)
  group.add(label)
  group.position.set(station.world.x * MM, station.world.y * MM, station.world.z * MM)
  return group
}
