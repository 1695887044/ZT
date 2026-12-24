import * as THREE from 'three'

const MM = 1 / 180
const RADIUS = 300 * MM
const INLET = 204 * MM
const OUTLET = 705 * MM - INLET
const GUIDE_TOP = 30 * MM
const EDGE = 4 * MM
const PLATE_GAP = 3 * MM
const CLEARANCE = 1 * MM
const STRAIGHT_END = 345 * MM

// 端口表（单位 mm，局部坐标）。hand='left' 为源件：公共口沿 +Z 反向进入、A 口沿 −Z 直出、
// B 口沿 −X 左出。hand='right' 是源件先做 z→−z 镜像再绕 Y 转 +90°，公开口朝 −X、
// A 口朝 +X、B 口朝 +Z，用于「主线向东、支线向南右转」的右手分岔。
// 三区域升降行程与端面位置只与局部几何有关，镜像不改变高度逻辑。
export function rotationPorts(hand = 'left') {
  if (hand === 'right') {
    return {
      common: { x: -204, z: 0, outX: -1, outZ: 0 },
      a: { x: 501, z: 0, outX: 1, outZ: 0 },
      b: { x: 300, z: 452.2, outX: 0, outZ: 1 },
      // 分支弧：公共口 —204 → 分支点 (0,0) → 绕圆心 (0,300) R300 → (300,300) → B 口 (300,452.2)
      arc: { x: 0, z: 300, radius: 300 }
    }
  }
  return {
    common: { x: 0, z: 204, outX: 0, outZ: 1 },
    a: { x: 0, z: -501, outX: 0, outZ: -1 },
    b: { x: -452.2, z: -300, outX: -1, outZ: 0 },
    arc: { x: -300, z: 0, radius: 300 }
  }
}

