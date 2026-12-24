import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createTrackInstance } from '../track-models/trackRegistry.js'
import { MM, RAIL_PROFILE } from '../track-models/railProfile.js'
import { RACK_SUPPORT } from '../track-models/pinRackAttachments.js'
import { FRICTION_PLATE } from '../track-models/railPlates.js'
import {
  TOP_FACE, WEB_FACE, attachmentPaths, attachmentProgress, createMapAttachment,
  mountTrackAttachment, sampleAttachment
} from '../track-models/trackAttachmentPlacement.js'

function release(root) {
  const resources = new Set()
  root.traverse((obj) => {
    if (obj.geometry) resources.add(obj.geometry)
    if (obj.material) resources.add(obj.material)
    if (obj.material?.map) resources.add(obj.material.map)
  })
  resources.forEach((item) => item.dispose())
  root.removeFromParent()
}

function rackFace(anchor) {
  if (anchor === 'rack-tag') return [23, 10]
  if (anchor === 'rack-slot') return [26, -13]
  if (anchor === 'rack-support') return [RACK_SUPPORT.sensorX, RACK_SUPPORT.sensorY]
}

// 在实际安装面生成导引带。正交镜头下，投影线段的比例就是沿段里程比例。
export function guideSegments(path, kind, marker, plate = FRICTION_PLATE) {
  const anchor = marker.anchor || plate.mounts[kind].anchor
  const top = anchor === 'rail-top'
  const sensor = anchor === 'rail-side'
  const legacy = anchor === 'rail-underside'
  const faceX = top ? RAIL_PROFILE.flangeSlotOffset : sensor ? RAIL_PROFILE.flangeWidth / 2 + 0.25 * MM : WEB_FACE + 0.25 * MM
  const sign = marker.side === 'right' ? -1 : 1
  const rack = rackFace(anchor)
  const x = sign * (rack ? rack[0] * MM : legacy ? RAIL_PROFILE.flangeSlotOffset : faceX)
  const bottom = RAIL_PROFILE.bottomFlangeY - RAIL_PROFILE.flangeThickness / 2
  const y = rack ? rack[1] * MM : top ? TOP_FACE + MM : legacy ? bottom - MM : sensor ? bottom + 6 * MM : RAIL_PROFILE.webY
  // 转弯处取相邻两条偏移线的交点，外弯不留缝。吸附里程仍按轨道中心线计算。
  function point(p, yaw, adjacent) {
    const angle = (yaw + adjacent) / 2
    const offset = x / Math.cos((yaw - adjacent) / 2)
    return new THREE.Vector3(p.x * MM + offset * Math.cos(angle), (p.y || 0) * MM + y, p.z * MM - offset * Math.sin(angle))
  }
  const { min, max } = plate.range(path.length, kind)
  const guides = []
  path.segments.forEach(({ a, b, yaw, start, end, length }, i, segments) => {
    const from = Math.max(start, min), to = Math.min(end, max)
    if (from >= to) return
    const prev = segments[i - 1], next = segments[i + 1]
    const first = point(a, yaw, prev?.b === a ? prev.yaw : yaw)
    const last = point(b, yaw, next?.a === b ? next.yaw : yaw)
    guides.push({
      a: first.clone().lerp(last, (from - start) / length),
      b: first.lerp(last, (to - start) / length),
      yaw, start: from, length: to - from
    })
  })
  return guides
}

export function projectGuide(segments, screen, pointer) {
  let best = null
  for (const segment of segments) {
    const a = screen(segment.a)
    const delta = screen(segment.b).sub(a)
    const size = delta.lengthSq()
    if (size < 0.01) continue
    const t = THREE.MathUtils.clamp(pointer.clone().sub(a).dot(delta) / size, 0, 1)
    const distance = a.addScaledVector(delta, t).distanceTo(pointer)
    const offset = segment.start + t * segment.length
    if (!best || distance < best.distance) best = { distance, offset }
  }
  return best
}

