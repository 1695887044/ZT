// 统一轨道模块注册表与地图编排内核。
//
// 每个模块声明：
//   id / name / kind / uiKind / tone
//   ports(params)   → 端口表，含局部 (x, y, z) 与朝外单位切向 (dirX, dirY, dirZ)，单位 mm。
//   sidePairs       → 二维拼装时，保持接缝位置并将横移方向换到另一侧的接入口对。
//   paths(params)   → 内部通行路径（端口到端口），点列为局部 (x, y, z)，可带 jump 段（载车横移）。
//   railPlate       → 轨道板共用的附件安装面与里程范围。
//   railPaths(params) → 实体安装中心线，通行路径含横移或折返时单独提供。
//   actions         → 可执行动作接口（进度控制），供后续提升机等新变轨复用。
//   interlocks      → 互锁接口声明（切换中禁止驶入、活动桥独占等）。
//   create(params)  → 3D 模型工厂，返回 { group, setProgress? }。
//
// 布局与端口全部用 mm；只有 create() 内部换算成场景单位。世界坐标 +X 东、+Z 南、Y 向上。
import { RAIL_PROFILE } from './railProfile.js'
import { mapSignFields } from '../signs/signDocument.js'
import { FRICTION_PLATE, PIN_RACK_PLATE } from './railPlates.js'
import { createPinRackTrack } from './pinRackTrack.js'
import { rackMarkerError } from './pinRackAttachments.js'
import { sameLine, lineOf, plateOf, compatibilityError, bindLineModules, normalizeLines, normalizeVehicleLinks, vehicleIds } from './lineConfig.js'
import { pathSegments, physicalRailPaths } from './trackAttachmentPlacement.js'
import { createStaticRail } from './rgvVehicle.js'
import { createCurveTrack, curvePorts } from './curveTrack.js'
import { createRotationTrack, rotationPorts } from './rotationTrack.js'
import { createTranslationTrack } from './translationTrack.js'
import { createDualTransferTrack, dualTransferDimensions, DUAL_TRANSFER_PARAMS } from './dualTransferTrack.js'
import { createSingleRailRotation90, rotation90Ports, ROT90_DEFAULT_LENGTH } from './singleRailRotation90.js'
import { LIFT_MODULE, createLiftTrack, normalizeLiftConfig } from './liftTrack.js'
import { createEndTransferTrack, END_TRANSFER_DEFAULT_PITCH, END_TRANSFER_DEFAULT_LENGTH } from './endTransferTrack.js'
import { SINGLE_MODE_LINE_LAYOUT } from './singleModeLineLayout.js'
import {
  STRAIGHTS, CURVES, ROTATIONS, TRANSLATION, PITCH, T1_LENGTH, T1_OPENING
} from './loopLayout.js'

const TAU = Math.PI * 2

// ---------- 通用小工具 ----------

function port(id, x, z, dirX, dirZ, y = 0, extra = {}) {
  return { id, x, y, z, dirX, dirY: 0, dirZ, ...extra }
}

function pt(x, z, y = 0) {
  return { x, y, z }
}

function arcPoints(cx, cz, radius, a0, a1, steps = 32) {
  const out = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps)
    out.push(pt(cx + radius * Math.cos(a), cz + radius * Math.sin(a)))
  }
  return out
}

function clonePoints(points) {
  return points.map((p) => ({ ...p }))
}

// 反向经过带横移桥的路径时，桥的起止工位也随之对调（例如端头切轨 0→1 的反向是 1→0）。
function reverseJumps(jumps, pointCount) {
  return (jumps || []).map((jump) => {
    const mapped = { ...jump, index: pointCount - 2 - jump.index }
    if (jump.bridge) mapped.bridge = { ...jump.bridge, from: jump.bridge.to, to: jump.bridge.from }
    return mapped
  })
}

// 轨长和里程沿实体轨量取。先绕局部 X 轴抬起 +Z 端，再绕世界 Y 轴转向。
function slopeRadians(params) {
  return (Number(params?.slopeDeg) || 0) * Math.PI / 180
}

export function straightRiseMm(params) {
  return params.length * Math.sin(slopeRadians(params))
}

function incline(instance, y, z) {
  const angle = instance.moduleId === 'straight' ? slopeRadians(instance.params) : 0
  if (!angle) return { y, z }
  const c = Math.cos(angle), s = Math.sin(angle)
  return { y: y * c + z * s, z: z * c - y * s }
}

/** 端口局部坐标 → 世界。实例坐标为中心，直轨的局部 +Z 从入口指向出口。 */
export function localToWorld(instance, p) {
  const rot = instance.rot || 0
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const { y, z } = incline(instance, p.y || 0, p.z)
  return {
    x: instance.x + p.x * cos + z * sin,
    y: (instance.y || 0) + y,
    z: instance.z - p.x * sin + z * cos
  }
}

/** 局部方向 → 世界方向（含坡度，不平移）。 */
export function localDirToWorld(instance, d) {
  const rot = instance.rot || 0
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const { y, z } = incline(instance, d.dirY || 0, d.dirZ)
  return {
    dirX: d.dirX * cos + z * sin,
    dirY: y,
    dirZ: -d.dirX * sin + z * cos
  }
}

// ---------- 模块定义 ----------

// 沿型材局部 +Z 量取全长，面向终点区分左右。横移只改变轨道所处的位置。
function straightRailPath(id, length, x = 0, extra = {}) {
  return { id, ...extra, points: [pt(x, -length / 2), pt(x, length / 2)] }
}

function straightModule() {
  return {
    id: 'straight',
    railPlate: FRICTION_PLATE,
    name: '工字直轨',
    kind: 'straight',
    uiKind: '直轨',
    tone: '#94a3b8',
    editable: true,
    params: {
      // 单模线既有长轨为 7240 mm；编辑输入须覆盖可加载的演示尺寸。
      length: { label: '轨长', unit: 'mm', min: 200, max: 10000, step: 50, default: 1200 },
      slopeDeg: { label: '坡度', unit: '°', min: -89.9, max: 89.9, step: 0.1, default: 0 }
    },
    ports(params) {
      const h = params.length / 2
      return [
        port('in', 0, -h, 0, -1, 0, { label: '入口' }),
        port('out', 0, h, 0, 1, 0, { label: '出口' })
      ]
    },
    paths(params) {
      return [straightRailPath('through', params.length, 0, { from: 'in', to: 'out' })]
    },
    actions: [],
    interlocks: [],
    create(params, { materials } = {}) {
      const rail = createStaticRail(RAIL_PROFILE, { lengthMm: params.length, materials })
      rail.group.rotation.set(-slopeRadians(params), 0, 0, 'YXZ')
      return {
        group: rail.group,
        flowParts: { depth: rail.depth, flowDots: rail.flowDots, flowMat: rail.flowMat },
        applyTheme: rail.applyTheme
      }
    }
  }
}

function curveModule(hand) {
  // 一件完整 90° R300 固定弯：源件沿 +Z 进入、沿 −X 离开；镜像件沿 +Z 进入、沿 +X 离开。
  const s = hand === 'left' ? 1 : -1
  const entry = { x: -s * 233, z: -287 }
  const entryTangent = { x: -s * 233, z: -67 }
  const center = { x: s * 67, z: -67 }
  const exitTangent = { x: s * 67, z: 233 }
  const exit = { x: s * 287, z: 233 }
  const localPoints = (() => {
    const a0 = Math.atan2(entryTangent.z - center.z, entryTangent.x - center.x)
    const a1 = Math.atan2(exitTangent.z - center.z, exitTangent.x - center.x)
    const arc = arcPoints(center.x, center.z, 300, a0, a1, 32)
    // 端面与切点之间各保留一段直轨，弧段起终点与直段重合，故去掉重复点。
    const points = [pt(entry.x, entry.z), pt(entryTangent.x, entryTangent.z)]
    for (let i = 1; i < arc.length - 1; i++) points.push(arc[i])
    points.push(pt(exitTangent.x, exitTangent.z), pt(exit.x, exit.z))
    return points
  })()
  return {
    id: `curve-${hand}`,
    railPlate: FRICTION_PLATE,
    name: hand === 'left' ? '90° 固定弯轨 · 左' : '90° 固定弯轨 · 右',
    kind: 'curve',
    uiKind: '固定弯轨',
    tone: '#64748b',
    hand,
    editable: true,
    params: {},
    entryPort: 'entry',
    ports() {
      return [
        port('entry', entry.x, entry.z, 0, -1, 0, { label: '入口' }),
        port('exit', exit.x, exit.z, s, 0, 0, { label: '出口' })
      ]
    },
    paths() {
      return [{ id: 'through', from: 'entry', to: 'exit', points: clonePoints(localPoints) }]
    },
    actions: [],
    interlocks: [],
    create(_params, { materials } = {}) {
      return createCurveTrack(RAIL_PROFILE, { hand, materials })
    }
  }
}

function rotationModule(hand) {
  const p = rotationPorts(hand)
  const ports = [
    port('common', p.common.x, p.common.z, p.common.outX, p.common.outZ, 0, { label: '公共口' }),
    port('a', p.a.x, p.a.z, p.a.outX, p.a.outZ, 0, { label: 'A 口（直行）' }),
    port('b', p.b.x, p.b.z, p.b.outX, p.b.outZ, 0, { label: 'B 口（分支）' })
  ]
  let straightPoints
  let branchPoints
  if (hand === 'right') {
    straightPoints = [pt(-204, 0), pt(501, 0)]
    branchPoints = [
      pt(-204, 0),
      pt(0, 0),
      ...arcPoints(0, 300, 300, -Math.PI / 2, 0, 32),
      pt(300, 452.2)
    ]
  } else {
    straightPoints = [pt(0, 204), pt(0, -501)]
    branchPoints = [
      pt(0, 204),
      pt(0, 0),
      ...arcPoints(-300, 0, 300, 0, -Math.PI / 2, 32),
      pt(-452.2, -300)
    ]
  }
  return {
    id: `rotation-${hand}`,
    railPlate: FRICTION_PLATE,
    name: hand === 'left' ? '旋转切轨 · 左' : '旋转切轨 · 右',
    kind: 'rotation',
    uiKind: '旋转切轨',
    tone: '#38bdf8',
    hand,
    editable: true,
    params: {},
    entryPort: 'common',
    ports() {
      return ports
    },
    paths() {
      return [
        { id: 'a', from: 'common', to: 'a', points: straightPoints },
        { id: 'b', from: 'common', to: 'b', points: clonePoints(branchPoints) }
      ]
    },
    actions: [
      { id: 'switch', label: '切换 A/B 口', control: 'progress', min: 0, max: 1 }
    ],
    interlocks: [
      {
        id: 'switch-lock',
        type: 'exclusion',
        description: '整个 0<t<1 切换过程禁止驶入，两端互锁',
        ports: ['common', 'a', 'b']
      }
    ],
    create() {
      return createRotationTrack(RAIL_PROFILE, { hand })
    }
  }
}

function translationModule() {
  return {
    id: 'translation',
    railPlate: FRICTION_PLATE,
    name: '载车平移切轨',
    kind: 'translation',
    uiKind: '平移切轨',
    tone: '#a78bfa',
    editable: true,
    params: {
      pitch: { label: '中心距 / 横移行程', unit: 'mm', min: 200, max: 4000, step: 10, default: PITCH },
      length: { label: '总长', unit: 'mm', min: 200, max: 3000, step: 10, default: T1_LENGTH },
      opening: { label: '活动轨开口', unit: 'mm', min: 100, max: 2000, step: 10, default: T1_OPENING }
    },
    entryPort: 'a-rear',
    sidePairs: [['a-rear', 'b-rear'], ['a-front', 'b-front']],
    // 同一根活动桥分别对齐 A、B 线。安装过程中不会因里程越过中点而跳到另一条线。
    railPaths({ pitch, length }) {
      return [
        straightRailPath('a-through', length, -pitch / 2, { from: 'a-rear', to: 'a-front', label: 'A 线直通' }),
        straightRailPath('b-through', length, pitch / 2, { from: 'b-rear', to: 'b-front', label: 'B 线直通' })
      ]
    },
    // 旧地图用跨线行车路径保存附件，按原来所在的半段还原到对应直通线。
    legacyRailPath(pathId, offset, length) {
      const firstHalf = offset <= length / 2
      if (pathId === 'cross-a-b') return firstHalf ? 'a-through' : 'b-through'
      if (pathId === 'cross-b-a') return firstHalf ? 'b-through' : 'a-through'
      return pathId
    },
    ports(params) {
      const half = params.pitch / 2
      const hl = params.length / 2
      return [
        port('a-rear', -half, -hl, 0, -1, 0, { label: 'A 线后端' }),
        port('a-front', -half, hl, 0, 1, 0, { label: 'A 线前端' }),
        port('b-rear', half, -hl, 0, -1, 0, { label: 'B 线后端' }),
        port('b-front', half, hl, 0, 1, 0, { label: 'B 线前端' })
      ]
    },
    paths(params) {
      const half = params.pitch / 2
      const hl = params.length / 2
      return [
        {
          id: 'cross-a-b',
          from: 'a-rear',
          to: 'b-front',
          points: [pt(-half, -hl), pt(-half, 0), pt(half, 0), pt(half, hl)],
          jumps: [{ index: 1, bridge: { from: 0, to: 1 } }]
        },
        {
          id: 'cross-b-a',
          from: 'b-rear',
          to: 'a-front',
          points: [pt(half, -hl), pt(half, 0), pt(-half, 0), pt(-half, hl)],
          jumps: [{ index: 1, bridge: { from: 1, to: 0 } }]
        },
        { id: 'a-through', from: 'a-rear', to: 'a-front', points: [pt(-half, -hl), pt(-half, hl)] },
        { id: 'b-through', from: 'b-rear', to: 'b-front', points: [pt(half, -hl), pt(half, hl)] }
      ]
    },
    actions: [
      { id: 'translate', label: '载车平移', control: 'progress', min: 0, max: 1 }
    ],
    interlocks: [
      {
        id: 'bridge-occupancy',
        type: 'exclusive-occupancy',
        description: '同一时刻只允许一台车占用活动桥，横移过程禁止上下车',
        ports: ['a-rear', 'a-front', 'b-rear', 'b-front']
      }
    ],
    create(params) {
      const model = createTranslationTrack(RAIL_PROFILE, {
        pitch: params.pitch,
        length: params.length,
        opening: Math.min(params.opening, params.length - 20)
      })
      return { group: model.group, setProgress: model.setProgress, opening: model.opening }
    }
  }
}

// 单轨 90° 旋转切轨：一根中心旋转工字直轨，直角交叉的四端口。
// progress=0 轨沿 X 轴（west ↔ east），progress=1 轨沿 Z 轴（north ↔ south）。
function singleRailRotation90Module() {
  return {
    id: 'rot90_single',
    railPlate: FRICTION_PLATE,
    name: '单轨 90° 旋转切轨',
    kind: 'rotation',
    uiKind: '单轨 90° 旋转',
    tone: '#14b8a6',
    editable: true,
    params: {
      length: { label: '旋转轨长', unit: 'mm', min: 1000, max: 1200, step: 10, default: ROT90_DEFAULT_LENGTH }
    },
    entryPort: 'west',
    ports(params) {
      const table = rotation90Ports(params.length)
      return [
        port('west', table.west.x, table.west.z, table.west.outX, table.west.outZ, 0, { label: '西口（X−）' }),
        port('east', table.east.x, table.east.z, table.east.outX, table.east.outZ, 0, { label: '东口（X+）' }),
        port('north', table.north.x, table.north.z, table.north.outX, table.north.outZ, 0, { label: '北口（Z−）' }),
        port('south', table.south.x, table.south.z, table.south.outX, table.south.outZ, 0, { label: '南口（Z+）' })
      ]
    },
    paths(params) {
      const h = params.length / 2
      return [
        {
          id: 'a',
          from: 'west',
          to: 'east',
          progress: 0,
          points: [pt(-h, 0), pt(h, 0)]
        },
        {
          id: 'b',
          from: 'north',
          to: 'south',
          progress: 1,
          points: [pt(0, -h), pt(0, h)]
        }
      ]
    },
    actions: [
      {
        id: 'rotate90',
        label: '0° ↔ 90° 旋转',
        control: 'progress',
        min: 0,
        max: 1,
        stops: [
          { value: 0, label: '0° 直通 X 轴（west ↔ east）' },
          { value: 1, label: '90° 直通 Z 轴（north ↔ south）' }
        ]
      }
    ],
    interlocks: [
      {
        id: 'rotate-lock',
        type: 'exclusion',
        description: '0<t<1 旋转过程中四个端口全部禁止进车；t=0 仅 west/east 通行，t=1 仅 north/south 通行',
        ports: ['west', 'east', 'north', 'south'],
        states: [
          { progress: 0, open: ['west', 'east'], closed: ['north', 'south'] },
          { progress: 1, open: ['north', 'south'], closed: ['west', 'east'] }
        ]
      }
    ],
    create(params, { materials } = {}) {
      const model = createSingleRailRotation90(RAIL_PROFILE, { length: params.length, materials })
      return { group: model.group, setProgress: model.setProgress }
    }
  }
}

// 提升切轨：直接复用独立简版工厂（一根固定工字轨，可选模拟车），地图内不挂车。
// 正常拼装路线只使用默认上位直通；不会因为进入 3D 预览或运行而自动升降。
function liftModule() {
  return Object.freeze({
    ...LIFT_MODULE,
    railPlate: FRICTION_PLATE,
    create(params, { materials } = {}) {
      return createLiftTrack(RAIL_PROFILE, { ...params, withVehicle: false, materials })
    }
  })
}

// 端头单条切轨：一条活动短轨在 1 号位 / 2 号位之间横移，供单模线两端换轨。
function endTransferModule() {
  return Object.freeze({
    id: 'end-transfer',
    railPlate: FRICTION_PLATE,
    name: '端头单条切轨',
    kind: 'endTransfer',
    uiKind: '端头切轨',
    tone: '#f59e0b',
    editable: true,
    entryPort: 'lane1',
    sidePairs: [['lane1', 'lane2']],
    // 车从同一端进出，行驶两次半轨。附件在 1 号位沿整根活动轨安装，随轨横移。
    railPaths({ pitch = END_TRANSFER_DEFAULT_PITCH, length = END_TRANSFER_DEFAULT_LENGTH } = {}) {
      return [straightRailPath('transfer', length, -pitch / 2, { label: '活动轨' })]
    },
    params: {
      pitch: { label: '轨距', unit: 'mm', default: END_TRANSFER_DEFAULT_PITCH, min: 100, max: 1000, step: 10 },
      length: { label: '活动轨长', unit: 'mm', default: END_TRANSFER_DEFAULT_LENGTH, min: 200, max: 900, step: 10 }
    },
    ports(params = {}) {
      const pitch = Number(params.pitch) || END_TRANSFER_DEFAULT_PITCH
      const length = Number(params.length) || END_TRANSFER_DEFAULT_LENGTH
      const half = length / 2
      return [
        port('lane1', -pitch / 2, half, 0, 1, 0, { label: '1 号位（局部 −X）' }),
        port('lane2', pitch / 2, half, 0, 1, 0, { label: '2 号位（局部 +X）' })
      ]
    },
    paths(params = {}) {
      const pitch = Number(params.pitch) || END_TRANSFER_DEFAULT_PITCH
      const length = Number(params.length) || END_TRANSFER_DEFAULT_LENGTH
      const half = length / 2
      return [
        {
          id: 'transfer',
          from: 'lane1',
          to: 'lane2',
          progress: 0,
          points: [
            // 端头切轨的横移点位于活动轨中点。小车从端口驶入后，
            // 只走半段到中点即停车并切换，完成后再走半段驶出；
            // 不把小车带到活动轨末端再横移，避免车体与平行轨穿模。
            pt(-pitch / 2, half),
            pt(-pitch / 2, 0),
            pt(pitch / 2, 0),
            pt(pitch / 2, half)
          ],
          jumps: [{ index: 1, bridge: { from: 0, to: 1 } }]
        }
      ]
    },
    actions: [
      { id: 'translate', label: '载车平移', control: 'progress', min: 0, max: 1 }
    ],
    interlocks: [
      {
        id: 'bridge-occupancy',
        type: 'exclusion',
        description: '同一时刻只允许一台车占用活动桥，横移过程禁止上下车。',
        ports: ['lane1', 'lane2']
      }
    ],
    create(params, { materials } = {}) {
      return createEndTransferTrack(RAIL_PROFILE, { ...params, materials })
    }
  })
}

function dualTransferModule() {
  return {
    railPlate: FRICTION_PLATE,
    id: 'dual-transfer', kind: 'dualTransfer', name: '双轨平移切轨', uiKind: '双轨平移切轨',
    editable: true, tone: '#499bda', entryPort: 'main-in', params: DUAL_TRANSFER_PARAMS,
    // 调转前后端，保持主干道与支轨各自的接线角色。
    sidePairs: [['main-in', 'main-out'], ['branch-in', 'branch-out']],
    // 端口属于固定接线位置，不能随活动轨一起移动。副轨在外侧待机时没有端口。
    ports(params) {
      const { length, pitch } = dualTransferDimensions(params)
      const h = length / 2
      return [
        port('main-in', 0, -h, 0, -1, 0, { label: '主干道 · 后端' }),
        port('main-out', 0, h, 0, 1, 0, { label: '主干道 · 前端' }),
        port('branch-in', pitch, -h, 0, -1, 0, { label: '2 号位主轨 · 后端', branch: true }),
        port('branch-out', pitch, h, 0, 1, 0, { label: '2 号位主轨 · 前端', branch: true })
      ]
    },
    // 编辑和安装附件时使用 1 号位的两根实体轨。支轨对接口不属于副轨。
    railPaths(params) {
      const { length, pitch } = dualTransferDimensions(params)
      return [
        straightRailPath('main', length, 0, { label: '主轨' }),
        straightRailPath('aux', length, -pitch, { label: '副轨' })
      ]
    },
    defaultMarkers({ length }) {
      const markers = Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, []]))
      markers.mark.push({ id: 'mark-1', pathId: 'main', offset: length / 2, label: '主轨停车', anchor: FRICTION_PLATE.mounts.mark.anchor })
      return markers
    },
    paths(params, instance) {
      const { length, pitch } = dualTransferDimensions(params)
      const h = length / 2
      const stop = (instance?.markers?.mark?.find((m) => m.pathId === 'main')?.offset ?? h) - h
      const transfer = (id, from, to, direction) => ({
        id, from, to,
        points: [pt(0, -direction * h), pt(0, stop), pt(pitch, stop), pt(pitch, direction * h)],
        jumps: [{ index: 1, bridge: { from: 0, to: 1 } }]
      })
      return [
        { id: 'main-through', from: 'main-in', to: 'main-out', points: [pt(0, -h), pt(0, h)] },
        { id: 'branch-through', from: 'branch-in', to: 'branch-out', points: [pt(pitch, -h), pt(pitch, h)] },
        transfer('to-front', 'main-in', 'branch-out', 1),
        transfer('to-rear', 'main-out', 'branch-in', -1)
      ]
    },
    actions: [{ id: 'translate', label: '主副轨同步横移', control: 'progress', min: 0, max: 1 }],
    interlocks: [{ id: 'dual-moving', type: 'switching', description: '横移时两轨均禁止进出，副轨对齐主干道后可通行。', ports: ['main-in', 'main-out', 'branch-in', 'branch-out'] }],
    create(params) { return createDualTransferTrack(RAIL_PROFILE, params) }
  }
}

export const TRACK_MODULES = Object.freeze({
  straight: straightModule(),
  'curve-left': curveModule('left'),
  'curve-right': curveModule('right'),
  'rotation-left': rotationModule('left'),
  'rotation-right': rotationModule('right'),
  translation: translationModule(),
  rot90_single: singleRailRotation90Module(),
  lift: liftModule(),
  'end-transfer': endTransferModule(),
  'dual-transfer': dualTransferModule()
})

export const MODULE_LIST = Object.freeze(Object.values(TRACK_MODULES))

