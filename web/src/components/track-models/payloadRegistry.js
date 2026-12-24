import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// RGV 背板可扩展载荷注册表。
//
// 约定：
//   · 每个载荷的局部原点在底面中心，+Y 朝上、+Z 朝车头方向，与 `PAYLOAD_MOUNT_Y` 锚点对齐。
//   · 载荷不得侵入车体顶板以下；顶板尺寸 1.2（X）× 2.56（Z）场景单位，即 216 × 460.8 mm。
//   · 工厂返回 { group, update?, setCargoVisible?, ...动作接口, dispose }，由 rgvVehicle 的
//     `payloadMount` 动态挂载/卸载；未挂载时保持原有 cargo 外观不变。
//   · 新增载荷只需在 PAYLOAD_TYPES 追加一项并实现 create(options)，DemoView 会自动出现在下拉框中。

export const PAYLOAD_MOUNT_Y = 0.795

function mk(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.35, ...opts })
}

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const item = new THREE.Mesh(geometry, material)
  item.position.set(x, y, z)
  item.castShadow = true
  item.receiveShadow = true
  return item
}

function disposeGroup(root) {
  root.traverse((obj) => {
    obj.geometry?.dispose?.()
    const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
    for (const m of mats) m.dispose?.()
  })
}

// ---------- 标准托盘（可带/不带料箱） ----------

function createPalletPayload({ withCrate = false } = {}) {
  const group = new THREE.Group()
  group.name = 'payload-pallet'

  const woodMat = mk(0x8d6b43, { roughness: 0.8, metalness: 0.05 })
  const cartonMat = mk(0xd9a15b, { roughness: 0.72, metalness: 0.06 })
  const bandMat = mk(0x9c7a45, { roughness: 0.8, metalness: 0.05 })

  const deck = mesh(new RoundedBoxGeometry(0.98, 0.05, 1.24, 2, 0.012), woodMat, 0, 0.045, 0)
  group.add(deck)
  // 三条纵梁，保持既有 cargo 托盘的比例与配色。
  for (const z of [-0.48, 0, 0.48]) {
    group.add(mesh(new THREE.BoxGeometry(0.94, 0.04, 0.12), woodMat, 0, 0.02, z))
  }

  const crate = new THREE.Group()
  crate.name = 'payload-pallet-crate'
  crate.position.y = 0.07
  group.add(crate)
  crate.add(mesh(new RoundedBoxGeometry(0.82, 0.34, 1.06, 3, 0.03), cartonMat, 0, 0.17, 0))
  for (const z of [-0.34, 0.34]) {
    crate.add(mesh(new THREE.BoxGeometry(0.86, 0.012, 0.05), bandMat, 0, 0.33, z))
  }
  // 料箱四角护片，避免大面积单色。
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      crate.add(mesh(new THREE.BoxGeometry(0.035, 0.34, 0.035), bandMat, sx * 0.4, 0.17, sz * 0.515))
    }
  }

  let cargoVisible = !!withCrate
  function setCargoVisible(visible) {
    cargoVisible = !!visible
    crate.visible = cargoVisible
  }
  setCargoVisible(cargoVisible)

  return {
    group,
    crate,
    setCargoVisible,
    isCargoVisible: () => cargoVisible,
    dispose: () => disposeGroup(group)
  }
}