// 沿实体轨里程截取可选范围，保留弯轨中间的所有折点。单点范围也要能点选。
export function batchGuide(segments, screen, { min, max }, markers, pixel) {
  function at(offset) {
    const s = segments.find(part => offset <= part.start + part.length) || segments.at(-1)
    const t = THREE.MathUtils.clamp((offset - s.start) / s.length, 0, 1)
    return screen(s.a.clone().lerp(s.b, t))
  }
  const line = [at(min)]
  for (const s of segments) if (s.start > min && s.start < max) line.push(screen(s.a))
  line.push(at(max))
  const result = { line, start: null, points: [] }
  if (!pixel) return result
  const hit = projectGuide(segments, screen, pixel)
  if (!hit || hit.distance > 14) return result
  const offset = THREE.MathUtils.clamp(hit.offset, min, max)
  if (at(offset).distanceTo(pixel) > 14) return result
  // 端点吸附保留完整的弧长精度，避免向 0.1 mm 取整后末张越界。
  result.start = line[0].distanceTo(pixel) < 2 ? min : line.at(-1).distanceTo(pixel) < 2 ? max
    : THREE.MathUtils.clamp(Math.round(offset * 10) / 10, min, max)
  result.points = markers.map(marker => at(result.start + marker.offset - min))
  return result
}

