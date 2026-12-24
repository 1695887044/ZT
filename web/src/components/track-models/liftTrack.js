/**
 * 提升切轨三维模型与独立模块定义（最新决定：仅一根工字活动轨）。
 *
 * 模型只构造一段工字截面活动切轨（复用 createStaticRail）。
 * 切轨和轨上的模拟车同属一个活动组，只沿局部 Y 轴整体平移。
 * 不构造支架、底座、横梁、托盘、导靴、丝母、丝杆、电机或指示灯；
 * 升降由明确的 UP/DOWN 动作及进度参数在前端仿真中表达，不包含真实控制。
 * 本文件仍只导出独立模块定义，不写入公共注册表。
 */
import * as THREE from 'three'
import { RAIL_PROFILE, MM, standardMaterial } from './railProfile.js'
import { createStaticRail, createRgvVehicle } from './rgvVehicle.js'
import {
  LIFT_ACTION,
  LIFT_PHASE,
  LIFT_DEFAULT_LENGTH_MM,
  LIFT_MIN_LENGTH_MM,
  LIFT_MAX_LENGTH_MM,
  LIFT_LENGTH_STEP_MM,
  LIFT_DEFAULT_TRAVEL_MM,
  LIFT_MIN_TRAVEL_MM,
  LIFT_MAX_TRAVEL_MM,
  LIFT_TRAVEL_STEP_MM,
  normalizeLiftConfig,
  createLiftState,
  reduceLiftState,
  createLiftController
} from './liftState.js'

export * from './liftState.js'

/**
 */
/**
 * 计算 mm 单位布局，供模型、几何验证和文档共用。
 * 型材顶面与工字轨下翼缘底面共面贴合；上位时工字轨顶面保持项目原轨高度。
 * @param {object} profile 轨道截面（场景单位）
 * @param {object} options { length, travel, durationSec }
 */
export function computeLiftLayout(profile = RAIL_PROFILE, options = {}) {
  if (!profile || !Number.isFinite(profile.bottomFlangeY) || !Number.isFinite(profile.topFlangeY) ||
      !Number.isFinite(profile.flangeThickness)) {
    throw new TypeError('computeLiftLayout 需要有效轨道截面')
  }
  const config = normalizeLiftConfig(options)
  const length = config.length
  const travel = config.travel
  const railBottomMm = (profile.bottomFlangeY - profile.flangeThickness / 2) / MM
  const railTopMm = (profile.topFlangeY + profile.flangeThickness / 2) / MM
  const railCenterMm = (railBottomMm + railTopMm) / 2

  return Object.freeze({
    length,
    travel,
    config,
    railBottomMm,
    railTopMm,
    railCenterMm,
    railHeightMm: railTopMm - railBottomMm,
    levels: Object.freeze({
      upperMm: railCenterMm,
      middleMm: railCenterMm - travel / 2,
      lowerMm: railCenterMm - travel
    })
  })
}

function liftMaterial(color, options = {}) {
  return new THREE.MeshStandardMaterial(standardMaterial(color, options))
}

/**
 * 创建简化的提升切轨模型。默认只包含一段活动工字轨和可选的模拟车。
 * 复用项目 RAIL_PROFILE、createStaticRail 与 createRgvVehicle，不改变共享工厂。
 *
 * @param {object} profile 轨道截面
 * @param {object} options { length, travel, durationSec, withVehicle=true, showCargo=false, vehicleFactory, materials }
 * @returns {object} { group, setProgress, applyState, getVisualState, dispose, length, travel, config, layout, vehicle, parts }
 */
