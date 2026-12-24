/**
 * 部件库模型适配层：把既有工厂包装成统一的"展示实例"接口，供 PartsLibraryView 使用。
 *
 * 统一接口（所有实例）：
 *   id            目录 id
 *   root          THREE.Group，可直接加入舞台场景（工厂自身 root 挂在其下）
 *   isMoving()    是否仍在推进（RAF 每帧据此决定是否调用 update）
 *   update(dt)    时间步进（秒）
 *   getControls() 动作按钮 [{ id, label, disabled, tone }] 或带 options 和 value 的选择框
 *   invoke(id, value?) 触发动作 → { accepted, reason? }
 *   getStatus()   状态读数 { text, detail, progress?, warning? }
 *   dispose()     幂等：从父节点摘除并释放几何/材质/纹理
 *
 * 仅前端展示：不读写 store、不调用调度或设备接口，不复制任何几何。
 */
import * as THREE from 'three'
import { MM, RAIL_PROFILE } from '../components/track-models/railProfile.js'
import { createStaticRail, createRgvVehicle } from '../components/track-models/rgvVehicle.js'
import { createRgvSingleHeadVehicle } from '../components/track-models/rgvSingleHeadVehicle.js'
import { createRgvPinRackVehicle, PIN_DRIVE } from '../components/track-models/rgvPinRackVehicle.js'
import { createSuspendedRgv, HOIST } from '../components/track-models/suspendedRgv.js'
import { createSideMountedRgv, SIDE_RGV, sidePacket } from '../components/track-models/sideMountedRgv.js'
import { createPayload, getPayloadDef, LIFT_MIN, LIFT_MAX } from '../components/track-models/payloadRegistry.js'
import { acceptsPayload } from '../components/track-models/vehicleMounts.js'
import { createPluginInstance } from '../components/payloads/pluginHost.js'
import { applyPreviewReading } from './previewPayloads.js'
import { TRACK_MODULES, straightRiseMm } from '../components/track-models/trackRegistry.js'
import { createLiftTrack } from '../components/track-models/liftTrack.js'
import { createFlipTrack } from '../components/track-models/flipTrack.js'
import { createServoThreeWayTrack } from '../components/track-models/servoThreeWayTrack.js'
import { createTelescopicTransferTrack } from '../components/track-models/telescopicTransferTrack.js'
import { createPinRackTrack, PIN_RACK, setRackCutaway } from '../components/track-models/pinRackTrack.js'
import { createRackAttachment, defaultRackMarkers, rackMarkerError, RACK_LENGTH } from '../components/track-models/pinRackAttachments.js'
import { createTrackAttachment } from '../components/track-models/trackAttachments.js'
import {
  flipInMotion, flipStatusView, nextFlipAction, recordFlipFlow
} from '../components/track-models/flipView.js'
import { getPart } from './catalog.js'

/** 小车/载荷展示时下方垫的直轨长度（mm），与翻转轨工字轨同长，便于对比比例。 */
export const PARTS_RAIL_LENGTH_MM = 1720
import { DEFAULT_FLIP_TRACK_LENGTH_MM, PARTS_MIN_TRACK_LENGTH_MM, TRACK_SPECS, formatNumber, signedMm } from './partSpecs.js'
export { DEFAULT_FLIP_TRACK_LENGTH_MM, PARTS_MIN_TRACK_LENGTH_MM, RGV_VEHICLE_LENGTH_MM, listBuildablePartIds } from './partSpecs.js'

/** 切换类轨道动画时长（秒）。提升轨使用工厂 config.durationSec（2.8 s）。 */
export const PARTS_SWITCH_DURATION_SEC = 1.1

/** 按注册表各参数的 min/max 校验；不修改共享 resolveParams 的地图默认行为。 */
function resolveTrackParams(def, requested = {}) {
  const params = {}
  for (const [key, spec] of Object.entries(def.params || {})) {
    const raw = requested[key]
    const value = raw === undefined ? spec.default : Number(raw)
    if (!Number.isFinite(value)) {
      throw new TypeError(`${spec.label || key} 必须是有限数值`)
    }
    if (value < spec.min || value > spec.max) {
      throw new RangeError(`${spec.label || key} 必须在 ${spec.min}..${spec.max} 内`)
    }
    params[key] = value
  }
  return params
}

/** 翻转轨状态 → 界面文案（只用"工字轨上方/下方"口径）。 */
export const FLIP_STATE_LABELS = Object.freeze({
  topReady: '工字轨上方 · 待命',
  flipping: '翻转中（工字轨上方 → 工字轨下方）',
  invertedReady: '工字轨下方 · 倒挂到位（夹持）',
  invertedFree: '工字轨下方 · 已解锁',
  undersideExiting: '工字轨下方 · 送出中',
  undersideOut: '工字轨下方 · 远端停稳',
  undersideReturning: '工字轨下方 · 回座中',
  returning: '逆序回转中（工字轨下方 → 工字轨上方）'
})

/** 翻转轨流程步骤 → 按钮文案。 */
export const FLIP_ACTION_LABELS = Object.freeze({
  START_FLIP: '翻转 180°',
  RELEASE: '放车解锁',
  DRIVE: '下方送出（−Z）',
  RETURN: '下方回座（+Z）',
  ATTACH: '收车锁定',
  RETURN_FLIP: '逆序回转回上方'
})

function disposeTree(root) {
  const geometries = new Set()
  const materials = new Set()
  root.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose()
    if (obj.geometry) geometries.add(obj.geometry)
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const mat of mats) materials.add(mat)
  })
  for (const geometry of geometries) geometry.dispose?.()
  for (const material of materials) {
    if (material.map && material.map.isTexture) material.map.dispose?.()
    material.dispose?.()
  }
}

/** 平滑通道：以 smoothstep 从当前值过渡到目标值，按剩余距离缩放时长。 */
function createTween({ from = 0, duration = PARTS_SWITCH_DURATION_SEC } = {}) {
  let value = from
  let target = from
  let origin = from
  let elapsed = duration
  let span = duration
  return {
    get value() { return value },
    get target() { return target },
    get moving() { return elapsed < span },
    /** 以基础时长 duration 乘以剩余距离比例启动过渡；目标相同则忽略。 */
    to(next, base = duration) {
      const goal = Number(next)
      if (!Number.isFinite(goal) || goal === target) return false
      origin = value
      target = goal
      elapsed = 0
      span = Math.max(0.05, base * Math.max(0.15, Math.abs(goal - value)))
      return true
    },
    tick(dt) {
      if (elapsed >= span) return false
      elapsed = Math.min(span, elapsed + dt)
      const k = elapsed / span
      const eased = k * k * (3 - 2 * k)
      value = elapsed >= span ? target : origin + (target - origin) * eased
      return true
    }
  }
}