/** 独立安装窗口，按需绘制。仅借用选中模块的参数，地图上的位姿不会改变。 */
export function createAttachmentStage(canvas, instance, events) {
  const runtime = createTrackInstance({ ...instance, x: 0, y: 0, z: 0, rot: 0 })
  // 单段安装以轨道自身坐标系为准，整图预览仍按地图位姿（含坡度）挂载。
  if (instance.moduleId === 'straight') runtime.group.rotation.x = 0
  const paths = attachmentPaths(runtime)
  const plate = runtime.def.railPlate
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 500)
  const controls = new OrbitControls(camera, canvas)
  controls.zoomToCursor = true
  controls.minZoom = 0.3
  controls.maxZoom = 80
  const key = new THREE.DirectionalLight(0xffffff, 1.55)
  key.position.set(6, 9, 5)
  const fill = new THREE.DirectionalLight(0xcbdfff, 1.25)
  fill.position.set(-6, 4, -3)
  const front = new THREE.DirectionalLight(0xffffff, 1.2)
  front.position.set(0, 2, 6)
  camera.add(front)
  scene.add(camera)
  const grid = new THREE.GridHelper(200, 200, 0x8197bc, 0x8197bc)
  grid.position.y = -0.3
  grid.material.transparent = true
  grid.material.opacity = 0.12
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb2c5e0, 2.2), key, fill, grid, runtime.group)
  const bounds = new THREE.Box3().setFromObject(runtime.group)
  for (const path of paths.values()) {
    for (const { a, b } of path.segments) {
      for (const p of [a, b]) bounds.expandByPoint(new THREE.Vector3(p.x, 0, p.z).multiplyScalar(MM))
    }
  }
  const center = bounds.getCenter(new THREE.Vector3())
  const extent = bounds.getSize(new THREE.Vector3())
  const objects = new Map()
  let active, pending, guides = [], guide, gesture, guideKey, labelTargets = []
  let batch, hover, previewRows = []
  let width, height, frame = 0, sceneDirty = false
  const screen = (v) => {
    const p = v.clone().project(camera)
    return new THREE.Vector2((p.x + 1) * width / 2, (1 - p.y) * height / 2)
  }
  function draw() {
    sceneDirty = true
    drawFrame()
  }
  // 鼠标悬停时只移动屏幕上的落点，不反复重绘整套三维模型。
  function drawFrame() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (sceneDirty) {
        sceneDirty = false
        renderer.render(scene, camera)
        const path = paths.get(active?.marker.pathId) || paths.values().next().value
        const ends = [path.segments[0].a, path.segments.at(-1).b]
        const endpoints = ends.map((p) => screen(new THREE.Vector3(p.x * MM, plate.id === 'pin-rack' ? 0 : RAIL_PROFILE.webY, p.z * MM)))
        events.labels(endpoints)
        events.rfidLabels(camera, labelTargets, endpoints)
      }
      if (batch?.picking) {
        const guide = batchGuide(guides, screen, batch.range, batch.markers, hover)
        canvas.style.cursor = guide.start == null ? 'grab' : 'crosshair'
        events.batchGuide(guide)
      }
    })
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    renderer.setSize(width, height, false)
    const span = Math.max(Math.hypot(extent.x, extent.z) * 1.28 + 1, 3.6, 3.6 * width / height)
    camera.right = span / 2
    camera.left = -camera.right
    camera.top = span * height / width / 2
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    draw()
  }
  function view(name) {
    const marker = active?.marker
    const path = paths.get(marker?.pathId) || paths.values().next().value
    const point = sampleAttachment(path, batch ? path.length / 2 : marker?.offset ?? path.length / 2)
    const sign = marker?.side === 'right' ? -1 : 1
    const close = name === 'close' && active
    const anchor = active && (marker.anchor || plate.mounts[active.kind].anchor)
    const rack = rackFace(anchor)
    const webTag = anchor === 'rail-web' || anchor === 'rack-tag'
    const top = anchor === 'rail-top'
    const detail = top ? [1, 0.54, 0.42] : webTag ? [sign, 0.16, 0.28] : [sign * 0.65, 0.9, 0.65]
    const directions = { overview: [1, 0.55, 0.54], top: [0.35, 1, 0.03], left: [1, 0.14, 0.14], right: [-1, 0.14, 0.14], close: detail }
    const dir = new THREE.Vector3(...directions[name]).normalize()
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), point.yaw)
    controls.target.copy(center)
    camera.zoom = 1
    if (close) {
      const x = rack ? rack[0] * sign * MM : top ? RAIL_PROFILE.flangeSlotOffset : (webTag ? WEB_FACE : RAIL_PROFILE.flangeWidth / 2 + 26 * MM) * sign
      const y = rack ? rack[1] * MM : top ? TOP_FACE : webTag ? RAIL_PROFILE.webY : RAIL_PROFILE.bottomFlangeY - RAIL_PROFILE.flangeThickness / 2
      controls.target.set(point.x * MM + x * Math.cos(point.yaw), point.y * MM + y, point.z * MM - x * Math.sin(point.yaw))
      const spanMm = webTag ? 105 : 165
      camera.zoom = Math.min(camera.right, camera.top) * 2 / (spanMm * MM)
    }
    camera.position.copy(controls.target).addScaledVector(dir, 100)
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  function updateGuide() {
    const marker = active?.marker
    const id = marker && [active.kind, marker.anchor, marker.pathId, marker.side, !!batch].join('/')
    if (guideKey === id) return
    guideKey = id
    if (guide) release(guide)
    guide = null
    guides = []
    if (!marker) return
    guides = guideSegments(paths.get(marker.pathId), active.kind, marker, plate)
    if (batch) return
    guide = new THREE.Group()
    const anchor = marker.anchor || plate.mounts[active.kind].anchor
    const horizontal = anchor === 'rail-top' || anchor === 'rail-underside'
    const thickness = rackFace(anchor) || anchor === 'rail-side' ? 13 * MM : 0.22
    const material = new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.42, depthWrite: false })
    for (const { a, b, yaw } of guides) {
      const geometry = new THREE.BoxGeometry(horizontal ? 0.12 : 0.002, horizontal ? 0.003 : thickness, a.distanceTo(b))
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.lerpVectors(a, b, 0.5)
      mesh.rotation.y = yaw
      guide.add(mesh)
    }
    scene.add(guide)
  }
  function highlight(obj, selected) {
    if (obj.userData.highlighted === selected) return
    obj.userData.highlighted = selected
    obj.traverse(mesh => {
      if (!mesh.isMesh) return
      const emissive = mesh.material.emissive
      if (emissive) {
        mesh.userData.originalEmissive ??= emissive.getHex()
        emissive.setHex(selected ? 0x102038 : mesh.userData.originalEmissive)
      }
      if (!['rfid-card', 'qrcode-card', 'mark-step-1', 'mark-step-2', 'sensor-rail-clamp', 'sensor-body'].includes(mesh.name)) return
      let outline = mesh.getObjectByName('selection-outline')
      if (!outline && selected) {
        outline = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 32), new THREE.LineBasicMaterial({ color: 0xfbbf24 }))
        outline.name = 'selection-outline'
        mesh.add(outline)
      }
      if (outline) outline.visible = selected
    })
  }
  function sync(rows, selection, placing, selectedKeys, plan = null) {
    const focusBatch = plan && (!batch || plan.picking && !batch.picking ||
      plan.markers[0].side !== batch.markers[0].side || plan.markers[0].pathId !== batch.markers[0].pathId)
    if (batch || plan) canvas.style.cursor = 'grab'
    batch = plan
    hover = null
    active = selection
    pending = placing
    const wanted = new Set(rows)
    if (pending) wanted.add(active)
    // 选点时仅投影落点。锁定后复用各卡片模型来预览，独立于已安装项。
    if (batch?.picking) {
      active = { kind: 'rfid', marker: batch.markers[0] }
      const path = paths.get(active.marker.pathId)
      runtime.setProgress?.(attachmentProgress(instance.moduleId, active.marker, sampleAttachment(path, path.length / 2)))
    }
    previewRows = batch && !batch.picking ? batch.markers.map((marker, i) => {
      const row = previewRows[i] || { kind: 'rfid', key: 'preview-' + i }
      row.marker = marker
      wanted.add(row)
      selectedKeys.add(row.key)
      return row
    }) : []
    if (previewRows.length) active = previewRows[0]
    if (!active) runtime.setProgress?.(0)
    for (const [row, obj] of objects) {
      if (wanted.has(row)) continue
      release(obj)
      objects.delete(row)
    }
    labelTargets = []
    for (const row of wanted) {
      const { kind, marker } = row
      const point = sampleAttachment(paths.get(marker.pathId), marker.offset)
      if (active === row) runtime.setProgress?.(attachmentProgress(instance.moduleId, marker, point))
      const selected = selectedKeys.has(row.key)
      const state = [marker.id, marker.side, marker.anchor, pending && row === active].join('/')
      let obj = objects.get(row)
      if (!obj || state !== obj.userData.style) {
        if (obj) release(obj)
        obj = createMapAttachment(kind, marker, plate)
        obj.userData.style = state
        if (pending && row === active) obj.traverse(mesh => {
          if (mesh.isMesh) { mesh.material.transparent = true; mesh.material.opacity = 0.79 }
        })
        objects.set(row, obj)
      }
      highlight(obj, selected)
      mountTrackAttachment(runtime, obj, marker, point)
      if (kind === 'rfid') labelTargets.push({ key: row.key, id: marker.id, mesh: obj.getObjectByName('rfid-label'), selected, active: row === active, row })
    }
    updateGuide()
    if (focusBatch) view(active.marker.side || 'left')
    draw()
  }

  const raycaster = new THREE.Raycaster()
  function pointer(event) {
    const rect = canvas.getBoundingClientRect()
    return new THREE.Vector2(event.clientX - rect.left, event.clientY - rect.top)
  }
  function pick(pixel) {
    raycaster.setFromCamera(new THREE.Vector2(pixel.x * 2 / width - 1, 1 - pixel.y * 2 / height), camera)
    const hit = raycaster.intersectObject(runtime.group).find(({ object }) => object.isMesh && object.material.opacity > 0)
    let parent = hit?.object.parent
    while (parent && !parent.userData.attachmentKind) parent = parent.parent
    if (parent) for (const [row, obj] of objects) if (obj === parent) return row
    // 远景中卡片可能只有几个像素。就近选取卡面中心，便于直接点选。
    let closest = null, distance = 9
    for (const { mesh, row } of labelTargets) {
      const d = screen(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld)).distanceTo(pixel)
      if (d < distance) { closest = row; distance = d }
    }
    return closest
  }
  function snap(pixel, dragging = false) {
    const p = projectGuide(guides, screen, pixel)
    const tolerance = Math.max(18, 0.085 * width * camera.zoom / camera.right)
    if (!p || (!dragging && p.distance > tolerance)) return null
    const length = paths.get(active.marker.pathId).length
    const { min, max } = plate.range(Number(length.toFixed(6)), active.kind)
    return THREE.MathUtils.clamp(Math.round(p.offset * 10) / 10, min, max)
  }
  function down(event, labelKey) {
    if (event.button !== 0 || gesture || !event.isPrimary) return
    const pixel = pointer(event)
    if (batch?.picking) {
      if (batchGuide(guides, screen, batch.range, batch.markers, pixel).start == null) return
      event.stopImmediatePropagation()
      canvas.setPointerCapture(event.pointerId)
      controls.enabled = false
      gesture = { id: event.pointerId, batch }
      hover = pixel
      drawFrame()
      return
    }
    if (events.invalid()) return
    const row = pending ? active : labelKey == null ? pick(pixel) : labelTargets.find(t => t.key === labelKey)?.row
    const target = pending ? snap(pixel) : null
    if (!row || (pending && target === null)) return
    event.stopImmediatePropagation()
    if (!pending && row.kind === 'rfid' && (event.ctrlKey || event.metaKey)) {
      events.select(row, true)
      return
    }
    canvas.setPointerCapture(event.pointerId)
    controls.enabled = false
    const { marker, kind } = row
    const segments = guideSegments(paths.get(marker.pathId), kind, marker, plate)
    const part = segments.find((s) => marker.offset <= s.start + s.length) || segments.at(-1)
    const anchor = screen(part.a.clone().lerp(part.b, (marker.offset - part.start) / part.length))
    gesture = { id: event.pointerId, row, dragged: false, offset: marker.offset, start: pixel, delta: pending ? new THREE.Vector2() : anchor.sub(pixel) }
    if (pending) events.move(target)
    else events.select(row, false, true)
  }
  function move(event) {
    if (batch?.picking && (!event.buttons || gesture?.id === event.pointerId)) {
      hover = pointer(event)
      drawFrame()
      return
    }
    if (events.invalid()) return
    const pixel = pointer(event)
    if (gesture) {
      if (gesture.id !== event.pointerId || (!gesture.dragged && pixel.distanceTo(gesture.start) < 2)) return
      gesture.dragged = true
      const offset = snap(pixel.add(gesture.delta), true)
      if (offset !== null) events.move(offset)
    } else if (!event.buttons && pending) {
      const offset = snap(pixel)
      canvas.style.cursor = offset === null ? 'grab' : 'crosshair'
      if (offset !== null) events.move(offset)
    } else if (!event.buttons) canvas.style.cursor = pick(pixel) ? 'move' : 'grab'
  }
  function finish(event) {
    if (!gesture || gesture.id !== event.pointerId) return
    const { offset: original, dragged, row, batch: picking } = gesture
    gesture = null
    controls.enabled = true
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    if (picking) {
      hover = null
      const pixel = pointer(event)
      if (picking === batch && event.type === 'pointerup' && pixel.x >= 0 && pixel.x <= width && pixel.y >= 0 && pixel.y <= height) {
        const { start } = batchGuide(guides, screen, batch.range, batch.markers, pixel)
        if (start != null) events.pickStart(start)
      }
      drawFrame()
    } else if (event.type !== 'pointerup') events.move(original)
    else if (pending) events.install()
    else if (!dragged) events.select(row)
  }
  const abort = new AbortController()
  const options = { capture: true, signal: abort.signal }
  canvas.addEventListener('pointerdown', down, options)
  canvas.addEventListener('pointermove', move, options)
  canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; drawFrame() } }, options)
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish, options)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  resize()
  view('overview')
  return {
    sync, view, down,
    dispose() {
      observer.disconnect()
      abort.abort()
      controls.removeEventListener('change', draw)
      controls.dispose()
      cancelAnimationFrame(frame)
      release(scene)
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