export function createRotationTrack(p, { hand = 'left' } = {}) {
  const group = new THREE.Group()
  group.name = hand === 'right' ? 'rotation-track-right' : 'rotation-track-left'
  const mirrored = hand === 'right'
  const side = mirrored ? THREE.DoubleSide : THREE.FrontSide
  // 右手版靠镜像复用同一套截面；镜像改变三角形绕序，故材质改双面保持正面朝向。
  const body = new THREE.Group()
  body.name = 'mirror-frame'
  if (mirrored) {
    body.scale.z = -1
    body.rotation.y = Math.PI / 2
  }
  group.add(body)
  const fixed = new THREE.Group()
  fixed.name = 'fixed-track'
  body.add(fixed)
  const silver = new THREE.MeshStandardMaterial({ color: 0xc9cfd8, metalness: 0.52, roughness: 0.38, side })
  const groove = new THREE.MeshStandardMaterial({ color: 0x4e5663, metalness: 0.3, roughness: 0.38, side })
  const sideEnd = 506.2 * MM - p.flangeWidth / 2
  const runway = p.bottomFlangeY + p.flangeThickness / 2
  const half = p.flangeWidth / 2

  // 分岔区共用一块下翼缘，俯视图向上对应 -Z，左侧接 B 出口。
  const base = new THREE.Shape()
  base.moveTo(half, -INLET)
  base.lineTo(half, OUTLET)
  base.lineTo(-half, OUTLET)
  const junction = Math.acos((RADIUS - half) / (RADIUS + half))
  base.absarc(-RADIUS, 0, RADIUS + half, junction, Math.PI / 2, false)
  base.lineTo(-sideEnd, RADIUS + half)
  base.lineTo(-sideEnd, RADIUS - half)
  base.absarc(-RADIUS, 0, RADIUS - half, Math.PI / 2, 0, true)
  base.lineTo(-half, -INLET)
  base.closePath()

  function layer(parent, name, shape, bottom, depth, material) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 64 })
    geometry.rotateX(-Math.PI / 2)
    const part = new THREE.Mesh(geometry, material)
    part.name = name
    part.position.y = bottom
    part.castShadow = part.receiveShadow = true
    parent.add(part)
    return part
  }

  // ③ 左边与直行板左边对齐，右边与②共用外圆。仅①和②需要升降槽。
  const plateHalf = half - EDGE
  const boundary = RADIUS + plateHalf
  const split = RADIUS - plateHalf
  const common = new THREE.Shape()
  common.absarc(-RADIUS, 0, boundary, Math.asin(EDGE / boundary), Math.acos(split / boundary), false)
  common.lineTo(-plateHalf, EDGE)
  common.closePath()
  const teal = new THREE.MeshStandardMaterial({ color: 0x169e91, metalness: 0.35, roughness: 0.4, side })
  layer(fixed, 'common-guide', common, runway, GUIDE_TOP, teal)

  function curvedPlate(gap) {
    const shape = new THREE.Shape()
    const outer = boundary + gap
    const inner = split - gap
    const start = split - PLATE_GAP + gap
    const end = RADIUS - 140 * MM - gap
    shape.absarc(-RADIUS, 0, outer, Math.acos(start / outer), Math.acos(end / outer), false)
    shape.absarc(-RADIUS, 0, inner, Math.acos(end / inner), Math.acos(start / inner), true)
    shape.closePath()
    return shape
  }
  function straightPlate(gap) {
    const shape = new THREE.Shape()
    const w = plateHalf + gap
    const r = boundary + PLATE_GAP - gap
    const tip = 60 * MM - gap
    const shoulder = STRAIGHT_END - 70 * MM + gap
    shape.moveTo(w, tip)
    shape.lineTo(w, shoulder - 4 * MM)
    shape.quadraticCurveTo(w, shoulder, w - 4 * MM, shoulder)
    shape.lineTo(17 * MM, shoulder)
    shape.quadraticCurveTo(13 * MM, shoulder, 9 * MM, shoulder + 3 * MM)
    shape.lineTo(-w, STRAIGHT_END - 18 * MM + gap)
    shape.absarc(-RADIUS, 0, r, Math.acos((RADIUS - w) / r), Math.asin(tip / r), true)
    shape.closePath()
    return shape
  }
  base.holes.push(straightPlate(CLEARANCE), curvedPlate(CLEARANCE))
  layer(fixed, 'lower-flange', base, runway - p.flangeThickness, p.flangeThickness, silver)

  // 三个固定接口保留工字截面，中间敞开便于观察低位导向。
  function port(name, x, z, length, angle) {
    const end = new THREE.Group()
    end.name = name
    end.position.set(x, 0, z)
    end.rotation.y = angle
    fixed.add(end)
    function bar(offset, y, width, height, material) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), material)
      mesh.position.set(offset, y, 0)
      mesh.castShadow = mesh.receiveShadow = true
      end.add(mesh)
    }
    bar(0, p.webY, p.webWidth, p.webHeight, silver)
    bar(0, p.topFlangeY, p.flangeWidth, p.flangeThickness, silver)
    for (const sign of [-1, 1]) {
      bar(sign * p.flangeSlotOffset, p.topSlotY, p.flangeSlotWidth, p.flangeSlotThickness, groove)
      bar(sign * p.webSlotOffset, p.webY, p.webSlotWidth, p.webSlotHeight, groove)
    }
  }
  const gap = 2 * CLEARANCE
  port('inlet', 0, (INLET + gap) / 2, INLET - gap, 0)
  port('outlet-A', 0, -(OUTLET + STRAIGHT_END + gap) / 2, OUTLET - STRAIGHT_END - gap, 0)
  port('outlet-B', -(sideEnd + RADIUS + gap) / 2, -RADIUS, sideEnd - RADIUS - gap, Math.PI / 2)

  // 30 mm 从轮子行走面量到导向顶端。下降时顶端收至槽口下方。
  const height = GUIDE_TOP + 3 * MM
  const low = runway - CLEARANCE - height
  const active = new THREE.Color(0x1684df)
  const a = layer(body, 'A-guide', straightPlate(0), low, height, groove.clone())
  const b = layer(body, 'B-guide', curvedPlate(0), low, height, groove.clone())
  const recessed = new THREE.Color(0x828d9d)

  // ①和②共用气缸进度，同步反向升降。
  function setProgress(t) {
    const lift = GUIDE_TOP + CLEARANCE
    const liftB = THREE.MathUtils.clamp(t, 0, 1)
    const liftA = 1 - liftB
    a.position.y = low + lift * liftA
    b.position.y = low + lift * liftB
    a.material.color.lerpColors(recessed, active, liftA)
    b.material.color.lerpColors(recessed, active, liftB)
  }
  setProgress(0)
  return { group, setProgress, hand, ports: rotationPorts(hand) }
}