// ---------- 三轴设备（完整 X/Y/Z 正交线性模组） ----------
//
// 结构（payload 局部坐标：X 左右横向、Z 前后纵向、Y 垂直上下）：
//   · 底部机架 + 四角立柱，四角覆盖背板；
//   · 两侧沿 Z 的固定纵向导轨（Z 轴），移动横梁跨在两根导轨上前后移动；
//   · 横梁顶部沿 X 的横向线性模组（双导轨 + 丝杠 + 端座 + 伺服电机 + 滑块）；
//   · 横向滑块下方悬挂垂直（Y）线性模组（双导轨 + 丝杠 + 伺服电机 + 滑块），
//     滑块底部带末端执行器（夹爪 + 主轴），三个轴动作演示时各自独立往复。
function createThreeAxisPayload({ demo = false } = {}) {
  const group = new THREE.Group()
  group.name = 'payload-three-axis'

  const baseMat = mk(0x2b313a, { roughness: 0.55, metalness: 0.6 })
  const frameMat = mk(0xb7bfcb, { roughness: 0.3, metalness: 0.82 })
  const axisMat = mk(0x6b7684, { roughness: 0.4, metalness: 0.7 })
  const accentMat = mk(0x0ea5e9, { roughness: 0.35, metalness: 0.4 })
  const toolMat = mk(0xd7dee8, { roughness: 0.25, metalness: 0.9 })
  const motorMat = mk(0x394452, { roughness: 0.42, metalness: 0.72 })
  const grooveMat = mk(0x202833, { roughness: 0.55, metalness: 0.55 })
  const labelMat = mk(0xf2b84b, { roughness: 0.6, metalness: 0.12 })

  // 沿 X/Y/Z 轴放置的圆柱（丝杠、销轴、电机壳体）。
  function cylAlong(radius, length, material, axis, x, y, z, segments = 18) {
    const item = mesh(new THREE.CylinderGeometry(radius, radius, length, segments), material, x, y, z)
    if (axis === 'x') item.rotation.z = Math.PI / 2
    if (axis === 'z') item.rotation.x = Math.PI / 2
    return item
  }

  // 伺服电机：壳体 + 轴端盖 + 安装法兰，轴向与所属线性模组一致。
  function servoMotor(axis, x, y, z, scale = 1) {
    const servo = new THREE.Group()
    servo.position.set(x, y, z)
    servo.add(cylAlong(0.05 * scale, 0.09 * scale, motorMat, axis, 0, 0, 0, 20))
    const cap = mesh(new THREE.CylinderGeometry(0.057 * scale, 0.057 * scale, 0.016, 20), axisMat, 0, 0, 0)
    const flange = mesh(new THREE.BoxGeometry(0.1 * scale, 0.1 * scale, 0.018), baseMat, 0, 0, 0)
    if (axis === 'x') {
      cap.rotation.z = Math.PI / 2
      cap.position.x = 0.052 * scale
      flange.rotation.z = Math.PI / 2
      flange.position.x = -0.052 * scale
    } else if (axis === 'z') {
      cap.rotation.x = Math.PI / 2
      cap.position.z = 0.052 * scale
      flange.rotation.x = Math.PI / 2
      flange.position.z = -0.052 * scale
    } else {
      cap.position.y = 0.052 * scale
      flange.position.y = -0.052 * scale
    }
    servo.add(cap)
    servo.add(flange)
    return servo
  }

  // 1) 底部机架 + 四角立柱（覆盖背板四角）。
  group.add(mesh(new RoundedBoxGeometry(1.04, 0.06, 2.04, 2, 0.02), baseMat, 0, 0.04, 0))
  // 机架型材边框与沉头紧固件。
  for (const sx of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.055, 0.055, 1.92), frameMat, sx * 0.47, 0.085, 0))
    for (const sz of [-0.82, 0, 0.82]) group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 12), grooveMat, sx * 0.47, 0.116, sz))
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      group.add(mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.025, 14), axisMat, sx * 0.43, 0.014, sz * 0.91))
      group.add(mesh(new THREE.BoxGeometry(0.09, 0.78, 0.09), frameMat, sx * 0.45, 0.46, sz * 0.9))
      group.add(mesh(new THREE.BoxGeometry(0.13, 0.04, 0.13), baseMat, sx * 0.45, 0.085, sz * 0.9))
      group.add(mesh(new THREE.BoxGeometry(0.13, 0.04, 0.13), baseMat, sx * 0.45, 0.835, sz * 0.9))
      group.add(mesh(new THREE.BoxGeometry(0.012, 0.62, 0.014), grooveMat, sx * 0.45, 0.46, sz * 0.9 + Math.sign(sz) * 0.047))
      for (const yy of [0.13, 0.79]) group.add(mesh(new THREE.BoxGeometry(0.15, 0.018, 0.15), axisMat, sx * 0.45, yy, sz * 0.9))
    }
  }

  // 2) 两侧沿 Z 的固定纵向导轨（Z 轴）。
  for (const sx of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.11, 0.03, 1.78), axisMat, sx * 0.45, 0.865, 0))
    group.add(mesh(new THREE.BoxGeometry(0.045, 0.016, 1.74), frameMat, sx * 0.40, 0.885, 0))
    group.add(mesh(new THREE.BoxGeometry(0.02, 0.014, 1.74), accentMat, sx * 0.37, 0.885, 0))
    for (const sz of [-0.69, 0.69]) {
      group.add(mesh(new RoundedBoxGeometry(0.105, 0.055, 0.13, 2, 0.012), baseMat, sx * 0.45, 0.91, sz))
      group.add(mesh(new THREE.BoxGeometry(0.055, 0.012, 0.08), labelMat, sx * 0.45, 0.942, sz))
    }
    for (const sz of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.14, 0.05, 0.05), baseMat, sx * 0.45, 0.865, sz * 0.9))
    }
  }

  // 3) 跨在两侧导轨上的移动横梁（沿 Z 前后移动）。
  const zBeam = new THREE.Group()
  zBeam.name = 'payload-three-axis-z'
  zBeam.position.set(0, 0.92, -0.12)
  group.add(zBeam)
  zBeam.add(mesh(new RoundedBoxGeometry(0.98, 0.1, 0.16, 2, 0.012), frameMat, 0, 0, 0))
  for (const sx of [-1, 1]) {
    zBeam.add(mesh(new THREE.BoxGeometry(0.78, 0.012, 0.008), grooveMat, 0, 0.018, sx * 0.081))
    zBeam.add(mesh(new THREE.BoxGeometry(0.025, 0.115, 0.19), baseMat, sx * 0.48, 0, 0))
    for (const yy of [-0.025, 0.025]) zBeam.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 10), labelMat, sx * 0.497, yy, 0.035))
  }
  for (const sx of [-1, 1]) {
    zBeam.add(mesh(new THREE.BoxGeometry(0.14, 0.09, 0.22), baseMat, sx * 0.45, -0.03, 0))
    zBeam.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.18), accentMat, sx * 0.45, -0.085, 0))
  }
  // Z 轴伺服电机与驱动座（装在横梁侧面）。
  zBeam.add(mesh(new THREE.BoxGeometry(0.05, 0.1, 0.12), baseMat, 0.47, 0.02, 0))
  zBeam.add(servoMotor('z', 0.52, 0.02, 0, 0.9))

  // 4) 横梁上的 X 横向线性模组。
  zBeam.add(mesh(new THREE.BoxGeometry(0.9, 0.03, 0.13), axisMat, 0, 0.065, 0))
  for (const sz of [-1, 1]) {
    zBeam.add(mesh(new THREE.BoxGeometry(0.84, 0.018, 0.022), frameMat, 0, 0.087, sz * 0.045))
  }
  zBeam.add(cylAlong(0.012, 0.8, toolMat, 'x', 0, 0.08, 0))
  for (let i = -7; i <= 7; i++) zBeam.add(cylAlong(0.015, 0.006, axisMat, 'x', i * 0.048, 0.08, 0, 12))
  for (const sx of [-1, 1]) {
    zBeam.add(mesh(new THREE.BoxGeometry(0.035, 0.06, 0.14), baseMat, sx * 0.435, 0.075, 0))
  }
  zBeam.add(servoMotor('x', -0.48, 0.08, 0, 1))

  // 5) X 滑座 + 悬挂式 Y 线性模组。
  const xCarriage = new THREE.Group()
  xCarriage.name = 'payload-three-axis-x'
  xCarriage.position.set(0, 0.135, 0)
  zBeam.add(xCarriage)
  xCarriage.add(mesh(new RoundedBoxGeometry(0.24, 0.08, 0.2, 2, 0.012), baseMat, 0, 0, 0))
  xCarriage.add(mesh(new THREE.BoxGeometry(0.26, 0.02, 0.17), frameMat, 0, 0.045, 0))
  for (const sz of [-1, 1]) {
    xCarriage.add(mesh(new RoundedBoxGeometry(0.1, 0.045, 0.07, 2, 0.01), axisMat, 0, 0.005, sz * 0.066))
    xCarriage.add(mesh(new THREE.BoxGeometry(0.06, 0.012, 0.012), labelMat, 0, 0.031, sz * 0.066))
  }
  for (const sz of [-1, 1]) {
    xCarriage.add(mesh(new THREE.BoxGeometry(0.16, 0.024, 0.03), accentMat, 0, -0.045, sz * 0.045))
  }

  const yColumn = new THREE.Group()
  yColumn.name = 'payload-three-axis-y-column'
  yColumn.position.set(0, -0.05, 0)
  xCarriage.add(yColumn)
  yColumn.add(mesh(new THREE.BoxGeometry(0.13, 0.14, 0.12), axisMat, 0, -0.02, 0))
  yColumn.add(mesh(new THREE.BoxGeometry(0.11, 0.6, 0.1), frameMat, 0, -0.38, 0))
  yColumn.add(mesh(new THREE.BoxGeometry(0.12, 0.48, 0.012), grooveMat, 0, -0.38, 0.057))
  for (const sx of [-1, 1]) {
    yColumn.add(mesh(new THREE.BoxGeometry(0.022, 0.5, 0.02), axisMat, sx * 0.04, -0.38, 0.055))
  }
  yColumn.add(cylAlong(0.011, 0.46, toolMat, 'y', 0, -0.38, 0.072))
  // Y 轴伺服：装在立柱背面顶端，带安装座与同步带护罩，避免与 X 滑座穿插。
  yColumn.add(mesh(new THREE.BoxGeometry(0.1, 0.07, 0.07), baseMat, 0, -0.055, -0.075))
  yColumn.add(mesh(new THREE.BoxGeometry(0.07, 0.16, 0.04), motorMat, 0, -0.06, -0.045))
  yColumn.add(servoMotor('y', 0, -0.135, -0.095, 0.85))

  // 6) Y 滑块 + 末端执行器（夹爪 + 主轴）。
  const yCarriage = new THREE.Group()
  yCarriage.name = 'payload-three-axis-y'
  yCarriage.position.set(0, -0.15, 0)
  yColumn.add(yCarriage)
  yCarriage.add(mesh(new RoundedBoxGeometry(0.18, 0.08, 0.09, 2, 0.012), baseMat, 0, 0, 0.095))
  yCarriage.add(mesh(new THREE.BoxGeometry(0.16, 0.02, 0.12), axisMat, 0, 0.05, 0.095))

  const tool = new THREE.Group()
  tool.position.set(0, -0.06, 0.095)
  yCarriage.add(tool)
  tool.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1), axisMat, 0, 0, 0))
  tool.add(mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 16), toolMat, 0, -0.15, 0))
  tool.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 18), axisMat, 0, -0.3, 0))
  const fingers = []
  for (const sx of [-1, 1]) {
    const finger = mesh(new THREE.BoxGeometry(0.022, 0.1, 0.045), toolMat, sx * 0.055, -0.37, 0)
    tool.add(finger)
    fingers.push(finger)
  }
  const spindle = mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.08, 12), accentMat, 0, -0.43, 0)
  tool.add(spindle)

  // 7) 轴向状态：x 左右、y 向下行程、z 前后行程。
  const limits = { x: 0.32, y: 0.2, z: 0.5 }
  const axes = { x: 0, y: 0.04, z: -0.12 }
  let demoOn = !!demo
  let demoTime = 0

  function setAxes(next = {}) {
    axes.x = Math.min(limits.x, Math.max(-limits.x, Number(next.x ?? axes.x) || 0))
    axes.y = Math.min(limits.y, Math.max(0, Number(next.y ?? axes.y) || 0))
    axes.z = Math.min(limits.z, Math.max(-limits.z, Number(next.z ?? axes.z) || 0))
    xCarriage.position.x = axes.x
    zBeam.position.z = axes.z
    yCarriage.position.y = -0.15 - axes.y
    return { ...axes }
  }
  setAxes(axes)

  function setDemo(on) {
    demoOn = !!on
    return demoOn
  }

  function update(dt) {
    if (!demoOn) return
    demoTime += dt
    setAxes({
      x: Math.sin(demoTime * 1.5) * 0.3,
      y: 0.07 + 0.07 * Math.sin(demoTime * 2.2 + 1.1),
      z: Math.sin(demoTime * 0.9 + 0.4) * 0.34
    })
    spindle.rotation.y += dt * 8
    for (const finger of fingers) {
      finger.position.x = Math.sign(finger.position.x) * (0.055 + 0.012 * Math.sin(demoTime * 4))
    }
  }

  return {
    group,
    axes,
    limits,
    setAxes,
    setDemo,
    toggleDemo: () => setDemo(!demoOn),
    isDemo: () => demoOn,
    update,
    dispose: () => disposeGroup(group)
  }
}