/**
 * 地图、单件预览和工程目录共用符号变量。变量只表达左右形态，接入口单独选择。
 * 旧地图和 3D 继续按原 moduleId 寻址，不另存可能与型号冲突的变量字段。
 */
export const MODULE_LIBRARY = Object.freeze([
  { id: 'straight', moduleId: 'straight', uiKind: '直轨', tone: '#94a3b8', icon: 'straight' },
  {
    id: 'curve',
    uiKind: '固定弯轨',
    tone: '#64748b',
    icon: 'curve',
    variants: Object.freeze([
      { key: 'A', moduleId: 'curve-left', label: 'A 左弯', short: '左弯', hand: 'left', hint: '从入口看向出口，向左转 90°' },
      { key: 'B', moduleId: 'curve-right', label: 'B 右弯', short: '右弯', hand: 'right', hint: '从入口看向出口，向右转 90°' }
    ])
  },
  {
    id: 'rotation',
    uiKind: '旋转切轨',
    tone: '#38bdf8',
    icon: 'rotation',
    variants: Object.freeze([
      { key: 'A', moduleId: 'rotation-left', label: 'A 左转分岔', short: '左分岔', hand: 'left', hint: '从公共口看，分支在左侧' },
      { key: 'B', moduleId: 'rotation-right', label: 'B 右转分岔', short: '右分岔', hand: 'right', hint: '从公共口看，分支在右侧' }
    ])
  },
  { id: 'translation', moduleId: 'translation', uiKind: '平移切轨', tone: '#a78bfa', icon: 'translation' },
  { id: 'rot90_single', moduleId: 'rot90_single', uiKind: '单轨 90° 旋转', tone: '#14b8a6', icon: 'rot90' },
  { id: 'lift', moduleId: 'lift', uiKind: '提升切轨', tone: LIFT_MODULE.tone, icon: 'lift' },
  { id: 'end-transfer', moduleId: 'end-transfer', uiKind: '端头切轨', tone: '#f59e0b', icon: 'endTransfer' },
  { id: 'dual-transfer', moduleId: 'dual-transfer', uiKind: '双轨平移切轨', tone: '#499bda', icon: 'dualTransfer' }
])

export function getLibraryEntry(id) {
  return MODULE_LIBRARY.find((entry) => entry.id === id) || null
}

const trackSymbols = new Map(MODULE_LIBRARY.flatMap(family =>
  (family.variants || []).map(variant => [variant.moduleId, { family, variant }])
))

export function getTrackSymbol(moduleId) {
  return trackSymbols.get(moduleId) || null
}

// 旧旋转切轨左右件的局部坐标轴相差 90°。自由放置与单件展示统一按 A 的入口朝向取景。
export function variantRotationOffset(moduleId) {
  const symbol = getTrackSymbol(moduleId)
  if (!symbol || symbol.family.variants[0] === symbol.variant) return 0
  const heading = id => {
    const def = getModule(id)
    const port = def.ports(resolveParams(def, {})).find(p => p.id === def.entryPort)
    return Math.atan2(port.dirZ, port.dirX)
  }
  return heading(moduleId) - heading(symbol.family.variants[0].moduleId)
}

// 板型与机构独立选择，复用直轨端口、里程、工位算法和旧模块 ID。
const rackStraight = {
  ...TRACK_MODULES.straight, railPlate: PIN_RACK_PLATE, name: '齿轮齿条直轨', tone: '#0d9488',
  params: { length: { ...TRACK_MODULES.straight.params.length, default: 480, step: 12 } },
  create({ length }) { return { group: createPinRackTrack(length) } }
}
export function getModule(id, plateId = 'friction') {
  if (!Object.hasOwn(TRACK_MODULES, id) || compatibilityError(id, plateId)) return null
  return plateId === 'pin-rack' ? rackStraight : TRACK_MODULES[id]
}

function lineFields(item) {
  return { ...(item?.lineId ? { lineId: item.lineId } : {}), ...(item?.plateId ? { plateId: item.plateId } : {}) }
}

export function resolveParams(def, params) {
  const out = {}
  for (const [key, spec] of Object.entries(def?.params || {})) {
    const value = params?.[key]
    out[key] = Number.isFinite(Number(value)) ? Number(value) : spec.default
  }
  return out
}

export function createTrackInstance(instance, { materials } = {}) {
  const def = getModule(instance.moduleId, instance.plateId)
  if (!def) throw new Error(`未知轨道模块：${instance.moduleId}`)
  const params = resolveParams(def, instance.params)
  const built = def.create(params, { materials })
  const group = built.group
  group.position.set(instance.x / 180, (instance.y || 0) / 180, instance.z / 180)
  group.rotation.y = instance.rot || 0
  group.name = `${instance.moduleId}-${instance.id}`
  return { ...built, group, params, def }
}

/** 只含模块原生声明的端口（直轨 in/out 等）；不含派生的 T 接驳口。 */
function baseWorldPorts(instance) {
  const def = getModule(instance.moduleId, instance.plateId)
  if (!def) return []
  const params = resolveParams(def, instance.params)
  return def.ports(params).map((p) => {
    const world = localToWorld(instance, p)
    const dir = localDirToWorld(instance, p)
    return { ...p, world, dir }
  })
}

/**
 * 实例的端口世界位姿（mm）。
 * 直轨实例可带可选 taps:[{portId,z,side}]（z 为局部 +Z 从中心起算，side=±1 为接出侧）；
 * 每个 tap 在这里派生一个合成端口，参数在 port 上带 tap:true、side，便于界面/工具与普通端口区分。
 * 无 taps 的实例输出与旧版完全同形，不额外增加字段。
 */
export function worldPorts(instance) {
  const base = baseWorldPorts(instance)
  if (!instance || instance.moduleId !== 'straight') return base
  const extra = normalizeTaps(instance).map((t) => {
    const local = {
      id: t.portId,
      x: 0,
      y: 0,
      z: t.z,
      dirX: t.side,
      dirY: 0,
      dirZ: 0,
      label: `接驳口 ${t.portId}`,
      tap: true,
      side: t.side
    }
    return {
      ...local,
      world: localToWorld(instance, local),
      dir: localDirToWorld(instance, local)
    }
  })
  return [...base, ...extra]
}

/** 默认返回端口间路径及横移信息。physical 取编辑状态下的实体轨，供显示和布置附件。 */
export function worldPaths(instance, { physical = false } = {}) {
  const def = getModule(instance.moduleId, instance.plateId)
  if (!def) return []
  const params = resolveParams(def, instance.params)
  const paths = physical ? physicalRailPaths(def, params) : def.paths(params, instance)
  return paths.map((v) => ({
    ...v,
    points: v.points.map((p) => localToWorld(instance, p)),
    jumps: (v.jumps || []).map((j) => ({
      ...j,
      index: j.index,
      from: localToWorld(instance, v.points[j.index]),
      to: localToWorld(instance, v.points[j.index + 1])
    }))
  }))
}

// ---------- 端口连接与空闲端口 ----------

const JOIN_TOLERANCE = 0.8 // mm，允许模型端面接缝
const DIR_TOLERANCE = -0.85 // 两个朝外切向应近似相反

function buildPortIndexWith(instances, includeTaps) {
  const entries = []
  instances.forEach((instance, instanceIndex) => {
    const def = getModule(instance.moduleId)
    if (!def) return
    for (const p of (includeTaps ? worldPorts(instance) : baseWorldPorts(instance))) {
      entries.push({
        key: `${instance.id}:${p.id}`,
        instanceIndex,
        instance,
        portId: p.id,
        port: p,
        world: p.world,
        dir: p.dir,
        ...(p.tap ? { tap: true } : {})
      })
    }
  })
  const links = new Map()
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i]
      const b = entries[j]
      if (links.has(a.key) || links.has(b.key)) continue
      if (a.instance === b.instance || !sameLine(a.instance, b.instance)) continue
      // 销排只在一侧，两个入口或两个出口相接会让啮合面翻到另一边。
      if (a.instance.plateId === 'pin-rack' && a.portId === b.portId) continue
      const dist = Math.hypot(
        a.world.x - b.world.x,
        a.world.y - b.world.y,
        a.world.z - b.world.z
      )
      if (dist > JOIN_TOLERANCE) continue
      const dot = a.dir.dirX * b.dir.dirX + a.dir.dirY * b.dir.dirY + a.dir.dirZ * b.dir.dirZ
      if (dot > DIR_TOLERANCE) continue
      links.set(a.key, b.key)
      links.set(b.key, a.key)
    }
  }
  const free = entries.filter((e) => !links.has(e.key))
  return { entries, links, free }
}

/**
 * 默认端口索引：包含直轨合成 T 接驳口（port.tap===true）。
 * 普通自动工具若只应处理主端口（in/out 等），使用内部 buildPortIndexWith(instances,false)，
 * 不要把空 T 口误当普通缺口，也不要偷占已有 T 连接。
 */
export function buildPortIndex(instances) {
  return buildPortIndexWith(instances, true)
}

// ===== 直轨中段 T 形接驳：数据、候选、规划、路线（正式唯一实现） =====
//
// 模型：straight 实例保持原 id/name/params/station/位置，仅新增可选字段
//   taps: [{ portId:'tap-N', z:<局部 +Z、从中心起算 mm>, side:1|-1（支线接出的局部 ±X 侧） }]
// 每个 tap 在 worldPorts/buildPortIndex 派生一个合成端口；支线本身是普通 straight 实例（station:null）。
// 原直轨不拆分：两端旧连接、id、名称、工位世界点与旧图读写全部保持；旧图没有 taps 字段时行为/输出完全同旧。

export const TAP_EDGE_CLEARANCE_MM = 100
export const TAP_STATION_CLEARANCE_MM = 100
export const TAP_MIN_SPACING_MM = 200
export const TAP_FOREIGN_PORT_CLEARANCE_MM = 30
export const TAP_BRANCH_MIN_LENGTH_MM = 1 // 与自动补段 FIT_MIN_LENGTH 口径一致
export const TAP_BRANCH_MAX_LENGTH_MM = 6000
export const TAP_MAX_SKEW_DEG = 30
export const TAP_JOIN_TOLERANCE_MM = JOIN_TOLERANCE
export const TAP_DIR_TOLERANCE = DIR_TOLERANCE
export const TAP_ROUTE_MAX_STATES = 4096

const TAP_EPS = 1e-9
const TAP_DEG = 180 / Math.PI
const TAP_RAD = Math.PI / 180

function tapCleanZero(v) {
  return Object.is(v, -0) || Math.abs(v) < 1e-12 ? 0 : v
}

