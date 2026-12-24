import * as THREE from 'three'
import { createApp, h, ref } from 'vue'
import SignLayer from '../components/signs/SignLayer.vue'
import { createSceneVisuals, createSceneTrack, createSceneVehicle, createSceneStation, sceneFraming } from '../components/track-models/sceneVisuals.js'
import { createSlopeJoints } from '../components/track-models/slopeJoint.js'
import { stationWorld, sampleMapVehicle, buildRouteFromMap } from '../components/track-models/trackRegistry.js'
import { createGearLineTrack, GEAR_LINE_ZERO } from '../components/track-models/gearLineTrack.js'
import { MM, RAIL_PROFILE, runwayY } from '../components/track-models/railProfile.js'
import { PIN_DRIVE } from '../components/track-models/rgvPinRackVehicle.js'
import { singleHeadPose, WHEEL_SPAN } from '../components/track-models/lineTraffic.js'
import { mountFaces } from '../components/track-models/vehicleMounts.js'
import { createPayload, LIFT_MIN, LIFT_MAX } from '../components/track-models/payloadRegistry.js'
import { planLineRuns } from '../components/track-models/lineRoutes.js'
import { tagMap } from '../motion/route.js'
import { attachmentCenter, markerValues, payloadSign, mechanismNode, trackValues } from '../components/signs/modelSigns.js'
import { stationKey } from '../components/signs/signRegistry.js'

const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a))
const hexTag = v => (Number(v) >>> 0).toString(16).toUpperCase().padStart(8, '0')
const flag = v => v === true || v === 1 || v === '1' || v === 'TRUE' || v === 'true'
const LIFT_SPAN_MM = (LIFT_MAX - LIFT_MIN) / MM
let installedStyle = null

export function installStyles(css) {
  if (installedStyle || !css) return
  installedStyle = document.createElement('style')
  installedStyle.setAttribute('data-rgv-webvisu-style', '')
  installedStyle.textContent = css
  document.head.appendChild(installedStyle)
}

function disposeTree(root) {
  const geometry = new Set(), materials = new Set(), textures = new Set()
  root.traverse(obj => {
    if (obj.geometry) geometry.add(obj.geometry)
    for (const material of [obj.material || []].flat()) {
      materials.add(material)
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value)
    }
  })
  for (const value of [...geometry, ...materials, ...textures]) value.dispose?.()
}

