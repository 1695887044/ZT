import * as THREE from 'three'
import { MM, RAIL_PROFILE, runwayY } from './railProfile.js'
import { createStaticRail, createRgvVehicle } from './rgvVehicle.js'
import { createFlipState, flipRollQuaternion, FLIP_ROLL_AXIS } from './flipState.js'

/**
 * 单根固定工字轨翻转演示模型（仅前端运动学，不注册进共享地图或调度）。
 *
 * 只有一根 1720 mm 工字轨，小车与轨道同属 rig，二者绕工字轨纵向 Z 轴同步翻转。
 * 0°：车轮在工字轨下翼缘上表面（y=0.135），小车位于轨顶侧；
 * 180°：小车倒挂于轨底侧，车轮贴合同一根工字轨上翼缘下表面（y=0.555），车头仍朝世界 +Z。
 * 轨道保持固定，小车倒挂后沿同一根工字轨下方朝世界 −Z 送出/回座；轮子按 dz / R 滚动。
 */
export const FLIP_GEOMETRY = Object.freeze({
  unitsPerSceneUnitMm: 180,
  minRailLengthMm: 200,
  railLengthMm: 1720,
  // Dual-head vehicle's actual plate half-length: 2.56 scene units.
  vehicleHalfLengthScene: 1.28,
  exitClearanceScene: 0.05,
})

export function flipLayout(profile = RAIL_PROFILE, options = {}) {
  const g = FLIP_GEOMETRY
  const railLengthMm = Number.isFinite(Number(options.railLengthMm))
    ? Number(options.railLengthMm)
    : g.railLengthMm
  if (railLengthMm < g.minRailLengthMm) {
    throw new RangeError(`railLengthMm must be >= ${g.minRailLengthMm} mm`)
  }
  const railDepth = railLengthMm * MM
  const railHalfDepth = railDepth / 2
  const requestedExitDistance = options.exitDistance
  const minimumExitDistance = g.vehicleHalfLengthScene + g.exitClearanceScene
  const maximumExitDistance = railHalfDepth - g.vehicleHalfLengthScene
  const defaultExitDistance = requestedExitDistance ?? 3.27
  const exitDistance = options.flipOnly
    ? 0
    : requestedExitDistance === undefined
      ? Math.max(minimumExitDistance, Math.min(defaultExitDistance, maximumExitDistance))
      : defaultExitDistance
  
  if (!(exitDistance >= minimumExitDistance) && !options.allowShortRail && !options.flipOnly) {
    throw new RangeError(`exitDistance must be >= ${minimumExitDistance} so the whole vehicle clears the rotating envelope`)
  }
  if (!options.flipOnly && requestedExitDistance !== undefined && !(exitDistance <= maximumExitDistance + 1e-9)) {
    throw new RangeError(`exitDistance must be <= ${maximumExitDistance} so the whole vehicle stays on the single fixed rail`)
  }
  const pivotY = profile.webY
  const railTopY = runwayY(profile)
  const undersideCeilingY = profile.topFlangeY - profile.flangeThickness / 2
  // 与原车模同一公式：车轮半径由两翼缘内表面和预留间隙确定，axleY 是实际轮心。
  const wheelRadiusScene = (undersideCeilingY - railTopY - 0.034) / 2
  const axleY = railTopY + wheelRadiusScene
  const invertedVehicleOriginY = 2 * pivotY
  return Object.freeze({
    ...g,
    railLengthMm,
    railDepth,
    railHalfDepth,
    exitDistance,
    minimumExitDistance,
    maximumExitDistance,
    pivotY,
    railAxisY: pivotY,
    runwayY: railTopY,
    undersideCeilingY,
    wheelRadiusScene,
    axleY,
    invertedVehicleOriginY,
    topWheelCenterY: axleY,
    undersideWheelCenterY: invertedVehicleOriginY - axleY,
    topWheelContactY: axleY - wheelRadiusScene,
    undersideWheelContactY: invertedVehicleOriginY - axleY + wheelRadiusScene,
    railTopSurfaceY: profile.topFlangeY + profile.flangeThickness / 2,
    railBottomSurfaceY: profile.bottomFlangeY - profile.flangeThickness / 2,
    railZRange: Object.freeze([-railHalfDepth, railHalfDepth]),
    rotatingSweepZRange: Object.freeze([-g.vehicleHalfLengthScene, g.vehicleHalfLengthScene]),
    vehicleTopZRange: Object.freeze([-g.vehicleHalfLengthScene, g.vehicleHalfLengthScene]),
    vehicleParkedZRange: Object.freeze([-exitDistance - g.vehicleHalfLengthScene, -exitDistance + g.vehicleHalfLengthScene]),
  })
}

function disposeTree(root) {
  const seenGeo = new Set(), seenMat = new Set()
  root.traverse((obj) => {
    if (obj.geometry && !seenGeo.has(obj.geometry)) { seenGeo.add(obj.geometry); obj.geometry.dispose?.() }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const m of mats) if (!seenMat.has(m)) { seenMat.add(m); m.dispose?.() }
  })
}