function fmt(v, digits = 3) {
  if (!Number.isFinite(v)) return '—'
  const rounded = Number(v.toFixed(digits))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function tapStraightLength(instance) {
  return Number(resolveParams(getModule('straight'), instance?.params).length)
}

/** 读取实例上的合法 taps（浅拷贝）；非直轨或无 taps 返回 []。只做结构过滤。 */
export function normalizeTaps(instance) {
  if (!instance || instance.moduleId !== 'straight' || !Array.isArray(instance.taps)) return []
  return instance.taps
    .filter((t) => t && typeof t.portId === 'string' && Number.isFinite(Number(t.z)) && (Number(t.side) === 1 || Number(t.side) === -1))
    .map((t) => ({ portId: t.portId, z: Number(t.z), side: Number(t.side) }))
}

/** 三维点做完整逆变换。俯视图指针没有 Y，按水平投影换算沿轨里程。 */
export function worldToLocalPoint(instance, world) {
  const rot = instance.rot || 0
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const dx = world.x - instance.x
  const dz = world.z - instance.z
  const x = dx * cos - dz * sin
  const z = dx * sin + dz * cos
  const y = (world.y || 0) - (instance.y || 0)
  const angle = instance.moduleId === 'straight' ? slopeRadians(instance.params) : 0
  if (!angle) return { x, y, z }
  const c = Math.cos(angle), s = Math.sin(angle)
  if (world.y == null) return { x, y: 0, z: z / c }
  return { x, y: y * c - z * s, z: z * c + y * s }
}

function tapAxisWorld(instance) {
  return { x: Math.sin(instance.rot || 0), y: 0, z: Math.cos(instance.rot || 0) }
}

function tapSideWorld(instance, side) {
  const d = localDirToWorld(instance, { dirX: side, dirZ: 0 })
  return { x: d.dirX, y: 0, z: d.dirZ }
}

function tapPointWorld(instance, z) {
  return localToWorld(instance, { x: 0, y: 0, z: Number(z) || 0 })
}

function nextTapPortId(instance) {
  let max = 0
  for (const tap of normalizeTaps(instance)) {
    const m = /^tap-(\d+)$/.exec(tap.portId)
    if (m) max = Math.max(max, Number(m[1]))
  }
  let n = max + 1
  const used = new Set(worldPorts(instance).map((p) => p.id))
  while (used.has(`tap-${n}`)) n++
  return `tap-${n}`
}

function tapNormalizeOptions(options = {}) {
  const num = (value, fallback) => (Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : fallback)
  return {
    edgeClearance: num(options.edgeClearance, TAP_EDGE_CLEARANCE_MM),
    stationClearance: num(options.stationClearance, TAP_STATION_CLEARANCE_MM),
    minSpacing: num(options.minSpacing, TAP_MIN_SPACING_MM),
    foreignPortClearance: num(options.foreignPortClearance, TAP_FOREIGN_PORT_CLEARANCE_MM),
    tickStep: Number.isFinite(Number(options.tickStep)) && Number(options.tickStep) > 0 ? Number(options.tickStep) : 100
  }
}

/** 从闭区间列表中扣除禁区；端点按容差保留，与 tapSlotCheck 的“严格小于阈值才拒绝”一致。 */
function tapSubtractRange(ranges, cutLo, cutHi) {
  const out = []
  for (const [lo, hi] of ranges) {
    if (cutHi < lo - TAP_EPS || cutLo > hi + TAP_EPS) {
      out.push([lo, hi])
      continue
    }
    if (cutLo > lo + TAP_EPS) out.push([lo, cutLo])
    if (cutHi < hi - TAP_EPS) out.push([cutHi, hi])
  }
  return out.filter(([lo, hi]) => hi >= lo - TAP_EPS)
}

/**
 * 中段 T 候选高亮：每根直轨的合法 z 闭区间（扣除两端净距、工位净距、已有 T 间距、邻近外部端口避让），
 * 以及供界面画刻度的 ticks（局部 +Z，从中心起算 mm）。tooShort=true 表示整根直轨太短，没有可开 T 的位置。
 */
export function tapCandidateRanges(instances, options = {}) {
  const opt = tapNormalizeOptions(options)
  const out = []
  instances.forEach((instance, instanceIndex) => {
    if (instance.moduleId !== 'straight') return
    const length = tapStraightLength(instance)
    const h = length / 2
    const base = { instanceId: instance.id, instanceIndex, length, half: h, ranges: [], ticks: [], tooShort: false }
    if (!(Number.isFinite(length) && length >= 2 * opt.edgeClearance - TAP_EPS)) {
      out.push({ ...base, tooShort: true })
      return
    }
    let ranges = [[-h + opt.edgeClearance, h - opt.edgeClearance]]
    const cuts = []
    if (instance.station) cuts.push([Number(instance.station.offset) - opt.stationClearance, Number(instance.station.offset) + opt.stationClearance])
    for (const tap of normalizeTaps(instance)) cuts.push([tap.z - opt.minSpacing, tap.z + opt.minSpacing])
    for (const other of instances) {
      if (other === instance) continue
      for (const port of worldPorts(other)) {
        if (!port.world) continue
        const local = worldToLocalPoint(instance, port.world)
        const lateralSq = local.x * local.x + local.y * local.y
        const r2 = opt.foreignPortClearance * opt.foreignPortClearance
        if (lateralSq > r2 + TAP_EPS) continue
        const radius = Math.sqrt(Math.max(0, r2 - lateralSq))
        cuts.push([local.z - radius, local.z + radius])
      }
    }
    for (const [cutLo, cutHi] of cuts) ranges = tapSubtractRange(ranges, cutLo, cutHi)
    const finalRanges = ranges
      .filter(([lo, hi]) => hi >= lo - 1e-7 && hi >= -h - TAP_EPS && lo <= h + TAP_EPS)
      .map(([lo, hi]) => ({ lo: tapCleanZero(round6(lo)), hi: tapCleanZero(round6(hi)) }))
    const ticks = []
    for (const range of finalRanges) {
      let found = false
      const start = Math.ceil((range.lo - TAP_EPS) / opt.tickStep) * opt.tickStep
      for (let z = start; z <= range.hi + 1e-7; z += opt.tickStep) {
        ticks.push(tapCleanZero(round6(z)))
        found = true
      }
      if (!found) ticks.push(tapCleanZero(round6((range.lo + range.hi) / 2)))
    }
    out.push({ ...base, ranges: finalRanges, ticks: [...new Set(ticks)].sort((a, b) => a - b) })
  })
  return out
}

/**
 * 检查在直轨 instanceId 的局部 z 处开 T 是否合法。
 * 返回 {ok,code,message,z,world}；失败 code 可直接作交互提示分类。
 * options.ignorePortId / options.ignoreForeignKeys 仅给“校验既有 T 几何是否仍合法”的内部场景用：
 * 跳过该 T 自身的重复检查、跳过它已配对的支线端口，避免把正常 T 连接误报为近距离外来端口。
 */
export function tapSlotCheck(instances, instanceId, rawZ, options = {}) {
  const opt = tapNormalizeOptions(options)
  const instance = instances.find((item) => item.id === instanceId)
  const fail = (code, message, extra = {}) => ({ ok: false, code, message, z: Number(rawZ), world: null, ...extra })
  if (!instance) return fail('unknown-rail', `找不到要开 T 接点的直轨 ${instanceId}。`)
  if (instance.moduleId !== 'straight') return fail('not-straight', `只有直轨中段可以开 T 接点（${instanceId} 不是直轨）。`)
  const z = Number(rawZ)
  if (!Number.isFinite(z)) return fail('invalid-z', 'T 接点位置不是有效数字。')
  const length = tapStraightLength(instance)
  const h = length / 2
  if (!(Number.isFinite(length) && length >= 2 * opt.edgeClearance - TAP_EPS)) {
    return fail('rail-too-short', `直轨「${instance.name || '直轨'}」仅 ${fmt(length)} mm，短于开 T 所需的最小长度 ${fmt(2 * opt.edgeClearance)} mm；两端须各留 ${fmt(opt.edgeClearance)} mm 净距。`, { length })
  }
  if (z < -h + opt.edgeClearance - 1e-7 || z > h - opt.edgeClearance + 1e-7) {
    const near = z < 0 ? '入口' : '出口'
    return fail('tap-too-close-to-end', `T 接点距${near}端不足 ${fmt(opt.edgeClearance)} mm（不能落在端口上）；已拒绝，未改动地图。`, { length, half: h, edgeClearance: opt.edgeClearance })
  }
  for (const tap of normalizeTaps(instance)) {
    if (options.ignorePortId && tap.portId === options.ignorePortId) continue
    const dz = Math.abs(z - tap.z)
    if (dz < 1e-6) {
      return fail('duplicate-tap', `此处已有 T 接驳口 ${tap.portId}（局部 z=${fmt(tap.z)} mm）；同一位置不能重复开 T。`, { tap })
    }
    if (dz < opt.minSpacing - 1e-7) {
      return fail('tap-too-close', `与已有 T 接驳口 ${tap.portId} 相距 ${fmt(dz)} mm，小于最小间距 ${fmt(opt.minSpacing)} mm；已拒绝。`, { tap, spacing: opt.minSpacing })
    }
  }
  if (instance.station) {
    const offset = Number(instance.station.offset) || 0
    const dz = Math.abs(z - offset)
    if (dz < opt.stationClearance - 1e-7) {
      return fail('tap-near-station', `T 接点距工位「${instance.station.key}」中心仅 ${fmt(dz)} mm，小于净距 ${fmt(opt.stationClearance)} mm；请换位置或先移开工位。`, { stationKey: instance.station.key, stationOffset: offset })
    }
  }
  const world = tapPointWorld(instance, z)
  const ignoreForeign = options.ignoreForeignKeys instanceof Set
    ? options.ignoreForeignKeys
    : new Set(Array.isArray(options.ignoreForeignKeys) ? options.ignoreForeignKeys : [])
  for (const other of instances) {
    if (other === instance) continue
    for (const port of worldPorts(other)) {
      if (!port.world) continue
      const key = `${other.id}:${port.id}`
      if (ignoreForeign.has(key)) continue
      const d = Math.hypot(port.world.x - world.x, (port.world.y || 0) - (world.y || 0), port.world.z - world.z)
      if (d < opt.foreignPortClearance - 1e-7) {
        return fail('tap-near-foreign-port', `T 接点距「${other.name || other.id}」的端口 ${key} 仅 ${fmt(d)} mm（需≥${fmt(opt.foreignPortClearance)} mm）；此处不能开 T，请换位置。`, { foreignKey: key, distance: d, world })
      }
    }
  }
  return { ok: true, code: null, message: '', z, world }
}

function tapEndpointSortKey(endpoint) {
  if (endpoint.type === 'port') return `0|${endpoint.key}`
  return `1|${endpoint.instanceId}|${endpoint.z.toFixed(6)}`
}

function tapNormalizeEndpoint(instances, raw) {
  if (typeof raw === 'string') return { type: 'port', key: raw }
  if (!raw || typeof raw !== 'object') return null
  if (raw.type === 'port' && typeof raw.key === 'string') return { type: 'port', key: raw.key }
  if (raw.type === 'tap') {
    const instanceId = raw.instanceId ?? raw.straightId
    const z = Number(raw.z)
    if (typeof instanceId !== 'string' || !Number.isFinite(z)) return null
    return { type: 'tap', instanceId, z: round6(tapCleanZero(z)) }
  }
  return null
}

function tapSameEndpoint(a, b) {
  if (a.type !== b.type) return false
  if (a.type === 'port') return a.key === b.key
  return a.instanceId === b.instanceId && Math.abs(a.z - b.z) < 1e-9
}

function tapDotXZ(a, b) {
  return a.x * b.x + a.z * b.z
}

/**
 * 规划一次“直轨中段 T 形接驳支线”（预览与提交共用同一纯函数，不写历史）。
 * 端点 raw：'实例id:端口id'、{type:'port',key}（含已物化的空闲 T 口），或 {type:'tap',instanceId,z}（中段新 T 点；
 * 若 z 与同轨已有 T 口重合（±1e-6）则改为复用该端口，不会重复创建）。两端顺序无关。
 * 返回 ready（instances 为新数组，addedInstances 仅含支线；modifiedInstanceIds 为新增了 T 口的原直轨）
 * 或 rejected（code/reason/message，instances 为原数组，未改动）。
 */
export function previewTapBranch(instances, rawA, rawB, options = {}) {
  const reject = (code, message, extra = {}) => ({
    status: 'rejected', code, reason: code, message, instances, changedIds: [], addedInstances: [], ...extra
  })
  if (instances.some(item => !sameLine(item, instances[0]))) return reject('other-line', 'T 形接驳只能在同一线路内进行。')
  if (instances.some(item => item.plateId === 'pin-rack')) return reject('plate', '齿轮齿条板的 T 形支线尚未确认。')
  const canonical = (ep) => {
    if (!ep || ep.type !== 'tap') return ep
    const rail = instances.find((item) => item.id === ep.instanceId)
    if (!rail || rail.moduleId !== 'straight') return ep
    const existing = normalizeTaps(rail).find((tap) => Math.abs(tap.z - ep.z) < 1e-6)
    return existing ? { type: 'port', key: `${rail.id}:${existing.portId}`, reusedTap: true } : ep
  }
  const ea0 = canonical(tapNormalizeEndpoint(instances, rawA))
  const eb0 = canonical(tapNormalizeEndpoint(instances, rawB))
  if (!ea0 || !eb0) return reject('invalid-endpoint', '接驳端点无效：需要空闲端口或直轨中段 T 接点；未改动地图。')
  if (tapSameEndpoint(ea0, eb0)) return reject('same-endpoint', '起点与终点是同一个位置，无法生成支线；未改动地图。')
  const before = buildPortIndex(instances)
  const entryByKey = new Map(before.entries.map((entry) => [entry.key, entry]))

  for (const ep of [ea0, eb0]) {
    if (ep.type === 'port') {
      const entry = entryByKey.get(ep.key)
      if (!entry) return reject('unknown-port', `端口 ${ep.key} 不存在；未改动地图。`)
      if (before.links.has(ep.key)) return reject('port-not-free', `端口 ${ep.key} 已连接 ${before.links.get(ep.key)}，不是空闲端口；请从空闲端口或直轨中段 T 点起笔。`)
    } else {
      const rail = instances.find((item) => item.id === ep.instanceId)
      if (!rail) return reject('unknown-rail', `找不到直轨 ${ep.instanceId}，无法在其上开 T 接点。`)
      if (rail.moduleId !== 'straight') return reject('not-straight', `${ep.instanceId} 不是直轨，不能开 T 接点。`)
    }
  }
  const kinds = { port: 0, tap: 0 }
  for (const ep of [ea0, eb0]) {
    const other = ea0 === ep ? eb0 : ea0
    if (ep.type === 'port') {
      kinds.port++
      const entry = entryByKey.get(ep.key)
      if (other.type === 'tap' && other.instanceId === entry.instance.id) {
        return reject('same-rail', `支线两端的端口与 T 点都在同一根直轨 ${entry.instance.id} 上，会与主轨自身形成闭合回路/重叠；已拒绝。`)
      }
    } else {
      kinds.tap++
      if (other.type === 'tap' && other.instanceId === ep.instanceId) {
        return reject('same-rail', `同一根直轨 ${ep.instanceId} 上不能取两个 T 点作为支线两端（支线会贴着主轨布置）；已拒绝。`)
      }
    }
  }
  if (kinds.port === 2) {
    const ia = entryByKey.get(ea0.key).instance.id
    const ib = entryByKey.get(eb0.key).instance.id
    if (ia === ib) return reject('same-module', `同一模块 ${ia} 的两个端口不能直接生成支线；已拒绝。`)
  }

  const sorted = [ea0, eb0].sort((p, q) => tapEndpointSortKey(p).localeCompare(tapEndpointSortKey(q)))
  const endpointA = sorted[0]
  const endpointB = sorted[1]
  function geometryOf(endpoint) {
    if (endpoint.type === 'port') {
      const entry = entryByKey.get(endpoint.key)
      return {
        kind: 'port',
        endpoint,
        instanceId: entry.instance.id,
        isTap: entry.port?.tap === true,
        world: { x: entry.world.x, y: entry.world.y || 0, z: entry.world.z },
        dir: { x: entry.dir.dirX, y: entry.dir.dirY || 0, z: entry.dir.dirZ }
      }
    }
    const rail = instances.find((item) => item.id === endpoint.instanceId)
    return {
      kind: 'tap', endpoint, instanceId: rail.id, isTap: true, z: endpoint.z,
      world: tapPointWorld(rail, endpoint.z),
      dir: null, rail
    }
  }
  const A = geometryOf(endpointA)
  const B = geometryOf(endpointB)
  const dx = B.world.x - A.world.x
  const dy = B.world.y - A.world.y
  const dz = B.world.z - A.world.z
  const horizontal = Math.hypot(dx, dz)
  const length = Math.hypot(horizontal, dy)
  if (Math.abs(dy) > TAP_JOIN_TOLERANCE_MM) {
    return reject('height-mismatch', `两端高度差 ${fmt(Math.abs(dy), 3)} mm 超过接缝容差 ${TAP_JOIN_TOLERANCE_MM} mm（跨层/不同标高不能接支线）；未改动地图。`)
  }
  if (horizontal < 1e-9 || length < TAP_BRANCH_MIN_LENGTH_MM - TAP_EPS) {
    return reject('too-short', `支线过短：实测 ${fmt(length)} mm，小于下限 ${TAP_BRANCH_MIN_LENGTH_MM} mm；未改动地图。`, { length })
  }
  if (length > TAP_BRANCH_MAX_LENGTH_MM + TAP_EPS) {
    return reject('too-long', `支线过长：实测 ${fmt(length)} mm，超过上限 ${TAP_BRANCH_MAX_LENGTH_MM} mm；未改动地图。`, { length })
  }
  const u = { x: dx / horizontal, y: 0, z: dz / horizontal }
  const alignMin = Math.cos(TAP_MAX_SKEW_DEG * TAP_RAD)
  if (A.kind === 'port') {
    const align = tapDotXZ(A.dir, u)
    if (align < alignMin - TAP_EPS) {
      return reject('wrong-direction', `端口 ${endpointA.key} 的朝外方向与支线方向不一致（夹角 ${fmt(Math.acos(Math.max(-1, Math.min(1, align))) * TAP_DEG, 1)}°，容差 ±${TAP_MAX_SKEW_DEG}°）；支线须从端口朝外伸出；未改动地图。`)
    }
  }
  if (B.kind === 'port') {
    const alignB = -tapDotXZ(B.dir, u)
    if (alignB < alignMin - TAP_EPS) {
      return reject('wrong-direction', `端口 ${endpointB.key} 的朝外方向与支线方向不一致（夹角 ${fmt(Math.acos(Math.max(-1, Math.min(1, alignB))) * TAP_DEG, 1)}°，容差 ±${TAP_MAX_SKEW_DEG}°）；支线须接入迎向它的端口；未改动地图。`)
    }
  }
  let maxSkewDeg = 0
  const skewByEndpoint = []
  for (const [label, geom] of [[endpointA, A], [endpointB, B]]) {
    if (geom.kind !== 'tap') continue
    const axis = tapAxisWorld(geom.rail)
    const sinSkew = Math.abs(tapDotXZ(u, axis))
    const skewDeg = Math.asin(Math.max(0, Math.min(1, sinSkew))) * TAP_DEG
    if (sinSkew > Math.sin(TAP_MAX_SKEW_DEG * TAP_RAD) + TAP_EPS) {
      return reject('tap-skew-too-large', `支线在 T 点处偏离主轨法线 ${fmt(skewDeg, 2)}°，超过容差 ±${TAP_MAX_SKEW_DEG}°（${geom.endpoint.instanceId} 中段 T 点）；T 形接驳须近似垂直于原直轨；未改动地图。`, { skewDeg, instanceId: geom.endpoint.instanceId })
    }
    const slot = tapSlotCheck(instances, geom.endpoint.instanceId, geom.endpoint.z, options)
    if (!slot.ok) return reject(slot.code, `${slot.message}（${geom.endpoint.instanceId} 中段 T 接点 z=${fmt(geom.endpoint.z)} mm）`, { slot, instanceId: geom.endpoint.instanceId })
    skewByEndpoint.push({ endpoint: label, instanceId: geom.endpoint.instanceId, skewDeg })
    maxSkewDeg = Math.max(maxSkewDeg, skewDeg)
  }
  const branchId = options.id || nextInstanceId(instances)
  if (instances.some((item) => item.id === branchId)) {
    return reject('duplicate-id', `支线编号 ${branchId} 已存在，未改动地图。`, { branchId })
  }
  const def = getModule('straight')
  const probe = {
    ...lineFields(instances[0]), id: branchId, moduleId: 'straight', name: def.name,
    x: tapCleanZero((A.world.x + B.world.x) / 2),
    y: tapCleanZero((A.world.y + B.world.y) / 2),
    z: tapCleanZero((A.world.z + B.world.z) / 2),
    rot: tapCleanZero(Math.atan2(u.x, u.z)),
    params: { length }, station: null
  }
  let working = [...instances]
  const tapsAdded = []
  const endpointKeyA = materializeTap(A, +1)
  const endpointKeyB = materializeTap(B, -1)
  function materializeTap(geom, sign) {
    if (geom.kind === 'port') return geom.endpoint.key
    const desiredOutward = { x: u.x * sign, z: u.z * sign }
    const rail = working.find((item) => item.id === geom.instanceId)
    const sideAxis = tapSideWorld(rail, 1)
    const side = tapDotXZ(desiredOutward, sideAxis) >= 0 ? 1 : -1
    const portId = nextTapPortId(rail)
    const tap = { portId, z: round6(tapCleanZero(geom.z)), side }
    const updatedRail = { ...rail, taps: [...normalizeTaps(rail), tap] }
    working = working.map((item) => (item.id === rail.id ? updatedRail : item))
    const portDir = tapSideWorld(rail, side)
    tapsAdded.push({ instanceId: rail.id, portId, z: tap.z, side, world: { ...geom.world }, dir: { dirX: portDir.x, dirY: 0, dirZ: portDir.z } })
    return `${rail.id}:${portId}`
  }
  working = [...working, probe]
  const after = buildPortIndex(working)
  const nearKey = `${branchId}:in`
  const farKey = `${branchId}:out`
  const linkedBack = (a, b) => after.links.get(a) === b && after.links.get(b) === a
  const brokenOldPairs = []
  for (const [key, partner] of before.links) {
    if (after.links.get(key) !== partner) brokenOldPairs.push(key)
  }
  const pairA = linkedBack(endpointKeyA, nearKey)
  const pairB = linkedBack(endpointKeyB, farKey)
  const portEndpointCount = (A.kind === 'port' ? 1 : 0) + (B.kind === 'port' ? 1 : 0)
  const expectedFreeAfter = before.free.length - portEndpointCount
  const freeCountAfter = after.free.length
  const expectedLinkEntries = before.links.size + 4
  if (!pairA || !pairB || brokenOldPairs.length || freeCountAfter !== expectedFreeAfter || after.links.size !== expectedLinkEntries) {
    const detail = []
    if (!pairA) detail.push(`${endpointKeyA}↔${nearKey} 未成对`)
    if (!pairB) detail.push(`${endpointKeyB}↔${farKey} 未成对`)
    if (brokenOldPairs.length) detail.push(`旧连接被改变：${brokenOldPairs.join('、')}`)
    if (freeCountAfter !== expectedFreeAfter) detail.push(`空闲口 ${freeCountAfter}，预期 ${expectedFreeAfter}`)
    if (after.links.size !== expectedLinkEntries) detail.push(`配对端点数 ${after.links.size}，预期 ${expectedLinkEntries}`)
    return reject('pairing-conflict', `T 形接驳无法只接所选两端（${detail.join('；')}），可能端点附近有竞争端口或 T 点过近；已保留原地图。`, { brokenOldPairs, pairA, pairB, freeCountAfter, expectedFreeAfter })
  }
  const entryWorld = (key) => after.entries.find((entry) => entry.key === key).world
  const errors = {
    a: dist3(A.world, entryWorld(endpointKeyA)),
    b: dist3(B.world, entryWorld(endpointKeyB)),
    branchIn: dist3(entryWorld(endpointKeyA), entryWorld(nearKey)),
    branchOut: dist3(entryWorld(endpointKeyB), entryWorld(farKey))
  }
  errors.max = Math.max(errors.a, errors.b, errors.branchIn, errors.branchOut)
  if (errors.max > TAP_JOIN_TOLERANCE_MM) {
    return reject('pairing-conflict', `T 形接驳端点最大误差 ${fmt(errors.max, 6)} mm 超过接缝容差 ${TAP_JOIN_TOLERANCE_MM} mm；已保留原地图。`, { errors })
  }
  const modifiedIds = [...new Set(tapsAdded.map((item) => item.instanceId))]
  const tapLikeCount = [A, B].filter((geom) => geom.kind === 'tap' || geom.isTap).length
  const mode = tapLikeCount === 0 ? 'port-port' : tapLikeCount === 2 ? 'tap-tap' : 'tap-port'
  const reusedTaps = [A, B]
    .filter((geom) => geom.kind === 'port' && geom.isTap)
    .map((geom) => ({ instanceId: geom.instanceId, portId: entryByKey.get(geom.endpoint.key).portId, key: geom.endpoint.key }))
  const tapNote = tapsAdded.length
    ? `；新增接驳口 ${tapsAdded.map((t) => `${t.instanceId}:${t.portId}(z=${fmt(t.z)} mm, side=${t.side > 0 ? '+X' : '-X'})`).join('、')}`
    : ''
  const reusedNote = reusedTaps.length ? `；复用空闲 T 接驳口 ${reusedTaps.map((t) => t.key).join('、')}` : ''
  const skewNote = tapsAdded.length ? `，T 点处最大斜接 ${fmt(maxSkewDeg, 2)}°（容差 ±${TAP_MAX_SKEW_DEG}°）` : ''
  const message = `已生成 T 形接驳支线「${probe.name}」(${branchId})：长 ${fmt(length)} mm${skewNote}${tapNote}${reusedNote}；原直轨 id/名称/工位/两端旧连接全部保持，新支线两端已成对，空闲端口 ${before.free.length} → ${freeCountAfter}，端点最大误差 ${fmt(errors.max, 6)} mm。`
  return {
    status: 'ready', code: null, mode, instances: working, addedInstances: [probe],
    modifiedInstanceIds: modifiedIds, replacement: probe, branchId, length, skewDeg: maxSkewDeg, skews: skewByEndpoint,
    tapsAdded, reusedTaps, endpointKeys: { a: endpointKeyA, b: endpointKeyB, near: nearKey, far: farKey },
    endpointOrder: [endpointA, endpointB], branchKeys: { near: nearKey, far: farKey },
    targetClosed: true, oldPairsKept: true, brokenOldPairs: [],
    freeCountBefore: before.free.length, freeCountAfter, expectedFreeAfter, endpointErrors: errors, message
  }
}

/** 语义别名：预览与提交共用同一纯规划函数；UI 在松开且 status==='ready' 时把 instances 作为一次 commit。 */
export const planTapBranch = previewTapBranch

/** 含合成 T 接点的转移列表（基础 paths 在前；T 分支/支线间跳转用 tap- 前缀 variantId 标记）。 */
export function tapTransitionsFrom(instance, entryPortId) {
  const def = getModule(instance.moduleId)
  if (!def) return []
  const params = resolveParams(def, instance.params)
  const variants = def.paths(params, instance).map((v) => ({ ...v }))
  if (instance.moduleId === 'straight') {
    const h = params.length / 2
    const taps = normalizeTaps(instance)
    const p = (z) => ({ x: 0, y: 0, z })
    for (const tap of taps) {
      variants.push({ id: `tap-in-${tap.portId}`, from: 'in', to: tap.portId, points: [p(-h), p(tap.z)] })
      variants.push({ id: `tap-out-${tap.portId}`, from: tap.portId, to: 'out', points: [p(tap.z), p(h)] })
    }
    for (let i = 0; i < taps.length; i++) {
      for (let j = i + 1; j < taps.length; j++) {
        variants.push({ id: `tap-link-${taps[i].portId}-${taps[j].portId}`, from: taps[i].portId, to: taps[j].portId, points: [p(taps[i].z), p(taps[j].z)] })
      }
    }
  }
  const out = []
  for (const v of variants) {
    if (v.from === entryPortId) {
      out.push({ variantId: v.id, exitPortId: v.to, points: v.points, jumps: (v.jumps || []).map((j) => ({ ...j })), reversed: false })
    } else if (v.to === entryPortId) {
      const n = v.points.length
      out.push({ variantId: v.id, exitPortId: v.from, points: [...v.points].reverse(), jumps: reverseJumps(v.jumps, n), reversed: true })
    }
  }
  return out
}

/** 把新模块的入口端口吸附到目标端口。 */
export function placeModuleAtPort(moduleId, params, targetWorld, targetDir, entryPortId) {
  const def = getModule(moduleId)
  if (!def) return null
  const resolved = resolveParams(def, params)
  const ports = def.ports(resolved)
  const entry = ports.find((p) => p.id === (entryPortId || def.entryPort)) || ports[0]
  // 旋转后入口朝外切向应与目标端口朝外切向相反。
  const phiEntry = Math.atan2(entry.dirZ, entry.dirX)
  const phiTarget = Math.atan2(-targetDir.dirZ, -targetDir.dirX)
  const rot = phiEntry - phiTarget
  const offset = localToWorld({ moduleId, params: resolved, rot, x: 0, z: 0 }, entry)
  return {
    x: targetWorld.x - offset.x,
    y: (targetWorld.y || 0) - offset.y,
    z: targetWorld.z - offset.z,
    rot,
    params: resolved,
    entryPortId: entry.id
  }
}

/**
 * 在目标空闲端口处拼接模块，并自动挑选入口端口。
 *
 * 只按 def.entryPort 对齐时，模块会以「入口朝外切向与目标端口相反」的姿态吸附，
 * 但同一个缺口的两个空闲端口里往往只有一个能让模块的另一端也对上；点在另一个端口上，
 * 模块就背向缺口伸出去（视觉上像是反向），缺口迟迟闭不上，反复点击还会让两段外伸的
 * 模块互相压住。这里对模块的每个端口各试一次，选出让剩余空闲端口最少的那个姿态，
 * 同分时优先模块默认入口；只有任何端口都闭不上缺口时，才退回默认入口的行为。
 */
export function placeModuleAtPortToFill(moduleId, params, targetWorld, targetDir, instances) {
  const def = getModule(moduleId)
  if (!def) return null
  const resolved = resolveParams(def, params)
  const ports = def.ports(resolved)
  const beforeIndex = buildPortIndex(instances)
  const beforeTaps = beforeIndex.entries.filter((entry) => entry.tap === true)
  const defaultEntryId = def.entryPort && ports.some((p) => p.id === def.entryPort)
    ? def.entryPort
    : ports[0].id
  let best = null
  for (const p of ports) {
    const pose = placeModuleAtPort(moduleId, resolved, targetWorld, targetDir, p.id)
    if (!pose) continue
    const probe = { ...lineFields(instances[0]), id: '__fit-probe__', moduleId, ...pose }
    const trialIndex = buildPortIndex([...instances, probe])
    // 普通放置不得占用空闲 T 口，也不得改变已有 T 连接（T 支线只能经 previewTapBranch 生成）。
    if (beforeTaps.some((entry) => trialIndex.links.get(entry.key) !== beforeIndex.links.get(entry.key))) continue
    const freeCount = trialIndex.free.length
    const defaultRank = p.id === defaultEntryId ? 0 : 1
    if (!best || freeCount < best.freeCount || (freeCount === best.freeCount && defaultRank < best.defaultRank)) {
      best = { pose, freeCount, defaultRank }
    }
  }
  if (!best) return null
  return { ...best.pose, freeCount: best.freeCount }
}

// ---------- 轨长联动、精确补缺与闭环诊断 ----------
//
// 下面三个 FIT_* 常量只用于判断两个空闲端口是否「严格相向同轴、值得按直轨精确补齐」，
// 不是端口连接判据。buildPortIndex 的 JOIN_TOLERANCE / DIR_TOLERANCE 保持不变：
// 补齐用真实坐标反算轨长，不靠放大连接容差把缺口算作闭合。
const FIT_ANGLE_EPS_DEG = 0.001
const FIT_LATERAL_EPS = 0.001 // mm
// 精确补缺特例：内置短接直轨 m7 只有 79 mm，低于手动输入的 200 mm 下限。
// 因此自动补齐允许 [1, max] 的正长度；普通手动输入仍受模块参数 min/max 约束。
const FIT_MIN_LENGTH = 1 // mm
const LINKAGE_MOVE_EPS = 1e-6 // mm

function fmtMm(value, digits = 3) {
  if (!Number.isFinite(value)) return '—'
  const rounded = Number(value.toFixed(digits))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function gapGeometry(from, to) {
  const dot = from.dir.dirX * to.dir.dirX + from.dir.dirY * to.dir.dirY + from.dir.dirZ * to.dir.dirZ
  const dx = to.world.x - from.world.x
  const dy = to.world.y - from.world.y
  const dz = to.world.z - from.world.z
  const along = dx * from.dir.dirX + dy * from.dir.dirY + dz * from.dir.dirZ
  const lateral = Math.hypot(
    dx - from.dir.dirX * along,
    dy - from.dir.dirY * along,
    dz - from.dir.dirZ * along
  )
  const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI
  const opposed = dot <= -Math.cos(FIT_ANGLE_EPS_DEG * Math.PI / 180)
  return { dot, along, lateral, angleDeg, opposed }
}

/**
 * 从某个空闲端口出发，寻找对侧唯一「相向同轴」的空闲端口。
 * baseLength=0 用于新放直轨；baseLength=已有直轨长时用于保持已连端、只延伸自由端。
 * 只做几何分析，不修改 instances；多候选、过短/过长、非同轴都会明确返回，不猜测。
 */
export function analyzeStraightGap(instances, fromKey, baseLength = 0) {
  return analyzeStraightGapFromIndex(buildPortIndex(instances), fromKey, baseLength)
}

function analyzeStraightGapFromIndex(index, fromKey, baseLength = 0) {
  const spec = getModule('straight').params.length
  const from = index.entries.find((entry) => entry.key === fromKey)
  if (!from) {
    return { status: 'invalid-source', message: `源端口 ${fromKey} 不存在。`, candidates: [], nearMisses: [] }
  }
  if (from.port?.tap) {
    return { status: 'tap-port', message: `源端口 ${fromKey} 是 T 接驳口，请使用「T 形支线」工具；普通自动补给不会占用或改动 T 口，未改动地图。`, candidates: [], nearMisses: [] }
  }
  if (!index.free.some((entry) => entry.key === fromKey)) {
    return { status: 'invalid-source', message: `源端口 ${fromKey} 已经连接，不是空闲缺口。`, candidates: [], nearMisses: [] }
  }
  const candidates = []
  const nearMisses = []
  for (const to of index.free) {
    if (to.key === fromKey || to.instance === from.instance || !sameLine(from.instance, to.instance)) continue
    if (to.port?.tap) continue // 空 T 口不是普通直轨缺口候选，也不能出现在最近候选提示中
    const geometry = gapGeometry(from, to)
    const item = {
      sourceKey: fromKey,
      portKey: to.key,
      instanceId: to.instance?.id,
      name: to.instance?.name || '',
      gap: geometry.along,
      length: baseLength + geometry.along,
      angleDeg: geometry.angleDeg,
      lateral: geometry.lateral,
      dot: geometry.dot
    }
    item.inRange = item.length >= FIT_MIN_LENGTH && item.length <= spec.max
    if (geometry.opposed && geometry.along > 0 && geometry.lateral <= FIT_LATERAL_EPS) candidates.push(item)
    else nearMisses.push(item)
  }
  const frontMisses = nearMisses.filter((item) => item.gap > 0)
  const pool = frontMisses.length ? frontMisses : nearMisses
  const nearest = pool.length
    ? pool.slice().sort((a, b) => a.lateral - b.lateral || Math.abs(a.angleDeg - 180) - Math.abs(b.angleDeg - 180) || a.gap - b.gap)[0]
    : null
  let status = 'none'
  if (candidates.length > 1) status = 'ambiguous'
  else if (candidates.length === 1) status = candidates[0].inRange ? 'ready' : 'out-of-range'
  let message = ''
  if (status === 'ready') {
    const c = candidates[0]
    message = baseLength
      ? `相向同轴空闲端 ${c.portKey}：真实轴向缺口 ${fmtMm(c.gap)} mm，轨长 ${fmtMm(baseLength)} + ${fmtMm(c.gap)} = ${fmtMm(c.length)} mm。`
      : `相向同轴空闲端 ${c.portKey}：真实轴向缺口 ${fmtMm(c.gap)} mm，补齐直轨长取 ${fmtMm(c.length)} mm。`
  } else if (status === 'out-of-range') {
    const c = candidates[0]
    message = `真实缺口 ${fmtMm(c.length)} mm 超出可精确补齐范围 ${FIT_MIN_LENGTH}–${spec.max} mm（普通手动轨长 ${spec.min}–${spec.max} mm），未改动。请调整对端模块或删除后重新布置。`
  } else if (status === 'ambiguous') {
    const list = candidates.map((c) => `${c.portKey}（${fmtMm(c.length)} mm）`).join('、')
    message = `发现 ${candidates.length} 个相向同轴候选：${list}，无法判断目标，未改动。请先消除重叠端口或选择「按指定长度」。`
  } else if (nearest) {
    message = `没有可自动补齐的相向同轴空闲端口。最近候选 ${nearest.portKey}：方向夹角 ${fmtMm(nearest.angleDeg)}°、横向偏差 ${fmtMm(nearest.lateral)} mm、轴向差 ${fmtMm(nearest.gap)} mm（要求相向 ≤ ${FIT_ANGLE_EPS_DEG}°、横向 ≤ ${FIT_LATERAL_EPS} mm）。`
  } else {
    message = '除当前端口外没有其它空闲端口可对接。'
  }
  return {
    status,
    sourceKey: fromKey,
    candidates,
    nearMisses,
    nearest,
    baseLength,
    fitMin: FIT_MIN_LENGTH,
    min: spec.min,
    max: spec.max,
    inRangeCount: candidates.filter((c) => c.inRange).length,
    message
  }
}

function uniqueProbeId(instances) {
  let id = '__gap-fit-probe__'
  while (instances.some((instance) => instance.id === id)) id += '_'
  return id
}

/**
 * 在 fromEntry→toEntry 的严格同轴缺口上摆一根精确长度的直轨。
 * base 不包含 instanceId 对应的旧实例；会逐个试入口端口并核对双方 links，
 * 返回 { pose, index } 或 null。只接受真正成对连上的姿态。
 */
function straightPoseForGap(base, fromEntry, toEntry, length, instanceId) {
  const def = getModule('straight', fromEntry.instance.plateId)
  const params = { length }
  const ports = def.ports(params)
  for (const port of ports) {
    const pose = placeModuleAtPort('straight', params, fromEntry.world, fromEntry.dir, port.id)
    if (!pose) continue
    const trial = { ...lineFields(fromEntry.instance), id: instanceId, moduleId: 'straight', name: def.name, ...pose }
    const index = buildPortIndex([...base, trial])
    const entryKey = `${instanceId}:${pose.entryPortId}`
    const farPort = ports.find((p) => p.id !== pose.entryPortId)
    const farKey = `${instanceId}:${farPort.id}`
    if (
      index.links.get(fromEntry.key) === entryKey &&
      index.links.get(entryKey) === fromEntry.key &&
      index.links.get(toEntry.key) === farKey &&
      index.links.get(farKey) === toEntry.key
    ) {
      return { pose, index }
    }
  }
  return null
}

function createPlainProbe(def, params, pose, id) {
  return { id, moduleId: def.id, name: def.name, ...pose }
}

function stationForParams(instance, def, params) {
  if (!instance.station) return { station: null, adjusted: false, issues: [] }
  const station = { ...instance.station }
  let adjusted = false
  const specs = def.params || {}
  if (Object.prototype.hasOwnProperty.call(specs, 'length')) {
    const half = Number(params.length) / 2
    const offset = Number(station.offset) || 0
    const clamped = Math.min(half, Math.max(-half, offset))
    if (clamped !== offset) {
      station.offset = clamped
      adjusted = true
    }
  }
  return { station, adjusted, issues: [] }
}

function stationBoundsIssues(instances) {
  const issues = []
  for (const instance of instances) {
    if (!instance.station) continue
    const def = getModule(instance.moduleId)
    if (!def || !Object.prototype.hasOwnProperty.call(def.params || {}, 'length')) continue
    const half = Number(resolveParams(def, instance.params).length) / 2
    const offset = Number(instance.station.offset) || 0
    if (Math.abs(offset) > half + 1e-9) issues.push({ instanceId: instance.id, offset, half })
  }
  return issues
}

function ordinaryPlacement(def, params, targetEntry, instances, beforeIndex, forcedEntryPortId = null) {
  // 合并入口的 A/B 形态必须严格使用用户当前看到的入口端口。若仍交给
  // placeModuleAtPortToFill 自动选入口，它会为了少留空闲口而换到另一端，
  // 恰好把 Tab 切出来的左/右方向抵消。只有未指定入口的旧调用保持自动选口。
  const pose = forcedEntryPortId
    ? placeModuleAtPort(def.id, params, targetEntry.world, targetEntry.dir, forcedEntryPortId)
    : (placeModuleAtPortToFill(def.id, params, targetEntry.world, targetEntry.dir, instances)
      || placeModuleAtPort(def.id, params, targetEntry.world, targetEntry.dir))
  if (!pose) return null
  const probeId = uniqueProbeId(instances)
  const probe = { ...createPlainProbe(def, pose.params, pose, probeId), ...lineFields(targetEntry.instance) }
  const afterIndex = buildPortIndex([...instances, probe])
  const tapConflictKeys = beforeIndex.entries
    .filter((entry) => entry.tap === true)
    .filter((entry) => afterIndex.links.get(entry.key) !== beforeIndex.links.get(entry.key))
    .map((entry) => entry.key)
  if (tapConflictKeys.length) {
    return {
      pose, probeId, freeCountAfter: afterIndex.free.length, targetClosed: false, entryLinked: false,
      bridgedKeys: [], fullClosed: false, tapConflictKeys
    }
  }
  const prefix = `${probeId}:`
  const entryPartner = afterIndex.links.get(targetEntry.key)
  const entryLinked = typeof entryPartner === 'string' && entryPartner.startsWith(prefix)
  const bridgedKeys = beforeIndex.free
    .filter((entry) => entry.key !== targetEntry.key)
    .filter((entry) => {
      const partner = afterIndex.links.get(entry.key)
      return typeof partner === 'string' && partner.startsWith(prefix)
    })
    .map((entry) => entry.key)
  return {
    pose,
    probeId,
    freeCountAfter: afterIndex.free.length,
    targetClosed: entryLinked && bridgedKeys.length > 0,
    entryLinked,
    bridgedKeys,
    fullClosed: afterIndex.free.length === 0 && !!buildRouteFromMap([...instances, probe])
  }
}

/**
 * 合并入口的 A/B 形态应采用的选口策略（预览与落轨共用）。
 * - 固定弯轨：锁定默认入口，A/B 是从同一端口向外展开的镜像弯，Tab 必须保持可见差异。
 *   若两端都追求闭合而自动换口，左右弯可能只是同一条弧反过来覆盖，标签切换会失去意义。
 * - 旋转切轨：手性由 moduleId（left/right）锁定，但该手性的 common/a/b 三个入口都可尝试；
 *   不锁死 common，才能在从缺口另一端补件时自动选到能让目标端口成对闭合的入口。
 *   选口只比较当前手性的候选，因此 A/B 仍各自保留不同的分岔形态与闭合能力。
 */
export function variantPlacementOptions(def, { forceExtend = false } = {}) {
  return {
    forceExtend: !!forceExtend,
    ...(def?.kind === 'curve' && def.entryPort ? { entryPortId: def.entryPort } : {})
  }
}

/**
 * 地图编辑里的「点击空闲端口放一件模块」入口。
 * - 直轨：先找严格相向同轴的对侧空闲端口，以真实间距作为轨长并验证目标端口成对；
 *   过短/过长/多候选冲突时拒绝且不改地图，由调用方提供显式「按指定长度」途径。
 * - 无同轴对端或其他模块：退回普通吸附，但只有目标空隙确实被新模块两端成对连上时才返回 targetClosed。
 * options.forceExtend=true 时跳过自动按缺口拟合，只做普通端口延伸（供冲突时的显式退路）。
 * 返回 status: fitted / placed / rejected；不会修改 instances。
 */
export function placeModuleAtPortWithFit(moduleId, params, targetKey, instances, options = {}) {
  let def = getModule(moduleId)
  if (!def) return { status: 'rejected', reason: 'unknown-module', message: `未知模块类型：${moduleId}` }
  const before = buildPortIndex(instances)
  const target = before.entries.find((entry) => entry.key === targetKey)
  if (!target) return { status: 'rejected', reason: 'unknown-target', message: '目标端口已不存在，请重新选择绿色空闲端口。' }
  const mismatch = compatibilityError(moduleId, plateOf(target.instance))
  if (mismatch) return { status: 'rejected', reason: 'plate', message: mismatch }
  if (instances.some(item => !sameLine(item, target.instance))) {
    return placeModuleAtPortWithFit(moduleId, params, targetKey, instances.filter(item => sameLine(item, target.instance)), options)
  }
  if (target.port?.tap) {
    return { status: 'rejected', reason: 'tap-target', message: 'T 接驳口只能通过「T 形支线」工具连接；普通放置不会占用或改动空闲 T 口，未改动地图。' }
  }
  if (!before.free.some((entry) => entry.key === targetKey)) {
    return { status: 'rejected', reason: 'target-not-free', message: '该端口已经连接，不是可选缺口。' }
  }
  const rack = target.instance.plateId === 'pin-rack'
  if (rack) {
    def = getModule(moduleId, target.instance.plateId)
    const mate = target.portId === 'in' ? 'out' : 'in'
    if (options.entryPortId && options.entryPortId !== mate) {
      return { status: 'rejected', reason: 'rack-side', message: '销齿轨需入口接出口，请选择自动接入，保持销排同向。' }
    }
    options = { ...options, entryPortId: mate }
  }
  const resolved = resolveParams(def, params)
  let forcedEntryPortId = null
  if (options.entryPortId) {
    const portIds = def.ports(resolved).map((item) => item.id)
    if (!portIds.includes(options.entryPortId)) {
      return { status: 'rejected', reason: 'unknown-entry-port', message: `模块「${def.name}」没有入口端口 ${options.entryPortId}。` }
    }
    forcedEntryPortId = options.entryPortId
  }
  let nearMissMessage = ''
  // 指定长度也可预览余量，复用既有端口索引，不改变接入姿态或长度。
  const analysis = moduleId === 'straight' && !resolved.slopeDeg
    ? analyzeStraightGapFromIndex(before, targetKey) : null
  if (analysis && !options.forceExtend) {
    if (analysis.status === 'ambiguous' || analysis.status === 'out-of-range') {
      return { status: 'rejected', reason: analysis.status, message: `${analysis.message} 未添加模块；如需从该口单端普通延伸，请选择「按指定长度」后重试。`, analysis }
    }
    if (analysis.status === 'ready') {
      const candidate = analysis.candidates[0]
      if (rack && candidate.length < def.params.length.min) return { status: 'rejected', reason: 'rack-short', message: '销齿直轨的演示最小长度为 200 mm。' }
      const toEntry = before.entries.find((entry) => entry.key === candidate.portKey)
      const probeId = uniqueProbeId(instances)
      const built = straightPoseForGap(instances, target, toEntry, candidate.length, probeId)
      if (!built) {
        return { status: 'rejected', reason: 'pairing-conflict', message: '真实缺口附近还有竞争端口，无法唯一成对闭合，未添加；请先消除重叠端口，或选择「按指定长度」后重试。', analysis }
      }
      const probe = { ...createPlainProbe(def, built.pose.params, built.pose, probeId), ...lineFields(target.instance) }
      const afterInstances = [...instances, probe]
      const entryKey = `${probeId}:${built.pose.entryPortId}`
      const entryEntry = built.index.entries.find((entry) => entry.key === entryKey)
      const farEntry = built.index.entries.find((entry) => {
        return entry.key.startsWith(`${probeId}:`) && entry.key !== entryKey
      })
      const entryError = dist3(target.world, entryEntry.world)
      const farError = dist3(toEntry.world, farEntry.world)
      const maxError = Math.max(entryError, farError)
      const freeCountAfter = built.index.free.length
      const fully = freeCountAfter === 0 && !!buildRouteFromMap(afterInstances)
      const shortNote = candidate.length < def.params.length.min ? '（短轨精确补缺）' : ''
      let message = `已按真实缺口补齐「${def.name}」：长 ${fmtMm(candidate.length)} mm${shortNote}，目标端口已成对闭合（端点最大误差 ${fmtMm(maxError, 6)} mm）`
      message += freeCountAfter === 0 ? '；当前无空闲端口。' : `；仍有 ${freeCountAfter} 个其它空闲端口。`
      return {
        status: 'fitted',
        reason: null,
        pose: { ...built.pose, freeCount: freeCountAfter },
        params: { ...built.pose.params },
        targetKey,
        fitTargetKey: candidate.portKey,
        targetClosed: true,
        freeCountAfter,
        fullClosed: fully,
        fit: { ...candidate, entryError, farError, maxError },
        analysis,
        message
      }
    }
    nearMissMessage = analysis.message
  }
  const placed = ordinaryPlacement(def, resolved, target, instances, before, forcedEntryPortId)
  if (!placed) return { status: 'rejected', reason: 'place-failed', message: `无法为「${def.name}」计算吸附姿态。` }
  if (placed.tapConflictKeys?.length) {
    return { status: 'rejected', reason: 'tap-conflict', message: `普通放置会占用或改变 T 接驳口（${placed.tapConflictKeys.join('、')}）；请改用「T 形支线」工具，未改动地图。`, tapConflictKeys: placed.tapConflictKeys }
  }
  if (!placed.entryLinked) {
    return { status: 'rejected', reason: 'entry-mismatch', message: '接入端口无法对齐，请核对两端坡度和方向。' }
  }
  const remaining = placed.freeCountAfter === 0 ? '当前无空闲端口。' : `仍有 ${placed.freeCountAfter} 个空闲端口。`
  const placementLabel = forcedEntryPortId ? `已按所选形态拼接「${def.name}」` : `已拼接「${def.name}」`
  const message = placed.targetClosed
    ? `${placementLabel}，目标缺口已成对闭合；${remaining}`
    : `${placementLabel}，仅接上起点一端，目标缺口未闭合；${remaining}${nearMissMessage ? ` ${nearMissMessage}` : ''}`
  return {
    status: 'placed',
    reason: options.forceExtend
      ? 'forced-ordinary'
      : (forcedEntryPortId ? 'explicit-entry' : (moduleId === 'straight' ? 'no-coaxial-partner' : 'ordinary')),
    pose: { ...placed.pose, freeCount: placed.freeCountAfter },
    params: { ...placed.pose.params },
    targetKey,
    targetClosed: placed.targetClosed,
    entryLinked: placed.entryLinked,
    bridgedKeys: placed.bridgedKeys,
    freeCountAfter: placed.freeCountAfter,
    fullClosed: placed.fullClosed,
    analysis,
    message
  }
}

function analyzeFreeGapPairs(instances, excludeInstanceId) {
  const def = getModule('straight')
  const spec = def.params.length
  const index = buildPortIndex(instances)
  const free = index.free.filter((entry) => entry.instance.id !== excludeInstanceId && entry.port?.tap !== true)
  const candidates = []
  for (let i = 0; i < free.length; i++) {
      for (let j = i + 1; j < free.length; j++) {
        if (free[i].instance === free[j].instance) continue
        let from = free[i]
        let to = free[j]
      let geometry = gapGeometry(from, to)
      if (!(geometry.along > 0)) {
        const reverse = gapGeometry(to, from)
        if (reverse.along > 0) {
          from = free[j]
          to = free[i]
          geometry = reverse
        }
      }
      if (geometry.opposed && geometry.along > 0 && geometry.lateral <= FIT_LATERAL_EPS) {
        const length = geometry.along
        candidates.push({
          sourceKey: from.key,
          targetKey: to.key,
          gap: geometry.along,
          length,
          angleDeg: geometry.angleDeg,
          lateral: geometry.lateral,
          inRange: length >= FIT_MIN_LENGTH && length <= spec.max
        })
      }
    }
  }
  let status = 'none'
  if (candidates.length > 1) status = 'ambiguous'
  else if (candidates.length === 1) status = candidates[0].inRange ? 'ready' : 'out-of-range'
  let message = ''
  if (status === 'ready') {
    const c = candidates[0]
    message = `唯一空闲缺口 ${c.sourceKey} ↔ ${c.targetKey}：真实间距 ${fmtMm(c.length)} mm。`
  } else if (status === 'ambiguous') {
    message = `发现 ${candidates.length} 对相向同轴空闲端口（${candidates.map((c) => `${c.sourceKey} ↔ ${c.targetKey}（${fmtMm(c.length)} mm）`).join('、')}），目标不唯一，未改动。`
  } else if (status === 'out-of-range') {
    const c = candidates[0]
    message = `唯一空闲缺口 ${c.sourceKey} ↔ ${c.targetKey} 的真实间距 ${fmtMm(c.length)} mm 超出可精确补齐范围 ${FIT_MIN_LENGTH}–${spec.max} mm，未改动。`
  } else {
    message = '未找到相向同轴的空闲端口对，未改动。'
  }
  return { status, candidates, message }
}

// ---------- 自动闭合：按端口对适配长度，小幅偏差用演示补段找齐 ----------
//
// 旧地图的“严格同轴”入口仍保留给可选的精确编辑。自动闭合面向演示操作：
// 用户只选两个空闲端口，系统直接按真实端点计算轨长，不再要求用户输入 200 mm 以上的数字。
// 两端略有错位时，在两端之间摆一根斜置直轨（演示补段）。它仍是一根有真实长度和朝向的直轨，
// 两个端点就是目标端口圆心；连接判定继续复用 buildPortIndex，未更改任何连接容差。
// 偏转上限 30° 小于原 DIR_TOLERANCE 的约 31.8° 接入锥，避免靠容差边缘硬接。
const AUTO_CLOSE_MAX_DEFLECTION_DEG = 30
const AUTO_CLOSE_MIN_GAP = FIT_MIN_LENGTH
const AUTO_CLOSE_LAYER_EPS = 0.001 // mm，仅吸收浮点误差；更大高度差按跨层拒绝
// 只修“一根已接好的直轨略微伸出目标”的情况：最多缩 30 mm，至少保留 1 mm，
// 且一次不能截去原轨长的一半以上。明显反向、大幅重叠仍应调整布局，不能硬缩。
const AUTO_CLOSE_MAX_SHORTEN_MM = 30

/**
 * 检查空闲端口对两端，是否有一端的工字直轨已单端接好、自由端仅略越过另一空闲口。
 * 不改地图；返回每端独立可执行的缩短方案（ready）与几何上超长但被保护条件拒绝的原因。
 * 两端都可以缩且方案不同时，由调用方按用户先点的端点选一侧，不替用户决定截哪根。
 */
function analyzeShortenOptions(index, from, to) {
  const ready = []
  const blocked = []
  const label = (entry) => `${entry.instance.name || entry.instance.id}:${entry.portId}`
  const inspect = (endpoint, other) => {
    const geometry = gapGeometry(endpoint, other)
    // along<0 表示自由端已经越过目标；必须严格共线相向，斜接/明显反向不走缩短。
    if (!(geometry.opposed && geometry.lateral <= FIT_LATERAL_EPS && geometry.along < 0)) return
    const instance = endpoint.instance
    const def = getModule(instance.moduleId)
    if (!def || def.id !== 'straight') return
    const resolvedParams = resolveParams(def, instance.params)
    const ports = typeof def.ports === 'function' ? def.ports(resolvedParams) : def.ports
    if (!Array.isArray(ports) || ports.length !== 2) return
    const otherPort = ports.find((port) => port.id !== endpoint.portId)
    if (!otherPort) return
    const anchoredKey = `${instance.id}:${otherPort.id}`
    // 两端都悬空的直轨没有可信锚点，不能猜该保留哪一端；交给普通补段/防误接处理。
    if (!index.links.has(anchoredKey)) return
    const base = { fromKey: endpoint.key, toKey: other.key, fromLabel: label(endpoint), toLabel: label(other) }
    const block = (code, message, extra = {}) => {
      blocked.push({ status: 'rejected', code, reason: code, message, ...base, ...extra })
    }
    if (normalizeTaps(instance).length > 0) {
      block('taps-attached', `「${instance.name || instance.id}」(${instance.id}) 带有 T 接驳口；自动缩短会移动主轨中心与接点世界位置，可能扯断支线，已拒绝且未改动地图。请先移除 T 支线，或改用手动调长/明确地重新布置。`, { instanceId: instance.id })
      return
    }
    const oldLength = Number(resolvedParams.length)
    const overshoot = -geometry.along
    const newLength = oldLength - overshoot
    const instanceName = instance.name || def.name
    if (!Number.isFinite(oldLength) || !Number.isFinite(overshoot) || oldLength <= 0) {
      block('invalid-length', `「${instanceName}」(${instance.id}) 的现有长度无效，不能自动缩短；未改动地图。`)
      return
    }
    if (overshoot > AUTO_CLOSE_MAX_SHORTEN_MM + 1e-9) {
      block('overlap-too-large', `「${instanceName}」(${instance.id}) 的自由端越过目标 ${fmtMm(overshoot)} mm，超过自动缩短上限 ${AUTO_CLOSE_MAX_SHORTEN_MM} mm；未改动地图。较大重叠请先调整或删除错位轨，再用自动闭合。`, { overlap: overshoot, instanceId: instance.id })
      return
    }
    if (newLength < AUTO_CLOSE_MIN_GAP - 1e-9) {
      block('overlap-too-large', `「${instanceName}」(${instance.id}) 若缩到目标只剩 ${fmtMm(newLength)} mm，小于最小轨长 ${AUTO_CLOSE_MIN_GAP} mm；未改动地图。请调整相邻轨道后再闭合。`, { overlap: overshoot, instanceId: instance.id })
      return
    }
    if (newLength < oldLength / 2 - 1e-9) {
      block('overlap-too-large', `「${instanceName}」(${instance.id}) 需缩短 ${fmtMm(overshoot)} mm，超过原轨长的一半；未自动截短，请调整相邻轨道后再闭合。`, { overlap: overshoot, instanceId: instance.id })
      return
    }
    let newStation = instance.station ? { ...instance.station } : null
    let stationAdjusted = false
    if (newStation) {
      // 自由 out 把中心向 -dir 移，out 的局部 offset 增加 overshoot/2；自由 in 相反。
      const sign = endpoint.portId === 'out' ? 1 : -1
      const oldOffset = Number(newStation.offset) || 0
      const newOffset = oldOffset + sign * overshoot / 2
      if (Math.abs(newOffset) > newLength / 2 + 1e-6) {
        block('station-outside', `「${instanceName}」(${instance.id}) 缩短后无法保持工位「${newStation.key}」在原位置（偏移 ${fmtMm(newOffset)} mm 超出新轨半长 ${fmtMm(newLength / 2)} mm）；未改动地图，请先移动工位或调整相邻轨道。`, { overlap: overshoot, instanceId: instance.id })
        return
      }
      if (newOffset !== oldOffset) {
        newStation.offset = newOffset
        stationAdjusted = true
      }
    }
    const params = { ...resolveParams(def, instance.params), length: newLength }
    const delta = {
      x: -endpoint.dir.dirX * overshoot / 2,
      y: -(endpoint.dir.dirY || 0) * overshoot / 2,
      z: -endpoint.dir.dirZ * overshoot / 2
    }
    const replacement = {
      ...instance,
      x: instance.x + delta.x,
      y: (instance.y || 0) + delta.y,
      z: instance.z + delta.z,
      params,
      station: newStation
    }
    const summary = `自动缩短「${instanceName}」(${instance.id}) ${fmtMm(overshoot)} mm（${fmtMm(oldLength)} → ${fmtMm(newLength)} mm），保留已连端 ${anchoredKey}`
    ready.push({
      status: 'ready',
      code: null,
      ...base,
      mode: 'shorten',
      length: newLength,
      oldLength,
      overshoot,
      trimmed: overshoot,
      axialGap: geometry.along,
      lateral: geometry.lateral,
      directionsAngleDeg: geometry.angleDeg,
      heightDiff: Math.abs(endpoint.world.y - other.world.y),
      stationAdjusted,
      summary,
      message: `可自动缩短 ${base.fromLabel} 的自由端：${summary}；未改动地图。`,
      repair: {
        instanceId: instance.id,
        instanceName,
        portId: endpoint.portId,
        anchoredKey,
        anchoredPartnerKey: index.links.get(anchoredKey),
        oldLength,
        newLength,
        overshoot,
        params,
        centerShift: delta,
        station: newStation,
        originalStation: instance.station || null,
        replacement
      }
    })
  }
  inspect(from, to)
  inspect(to, from)
  return { ready, blocked }
}

function analyzeAutoCloseIndex(index, fromKey, toKey) {
  const byKey = new Map(index.entries.map((entry) => [entry.key, entry]))
  const from = byKey.get(fromKey)
  const to = byKey.get(toKey)
  const label = (entry) => `${entry.instance.name || entry.instance.id}:${entry.portId}`
  const base = { fromKey, toKey, fromLabel: from ? label(from) : fromKey, toLabel: to ? label(to) : toKey }
  const reject = (code, message, extra = {}) => ({ status: 'rejected', code, message, ...base, ...extra })
  if (!from || !to) return reject('unknown-port', '所选空闲端口已不存在，请重新选择。')
  if (!sameLine(from.instance, to.instance)) return reject('other-line', '不同线路的端口不能拼接。')
  if (from.instance.plateId === 'pin-rack' && from.portId === to.portId) return reject('rack-side', '销齿轨只能入口接出口，保持销排同向。')
  if (from.port?.tap || to.port?.tap) {
    return reject('tap-port', `自动闭合不会占用或改动 T 接驳口（${from.port?.tap ? fromKey : toKey}）；T 形支线请使用专门的「T 形支线」工具；未改动地图。`)
  }
  if (fromKey === toKey) return reject('same-port', '两次选择的是同一个端口；请选择另一个空闲端口。')
  if (!index.free.includes(from) || !index.free.includes(to)) {
    return reject('not-free', '所选端口中有已经连接的端口，不是可补缺的空闲端口；未改动地图。')
  }
  if (from.instance === to.instance) {
    return reject('same-module', `两端 ${base.fromLabel} 与 ${base.toLabel} 属于同一模块，不能把同一模块的两个端口回接；未改动地图。请选择不同轨道模块上的端口。`)
  }
  const dx = to.world.x - from.world.x
  const dy = to.world.y - from.world.y
  const dz = to.world.z - from.world.z
  if (Math.abs(dy) > AUTO_CLOSE_LAYER_EPS) {
    return reject('cross-layer', `两端 ${base.fromLabel} 与 ${base.toLabel} 不在同一层（高度差 ${fmtMm(Math.abs(dy))} mm），不能自动直连；未改动地图，请改用对应层的接驳模块。`, { heightDiff: Math.abs(dy) })
  }
  // 同高的坡轨端口可用水平轨补段。截短坡轨会改变端口高度，不能套用平面缩短规则。
  const verticalDir = Math.max(Math.abs(from.dir.dirY || 0), Math.abs(to.dir.dirY || 0))
  const shortening = verticalDir > 1e-6 ? { ready: [], blocked: [] } : analyzeShortenOptions(index, from, to)
  // 用户先点的若是可缩短的自由端，就截该端；先点目标（本身不是可缩短直轨）才采用另一端方案。
  // 若先点的直轨虽已超长却被保护条件拒绝（例如工位将出轨），必须报告原因，不能改截另一端。
  const preferred = shortening.ready.find((option) => option.fromKey === from.key)
  if (preferred) return preferred
  const blockedPreferred = shortening.blocked.find((option) => option.fromKey === from.key)
  if (blockedPreferred) return blockedPreferred
  if (shortening.ready.length) return shortening.ready[0]
  if (shortening.blocked.length) return shortening.blocked[0]
  const horizontal = Math.hypot(dx, dz)
  if (horizontal < AUTO_CLOSE_MIN_GAP) {
    return reject('too-short', `两端 ${base.fromLabel} 与 ${base.toLabel} 的间距只有 ${fmtMm(horizontal)} mm，小于演示补段下限 ${AUTO_CLOSE_MIN_GAP} mm；未改动地图，请检查端口是否叠在一起。`, { length: horizontal })
  }
  const spec = getModule('straight').params.length
  if (horizontal > spec.max) {
    return reject('too-long', `两端 ${base.fromLabel} 与 ${base.toLabel} 的间距 ${fmtMm(horizontal)} mm 超过单根演示直轨上限 ${spec.max} mm，不能一段跨接；未改动地图，请分多段补齐。`, { length: horizontal })
  }
  const ux = dx / horizontal
  const uz = dz / horizontal
  const dotFrom = from.dir.dirX * ux + from.dir.dirZ * uz
  const dotTo = -(to.dir.dirX * ux + to.dir.dirZ * uz)
  const clampDot = (value) => Math.max(-1, Math.min(1, value))
  const fromDeflectionDeg = Math.acos(clampDot(dotFrom)) * 180 / Math.PI
  const toDeflectionDeg = Math.acos(clampDot(dotTo)) * 180 / Math.PI
  const maxDeflectionDeg = Math.max(fromDeflectionDeg, toDeflectionDeg)
  const geometry = gapGeometry(from, to)
  const measured = {
    length: Math.hypot(horizontal, dy),
    axialGap: geometry.along,
    lateral: geometry.lateral,
    directionsAngleDeg: geometry.angleDeg,
    fromDeflectionDeg,
    toDeflectionDeg,
    maxDeflectionDeg,
    heightDiff: Math.abs(dy)
  }
  if (maxDeflectionDeg > AUTO_CLOSE_MAX_DEFLECTION_DEG + 1e-9) {
    const obvious = dotFrom <= 1e-9 || dotTo <= 1e-9
    const why = obvious ? '端口没有朝向彼此' : `相对连线所需偏转超过演示补段 ${AUTO_CLOSE_MAX_DEFLECTION_DEG}° 上限`
    return reject(obvious ? 'not-facing' : 'too-deflected', `两端 ${base.fromLabel} 与 ${base.toLabel} 不能自动接驳：${why}（两端所需偏转 ${fmtMm(fromDeflectionDeg, 2)}° / ${fmtMm(toDeflectionDeg, 2)}°；轴向 ${fmtMm(geometry.along)} mm，侧向偏差 ${fmtMm(geometry.lateral)} mm）。未改动地图；明显反向或跨层请换端口，较大错位请先调整或删除错位轨后再补段。`, measured)
  }
  // 只有方向相反且沿同一轴线时才称“同轴直连”；其余可接情形诚实标为斜接演示补段。
  const mode = geometry.opposed && geometry.lateral <= FIT_LATERAL_EPS ? 'coaxial' : 'patch'
  if (from.instance.plateId === 'pin-rack' && (mode !== 'coaxial' || measured.length < 200)) {
    return reject('rack-gap', '销齿直轨仅支持同轴补段，演示轨长至少 200 mm。')
  }
  const summary = mode === 'coaxial' 
    ? `同轴直连：真实间距 ${fmtMm(measured.length)} mm`
    : `斜接演示补段：间距 ${fmtMm(measured.length)} mm，最大偏转 ${fmtMm(maxDeflectionDeg, 3)}°，原轴向 ${fmtMm(geometry.along)} mm、侧向偏差 ${fmtMm(geometry.lateral)} mm`
  return {
    status: 'ready',
    code: null,
    ...base,
    mode,
    ...measured,
    summary,
    message: `${base.fromLabel} ↔ ${base.toLabel} 可自动闭合（${summary}）。`
  }
}

/**
 * 只分析 fromKey→toKey 是否符合演示补段接驳条件，不修改地图、不添加模块。
 * 返回 status=ready 或 rejected，以及可直接展示给操作者的中文原因。
 */
export function analyzeAutoCloseGap(instances, fromKey, toKey) {
  return analyzeAutoCloseIndex(buildPortIndex(instances), fromKey, toKey)
}

/**
 * 找出当前地图所有可自动闭合的空闲端口对。
 * 多对时只返回候选、绝不替用户挑一对；单对时 UI 可用 autoCloseGap 一键闭合。
 * rejected 保留不可接的端口对及原因，用于方向错误/跨层等可操作提示。
 */
export function findAutoClosures(instances) {
  const index = buildPortIndex(instances)
  const candidates = []
  const rejected = []
  // 空 T 口只属于 T 工具，不能与其他空闲口组成“自动补段/缩短”的候选；freeCount 仍是全量自由口数。
  const free = index.free.filter((entry) => entry.port?.tap !== true)
  for (let i = 0; i < free.length; i++) {
    for (let j = i + 1; j < free.length; j++) {
      const result = analyzeAutoCloseIndex(index, free[i].key, free[j].key)
      if (result.status === 'ready') candidates.push(result)
      // 两根都已单端接好的直轨互相越过时，反向也是一套独立、合法的方案（需截的直轨不同）。
      // 一端因工位等保护被拒时，反向仍可能提供一个可选方案；普通缺口不走这个分支。
      const shortenRelated = result.mode === 'shorten' || ['overlap-too-large', 'station-outside', 'invalid-length'].includes(result.code)
      const reverse = shortenRelated ? analyzeAutoCloseIndex(index, free[j].key, free[i].key) : null
      const reverseReady = reverse?.status === 'ready' && reverse.mode === 'shorten'
      if (reverseReady && reverse.repair.instanceId !== result.repair?.instanceId) candidates.push(reverse)
      if (result.status !== 'ready' && !reverseReady) rejected.push(result)
    }
  }
  const status = candidates.length === 0 ? 'none' : candidates.length === 1 ? 'ready' : 'ambiguous'
  return { status, candidates, rejected, freeCount: index.free.length }
}

/**
 * 按分析结果缩短一根已单端接好的直轨，使它的自由端回到目标端口。
 * 只替换这一件；重新用 buildPortIndex 验证所选两端与全部旧连接，失败时返回原数组。
 */
function completeAutoCloseByShortening(instances, analysis) {
  const before = buildPortIndex(instances)
  const repair = analysis.repair
  const original = instances.find((item) => item.id === repair?.instanceId)
  const def = original ? getModule(original.moduleId) : null
  const reject = (code, message, extra = {}) => ({ status: 'rejected', code, reason: code, message, instances, changedIds: [], analysis, ...extra })
  if (!original || !def || def.id !== 'straight' || analysis.mode !== 'shorten') return reject('stale-analysis', '待缩短的直轨已变化，请重新选择；未改动地图。')
  if (original && normalizeTaps(original).length > 0) return reject('taps-attached', '该直轨带有 T 接驳口；自动缩短会移动主轨中心与 T 接点世界位置，可能扯断支线，已拒绝且未改动地图。')
  const fromEntry = before.entries.find((entry) => entry.key === analysis.fromKey)
  const anchoredEntry = before.entries.find((entry) => entry.key === repair.anchoredKey)
  const partnerEntry = before.entries.find((entry) => entry.key === repair.anchoredPartnerKey)
  if (!fromEntry || !anchoredEntry || !partnerEntry || fromEntry.instance !== original || anchoredEntry.instance !== original) return reject('stale-analysis', '待缩短直轨的自由端或已连端已变化，请重新选择；未改动地图。')
  if (before.free.includes(fromEntry) === false || before.links.has(anchoredEntry.key) === false || before.links.get(anchoredEntry.key) !== partnerEntry.key) return reject('not-anchored', '自动缩短需要保留一个已连接的锚定端；当前连接已变化，未改动地图。')
  const paramsBefore = resolveParams(def, original.params)
  const oldLength = Number(paramsBefore.length)
  const overshoot = Number(repair.overshoot)
  const newLength = oldLength - overshoot
  if (!Number.isFinite(oldLength) || !Number.isFinite(overshoot) || !Number.isFinite(newLength) || overshoot <= 0) return reject('stale-analysis', '超长量已变化，无法自动缩短；未改动地图。')
  if (overshoot > AUTO_CLOSE_MAX_SHORTEN_MM + 1e-9) return reject('overlap-too-large', `自由端越过目标 ${fmtMm(overshoot)} mm，超过自动缩短上限 ${AUTO_CLOSE_MAX_SHORTEN_MM} mm；未改动地图。`)
  if (newLength < AUTO_CLOSE_MIN_GAP - 1e-9 || newLength < oldLength / 2 - 1e-9) return reject('overlap-too-large', '自动缩短后轨长过短或缩短量超过原轨长一半，不能保证锚定端不动；未改动地图。')
  let station = original.station ? { ...original.station } : null
  let stationAdjusted = false
  if (station) {
    const sign = fromEntry.portId === 'out' ? 1 : -1
    const oldOffset = Number(station.offset) || 0
    const newOffset = oldOffset + sign * overshoot / 2
    if (Math.abs(newOffset) > newLength / 2 + 1e-6) return reject('station-outside', `自动缩短后无法保持工位「${station.key}」的原位置（偏移 ${fmtMm(newOffset)} mm 超出新轨半长 ${fmtMm(newLength / 2)} mm）；未改动地图，请先移动工位或调整相邻轨道。`)
    if (newOffset !== oldOffset) stationAdjusted = true
    station.offset = newOffset
  }
  const params = { ...paramsBefore, length: newLength }
  const delta = {
    x: -fromEntry.dir.dirX * overshoot / 2,
    y: -(fromEntry.dir.dirY || 0) * overshoot / 2,
    z: -fromEntry.dir.dirZ * overshoot / 2
  }
  const replacement = {
    ...original,
    x: original.x + delta.x,
    y: (original.y || 0) + delta.y,
    z: original.z + delta.z,
    params,
    station
  }
  const updated = instances.map((item) => item.id === original.id ? replacement : item)
  const after = buildPortIndex(updated)
  const afterEntry = (key) => after.entries.find((entry) => entry.key === key)
  const linkedBack = (a, b) => after.links.get(a) === b && after.links.get(b) === a
  const brokenOldPairs = []
  for (const [key, partner] of before.links) if (after.links.get(key) !== partner) brokenOldPairs.push(key)
  if (!linkedBack(analysis.fromKey, analysis.toKey) || brokenOldPairs.length) {
    return reject('pairing-conflict', `缩短「${repair.instanceName}」(${original.id}) 后无法保证只接所选两端并保留原锚定连接，可能附近有竞争端口；已保留原地图。请先消除重叠端口，或改选其它目标。`, { brokenOldPairs })
  }
  const closedError = dist3(afterEntry(analysis.fromKey).world, afterEntry(analysis.toKey).world)
  const anchoredError = dist3(afterEntry(anchoredEntry.key).world, afterEntry(partnerEntry.key).world)
  const maxError = Math.max(closedError, anchoredError)
  const oldStationWorld = original.station ? stationWorld(original) : null
  const newStationWorld = station ? stationWorld(replacement) : null
  const stationShift = oldStationWorld && newStationWorld ? dist3(oldStationWorld.world, newStationWorld.world) : 0
  if (stationShift > 1e-6) return reject('station-outside', `缩短后工位「${station.key}」的世界位置将偏移 ${fmtMm(stationShift, 6)} mm，无法保持原位；未改动地图。`)
  const freeEndTravel = dist3(fromEntry.world, afterEntry(analysis.fromKey).world)
  const freeCountAfter = after.free.length
  const route = buildRouteFromMap(updated)
  const runnable = !!route
  const fullClosed = freeCountAfter === 0 && runnable
  const routedModuleIds = route ? [...new Set(route.steps.map((step) => step.instanceId))] : []
  const repairedInRoute = routedModuleIds.includes(original.id)
  const oldPairCount = [...before.links.keys()].filter((key) => key < before.links.get(key)).length
  let message = `已自动缩短「${repair.instanceName}」(${original.id})：长 ${fmtMm(oldLength)} → ${fmtMm(newLength)} mm（自由端回缩 ${fmtMm(overshoot)} mm，无新增模块）。`
  message += ` ${analysis.fromLabel} ↔ ${analysis.toLabel} 已成对闭合，已连端 ${repair.anchoredKey} ↔ ${partnerEntry.key} 与 ${oldPairCount} 组旧连接全部保留，端点最大误差 ${fmtMm(maxError, 6)} mm`
  if (stationAdjusted) message += `；工位「${station.key}」偏移 ${fmtMm(Number(repair.originalStation?.offset) || 0)} → ${fmtMm(station.offset)} mm，世界位置保持（偏移 ${fmtMm(stationShift, 6)} mm）`
  message += '；'
  if (fullClosed) message += `全部端口已配对，可运行演示环线长 ${fmtMm(route.length)} mm（途经 ${routedModuleIds.length}/${updated.length} 件；${repairedInRoute ? '被缩短的直轨在该环线上' : '被缩短的直轨已接通全图端口，当前行车环线仍是原有的局部环'}）。`
  else if (runnable) message += `当前已有可运行局部环（路线长 ${fmtMm(route.length)} mm，途经 ${routedModuleIds.length}/${updated.length} 件；${repairedInRoute ? '被缩短的直轨在该局部环线上' : '被缩短的直轨未在当前局部环线上'}）；目标缺口已闭合，但另有 ${freeCountAfter} 个空闲端口，全图未闭合。`
  else message += `但仍有 ${freeCountAfter} 个空闲端口，尚未形成可运行闭环。`
  return {
    status: 'closed',
    code: null,
    mode: 'shorten',
    instances: updated,
    addedInstance: null,
    shortenedInstance: replacement,
    repairedInstanceId: original.id,
    changedIds: [original.id],
    moved: [],
    fromKey: analysis.fromKey,
    toKey: analysis.toKey,
    length: newLength,
    oldLength,
    overshoot,
    trimmedLength: overshoot,
    axialGap: analysis.axialGap,
    lateral: analysis.lateral,
    endpointErrors: { from: closedError, to: closedError, max: maxError, anchored: anchoredError, closed: closedError },
    targetClosed: true,
    oldPairsKept: true,
    freeCountAfter,
    runnable,
    routeLength: route ? route.length : null,
    routedModuleIds,
    patchInRoute: repairedInRoute,
    repairedInRoute,
    fullClosed,
    repair: { ...repair, stationAdjusted, stationShift, freeEndTravel, replacedStationOffset: station?.offset ?? null },
    analysis,
    message
  }
}

/**
 * 把两个空闲端口自动闭合成一个真实、可跑的连接。
 * - 同轴：按实测间距生成一根直轨；
 * - 小幅侧向/方向偏差：保留全部已有模块，在所选两端之间生成斜置直轨演示补段，真实端点精确落在两个端口圆心；
 * - 已单端接好的直轨仅略越过目标：保留已连端并自动缩短该直轨，使自由端精确回到目标；
 * - 同模块回接、跨层、明显反向/偏转>30°、过短(<1mm)、过长(超过直轨 length.max)、竞争配对：整次拒绝且不改入参。
 * 返回值同时给出端点误差、旧连接是否全保留、总空闲口与可运行路线；不会仅以空闲口减少冒充闭合。
 */
export function autoCloseGap(instances, fromKey, toKey, options = {}) {
  const analysis = analyzeAutoCloseGap(instances, fromKey, toKey)
  if (analysis.status !== 'ready') {
    return { status: 'rejected', code: analysis.code, reason: analysis.code, message: analysis.message, instances, changedIds: [], analysis }
  }
  if (analysis.mode === 'shorten') return completeAutoCloseByShortening(instances, analysis)
  const before = buildPortIndex(instances)
  const from = before.entries.find((entry) => entry.key === fromKey)
  const to = before.entries.find((entry) => entry.key === toKey)
  if (from.instance.plateId === 'pin-rack' && from.portId === 'in') {
    return autoCloseGap(instances, toKey, fromKey, options)
  }
  const def = getModule('straight', from.instance.plateId)
  let id = options.id || nextInstanceId(instances)
  if (instances.some((item) => item.id === id)) {
    return { status: 'rejected', code: 'duplicate-id', reason: 'duplicate-id', message: `自动补段编号 ${id} 已存在，未改动地图。`, instances, changedIds: [], analysis }
  }
  const dx = to.world.x - from.world.x
  const dz = to.world.z - from.world.z
  const horizontal = Math.hypot(dx, dz)
  const ux = dx / horizontal
  const uz = dz / horizontal
  const length = Math.hypot(horizontal, to.world.y - from.world.y)
  const params = { length }
  const probe = {
    ...lineFields(from.instance), id,
    moduleId: 'straight',
    name: def.name,
    x: from.world.x + ux * horizontal / 2,
    y: (from.world.y + to.world.y) / 2,
    z: from.world.z + uz * horizontal / 2,
    rot: Math.atan2(ux, uz),
    params,
    station: null
  }
  const updated = [...instances, probe]
  const after = buildPortIndex(updated)
  const nearKey = `${id}:in`
  const farKey = `${id}:out`
  const linkedBack = (a, b) => after.links.get(a) === b && after.links.get(b) === a
  const brokenOldPairs = []
  for (const [key, partner] of before.links) if (after.links.get(key) !== partner) brokenOldPairs.push(key)
  if (!linkedBack(fromKey, nearKey) || !linkedBack(toKey, farKey) || brokenOldPairs.length) {
    return {
      status: 'rejected',
      code: 'pairing-conflict',
      reason: 'pairing-conflict',
      message: `自动补段无法保证只接所选两端（${analysis.fromLabel} ↔ ${analysis.toLabel}），可能附近有竞争端口；已保留原地图。请先消除重叠端口，或换一对端口。`,
      instances,
      changedIds: [],
      analysis,
      brokenOldPairs
    }
  }
  const afterEntry = (key) => after.entries.find((entry) => entry.key === key)
  const fromError = dist3(from.world, afterEntry(nearKey).world)
  const toError = dist3(to.world, afterEntry(farKey).world)
  const maxError = Math.max(fromError, toError)
  const freeCountAfter = after.free.length
  const route = buildRouteFromMap(updated)
  const runnable = !!route
  const fullClosed = freeCountAfter === 0 && runnable
  const routedModuleIds = route ? [...new Set(route.steps.map((step) => step.instanceId))] : []
  const patchInRoute = routedModuleIds.includes(id)
  const shortNote = length < def.params.length.min ? '（短轨补缺，不要求普通手动 200 mm 下限）' : ''
  let message = analysis.mode === 'coaxial'
    ? `已自动闭合 ${analysis.fromLabel} ↔ ${analysis.toLabel}：保留原轨道，按真实间距适配直轨长 ${fmtMm(length)} mm${shortNote}，未改其它模块。`
    : `已自动找齐并闭合 ${analysis.fromLabel} ↔ ${analysis.toLabel}：保留原轨道，在两端间添加一根斜置工字直轨作为演示补段，长 ${fmtMm(length)} mm${shortNote}，最大偏转 ${fmtMm(analysis.maxDeflectionDeg, 3)}°（原轴向缺口 ${fmtMm(analysis.axialGap)} mm、侧向偏差 ${fmtMm(analysis.lateral)} mm）。`
  message += ` 两端已成对连接，端点最大误差 ${fmtMm(maxError, 6)} mm；`
  if (fullClosed) message += `全部端口已配对，可运行演示环线长 ${fmtMm(route.length)} mm（途经 ${routedModuleIds.length}/${updated.length} 件；${patchInRoute ? '新补段在该环线上' : '新补段已接通全图端口，当前行车环线仍是原有的局部环'}）。`
  else if (runnable) message += `当前已有可运行局部环（路线长 ${fmtMm(route.length)} mm，途经 ${routedModuleIds.length}/${updated.length} 件；${patchInRoute ? '新补段在该局部环线上' : '新补段未在当前局部环线上'}）；目标缺口已闭合，但另有 ${freeCountAfter} 个空闲端口，全图未闭合。`
  else message += `但仍有 ${freeCountAfter} 个空闲端口，尚未形成可运行闭环。`
  return {
    status: 'closed',
    code: null,
    mode: analysis.mode,
    instances: updated,
    addedInstance: probe,
    changedIds: [id],
    moved: [],
    fromKey,
    toKey,
    length,
    axialGap: analysis.axialGap,
    lateral: analysis.lateral,
    maxDeflectionDeg: analysis.maxDeflectionDeg,
    endpointErrors: { from: fromError, to: toError, max: maxError },
    targetClosed: true,
    oldPairsKept: true,
    freeCountAfter,
    runnable,
    routeLength: route ? route.length : null,
    routedModuleIds,
    patchInRoute,
    fullClosed,
    analysis,
    message
  }
}

/**
 * 选中已有直轨的「同轴精确补齐（可选）」：
 * - 一端已连、一端空闲：保持已连端及其它模块不动，只平移自身中心并延长自由端到对侧空闲口；
 * - 两端均已断开：在其它空闲端口中找唯一严格相向同轴的端口对，把该直轨重新摆回缺口并取真实间距；
 * - 两端已连、多候选、无可配对或超范围：整次拒绝，不改位置/参数，返回可操作提示（含删除后重选直轨的路径）。
 * 返回 status: fitted / rejected；成功时带新的 instances（仅替换该直轨）。
 */
export function fitStraightToGap(instances, instanceId) {
  const indexOfInstance = instances.findIndex((instance) => instance.id === instanceId)
  const instance = indexOfInstance >= 0 ? instances[indexOfInstance] : null
  const def = instance ? getModule(instance.moduleId) : null
  const reject = (reason, message, extra = {}) => ({ status: 'rejected', reason, message, instances, ...extra })
  if (!instance || !def) return reject('not-found', '找不到选中的模块。')
  if (def.id !== 'straight') return reject('not-straight', '只有直轨可按缺口精确补齐；弯轨、切轨与平移台请用端口吸附布置。')
  if (normalizeTaps(instance).length > 0) {
    return reject('taps-attached', `「${instance.name || instance.id}」(${instanceId}) 带有 T 接驳口；自动补齐会整体平移或重摆这根直轨并移动 T 支线，已拒绝且未改动地图。请先移除 T 支线，或使用手动调长/明确地重新布置。`)
  }
  const name = instance.name || def.name
  const params = resolveParams(def, instance.params)
  const oldLength = Number(params.length)
  const before = buildPortIndex(instances)
  const keyOf = (portId) => `${instance.id}:${portId}`
  const ports = baseWorldPorts(instance) // 只用主轨两端 in/out 判断缺口；空 T 口不是普通待补端
  const freePorts = ports.filter((port) => !before.links.has(keyOf(port.id)))
  const linkedPorts = ports.filter((port) => before.links.has(keyOf(port.id)))
  const afterReport = (updated, message, extra) => {
    const after = buildPortIndex(updated)
    return {
      status: 'fitted',
      reason: null,
      instances: updated,
      targetClosed: true,
      freeCountAfter: after.free.length,
      fullClosed: after.free.length === 0 && !!buildRouteFromMap(updated),
      message,
      ...extra
    }
  }
  if (freePorts.length === 0) {
    return reject('already-closed', `「${name}」两端均已连接，没有待补齐的缺口；地图若已闭环无需再补齐。`)
  }

  if (freePorts.length === 1 && linkedPorts.length === 1) {
    const freePort = freePorts[0]
    const linkedPort = linkedPorts[0]
    const freeKey = keyOf(freePort.id)
    const linkedKey = keyOf(linkedPort.id)
    const oldPartner = before.links.get(linkedKey)
    const freeEntry = before.entries.find((entry) => entry.key === freeKey)
    const analysis = analyzeStraightGap(instances, freeKey, oldLength)
    if (analysis.status !== 'ready') {
      return reject(analysis.status, `无法补齐「${name}」：${analysis.message} 可删除该直轨后选择「自动补齐缺口」并点击目标空闲端口；如需单端普通延伸，可直接改长或重新放置。`, { analysis })
    }
    const candidate = analysis.candidates[0]
    const delta = candidate.length - oldLength
    const dir = freeEntry.dir
    const station = stationForParams(instance, def, { ...params, length: candidate.length })
    const replacement = {
      ...instance,
      x: instance.x + dir.dirX * delta / 2,
      y: (instance.y || 0) + dir.dirY * delta / 2,
      z: instance.z + dir.dirZ * delta / 2,
      params: { ...params, length: candidate.length },
      station: station.station
    }
    const updated = instances.map((item) => item.id === instanceId ? replacement : item)
    const after = buildPortIndex(updated)
    if (
      after.links.get(freeKey) !== candidate.portKey ||
      after.links.get(candidate.portKey) !== freeKey ||
      after.links.get(linkedKey) !== oldPartner
    ) {
      return reject('pairing-conflict', `「${name}」的缺口附近有竞争端口，无法唯一成对闭合，已保留原位置和尺寸。请先消除重叠端口，或删除该直轨后选择「自动补齐缺口」并点击目标空闲端口。`)
    }
    const entryAfter = (key) => after.entries.find((entry) => entry.key === key)
    const endpointErrors = [
      dist3(entryAfter(freeKey).world, entryAfter(candidate.portKey).world),
      dist3(entryAfter(linkedKey).world, entryAfter(oldPartner).world)
    ]
    const maxError = Math.max(...endpointErrors)
    const shortNote = candidate.length < def.params.length.min ? '（短轨精确补缺）' : ''
    let message = `已保持「${name}」已连端不动，把自由端延伸到真实缺口：长 ${fmtMm(candidate.length)} mm${shortNote}（原 ${fmtMm(oldLength)} mm，${delta >= 0 ? '+' : ''}${fmtMm(delta)} mm），目标端口已成对闭合（端点最大误差 ${fmtMm(maxError, 6)} mm）`
    if (station.adjusted) message += `；工位偏移已收拢到 ±${fmtMm(candidate.length / 2)} mm 内`
    message += after.free.length === 0 ? '；当前无空闲端口。' : `；仍有 ${after.free.length} 个其它空闲端口。`
    return afterReport(updated, message, {
      mode: 'extend',
      length: candidate.length,
      oldLength,
      delta,
      fit: { ...candidate, maxError },
      analysis,
      changedIds: [instanceId]
    })
  }

  // 两端均未连上：把这条「错位直轨」当作待重新摆放到唯一空闲缺口的一根直轨。
  if (freePorts.length === 2) {
    if (params.slopeDeg) return reject('inclined', '自动重摆会改变坡度。请从目标端口按所需角度接入坡轨。')
    const analysis = analyzeFreeGapPairs(instances, instanceId)
    const retryPath = '请删除该直轨，再在模块库选择「直轨」→「自动补齐缺口」，点击目标空闲端口（只想普通延伸时选择「按指定长度」后点击）。'
    if (analysis.status !== 'ready') {
      return reject(analysis.status, `无法自动修正错位直轨「${name}」：${analysis.message} ${retryPath}`, { analysis })
    }
    const candidate = analysis.candidates[0]
    const fromEntry = before.entries.find((entry) => entry.key === candidate.sourceKey)
    const toEntry = before.entries.find((entry) => entry.key === candidate.targetKey)
    const base = instances.filter((item) => item.id !== instanceId)
    const built = straightPoseForGap(base, fromEntry, toEntry, candidate.length, instanceId)
    if (!built) {
      return reject('pairing-conflict', `无法自动修正错位直轨「${name}」：空闲缺口附近有竞争端口，不能唯一成对闭合，已保留原位置。${retryPath}`, { analysis })
    }
    const station = stationForParams(instance, def, { ...built.pose.params })
    const replacement = {
      ...instance,
      x: built.pose.x,
      y: built.pose.y,
      z: built.pose.z,
      rot: built.pose.rot,
      params: { ...built.pose.params },
      station: station.station
    }
    const updated = instances.map((item) => item.id === instanceId ? replacement : item)
    const after = buildPortIndex(updated)
    const nearKey = keyOf(built.pose.entryPortId)
    const farKey = after.entries.find((entry) => entry.key.startsWith(`${instanceId}:`) && entry.key !== nearKey)?.key
    if (!farKey) {
      return reject('pairing-conflict', `无法自动修正错位直轨「${name}」：未能确定重摆后的另一端，已保留原位置。${retryPath}`)
    }
    if (
      after.links.get(candidate.sourceKey) !== nearKey ||
      after.links.get(nearKey) !== candidate.sourceKey ||
      after.links.get(candidate.targetKey) !== farKey ||
      after.links.get(farKey) !== candidate.targetKey
    ) {
      return reject('pairing-conflict', `无法自动修正错位直轨「${name}」：重摆后端口未成对，已保留原位置。${retryPath}`)
    }
    const entryAfter = (key) => after.entries.find((entry) => entry.key === key)
    const maxError = Math.max(
      dist3(entryAfter(candidate.sourceKey).world, entryAfter(nearKey).world),
      dist3(entryAfter(candidate.targetKey).world, entryAfter(farKey).world)
    )
    const shortNote = candidate.length < def.params.length.min ? '（短轨精确补缺）' : ''
    let message = `已将错位直轨「${name}」移回唯一空闲缺口并精确补齐：长 ${fmtMm(candidate.length)} mm${shortNote}（原 ${fmtMm(oldLength)} mm），目标端口已成对闭合（端点最大误差 ${fmtMm(maxError, 6)} mm）`
    if (station.adjusted) message += `；工位偏移已收拢到 ±${fmtMm(candidate.length / 2)} mm 内`
    message += after.free.length === 0 ? '；当前无空闲端口。' : `；仍有 ${after.free.length} 个其它空闲端口。`
    return afterReport(updated, message, {
      mode: 'repair',
      length: candidate.length,
      oldLength,
      fit: { ...candidate, maxError },
      analysis,
      changedIds: [instanceId],
      stationIssues: stationBoundsIssues(updated)
    })
  }
  return reject('unexpected-ports', `「${name}」的端口状态异常，无法自动补齐；${'请删除后重新添加直轨。'}`)
}

/**
 * 拖动开放直轨的自由端调整长度（纯函数，供实时预览与释放确认共用）。
 * 仅接受「一端已连、一端空闲」的直轨：已连端的世界位置和配对不变，中心沿轴向移动一半增量；
 * 若工位原本存在，则同步修正其局部偏移以保持工位世界位置不变。
 * 超出长度范围时夹在 [min,max]；若夹取/请求后的长度会顶出工位、破坏旧连接、或让自由端意外
 * 吸附到其它端口，则整次拒绝并返回原 instances，绝不修改入参。
 */
export function resizeStraightFreeEnd(instances, instanceId, rawLength, { exact = false } = {}) {
  const reject = (code, message, extra = {}) => ({
    status: 'rejected',
    code,
    reason: code,
    message,
    instances,
    changedIds: [],
    ...extra
  })
  const original = instances.find((item) => item.id === instanceId)
  const def = original ? getModule(original.moduleId) : null
  if (!original || !def) return reject('not-found', '找不到要调整的直轨。')
  if (def.id !== 'straight') {
    return reject('not-straight', '只有直轨可通过自由端手柄拖拽调整长度；其它模块请改属性参数或重新放置。')
  }
  const before = buildPortIndex(instances)
  const inKey = `${instanceId}:in`
  const outKey = `${instanceId}:out`
  const freeKeys = [inKey, outKey].filter((key) => !before.links.has(key))
  const linkedKeys = [inKey, outKey].filter((key) => before.links.has(key))
  if (freeKeys.length === 0) {
    return reject('already-closed', `「${original.name || def.name}」两端均已连接，不能直接拖动自由端；请先解除一端连接，或使用其它模块改参数。`)
  }
  if (freeKeys.length === 2) {
    return reject('not-anchored', `「${original.name || def.name}」两端都未连接，没有可保持的原连接；请先把它的一端吸附到空闲端口，再拖动另一端。`)
  }
  const freeKey = freeKeys[0]
  const anchoredKey = linkedKeys[0]
  const partnerKey = before.links.get(anchoredKey)
  const freeEntry = before.entries.find((entry) => entry.key === freeKey)
  const anchoredEntry = before.entries.find((entry) => entry.key === anchoredKey)
  if (!freeEntry || !anchoredEntry || !partnerKey) {
    return reject('stale', '直轨或原连接已变化，请重新选择后再拖动；未改动地图。')
  }
  const paramsBefore = resolveParams(def, original.params)
  const oldLength = Number(paramsBefore.length)
  const numeric = Number(rawLength)
  if (!Number.isFinite(numeric) || !Number.isFinite(oldLength)) {
    return reject('invalid-length', '目标轨长不是有效数字，未改动地图。')
  }
  const spec = def.params.length
  // 内置短直轨（如默认图 m7=79 mm）允许保持原长或继续延伸，不因拖向内侧被夹到 200 mm 反而变长。
  const lower = oldLength < spec.min ? oldLength : spec.min
  if (exact && (numeric < lower || numeric > spec.max)) return reject('length-range', '对齐长度超出直轨允许范围。')
  const newLength = exact ? numeric : Math.min(spec.max, Math.max(lower, Math.round(numeric)))
  const delta = newLength - oldLength
  const { dirX, dirY, dirZ } = freeEntry.dir
  const center = {
    x: anchoredEntry.world.x + dirX * newLength / 2,
    y: anchoredEntry.world.y + dirY * newLength / 2,
    z: anchoredEntry.world.z + dirZ * newLength / 2
  }
  const sign = freeEntry.portId === 'out' ? 1 : -1
  let station = original.station ? { ...original.station } : null
  if (station) {
    const oldOffset = Number(station.offset) || 0
    // 中心向自由端移动 delta/2；工位局部 +Z 轴与自由端方向的点积为 sign。
    const newOffset = oldOffset - sign * delta / 2
    if (!Number.isFinite(newOffset) || Math.abs(newOffset) > newLength / 2 + 1e-6) {
      return reject(
        'station-outside',
        `调整到 ${fmtMm(newLength)} mm 会使工位「${station.key}」超出直轨范围（保持原位需要偏移 ${fmtMm(Number.isFinite(newOffset) ? newOffset : NaN)} mm，半长 ${fmtMm(newLength / 2)} mm）；已保留原长 ${fmtMm(oldLength)} mm，请先移动或清除工位。`,
        { oldLength, requestedLength: newLength, stationKey: station.key }
      )
    }
    station.offset = newOffset
  }
  // 主轨中心向自由端移动 delta/2；T 接点局部 z 须反向补偿同样量，保证接点与支线世界坐标不动。
  const oldTaps = normalizeTaps(original)
  const newTaps = oldTaps.map((tap) => ({ ...tap, z: tapCleanZero(tap.z - sign * delta / 2) }))
  if (newTaps.length && Math.abs(delta) >= 1e-9) {
    const trialReplacement = {
      ...original,
      ...center,
      station,
      taps: newTaps,
      params: { ...paramsBefore, length: newLength }
    }
    const trial = instances.map((item) => (item.id === instanceId ? trialReplacement : item))
    for (const tap of oldTaps) {
      const tapKey = `${instanceId}:${tap.portId}`
      const partnerKey = before.links.get(tapKey)
      const partnerEntry = partnerKey ? before.entries.find((entry) => entry.key === partnerKey) : null
      // 已连接的支线整体随接点保持原地；校验时排除其自身模块端口（极短支线的远端也不应被误当“外口过近”）。
      const ignoreForeignKeys = partnerEntry
        ? before.entries.filter((entry) => entry.instance.id === partnerEntry.instance.id).map((entry) => entry.key)
        : []
      const slot = tapSlotCheck(trial, instanceId, newTaps.find((item) => item.portId === tap.portId).z, {
        ignorePortId: tap.portId,
        ignoreForeignKeys
      })
      if (!slot.ok) {
        return reject(slot.code, `调整到 ${fmtMm(newLength)} mm 会使 T 接驳口 ${tapKey} 失效：${slot.message} 已保留原长 ${fmtMm(oldLength)} mm 与原地图。`, { oldLength, requestedLength: newLength, tapKey })
      }
    }
  }
  const replacement = {
    ...original,
    ...center,
    params: { ...paramsBefore, length: newLength },
    station,
    ...(newTaps.length ? { taps: newTaps } : {})
  }
  const updated = Math.abs(delta) < 1e-9 ? instances : instances.map((item) => (item.id === instanceId ? replacement : item))
  if (Math.abs(delta) < 1e-9) {
    return {
      status: 'resized',
      code: null,
      changed: false,
      instances,
      replacement: original,
      oldLength,
      newLength,
      delta: 0,
      freeKey,
      anchoredKey,
      partnerKey,
      freePortId: freeEntry.portId,
      anchoredPortId: anchoredEntry.portId,
      stationKept: !!station,
      message: `「${original.name || def.name}」长度仍为 ${fmtMm(oldLength)} mm，地图未改动。`
    }
  }
  const after = buildPortIndex(updated)
  const linkedBack = (a, b) => after.links.get(a) === b && after.links.get(b) === a
  if (!linkedBack(anchoredKey, partnerKey)) {
    return reject('pairing-conflict', `调整长度后原连接 ${anchoredKey} ↔ ${partnerKey} 无法保持，已保留 ${fmtMm(oldLength)} mm 与原地图。`)
  }
  const brokenOldPairs = []
  for (const [key, partner] of before.links) {
    if (after.links.get(key) !== partner) brokenOldPairs.push(key)
  }
  if (brokenOldPairs.length) {
    return reject('pairing-conflict', `调整长度会改变已有端口配对（${brokenOldPairs.join('、')}），已保留 ${fmtMm(oldLength)} mm 与原地图。`, { brokenOldPairs })
  }
  if (after.links.has(freeKey) || after.free.length !== before.free.length) {
    return reject(
      'pairing-conflict',
      `自由端在 ${fmtMm(newLength)} mm 处会与其它端口意外吸附/重叠，已保留 ${fmtMm(oldLength)} mm 与原地图；如需闭合请改用端口拉线或自动闭合。`,
      { oldLength, requestedLength: newLength, freeKey }
    )
  }
  if (station) {
    const oldStation = stationWorld(original)
    const newStation = stationWorld(replacement)
    const stationShift = oldStation && newStation
      ? Math.hypot(newStation.world.x - oldStation.world.x, newStation.world.z - oldStation.world.z)
      : 0
    if (stationShift > 1e-6) {
      return reject('station-outside', `调整长度会使工位「${station.key}」位置偏移 ${fmtMm(stationShift, 6)} mm，已保留原长与原地图。`)
    }
  }
  const verb = delta > 0 ? '延伸' : '回缩'
  const stationNote = station ? `；工位「${station.key}」偏移已同步为 ${fmtMm(station.offset)} mm，世界位置保持` : ''
  const tapNote = newTaps.length ? `；${newTaps.length} 个 T 接驳口局部偏移已同步，接点/支线世界位置保持` : ''
  return {
    status: 'resized',
    code: null,
    changed: true,
    instances: updated,
    replacement,
    oldLength,
    newLength,
    delta,
    freeKey,
    anchoredKey,
    partnerKey,
    freePortId: freeEntry.portId,
    anchoredPortId: anchoredEntry.portId,
    stationKept: !!station,
    stationAdjusted: !!station,
    message: `已将「${original.name || def.name}」(${instanceId}) 自由端${verb} ${fmtMm(Math.abs(delta))} mm：${fmtMm(oldLength)} → ${fmtMm(newLength)} mm；已连端 ${anchoredKey} ↔ ${partnerKey} 保持，未新增连接${stationNote}${tapNote}。`
  }
}

/**
 * 修改地图模块参数时保持已有连接。
 * 默认以模块中心改长，按端口位移平移相邻连通分量。二维编辑指定 keepConnectedEnd 时，
 * 只有一端接上的普通直轨改为固定已接端。带 T 口的主轨仍走原有联动及净距校验。
 * 同一分量若经不同端口收到不一致位移（闭环、多路径或四端口模块的拉扯），整次拒绝且不修改数据；
 * 开放链、悬挂支路则随端口联动。成功后会核对全部旧端口配对，并收拢被编辑模块的工位偏移到新半长内。
 * 返回值：{ok, code, instances, params, changedIds, moved, ...}；失败时 instances 原样返回。
 */
export function updateInstanceParamsWithLinkage(instances, instanceId, updates = {}, { keepConnectedEnd = false } = {}) {
  const fail = (code, message, extra = {}) => ({ ok: false, code, message, instances, moved: [], changedIds: [], ...extra })
  const instance = instances.find((item) => item.id === instanceId)
  if (!instance) return fail('not-found', '找不到选中的模块。')
  const def = getModule(instance.moduleId)
  if (!def) return fail('unknown-module', '选中的模块类型未知。')
  const name = instance.name || def.name
  const specs = def.params || {}
  if (!Object.keys(specs).length) return fail('not-editable', `「${name}」没有可编辑参数。`)
  const oldResolved = resolveParams(def, instance.params)
  const next = { ...oldResolved }
  for (const [key, raw] of Object.entries(updates || {})) {
    const spec = specs[key]
    if (!spec) return fail('unknown-param', `「${name}」没有参数 ${key}。`)
    const value = Number(raw)
    const label = spec.label || key
    if (raw == null || typeof raw === 'boolean' || String(raw).trim() === '' || !Number.isFinite(value)) {
      return fail('invalid-number', `「${label}」需要有效数字；已保留原尺寸、位置和连接。`)
    }
    const oldNumber = Number(oldResolved[key])
    // 已存在的内置短直轨（如 m7=79mm）低于手动下限；允许它保持不低于原值，避免编辑/补齐后反而无法再调。
    const lower = def.id === 'straight' && key === 'length' && oldNumber < spec.min ? oldNumber : spec.min
    if (value < lower - 1e-9 || value > spec.max + 1e-9) {
      return fail('out-of-range', `参数「${label}」= ${fmtMm(value)} ${spec.unit || ''} 超出允许范围 ${fmtMm(lower)}–${fmtMm(spec.max)} ${spec.unit || ''}；已保留原尺寸、位置和连接。`)
    }
    next[key] = value
  }
  if (def.kind === 'translation' && next.opening > next.length - 20 + 1e-9) {
    return fail('param-conflict', `平移开口 ${fmtMm(next.opening)} mm 超过轨长允许上限 ${fmtMm(next.length - 20)} mm（轨长 − 20 mm）；请先把开口调到不超过 ${fmtMm(next.length - 20)} mm，或保留更长轨长。已保留原参数与连接。`)
  }
  const changedKeys = Object.keys(specs).filter((key) => Number(next[key]) !== Number(oldResolved[key]))
  if (!changedKeys.length) {
    return { ok: true, code: 'unchanged', message: `「${name}」参数未变化。`, instances, params: next, changedIds: [], moved: [], stationAdjusted: false, linkCountBefore: null, linkCountAfter: null }
  }
  const beforeIndex = buildPortIndex(instances)
  const oldPorts = worldPorts(instance)
  const stationInfo = stationForParams(instance, def, next)
  const newInstance = { ...instance, params: next, station: stationInfo.station }
  // 分段铺轨时只移动自由端，保留邻轨坐标。调坡也使用原有的端口锚定方式。
  const singleAnchor = keepConnectedEnd && def.id === 'straight' && changedKeys.includes('length')
    && beforeIndex.links.has(instanceId + ':in') !== beforeIndex.links.has(instanceId + ':out')
    && !normalizeTaps(instance).length
  if (def.id === 'straight' && (singleAnchor || changedKeys.includes('slopeDeg') || next.slopeDeg)) {
    const anchorId = !beforeIndex.links.has(`${instanceId}:in`) && beforeIndex.links.has(`${instanceId}:out`) ? 'out' : 'in'
    const anchor = oldPorts.find(p => p.id === anchorId).world
    const moved = worldPorts(newInstance).find(p => p.id === anchorId).world
    newInstance.x += anchor.x - moved.x
    newInstance.y = (instance.y || 0) + anchor.y - moved.y
    newInstance.z += anchor.z - moved.z
  }
  // 未调整过的默认停车片跟随轨道中点。手动定位的附件仍按原里程校验。
  if (def.id === 'dual-transfer' && changedKeys.includes('length') && instance.markers?.mark?.length) {
    const initial = def.defaultMarkers(oldResolved).mark[0]
    const mark = instance.markers.mark.map((m) =>
      m.id === initial.id && m.pathId === initial.pathId && m.label === initial.label && Math.abs(m.offset - initial.offset) < 1e-6
        ? { ...m, offset: next.length / 2 } : m)
    newInstance.markers = { ...instance.markers, mark }
  }
  const markerCheck = validateMapMarkers(newInstance)
  if (markerCheck.error) return fail('marker-outside', `参数变更会使轨道点位无效：${markerCheck.error}；已保留原参数，请先调整点位里程。`)
  const newPorts = worldPorts(newInstance)
  const entriesByKey = new Map(beforeIndex.entries.map((entry) => [entry.key, entry]))
  const oldPortById = new Map(oldPorts.map((port) => [port.id, port]))
  const attachments = []
  for (const port of newPorts) {
    const key = `${instance.id}:${port.id}`
    const partnerKey = beforeIndex.links.get(key)
    if (!partnerKey) continue
    const partner = entriesByKey.get(partnerKey)
    const oldPort = oldPortById.get(port.id)
    if (!partner || !oldPort) continue
    attachments.push({
      portId: port.id,
      partnerKey,
      neighborId: partner.instance.id,
      delta: {
        x: port.world.x - oldPort.world.x,
        y: port.world.y - oldPort.world.y,
        z: port.world.z - oldPort.world.z
      }
    })
  }
  // 旧链接图（去掉被编辑模块）用于求邻居连通分量；按 id 索引以容忍 Map 的对称重复项。
  const adjacency = new Map()
  for (const item of instances) if (item.id !== instanceId) adjacency.set(item.id, new Set())
  for (const [a, b] of beforeIndex.links) {
    const ea = entriesByKey.get(a)
    const eb = entriesByKey.get(b)
    if (!ea || !eb || ea.instance.id === instanceId || eb.instance.id === instanceId) continue
    if (adjacency.has(ea.instance.id) && adjacency.has(eb.instance.id)) {
      adjacency.get(ea.instance.id).add(eb.instance.id)
      adjacency.get(eb.instance.id).add(ea.instance.id)
    }
  }
  const componentCache = new Map()
  const componentOf = (startId) => {
    if (componentCache.has(startId)) return componentCache.get(startId)
    const seen = new Set([startId])
    const stack = [startId]
    while (stack.length) {
      const current = stack.pop()
      for (const neighbor of adjacency.get(current) || []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        stack.push(neighbor)
      }
    }
    const ids = [...seen].sort()
    const component = { key: ids.join('\u0001'), ids }
    for (const id of ids) componentCache.set(id, component)
    return component
  }
  const groups = new Map()
  for (const attachment of attachments) {
    const component = componentOf(attachment.neighborId)
    if (!groups.has(component.key)) {
      groups.set(component.key, { ids: component.ids, attachments: [], delta: attachment.delta })
    }
    const group = groups.get(component.key)
    group.attachments.push(attachment)
  }
  const conflicts = []
  for (const group of groups.values()) {
    const base = group.attachments[0].delta
    let maxDeltaDifference = 0
    for (const attachment of group.attachments) {
      const diff = Math.hypot(attachment.delta.x - base.x, attachment.delta.y - base.y, attachment.delta.z - base.z)
      if (diff > maxDeltaDifference) maxDeltaDifference = diff
    }
    if (maxDeltaDifference > LINKAGE_MOVE_EPS) {
      conflicts.push({
        instanceIds: group.ids,
        portIds: group.attachments.map((item) => item.portId),
        partnerKeys: group.attachments.map((item) => item.partnerKey),
        maxDeltaDifference
      })
    }
  }
  if (conflicts.length) {
    if (changedKeys.includes('slopeDeg')) {
      return fail('linkage-conflict', '这段直轨位于闭环中，单独改坡会使两端错位。请先打开闭环，设置上坡和下坡，使高度与平面位置对齐后再闭合。原图已保留。')
    }
    const maxDiff = Math.max(...conflicts.map((item) => item.maxDeltaDifference))
    const ports = [...new Set(conflicts.flatMap((item) => item.portIds))].join('、')
    return fail(
      'linkage-conflict',
      `修改「${name}」会破坏已有连接：${instance.id}:${ports} 所在的相邻模块仍经其它路径连成一片（闭环/多路径），不同端口要求的位移相差 ${fmtMm(maxDiff)} mm。已保留原尺寸、位置和全部连接；请先删除环上一段直轨打开缺口，再修改长度，最后选中端部直轨点「同轴精确补齐（可选）」。`
    )
  }
  const shifts = new Map()
  for (const group of groups.values()) {
    const delta = group.attachments[0].delta
    if (Math.hypot(delta.x, delta.y, delta.z) > LINKAGE_MOVE_EPS) {
      for (const id of group.ids) shifts.set(id, delta)
    }
  }
  const newInstances = instances.map((item) => {
    if (item.id === instanceId) return newInstance
    const delta = shifts.get(item.id)
    if (!delta) return item
    return { ...item, x: item.x + delta.x, y: (item.y || 0) + delta.y, z: item.z + delta.z }
  })
  const afterIndex = buildPortIndex(newInstances)
  // 参数/联动结果必须仍让每个 T 口满足净距、工位与间距约束；失败则整次不改图。
  for (const item of newInstances) {
    const taps = normalizeTaps(item)
    if (!taps.length) continue
    for (const tap of taps) {
      const tapKey = `${item.id}:${tap.portId}`
      const partnerKey = afterIndex.links.get(tapKey)
      const partnerEntry = partnerKey ? afterIndex.entries.find((entry) => entry.key === partnerKey) : null
      const ignoreForeignKeys = partnerEntry
        ? afterIndex.entries.filter((entry) => entry.instance.id === partnerEntry.instance.id).map((entry) => entry.key)
        : []
      const slot = tapSlotCheck(newInstances, item.id, tap.z, { ignorePortId: tap.portId, ignoreForeignKeys })
      if (!slot.ok) {
        return fail(slot.code, `参数变更是 T 布局无效：${item.name || item.id}(${item.id}) 的 T 接驳口 ${tapKey} —— ${slot.message} 已保留原参数、位置和全部连接。`, { tapKey, slot, instances })
      }
    }
  }
  const seenPairs = new Set()
  const oldPairs = []
  for (const [a, b] of beforeIndex.links) {
    const pairKey = a < b ? `${a}\u0001${b}` : `${b}\u0001${a}`
    if (seenPairs.has(pairKey)) continue
    seenPairs.add(pairKey)
    oldPairs.push([a, b])
  }
  const lostPairs = oldPairs.filter(([a, b]) => afterIndex.links.get(a) !== b || afterIndex.links.get(b) !== a)
  if (lostPairs.length) {
    return fail('linkage-unverified', `联动演算后仍有 ${lostPairs.length} 组旧连接未通过核对（${lostPairs.map(([a, b]) => `${a}↔${b}`).join('、')}），已保留原尺寸、位置和全部连接。请删除该模块后重新拼接。`)
  }
  let maxResidual = 0
  for (const [a, b] of oldPairs) {
    const ea = afterIndex.entries.find((entry) => entry.key === a)
    const eb = afterIndex.entries.find((entry) => entry.key === b)
    if (ea && eb) maxResidual = Math.max(maxResidual, dist3(ea.world, eb.world))
  }
  let attachmentResidual = 0
  for (const attachment of attachments) {
    const key = `${instance.id}:${attachment.portId}`
    const ea = afterIndex.entries.find((entry) => entry.key === key)
    const eb = afterIndex.entries.find((entry) => entry.key === attachment.partnerKey)
    if (ea && eb) attachmentResidual = Math.max(attachmentResidual, dist3(ea.world, eb.world))
  }
  const moved = []
  for (const item of instances) {
    const delta = shifts.get(item.id)
    if (!delta) continue
    moved.push({ id: item.id, name: item.name || getModule(item.moduleId)?.name || item.moduleId, dx: delta.x, dy: delta.y, dz: delta.z })
  }
  const freeBefore = beforeIndex.free.length
  const freeAfter = afterIndex.free.length
  let message = `已更新「${name}」参数`
  if (moved.length) {
    message += `：${moved.length} 件相邻模块随端口整体联动，${oldPairs.length} 组原有连接全部保持（连接端最大残差 ${fmtMm(attachmentResidual, 6)} mm）`
  } else if (attachments.length) {
    message += `：端口位置未变或同向平移为 0，${oldPairs.length} 组原有连接全部保持（连接端最大残差 ${fmtMm(attachmentResidual, 6)} mm）`
  } else {
    message += `：没有已连接端需要联动`
  }
  if (stationInfo.adjusted) message += `；工位偏移已收拢到 ±${fmtMm(next.length / 2)} mm 内`
  let gapAdvice = null
  if (freeAfter === 0) {
    message += '；所有端口已配对。'
  } else if (freeAfter === 2) {
    const advice = analyzeStraightGap(newInstances, afterIndex.free[0].key, 0)
    gapAdvice = { status: advice.status, length: advice.candidates[0]?.length ?? null, message: advice.message }
    if (advice.status === 'ready') {
      message += `；仍有 2 个空闲端，实测两端口相向同轴、缺口 ${fmtMm(advice.candidates[0].length)} mm，可选择「直轨」→「自动补齐缺口」，点击任一空闲端补齐。`
    } else {
      message += `；仍有 2 个空闲端，但不能直接以一根直轨精确补齐：${advice.message} 请调整相邻模块，或删除其中一端后重新布置。`
    }
  } else {
    message += `；仍有 ${freeAfter} 个空闲端口，请先消除多余支路，再用「同轴精确补齐（可选）」收口。`
  }
  return {
    ok: true,
    code: moved.length ? 'linked' : 'applied',
    message: message.endsWith('。') ? message : message + '。',
    instances: newInstances,
    params: next,
    changedIds: [instanceId, ...moved.map((item) => item.id)],
    moved,
    stationAdjusted: stationInfo.adjusted,
    stationIssues: stationBoundsIssues(newInstances),
    linkCountBefore: oldPairs.length,
    linkCountAfter: oldPairs.length - lostPairs.length,
    freeBefore,
    freeAfter,
    maxResidual,
    attachmentResidual,
    gapAdvice
  }
}

/**
 * 改闭环中已连接直轨的长度时，保留用户指定的一端连接，并主动打开另一端。
 * 后续可通过既有的端口自动闭合工具重新接通缺口；不会自动改动其它轨道长度。
 */
export function updateStraightLengthWithOpenPort(instances, instanceId, rawLength, anchorPortId) {
  const reject = (code, message, extra = {}) => ({ ok: false, code, message, instances, changedIds: [], ...extra })
  const instance = instances.find((item) => item.id === instanceId)
  if (!instance) return reject('not-found', '找不到选中的模块。')
  const def = getModule(instance.moduleId)
  if (def?.id !== 'straight') return reject('not-straight', '此操作只适用于普通直轨。')
  if (normalizeTaps(instance).length) return reject('has-taps', '带有 T 接驳口的直轨不能用此方式断开；请先处理 T 支线。')
  const value = Number(rawLength)
  const oldParams = resolveParams(def, instance.params)
  const oldLength = Number(oldParams.length)
  if (!Number.isFinite(value)) return reject('invalid-number', '轨长需要有效数字；地图未改动。')
  const min = oldLength < def.params.length.min ? oldLength : def.params.length.min
  if (value < min - 1e-9 || value > def.params.length.max + 1e-9) {
    return reject('out-of-range', `轨长超出允许范围 ${fmtMm(min)}–${fmtMm(def.params.length.max)} mm；地图未改动。`)
  }
  const before = buildPortIndex(instances)
  const anchorKey = `${instanceId}:${anchorPortId}`
  const otherPortId = anchorPortId === 'in' ? 'out' : 'in'
  const otherKey = `${instanceId}:${otherPortId}`
  const anchorPartner = before.links.get(anchorKey)
  if (!['in', 'out'].includes(anchorPortId) || !anchorPartner || !before.links.get(otherKey)) {
    return reject('not-closed', '请从该直轨两个已连接的端口中选择一个保留端；地图未改动。')
  }
  if (Math.abs(value - oldLength) < 1e-9) return { ok: true, code: 'unchanged', changed: false, instances, params: oldParams, changedIds: [], message: '轨长未变化。' }
  const oldAnchor = before.entries.find((entry) => entry.key === anchorKey)
  const stationInfo = stationForParams(instance, def, { ...oldParams, length: value })
  const newInstance = { ...instance, params: { ...oldParams, length: value }, station: stationInfo.station }
  const newAnchor = worldPorts(newInstance).find((port) => port.id === anchorPortId)
  if (!oldAnchor || !newAnchor) return reject('port-missing', '无法读取所选保留端；地图未改动。')
  newInstance.x += oldAnchor.world.x - newAnchor.world.x
  newInstance.y = (newInstance.y || 0) + oldAnchor.world.y - newAnchor.world.y
  newInstance.z += oldAnchor.world.z - newAnchor.world.z
  const markerCheck = validateMapMarkers(newInstance)
  if (markerCheck.error) return reject('marker-outside', `改长会使轨道点位无效：${markerCheck.error}；地图未改动。`)
  const afterInstances = instances.map((item) => item.id === instanceId ? newInstance : item)
  const after = buildPortIndex(afterInstances)
  if (after.links.get(anchorKey) !== anchorPartner || after.links.get(anchorPartner) !== anchorKey) {
    return reject('anchor-conflict', '所选保留端无法保持原连接；地图未改动。')
  }
  for (const [key, partner] of before.links) {
    if (key === otherKey || partner === otherKey) continue
    if (after.links.get(key) !== partner) return reject('pairing-conflict', `改长会影响其它已有连接 ${key}；地图未改动。`)
  }
  if (after.links.has(otherKey)) return reject('unexpected-link', '改长后的另一端意外吸附到附近端口；地图未改动。')
  return {
    ok: true,
    code: 'opened-port',
    changed: true,
    instances: afterInstances,
    params: newInstance.params,
    changedIds: [instanceId],
    openedPortKey: otherKey,
    anchoredPortKey: anchorKey,
    delta: value - oldLength,
    stationAdjusted: stationInfo.adjusted,
    message: `${value < oldLength
      ? `已改为 ${fmtMm(value)} mm，保留 ${anchorKey} 连接并断开 ${otherKey}；新缺口可用「一键闭合」补齐。`
      : `已改为 ${fmtMm(value)} mm，保留 ${anchorKey} 连接并断开 ${otherKey}；新轨端与原配对端发生重叠，请先调整邻近轨段，再闭合。`}${stationInfo.adjusted ? ` 工位偏移已收拢到 ±${fmtMm(value / 2)} mm 内。` : ''}`
  }
}

// ---------- 默认闭环地图（沿用 t2 的 972.2 mm 整线布置）----------

export const STATION_SEEDS = Object.freeze({
  北线西段: { key: 'P', offset: -348 },
  下位东段: { key: 'A', offset: 145 },
  北线东段: { key: 'B', offset: -255 }
})

export function createDefaultMap() {
  const instances = []
  let seq = 0
  const add = (item) => {
    instances.push({
      id: `m${++seq}`,
      y: 0,
      rot: 0,
      station: null,
      params: {},
      ...item
    })
  }
  for (const seg of STRAIGHTS) {
    const dx = seg.x1 - seg.x0
    const dz = seg.z1 - seg.z0
    const len = Math.hypot(dx, dz)
    const seed = STATION_SEEDS[seg.name]
    add({
      moduleId: 'straight',
      name: seg.name,
      params: { length: Math.round(len * 10) / 10 },
      x: (seg.x0 + seg.x1) / 2,
      z: (seg.z0 + seg.z1) / 2,
      rot: Math.atan2(dx, dz),
      station: seed ? { ...seed } : null
    })
  }
  for (const c of CURVES) {
    add({
      moduleId: `curve-${c.hand}`,
      name: c.name,
      x: c.x,
      z: c.z,
      rot: c.rot
    })
  }
  for (const r of ROTATIONS) {
    add({
      moduleId: `rotation-${r.hand}`,
      name: r.name,
      x: r.x,
      z: r.z,
      rot: r.rot
    })
  }
  add({
    moduleId: 'translation',
    name: TRANSLATION.name,
    x: TRANSLATION.x,
    z: TRANSLATION.z,
    rot: TRANSLATION.rot,
    params: { pitch: PITCH, length: T1_LENGTH, opening: T1_OPENING }
  })
  return instances
}

/**
 * 独立「单模线」：两条 7240 mm 平行长轨 + 左右端各一条端头单条切轨。
 * 外形包络 8180 × 510 mm，轨距 250 mm，模块上边到上轨 106 mm。
 * 工位为演示标记，不写入旧地图的 P/A/B station 字段，避免改变既有车辆装卸语义。
 */
export function createSingleModeLineMap() {
  const layout = SINGLE_MODE_LINE_LAYOUT
  const railParams = { length: layout.longRailLengthMm }
  const transferParams = { pitch: layout.gaugeMm, length: layout.transferLengthMm }
  return [
    {
      id: 'm1', moduleId: 'straight', name: '上行长轨', params: { ...railParams },
      x: (layout.longRailStartX + layout.longRailEndX) / 2, y: 0, z: layout.upperRailZ,
      rot: Math.PI / 2, station: null
    },
    {
      id: 'm2', moduleId: 'straight', name: '下行长轨', params: { ...railParams },
      x: (layout.longRailStartX + layout.longRailEndX) / 2, y: 0, z: layout.lowerRailZ,
      rot: Math.PI / 2, station: null
    },
    {
      id: 'm3', moduleId: 'end-transfer', name: '左端单条切轨', params: { ...transferParams },
      x: layout.leftTransferCenterX, y: 0, z: layout.transferCenterZ,
      rot: Math.PI / 2, station: null
    },
    {
      id: 'm4', moduleId: 'end-transfer', name: '右端单条切轨', params: { ...transferParams },
      x: layout.rightTransferCenterX, y: 0, z: layout.transferCenterZ,
      rot: -Math.PI / 2, station: null
    }
  ]
}

/** 工位世界坐标（沿模块局部 +Z 的 offset，单位 mm）。 */
export function stationWorld(instance) {
  const station = instance.station
  if (!station) return null
  const def = getModule(instance.moduleId)
  const half = def?.params?.length ? resolveParams(def, instance.params).length / 2 : 0
  const local = pt(0, Number(station.offset) || 0)
  const world = localToWorld(instance, local)
  return { key: station.key, label: `${station.key} 工位`, world, extent: half }
}

// ---------- 拼装地图 → 闭环路径 ----------

function chooseStartEntry(instance, def) {
  const ports = def.ports(resolveParams(def, instance.params))
  const preferred = def.entryPort && ports.some((p) => p.id === def.entryPort)
    ? def.entryPort
    : (ports.find((p) => p.dirZ === -1) || ports[0]).id
  return preferred
}

function transitionsFrom(def, instance, entryPortId) {
  const params = resolveParams(def, instance.params)
  const variants = def.paths(params, instance)
  const out = []
  for (const v of variants) {
    if (v.from === entryPortId) {
      out.push({
        variantId: v.id,
        exitPortId: v.to,
        points: v.points,
        jumps: (v.jumps || []).map((j) => ({ ...j })),
        reversed: false
      })
    } else if (v.to === entryPortId) {
      const n = v.points.length
      out.push({
        variantId: v.id,
        exitPortId: v.from,
        points: [...v.points].reverse(),
        jumps: reverseJumps(v.jumps, n),
        reversed: true
      })
    }
  }
  return out
}

/**
 * 由拼装目录推导一条闭环路径。
 * 返回 null 表示当前拼装没有闭合环（存在断口或死端）。
 */
export function buildRouteFromMap(instances) {
  const baseIndex = buildPortIndexWith(instances, false)
  if (!baseIndex.entries.length) return null
  // 起点优先取标记了 P 工位的模块，其次取第一件带入口端口的模块。
  let startIndex = 0
  const pIndex = instances.findIndex((inst) => inst.station?.key === 'P')
  if (pIndex >= 0) startIndex = pIndex
  const startDef = getModule(instances[startIndex]?.moduleId)
  if (!startDef) return null
  const startEntry = chooseStartEntry(instances[startIndex], startDef)
  const startKey = `${instances[startIndex].id}:${startEntry}`

  // 第一遍：全局只走原始（无 T）路径，逐字沿用旧 DFS 语义。只要原路线仍通，就完全保持旧行为，
  // 不因 T 变体的存在/排序而改变直行选择、长度、跳段或工位标记。
  const originalRoute = routeByOriginalDfs(instances, baseIndex, startIndex, startEntry, startKey)
  if (originalRoute) return originalRoute
  // 无 T 地图到此结束，与旧版一样返回 null（绝不因回退搜索改变旧图结果）。
  if (!instances.some((item) => normalizeTaps(item).length > 0)) return null
  // 第二遍：原路线确实走不通才允许 T 回退；按“最少 T 变体段数”搜索并有界，成功后仍由同一 buildRouteFromSteps 生成结果。
  return routeByTapFallback(instances, startKey)
}

function routeByOriginalDfs(instances, index, startIndex, startEntry, startKey) {
  const { entries, links } = index
  const byKey = new Map(entries.map((e) => [e.key, e]))

  const visited = new Set()
  const steps = []
  const MAX_DEPTH = 256

  function dfs(instanceIndex, entryPortId, depth) {
    if (depth > MAX_DEPTH) return false
    const key = `${instances[instanceIndex].id}:${entryPortId}`
    if (visited.has(key)) return false
    visited.add(key)
    const instance = instances[instanceIndex]
    const def = getModule(instance.moduleId)
    if (!def) return false
    for (const transition of transitionsFrom(def, instance, entryPortId)) {
      const exitKey = `${instance.id}:${transition.exitPortId}`
      const linked = links.get(exitKey)
      if (!linked) continue
      const next = byKey.get(linked)
      if (!next) continue
      steps.push({ instanceIndex, entryPortId, transition })
      const nextState = `${next.instance.id}:${next.portId}`
      if (nextState === startKey) return true
      if (dfs(next.instanceIndex, next.portId, depth + 1)) return true
      steps.pop()
    }
    return false
  }

  if (!dfs(startIndex, startEntry, 0)) return null
  return buildRouteFromSteps(instances, steps)
}

/**
 * 有界 T 回退：状态为“从哪个端口进入哪件模块”，边是模块内部轨迹 + 端口配对。
 * 代价 = 经过的 tap-* 变体段数（through/普通变体为 0）；0-1 BFS 取最少 T 段数，同代价保留先发现路线。
 * 扩展次数与单条前驱链长度都有上限，超限按无路线处理（fail closed，不阻塞编辑器）。
 */
function routeByTapFallback(instances, startKey) {
  const { entries, links } = buildPortIndex(instances)
  const byKey = new Map(entries.map((e) => [e.key, e]))
  const start = byKey.get(startKey)
  if (!start) return null
  const MAX_DEPTH = 256
  const dist = new Map([[startKey, 0]])
  const hops = new Map([[startKey, 0]])
  const prev = new Map()
  const queue = [{ key: startKey, cost: 0 }]
  let expansions = 0
  let bestCost = Infinity
  let bestPrev = null
  while (queue.length) {
    const item = queue.shift()
    if (item.cost !== dist.get(item.key)) continue
    if (item.cost >= bestCost) continue
    if (++expansions > TAP_ROUTE_MAX_STATES) break
    const state = byKey.get(item.key)
    if (!state) continue
    const instance = state.instance
    const def = getModule(instance.moduleId)
    if (!def) continue
    for (const transition of tapTransitionsFrom(instance, state.portId)) {
      const exitKey = `${instance.id}:${transition.exitPortId}`
      const linked = links.get(exitKey)
      if (!linked) continue
      const next = byKey.get(linked)
      if (!next) continue
      const edgeCost = transition.variantId.startsWith('tap-') ? 1 : 0
      const newCost = item.cost + edgeCost
      const newHops = (hops.get(item.key) || 0) + 1
      if (next.key === startKey) {
        if (newCost < bestCost && newHops <= MAX_DEPTH) {
          bestCost = newCost
          bestPrev = { from: item.key, instanceIndex: state.instanceIndex, entryPortId: state.portId, transition }
        }
        continue
      }
      if (newCost >= bestCost || newHops > MAX_DEPTH) continue
      if (newCost < (dist.get(next.key) ?? Infinity)) {
        dist.set(next.key, newCost)
        hops.set(next.key, newHops)
        prev.set(next.key, { from: item.key, instanceIndex: state.instanceIndex, entryPortId: state.portId, transition })
        const queued = { key: next.key, cost: newCost }
        if (edgeCost === 0) queue.unshift(queued)
        else queue.push(queued)
      }
    }
  }
  if (!bestPrev) return null
  const steps = [bestPrev]
  let cursor = bestPrev.from
  while (cursor !== startKey) {
    const record = prev.get(cursor)
    if (!record) return null
    steps.push(record)
    cursor = record.from
  }
  steps.reverse()
  return buildRouteFromSteps(instances, steps)
}

function buildRouteFromSteps(instances, steps) {
  const route = {
    segments: [],
    jumps: [],
    marks: {},
    stationMarks: [],
    steps: [],
    length: 0
  }

  function addLine(a, b) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    const len = Math.hypot(dx, dy, dz)
    if (len < 1e-6) return
    route.segments.push({
      kind: 'line', x0: a.x, y0: a.y, z0: a.z, dx: dx / len, dy: dy / len, dz: dz / len, len, s0: route.length
    })
    route.length += len
  }

  function addJump(a, b, jumpMeta, instanceIndex) {
    const jump = {
      s: route.length,
      x: a.x,
      y: a.y,
      z: a.z,
      to: { x: b.x, z: b.z, ...(b.y ? { y: b.y } : {}) },
      bridge: jumpMeta.bridge || null,
      instanceIndex
    }
    route.jumps.push(jump)
    route.segments.push({
      kind: 'jump', s0: route.length, len: 0, x0: a.x, z0: a.z, dx: 0, dz: 0, jump
    })
  }

  for (const step of steps) {
    const instance = instances[step.instanceIndex]
    const points = step.transition.points
    const jumpIdx = new Set(step.transition.jumps.map((j) => j.index))
    const startS = route.length
    for (let i = 0; i < points.length - 1; i++) {
      const a = localToWorld(instance, points[i])
      const b = localToWorld(instance, points[i + 1])
      const jumpMeta = jumpIdx.has(i) ? step.transition.jumps.find((j) => j.index === i) : null
      if (jumpMeta) addJump(a, b, jumpMeta, step.instanceIndex)
      else addLine(a, b)
    }
    route.steps.push({
      instanceIndex: step.instanceIndex,
      instanceId: instance.id,
      variantId: step.transition.variantId,
      startS,
      endS: route.length
    })
  }

  // 工位标记：按实例的工位世界坐标找环线上最近点。
  for (let i = 0; i < instances.length; i++) {
    const world = stationWorld(instances[i])
    if (!world) continue
    const near = nearestS(route, world.world)
    // 环线不经过该工位（例如另一条支线）时不生成标记，避免取/卸货判断落到错误位置。
    if (near.dist > 30) continue
    const s = near.s
    route.marks[world.key] = { s, ...world.world }
    route.stationMarks.push({ key: world.key, s, ...world.world })
  }
  route.stationMarks.sort((a, b) => a.s - b.s)
  return route.length > 1 ? route : null
}

function nearestS(route, world) {
  let best = 0
  let bestD = Infinity
  for (const seg of route.segments) {
    if (seg.kind === 'jump') continue
    const x = world.x - seg.x0, y = world.y - seg.y0, z = world.z - seg.z0
    const offset = Math.max(0, Math.min(seg.len, x * seg.dx + y * seg.dy + z * seg.dz))
    const d = (x - offset * seg.dx) ** 2 + (y - offset * seg.dy) ** 2 + (z - offset * seg.dz) ** 2
    if (d < bestD) {
      bestD = d
      best = seg.s0 + offset
    }
  }
  return { s: best, dist: Math.sqrt(bestD) }
}

/** 沿闭环路径采样（jump 段长度为零，自动跳过）。 */
export function sampleMapRoute(route, s) {
  const total = route?.length || 0
  if (!route || total <= 0) return { x: 0, y: 0, z: 0, dx: 1, dy: 0, dz: 0 }
  let u = s % total
  if (u < 0) u += total
  let seg = null
  for (const candidate of route.segments) {
    if (candidate.kind === 'jump') continue
    if (candidate.s0 <= u + 1e-9) seg = candidate
    else break
  }
  if (!seg) {
    seg = route.segments.find((candidate) => candidate.kind !== 'jump')
  }
  if (!seg) return { x: 0, y: 0, z: 0, dx: 1, dy: 0, dz: 0 }
  const d = u - seg.s0
  return {
    x: seg.x0 + seg.dx * d,
    y: (seg.y0 || 0) + (seg.dy || 0) * d,
    z: seg.z0 + seg.dz * d,
    dx: seg.dx,
    dy: seg.dy || 0,
    dz: seg.dz
  }
}

/** 前后轮位置共同决定车身姿态。靠近横移跳点时，不能用跳点另一侧的轨道来计算朝向。 */
export function sampleMapVehicle(route, s, halfWheelbase) {
  const nearTransfer = route.jumps.some(jump => {
    const d = Math.abs((s - jump.s) % route.length)
    return Math.min(d, route.length - d) <= halfWheelbase
  })
  if (nearTransfer) {
    const p = sampleMapRoute(route, s)
    const heading = Math.atan2(p.dx, p.dz)
    return { ...p, heading, pitch: Math.atan2(p.dy, Math.hypot(p.dx, p.dz)), frontHeading: heading, rearHeading: heading }
  }
  const front = sampleMapRoute(route, s + halfWheelbase)
  const rear = sampleMapRoute(route, s - halfWheelbase)
  const dx = front.x - rear.x, dz = front.z - rear.z
  return {
    x: (front.x + rear.x) / 2, y: (front.y + rear.y) / 2, z: (front.z + rear.z) / 2,
    heading: Math.atan2(dx, dz), pitch: Math.atan2(front.y - rear.y, Math.hypot(dx, dz)),
    frontHeading: Math.atan2(front.dx, front.dz), rearHeading: Math.atan2(rear.dx, rear.dz)
  }
}

/** 从 sFrom 前进到 sTo 途中是否跨过 jump；返回 jump 或 null。 */
export function nextRouteJump(route, sFrom, sTo) {
  if (!route?.jumps?.length) return null
  const total = route.length
  const from = ((sFrom % total) + total) % total
  const to = ((sTo % total) + total) % total
  for (const jump of route.jumps) {
    if (from <= to) {
      if (jump.s > from + 1e-9 && jump.s <= to + 1e-9) return jump
    } else if (jump.s > from + 1e-9 || jump.s <= to + 1e-9) {
      return jump
    }
  }
  return null
}

/** 当前 s 之前最近经过的工位（用于取货/卸货判断）。 */
export function lastStation(route, s) {
  if (!route?.stationMarks?.length) return null
  const total = route.length
  const u = ((s % total) + total) % total
  let best = null
  let bestD = Infinity
  for (const mark of route.stationMarks) {
    const d = ((u - mark.s) % total + total) % total
    if (d < bestD) {
      bestD = d
      best = mark
    }
  }
  return best
}

// ---------- 地图序列化 ----------

/**
 * 轨道点位预留：只描述地图上的逻辑位置，不驱动真实设备。
 * offset 沿指定实体轨从起点量取（mm），弯轨按注册中心线折线弧长。横移动作不参与安装里程。
 * 各类数组均可为空，旧地图没有 markers 字段时保持完全兼容。
 */
export const MAP_MARKER_KINDS = Object.freeze(Object.keys(FRICTION_PLATE.mounts))

export function mapMarkerPaths(instance) {
  const def = getModule(instance?.moduleId, instance?.plateId)
  if (!def) return []
  const params = resolveParams(def, instance.params)
  return physicalRailPaths(def, params).map((path) => {
    const lengthMm = pathSegments(path).length
    return { id: path.id, from: path.from, to: path.to, lengthMm: round6(lengthMm), label: path.label || `${path.from} → ${path.to}` }
  }).filter((path) => Number.isFinite(path.lengthMm) && path.lengthMm > 0)
}

export function findMarkerPath(instance, paths, pathId, offset) {
  const def = getModule(instance?.moduleId, instance?.plateId)
  const id = def?.legacyRailPath?.(pathId, offset, paths[0]?.lengthMm) ?? pathId
  return paths.find(path => path.id === id)
}

// 小车先按归属线路定位。不同轨段只在同一条线上共用 RFID 编号，其余附件沿用各自的校验范围。
export function lineRfidError(items) {
  const lines = new Map()
  for (const item of items) {
    if (!Array.isArray(item.markers?.rfid)) continue
    const line = lineOf(item)
    if (!lines.has(line)) lines.set(line, new Map())
    const tags = lines.get(line)
    for (const marker of item.markers.rfid) {
      const id = typeof marker?.id === 'string' && marker.id.trim()
      if (!id) continue // 由单件点位校验报告缺失或非法的编号。
      if (tags.has(id)) return '线路 ' + line + ' 的 RFID 编号「' + id + '」重复（' + tags.get(id) + '、' + item.id + '）'
      tags.set(id, item.id)
    }
  }
  return ''
}

/** 编辑和导入共用的严格校验；失败时不返回部分点位，避免静默丢数据。 */
export function validateMapMarkers(instance, rawMarkers = instance?.markers, lineItems) {
  if (rawMarkers === undefined || rawMarkers === null) return { markers: null, error: null }
  if (typeof rawMarkers !== 'object' || Array.isArray(rawMarkers)) return { markers: null, error: 'markers 必须是对象' }
  const unknown = Object.keys(rawMarkers).find((key) => !MAP_MARKER_KINDS.includes(key))
  if (unknown) return { markers: null, error: `markers 不支持类型 ${unknown}` }
  const paths = mapMarkerPaths(instance)
  const plate = getModule(instance?.moduleId, instance?.plateId)?.railPlate
  const markers = Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, []]))
  const seen = new Set()
  for (const kind of MAP_MARKER_KINDS) {
    const rawList = rawMarkers[kind] === undefined ? [] : rawMarkers[kind]
    if (!Array.isArray(rawList)) return { markers: null, error: `markers.${kind} 必须是数组` }
    for (let index = 0; index < rawList.length; index++) {
      const raw = rawList[index]
      const prefix = `markers.${kind} 第 ${index + 1} 项`
      const fail = (message) => ({ markers: null, error: `${prefix}：${message}` })
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('必须是对象')
      const id = typeof raw.id === 'string' ? raw.id.trim() : ''
      if (!id) return fail('id 不能为空')
      if (seen.has(id)) return fail(`id ${id} 重复（同一模块的点位编号需唯一）`)
      seen.add(id)
      const pathId = raw.pathId === undefined && paths.length === 1 ? paths[0].id : raw.pathId
      const path = findMarkerPath(instance, paths, pathId, raw.offset)
      if (!path) return fail(paths.length ? 'pathId 必须为当前模块的一条有效中心线路径' : '当前模块没有可标记的中心线路径')
      if (raw.offset === null || raw.offset === undefined || raw.offset === '' || typeof raw.offset === 'boolean' || !Number.isFinite(Number(raw.offset))) return fail('offset 必须是有限数（沿轨里程 mm）')
      const offset = round6(Number(raw.offset))
      const mount = plate.mounts[kind]
      if (!mount) return fail(`${plate.name} 不支持该附件`)
      const { min, max } = plate.range(path.lengthMm, kind)
      if (offset < min || offset > max + 1e-6) return fail(`沿轨里程 ${offset} mm 超出路径 ${path.id} 的 ${min}–${max} mm 范围`)
      if (raw.label !== undefined && typeof raw.label !== 'string') return fail('label 必须是文本')
      const anchor = raw.anchor
      if (anchor !== undefined && anchor !== mount.anchor && anchor !== mount.legacyAnchor) return fail(`anchor 必须为 ${mount.anchor}`)
      if (raw.side !== undefined && (!mount.sided || !['left', 'right'].includes(raw.side))) return fail(plate === PIN_RACK_PLATE ? 'side 必须为 left 或 right' : 'side 仅适用于 RFID、二维码和传感器，且必须为 left 或 right')
      markers[kind].push({ id, pathId: path.id, offset, label: (raw.label || '').trim(), ...(anchor ? { anchor } : {}), ...(raw.side ? { side: raw.side } : {}) })
    }
  }
  if (plate === PIN_RACK_PLATE) {
    const rows = MAP_MARKER_KINDS.flatMap(kind => markers[kind].map(marker => ({ kind, side: 'left', ...marker })))
    const error = rackMarkerError(rows, paths[0]?.lengthMm ?? 0)
    if (error) return { markers: null, error }
  }
  if (lineItems && markers.rfid.length) {
    const error = lineRfidError([...lineItems.filter(m => m.id !== instance.id), { ...instance, markers }])
    if (error) return { markers: null, error }
  }
  return { markers: hasMapMarkers(markers) ? markers : null, error: null }
}