function createStaticRailGroup() {
  const rail = createStaticRail(RAIL_PROFILE, { lengthMm: PARTS_RAIL_LENGTH_MM, flow: false })
  rail.group.name = 'parts-static-rail'
  return rail
}


function wrapStatic(id, root, parts) {
  let disposed = false
  return {
    id,
    root,
    isMoving: () => false,
    update: () => {},
    getControls: () => [],
    invoke: () => ({ accepted: false, reason: '静态模型没有动作' }),
    getStatus: () => ({ text: '静态展示', detail: '可拖拽旋转、滚轮缩放查看细节' }),
    dispose() {
      if (disposed) return
      disposed = true
      root.removeFromParent()
      for (const part of parts) part?.dispose?.()
      root.clear()
    }
  }
}

// ---------------------------------------------------------------- 安装附件

function buildAttachment(part) {
  const root = new THREE.Group()
  root.name = `parts-${part.id}`
  const attachment = createTrackAttachment(part.attachmentKind)
  root.add(attachment)
  let referenceRail = null
  let mounted = false
  const instance = wrapStatic(part.id, root, [{ dispose: () => {
    disposeTree(attachment)
    if (referenceRail) disposeTree(referenceRail.group)
  } }])
  instance.getControls = () => [{ id: 'view-mount', label: mounted ? '只看附件' : '查看安装位置', disabled: false, tone: 'default' }]
  instance.invoke = (action) => {
    if (action !== 'view-mount') return { accepted: false, reason: '未知查看操作' }
    if (!referenceRail) {
      referenceRail = createStaticRail(RAIL_PROFILE, { lengthMm: 220, flow: false })
      referenceRail.group.name = 'attachment-reference-rail'
    }
    mounted = !mounted
    if (mounted) root.add(referenceRail.group)
    else referenceRail.group.removeFromParent()
    return { accepted: true }
  }
  instance.getStatus = () => ({
    text: mounted ? '安装附件 · 轨道安装示意' : '安装附件 · 单件静态展示',
    detail: `${mounted ? '220 mm 短轨展示实际安装位置' : '可切换查看轨道安装位置'} · 与地图共用模型 · ${part.attachmentKind === 'mark' ? '沿轨 30 + 1 + 30 mm，其余尺寸暂定' : part.attachmentKind === 'photoelectric' ? '侧边锁装，光学窗口向上检测车头 / 车板；尺寸暂定' : '外形与未确认尺寸为演示参考'}`
  })
  return instance
}

// ---------------------------------------------------------------- 小车

// 车辆继续负责安装面校验和释放。装卸只替换选中面的实例，保留行走、升降与车身标识。
function withVehicleMounts(view, car) {
  let selected = 0
  const slots = car.mountFaces.map(face => ({ face, action: null, packet: null, failure: '' }))
  function slot(i) {
    if (!Number.isInteger(i) || !slots[i]) throw Error('安装面无效')
    return slots[i]
  }
  const current = () => slots[selected].action
  const locked = () => !!slots[selected].packet && (slots[selected].packet.source !== 'manual' || !slots[selected].packet.ready)
  return {
    ...view,
    signVehicle: car,
    selectFace(i) { slot(i); selected = i },
    setPayloadPacket(packet, def, i = selected) {
      const s = slot(i), { face } = s
      if (def === null) {
        car.unmountPayload({ face })
        Object.assign(s, { action: null, packet: null, failure: '' })
        return null
      }
      const builtin = getPayloadDef(def?.id)
      if (!def || !acceptsPayload(face, def.id, builtin ? 'payloadMount' : def.anchor)) throw Error('负载与安装面不匹配')
      const old = car.getPayload(face)
      if (old && old.def === (builtin || def) && !s.failure) {
        s.packet = packet
        if (builtin) applyPreviewReading(old, packet)
        else old.update(0)
        return null
      }
      const next = { face, packet, failure: '' }
      const payload = builtin ? createPayload(def.id) : createPluginInstance(def, view.id, face,
        () => next.packet, message => { next.failure = message })
      if (!payload) throw Error(next.failure || '无法创建负载')
      try {
        if (builtin) applyPreviewReading(payload, packet)
        else payload.update(0)
        if (next.failure) throw Error(next.failure)
        next.action = builtin ? builtinControls(view.id, view.root, payload) : payload
        car.mountPayload(payload, { face })
        slots[i] = next
        return payload.group
      } catch (e) { payload.dispose(); throw e }
    },
    isMoving: () => view.isMoving() || slots.some(s => s.packet?.ready !== false && s.action?.isMoving()),
    update(dt) {
      view.update(dt)
      for (const s of slots) if (s.packet?.ready !== false && s.action?.isMoving()) s.action.update(dt)
    },
    getControls: () => [...view.getControls(), ...(current()?.getControls?.() ?? []).map(c => locked() ? { ...c, disabled:true } : c)],
    invoke(id, value) {
      if (current()?.getControls?.().some(c => c.id === id)) return locked() ? { accepted:false } : current().invoke(id, value)
      return view.invoke(id, value)
    },
    getStatus() {
      const base = view.getStatus(), s = slots[selected], payload = car.getPayload(s.face)
      if (!payload) return { ...base, selected }
      const extra = s.action.getStatus?.()
      return { ...base, selected, payloadId: payload.type, warning: s.failure || base.warning,
        text: extra?.text ?? (view.id === 'rgv-pin-rack' ? base.text + ' · ' : '') + payload.def.name,
        detail: extra?.detail ?? base.detail }
    }
  }
}

function buildVehicle(id) {
  const single = id === 'rgv-single-head'
  const root = new THREE.Group()
  root.name = `parts-${id}`
  const rail = createStaticRailGroup()
  root.add(rail.group)
  const vehicle = single
    ? createRgvSingleHeadVehicle(RAIL_PROFILE, { cargo: false, screenText: 'RGV' })
    : createRgvVehicle(RAIL_PROFILE, { cargo: false, screenText: 'RGV' })
  root.add(vehicle.group)

  const instance = wrapStatic(id, root, [])
  instance.setBodyMarks = vehicle.setBodyMarks
  instance.getStatus = () => ({
    text: single ? '窄型单车头 · 静态展示' : '双头 RGV · 静态展示',
    detail: `车体原点与比例沿用工厂默认 · 演示直轨 ${PARTS_RAIL_LENGTH_MM} mm`
  })
  instance.dispose = () => {
    if (instance.__disposed) return
    instance.__disposed = true
    root.removeFromParent()
    vehicle.dispose()
    disposeTree(rail.group)
    root.clear()
  }
  return withVehicleMounts(instance, vehicle)
}