// ---------- 顶升机构 + 双皮带线 ----------
//
// 两组输送线沿 Z 前后布置，带面沿 X 运动，端辊轴向为 Z。尺寸均为场景单位。
export const LIFT_MIN = 0.24
export const LIFT_MAX = 0.52
const SCISSOR_LENGTH = 0.7
const BELT_HALF_LENGTH = 0.41 // 两同步轮轴心之间距离的一半
const BELT_GROUP_Z = [-0.68, 0.68]
const BELT_PAIR_HALF_SPACING = 0.16
const BELT_WIDTH = 0.16
const BELT_GUIDE_OFFSET = BELT_WIDTH / 2 + 0.015
const BELT_GUIDE_WIDTH = 0.016
const ROLLER_RADIUS = 0.036
const BELT_THICKNESS = 0.014
const BELT_RADIUS = ROLLER_RADIUS + BELT_THICKNESS
const CLEAT_HEIGHT = 0.008
const BELT_RUN = 2 * BELT_HALF_LENGTH
// 以带内侧与轮的接触圆计算行程，外侧防滑条共用相同包角。
const BELT_ARC = Math.PI * ROLLER_RADIUS
const BELT_LOOP = 2 * (BELT_RUN + BELT_ARC)
const BELT_SPEED = 0.644 // 保留原直线段每秒 0.92 × 0.7 的移动距离
const LIFT_PLATFORM_HALF_DEPTH = 1.52

