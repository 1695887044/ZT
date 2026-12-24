import * as T from 'three'
import { RAIL_PROFILE as profile } from '../track-models/railProfile.js'
import { addSweptRail } from '../track-models/curveTrack.js'
import { createRotationTrack } from '../track-models/rotationTrack.js'
import { createDualTransferTrack } from '../track-models/dualTransferTrack.js'
import { createTelescopicTransferTrack } from '../track-models/telescopicTransferTrack.js'
import { createRgvVehicle, createStaticRail } from '../track-models/rgvVehicle.js'
import { createPinRackTrack } from '../track-models/pinRackTrack.js'
import { createRgvPinRackVehicle } from '../track-models/rgvPinRackVehicle.js'
import { createSuspendedRgv, HOIST } from '../track-models/suspendedRgv.js'
import { createTrackAttachment } from '../track-models/trackAttachments.js'
import { createPayload } from '../track-models/payloadRegistry.js'
import {
  PI,
  tangent,
  halfZ,
  fork,
  join,
  gate,
  halfLoop,
  branch,
  loop,
  ringAt,
  branchAt,
  gearAt,
  axlePose,
  railY,
  highY,
  highZ,
  east,
  west,
  gearZ,
  smooth
} from './layout.js'
import { markerParts, mechanismTargets, modelFields } from '../signs/signRegistry.js'
import { mechanismNode, payloadSign, trackValues, attachmentCenter } from '../signs/modelSigns.js'
import { architecture } from './building.js'