function buildGearVehicle(id) {
  const root = new THREE.Group()
  root.name = 'parts-rgv-pin-rack'
  const rack = createPinRackTrack()
  rack.position.y = PIN_DRIVE.railY * MM
  const car = createRgvPinRackVehicle({ cargo: false, screenText: '01' })
  car.setLampColor('#38bdf8')
  root.add(rack, car.group)
  let running = false
  let detail = false
  let elapsed = 0
  let travel = 0
  return withVehicleMounts({
    ...wrapStatic(id, root, [car, { dispose: () => disposeTree(rack) }]),
    setBodyMarks: car.setBodyMarks,
    isMoving: () => running,
    update(dt) {
      if (!running) return
      elapsed += dt
      travel = 3 * PIN_RACK.pitch * Math.sin(elapsed)
      car.group.position.z = travel * MM
      car.setTravel(travel)
    },
    getControls: () => [
      { id: 'drive-view', label: detail ? '完整车身' : '啮合近景', tone: 'default' },
      { id: 'drive-run', label: running ? '暂停往复' : '往复演示', tone: 'primary' }
    ],
    invoke(action) {
      if (action === 'drive-view') {
        detail = !detail
        car.setCutaway(detail)
        setRackCutaway(rack, detail)
      } else if (action === 'drive-run') running = !running
      else return { accepted: false }
      return { accepted: true }
    },
    getFrameBox(box) {
      if (detail) box.setFromCenterAndSize(
        new THREE.Vector3(PIN_RACK.pinX, PIN_DRIVE.gearY, 0).multiplyScalar(MM),
        new THREE.Vector3(104, 38, 152).multiplyScalar(MM)
      )
    },
    getStatus: () => ({
      text: detail ? '上排啮合 · 剖视' : '齿轮版 · 整车',
      detail: PIN_DRIVE.teeth + ' 齿 · 销距 ' + PIN_RACK.pitch + ' mm · 相对位移 ' + signedMm(travel)
    })
  }, car)
}

function liftController(model) {
  const high = SIDE_RGV.liftTravel
  const out = SIDE_RGV.reachTravel
  const steps = [
    [0, false], [0, false, out], [0, false, out, out], [0, true, out, out], [0, true],
    [high, true], [high, true, 0, out], [high, true, out, out], [high, false, out, out],
    [high, false, 0, out], [high, false], [0, false]
  ]
  let paused = false, step = -1, dwell = 0
  let packet = sidePacket(0, false)
  const live = () => packet.source !== 'manual'
  function target(height, grip, leftReach = 0, rightReach = 0) {
    packet = sidePacket(height, grip, leftReach, rightReach)
    model.setPacket(packet)
    paused = false
    dwell = 0
  }
  const active = () => !model.failure && !paused && (step >= 0 || model.moving)
  return {
    get mounted() { return !!model.mount },
    setPayloadPacket(next, definition) {
      const old = model.mount
      if (definition !== undefined) model.setPlugin(definition)
      step = -1
      paused = false
      if (!model.mount) return null
      packet = next
      model.setPacket(next)
      return old !== model.mount ? model.mount : null
    },
    isMoving: active,
    update(dt) {
      if (!active()) return
      model.update(dt)
      if (step >= 0 && !model.moving && (dwell += dt) >= 0.38) {
        if (++step < steps.length) target(...steps[step])
        else step = -1
      }
    },
    getControls: () => live() ? [] : [
      { id: 'side-cycle', label: step >= 0 ? '结束演示' : '演示一轮', tone: 'primary' },
      { id: 'side-up', label: '上升', disabled: packet.data.height === high && step < 0 },
      { id: 'side-down', label: '下降', disabled: packet.data.height === 0 && step < 0 },
      { id: 'side-left', label: packet.data.leftReach > 0 ? '左爪缩回' : '左爪伸出' },
      { id: 'side-right', label: packet.data.rightReach > 0 ? '右爪缩回' : '右爪伸出' },
      { id: 'side-grip', label: packet.data.grip ? '同步张开' : '同步闭合' },
      { id: 'side-pause', label: paused ? '继续机构' : '暂停机构', disabled: !paused && !active() }
    ],
    invoke(action) {
      if (live()) return { accepted: false }
      if (action === 'side-pause' && (active() || paused)) {
        paused = !paused
        return { accepted: true }
      }
      if (action === 'side-cycle') {
        if (step >= 0) {
          step = -1
          paused = model.moving
          return { accepted: true }
        }
        step = 0
        target(...steps[0])
        return { accepted: true }
      }
      if (!['side-up', 'side-down', 'side-grip', 'side-left', 'side-right'].includes(action)) return { accepted: false }
      step = -1
      const { height, grip, leftReach, rightReach } = packet.data
      target(action === 'side-up' ? high : action === 'side-down' ? 0 : height ?? model.height,
        action === 'side-grip' ? !grip : grip ?? false,
        action === 'side-left' ? (leftReach > 0 ? 0 : out) : leftReach ?? model.leftReach,
        action === 'side-right' ? (rightReach > 0 ? 0 : out) : rightReach ?? model.rightReach)
      return { accepted: true }
    },
    getStatus() {
      const grip = model.closure === 1 ? '已闭合' : model.closure === 0 ? '已张开' : packet.data.grip ? '闭合中' : '张开中'
      const state = !packet.ready ? '读数无效 · 已冻结' : paused ? '机构已暂停' : step >= 0 ? '动作演示中'
        : live() ? '实时只读' : model.moving ? '动作中' : '手动预览'
      const warnings = []
      for (const [key, name, limit] of [['height', '高度', high], ['leftReach', '左爪', out], ['rightReach', '右爪', out]]) {
        const x = packet.data[key]
        if (x != null && (x < 0 || x > limit)) warnings.push(name + '超出 0–' + limit + ' mm，按端点显示')
        else if (x == null && packet.issues[key] && packet.issues[key] !== '未绑定') warnings.push(name + '读数无效，保持当前位置')
      }
      return {
        text: state,
        lift: { height: model.height, stages: model.stages, left: model.leftReach, right: model.rightReach, closure: model.closure },
        detail: '升降 ' + model.height.toFixed(1) + ' mm · 左爪 ' + model.leftReach.toFixed(1) + ' mm · 右爪 ' + model.rightReach.toFixed(1) +
          ' mm · 双夹爪' + grip,
        warning: model.failure || (!packet.ready ? Object.values(packet.issues).join('、') : warnings.join('、'))
      }
    }
  }
}