// 带体截面由两段公切线和两个半圆构成，内孔紧贴轮面。几何中心在两轮中点。
function beltLoopGeometry(inner, outer, width) {
  function outline(path, radius) {
    path.moveTo(-BELT_HALF_LENGTH, radius)
    path.lineTo(BELT_HALF_LENGTH, radius)
    path.absarc(BELT_HALF_LENGTH, 0, radius, Math.PI / 2, -Math.PI / 2, true)
    path.lineTo(-BELT_HALF_LENGTH, -radius)
    path.absarc(-BELT_HALF_LENGTH, 0, radius, -Math.PI / 2, -3 * Math.PI / 2, true)
    path.closePath()
    return path
  }
  const shape = outline(new THREE.Shape(), outer)
  shape.holes.push(outline(new THREE.Path(), inner))
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 16 })
    .translate(0, 0, -width / 2)
}

// 从左轮顶点出发，沿上行段、右轮包角、回程段和左轮包角依次定位防滑条。
function placeCleat(cleat, distance) {
  const bottom = distance >= BELT_LOOP / 2
  const s = bottom ? distance - BELT_LOOP / 2 : distance
  const sign = bottom ? -1 : 1
  const angle = Math.max(0, s - BELT_RUN) / ROLLER_RADIUS
  const radius = BELT_RADIUS + CLEAT_HEIGHT / 2 - 0.001
  cleat.position.x = sign * (Math.min(s, BELT_RUN) - BELT_HALF_LENGTH + radius * Math.sin(angle))
  cleat.position.y = sign * radius * Math.cos(angle)
  cleat.rotation.z = (bottom ? Math.PI : 0) - angle
}