export function normalizeMapMarkers(instance) {
  const check = validateMapMarkers(instance)
  if (check.error) throw new TypeError(check.error)
  return check.markers || Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, []]))
}

function hasMapMarkers(markers) {
  return MAP_MARKER_KINDS.some((kind) => Array.isArray(markers?.[kind]) && markers[kind].length > 0)
}

// 旧地图缺省坡度时保持原字段，显式的 0° 也按原值往返。
function mapParams(def, raw) {
  const params = resolveParams(def, raw)
  if (def.id === 'straight' && raw?.slopeDeg === undefined) delete params.slopeDeg
  return params
}

function vehicleLinkFields(links, lines) {
  if (links === undefined) return {}
  if (!lines) throw Error('轨道与车型关联需要线路配置')
  return { vehicleLinks: normalizeVehicleLinks(links) }
}

export function serializeMap(instances, { signs, lines, vehicleLinks, ...extra } = {}) {
  if (lines !== undefined) {
    lines = normalizeLines(lines)
    instances = bindLineModules(instances, lines)
  } else if (instances.some(item => item.lineId || item.plateId)) {
    throw new Error('请连同线路配置一起保存地图')
  }
  const duplicate = lineRfidError(instances)
  if (duplicate) throw new Error(duplicate)
  return {
    version: lines ? 2 : 1,
    ...(lines ? { lines } : {}),
    ...vehicleLinkFields(vehicleLinks, lines),
    units: 'mm',
    world: { axes: '+X east, +Z south, +Y up' },
    ...extra,
    ...mapSignFields(signs, instances, vehicleIds(lines), lines),
    modules: instances.map((instance) => {
      const taps = normalizeTaps(instance)
      const markers = normalizeMapMarkers(instance)
      return {
        id: instance.id,
        ...(lines ? { lineId: instance.lineId } : {}),
        moduleId: instance.moduleId,
        name: instance.name || getModule(instance.moduleId, instance.plateId)?.name || instance.moduleId,
        params: mapParams(getModule(instance.moduleId, instance.plateId), instance.params),
        // 六位小数毫米 + 十位小数弧度：避免旧版 rot 四位舍入让原本共线的端口在重导入后失配。
        // 连接判据 JOIN_TOLERANCE / DIR_TOLERANCE 不因此改变；这里只是尽量保真地保存坐标。
        x: round6(instance.x),
        y: round6(instance.y || 0),
        z: round6(instance.z),
        rot: round10(instance.rot || 0),
        station: instance.station ? { key: instance.station.key, offset: round6(instance.station.offset || 0) } : null,
        // 可选 T 接驳点；旧图/无 T 直轨完全不写该字段，输出与旧版逐字段一致（version 仍为 1）。
        ...(taps.length ? { taps: taps.map((tap) => ({ portId: tap.portId, z: tapCleanZero(round6(tap.z)), side: tap.side })) } : {}),
        ...(hasMapMarkers(markers) ? { markers } : {})
      }
    })
  }
}