function buildSideMountedVehicle(id) {
  const root = new THREE.Group()
  root.name = 'parts-' + id
  const rail = createStaticRail(RAIL_PROFILE, { lengthMm: SIDE_RGV.railLength, flow: false })
  rail.group.name = 'side-reference-rail'
  rail.railMat.color.setHex(0x969faa)
  const model = createSideMountedRgv()
  root.add(rail.group, model.car)
  const fill = new THREE.DirectionalLight(0xfff9f2, 1.65)
  fill.position.set(6, -2, -4)
  root.add(fill)
  // 全景固定覆盖最低和最高姿态。使用整个行程的包围盒，停车和缩放时不跳动。
  const full = new THREE.Box3().setFromObject(root)
  full.max.y += SIDE_RGV.outerStroke * MM
  full.max.x += SIDE_RGV.reachTravel * MM
  full.min.x -= SIDE_RGV.reachTravel * MM
  const controllers = model.lifts.map(liftController)
  let selected = 0, running = false, phase = 0, travel = 0
  const current = () => controllers[selected]
  return {
    ...wrapStatic(id, root, [{ dispose() {
      model.releasePayload()
      disposeTree(root)
      rail.flowMat.dispose()
    } }]),
    signVehicle: model,
    setBodyMarks: model.setBodyMarks,
    getToolHeight: () => model.lifts[selected].height * MM,
    locateFace(i, point) {
      const sign = model.mountFaces[i].normal === '+X' ? 1 : -1
      return model.car.localToWorld(point.set(sign * SIDE_RGV.width * MM / 2, 0, 0))
    },
    getViewSign: () => model.mountFaces[selected].normal === '+X' ? 1 : -1,
    selectFace(i) {
      if (!Number.isInteger(i) || !controllers[i]) throw Error('安装面无效')
      selected = i
    },
    setPayloadPacket(next, definition, i = selected) {
      if (!Number.isInteger(i) || !controllers[i]) throw Error('安装面无效')
      return controllers[i].setPayloadPacket(next, definition)
    },
    isMoving: () => running || controllers.some(c => c.mounted && c.isMoving()),
    update(dt) {
      if (!Number.isFinite(dt) || dt <= 0) return
      if (running) {
        phase = (phase + dt * Math.PI / 4) % (2 * Math.PI)
        travel = SIDE_RGV.excursion * Math.sin(phase)
        model.setTravel(travel)
      }
      for (const c of controllers) if (c.mounted) c.update(dt)
    },
    getControls: () => [
      ...(current().mounted ? current().getControls() : []),
      { id: 'side-run', label: running ? '暂停往复' : '沿轨往复' },
      { id: 'side-mount', label: '侧装近景' },
      { id: 'side-tool', label: '末端近景', disabled: !current().mounted }
    ],
    invoke(action) {
      if (action === 'side-run') {
        running = !running
        return { accepted: true, view: running ? 'full' : null }
      }
      if (action === 'side-mount' || (action === 'side-tool' && current().mounted)) {
        running = false
        return { accepted: true, view: action }
      }
      return current().mounted ? current().invoke(action) : { accepted: false }
    },
    getFrameBox(box, view) {
      root.updateMatrixWorld(true)
      const lift = model.lifts[selected]
      if (view === 'side-tool' && lift.tool) {
        box.setFromObject(lift.tool)
        const sign = lift.face.normal === '+X' ? 1 : -1
        box.expandByVector(new THREE.Vector3(SIDE_RGV.reachTravel * MM / 2, 0, 0)).expandByScalar(0.055)
        box.translate(new THREE.Vector3(sign * SIDE_RGV.reachTravel * MM / 2, 0, 0))
      } else if (view === 'side-mount') {
        box.setFromObject(model.shell)
        if (lift.mount) {
          const span = new THREE.Box3().setFromObject(lift.mount)
          box.min.x = Math.min(box.min.x, span.min.x)
          box.max.x = Math.max(box.max.x, span.max.x)
        }
        box.expandByScalar(0.065)
      } else box.copy(full)
    },
    getStatus() {
      const faces = controllers.map((c, i) => ({ ...model.mountFaces[i], mounted: c.mounted,
        ...(c.mounted ? c.getStatus() : { text: '空闲', detail: '可安装侧挂升降双夹爪' }) }))
      const s = faces[selected]
      return { faces, selected, text: s.text + (running ? ' · 往复中' : ''), lift: s.lift,
        detail: s.label + ' · ' + s.detail + ' · 沿轨位移 ' + signedMm(travel), warning: s.warning }
    }
  }
}

function buildSuspendedVehicle(id, params) {
  // 单件首次打开时展示皮带。项目实例只用本车参数，未指定下放高度时从零位开始。
  const car = createSuspendedRgv(RAIL_PROFILE, params ?? { hoist: HOIST.travel * 0.6 })
  const root = new THREE.Group()
  root.name = 'parts-rgv-suspended'
  const rail = createStaticRail(RAIL_PROFILE, { lengthMm: 820, flow: false })
  rail.group.name = 'overhead-rail'
  rail.group.position.y = 2 * RAIL_PROFILE.webY
  rail.group.rotation.z = Math.PI
  root.add(rail.group, car.group)
  // 现场照片从下方观察，单件补光让机罩底面与白带清晰可见。
  const fill = new THREE.DirectionalLight(0xfff1df, 1.32)
  fill.position.set(-6, -3, 3)
  root.add(fill)

  let direction = 0
  let paused = false
  return withVehicleMounts({
    ...wrapStatic(id, root, [car, { dispose: () => disposeTree(rail.group) }]),
    setBodyMarks: car.setBodyMarks,
    isMoving: () => direction !== 0 && !paused,
    setHoist(values) {
      car.setHoist(values)
      // 手动定位或换车终止旧动作。只调速度时从当前高度继续。
      if (values.hoist !== undefined || values.travel !== undefined) {
        direction = 0
        paused = false
      }
    },
    update(dt) {
      if (paused || !direction || dt <= 0) return
      const { travel, hoist, speed } = car.getHoist()
      const target = direction > 0 ? travel : 0
      if (speed * dt >= Math.abs(target - hoist) - 1e-9) {
        car.setDropMm(target)
        direction = 0
      } else car.setDropMm(hoist + direction * speed * dt)
    },
    getControls() {
      const { travel, hoist } = car.getHoist()
      return [
        { id: 'lower', label: '下放安装板', disabled: direction === 1 || (!direction && hoist === travel), tone: 'primary' },
        { id: 'raise', label: '收起安装板', disabled: direction === -1 || (!direction && hoist === 0), tone: 'default' },
        { id: 'pause', label: paused ? '继续升降' : '暂停升降', disabled: !direction, tone: 'default' }
      ]
    },
    invoke(action) {
      if (!this.getControls().some(b => b.id === action && !b.disabled)) return { accepted: false }
      if (action === 'pause') paused = !paused
      else {
        direction = action === 'raise' ? -1 : 1
        paused = false
      }
      return { accepted: true }
    },
    getStatus() {
      const settings = car.getHoist()
      const { travel, hoist } = settings
      const state = paused ? '已暂停' : direction ? (direction > 0 ? '放带下降中' : '收带上升中')
        : hoist === 0 ? '已收起' : hoist === travel ? '已下放到位' : '部分下放'
      return {
        text: '安装板 · ' + state, hoistSettings: settings,
        detail: '相对收起位置下放 ' + formatNumber(hoist) + ' / ' + travel + ' mm',
        progress: hoist / travel
      }
    },
    getFrameBox(box) {
      // 只追加尚未下放的行程，任意高度重置视角均得到相同范围。
      const { travel, hoist } = car.getHoist()
      box.min.y -= (travel - hoist) * MM
      return box
    }
  }, car)
}