function createLiftDualBeltPayload({ liftUp = false, beltSpeed = 0 } = {}) {
  const group = new THREE.Group()
  group.name = 'payload-lift-dual-belt'

  const baseMat = mk(0x3a414b, { roughness: 0.55, metalness: 0.55 })
  const frameMat = mk(0xb7bfcb, { roughness: 0.3, metalness: 0.82 })
  const platformMat = mk(0x596575, { roughness: 0.44, metalness: 0.68 })
  const beltMat = mk(0x1f2937, { roughness: 0.82, metalness: 0.05 })
  const stripeMat = mk(0x38786c, { roughness: 0.78, metalness: 0.06 })
  const cleatMat = mk(0x475569, { roughness: 0.78, metalness: 0.08 })
  const rollerMat = mk(0x8b96a4, { roughness: 0.32, metalness: 0.8 })
  const accentMat = mk(0x52727c, { roughness: 0.42, metalness: 0.52 })
  const signalMat = mk(0x10b981, { roughness: 0.4, metalness: 0.35 })
  const motorMat = mk(0x394452, { roughness: 0.42, metalness: 0.72 })
  const darkDetailMat = mk(0x26313c, { roughness: 0.58, metalness: 0.48 })
  const safetyMat = mk(0xe4ad3b, { roughness: 0.62, metalness: 0.08 })
  const axisMat = mk(0x6b7684, { roughness: 0.4, metalness: 0.7 })

  function cylAlong(radius, length, material, axis, x, y, z, segments = 18) {
    const item = mesh(new THREE.CylinderGeometry(radius, radius, length, segments), material, x, y, z)
    if (axis === 'x') item.rotation.z = Math.PI / 2
    if (axis === 'z') item.rotation.x = Math.PI / 2
    return item
  }

  // 底座
  group.add(mesh(new RoundedBoxGeometry(1.08, 0.06, LIFT_PLATFORM_HALF_DEPTH * 2, 2, 0.02), baseMat, 0, 0.04, 0))
  for (const sx of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.05, LIFT_PLATFORM_HALF_DEPTH * 2 - 0.08), frameMat, sx * 0.5, 0.08, 0))
    group.add(mesh(new THREE.BoxGeometry(0.025, 0.028, LIFT_PLATFORM_HALF_DEPTH * 2 - 0.18), darkDetailMat, sx * 0.5, 0.112, 0))
  }
  // 底座横向加强筋：打断大块平面，帮助区分承载底架与上方输送平台。
  for (const z of [-1.2, 0, 1.2]) {
    group.add(mesh(new THREE.BoxGeometry(0.94, 0.018, 0.035), platformMat, 0, 0.082, z))
  }

  // 剪叉：沿 X-Y 平面布置两组 X 形交叉杆（前后各一组，与输送线对齐）。
  const bars = []
  const barGeo = new THREE.BoxGeometry(0.05, SCISSOR_LENGTH, 0.06)
  for (const z of BELT_GROUP_Z) {
    group.add(mesh(new THREE.BoxGeometry(0.72, 0.022, 0.12), axisMat, 0, 0.081, z))
    for (const sx of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.08, 0.03, 0.12), baseMat, sx * 0.34, 0.095, z))
    }
    for (const dir of [-1, 1]) {
      const bar = new THREE.Group()
      // 同一组的两根剪叉杆在 Z 向错开，避免交叉处共面闪烁。
      bar.position.set(0, 0.07 + LIFT_MIN / 2, z + dir * 0.022)
      group.add(bar)
      bar.add(mesh(barGeo, frameMat, 0, 0, 0))
      bar.add(mesh(new THREE.BoxGeometry(0.012, SCISSOR_LENGTH * 0.82, 0.066), axisMat, 0.028, 0, 0))
      for (const end of [-1, 1]) {
        const pin = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 12), accentMat, 0, end * SCISSOR_LENGTH / 2, 0)
        pin.rotation.x = Math.PI / 2
        pin.material = signalMat
        bar.add(pin)
        bar.add(mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.012, 14), darkDetailMat, 0, end * SCISSOR_LENGTH / 2, dir * 0.034))
      }
      bar.add(mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.018, 16), signalMat, 0, 0, dir * 0.038))
      bars.push({ bar, dir })
    }
  }

  // 中央顶升执行器（默认位即伸出，强化“顶升机构”识别）。
  group.add(mesh(new THREE.BoxGeometry(0.16, 0.07, 0.14), baseMat, 0, 0.105, 0))
  group.add(mesh(new THREE.BoxGeometry(0.11, 0.14, 0.11), motorMat, 0, 0.175, 0))
  const actuator = mesh(new THREE.BoxGeometry(0.07, 1, 0.07), axisMat, 0, 0.07 + LIFT_MIN / 2, 0)
  group.add(actuator)
  group.add(mesh(new THREE.BoxGeometry(0.105, 0.12, 0.105), darkDetailMat, 0, 0.13, 0))
  group.add(mesh(new THREE.BoxGeometry(0.018, 0.08, 0.018), safetyMat, 0.061, 0.19, 0.061))

  // 顶升平台
  const liftPlatform = new THREE.Group()
  liftPlatform.name = 'payload-lift-platform'
  group.add(liftPlatform)
  liftPlatform.add(mesh(new RoundedBoxGeometry(1.02, 0.05, 2.0, 2, 0.018), platformMat, 0, 0.05, 0))
  liftPlatform.add(mesh(new THREE.BoxGeometry(1.04, 0.025, LIFT_PLATFORM_HALF_DEPTH * 2 - 0.12), frameMat, 0, 0.085, 0))
  for (const z of [-1.36, -0.68, 0, 0.68, 1.36]) {
    liftPlatform.add(mesh(new THREE.BoxGeometry(0.92, 0.075, 0.06), axisMat, 0, 0.025, z))
    for (const sx of [-1, 1]) liftPlatform.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 10), darkDetailMat, sx * 0.43, 0.071, z))
  }
  // 平台边界和中间分区线，避免四条皮带看起来像独立轨道。
  for (const z of [-1.18, 0, 1.18]) {
    liftPlatform.add(mesh(new THREE.BoxGeometry(0.94, 0.012, 0.022), accentMat, 0, 0.11, z))
  }
  for (const z of BELT_GROUP_Z) {
    for (const dz of [-BELT_PAIR_HALF_SPACING, BELT_PAIR_HALF_SPACING]) {
      liftPlatform.add(mesh(new THREE.BoxGeometry(0.72, 0.018, BELT_WIDTH + 0.02), axisMat, 0, 0.018, z + dz))
    }
  }

  const cleats = []
  const rollers = []
  const deckY = 0.0975
  const rollerY = deckY + 0.032 + BELT_RADIUS
  const guideOuter = BELT_PAIR_HALF_SPACING + BELT_GUIDE_OFFSET + BELT_GUIDE_WIDTH / 2
  const beltGeometry = beltLoopGeometry(ROLLER_RADIUS, BELT_RADIUS, BELT_WIDTH)
  const stripeGeometry = beltLoopGeometry(BELT_RADIUS, BELT_RADIUS + 0.001, 0.009)
  const cleatGeometry = new RoundedBoxGeometry(0.018, CLEAT_HEIGHT, BELT_WIDTH - 0.014, 1, 0.002)
  const cheek = new THREE.Shape()
  // 从侧面可见齿顶、齿槽与轮毂，背后的深色轮芯提供衬底。
  const teeth = 24
  const rootRadius = ROLLER_RADIUS - 0.003
  cheek.moveTo(rootRadius, 0)
  for (let tooth = 0; tooth < teeth; tooth++) {
    for (const offset of [0, 0.16, 0.68, 0.84]) {
      const a = (tooth + offset) * 2 * Math.PI / teeth
      const r = offset === 0 || offset === 0.84 ? rootRadius : ROLLER_RADIUS
      cheek.lineTo(r * Math.cos(a), r * Math.sin(a))
    }
  }
  cheek.closePath()
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5
    const hole = new THREE.Path()
    hole.absarc(0.0215 * Math.cos(angle), 0.0215 * Math.sin(angle), 0.0055, 0, Math.PI * 2, true)
    cheek.holes.push(hole)
  }
  const faceGeometry = new THREE.ExtrudeGeometry(cheek, { depth: 0.006, bevelEnabled: false, curveSegments: 16 })
    .translate(0, 0, -0.003)
  const faceMat = mk(0xdce4ec, { roughness: 0.32, metalness: 0.44 })
  const hubMat = mk(0x405064, { roughness: 0.4, metalness: 0.35 })
  const guideHeight = 0.024
  const guideLength = BELT_RUN - 2 * BELT_RADIUS
  const motorSize = 0.072
  const motorBaseHeight = rollerY - deckY - motorSize / 2
  const motorBase = new THREE.BoxGeometry(0.068, motorBaseHeight, 0.05)
  for (const groupZ of BELT_GROUP_Z) {
    for (const dz of [-BELT_PAIR_HALF_SPACING, BELT_PAIR_HALF_SPACING]) {
      const z = groupZ + dz
      const belt = mesh(beltGeometry, beltMat, 0, rollerY, z)
      belt.name = 'belt-surface'
      liftPlatform.add(belt)
      belt.add(mesh(stripeGeometry, stripeMat))
      // 防滑条随整条环带运动，轮端和底面也保留实体。
      const count = 12
      for (let i = 0; i < count; i++) {
        const cleat = mesh(cleatGeometry, cleatMat)
        cleat.name = 'belt-cleat'
        belt.add(cleat)
        cleats.push({ cleat, phase: (i + 0.25) / count })
      }
      for (const sx of [-1, 1]) {
        const roller = new THREE.Group()
        roller.position.set(sx * BELT_HALF_LENGTH, rollerY, z)
        liftPlatform.add(roller)
        const drum = cylAlong(ROLLER_RADIUS, BELT_WIDTH, hubMat, 'z', 0, 0, 0, 64)
        drum.name = 'belt-roller'
        roller.add(drum)
        for (const side of [-1, 1]) {
          const faceZ = side * BELT_WIDTH / 2
          roller.add(mesh(faceGeometry, faceMat, 0, 0, faceZ + side * 0.003))
          roller.add(cylAlong(0.013, 0.009, hubMat, 'z', 0, 0, faceZ + side * 0.0105, 24))
          roller.add(cylAlong(0.008, 0.007, axisMat, 'z', 0, 0, faceZ + side * 0.0185, 24))
          roller.add(cylAlong(0.0105, 0.006, faceMat, 'z', 0, 0, faceZ + side * 0.037, 32))
          roller.add(cylAlong(0.0065, 0.006, safetyMat, 'z', 0, 0, faceZ + side * 0.043, 6))
        }
        rollers.push(roller)
      }
      // 支架沿两侧托住导向梁，避开下带和防滑条。梁端收至轮心内侧，露出轮廓。
      for (const side of [-1, 1]) {
        const edgeZ = z + side * BELT_GUIDE_OFFSET
        const guide = mesh(new THREE.BoxGeometry(guideLength, guideHeight, BELT_GUIDE_WIDTH), accentMat, 0, rollerY, edgeZ)
        guide.name = 'belt-guide'
        liftPlatform.add(guide)
        liftPlatform.add(mesh(new THREE.BoxGeometry(guideLength, 0.006, BELT_GUIDE_WIDTH), rollerMat, 0, rollerY + guideHeight / 2 + 0.003, edgeZ))
        for (const sx of [-1, 1]) {
          const legX = sx * (BELT_HALF_LENGTH - 0.13)
          const legHeight = rollerY - guideHeight / 2 - deckY
          liftPlatform.add(mesh(new THREE.BoxGeometry(0.055, legHeight, BELT_GUIDE_WIDTH), axisMat, legX, deckY + legHeight / 2, edgeZ))
          liftPlatform.add(mesh(new THREE.BoxGeometry(0.092, 0.015, 0.042), rollerMat, legX, deckY + 0.0075, edgeZ))
          liftPlatform.add(mesh(new THREE.BoxGeometry(0.072, 0.013, 0.012), rollerMat, sx * (BELT_HALF_LENGTH - 0.03), rollerY, edgeZ + side * 0.013))
        }
      }
    }

    // 每组在 +X 端共用一根驱动轴，电机朝平台两端镜像外置。
    const outward = Math.sign(groupZ)
    const shaftHalf = guideOuter + 0.02
    liftPlatform.add(cylAlong(0.0055, shaftHalf * 2, axisMat, 'z', BELT_HALF_LENGTH, rollerY, groupZ))
    const motor = new THREE.Group()
    motor.name = 'belt-drive'
    motor.position.set(BELT_HALF_LENGTH, rollerY, groupZ + outward * shaftHalf)
    motor.rotation.y = outward < 0 ? Math.PI : 0
    liftPlatform.add(motor)
    motor.add(mesh(motorBase, axisMat, 0, deckY - rollerY + motorBaseHeight / 2, 0.026))
    motor.add(mesh(new RoundedBoxGeometry(motorSize, motorSize, 0.052, 2, 0.006), darkDetailMat, 0, 0, 0.026))
    motor.add(cylAlong(0.034, 0.01, safetyMat, 'z', 0, 0, 0.057))
    motor.add(cylAlong(0.031, 0.08, motorMat, 'z', 0, 0, 0.102, 24))
    for (const offset of [0.074, 0.09, 0.106, 0.122]) {
      motor.add(cylAlong(0.033, 0.005, axisMat, 'z', 0, 0, offset, 24))
    }
    motor.add(cylAlong(0.032, 0.01, rollerMat, 'z', 0, 0, 0.147, 24))
  }

  let liftHeight = liftUp ? LIFT_MAX : LIFT_MIN
  let liftTarget = liftUp ? LIFT_MAX : LIFT_MIN
  let beltDir = Math.sign(beltSpeed) || 0
  let beltPhase = 0
  const liftRate = 0.42
  const scissorPivots = []
  for (const z of BELT_GROUP_Z) {
    const pivot = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 16), signalMat, 0, 0.07 + LIFT_MIN / 2, z)
    pivot.rotation.x = Math.PI / 2
    group.add(pivot)
    scissorPivots.push(pivot)
  }

  function applyLift() {
    liftPlatform.position.y = liftHeight + 0.045
    // 剪叉杆绕中心旋转：竖直投影为 liftHeight，水平跨度为固定杆长的自然结果，
    // 下降位即有明显 X 形张开，顶升后更接近立起状态。
    const angle = Math.acos(Math.min(1, Math.max(0, liftHeight / SCISSOR_LENGTH)))
    for (const { bar, dir } of bars) {
      bar.rotation.z = dir * angle
      bar.position.y = 0.07 + liftHeight / 2
    }
    for (const pivot of scissorPivots) pivot.position.y = 0.07 + liftHeight / 2
    actuator.scale.y = Math.max(0.02, liftHeight)
    actuator.position.y = 0.07 + liftHeight / 2
  }

  function applyBelts() {
    for (const item of cleats) {
      const t = (((item.phase + beltPhase) % 1) + 1) % 1
      placeCleat(item.cleat, t * BELT_LOOP)
    }
  }
  applyLift()
  applyBelts()

  function isLiftUp() {
    return liftTarget >= (LIFT_MIN + LIFT_MAX) / 2
  }
  function setLiftTarget(up) {
    liftTarget = up ? LIFT_MAX : LIFT_MIN
    return isLiftUp()
  }
  function toggleLift() {
    return setLiftTarget(!isLiftUp())
  }
  function setLiftProgress(t) {
    const progress = Math.min(1, Math.max(0, Number(t) || 0))
    liftTarget = LIFT_MIN + (LIFT_MAX - LIFT_MIN) * progress
    liftHeight = liftTarget
    applyLift()
  }
  function setBeltSpeed(speed) {
    beltDir = Math.sign(Number(speed) || 0)
    return beltDir
  }
  function cycleBelts() {
    beltDir = beltDir === 0 ? 1 : (beltDir === 1 ? -1 : 0)
    return beltDir
  }

  function update(dt) {
    if (liftHeight !== liftTarget) {
      const step = liftRate * dt
      if (Math.abs(liftTarget - liftHeight) <= step) liftHeight = liftTarget
      else liftHeight += Math.sign(liftTarget - liftHeight) * step
      applyLift()
    }
    if (beltDir !== 0) {
      const travel = beltDir * dt * BELT_SPEED
      beltPhase = (beltPhase + travel / BELT_LOOP) % 1
      applyBelts()
      // 端辊轴向沿 Z，绕自身轴转动，方向与皮带面 X 向移动一致。
      for (const roller of rollers) roller.rotation.z -= travel / ROLLER_RADIUS
    }
  }

  return {
    group,
    liftPlatform,
    isLiftUp,
    getLiftHeight: () => liftHeight,
    isLifting: () => liftHeight !== liftTarget,
    setLiftTarget,
    toggleLift,
    setLiftProgress,
    setBeltSpeed,
    cycleBelts,
    getBeltDir: () => beltDir,
    update,
    dispose: () => disposeGroup(group)
  }
}