export function createLiftTrack(profile = RAIL_PROFILE, options = {}) {
  const config = normalizeLiftConfig(options)
  const layout = computeLiftLayout(profile, config)
  const { length, travel } = layout

  const externalMaterials = new Set()
  if (options.materials) {
    for (const value of Object.values(options.materials)) {
      if (value && value.isMaterial) externalMaterials.add(value)
    }
  }

  const sharedRailMat = options.materials?.movingRail ?? options.materials?.rail
  const sharedGrooveMat = options.materials?.movingGroove ?? options.materials?.groove
  const railMat = sharedRailMat ?? liftMaterial(0x9ccbea, {
    roughness: 0.28,
    metalness: 0.78
  })
  const grooveMat = sharedGrooveMat ?? liftMaterial(0x28495f, {
    roughness: 0.46,
    metalness: 0.55
  })
  if (sharedRailMat) externalMaterials.add(sharedRailMat)
  if (sharedGrooveMat) externalMaterials.add(sharedGrooveMat)

  const group = new THREE.Group()
  group.name = 'lift-track'
  group.userData.lift = Object.freeze({
    kind: 'lift',
    lengthMm: length,
    travelMm: travel,
    defaultPosition: 'upper',
    defaultLocked: false,
    movingParts: Object.freeze(['rail'])
  })

  // 唯一的活动总成：一段工字轨（+ 可选模拟车）。根组不建任何支撑。
  const movingAssembly = new THREE.Group()
  movingAssembly.name = 'lift-moving-assembly'
  group.add(movingAssembly)

  // 一段工字形活动切轨，复用项目直轨工厂与统一截面。
  const movingRail = new THREE.Group()
  movingRail.name = 'lift-moving-rail'
  movingAssembly.add(movingRail)

  const railModel = createStaticRail(profile, {
    lengthMm: length,
    flow: false,
    materials: { rail: railMat, groove: grooveMat }
  })
  railModel.group.name = 'lift-moving-rail-profile'
  railModel.group.userData.liftRole = 'moving-rail-profile'
  movingRail.add(railModel.group)

  // 3) 可选的真实 RGV 车模：挂到同一活动总成，车在轨上时自然随型材和切轨同步。
  let vehicle = null
  if (options.withVehicle !== false) {
    const factory = options.vehicleFactory ?? createRgvVehicle
    if (typeof factory !== 'function') throw new TypeError('vehicleFactory 必须为函数')
    vehicle = factory(profile, {
      cargo: options.cargo ?? true,
      ...(options.vehicleOptions ?? {})
    })
    vehicle.group.name = 'lift-sim-vehicle'
    vehicle.group.userData.liftRole = 'simulated-vehicle'
    vehicle.group.position.set(0, 0, 0)
    vehicle.group.visible = false
    vehicle.setCargoVisible(options.showCargo === true)
    movingAssembly.add(vehicle.group)
  }

  const visual = {
    progress: 0,
    position: 'upper',
    stage: 'ready',
    vehicleVisible: false,
    centerMm: 0
  }

  function positionForProgress(progress) {
    return progress <= 0 ? 'upper' : progress >= 1 ? 'lower' : 'middle'
  }

  /**
 * 只设置整段活动总成的进度（0 上位，1 下位），不改车辆显隐/在轨驻留。
   * 型材与切轨同属一个活动组，所以这里唯一的三维位移是活动组的局部 Y。
   */
  function setProgress(value) {
    const t = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(t)) throw new TypeError('setProgress 需要有限数值')
    const progress = THREE.MathUtils.clamp(t, 0, 1)
    movingAssembly.position.y = progress === 0 ? 0 : -travel * MM * progress
    visual.progress = progress
    visual.position = positionForProgress(progress)
    visual.stage = progress <= 0 ? 'ready' : progress >= 1 ? 'lower' : 'moving'
    return progress
  }

  /** 应用快照的进度/驻留车；只读 stage 用于界面，不改运动互锁、不增删车。 */
  function applyState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') throw new TypeError('applyState 需要状态快照')
    const progress = typeof snapshot.progress === 'number' ? snapshot.progress : Number(snapshot.progress)
    if (!Number.isFinite(progress)) throw new TypeError('状态快照 progress 必须为有限数值')
    setProgress(progress)

    const occupant = snapshot.occupant && typeof snapshot.occupant === 'object' ? snapshot.occupant : null
    if (vehicle) {
      const car = occupant?.centerMm
      const centerMm = Number.isFinite(car) ? car : 0
      vehicle.group.visible = !!occupant
      vehicle.group.position.set(0, 0, centerMm * MM)
    }
    visual.vehicleVisible = !!(vehicle && occupant)
    visual.centerMm = visual.vehicleVisible ? (Number.isFinite(occupant.centerMm) ? occupant.centerMm : 0) : 0

    // 视觉阶段只由运动方向与实际进度决定；静止在端位不是阻挡另一方向动作的锁。
    visual.stage = snapshot.direction === 'up' || snapshot.direction === 'down'
      ? 'moving'
      : visual.position === 'lower' ? 'lower' : visual.position === 'upper' ? 'ready' : 'moving'
    return getVisualState()
  }

  /** 只读视觉快照；stage 仅用于界面文案，不在三维模型中挂接任何指示灯。 */
  function getVisualState() {
    const moving = visual.stage === 'moving'
    return {
      progress: visual.progress,
      position: visual.position,
      stage: visual.stage,
      moving,
      locked: visual.stage === 'locked',
      vehicleVisible: visual.vehicleVisible,
      centerMm: visual.centerMm,
      offsetMm: visual.progress === 0 ? 0 : -travel * visual.progress,
      movingAssemblyY: movingAssembly.position.y
    }
  }

  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    if (vehicle?.dispose) vehicle.dispose()

    // 只清理本工厂自建的型材与活动轨资源；模拟车由 vehicle.dispose 自行释放。
    const geometries = new Set()
    const materials = new Set()
    for (const root of [railModel.group]) {
      root.traverse((obj) => {
        if (!obj.isMesh) return
        if (obj.geometry) geometries.add(obj.geometry)
        const list = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
        for (const material of list) materials.add(material)
      })
    }
    for (const geometry of geometries) geometry.dispose?.()
    for (const material of materials) {
      if (!externalMaterials.has(material)) material.dispose?.()
    }
    if (group.parent) group.parent.remove(group)
    visual.vehicleVisible = false
  }

  const initial = createLiftState(config)
  applyState(initial)

  return {
    group,
    setProgress,
    applyState,
    getVisualState,
    dispose,
    length,
    travel,
    config,
    layout,
    vehicle,
    parts: {
      movingAssembly,
      movingRail,
      movingRailModel: railModel,
      vehicleGroup: vehicle?.group ?? null
    }
  }
}