// ---------------------------------------------------------------- 载荷（挂到双头车）

/** 目录 id → payloadRegistry 的载荷类型 id。 */
const PAYLOAD_IDS = Object.freeze({
  'payload-pallet': 'pallet',
  'payload-three-axis': 'three_axis',
  'payload-lift-dual-belt': 'lift_dual_belt'
})

function buildPayload(id) {
  const payloadId = PAYLOAD_IDS[id] || id.replace(/^payload-/, '')
  const root = new THREE.Group()
  root.name = `parts-${id}`
  const rail = createStaticRailGroup()
  root.add(rail.group)
  const vehicle = createRgvVehicle(RAIL_PROFILE, { cargo: true, screenText: 'RGV' })
  root.add(vehicle.group)

  const payload = createPayload(payloadId)
  if (!payload) throw new Error(`未知载荷：${payloadId}`)
  vehicle.mountPayload(payload)
  vehicle.setCargoVisible(true)

  const instance = builtinControls(id, root, payload)
  instance.signPayload = payload
  let disposed = false
  instance.dispose = () => {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    vehicle.dispose()
    disposeTree(rail.group)
    root.clear()
  }
  return instance
}

function builtinControls(id, root, payload) {
  const payloadId = payload.type
  let instance

  if (payloadId === 'pallet') {
    instance = wrapStatic(id, root, [])
    instance.getStatus = () => ({ text: '标准托盘 · 已挂载到双头 RGV', detail: payload.isCargoVisible() ? '托盘有料' : '托盘空闲，未放置料箱' })
  } else if (payloadId === 'three_axis') {
    instance = {
      id,
      root,
      isMoving: () => payload.isDemo(),
      update: (dt) => { payload.update(dt) },
      getControls: () => [{
        id: 'demo-toggle',
        label: payload.isDemo() ? '停止三轴动作' : '三轴动作',
        disabled: false,
        tone: payload.isDemo() ? 'active' : 'primary'
      }],
      invoke(action) {
        if (action !== 'demo-toggle') return { accepted: false, reason: '未知动作' }
        payload.toggleDemo()
        return { accepted: true }
      },
      getStatus() {
        const on = payload.isDemo()
        const a = payload.axes
        return {
          text: on ? '三轴往复演示中' : '三轴静止',
          detail: `X ${(a.x * 180).toFixed(0)} mm · Y ${(a.y * 180).toFixed(0)} mm · Z ${(a.z * 180).toFixed(0)} mm（1 场景单位 = 180 mm）`
        }
      }
    }
  } else {
    const liftMoving = payload.isLifting
    const beltText = (dir) => (dir > 0 ? '正转' : dir < 0 ? '反转' : '停止')
    instance = {
      id,
      root,
      isMoving: () => liftMoving() || payload.getBeltDir() !== 0,
      // 单件预览聚焦顶升机构，并预留上行空间，避免长直轨把同步轮挤成几个像素。
      getFrameBox(box) {
        box.setFromObject(payload.group)
        box.max.y += LIFT_MAX - payload.getLiftHeight()
      },
      update: (dt) => { payload.update(dt) },
      getControls() {
        const dir = payload.getBeltDir()
        const up = payload.isLiftUp()
        return [
          { id: 'lift-toggle', label: `顶升 / 下降：${up ? '下降到最低位' : '顶升到最高位'}`, disabled: false, tone: 'primary' },
          { id: 'belt-forward', label: '皮带正转', disabled: dir === 1, tone: 'default' },
          { id: 'belt-reverse', label: '皮带反转', disabled: dir === -1, tone: 'default' },
          { id: 'belt-stop', label: '皮带停止', disabled: dir === 0, tone: 'default' }
        ]
      },
      invoke(action) {
        switch (action) {
          case 'lift-toggle': payload.toggleLift(); return { accepted: true }
          case 'belt-forward': payload.setBeltSpeed(1); return { accepted: true }
          case 'belt-reverse': payload.setBeltSpeed(-1); return { accepted: true }
          case 'belt-stop': payload.setBeltSpeed(0); return { accepted: true }
          default: return { accepted: false, reason: '未知动作' }
        }
      },
      getStatus() {
        const heightPct = Math.round(((payload.getLiftHeight() - LIFT_MIN) / (LIFT_MAX - LIFT_MIN)) * 100)
        const up = payload.isLiftUp()
        const moving = liftMoving()
        const dir = payload.getBeltDir()
        const position = moving ? (up ? '顶升中' : '下降中') : heightPct === 100 ? '顶升位' : heightPct === 0 ? '下降位' : '中间位'
        return {
          text: `顶升：${position} · 皮带：${beltText(dir)}`,
          detail: `${position} · 顶升高度 ${heightPct}% · 皮带：${beltText(dir)}${dir !== 0 ? '（皮带持续运转）' : ''}`
        }
      }
    }
  }

  return instance
}

// ---------------------------------------------------------------- 三向伺服切轨