// ---------- 注册表 ----------

export const PAYLOAD_TYPES = [
  { id: 'none', name: '无', short: '空载', uiKind: '无载荷' },
  {
    id: 'pallet',
    name: '标准托盘',
    short: '托盘',
    uiKind: '标准托盘',
    actions: ['cargo'],
    create: createPalletPayload
  },
  {
    id: 'three_axis',
    name: '三轴设备',
    short: '三轴',
    uiKind: '三轴设备',
    actions: ['axis'],
    create: createThreeAxisPayload
  },
  {
    id: 'lift_dual_belt',
    name: '顶升+双皮带线',
    short: '顶升皮带',
    uiKind: '顶升双皮带',
    actions: ['lift', 'belt'],
    create: createLiftDualBeltPayload
  }
]

export const PAYLOAD_LIST = PAYLOAD_TYPES.filter((type) => type.id !== 'none')

export function getPayloadDef(id) {
  return PAYLOAD_TYPES.find((type) => type.id === id) || null
}

/** 按注册表 id 创建载荷；未知 id 或 none 返回 null。 */
export function createPayload(id, options = {}) {
  const def = getPayloadDef(id)
  if (!def?.create) return null
  const payload = def.create(options)
  if (!payload) return null
  payload.type = id
  payload.def = def
  return payload
}