// 公用车模为 180 mm 一个单位。场景只在装配边界换算一次，所有位置与距离均为米。
const unit = 0.18
export function buildFactory(scene) {
  const objects=new Map(), targets=[]
  function register(id,name,partId,group,values,options={}) {
    const base={key:'factory:'+id,id,name,partId,fields:modelFields(partId),mode:'timed',moving:false,caption:name+' · '+id,...options}
    targets.push(base,...mechanismTargets(base))
    objects.set(base.key,{group,values})
  }
  const signals = architecture(scene,(id,node,i,j)=>register(id,'工位 '+id,'station',node,
    s=>({state:s.lines[i].busy[j]>s.time?'加工中':'空闲'}))),
    updates = [],
    details = [],
    nodes = new Map()
  let bodyMarks
  const cube = new T.BoxGeometry(),
    mats = new Map()
  function mat(color) {
    if (!mats.has(color))
      mats.set(color, new T.MeshStandardMaterial({ color, metalness: 0.23, roughness: 0.48 }))
    return mats.get(color)
  }
  function place(parent, obj, x, y, z, angle = 0, k = 1) {
    parent.add(obj)
    obj.position.set(x, y, z)
    obj.rotation.y = angle
    obj.scale.multiplyScalar(k)
    return obj
  }
  const part = (parent, x, y, z, w, h, d, color) => {
    const item = place(parent, new T.Mesh(cube, mat(color)), x, y, z)
    item.scale.set(w, h, d)
    return item
  }
  const rail = mat(0xd1dfe7),
    groove = mat(0x36516a),
    blue = 0x208bce,
    dark = 0x233849,
    yellow = 0xffae2e
  function sweep(at, start, end) {
    const group = place(scene, new T.Group(), 0, railY, 0, 0, unit)
    const n = Math.ceil((end - start) / 0.08)
    const samples = Array.from({ length: n + 1 }, (_, i) => {
      const p = at(start + ((end - start) * i) / n)
      return { x: p.x / unit, z: p.z / unit, nx: Math.cos(p.yaw), nz: -Math.sin(p.yaw) }
    })
    addSweptRail(group, profile, samples, rail, groove, mat(blue))
    const mid=samples[Math.floor(n/2)]
    register((at===ringAt?'ring-':'branch-')+Math.round(start*1000),'固定轨道','rail',group,
      ()=>({state:'固定轨道',length:Math.round((end-start)*1000)}),{center:[mid.x,0,mid.z]})
  }
  const cuts = [
    [gate - 0.6, gate + 0.6],
    [fork - 0.204, fork + 0.501],
    [join - 0.501, join + 0.204],
    [halfLoop + gate - 0.6, halfLoop + gate + 0.6]
  ]
  let at = 0
  for (const [a, b] of cuts) {
    sweep(ringAt, at, a)
    at = b
  }
  sweep(ringAt, at, loop)
  const offset = (0.3 * PI) / 2 + 0.1522
  sweep(branchAt, offset, branch - offset)
  for (let i = 0; i < 2; i++) {
    const sw = createRotationTrack(profile, { hand: i ? 'left' : 'right' })
    place(scene, sw.group, (i ? join : fork) - tangent, railY, -halfZ, i ? PI / 2 : 0, unit)
    const transfer = i
      ? createTelescopicTransferTrack({ length: 1200, servoTravel: 780, cylinderTravel: 540 })
      : createDualTransferTrack(profile, { length: 1200, pitch: 780 })
    const sign = i ? -1 : 1,
      x = -3.1 * sign,
      z = -halfZ * sign
    place(scene, transfer.group, x, railY, z, (sign * PI) / 2, unit)
    const line=i?'B':'A'
    register(line+'-SW','旋转切轨','track-rotation-'+(i?'left':'right'),sw.group,s=>trackValues('track-rotation-left',{},s.switches[i].mode))
    register(line+'-TR',line+' 线切轨',i?'track-telescopic-transfer':'track-dual-transfer',transfer.group,s=>({
      state:s.lines[i].owner?'占用':'空闲',progress:Math.round(s.lines[i].servo*100),servo:Math.round(s.lines[i].servo*780),cylinder:Math.round(s.lines[i].cylinder*540)
    }))
    for (const [kind, pos] of [
      ['mark', 0],
      ['rfid', -0.37],
      ['qrcode', 0.34],
      ['photoelectric', -0.22]
    ]) {
      const obj=place(
        transfer.mainRail,
        createTrackAttachment(kind, { id: (i ? 'B' : 'A') + '-01', side: 'right' }),
        0,
        0,
        pos / unit
      )
      const name=({rfid:'RFID',mark:'Mark',qrcode:'二维码',photoelectric:'光电'})[kind]
      register(line+'-01-'+kind,line+'-01 '+name,markerParts[kind],obj,()=>({state:'已安装',id:line+'-01',offset:Math.round(600+pos*1000)}))
    }
    const beacon = part(scene, x - 0.83, 1, z, 0.11, 0.16, 0.11, blue)
    part(scene, x - 0.83, 0.46, z, 0.05, 0.92, 0.05, dark)
    updates.push((s) => {
      sw.setProgress(s.switches[i].mode)
      const l = s.lines[i]
      if (i) transfer.setTravel(l.servo, l.cylinder)
      else transfer.setProgress(l.servo)
      beacon.material = mat(!i && s.flags.lock ? 0xff3322 : l.owner ? yellow : 0x00da9a)
    })
  }
  // 直段按 12 mm 销距拼成小段。近景只实例化局部上下销排，远景保留截面。
  const templates = new Map()
  function rack(parent, length, moving = false) {
    const group = place(parent, new T.Group(), 0, 0, 0)
    const low = place(group, new T.Group(), 0, 0, 0)
    part(low, 0, 0.057, 0, 0.05, 0.052, length, dark)
    for (const k of [-1, 1]) part(low, 0, 0.057 + 0.04 * k, 0, 0.077, 0.027, length, moving ? blue : 0xb7c4d0)
    part(low, 0.029, 0.097, 0, 0.009, 0.017, length, yellow)
    const key = length + '-' + moving
    details.push({
      group,
      low,
      radius: 2.65,
      make: () => {
        if (!templates.has(key))
          templates.set(
            key,
            createPinRackTrack(Math.round(length * 1000), {
              moving,
              pinCount: Math.round((length * 1000) / 12)
            })
          )
        return place(group, templates.get(key).clone(), 0, 0.057, 0, 0, unit)
      }
    })
    return group
  }
  for (const [i, sign] of [1, -1].entries()) {
    const line = place(scene, new T.Group(), 0, railY, -sign * gearZ, i ? PI : 0)
    for (const side of [-1, 1]) {
      for (let j = -6; j <= 6; j++) {
        const len = j === 0 ? 1.188 : 1.104
        const tile = rack(line, len)
        tile.position.set(j * 1.104 + Math.sign(j) * 0.042, 0, side * 0.125)
        tile.rotation.y = PI / 2
        register([i?'B':'A',side,j].join('/'),'直轨','track-pin-rack',tile,()=>({state:'固定轨道',length:Math.round(len*1000)}))
      }
      const bridge = rack(line, 0.466, true)
      bridge.rotation.y = PI / 2
      register((i?'B':'A')+(side>0?'东':'西'),'端头切轨','track-end-transfer',bridge,s=>trackValues('track-end-transfer',{pitch:250},s.lines[i].bridges[side===1?0:1]))
      bridge.position.x = side * 7.452
      updates.push((s) => {
        bridge.position.z = 0.25 * (s.lines[i].bridges[side === 1 ? 0 : 1] - 0.5)
      })
    }
  }
  const short = place(scene, new T.Group(), east, railY, -0.255)
  for (const k of [-1, 1]) {
    const g=rack(short,1.2)
    g.position.z=k*.6
    register('Q/'+k,'质检直轨','track-pin-rack',g,()=>({length:1200,state:'固定轨道'}))
  }
  const overhead = createStaticRail(profile, { lengthMm: 27600, flow: false, materials: { rail, groove } })
  place(scene, overhead.group, 0, highY, highZ, PI / 2, unit)
  const hoist = createSuspendedRgv()
  place(scene, hoist.group, east, highY, highZ, PI / 2, unit)
  const sky = place(scene, new T.Group(), 0, highY, highZ)
  nodes.set('H01', sky)
  register('H-rail','天车轨道','track-straight',overhead.group,()=>({length:27600,state:'固定轨道'}))
  register('H01','倒吊天车','rgv-suspended',hoist.group,s=>({state:s.hoist.state,load:Number(!!s.hoist.box),...hoist.getHoist()}),{moving:true})
  const suspended = part(hoist.payloadMount, 0, -0.34, 0, 1, 0.68, 1.16, 0x4c94b8)
  // 以吊板下放到位时的箱底定接驳台上限，保留地面交接高度（米）。
  const toteHeight = suspended.scale.y * unit
  const dockY = hoist.payloadMount.getWorldPosition(new T.Vector3()).y - HOIST.travel / 1000 - toteHeight
  const lowerY = 1.1227
  const lifts = [east, west].map((x) => {
    const table = place(scene, new T.Group(), x, 0, highZ)
    part(table, 0, -0.068, 0, 0.6, 0.08, 0.46, dark)
    part(table, 0, -0.014, 0, 0.51, 0.028, 0.42, yellow)
    const tote = part(table, 0, toteHeight / 2, 0, 0.209, toteHeight, 0.18, 0x4c94b8)
    register(x===east?'H-E':'H-W','升降接驳台','dock',table,()=>({state:tote.visible?'有料':'空闲',value:Math.round(table.position.y*1000)}))
    return { table, tote }
  })
  updates.push((s) => {
    sky.position.x = hoist.group.position.x = s.hoist.x
    hoist.setDropMm(s.hoist.drop)
    suspended.visible = !!s.hoist.box
    const t = s.hoist.t
    for (const [i, start] of [2.25, 12.75].entries()) {
      const { table, tote } = lifts[i]
      const u = t - start
      table.position.y = T.MathUtils.lerp(dockY, lowerY, smooth(u / 2.3) - smooth((u - 4) / 2.3))
      tote.visible = i ? t >= 11.6 && t < 15.5 : !!s.empty.length && (t < 1.1 || t > 6)
    }
  })
  // 远景车辆共用几何。近景按视距创建原车模，后续在同一实例上更新。
  function vehicle(id, read, main = false) {
    const root = place(scene, new T.Group(), 0, railY, 0)
    nodes.set(id, root)
    const low = place(root, new T.Group(), 0, 0, 0),
      len = main ? 0.46 : 0.23
    part(low, 0, 0.1, 0, 0.21, 0.087, len, 0xf1f6fc)
    part(low, 0, 0.143, 0, 0.19, 0.016, len * 0.8, dark)
    for (const k of [-1, 1]) part(low, 0, 0.11, k * len * 0.5, 0.133, 0.04, 0.015, blue)
    const deck = main ? part(low, 0, 0.19, 0, 0.19, 0.086, 0.35, 0x506479) : null
    const cargo = place(root, new T.Group(), 0, 0.16, 0),
      w = main ? 0.316 : 0.19
    const box = part(cargo, 0, 0.069, 0, 0.156, 0.133, w, 0xeb982d)
    part(cargo, 0, 0.14, 0, 0.17, 0.015, w + 0.013, dark)
    part(cargo, 0, 0.15, 0, 0.118, 0.009, w * 0.76, 0xf3b746)
    for (const side of [-1, 1]) {
      part(cargo, 0.079 * side, 0.071, 0, 0.003, 0.045, 0.089, 0xf8f4e8)
      for (const dz of [-0.024, -0.011, -0.004, 0.012, 0.024])
        part(cargo, 0.081 * side, 0.071, dz, 0.002, 0.029, 0.004, dark)
    }
    const detail = {
      id,
      group: root,
      low,
      radius: main ? 5.6 : 3.2,
      make: () => {
        const options = { cargo: false, screenText: id.slice(1) }
        const v = main ? createRgvVehicle(profile, options) : createRgvPinRackVehicle(options)
        v.setBodyMarks(bodyMarks, id)
        if (main) v.mountPayload(createPayload('lift_dual_belt', { liftUp: false }))
        detail.vehicle = v
        return place(root, v.group, 0, 0, 0, 0, unit)
      }
    }
    register(id,id,main?'rgv-dual':'rgv-pin-rack',root,s=>{
      const [c]=read(s)
      return {state:c.state,load:Number(!!c.box),zone:c.box?.id}
    },{moving:true})
    if (main) register(id+'-load',id+' 顶升双皮带','payload-lift-dual-belt',deck,s=>{
      const [c]=read(s)
      return {state:c.box?'有料':'空闲',cargo:!!c.box,progress:Math.round((c.lift||0)*100)}
    },{detailId:id})
    details.push(detail)
    updates.push((s, dt) => {
      const [c, p, distance] = read(s)
      root.position.set(p.x, railY, p.z)
      root.rotation.y = p.yaw
      cargo.visible = !!c.box
      box.material = mat(c.box?.done ? 0x119d93 : c.box?.urgent ? 0xf44d35 : 0xeb982d)
      cargo.position.y = main ? 0.237 + 0.0504 * (c.lift || 0) : 0.145
      if (deck) deck.position.y = 0.19 + 0.05 * (c.lift || 0)
      cargo.position.x = 0
      if (main && c.wait > 0) {
        const unloading = c.action === 'unload'
        const u = unloading ? smooth(1 - c.wait / 1.35) : smooth(c.wait / 1.4)
        cargo.position.x = 2.01 * u
        cargo.position.y += 0.05 * Math.min(1, u * 6)
      }
      if (c.dock && c.belt) {
        const t = c.dock.t - (c.dock.sign > 0 ? 1.1 : 2.2)
        cargo.position.x =
          (c.belt === 1 ? smooth((t - 0.45) / 1.2) : 1 - smooth((t - 1.8) / 1.2)) *
          (c.dock.sign > 0 ? 1.72 : 1.18)
        cargo.position.y -= 0.135 * smooth((cargo.position.x - (c.dock.sign > 0 ? 1.46 : 0.92)) / 0.26)
      }
      const v = detail.vehicle
      if (v && v.group.visible) {
        v.setLampColor(c.state === '故障停车' ? 0xf33428 : c.speed === 0 ? yellow : 0x19d4c0)
        if (main) {
          v.setSteer(p.front, p.rear)
          v.spinWheels((distance - (detail.last ?? distance)) / 0.03474)
          const belt = v.getPayload()
          belt.setLiftProgress(c.wait > 0 ? Math.min(1, cargo.position.x * 3) : c.lift || 0)
          belt.setBeltSpeed(c.wait > 0 ? (c.action === 'unload' ? 1 : -1) : c.belt || 0)
          belt.update(dt)
        } else v.setTravel(distance * 1000)
      }
      detail.last = distance
    })
  }
  for (let i = 0; i < 8; i++)
    vehicle(
      'R0' + (i + 1),
      (s) => {
        const c = s.ring[i]
        return [c, axlePose(c, s.switches), c.meters]
      },
      true
    )
  for (const [i, name] of ['A', 'B'].entries())
    for (let j = 0; j < 11; j++)
      vehicle(name + String(j + 1).padStart(2, '0'), (s) => {
        const l = s.lines[i],
          c = l.cars[j],
          p = gearAt(c.s, l.sign)
        return [c, p, p.x * l.sign + 0.006]
      })
  vehicle('Q01', (s) => [s.rack, { x: east, z: s.rack.z, yaw: 0 }, s.rack.z + 0.255])
  const pos = new T.Vector3()
  // 移动部件不参与厂房的静态阴影烘焙。
  scene.traverse((o) => {
    if (!o.isInstancedMesh) o.castShadow = false
  })
  scene.updateMatrixWorld(true)
  function setBodyMarks(next) {
    bodyMarks = next
    hoist.setBodyMarks(next, 'H01')
    for (const d of details) d.vehicle?.setBodyMarks(next, d.id)
  }
  return {
    nodes, targets,
    resolveSign(t,s) {
      const obj=objects.get(t.owner || t.key)
      if (!obj) return
      const values=obj.values(s)
      if (t.detailId) {
        const detail=details.find(d=>d.id===t.detailId)
        if (detail?.object?.visible) return payloadSign(t,detail.vehicle.getPayload(),values)
        return {group:obj.group,values,raise:0}
      }
      const group=t.subId==='bridge'?obj.group:mechanismNode(obj.group,t.subId)
      const point=t.partId.startsWith('attachment-') ? attachmentCenter(group) : t.center && group.localToWorld(new T.Vector3(...t.center))
      return {group,values,point,raise:t.moving ? .16 : 0}
    },
    setBodyMarks,
    update(s, dt, camera) {
      signals(s)
      for (const update of updates) update(s, dt)
      for (const d of details) {
        const close = d.group.getWorldPosition(pos).distanceTo(camera.position) < d.radius
        if (close && !d.object) d.object = d.make()
        d.low.visible = !close
        if (d.object) d.object.visible = close
      }
    }
  }
}