function buildServoThreeWay(id) {
  const model = createServoThreeWayTrack()
  const root = new THREE.Group()
  root.name = `parts-${id}`
  root.add(model.group)
  const positions = [
    { id: 'to-left', value: -1, name: '左转', label: '左转 −90°' },
    { id: 'to-center', value: 0, name: '直行', label: '回中 0°' },
    { id: 'to-right', value: 1, name: '右转', label: '右转 +90°' }
  ]
  const turn = createTween()
  let pending = []
  let dwell = 0
  const busy = () => turn.moving || pending.length > 0

  return {
    ...wrapStatic(id, root, [{ dispose: () => disposeTree(model.group) }]),
    signValues:()=>({position:turn.value*90}),
    isMoving: busy,
    getFrameBox(box) {
      box.min.x = box.min.z = -model.radius
      box.max.x = box.max.z = model.radius
      return box
    },
    getControls() {
      const buttons = positions.map(p => ({
        id: p.id, label: p.label, disabled: !pending.length && turn.target === p.value,
        tone: turn.target === p.value ? 'default' : 'primary'
      }))
      buttons.push({ id: 'cycle', label: '演示一轮', disabled: busy(), tone: 'default' })
      return buttons
    },
    invoke(action) {
      if (action === 'cycle') {
        if (busy()) return { accepted: false }
        pending = turn.value === 0 ? [-1, 0, 1, 0] : [0, -1, 0, 1, 0]
      } else {
        const pos = positions.find(p => p.id === action)
        if (!pos || (!pending.length && turn.target === pos.value)) return { accepted: false }
        // 手动选择可打断演示。跨到另一侧时，先按当前实际角度回中并停稳。
        pending = turn.value * pos.value < 0 ? [0, pos.value] : [pos.value]
      }
      dwell = 0
      turn.to(pending.shift())
      return { accepted: true }
    },
    update(dt) {
      if (!turn.moving && pending.length) {
        dwell -= dt
        if (dwell > 0) return
        turn.to(pending.shift())
      }
      if (turn.tick(dt)) {
        model.setAngle(turn.value * 90)
        if (!turn.moving && pending.length) dwell = 0.5
      }
    },
    getStatus() {
      const target = positions.find(p => p.value === turn.target)
      const angle = Number((turn.value * 90).toFixed(1))
      return {
        text: turn.moving ? `切换中 → ${target.name}` : `${target.name}到位`,
        detail: `当前角度 ${angle > 0 ? '+' : ''}${angle}° · 三轨同步旋转`
      }
    }
  }
}

// ---------------------------------------------------------------- 两段伸缩式双轨切轨

function buildTelescopicTransfer(id, options) {
  const model = createTelescopicTransferTrack(options.params)
  model.mainRail.add(createTrackAttachment('mark'))
  const root = new THREE.Group()
  root.name = `parts-${id}`
  root.add(model.group)

  const servo = createTween()
  const cylinder = createTween()
  const modes = [
    { value: 'cylinder-first', label: '先收气缸' },
    { value: 'servo-first', label: '先收伺服' },
    { value: 'together', label: '同时收回' }
  ]
  let mode = modes[0].value
  let pending = []
  let dwell = 0
  let paused = false
  const moving = () => servo.moving || cylinder.moving
  const busy = () => moving() || pending.length > 0
  const controls = () => [
    { id: 'return-mode', label: '回程方式', value: mode, options: modes, disabled: busy() },
    { id: 'cycle', label: '演示一轮', disabled: busy() || servo.value !== 0, tone: 'primary' },
    { id: 'servo-out', label: '① 伺服横移', disabled: busy() || servo.value !== 0 },
    { id: 'cylinder-out', label: '② 气缸扩距', disabled: busy() || servo.value !== 1 || cylinder.value !== 0 },
    { id: 'retract', label: '收回', disabled: busy() || servo.value === 0 },
    { id: 'pause', label: paused ? '继续' : '暂停', disabled: !busy() }
  ]

  // 每个目标依次为 [伺服, 气缸]。先收伺服时气缸保持伸出，两轨先保持宽间距回移。
  function returnSteps() {
    if (mode === 'servo-first') return [[0, 1], [0, 0]]
    if (mode === 'cylinder-first') return [[1, 0], [0, 0]]
    return [[0, 0]]
  }
  function startNext() {
    const [s, c] = pending.shift()
    servo.to(s)
    cylinder.to(c)
  }
  function phase() {
    if (servo.moving && cylinder.moving) return '伺服与气缸同时收回'
    if (servo.moving) return servo.target ? '伺服带双轨横移' : '伺服带双轨回移'
    if (cylinder.moving) return cylinder.target ? '气缸推出主轨' : '气缸收回主轨'
    if (servo.value && cylinder.value) return '主轨对接机台 · 副轨接通主干道'
    if (servo.value) return '副轨已对准主干道'
    if (cylinder.value) return '伺服已收回 · 气缸保持伸出'
    return '已收回 · 主轨接通主干道'
  }

  return {
    ...wrapStatic(id, root, [{ dispose: () => disposeTree(model.group) }]),
    getFrameBox: model.getFrameBox,
    getControls: controls,
    isMoving: () => !paused && busy(),
    invoke(action, value) {
      const control = controls().find(c => c.id === action)
      if (!control || control.disabled) return { accepted: false }
      if (action === 'return-mode') {
        if (!modes.some(m => m.value === value)) return { accepted: false }
        mode = value
      } else if (action === 'pause') {
        paused = !paused
      } else {
        if (action === 'cycle') pending = [[1, 0], [1, 1], ...returnSteps()]
        if (action === 'servo-out') pending = [[1, 0]]
        if (action === 'cylinder-out') pending = [[1, 1]]
        if (action === 'retract') pending = cylinder.value ? returnSteps() : [[0, 0]]
        startNext()
      }
      return { accepted: true }
    },
    update(dt) {
      if (paused || !busy()) return
      if (!moving()) {
        dwell -= dt
        if (dwell > 0) return
        startNext()
      }
      servo.tick(dt)
      cylinder.tick(dt)
      model.setTravel(servo.value, cylinder.value)
      if (!moving() && pending.length) dwell = cylinder.value && servo.value ? 1 : 0.5
    },
    signValues: () => ({ servo:servo.value * model.servoTravel, cylinder:cylinder.value * model.cylinderTravel }),
    getStatus() {
      const s = Math.round(servo.value * model.servoTravel)
      const c = Math.round(cylinder.value * model.cylinderTravel)
      return {
        text: (paused ? '暂停 · ' : '') + phase(),
        detail: `伺服 ${s} / ${model.servoTravel} mm · 气缸 ${c} / ${model.cylinderTravel} mm · 两轨中心距 ${model.servoTravel + c} mm`
      }
    }
  }
}

// ---------------------------------------------------------------- 两态切换轨道