/**
 * 对接公共注册表的独立模块定义（t13 仍只导出，不改 trackRegistry.js；t9 统一接入）。
 * 端口/路径单位 mm：仅在上位对齐静止时存在一条 in ↔ out 的 through 通路。
 * 上位静止默认放开，但静止位置不是换取升降的开关；运动中与下位禁止两端通行。
 * 使用方应以 state.entryOpen / state.exitOpen / state.throughAllowed 做运行时门控。
 */
export const LIFT_MODULE = Object.freeze({
  id: 'lift',
  name: '载车提升切轨',
  kind: 'lift',
  uiKind: '提升切轨',
  tone: '#22d3ee',
  editable: true,
  params: Object.freeze({
    length: Object.freeze({
      label: '活动轨长',
      unit: 'mm',
      min: LIFT_MIN_LENGTH_MM,
      max: LIFT_MAX_LENGTH_MM,
      step: LIFT_LENGTH_STEP_MM,
      default: LIFT_DEFAULT_LENGTH_MM
    }),
    travel: Object.freeze({
      label: '升降行程',
      unit: 'mm',
      min: LIFT_MIN_TRAVEL_MM,
      max: LIFT_MAX_TRAVEL_MM,
      step: LIFT_TRAVEL_STEP_MM,
      default: LIFT_DEFAULT_TRAVEL_MM
    })
  }),
  entryPort: 'in',
  ports(params = {}) {
    const { length } = normalizeLiftConfig(params)
    const half = length / 2
    return [
      { id: 'in', x: 0, y: 0, z: -half, dirX: 0, dirY: 0, dirZ: -1, label: '入口（后端，-Z）' },
      { id: 'out', x: 0, y: 0, z: half, dirX: 0, dirY: 0, dirZ: 1, label: '出口（前端，+Z）' }
    ]
  },
  paths(params = {}) {
    const { length } = normalizeLiftConfig(params)
    const half = length / 2
    return [
      {
        id: 'through',
        from: 'in',
        to: 'out',
        points: [
          { x: 0, y: 0, z: -half },
          { x: 0, y: 0, z: half }
        ],
        // 供 t9 地图通行判定读取；原注册表不会自动执行状态门控。
        requiresUpperAligned: true,
        allowedPhases: [LIFT_PHASE.UPPER_IDLE],
        gate: 'runtime',
        activeProgress: [0, 0]
      }
    ]
  },
  actions: Object.freeze([
    Object.freeze({ id: LIFT_ACTION.UP, label: '总成上升', control: 'direction' }),
    Object.freeze({ id: LIFT_ACTION.DOWN, label: '总成下降', control: 'direction' }),
    Object.freeze({ id: LIFT_ACTION.RESET, label: '复位到上位静止空轨', control: 'reset' })
  ]),
  interlocks: Object.freeze([
    Object.freeze({
      id: 'endpoint-motion-interlock',
      type: 'motion-gate',
      description: '仅上位对齐静止放通两端；升降中两端禁驶入/驶出，下位静止仍禁行，只有回到上位静止才重新开放。不布置固定门，不使用静止端位阻挡另一方向动作',
      ports: Object.freeze(['in', 'out']),
      paths: Object.freeze(['through']),
      requireRuntimeGate: true,
      lowerStaticAllowed: false,
      motionOnly: true,
      activeProgress: Object.freeze([0, 0])
    }),
    Object.freeze({
      id: 'no-reversal-while-moving',
      type: 'direction-switch-protection',
      description: '运动中仅允许 ADVANCE / 可选 RESET；拒绝重复同向与未到端提前换向。静止时相反方向不受静态位置或锁定判定阻挡',
      actions: Object.freeze([LIFT_ACTION.ADVANCE]),
      source: 'direction-locked'
    }),
    Object.freeze({
      id: 'car-follows-rail',
      type: 'moving-payload',
       description: '已在轨的车与活动工字轨作同组刚体，随整段轨道上升或下降，不检查空重、不校验整车在段，不增删车；车载顶升与本升降互不替代',
      actions: Object.freeze([LIFT_ACTION.UP, LIFT_ACTION.DOWN]),
      allowEmpty: true,
      allowLoaded: true,
      addOrRemoveVehicle: false
    })
  ]),
  create(params = {}, { materials = null } = {}) {
    return createLiftTrack(RAIL_PROFILE, { ...params, materials })
  }
})

export default LIFT_MODULE