function round6(v) {
  // 浮点旋转可在原点产生极小的负坐标。与 JSON 对零的表示保持一致。
  const n = Math.round(Number(v) * 1e6) / 1e6
  return n === 0 ? 0 : n
}

function round10(v) {
  const n = Math.round(Number(v) * 1e10) / 1e10
  return n === 0 ? 0 : n
}

/**
 * 严格读取可选 taps（JSON 或内存快照，不信任输入形状），成功返回规范化数组或 { error }。
 * 约束：仅直轨；portId=tap-N 且唯一；z 有限；side=±1；轨长≥200、边净距≥100、T 间距≥200、距工位中心≥100。
 */
function parseTapsForMap(def, params, rawTaps, station, partIndex) {
  if (rawTaps === undefined || rawTaps === null) return { taps: [] }
  const prefix = `第 ${partIndex + 1} 件`
  if (def.id !== 'straight') return { error: `${prefix}只有直轨可带接驳点 taps（模块 ${def.id} 不允许）` }
  if (!Array.isArray(rawTaps)) return { error: `${prefix} taps 必须是数组` }
  const length = Number(resolveParams(def, params).length)
  const half = length / 2
  const taps = []
  const seen = new Set()
  for (let j = 0; j < rawTaps.length; j++) {
    const raw = rawTaps[j]
    const itemPrefix = `${prefix} taps 第 ${j + 1} 项`
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `${itemPrefix}：必须是对象` }
    const portId = typeof raw.portId === 'string' ? raw.portId : ''
    if (!/^tap-\d+$/.test(portId)) return { error: `${itemPrefix}：portId 必须形如 tap-N（N 为整数）` }
    if (seen.has(portId)) return { error: `${itemPrefix}：portId ${portId} 重复` }
    seen.add(portId)
    if (typeof raw.side !== 'number' || (raw.side !== 1 && raw.side !== -1)) return { error: `${itemPrefix}：side 只能是 1（局部 +X）或 -1（局部 -X）` }
    if (raw.z === null || raw.z === undefined || raw.z === '' || typeof raw.z === 'boolean' || !Number.isFinite(Number(raw.z))) return { error: `${itemPrefix}：z 必须是有限数（局部 +Z 毫米）` }
    const z = tapCleanZero(round6(Number(raw.z)))
    if (length < 2 * TAP_EDGE_CLEARANCE_MM - 1e-9) return { error: `${itemPrefix}：主轨仅 ${fmt(length)} mm，短于开 T 最小长度 ${fmt(2 * TAP_EDGE_CLEARANCE_MM)} mm` }
    if (z < -half + TAP_EDGE_CLEARANCE_MM - 1e-6 || z > half - TAP_EDGE_CLEARANCE_MM + 1e-6) {
      return { error: `${itemPrefix}：z=${fmt(z)} mm 超出允许中段范围 [${fmt(-half + TAP_EDGE_CLEARANCE_MM)}, ${fmt(half - TAP_EDGE_CLEARANCE_MM)}] mm（距两端各留 ${TAP_EDGE_CLEARANCE_MM} mm，不能落在端口上）` }
    }
    for (const other of taps) {
      if (Math.abs(other.z - z) < TAP_MIN_SPACING_MM - 1e-6) return { error: `${itemPrefix}：与 ${other.portId} 间距 ${fmt(Math.abs(other.z - z))} mm 小于最小间距 ${TAP_MIN_SPACING_MM} mm` }
    }
    if (station) {
      const dz = Math.abs(z - (Number(station.offset) || 0))
      if (dz < TAP_STATION_CLEARANCE_MM - 1e-6) return { error: `${itemPrefix}：距工位「${station.key}」中心仅 ${fmt(dz)} mm，小于净距 ${TAP_STATION_CLEARANCE_MM} mm` }
    }
    taps.push({ portId, z, side: raw.side })
  }
  return { taps }
}