function sameArray(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export function createFlipTrack(profile = RAIL_PROFILE, options = {}) {
  const requestedLength = Number.isFinite(Number(options.railLengthMm)) ? Number(options.railLengthMm) : FLIP_GEOMETRY.railLengthMm
  const maxExitDistance = requestedLength / (2 * FLIP_GEOMETRY.unitsPerSceneUnitMm) - FLIP_GEOMETRY.vehicleHalfLengthScene
  const state = createFlipState({
    ...options,
    ...(!options.flipOnly && Number.isFinite(maxExitDistance) && Number(options.exitDistance ?? FLIP_GEOMETRY.exitDistance) > maxExitDistance
      ? { exitDistance: maxExitDistance }
      : {})
  })
  const layout = flipLayout(profile, {
    ...state.config,
    allowShortRail: requestedLength < (2 * (FLIP_GEOMETRY.vehicleHalfLengthScene + FLIP_GEOMETRY.vehicleHalfLengthScene + FLIP_GEOMETRY.exitClearanceScene) * FLIP_GEOMETRY.unitsPerSceneUnitMm),
    railLengthMm: requestedLength,
    exitDistance: state.config.flipOnly
      ? 0
      : Math.min(state.config.exitDistance, requestedLength / (2 * FLIP_GEOMETRY.unitsPerSceneUnitMm) - FLIP_GEOMETRY.vehicleHalfLengthScene)
  })
  const root = new THREE.Group()
  root.name = 'flip-track-single-flipping-rail'

  // 唯一工字轨作为旋转 rig 的子节点；轨道与小车一起绕纵向 Z 轴翻转。
  const fixedRail = createStaticRail(profile, { lengthMm: layout.railLengthMm, flow: false })
  fixedRail.group.name = 'single-flipping-i-rail'
  // 抵消 rig 的轴心平移，使初始轨道保持原世界位置；之后随 rig 绕轴翻转。
  fixedRail.group.position.set(0, -layout.pivotY, 0)
  fixedRail.group.rotation.set(0, 0, 0)
  const rig = new THREE.Group()
  rig.name = 'flip-rail-and-vehicle-roll-about-Z'
  rig.position.set(0, layout.pivotY, 0)
  root.add(rig)
  rig.add(fixedRail.group)
  const railPoseBaseline = Object.freeze({
    position: fixedRail.group.position.toArray(),
    quaternion: fixedRail.group.quaternion.toArray(),
    rotation: [fixedRail.group.rotation.x, fixedRail.group.rotation.y, fixedRail.group.rotation.z],
  })

  const vehicle = createRgvVehicle(profile, { cargo: true, screenText: state.config.loaded ? 'FLIP' : 'EMPTY' })
  const cargo = vehicle.group.getObjectByName('cargo')
  vehicle.setCargoVisible(state.config.loaded)
  vehicle.group.name = 'original-dual-head-flip-vehicle'
  // 在 rig 本地坐标：轴心在原点，车体相对轴心下移 pivotY；Z 为小车沿同一根轨的行驶坐标。
  vehicle.group.position.set(0, -layout.pivotY, 0)
  rig.add(vehicle.group)
  const initialWheelRotations = vehicle.wheels.map((wheel) => wheel.rotation.x)
  let driveDistance = 0
  let disposed = false

  function resetWheelMotion() {
    vehicle.wheels.forEach((wheel, index) => { wheel.rotation.x = initialWheelRotations[index] })
    driveDistance = 0
  }

  function sync() {
    const s = state.get()
    // rig 同时携带工字轨和小车，确保两者绕轨道纵向轴同步翻转。
    rig.quaternion.copy(flipRollQuaternion(s.angleDeg, THREE))
    vehicle.group.quaternion.identity()
    vehicle.group.position.set(0, -layout.pivotY, s.vehicleZ)
    // 沿轨行驶：局部 Z 位移 dz 对应车轮滚动 dz/R；倒挂后朝 −Z 行驶得到负向滚动，轮轨无相对滑移。
    const dz = s.vehicleZ - driveDistance
    if (Math.abs(dz) > 1e-12) vehicle.spinWheels(dz / layout.wheelRadiusScene)
    driveDistance = s.vehicleZ
    vehicle.setLampColor(
      s.warning ? '#e5484d'
        : s.state === 'topReady' ? '#26a269'
          : s.state === 'invertedReady' ? '#f5a623'
            : '#4a9eff',
    )
    root.updateMatrixWorld(true)
  }

  function dispatch(action) {
    const s = state.dispatch(action)
    if (action === 'RESET' && !s.warning) resetWheelMotion()
    sync()
    return s
  }
  function update(dt) { const s = state.tick(dt); sync(); return s }
  function reset() { const s = state.reset(); resetWheelMotion(); sync(); return s }

  function getMetrics() {
    root.updateMatrixWorld(true)
    const wheelWorld = []
    for (const wheel of vehicle.wheels) {
      const p = new THREE.Vector3()
      wheel.getWorldPosition(p)
      wheelWorld.push({
        x: p.x,
        y: p.y,
        z: p.z,
        axleY: wheel.position.y,
        localZ: wheel.position.z,
        rotationX: wheel.rotation.x,
        radius: layout.wheelRadiusScene,
        bottomY: p.y - layout.wheelRadiusScene,
        topY: p.y + layout.wheelRadiusScene,
      })
    }
    const cargoWorld = new THREE.Vector3()
    if (cargo) new THREE.Box3().setFromObject(cargo).getCenter(cargoWorld) // 货组原点不在包围盒中心，取实际包围盒中心。
    const vehicleWorld = new THREE.Vector3()
    vehicle.group.getWorldPosition(vehicleWorld)
    const vehicleQuat = new THREE.Quaternion()
    vehicle.group.getWorldQuaternion(vehicleQuat)
    const vehicleForwardWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleQuat)
    const vehicleUpWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(vehicleQuat)
    const rigWorldQuat = new THREE.Quaternion()
    rig.getWorldQuaternion(rigWorldQuat)
    const railWorldPosition = new THREE.Vector3()
    const railWorldQuaternion = new THREE.Quaternion()
    fixedRail.group.getWorldPosition(railWorldPosition)
    fixedRail.group.getWorldQuaternion(railWorldQuaternion)
    const railPosition = fixedRail.group.position.toArray()
    const railQuaternion = fixedRail.group.quaternion.toArray()
    const railRotation = [fixedRail.group.rotation.x, fixedRail.group.rotation.y, fixedRail.group.rotation.z]
    const railPoseUnchanged = sameArray(railPosition, railPoseBaseline.position)
      && sameArray(railQuaternion, railPoseBaseline.quaternion)
      && sameArray(railRotation, railPoseBaseline.rotation)
    const s = state.get()
    let wheelContactSurface = null
    let wheelContactGap = null
    if (s.state === 'topReady') {
      wheelContactSurface = 'rail-top'
      wheelContactGap = Math.max(...wheelWorld.map((wheel) => Math.abs(wheel.bottomY - layout.runwayY)))
    } else if (s.phase === 'underside') {
      wheelContactSurface = 'rail-underside'
      wheelContactGap = Math.max(...wheelWorld.map((wheel) => Math.abs(wheel.topY - layout.undersideCeilingY)))
    }
    return {
      state: s,
      layout,
      // 一根固定轨的结构证据：数量、父节点、局部姿态不变。
      railCount: 1,
      railLengthMm: layout.railLengthMm,
      railName: fixedRail.group.name,
      railParentIsRoot: fixedRail.group.parent === root,
      railParentIsRig: fixedRail.group.parent === rig,
      railPosition,
      railRotation,
      railQuaternion,
      railPoseUnchanged,
      railFixed: false,
      railMovesWithRig: fixedRail.group.parent === rig,
      railWorldPosition: railWorldPosition.toArray(),
      railWorldQuaternion: railWorldQuaternion.toArray(),
      railAxisY: layout.railAxisY,
      pivotY: layout.pivotY,
      railTopSurfaceY: layout.railTopSurfaceY,
      railBottomSurfaceY: layout.railBottomSurfaceY,
      // 小车与 rig 的父子关系和世界姿态。
      mountedToRig: vehicle.group.parent === rig,
      vehiclePositionInRig: vehicle.group.position.toArray(),
      vehicleLocalQuaternion: vehicle.group.quaternion.toArray(),
      rigPosition: rig.position.toArray(),
      rigRotationZ: rig.rotation.z,
      rigQuaternion: rig.quaternion.toArray(),
      rigWorldQuaternion: rigWorldQuat.toArray(),
      rigRollAxis: [...FLIP_ROLL_AXIS],
      cargoChildOfVehicle: !!cargo && cargo.parent === vehicle.group,
      cargoVisible: !!cargo?.visible,
      cargoPosition: cargoWorld.toArray(),
      vehiclePosition: vehicleWorld.toArray(),
      // 车体自身局部 +Z 为车头方向、+Y 为车顶方向；倒挂时车顶朝下，但车头仍朝世界 +Z。
      vehicleForwardWorld: vehicleForwardWorld.toArray(),
      vehicleUpWorld: vehicleUpWorld.toArray(),
      vehicleZ: s.vehicleZ,
      wheelWorld,
      wheelBase: vehicle.wheelBase,
      wheelRadiusScene: layout.wheelRadiusScene,
      wheelRotationX: vehicle.wheels.map((wheel) => wheel.rotation.x),
      wheelContactSurface,
      wheelContactGap,
      undersideCeilingY: layout.undersideCeilingY,
      railZRange: [...layout.railZRange],
      vehicleParkedZRange: [...layout.vehicleParkedZRange],
      uniqueRailMaterials: new Set([fixedRail.railMat]).size,
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    disposeTree(root)
    vehicle.dispose()
    root.clear()
    rig.clear()
  }

  sync()
  return { root, state, layout, rig, rail: fixedRail, fixedRail, railGroup: fixedRail.group, vehicle, dispatch, update, reset, getMetrics, dispose }
}
