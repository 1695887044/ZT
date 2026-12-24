import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createRgvVehicle } from '../components/track-models/rgvVehicle.js'
import { createRgvPinRackVehicle } from '../components/track-models/rgvPinRackVehicle.js'
import { MM, RAIL_PROFILE } from '../components/track-models/railProfile.js'
import { transferScene } from './transfer.js'
import { makePayload } from './runtime.mjs'
import { deck } from './model.js'
import { createAssembly } from './assembly.js'
import { resolveEquipmentSign } from './signs.js'
import { createPicking } from './picking.js'

const vec = () => new T.Vector3()
function dispose(group) {
  group.traverse(m => {
    m.geometry?.dispose()
    for (const mat of [m.material].flat()) { mat?.map?.dispose(); mat?.dispose() }
  })
  group.clear()
}
function marker(rig, point, joint, geometry, color) {
  const mesh = new T.Mesh(geometry,new T.MeshBasicMaterial({ color, transparent:true, opacity:.46, depthWrite:false }))
  mesh.position.fromArray(point)
  rig.groups[joint].add(mesh)
  return mesh
}
function conveyor(rig, item) {
  const size = rig.bounds.getSize(vec()), rollers = [], belt = item.drive === 'belt'
  if (item.drive === 'fixed') return () => {}
  const n = Math.max(3,Math.min(38,Math.round(size.z/20))), pitch = size.z/n
  const base = new T.Group()
  base.position.copy(rig.bounds.getCenter(vec())).add(rig.root.position)
  base.position.y += size.y/2
  rig.group.add(base)
  rig.conveyor=base
  if (belt) base.add(new T.Mesh(new T.BoxGeometry(size.x*.84,2,size.z),new T.MeshStandardMaterial({color:0x1b364a})))
  for (let i=0;i<n;i++) {
    const geo = belt ? new T.BoxGeometry(size.x*.82,1,3) : new T.CylinderGeometry(pitch*.45,pitch*.45,size.x*.88,18).rotateZ(Math.PI/2)
    const m = new T.Mesh(geo,new T.MeshStandardMaterial({color:belt ? 0x4296b0 : 0xb2c5d3, metalness:.35}))
    base.add(m)
    m.position.set(0,belt ? 1.5 : 1-pitch*.45, (i+.5)*pitch-size.z/2)
    rollers.push(m)
  }
  return distance => rollers.forEach((m,i) => {
    if (belt) m.position.z = ((i+.5)*pitch + distance)%size.z-size.z/2
    else m.rotation.x = distance/(pitch*.45)
  })
}
export function createStage(host, getState, { status, select, commit, picked, report, advance, updateSigns }) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(34,1,.2,100000)
  const renderer = new T.WebGLRenderer({ alpha:true, antialias:true })
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  host.append(renderer.domElement)
  const controls = new OrbitControls(camera,renderer.domElement)
  controls.zoomToCursor = true
  const grid = new T.GridHelper(3000,60,0x94acc5,0xbed1df)
  grid.material.transparent = true
  grid.material.opacity = .32
  scene.add(grid,new T.HemisphereLight(0xffffff,0xd9eaff,1.9))
  for (const [x,y,z,k] of [[2,6,3,2.05],[-4,3,-2,1.3]]) {
    const light = new T.DirectionalLight(0xffffff,k)
    light.position.set(x,y,z)
    scene.add(light)
  }
  let sim, frame, last=0, lastStatus=0, elapsed=0, group, rows=[], needsRender=true, drag
  const invalidate = () => { needsRender=true }
  const assembly = createAssembly({ scene,camera,canvas:renderer.domElement,controls,invalidate,commit,report })
  const picking = createPicking({ scene,invalidate })
  const selected = id => rows.find(r=>r.item.model.id===id)
  const resize = new ResizeObserver(() => {
    const w=host.clientWidth, h=host.clientHeight
    if (!w || !h) return
    // 侧栏收放使画布在横向与纵向之间切换时，沿原视线保留用户的取景比例和观察中心。
    const ratio = Math.min(1,camera.aspect) / Math.min(1,w/h)
    if (ratio !== 1) {
      camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target)
      camera.far = Math.max(camera.far,camera.position.distanceTo(controls.target)*8)
    }
    camera.aspect = w/h
    camera.updateProjectionMatrix()
    renderer.setSize(w,h)
    needsRender=true
  })
  resize.observe(host)
  controls.addEventListener('change',() => { needsRender=true })
  function fit(single=false,index=-1) {
    const row = single ? selected(getState().active) : null
    const part = row?.rig.meshes[index]
    const bounds = new T.Box3().setFromObject(part || row?.node || group)
    const center = bounds.getCenter(vec()), size = Math.max(part ? 2 : 120,bounds.getSize(vec()).length())
    camera.aspect = host.clientWidth/host.clientHeight || 1
    const distance = size*.57/Math.tan(camera.fov*Math.PI/360)/Math.min(1,camera.aspect)
    camera.position.copy(center).addScaledVector(new T.Vector3(.63,.72,1.55).normalize(),distance)
    camera.far = Math.max(1e5, distance*8)
    camera.updateProjectionMatrix()
    controls.target.copy(center)
    controls.update()
    needsRender=true
  }
  const down = e => { drag = [e.clientX,e.clientY] }
  const up = e => {
    const start = drag
    drag = null
    if (!start || e.button!==0 || assembly.busy || Math.hypot(e.clientX-start[0],e.clientY-start[1])>4) return
    const rect = host.getBoundingClientRect(), ray = new T.Raycaster()
    ray.setFromCamera({ x:2*(e.clientX-rect.left)/rect.width-1, y:1-2*(e.clientY-rect.top)/rect.height },camera)
    const hit = ray.intersectObjects(rows.flatMap(r=>r.rig.meshes),false)[0]
    const { active, pick } = getState()
    if (pick) {
      try {
        const result = picking.preview(hit,selected(active),pick.kind)
        picked({ ...result, index:hit.object.userData.partIndex })
      } catch(e) { picked(null); report(e.message) }
    } else if (hit) select(hit.object.userData.id,hit.object.userData.partIndex)
  }
  renderer.domElement.addEventListener('pointerdown',down)
  renderer.domElement.addEventListener('pointerup',up)
  function rebuild(data, zoom) {
    const next = new T.Group(), transfer = transferScene(data.mode), parts = []
    try {
      for (const item of data.items) {
        const { kind, model } = item, load = kind==='load'
        const def = makePayload(model,!load)
        const rig = def.create({ THREE:T, mm:1, plate:load ? deck(model) : null })
        const node = new T.Group()
        const size = rig.bounds.getSize(vec()), offset = rig.bounds.getCenter(vec()).add(rig.root.position)
        node.add(rig.group)
        next.add(node)
        node.position.fromArray(item.position)
        node.rotation.set(...item.rotation.map(T.MathUtils.degToRad))
        rig.meshes.forEach(m => { m.userData.id=model.id })
        const row = { item, node, rig, def }
        parts.push(row)
        if (load) {
          const options = { cargo:false, screenText:'01' }
          const car = model.host === 'rgv-dual' ? createRgvVehicle(RAIL_PROFILE,options) : createRgvPinRackVehicle(options)
          row.car = car
          car.group.scale.setScalar(1/MM)
          node.add(car.group)
          rig.group.position.copy(car.payloadMount.position).multiplyScalar(1/MM)
          const { point, joint } = item.grip
          transfer.grips.set(model.id,marker(rig,point,joint,new T.SphereGeometry(9),0x26bb89))
        } else if (kind==='dock') {
          for (const slot of item.slots) {
            const [w,,d] = slot.size
            const point = marker(rig,slot.point,slot.joint,new T.BoxGeometry(w,5,d),0x00bdaa)
            transfer.slots.set(slot.id,{ ...slot, dock:item, node:point })
          }
          rig.meshes.forEach(transfer.surface)
          row.drive = conveyor(rig,item)
          row.conveyor=rig.conveyor
        } else transfer.add(item,node,size,offset)
      }
      for (const item of data.items) if (item.slot) transfer.initial(item.model.id,item.slot)
    } catch (e) { parts.forEach(r=>r.car?.dispose()); dispose(next); throw e }
    assembly.sync(null,-1,'select',false)
    picking.clear()
    if (group) { scene.remove(group); rows.forEach(r=>r.car?.dispose()); dispose(group) }
    group = next
    rows = parts
    sim = transfer
    elapsed=0
    scene.add(group)
    if (zoom) fit()
    lastStatus=0
    needsRender=true
  }
  function paint() {
    const { active,index,tool,snap,viewAxis } = getState()
    const row = selected(active)
    assembly.sync(row,index,tool,snap)
    picking.show(row,viewAxis)
    for (const r of rows) r.rig.meshes.forEach((m,i) => m.material.emissive.setHex(active===r.item.model.id && index===i ? 0x105195 : 0))
    needsRender=true
  }
  function draw(now) {
    frame = requestAnimationFrame(draw)
    if (!sim || document.hidden) return
    const dt = Math.min(.05,(now-last)/1000)
    last = now
    const { play, poses, mode, paused, running }=getState()
    const failed = running && advance(dt)==='error'
    if (!paused) elapsed+=dt
    const moving = [...sim.boxes.values()].some(b => b.moving)
    if (needsRender || running || !paused && (play || moving || mode==='physics')) {
      for (const r of rows) {
        const m = r.item.model
        r.rig.pose(m.joints.map((j,i)=>play ? r.def.cycle(j,i,elapsed) : poses[m.id]?.[j.id] || 0))
        if (r.drive && [...sim.boxes.values()].some(b=>b.moving?.dock===r.item)) r.drive(elapsed*r.item.speed)
      }
      sim.step(paused || failed ? 0 : dt)
      renderer.render(scene,camera)
      needsRender=false
    }
    updateSigns?.(camera)
    if (now-lastStatus>150 || running && !getState().running) { status(sim); lastStatus=now }
  }
  frame = requestAnimationFrame(draw)
  return { resolveSign:t=>resolveEquipmentSign(t,selected(t.equipmentId),sim), rebuild, fit, paint, invalidate, get sim(){ return sim }, dispose() {
    cancelAnimationFrame(frame)
    resize.disconnect()
    assembly.dispose()
    picking.dispose()
    controls.dispose()
    rows.forEach(r=>r.car?.dispose())
    dispose(scene)
    renderer.dispose()
    renderer.domElement.remove()
  } }
}