// 此入口仅适配中性状态契约；模型、材质、灯光、取景和信息板均复用平台实现。
export function mount(host, model) {
  const values = new Map(), rawRfid = new Map(), runtimes = new Map(), cars = new Map(), stations = new Map()
  const variableById = new Map(model.variables.map(v => [v.id, v]))
  const motionBySlot = new Map(model.scene.motion.map(m => [m.slotId, m]))
  const { scene, camera, renderer, controls, pmrem, envTexture, ground, shared } = createSceneVisuals(host)
  // WebVisu iframe is usually embedded in a PLC page; keep rendering cheap on integrated GPUs.
  renderer.setPixelRatio(Math.min(1, window.devicePixelRatio || 1))
  renderer.shadowMap.enabled = false
  const gearLine = model.scene.gearLine
  const plans = new Map()
  if (gearLine) {
    const route = buildRouteFromMap(model.scene.map.modules)
    plans.set('L01', { line: model.scene.map.lines[0], route, state: '闭环', items: model.scene.map.modules })
  } else {
    for (const p of planLineRuns(model.scene.map.modules, model.scene.map.lines, model.scene.map.vehicleLinks)) plans.set(p.line.id, p)
  }
  const joints = gearLine ? new Map() : createSlopeJoints(model.scene.map.modules, shared)
  const gearRuntimes = new Map()
  for (const instance of model.scene.map.modules) {
    const runtime = gearLine ? createGearLineTrack(instance) : createSceneTrack(instance, { materials: shared, joints: joints.get(instance.id) })
    runtimes.set(instance.id, runtime)
    if (gearLine) gearRuntimes.set(instance.id, runtime)
    scene.add(runtime.group)
    if (!gearLine) {
      const station = stationWorld(instance)
      if (station) {
        const group = createSceneStation(station)
        stations.set(stationKey(instance), group)
        scene.add(group)
      }
    }
  }
  if (gearLine) for (const st of gearLine.stations) {
    const group = createSceneStation({ key: st.key, label: st.id, world: { x: st.x, y: 0, z: st.z } })
    stations.set(st.key, group)
    scene.add(group)
  }
  for (const row of model.scene.vehicles) {
    const veh = createSceneVehicle(row.partId, { cargo: row.partId === 'rgv-dual', screenText: row.id.slice(-2), anisotropy: renderer.capabilities.getMaxAnisotropy() })
    const plan = plans.get(row.lineId)
    veh.setBodyMarks?.(model.scene.bodyMarks, row.id)
    veh.setCargoVisible?.(false)
    veh.group.visible = false
    scene.add(veh.group)
    const car = { ...row, veh, route: plan?.route, tags: plan?.route && tagMap(plan), payload: null, s: 0,
      baseColor: '#f59e0b',
      radius: row.plateId === 'pin-rack' ? null : Math.max(0.02, veh.axleY - runwayY(RAIL_PROFILE)) }
    for (const m of model.scene.payloads.mounts || []) if (m.vehicleId === row.id && m.payloadId !== 'none') {
      const payload = createPayload(m.payloadId)
      const face = mountFaces(row.partId).find(f => f.plateId === m.plateId && f.faceId === m.faceId)
      veh.mountPayload(payload, { face })
      car.payload = payload
      car.payloadTargetKey = ('mount:' + JSON.stringify([row.id, m.modelId, m.plateId, m.faceId, m.payloadId]))
      payload.setDemo?.(false)
      payload.setCargoVisible?.(false)
      payload.setBeltSpeed?.(0)
    }
    cars.set(row.id, car)
  }

  const doc = { templates: [], boards: [] }
  for (const board of model.scene.boards) {
    const templateId = 'export-' + board.id
    doc.templates.push({ ...board.template, id: templateId, items: board.template.items.map(item => ({
      ...item, ...(item.binding || {}), ...(item.variableId ? { plc: { slotId: item.variableId } } : { plc: undefined })
    })) })
    doc.boards.push({ ...board, templateId, bindings: [] })
  }
  const targetValues = target => {
    const result = {}
    const collect = prefix => {
      if (!prefix) return
      for (const [key, value] of values) {
        if (key.startsWith(prefix + '/')) result[key.slice(prefix.length + 1)] = value
      }
    }
    collect(target.owner)
    collect(target.key)
    if (Object.hasOwn(result, 'currentRfid')) result.tag = result.currentRfid
    return result
  }
  function resolve(target) {
    const data = targetValues(target)
    if (target.station) return { group: stations.get(target.key), values: { state: '已设置', value: target.offset, ...data } }
    if (target.payloadId) {
      const car = cars.get(target.vehicleId)
      return car?.veh.group.visible ? payloadSign(target, car.payload, data) : null
    }
    if (target.parent) {
      const group = runtimes.get(target.parent)?.markerGroups.get(target.key)
      return { group, point: group && attachmentCenter(group), values: { ...markerValues(target, data), ...data } }
    }
    if (target.moving) {
      const car = cars.get(target.id)
      return car?.veh.group.visible ? { group: car.veh.group, values: data } : null
    }
    const ownerId = target.owner?.startsWith('module:') ? target.owner.slice(7) : target.id
    const runtime = runtimes.get(ownerId)
    return runtime && { group: mechanismNode(runtime.group, target.subId), values: { length: runtime.params?.length, ...trackValues(target.partId, runtime.params, runtime.progress), ...data } }
  }
  const signRoot = document.createElement('div')
  signRoot.style.cssText = 'position:absolute;inset:0;pointer-events:none;'
  host.appendChild(signRoot)
  const signLayer = ref(null)
  const app = createApp({ render: () => h(SignLayer, { ref: signLayer, autoPick: true, doc, targets: model.scene.targets,
    resolve, readAt: binding => values.has(binding.slotId) ? { value: values.get(binding.slotId) } : { status: '等待变量映射' } }) })
  app.mount(signRoot)

  let disposed = false, raf = 0, last = performance.now(), lastSign = 0
  function fit(kind = 'global') {
    const box = new THREE.Box3()
    for (const runtime of runtimes.values()) {
      if (runtime.expandMotionBounds) runtime.expandMotionBounds(box)
      else box.expandByObject(runtime.group)
    }
    const framing = sceneFraming(box, camera, kind)
    if (!framing) return
    ground.position.y = Math.min(0, box.min.y - 0.01)
    controls.maxDistance = Math.max(90, framing.distance * 1.8)
    camera.far = Math.max(260, controls.maxDistance + framing.radius + 10)
    camera.position.copy(framing.position)
    controls.target.copy(framing.target)
    camera.updateProjectionMatrix()
    controls.update()
  }
  function resize(width, height) {
    if (disposed) return
    const w = Math.max(1, width || host.clientWidth), h = Math.max(1, height || host.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(() => resize())
  observer.observe(host)
  resize()
  fit()

  const SMOOTHSTEP = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) }
  function gearPosition(car, s) {
    const route = car.route
    if (!route || !Number.isFinite(s)) return
    const L = route.length
    const ns = ((s % L) + L) % L
    const jumpProgress = moduleId => {
      const rt = gearRuntimes.get(moduleId)
      return rt && Number.isFinite(rt.progress) ? rt.progress : 0
    }
    let p, jumpHit = null
    for (const j of route.jumps || []) {
      const instId = model.scene.map.modules[j.instanceIndex]?.id
      if (instId && Math.abs(ns - j.s) < 0.5) { jumpHit = { j, instId }; break }
    }
    if (jumpHit) {
      const { j, instId } = jumpHit
      const t = SMOOTHSTEP(jumpProgress(instId))
      p = { x: j.x + (j.to.x - j.x) * t, z: j.z + (j.to.z - j.z) * t, y: 0 }
    } else {
      const q = sampleMapVehicle(route, ns, WHEEL_SPAN)
      p = { x: q.x, z: q.z, y: 0 }
    }
    car.veh.group.position.set(p.x * MM, 0, p.z * MM)
    car.veh.group.rotation.set(0, Math.PI / 2, 0, 'YXZ')
    car.veh.group.visible = true
    car.veh.setTravel?.(p.x - GEAR_LINE_ZERO)
  }

  function position(car, s) {
    if (model.scene.gearLine) { car.s = ((s % car.route.length) + car.route.length) % car.route.length; gearPosition(car, car.s); return }
    if (!car.route || !Number.isFinite(s)) return
    const route = car.route
    const old = car.s
    car.s = route.rack ? clamp(s, route.margin, route.length - route.margin) : ((s % route.length) + route.length) % route.length
    let p
    if (route.rack) {
      p = { x: route.origin.x + Math.sin(route.heading) * car.s, z: route.origin.z + Math.cos(route.heading) * car.s,
        y: (route.origin.y || 0) - PIN_DRIVE.railY, heading: route.heading, pitch: 0 }
      car.veh.setTravel?.(car.s)
      car.veh.setSteer?.(0)
    } else if (car.partId === 'rgv-single-head') {
      p = singleHeadPose(route, car.s)
      car.veh.setSteer?.(0)
    } else {
      p = sampleMapVehicle(route, car.s, WHEEL_SPAN)
      car.veh.setSteer?.(wrapAngle(p.frontHeading - p.heading), wrapAngle(p.rearHeading - p.heading))
    }
    car.veh.group.position.set(p.x * MM, (p.y || 0) * MM, p.z * MM)
    car.veh.group.rotation.set(-(p.pitch || 0), p.heading, 0, 'YXZ')
    car.veh.group.visible = true
    let delta = car.s - old
    if (!route.rack && Math.abs(delta) > route.length / 2) delta -= Math.sign(delta) * route.length
    if (car.radius) car.veh.spinWheels?.(delta * MM / car.radius)
  }

  function moduleProgress(targetKey, field, value) {
    const runtimeId = targetKey.slice(7)
    const runtime = runtimes.get(runtimeId)
    if (!runtime || value == null) return
    let progress = value
    if (field !== 'animationProgress') {
      const cfg = motionBySlot.get(targetKey + '/' + field)
      if (cfg?.mode === 'axis' && Number.isFinite(cfg.min) && Number.isFinite(cfg.max) && cfg.max !== cfg.min) {
        progress = (value - cfg.min) / (cfg.max - cfg.min)
      } else if (field === 'roll' || runtime.def?.kind === 'rotation') {
        progress = value / 90
      } else if (runtime.params?.pitch) {
        progress = value / runtime.params.pitch
      } else if (runtime.params?.travel) {
        progress = value / runtime.params.travel
      } else {
        progress = value / 100
      }
    }
    runtime.setProgress?.(clamp(progress, 0, 1))
    // moduleProgress hook: if gearLine transfer moved, refresh any parked cars on its jump
    if (gearLine) for (const c of cars.values()) if (c.route && c.s != null) gearPosition(c, c.s)
  }

  function setValue(id, raw) {
    const variable = variableById.get(id)
    if (!variable) return false
    const value = raw == null || raw === '' || raw === 'NaN' ? null : variable.iecType === 'BOOL' ? flag(raw) : variable.iecType === 'STRING' ? String(raw) : Number.isFinite(Number(raw)) ? Number(raw) : null
    const isRfid = variable.iecType === 'UDINT'
    const stored = isRfid && value != null ? hexTag(value) : value
    if (values.has(id) && Object.is(values.get(id), stored)) return true
    values.set(id, stored)
    if (isRfid) rawRfid.set(id, value)
    const split = id.lastIndexOf('/'), target = id.slice(0, split), field = id.slice(split + 1)

    if (target.startsWith('vehicle:')) {
      const car = cars.get(target.slice(8))
      if (!car) return true
      if (field === 'routePositionMm') {
        if (value == null) car.veh.group.visible = false
        else position(car, value)
      } else if (field === 'currentRfid' && !values.get(target + '/routePositionMm')) {
        const numVal = Number(rawRfid.has(id) ? rawRfid.get(id) : value) >>> 0
        const hexId = hexTag(numVal)
        let tag = car.tags?.tags.get(hexId)
        if (!tag && car.tags) {
          // Match map markers whose ID denotes the same 32-bit number.
          for (const [id, candidate] of car.tags.tags) {
            if (!candidate) continue
            const num = /^[0-9a-f]{8}$/i.test(id) ? parseInt(id, 16) >>> 0 : /^\d+$/.test(id) ? Number(id) >>> 0 : null
            if (num === numVal) { tag = candidate; break }
          }
        }
        if (tag) position(car, tag.s)
        else if (!values.has(target + '/routePositionMm')) car.veh.group.visible = false
      } else if (field === 'fault') {
        car.veh.setLampColor?.(value == null ? '#58616c' : value ? '#ef4444' : '#10b981')
      } else if (field === 'cargo') {
        car.veh.setCargoVisible?.(!!value)
      }
      return true
    }

    if (target.startsWith('module:') || target.startsWith('sub:')) {
      const moduleTarget = target.startsWith('module:') ? target : (model.scene.targets.find(t => t.key === target)?.owner || '')
      if (field === 'animationProgress' || field === 'position' || field === 'roll' || field === 'pitch' || field === 'angle') {
        moduleProgress(moduleTarget, field === 'angle' ? 'position' : field, value)
      }
      return true
    }

    const t = model.scene.targets.find(row => row.key === target)
    const mountTarget = t?.payloadId ? t : (t?.owner ? model.scene.targets.find(row => row.key === t.owner && row.payloadId) : null)
    if (mountTarget?.payloadId) {
      const car = cars.get(mountTarget.vehicleId)
      const p = car?.payload
      if (!p) return true
      if (field === 'cargo') { car.veh.setCargoVisible?.(!!value); p.setCargoVisible?.(!!value) }
      else if (field === 'belt') p.setBeltSpeed?.(value || 0)
      else if (field === 'lift' && value != null) p.setLiftProgress?.(clamp(value / LIFT_SPAN_MM, 0, 1))
      else if (['x', 'y', 'z'].includes(field) && value != null) p.setAxes?.({ [field]: value * MM })
      return true
    }
    return false
  }

  function draw(now) {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now
    controls.update()
    for (const car of cars.values()) if (car.veh.group.visible) car.payload?.update?.(dt)
    renderer.render(scene, camera)
    if (now - lastSign >= 100) { lastSign = now; signLayer.value?.update(camera) }
    raf = requestAnimationFrame(draw)
  }
  raf = requestAnimationFrame(draw)
  return {
    setValue, fit, resize, update() {},
    inspect() {
      return {
        renderer: 'platform-threejs',
        canvas: [renderer.domElement.width, renderer.domElement.height],
        modules: runtimes.size,
        visibleSigns: document.querySelectorAll('.sign-card').length,
        vehicles: [...cars.values()].map(c => ({
          id: c.id, visible: c.veh.group.visible, position: c.veh.group.position.toArray(),
          rotationY: c.veh.group.rotation.y, routePositionMm: c.s,
          tag: values.get('vehicle:' + c.id + '/currentRfid') ?? null
        })),
        moduleProgress: Object.fromEntries([...runtimes.entries()].map(([k, r]) => [k, r.progress ?? null])),
        values: Object.fromEntries(values)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      app.unmount()
      signRoot.remove()
      controls.dispose()
      for (const car of cars.values()) car.veh.dispose?.()
      disposeTree(scene)
      for (const material of Object.values(shared)) material.dispose()
      envTexture.dispose()
      pmrem.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }
}