/** 解析导入 JSON，返回 { instances, error }。 */
export function parseMap(data) {
  let payload = data
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch {
      return { instances: null, error: 'JSON 解析失败' }
    }
  }
  if (!payload || !Array.isArray(payload.modules)) {
    return { instances: null, error: '缺少 modules 数组' }
  }
  const instances = []
  if (payload.version !== undefined && ![1, 2].includes(payload.version)) return { instances: null, error: '不支持的地图版本' }
  let lines, modules = payload.modules
  try {
    if (payload.lines !== undefined || payload.version === 2) {
      lines = normalizeLines(payload.lines)
      modules = bindLineModules(modules, lines)
    } else if (modules.some(item => item?.lineId !== undefined || item?.plateId !== undefined)) {
      throw new Error('缺少线路配置 lines')
    }
  } catch (err) { return { instances: null, error: err.message } }
  for (let i = 0; i < modules.length; i++) {
    const raw = modules[i]
    const def = getModule(raw?.moduleId, raw?.plateId)
    if (!def) return { instances: null, error: `第 ${i + 1} 件模块类型未知：${raw?.moduleId ?? '空'}` }
    if (def.kind === 'lift') {
      try {
        normalizeLiftConfig({ length: raw.params?.length, travel: raw.params?.travel })
      } catch (err) {
        return { instances: null, error: `第 ${i + 1} 件提升切轨参数无效：${err.message}` }
      }
    }
    if (def.kind === 'dualTransfer') {
      try {
        dualTransferDimensions(raw.params)
      } catch (err) {
        return { instances: null, error: `第 ${i + 1} 件双轨平移切轨参数无效：${err.message}` }
      }
    }
    // 旧图允许省略高度、转角和工位偏移。显式的空值、布尔值等不能由 Number 静默转成 0。
    const coordinates = { x: raw.x, z: raw.z }
    for (const key of ['y', 'rot']) if (Object.hasOwn(raw, key)) coordinates[key] = raw[key]
    if (raw.station && Object.hasOwn(raw.station, 'offset')) coordinates['station.offset'] = raw.station.offset
    for (const [key, value] of Object.entries(coordinates)) {
      const numeric = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')
      if (!numeric || !Number.isFinite(Number(value))) {
        const shown = String(JSON.stringify(value) ?? '缺省').slice(0, 64)
        return { instances: null, error: `第 ${i + 1} 件（${raw.id || 'm' + (i + 1)}）的 ${key} 必须为有限数，收到 ${shown}` }
      }
    }
    const station = raw.station && ['P', 'A', 'B'].includes(raw.station.key)
      ? { key: raw.station.key, offset: Number(raw.station.offset ?? 0) }
      : null
    if (def.params.slopeDeg && raw.params?.slopeDeg !== undefined) {
      const slope = raw.params.slopeDeg
      const { min, max } = def.params.slopeDeg
      if (!Number.isFinite(slope) || slope < min || slope > max) {
        return { instances: null, error: `第 ${i + 1} 件直轨坡度须为 ${min}° 至 ${max}° 之间的数值` }
      }
    }
    const resolvedParams = mapParams(def, raw.params)
    const tapsCheck = parseTapsForMap(def, resolvedParams, raw.taps, station, i)
    if (tapsCheck.error) return { instances: null, error: tapsCheck.error }
    const markersCheck = validateMapMarkers({ ...lineFields(raw), moduleId: raw.moduleId, params: resolvedParams }, raw.markers)
    if (markersCheck.error) return { instances: null, error: `第 ${i + 1} 件 ${markersCheck.error}` }
    const parsed = {
      ...lineFields(raw),
      id: String(raw.id || `m${i + 1}`),
      moduleId: raw.moduleId,
      name: raw.name || def.name,
      params: resolvedParams,
      x: Number(raw.x),
      y: Number(raw.y ?? 0),
      z: Number(raw.z),
      rot: Number(raw.rot ?? 0),
      station
    }
    if (tapsCheck.taps.length) parsed.taps = tapsCheck.taps
    if (markersCheck.markers) parsed.markers = markersCheck.markers
    instances.push(parsed)
  }
  // 空图是合法的编辑起点（可从画布放置首件）；旧版非空地图的校验与读写保持不变。
  try {
    const duplicate = lineRfidError(instances)
    if (duplicate) throw new Error(duplicate)
    return { instances, ...(lines ? { lines } : {}), ...vehicleLinkFields(payload.vehicleLinks, lines),
      ...mapSignFields(payload.signs, instances, vehicleIds(lines), lines), error: null }
  } catch (err) {
    return { instances: null, error: err.message }
  }
}

export function nextInstanceId(instances) {
  let max = 0
  for (const instance of instances) {
    const n = Number(String(instance.id).replace(/^m/, ''))
    if (Number.isFinite(n) && n > max) max = n
  }
  return `m${max + 1}`
}

export { TAU }