function buildSwitchTrack(id, config, options = {}) {
  const def = TRACK_MODULES[config.moduleId]
  if (!def) throw new Error(`未知轨道模块：${config.moduleId}`)
  const resolved = resolveTrackParams(def, options.params || {})
  // 平移轨的活动开口不得超过总长减 20 mm，与注册表工厂及共享工厂的限幅一致。
  const params = config.moduleId === 'translation'
    ? { ...resolved, opening: Math.min(resolved.opening, resolved.length - 20) }
    : resolved
  const root = new THREE.Group()
  root.name = `parts-${id}`

  let model
  if (config.moduleId === 'lift') {
    // 注册表里的 lift 定义不挂车；部件库直接调用工厂并显示模拟车，空轨/载车都可直接升降。
    model = createLiftTrack(RAIL_PROFILE, { ...params, withVehicle: true })
  } else {
    model = def.create(params)
  }
  if (config.moduleId === 'dual-transfer') {
    model.mainRail.add(createTrackAttachment('mark'))
  }
  root.add(model.group)

  const baseDuration = config.moduleId === 'lift' ? model.config.durationSec : PARTS_SWITCH_DURATION_SEC
  const channel = createTween({ from: 0, duration: baseDuration })

  function apply() {
    if (config.moduleId === 'lift') {
      const moving = channel.moving
      model.applyState({
        progress: channel.value,
        occupant: { centerMm: 0 },
        ...(moving ? { direction: channel.target > channel.value ? 'up' : 'down' } : {})
      })
    } else {
      model.setProgress(channel.value)
    }
  }
  apply()

  const positions = config.positions
  function currentPosition() {
    return positions.find((p) => p.value === channel.target) || positions[0]
  }

  let disposed = false
  return {
    id,
    root,
    signParams:params,
    isMoving: () => channel.moving,
    update(dt) {
      if (channel.tick(dt)) apply()
    },
    getControls() {
      return positions.map((p) => ({
        id: p.action,
        label: p.actionLabel,
        disabled: channel.target === p.value,
        tone: channel.target === p.value ? 'default' : 'primary'
      }))
    },
    invoke(action) {
      const pos = positions.find((p) => p.action === action)
      if (!pos) return { accepted: false, reason: '未知动作' }
      const started = channel.to(pos.value, baseDuration)
      if (started) apply()
      return { accepted: started }
    },
    getStatus() {
      const pos = currentPosition()
      return {
        text: channel.moving ? `切换中 → ${pos.label}` : `停在 ${pos.label}`,
        detail: config.describe(channel.value, channel.moving, { model, params }),
        progress: channel.value
      }
    },
    /** 自动取景时包含完整的升降或横移行程。 */
    getFrameBox(box) {
      if (config.moduleId === 'lift') box.min.y -= model.travel * MM
      model.expandMotionBounds?.(box)
      return box
    },
    dispose() {
      if (disposed) return
      disposed = true
      root.removeFromParent()
      model.dispose?.()
      if (config.moduleId === 'lift') {
        // createLiftTrack.dispose 已释放活动总成与模拟车；外框（group）本身无固定支架。
      } else {
        disposeTree(model.group)
      }
      root.clear()
    }
  }
}

// ---------------------------------------------------------------- 翻转轨（单根固定工字轨）

