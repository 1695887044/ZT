import * as THREE from 'three'
import { createApp, h, reactive, ref } from 'vue'
import ViewerTools from './ViewerTools.vue'
import { createViewerDetail } from './viewerDetail.js'
import { createViewerFocus } from './viewerFocus.js'
import { pushMotion, sampleMotion } from './viewerMotion.js'
import SignLayer from '../components/signs/SignLayer.vue'
import { applyModelVisual, createSceneVisuals, createSceneTrack, createSceneVehicle, createSceneStation, sceneFraming } from '../components/track-models/sceneVisuals.js'
import { createSlopeJoints } from '../components/track-models/slopeJoint.js'
import { stationWorld, sampleMapVehicle, buildRouteFromMap } from '../components/track-models/trackRegistry.js'
import { createGearLineTrack, GEAR_LINE_ZERO } from '../components/track-models/gearLineTrack.js'
import { MM, RAIL_PROFILE, runwayY } from '../components/track-models/railProfile.js'
import { PIN_DRIVE } from '../components/track-models/rgvPinRackVehicle.js'
import { singleHeadPose, WHEEL_SPAN } from '../components/track-models/lineTraffic.js'
import { mountFaces } from '../components/track-models/vehicleMounts.js'
import { createPayload, LIFT_MIN, LIFT_MAX } from '../components/track-models/payloadRegistry.js'
import { makePayload } from '../equipment/runtime.mjs'
import { describePlugin, createPluginInstance } from '../components/payloads/pluginHost.js'
import xyzStagePlugin from '../../../deploy/payloads/xyz-stage.payload.js'
import sideLiftPlugin from '../../../deploy/payloads/side-lift.payload.js'
import { planLineRuns } from '../components/track-models/lineRoutes.js'
import { transferAt, transferPoint } from './routeInputs.js'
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
  const pixelRatio = Math.min(1, window.devicePixelRatio || 1)
  renderer.setPixelRatio(pixelRatio)
  renderer.shadowMap.enabled = false
  const detail = createViewerDetail()
  const view = reactive({ key: '', waiting: false, quality: 'auto', smooth: true, fps: 0 })
  let dirty = true
  function invalidate() { dirty = true }
  controls.addEventListener('change', invalidate)
  renderer.domElement.addEventListener('webglcontextrestored', invalidate)
  const gearLine = model.scene.gearLine
  const equipmentDefs = new Map((model.scene.payloads?.defs || []).map(d => [d.id, d]))
  const targets = new Map(model.scene.targets.map(t=>[t.key,t]))
  const visualDefs = new Map((model.scene.visuals || []).map(({target,index,axes})=>[target,{model:model.scene.models[index],axes}]))
  const visuals = new Map(), devices = new Map(), payloads = new Map(), readings = new Map()
  const plugins = new Map()
  for (const mod of [xyzStagePlugin, sideLiftPlugin, ...(window.RgvExportPlugins || [])]) {
    const def=describePlugin(mod)
    const declared=model.scene.payloads.plugins?.find(p=>p.id===def.id)
    if (declared?.hostIds) def.hostIds=declared.hostIds
    plugins.set(def.id,def)
  }
  function createMounted(id,face,vehicleId) {
    const builtin=createPayload(id)
    if (builtin) return builtin
    const equipment=equipmentDefs.get(id)
    const def=equipment ? {...describePlugin(makePayload(equipment.doc)),host:equipment.host} : plugins.get(id)
    if (!def) throw Error(vehicleId+' 缺少负载 '+id)
    let packet={source:'plc',ready:false,data:{}}, error
    const plugin=createPluginInstance(def,vehicleId,face,()=>packet,message=>{error=message; console.error(message)})
    if (!plugin) throw Error(error || id+' 装配失败')
    const fields = def.fields.filter(f=>f.key!=='cycleDemo')
    const data=Object.create(null)
    plugin.setField=(key,value)=>{
      const f=fields.find(f=>f.key===key)
      if (!f) return false
      if (value==null) delete data[key]
      else data[key]=value
      packet={source:'plc',ready:fields.every(x=>x.optional || Object.hasOwn(data,x.key)), data:{...data}}
      return true
    }
    return plugin
  }
  for (const item of model.scene.equipment || []) {
    const {model:doc}=item
    const face=doc.host==='free' ? null : mountFaces(doc.host)[0]
    const rig=makePayload(doc,!face).create({THREE,mm:MM,plate:face})
    rig.group.position.fromArray(item.position).multiplyScalar(MM)
    rig.group.rotation.set(...item.rotation.map(THREE.MathUtils.degToRad))
    scene.add(rig.group)
    devices.set('equipment:'+doc.id,{rig,item})
  }
  const plans = new Map()
  if (gearLine) {
    const route = buildRouteFromMap(model.scene.map.modules)
    plans.set('L01', { line: model.scene.map.lines[0], route, state: '闭环', items: model.scene.map.modules })
  } else {
    for (const p of planLineRuns(model.scene.map.modules, model.scene.map.lines, model.scene.map.vehicleLinks)) plans.set(p.line.id, p)
  }
  const joints = gearLine ? new Map() : createSlopeJoints(model.scene.map.modules, shared)
  const inputs = new Map(model.scene.routes.map(r => [r.lineId, r]))
  const transferIds = new Set(model.scene.routes.flatMap(route => route.transfers.map(t => t.id)))
  for (const instance of model.scene.map.modules) {
    const key='module:'+instance.id
    const runtime = gearLine ? {...createGearLineTrack(instance),params:instance.params,progress:0}
      : createSceneTrack(instance, { materials: shared, joints: joints.get(instance.id),visual:visualDefs.get(key) })
    if (runtime.visual) visuals.set(key,runtime.visual)
    runtimes.set(instance.id, runtime)
    if (!runtime.visual) detail.track(runtime.group)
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
  for (const group of stations.values()) detail.station(group)
  for (const row of model.scene.vehicles) {
    const carKey='vehicle:'+row.id
    const veh = createSceneVehicle(row.partId, { visual:visualDefs.get(carKey), cargo: variableById.has(carKey+'/cargo'), screenText: row.id.slice(-2), anisotropy: renderer.capabilities.getMaxAnisotropy() })
    if (veh.visual) visuals.set(carKey,veh.visual)
    if (['rgv-dual', 'rgv-single-head', 'rgv-pin-rack'].includes(row.partId)) detail.vehicle(veh)
    const plan = plans.get(row.lineId)
    veh.setBodyMarks?.(model.scene.bodyMarks, row.id)
    veh.setCargoVisible?.(false)
    veh.group.visible = false
    scene.add(veh.group)
    const car = { ...row, veh, inputs: inputs.get(row.lineId), route: plan?.route, tags: plan?.route && tagMap(plan), payload: null, s: 0,
      baseColor: '#f59e0b',
      radius: row.plateId === 'pin-rack' ? null : Math.max(0.02, veh.axleY - runwayY(RAIL_PROFILE)) }
    for (const m of model.scene.payloads.mounts || []) if (m.vehicleId === row.id && m.payloadId !== 'none') {
      const face = mountFaces(row.partId).find(f => f.plateId === m.plateId && f.faceId === m.faceId)
      const key='mount:'+JSON.stringify([row.id,m.modelId,m.plateId,m.faceId,m.payloadId])
      const payload = applyModelVisual(createMounted(m.payloadId,face,row.id),visualDefs.get(key))
      if (payload.visual) visuals.set(key,payload.visual)
      veh.mountPayload(payload, { face })
      payloads.set(key,payload)
      car.payload ??= payload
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
      ...item, ...(item.binding || {}), slot:false,
      ...(item.type==='number' && variableById.get(item.variableId)?.iecType==='UDINT' ? {type:'field'} : {}), ...(item.variableId ? { plc: { slotId: item.variableId } } : { plc: undefined })
    })) })
    doc.boards.push({ ...board, templateId, bindings: [] })
  }
  const targetValues = target => {
    const result = {...readings.get(target.owner),...readings.get(target.key)}
    if (Object.hasOwn(result,'currentRfid')) result.tag=result.currentRfid
    return result
  }
  function resolve(target) {
    const data = targetValues(target)
    if (target.mountedOn) {
      const p=payloads.get(target.mountedOn)
      return p && {group:p.group,values:data}
    }
    if (target.equipmentId) {
      const device=devices.get(target.owner || target.key)
      if (!device) return
      const {rig,item}=device
      const group=rig.groups[target.subId] || rig.group
      return {group,values:{...rig.jointValues(),station:item.station,speed:item.speed,mass:item.mass,...data}}
    }
    if (target.station) return { group: stations.get(target.key), values: { state: '已设置', value: target.offset, ...data } }
    if (target.payloadId) {
      const car = cars.get(target.vehicleId)
      return car?.veh.group.visible ? payloadSign(target, payloads.get(target.owner || target.key), data) : null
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
  const focus = createViewerFocus({ cars, stations, targets, controls, camera,
    canvas: renderer.domElement, state: view, invalidate })
  const active = new Set()
  function animate(owner, value, apply, options) {
    const motion = owner.viewerMotion ??= { apply }
    if (motion.to === value) return
    if (pushMotion(motion, value, performance.now(), { ...options, enabled: view.smooth })) {
      active.delete(motion)
      apply(value)
    } else active.add(motion)
  }
  function advance(now) {
    for (const motion of active) {
      motion.apply(sampleMotion(motion, now))
      if (now >= motion.start + motion.duration) {
        motion.duration = 0
        active.delete(motion)
      }
      invalidate()
    }
  }
  function toggleSmooth() {
    view.smooth = !view.smooth
    if (!view.smooth) advance(Infinity)
  }
  function quality(mode) {
    view.quality = mode
    renderer.setPixelRatio(pixelRatio * (mode === 'eco' ? 0.75 : 1))
    invalidate()
  }
  const signLayer = ref(null)
  const signRoot = document.createElement('div')
  signRoot.style.cssText = 'position:absolute;inset:0;pointer-events:none;'
  host.appendChild(signRoot)
  const app = createApp({ render: () => [
    h(SignLayer, { ref: signLayer, stage: host, autoPick: true, doc, targets: model.scene.targets,
      resolve, readAt: binding => values.has(binding.slotId) ? { value: values.get(binding.slotId) } : { status: '等待变量映射' } }),
    h(ViewerTools, { state: view, options: focus.options, onSelect: key => key ? focus.select(key) : fit(),
      onQuality: quality, onSmooth: toggleSmooth })
  ] })
  app.mount(signRoot)

  let disposed = false, raf = 0, last = performance.now(), lastSign = 0
  function fit(kind = 'global') {
    focus.select('')
    const box = new THREE.Box3()
    for (const runtime of runtimes.values()) {
      if (runtime.expandMotionBounds) runtime.expandMotionBounds(box)
      else box.expandByObject(runtime.group)
    }
    for (const {rig} of devices.values()) box.expandByObject(rig.group)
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
    invalidate()
  }
  const observer = new ResizeObserver(() => resize())
  observer.observe(host)
  resize()
  fit()

  function position(car, s) {
    if (!car.route || !Number.isFinite(s)) return
    const route = car.route
    const old = car.s
    car.s = route.rack ? clamp(s, route.margin, route.length - route.margin) : ((s % route.length) + route.length) % route.length
    car.transfer = transferAt(car.inputs, car.s)
    let p
    if (gearLine) {
      p = { ...sampleMapVehicle(route, car.s, WHEEL_SPAN), heading: Math.PI / 2 }
    } else if (route.rack) {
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
    if (car.transfer) {
      const progress = runtimes.get(car.transfer.id)?.progress ?? car.transfer.fromProgress
      Object.assign(p, transferPoint(car.transfer, progress))
    }
    if (gearLine) car.veh.setTravel?.(p.x - GEAR_LINE_ZERO)
    car.veh.group.position.set(p.x * MM, (p.y || 0) * MM, p.z * MM)
    car.veh.group.rotation.set(-(p.pitch || 0), p.heading, 0, 'YXZ')
    car.veh.group.visible = true
    let delta = car.s - old
    if (!route.rack && Math.abs(delta) > route.length / 2) delta -= Math.sign(delta) * route.length
    if (car.radius && delta) car.veh.spinWheels?.(delta * MM / car.radius)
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
    if (!runtime.setProgress) return
    const t = clamp(progress, 0, 1)
    // 同一批反馈可能既报切轨到位又报车已驶离，端点要在本帧对齐，避免车先离轨。
    const endpoint = transferIds.has(runtimeId) && (t === 0 || t === 1)
    animate(runtime, t, p => applyProgress(runtime, runtimeId, p), { limit: endpoint ? 0 : 0.4 })
  }

  function applyProgress(runtime, runtimeId, t) {
    runtime.setProgress(t)
    runtime.progress = t
    // 车位回调可能先于切轨回调。同一里程不重复推送时也要随承载轨运动。
    for (const car of cars.values()) {
      if (car.veh.group.visible && car.transfer?.id === runtimeId) position(car, car.s)
    }
  }

  function setValue(id, raw) {
    const variable = variableById.get(id)
    if (!variable) return false
    const value = raw == null || (variable.iecType!=='STRING' && (raw === '' || raw === 'NaN')) ? null : variable.iecType === 'BOOL' ? flag(raw) : variable.iecType === 'STRING' ? String(raw) : Number.isFinite(Number(raw)) ? Number(raw) : null
    const isRfid = variable.iecType === 'UDINT'
    const stored = isRfid && value != null ? hexTag(value) : value
    if (values.has(id) && Object.is(values.get(id), stored)) return true
    invalidate()
    values.set(id, stored)
    if (isRfid) rawRfid.set(id, value)
    const split = id.lastIndexOf('/'), target = id.slice(0, split), field = id.slice(split + 1)

    let data=readings.get(target)
    if (!data) { data=Object.create(null); readings.set(target,data) }
    data[field]=stored
    visuals.get(target)?.update(data)
    const device=devices.get(target)
    if (device) {
      if (device.rig.groups[field] && value!=null) device.rig.pose(device.item.model.joints.map(j=>data[j.id] ?? 0))
      return true
    }
    if (target.startsWith('vehicle:')) {
      const car = cars.get(target.slice(8))
      if (!car) return true
      if (field === 'routePositionMm') {
        if (value == null) {
          active.delete(car.viewerMotion)
          car.viewerMotion = null
          car.veh.group.visible = false
        } else if (car.route) {
          animate(car, value, s => position(car, s), {
            limit: 300, length: car.route.rack ? 0 : car.route.length, transfers: car.inputs?.transfers
          })
        }
      } else if (field === 'currentRfid' && values.get(target + '/routePositionMm') == null && value != null) {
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
        if (Number.isFinite(tag?.s)) position(car, tag.s)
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

    const t = targets.get(target)
    const p = payloads.get(target) || payloads.get(t?.owner)
    if (p) {
      const car=cars.get(t.vehicleId)
      if (p.setField?.(field,value)) return true
      if (field === 'cargo') { car.veh.setCargoVisible?.(!!value); p.setCargoVisible?.(!!value) }
      else if (field === 'belt') p.setBeltSpeed?.(value || 0)
      else if (field === 'lift' && value != null) p.setLiftProgress?.(clamp(value / LIFT_SPAN_MM, 0, 1))
      else if (['x', 'y', 'z'].includes(field) && value != null) p.setAxes?.({ [field]: value * MM })
      return true
    }
    return !!t
  }

  let nextFrame = 0, meter = last, frames = 0
  function draw(now) {
    if (disposed) return
    raf = requestAnimationFrame(draw)
    if (now < nextFrame - 0.5) return
    const interval = 1000 / (view.quality === 'eco' ? 30 : 60)
    // 保留帧间的小数余量，长时间停顿后从当前帧重新计时。
    nextFrame = (now - nextFrame >= interval ? now : nextFrame) + interval
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now
    advance(now)
    if (focus.update()) invalidate()
    controls.update()
    for (const p of payloads.values()) {
      if (p.update) { p.update(dt); invalidate() }
    }
    if (dirty) {
      camera.updateMatrixWorld()
      detail.update(camera, controls.target, renderer.domElement.clientHeight, view.quality)
      renderer.render(scene, camera)
      dirty = false
      frames++
    }
    if (now - lastSign >= 100) { lastSign = now; signLayer.value?.update(camera) }
    if (now - meter >= 1000) {
      view.fps = Math.round(frames * 1000 / (now - meter))
      frames = 0
      meter = now
    }
  }
  raf = requestAnimationFrame(draw)
  return {
    setValue, fit, resize, update() {},
    inspect() {
      return {
        renderer: 'platform-threejs',
        canvas: [renderer.domElement.width, renderer.domElement.height],
        view: { ...view, target: controls.target.toArray(), distance: controls.getDistance(),
          simplified: detail.count(), interpolating: active.size, calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles, frame: renderer.info.render.frame },
        modules: runtimes.size,
        visibleSigns: host.querySelectorAll('.sign-card').length,
        visuals: Object.fromEntries([...visuals].map(([key,v])=>[key,{id:v.id,parts:v.parts,joints:v.values()}])),
        devices: Object.fromEntries([...devices].map(([key,d])=>[key,d.rig.jointValues()])),
        vehicles: [...cars.values()].map(c => ({
          id: c.id, visible: c.veh.group.visible, position: c.veh.group.position.toArray(),
          rotationY: c.veh.group.rotation.y, routePositionMm: c.s,
          tag: values.get('vehicle:' + c.id + '/currentRfid') ?? null,
          payload: c.payload ? (c.payload.type || null) : null,
          payloadJoints: c.payload?.readings?.() ?? null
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
      focus.dispose()
      active.clear()
      detail.dispose()
      controls.removeEventListener('change', invalidate)
      renderer.domElement.removeEventListener('webglcontextrestored', invalidate)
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