function buildFlip(id, options = {}) {
  const root = new THREE.Group()
  root.name = `parts-${id}`
  let direction = 1
  let history = { returned: false, collected: false }
  const railLengthMm = Number(options.railLengthMm ?? DEFAULT_FLIP_TRACK_LENGTH_MM)
  if (!Number.isFinite(railLengthMm) || railLengthMm < PARTS_MIN_TRACK_LENGTH_MM) {
    throw new RangeError(`railLengthMm must be >= ${PARTS_MIN_TRACK_LENGTH_MM} mm`)
  }
  let track = createFlipTrack(RAIL_PROFILE, { direction, loaded: true, railLengthMm, flipOnly: true })
  root.add(track.root)
  let autoRun = false
  let disposed = false

  const snap = () => track.state.get()

  function replaceDirection(nextDirection) {
    if (nextDirection === direction) return
    if (snap().state !== 'topReady') return
    root.remove(track.root)
    track.dispose()
    direction = nextDirection
    history = { returned: false, collected: false }
    track = createFlipTrack(RAIL_PROFILE, { direction, loaded: true, railLengthMm, flipOnly: true })
    root.add(track.root)
  }

  function perform(action) {
    const before = snap()
    const next = track.dispatch(action)
    if (action === 'RESET') history = { returned: false, collected: false }
    else if (next.commandCount !== before.commandCount) history = recordFlipFlow(history, action, before, next)
    return next
  }

  function startAuto() {
    const s = snap()
    if (autoRun || flipInMotion(s) || s.state !== 'topReady') return false
    autoRun = true
    perform('START_FLIP')
    return true
  }

  function getControls() {
    const s = snap()
    const motion = flipInMotion(s)
    const atTop = s.state === 'topReady'
    const next = nextFlipAction(s, history)
    const list = []
    if (autoRun) {
      list.push({ id: 'pause-auto', label: '暂停自动演示', disabled: false, tone: 'primary' })
    } else {
      list.push({
        id: 'next',
        label: next ? `下一步：${FLIP_ACTION_LABELS[next] || next}` : (motion ? '动作进行中…' : '等待停稳'),
        disabled: !next || motion,
        tone: 'primary'
      })
    }
    list.push({ id: 'flip-forward', label: '正转 +180°', disabled: !atTop || autoRun, tone: 'default' })
    list.push({ id: 'flip-reverse', label: '反转 −180°', disabled: !atTop || autoRun, tone: 'default' })
    list.push({ id: 'auto', label: '自动翻转演示', disabled: autoRun || !atTop, tone: 'default' })
    list.push({ id: 'reset', label: '复位到工字轨上方', disabled: false, tone: 'default' })
    return list
  }

  function invoke(action) {
    const s = snap()
    switch (action) {
      case 'reset':
        autoRun = false
        history = { returned: false, collected: false }
        track.reset()
        return { accepted: true }
      case 'pause-auto':
        autoRun = false
        return { accepted: true }
      case 'auto':
        return { accepted: startAuto() }
      case 'flip-forward':
      case 'flip-reverse': {
        if (autoRun || s.state !== 'topReady') return { accepted: false, reason: '仅工字轨上方待命时可选择转向' }
        replaceDirection(action === 'flip-forward' ? 1 : -1)
        perform('START_FLIP')
        return { accepted: true }
      }
      case 'next': {
        if (autoRun) return { accepted: false, reason: '自动演示进行中' }
        const next = nextFlipAction(s, history)
        if (!next) return { accepted: false, reason: '当前没有可执行的下一步' }
        perform(next)
        return { accepted: true }
      }
      default:
        return { accepted: false, reason: '未知动作' }
    }
  }

  function getStatus() {
    const s = snap()
    const view = flipStatusView(s)
    const directionText = s.direction > 0 ? '正向 +180°（经 +X 侧）' : '反向 −180°（经 −X 侧）'
    const actualRailLengthMm = track.getMetrics?.().railLengthMm ?? railLengthMm
    return {
      text: FLIP_STATE_LABELS[s.state] || view.label,
      detail: `滚转 ${view.angleText} · 小车位置 ${view.positionText} · ${view.lockText} · ${directionText} · 轨长 ${formatNumber(actualRailLengthMm)} mm${autoRun ? ' · 自动演示中' : ''}`,
      progress: view.progressPercent,
      warning: s.warning || ''
    }
  }

  return {
    id,
    root,
    signValues:()=>({roll:snap().angleDeg,vehicleZ:snap().vehicleZ / MM,length:railLengthMm}),
    isMoving: () => autoRun || flipInMotion(snap()),
    update(dt) {
      if (disposed) return
      // flipState.tick 只接受 (0, 0.25] 秒的步长：这里把任意 dt 切成不超过 0.25 s 的子步。
      let remaining = Number(dt)
      if (!Number.isFinite(remaining) || remaining <= 0) return
      while (remaining > 1e-9) {
        const step = Math.min(0.25, remaining)
        remaining -= step
        if (autoRun) {
          const s = snap()
          if (!flipInMotion(s)) {
            if (s.state === 'topReady') {
              autoRun = false
            } else {
              const next = nextFlipAction(s, history)
              if (next) perform(next)
            }
          }
        }
        track.update(step)
      }
    },
    getControls,
    invoke,
    getStatus,
    /** 自动取景时把翻转扫掠区与轨下送出路径纳入包围盒。 */
    getFrameBox(box) {
      const { min, max } = box.clone()
      box.expandByPoint(new THREE.Vector3(max.x + 1.5, max.y + 0.1, max.z + 0.15))
      box.expandByPoint(new THREE.Vector3(min.x - 1.5, min.y - 0.1, min.z - 0.15))
      return box
    },
    /** 只读诊断（测试/浏览器探针用）。 */
    debug() {
      const s = snap()
      return {
        state: s.state,
        direction: s.direction,
        angleDeg: s.angleDeg,
        vehicleZ: s.vehicleZ,
        attached: s.attached,
        onRail: s.onRail,
        railFixed: s.railFixed,
        railLengthMm,
        autoRun,
        history: { ...history }
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      autoRun = false
      root.removeFromParent()
      track.dispose()
      root.clear()
    }
  }
}

// ---------------------------------------------------------------- 注册表 + 入口


/**
 * 按目录 id 创建一个可展示实例。未知 id 抛出 Error。
 * @param {string} id 目录 id（见 catalog.js）
 */
export function buildPart(id, options = {}) {
  const part = getPart(id)
  if (!part) throw new Error(`未知部件：${id}`)

  if (id === 'rgv-dual' || id === 'rgv-single-head') return buildVehicle(id)
  if (id === 'rgv-pin-rack') return buildGearVehicle(id)
  if (id === 'rgv-suspended') return buildSuspendedVehicle(id, options.params)
  if (id === 'rgv-side-mounted') return buildSideMountedVehicle(id)
  if (part.category === 'attachment') return buildAttachment(part)
  if (part.category === 'payload') return buildPayload(id)
  if (id === 'track-flip') return buildFlip(id, options)
  if (id === 'track-servo-three-way') return buildServoThreeWay(id)
  if (id === 'track-telescopic-transfer') return buildTelescopicTransfer(id, options)
  if (id === 'track-pin-rack') {
    const root = createPinRackTrack()
    const instance = wrapStatic(id, root, [{ dispose: () => disposeTree(root) }])
    const mounts = new THREE.Group()
    mounts.name = 'rack-attachments'
    root.add(mounts)
    instance.setMarkers = (markers) => {
      const error = rackMarkerError(markers)
      if (error) throw new Error(error)
      // 拖动只改变里程，保留销排、附件几何和已创建的纹理。
      const remaining = new Map(mounts.children.map(obj => [obj.userData.attachmentId, obj]))
      for (const item of markers) {
        const obj = remaining.get(item.id)
        if (obj && obj.userData.attachmentKind === item.kind && obj.userData.side === item.side) {
          obj.position.z = item.offset - RACK_LENGTH / 2
          obj.userData.offset = item.offset
          remaining.delete(item.id)
        } else mounts.add(createRackAttachment(item))
      }
      for (const obj of remaining.values()) {
        obj.removeFromParent()
        disposeTree(obj)
      }
    }
    instance.setMarkers(options.markers ?? defaultRackMarkers())
    const { pitch, count, diameter, gap } = PIN_RACK
    instance.getStatus = () => ({
      text: '静态展示',
      detail: `示意轨长 ${pitch * count} mm · 上下各 ${count} 根 Ø${diameter} mm 圆销 · 销距 ${pitch} mm · 夹板间距 ${gap} mm`
    })
    return instance
  }

  const spec = TRACK_SPECS[id]
  if (!spec) throw new Error(`部件 ${id} 没有对应的模型定义`)
  if (!spec.positions) {
    // 静态注册模块：直接用注册表定义 + 校验后的参数创建。
    const def = TRACK_MODULES[spec.moduleId]
    if (!def) throw new Error(`未知轨道模块：${spec.moduleId}`)
    const params = resolveTrackParams(def, options.params || {})
    const model = def.create(params)
    const root = new THREE.Group()
    root.name = `parts-${id}`
    root.add(model.group)
    let disposed = false
    const actualLengthMm = model.flowParts?.depth === undefined ? null : model.flowParts.depth / MM
    const lengthText = actualLengthMm === null ? '' : ` · 轨长 ${formatNumber(actualLengthMm)} mm`
    const slopeText = def.id === 'straight'
      ? ` · 坡度 ${params.slopeDeg}° · 出口相对入口 ${formatNumber(straightRiseMm(params), 2)} mm` : ''
    return {
      id,
      root,
      signParams:params,
      isMoving: () => false,
      update: () => {},
      getControls: () => [],
      invoke: () => ({ accepted: false, reason: '静态轨道没有动作' }),
      getStatus: () => ({
        text: '静态展示',
        detail: `共享注册表模块 ${spec.moduleId}${lengthText}${slopeText} · 可拖拽旋转、滚轮缩放`
      }),
      dispose() {
        if (disposed) return
        disposed = true
        root.removeFromParent()
        disposeTree(model.group)
        root.clear()
      }
    }
  }
  return buildSwitchTrack(id, spec, options)
}

