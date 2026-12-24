import { createMounts, SINGLE_BOARD } from './vehicleMounts.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM, RAIL_PROFILE, runwayY } from './railProfile.js'
import { PAYLOAD_MOUNT_Y } from './payloadRegistry.js'
import { createMarkMount } from './bodyMarkMount.js'

// 窄型单车头 RGV 独立原型。
// 以原双车头车模为几何参照重新搭建：只保留一套居中主头、左右各一只承载轮，
// 不引用、不修改 rgvVehicle.js，也不把原车缩放或隐藏副头来冒充新模型。
// 尺寸统一用 mm 写在 RGV_SINGLE_HEAD_DIMENSIONS；进入 three.js 场景时乘 MM。

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

/**
 * 单车头可调尺寸表（mm；角度/段数除外）。
 * 默认值的依据：
 * - 单头沿 Z 长度取原车 460.8 mm 的一半 230.4 mm；侧盖/端框沿用原主头一组外形。
 * - 顶板由原 216 mm 收至 180 mm；侧罩外表面由原 208.62 mm 收至 164 mm。
 * - 原轨截面、原轮半径/轮宽/轮心横距不改；轮叉、轴承座与底架重新收紧。
 * - 顶板顶面保持原 PAYLOAD_MOUNT_Y（143.1 mm），保持既有载荷注册表挂载高度。
 */
export const RGV_SINGLE_HEAD_DIMENSIONS = deepFreeze({
  plate: {
    ...SINGLE_BOARD,
    thicknessMm: 13.5,
    radiusMm: 5.4,
    topYMm: PAYLOAD_MOUNT_Y / MM
  },
  cover: {
    outerHalfWidthMm: 82.0,
    thicknessMm: 8.0,
    heightMm: 113.76,
    lengthMm: 155.16,
    radiusMm: 5.4,
    centerYMm: 70.2
  },
  rim: {
    heightMm: 118.8,
    lengthMm: 160.2,
    radiusMm: 8.1,
    centerYMm: 70.2
  },
  chassis: {
    thicknessMm: 8.1,
    radiusMm: 2.16,
    lengthMm: 162.0,
    topGapMm: 0.0
  },
  carrier: {
    wheelCenterXMm: 43.2,
    wheelWidthMm: 15.12,
    forkInnerHalfWidthMm: 55.0,
    forkThicknessMm: 3.6,
    forkHeightMm: 90.0,
    forkDepthMm: 43.2,
    forkRadiusMm: 1.8,
    forkCenterYMm: 61.2,
    forkTopWidthMm: 8.0,
    forkTopThicknessMm: 5.4,
    forkTopDepthMm: 50.4,
    forkTopRadiusMm: 1.8,
    forkTopCenterYMm: 126.9,
    bearingThicknessXMm: 4.0,
    bearingRadiusMm: 11.16,
    stubAxleRadiusMm: 5.4,
    stubAxleLengthMm: 12.6,
    linkWidthMm: 8.0,
    linkHeightMm: 9.0,
    linkDepthMm: 28.8,
    linkCenterYMm: [28.8, 108.0]
  },
  fasteners: {
    insetXMm: 15.0,
    insetZMm: 18.0,
    ringRadiusMm: 4.32,
    ringHeightMm: 1.0,
    holeRadiusMm: 2.34,
    holeHeightMm: 0.6,
    holeEmbedIntoRingMm: 0.2
  },
  frame: {
    centerZMm: 85.5,
    topBarWidthMm: 162.0,
    topBarHeightMm: 9.0,
    topBarDepthMm: 9.0,
    topBarCenterYMm: 125.1,
    topBarRadiusMm: 2.52,
    postWidthMm: 19.8,
    postHeightMm: 115.2,
    postDepthMm: 9.0,
    postCenterXMm: 71.1,
    postCenterYMm: 68.4,
    postRadiusMm: 2.7,
    slotCenterXMm: 72.0,
    slotCenterYMm: [54.0, 72.0],
    slotWidthMm: 5.4,
    slotHeightMm: 12.6,
    slotDepthMm: 10.08,
    slotRadiusMm: 1.8,
    footWidthMm: 19.8,
    footHeightMm: 6.3,
    footDepthMm: 9.0,
    footCenterYMm: 8.1,
    footRadiusMm: 2.16
  },
  lamp: {
    centerYMm: 111.6,
    bezelHeightMm: 19.08,
    bezelLengthMm: 81.36,
    bezelThicknessMm: 2.16,
    bezelRadiusMm: 2.52,
    bezelOffsetFromCoverMm: 0.45,
    recessHeightMm: 14.76,
    recessLengthMm: 76.32,
    recessThicknessMm: 2.52,
    recessRadiusMm: 2.16,
    recessOffsetFromCoverMm: 1.17,
    stripHeightMm: 9.0,
    stripLengthMm: 67.68,
    stripThicknessMm: 2.16,
    stripRadiusMm: 1.08,
    stripOffsetFromCoverMm: 2.25
  },
  panel: {
    centerYMm: 34.2,
    centerZMm: 0.0
  },
  cargo: {
    palletWidthMm: 176.4,
    palletLengthMm: 223.2,
    palletHeightMm: 9.0,
    palletRadiusMm: 2.16,
    cartonWidthMm: 147.6,
    cartonLengthMm: 190.8,
    cartonHeightMm: 61.2,
    cartonRadiusMm: 5.4,
    bandWidthMm: 154.8,
    bandHeightMm: 2.16,
    bandLengthZMm: 9.0,
    bandCenterZMm: [61.2, -61.2],
    bandOffsetAboveCartonTopMm: 0.18
  }
})

// 原操作面板是独立的 1:1000 小场景；面板自身最外凸点为 local z=25.25。
const PANEL_OUTER_PROTRUSION_MM = 25.25 * 0.001 / MM

function mk(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.35, ...opts })
}

const LIGHT_THEME = Object.freeze({
  deck: 0x30343a,
  cover: 0xe8ebef,
  coverRim: 0x1b1e23,
  screen: 0x15181c,
  chassis: 0x171a1f
})
const DARK_THEME = Object.freeze({
  deck: 0x2a2e35,
  cover: 0xdfe4ea,
  coverRim: 0x12151a,
  screen: 0x0c1016,
  chassis: 0x0f1319
})

/**
 * 把集中尺寸推导成可校验的 mm 布局（同时保留 few 个 three.js 行走面数值）。
 * 测试与预览均读取同一份推导，避免报告尺寸与几何各写一套。
 */
export function computeRgvSingleHeadLayout(profile = RAIL_PROFILE, dimensions = RGV_SINGLE_HEAD_DIMENSIONS) {
  const { plate, cover, rim, chassis, carrier, fasteners, frame, lamp, panel } = dimensions

  const runway = runwayY(profile)
  const ceiling = profile.topFlangeY - profile.flangeThickness / 2
  const wheelRadiusScene = (ceiling - runway - 0.034) / 2
  const axleYScene = runway + wheelRadiusScene
  const wheelRadiusMm = wheelRadiusScene / MM
  const axleYMm = axleYScene / MM
  const railHalfWidthMm = (profile.flangeWidth / 2) / MM
  const railTopFlangeTopYMm = (profile.topFlangeY + profile.flangeThickness / 2) / MM
  const railRunwayYMm = runway / MM

  const plateHalfWidth = plate.widthMm / 2
  const plateHalfLength = plate.lengthMm / 2
  const plateBottomY = plate.topYMm - plate.thicknessMm
  const plateCenterY = (plate.topYMm + plateBottomY) / 2

  const coverInnerHalfWidth = cover.outerHalfWidthMm - cover.thicknessMm
  const coverCenterX = cover.outerHalfWidthMm - cover.thicknessMm / 2
  const coverTopY = cover.centerYMm + cover.heightMm / 2
  const coverBottomY = cover.centerYMm - cover.heightMm / 2

  const rimOuterHalfWidth = cover.outerHalfWidthMm - cover.thicknessMm / 2
  const rimTopY = rim.centerYMm + rim.heightMm / 2
  const rimBottomY = rim.centerYMm - rim.heightMm / 2

  const forkInnerHalfWidth = carrier.forkInnerHalfWidthMm
  const forkCenterX = forkInnerHalfWidth + carrier.forkThicknessMm / 2
  const forkOuterHalfWidth = forkInnerHalfWidth + carrier.forkThicknessMm
  const bearingCenterX = forkOuterHalfWidth + carrier.bearingThicknessXMm / 2
  const bearingOuterHalfWidth = bearingCenterX + carrier.bearingThicknessXMm / 2
  const forkTopCenterX = bearingCenterX
  const forkTopOuterHalfWidth = forkTopCenterX + carrier.forkTopWidthMm / 2
  const linkCenterX = bearingCenterX
  const linkOuterHalfWidth = linkCenterX + carrier.linkWidthMm / 2
  const chassisHalfWidth = Math.max(forkTopOuterHalfWidth, bearingOuterHalfWidth, linkOuterHalfWidth)
  const chassisWidthMm = chassisHalfWidth * 2
  const chassisTopY = plateBottomY - chassis.topGapMm
  const chassisBottomY = chassisTopY - chassis.thicknessMm
  const chassisCenterY = (chassisTopY + chassisBottomY) / 2
  const chassisHalfLength = chassis.lengthMm / 2

  const rimInnerHalfWidth = chassisHalfWidth
  const rimThicknessMm = rimOuterHalfWidth - rimInnerHalfWidth
  const rimCenterX = (rimOuterHalfWidth + rimInnerHalfWidth) / 2

  const wheelOuterHalfWidth = carrier.wheelCenterXMm + carrier.wheelWidthMm / 2
  const wheelBottomY = axleYMm - wheelRadiusMm
  const wheelTopY = axleYMm + wheelRadiusMm
  const stubAxleCenterX = bearingCenterX - carrier.stubAxleLengthMm / 2
  const stubAxleInnerX = stubAxleCenterX - carrier.stubAxleLengthMm / 2
  const stubAxleOuterX = stubAxleCenterX + carrier.stubAxleLengthMm / 2

  const frameInnerZ = frame.centerZMm - frame.topBarDepthMm / 2
  const frameOuterZ = frame.centerZMm + frame.topBarDepthMm / 2
  const frameTopY = frame.topBarCenterYMm + frame.topBarHeightMm / 2
  const postOuterHalfWidth = frame.postCenterXMm + frame.postWidthMm / 2
  const footBottomY = frame.footCenterYMm - frame.footHeightMm / 2
  const postBottomY = frame.postCenterYMm - frame.postHeightMm / 2
  const postTopY = frame.postCenterYMm + frame.postHeightMm / 2

  const lampOuterHalfWidth = cover.outerHalfWidthMm + lamp.stripOffsetFromCoverMm + lamp.stripThicknessMm / 2
  const panelOuterHalfWidth = cover.outerHalfWidthMm + PANEL_OUTER_PROTRUSION_MM

  const ringTopY = plate.topYMm + fasteners.ringHeightMm
  const holeCenterY = plate.topYMm + fasteners.ringHeightMm + fasteners.holeHeightMm / 2 - fasteners.holeEmbedIntoRingMm
  const holeTopY = holeCenterY + fasteners.holeHeightMm / 2
  const holeBottomY = holeCenterY - fasteners.holeHeightMm / 2

  const fastenerX = plateHalfWidth - fasteners.insetXMm
  const fastenerZ = plateHalfLength - fasteners.insetZMm
  const fastenerPositions = []
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      fastenerPositions.push({ xMm: sx * fastenerX, zMm: sz * fastenerZ })
    }
  }

  const minXMm = -plateHalfWidth
  const maxXMm = Math.max(plateHalfWidth, lampOuterHalfWidth, panelOuterHalfWidth)
  const maxAbsZ = Math.max(plateHalfLength, frameOuterZ, rim.lengthMm / 2)
  const minYMm = Math.min(footBottomY, postBottomY, wheelBottomY, rimBottomY, coverBottomY)
  const maxYMm = Math.max(plate.topYMm, holeTopY, ringTopY)

  return {
    runwayScene: runway,
    runwayYMm: railRunwayYMm,
    ceilingScene: ceiling,
    wheelRadiusScene,
    wheelRadiusMm,
    axleYScene,
    axleYMm,
    wheelBottomYMm: wheelBottomY,
    wheelTopYMm: wheelTopY,
    railHalfWidthMm,
    railTopFlangeTopYMm,
    plate: {
      widthMm: plate.widthMm,
      lengthMm: plate.lengthMm,
      thicknessMm: plate.thicknessMm,
      radiusMm: plate.radiusMm,
      topYMm: plate.topYMm,
      bottomYMm: plateBottomY,
      centerYMm: plateCenterY,
      halfWidthMm: plateHalfWidth,
      halfLengthMm: plateHalfLength
    },
    cover: {
      outerHalfWidthMm: cover.outerHalfWidthMm,
      innerHalfWidthMm: coverInnerHalfWidth,
      centerXMm: coverCenterX,
      thicknessMm: cover.thicknessMm,
      heightMm: cover.heightMm,
      lengthMm: cover.lengthMm,
      centerYMm: cover.centerYMm,
      bottomYMm: coverBottomY,
      topYMm: coverTopY
    },
    rim: {
      outerHalfWidthMm: rimOuterHalfWidth,
      innerHalfWidthMm: rimInnerHalfWidth,
      centerXMm: rimCenterX,
      thicknessMm: rimThicknessMm,
      heightMm: rim.heightMm,
      lengthMm: rim.lengthMm,
      centerYMm: rim.centerYMm,
      bottomYMm: rimBottomY,
      topYMm: rimTopY
    },
    chassis: {
      widthMm: chassisWidthMm,
      halfWidthMm: chassisHalfWidth,
      thicknessMm: chassis.thicknessMm,
      lengthMm: chassis.lengthMm,
      halfLengthMm: chassisHalfLength,
      centerYMm: chassisCenterY,
      topYMm: chassisTopY,
      bottomYMm: chassisBottomY,
      endZMm: chassisHalfLength
    },
    carrier: {
      wheelCenterXMm: carrier.wheelCenterXMm,
      wheelWidthMm: carrier.wheelWidthMm,
      wheelOuterHalfWidthMm: wheelOuterHalfWidth,
      forkInnerHalfWidthMm: forkInnerHalfWidth,
      forkCenterXMm: forkCenterX,
      forkOuterHalfWidthMm: forkOuterHalfWidth,
      bearingCenterXMm: bearingCenterX,
      bearingOuterHalfWidthMm: bearingOuterHalfWidth,
      forkTopCenterXMm: forkTopCenterX,
      forkTopOuterHalfWidthMm: forkTopOuterHalfWidth,
      linkCenterXMm: linkCenterX,
      linkOuterHalfWidthMm: linkOuterHalfWidth,
      stubAxleCenterXMm: stubAxleCenterX,
      stubAxleInnerXMm: stubAxleInnerX,
      stubAxleOuterXMm: stubAxleOuterX,
      forkToRailClearanceMm: forkInnerHalfWidth - railHalfWidthMm,
      forkToWheelClearanceMm: forkInnerHalfWidth - wheelOuterHalfWidth,
      stubAxleToHubOverlapMm: (carrier.wheelCenterXMm + 0.094 / 2 / MM) - stubAxleInnerX,
      chassisAboveTopFlangeMm: chassisBottomY - railTopFlangeTopYMm
    },
    fasteners: {
      positions: fastenerPositions,
      ringRadiusMm: fasteners.ringRadiusMm,
      ringHeightMm: fasteners.ringHeightMm,
      ringTopYMm: ringTopY,
      ringBottomYMm: plate.topYMm,
      holeRadiusMm: fasteners.holeRadiusMm,
      holeHeightMm: fasteners.holeHeightMm,
      holeCenterYMm: holeCenterY,
      holeTopYMm: holeTopY,
      holeBottomYMm: holeBottomY
    },
    frame: {
      centerZMm: frame.centerZMm,
      innerZMm: frameInnerZ,
      outerZMm: frameOuterZ,
      topBarCenterYMm: frame.topBarCenterYMm,
      topBarHeightMm: frame.topBarHeightMm,
      topBarWidthMm: frame.topBarWidthMm,
      topBarDepthMm: frame.topBarDepthMm,
      postCenterXMm: frame.postCenterXMm,
      postCenterYMm: frame.postCenterYMm,
      postWidthMm: frame.postWidthMm,
      postHeightMm: frame.postHeightMm,
      postDepthMm: frame.postDepthMm,
      postBottomYMm: postBottomY,
      postTopYMm: postTopY,
      postOuterHalfWidthMm: postOuterHalfWidth,
      footCenterYMm: frame.footCenterYMm,
      footBottomYMm: footBottomY,
      footHeightMm: frame.footHeightMm,
      topYMm: frameTopY
    },
    lamp: {
      centerYMm: lamp.centerYMm,
      outerHalfWidthMm: lampOuterHalfWidth
    },
    panel: {
      centerYMm: panel.centerYMm,
      centerZMm: panel.centerZMm,
      outerHalfWidthMm: panelOuterHalfWidth,
      protrusionMm: PANEL_OUTER_PROTRUSION_MM
    },
    envelope: {
      minXMm,
      maxXMm,
      minZMm: -maxAbsZ,
      maxZMm: maxAbsZ,
      minYMm,
      maxYMm,
      widthMm: maxXMm - minXMm,
      lengthMm: maxAbsZ * 2,
      heightMm: maxYMm - minYMm,
      plateTopYMm: plate.topYMm
    }
  }
}

function createHeadless2DContext() {
  const gradient = { addColorStop() {} }
  return {
    createLinearGradient: () => gradient,
    fillRect() {},
    fillText() {}
  }
}

function createDisplaySurface() {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return document.createElement('canvas')
  }
  return {
    width: 1024,
    height: 512,
    getContext: () => createHeadless2DContext()
  }
}

/**
 * 创建独立窄型单车头 RGV。
 * 局部 +Z 为唯一主头方向；主头居中于 z=0，+X 操作侧只有一套面板；
 * 工字轨左右两侧各一只承载轮，位于同一根横向轴线 z=0。
 *
 * @param {object} profile 原工字轨截面（默认 RAIL_PROFILE，不修改）
 * @param {object} options cargo / anisotropy / screenText / dimensions / includeFrictionDrive（齿轮版自行装配行走机构）
 */
export function createRgvSingleHeadVehicle(profile = RAIL_PROFILE, {
  cargo = true,
  anisotropy = 4,
  screenText = '—',
  dimensions = RGV_SINGLE_HEAD_DIMENSIONS,
  includeFrictionDrive = true
} = {}) {
  const d = dimensions
  const L = computeRgvSingleHeadLayout(profile, d)
  const s = (valueMm) => valueMm * MM

  const group = new THREE.Group()
  group.name = 'rgv-single-head-vehicle'
  const marks = createMarkMount(group, L.cover.outerHalfWidthMm, 0)

  const deckMat = mk(LIGHT_THEME.deck, { roughness: 0.52, metalness: 0.42 })
  const plate = new THREE.Mesh(
    new RoundedBoxGeometry(s(L.plate.widthMm), s(L.plate.thicknessMm), s(L.plate.lengthMm), 4, s(L.plate.radiusMm)),
    deckMat
  )
  plate.name = 'single-head-top-plate'
  plate.position.y = s(L.plate.centerYMm)
  plate.castShadow = plate.receiveShadow = true
  const board = new THREE.Group()
  board.name = 'deck-assembly'
  group.add(board)
  board.add(plate)

  // 载荷锚点位于新顶板上表面中心；默认高度仍等于既有 PAYLOAD_MOUNT_Y。
  const payloadMount = new THREE.Group()
  payloadMount.name = 'payload-mount'
  payloadMount.position.set(0, s(L.plate.topYMm), 0)
  board.add(payloadMount)
  const mounts = createMounts(includeFrictionDrive ? 'rgv-single-head' : 'rgv-pin-rack', () => ({ plate, node: payloadMount }), next => {
    if (cargoGroup) cargoGroup.visible = cargoRequested && !next
  })
  let cargoRequested = false

  const holeMat = mk(0x14171b, { roughness: 0.7, metalness: 0.3 })
  const metalMat = mk(0xb7bfcb, { roughness: 0.28, metalness: 0.82 })
  const fasteners = new THREE.Group()
  fasteners.name = 'single-head-fasteners'
  L.fasteners.positions.forEach((position, index) => {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(s(L.fasteners.ringRadiusMm), s(L.fasteners.ringRadiusMm), s(L.fasteners.ringHeightMm), 20),
      metalMat
    )
    ring.name = `single-head-fastener-ring-${index + 1}`
    ring.position.set(s(position.xMm), s(L.fasteners.ringBottomYMm + L.fasteners.ringHeightMm / 2), s(position.zMm))
    ring.castShadow = true
    fasteners.add(ring)

    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(s(L.fasteners.holeRadiusMm), s(L.fasteners.holeRadiusMm), s(L.fasteners.holeHeightMm), 16),
      holeMat
    )
    hole.name = `single-head-fastener-socket-${index + 1}`
    hole.position.set(s(position.xMm), s(L.fasteners.holeCenterYMm), s(position.zMm))
    fasteners.add(hole)
  })
  group.add(fasteners)

  // 顶板下方紧凑底架：上表面贴顶板底面，两端与端框内侧对接。
  const chassisMat = mk(LIGHT_THEME.chassis, { roughness: 0.6, metalness: 0.45 })
  const chassis = new THREE.Mesh(
    new RoundedBoxGeometry(s(L.chassis.widthMm), s(d.chassis.thicknessMm), s(L.chassis.lengthMm), 2, s(d.chassis.radiusMm)),
    chassisMat
  )
  chassis.name = 'single-head-chassis'
  chassis.position.y = s(L.chassis.centerYMm)
  chassis.castShadow = true
  group.add(chassis)

  const coverMat = mk(LIGHT_THEME.cover, { roughness: 0.4, metalness: 0.22 })
  const coverRimMat = mk(LIGHT_THEME.coverRim, { roughness: 0.55, metalness: 0.4 })
  const screenMat = mk(LIGHT_THEME.screen, { roughness: 0.35, metalness: 0.3 })
  const frameMat = mk(0xd5dbe3, { roughness: 0.38, metalness: 0.45 })

  const display = createDisplaySurface()
  display.width = 1024
  display.height = 512
  const screenTexture = new THREE.CanvasTexture(display)
  screenTexture.colorSpace = THREE.SRGBColorSpace
  screenTexture.anisotropy = Math.max(1, Math.min(8, anisotropy))
  const displayMaterial = new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false })

  function drawScreen(value) {
    const ctx = display.getContext('2d')
    if (ctx.createLinearGradient) {
      const glass = ctx.createLinearGradient(0, 0, 140, 512)
      glass.addColorStop(0, '#153940')
      glass.addColorStop(0.38, '#082429')
      glass.addColorStop(1, '#021216')
      ctx.fillStyle = glass
      ctx.fillRect(0, 0, 1024, 512)
      ctx.fillStyle = '#83d4c8'
      ctx.fillRect(60, 85, 226, 8)
      ctx.fillRect(738, 85, 226, 8)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 106px "Segoe UI", sans-serif'
      ctx.fillStyle = '#83d4c8'
      ctx.fillText('SPEED', 512, 90)
      ctx.fillStyle = '#78ffbe'
      ctx.font = 'bold 400px Consolas, monospace'
      ctx.fillText(String(value), 512, 340, 940)
    }
    screenTexture.needsUpdate = true
  }
  drawScreen(screenText)

  // 左右侧罩共用同一实例内的灯色材质；不同实例各建一份，互不串联。
  const stateMat = new THREE.MeshBasicMaterial({ color: 0x58616c, toneMapped: false })
  const lampStrips = []

  function buildControlPanel() {
    // 保留原车操作面板插件的精细几何；只安装到本车唯一 +X 操作侧。
    const panel = new THREE.Group()
    panel.name = 'single-head-control-panel'
    panel.scale.setScalar(0.001)
    panel.rotation.y = Math.PI / 2
    panel.position.set(s(L.cover.outerHalfWidthMm), s(L.panel.centerYMm), s(L.panel.centerZMm))
    group.add(panel)
    const seal = mk(0x090e13, { roughness: 0.78, metalness: 0.05 })
    const satin = mk(0x87939f, { roughness: 0.32, metalness: 0.76 })
    const face = mk(0x202731, { roughness: 0.56, metalness: 0.28 })

    function part(geometry, material, x, z, y = 0) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      panel.add(mesh)
      return mesh
    }
    function turned(x, material, profilePoints) {
      const points = profilePoints.map(([r, z]) => new THREE.Vector2(r, z))
      part(new THREE.LatheGeometry(points, 96), material, x, 0).rotation.x = Math.PI / 2
    }

    part(new RoundedBoxGeometry(362, 114, 8, 4, 4), seal, 0, 2)
    part(new RoundedBoxGeometry(358, 110, 12, 5, 6), satin, 0, 5)
    part(new RoundedBoxGeometry(348, 100, 9, 4, 4), face, 0, 9)
    for (const x of [-162, 162]) {
      for (const y of [-38, 38]) {
        part(new THREE.CylinderGeometry(4.5, 5.5, 2, 32), metalMat, x, 14, y).rotation.x = Math.PI / 2
        part(new THREE.CircleGeometry(2.7, 6), seal, x, 15.1, y)
      }
    }

    for (const [x, color, highlight] of [[-128, 0x00ae62, 0x80ffb6], [-60, 0xe31c2d, 0xff9691]]) {
      turned(x, seal, [[32, 13], [32, 15], [31, 17], [0, 17]])
      turned(x, metalMat, [[29.5, 16], [29.5, 19], [28, 21], [26, 21.5], [24, 21], [23, 19], [23, 17]])
      const resin = mk(color, { roughness: 0.29, metalness: 0.04, emissive: color, emissiveIntensity: 0.16 })
      turned(x, resin, [[21.5, 16], [21.5, 21], [21, 23], [20, 24], [18, 24.6], [14, 24.2], [8, 23.7], [0, 23.5]])
      part(new THREE.TorusGeometry(15.8, 0.85, 10, 96), mk(highlight, { metalness: 0.1 }), x, 24.4)
    }

    part(new RoundedBoxGeometry(120, 76, 10, 5, 5), seal, 39, 16)
    part(new RoundedBoxGeometry(115, 71, 8, 4, 4), satin, 39, 18)
    part(new RoundedBoxGeometry(110, 66, 7, 4, 3), screenMat, 39, 20)
    part(new THREE.PlaneGeometry(100, 50), displayMaterial, 39, 23.7)

    // Mini-USB Type-B 母座，保持原插件的外形与朝向。
    const usb = new THREE.Group()
    usb.position.set(134, 0, 0)
    usb.rotation.z = -Math.PI / 2
    panel.add(usb)
    function usbPart(geometry, material, x, z, y = 0) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      usb.add(mesh)
      return mesh
    }
    usbPart(new RoundedBoxGeometry(54, 34, 4, 4, 2), seal, 0, 14)
    const outline = (inset) => [
      [-17 + inset, 12 - inset], [17 - inset, 12 - inset],
      [17 - inset, 6 - inset / 2], [23 - inset, -inset / 2],
      [23 - inset, -12 + inset], [-23 + inset, -12 + inset],
      [-23 + inset, -inset / 2], [-17 + inset, 6 - inset / 2]
    ].map(([x, y]) => new THREE.Vector2(x, y))
    const shell = new THREE.Shape(outline(0))
    shell.holes.push(new THREE.Path(outline(2.2).reverse()))
    usbPart(new THREE.ExtrudeGeometry(shell, {
      depth: 6, bevelThickness: 0.55, bevelSize: 0.45, bevelSegments: 3
    }), satin, 0, 16)
    usbPart(new RoundedBoxGeometry(29, 5, 5, 3, 0.8), face, 0, 18, 2)
    const contact = mk(0xe5b65f, { metalness: 0.65, roughness: 0.34 })
    for (let pin = -2; pin <= 2; pin++) {
      usbPart(new RoundedBoxGeometry(2.3, 2, 4, 2, 0.3), contact, pin * 5, 18.6, -1)
    }
  }

  // 单主头居中：左右各一片侧罩、一片深色边框、一条嵌在罩内的状态灯。
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? 'right' : 'left'

    const rim = new THREE.Mesh(
      new RoundedBoxGeometry(s(L.rim.thicknessMm), s(L.rim.heightMm), s(L.rim.lengthMm), 4, s(d.rim.radiusMm)),
      coverRimMat
    )
    rim.name = `single-head-rim-${side}`
    rim.position.set(sx * s(L.rim.centerXMm), s(L.rim.centerYMm), 0)
    rim.castShadow = true
    group.add(rim)

    const cover = new THREE.Mesh(
      new RoundedBoxGeometry(s(L.cover.thicknessMm), s(L.cover.heightMm), s(L.cover.lengthMm), 4, s(d.cover.radiusMm)),
      coverMat
    )
    cover.name = `single-head-cover-${side}`
    cover.position.set(sx * s(L.cover.centerXMm), s(L.cover.centerYMm), 0)
    cover.castShadow = true
    group.add(cover)

    const lamp = new THREE.Group()
    lamp.name = `single-head-lamp-${side}`
    group.add(lamp)
    const lampX = s(L.cover.outerHalfWidthMm)
    const bezel = new THREE.Mesh(
      new RoundedBoxGeometry(s(d.lamp.bezelThicknessMm), s(d.lamp.bezelHeightMm), s(d.lamp.bezelLengthMm), 2, s(d.lamp.bezelRadiusMm)),
      metalMat
    )
    bezel.name = `single-head-lamp-bezel-${side}`
    bezel.position.set(sx * (lampX + s(d.lamp.bezelOffsetFromCoverMm)), s(L.lamp.centerYMm), 0)
    lamp.add(bezel)

    const recess = new THREE.Mesh(
      new RoundedBoxGeometry(s(d.lamp.recessThicknessMm), s(d.lamp.recessHeightMm), s(d.lamp.recessLengthMm), 2, s(d.lamp.recessRadiusMm)),
      screenMat
    )
    recess.name = `single-head-lamp-recess-${side}`
    recess.position.set(sx * (lampX + s(d.lamp.recessOffsetFromCoverMm)), s(L.lamp.centerYMm), 0)
    lamp.add(recess)

    const strip = new THREE.Mesh(
      new RoundedBoxGeometry(s(d.lamp.stripThicknessMm), s(d.lamp.stripHeightMm), s(d.lamp.stripLengthMm), 4, s(d.lamp.stripRadiusMm)),
      stateMat
    )
    strip.name = `single-head-lamp-strip-${side}`
    strip.position.set(sx * (lampX + s(d.lamp.stripOffsetFromCoverMm)), s(L.lamp.centerYMm), 0)
    lamp.add(strip)
    lampStrips.push(strip)

    if (sx > 0) buildControlPanel()
  }

  // 单头两端的白色门形收口框：不是第二车头；每端均由顶梁、左右立柱、减重槽、底脚构成。
  for (const sz of [-1, 1]) {
    const endName = sz > 0 ? 'plusZ' : 'minusZ'
    const endFrame = new THREE.Group()
    endFrame.name = `single-head-frame-${endName}`
    group.add(endFrame)
    const fz = sz * s(L.frame.centerZMm)

    const topBar = new THREE.Mesh(
      new RoundedBoxGeometry(s(L.frame.topBarWidthMm), s(L.frame.topBarHeightMm), s(L.frame.topBarDepthMm), 3, s(d.frame.topBarRadiusMm)),
      frameMat
    )
    topBar.name = `single-head-frame-top-bar-${endName}`
    topBar.position.set(0, s(L.frame.topBarCenterYMm), fz)
    topBar.castShadow = true
    endFrame.add(topBar)

    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(
        new RoundedBoxGeometry(s(L.frame.postWidthMm), s(L.frame.postHeightMm), s(L.frame.postDepthMm), 3, s(d.frame.postRadiusMm)),
        frameMat
      )
      post.name = `single-head-frame-post-${endName}-${sx > 0 ? 'right' : 'left'}`
      post.position.set(sx * s(L.frame.postCenterXMm), s(L.frame.postCenterYMm), fz)
      post.castShadow = true
      endFrame.add(post)

      d.frame.slotCenterYMm.forEach((slotY, slotIndex) => {
        const slot = new THREE.Mesh(
          new RoundedBoxGeometry(s(d.frame.slotWidthMm), s(d.frame.slotHeightMm), s(d.frame.slotDepthMm), 2, s(d.frame.slotRadiusMm)),
          coverRimMat
        )
        slot.name = `single-head-frame-slot-${endName}-${sx > 0 ? 'right' : 'left'}-${slotIndex + 1}`
        slot.position.set(sx * s(d.frame.slotCenterXMm), s(slotY), fz)
        endFrame.add(slot)
      })

      const foot = new THREE.Mesh(
        new RoundedBoxGeometry(s(d.frame.footWidthMm), s(d.frame.footHeightMm), s(d.frame.footDepthMm), 2, s(d.frame.footRadiusMm)),
        coverRimMat
      )
      foot.name = `single-head-frame-foot-${endName}-${sx > 0 ? 'right' : 'left'}`
      foot.position.set(sx * s(L.frame.postCenterXMm), s(L.frame.footCenterYMm), fz)
      endFrame.add(foot)
    }
  }

  // 轮系：原规格滚轮、左右各一只，共轴于 z=0。没有后轮组，不虚构第二轴距。
  const radius = L.wheelRadiusScene
  const axleY = L.axleYScene
  const wheels = []
  if (includeFrictionDrive) {
    const drumMat = mk(0x929da9, { roughness: 0.46, metalness: 0.45 })
    const drumEdgeMat = mk(0x9ba6b4, { roughness: 0.35, metalness: 0.75 })
    const axleMat = mk(0x8792a1, { roughness: 0.3, metalness: 0.85 })
    const tread = new THREE.LatheGeometry([
      [0, -0.042], [radius - 0.012, -0.042], [radius - 0.004, -0.04],
      [radius, -0.034], [radius, 0.034], [radius - 0.004, 0.04],
      [radius - 0.012, 0.042], [0, 0.042]
    ].map(([r, x]) => new THREE.Vector2(r, x)), 96)

    for (const sx of [-1, 1]) {
      const side = sx > 0 ? 'right' : 'left'
      const wheelGroup = new THREE.Group()
      wheelGroup.name = `single-head-wheel-${side}`
      wheelGroup.position.set(sx * s(L.carrier.wheelCenterXMm), axleY, 0)
      const wheel = new THREE.Mesh(tread, drumMat)
      wheel.rotation.z = Math.PI / 2
      wheel.castShadow = true
      wheelGroup.add(wheel)
      for (const tx of [-0.042, 0.042]) {
        const edgeRing = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.026, 0.004, 12, 96), drumEdgeMat)
        edgeRing.rotation.y = Math.PI / 2
        edgeRing.position.x = tx
        wheelGroup.add(edgeRing)
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.094, 30), metalMat)
      hub.rotation.z = Math.PI / 2
      wheelGroup.add(hub)
      const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 22), axleMat)
      hubCap.rotation.z = Math.PI / 2
      hubCap.position.x = sx * 0.052
      wheelGroup.add(hubCap)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.108, 6), drumEdgeMat)
        screw.rotation.z = Math.PI / 2
        screw.position.set(0, Math.sin(a) * 0.07, Math.cos(a) * 0.07)
        wheelGroup.add(screw)
      }
      group.add(wheelGroup)
      wheels.push(wheelGroup)

      const carrierGroup = new THREE.Group()
      carrierGroup.name = `single-head-wheel-carrier-${side}`
      group.add(carrierGroup)

      const fork = new THREE.Mesh(
        new RoundedBoxGeometry(s(d.carrier.forkThicknessMm), s(d.carrier.forkHeightMm), s(d.carrier.forkDepthMm), 2, s(d.carrier.forkRadiusMm)),
        chassisMat
      )
      fork.name = `single-head-fork-${side}`
      fork.position.set(sx * s(L.carrier.forkCenterXMm), s(d.carrier.forkCenterYMm), 0)
      fork.castShadow = true
      carrierGroup.add(fork)

      const forkTop = new THREE.Mesh(
        new RoundedBoxGeometry(s(d.carrier.forkTopWidthMm), s(d.carrier.forkTopThicknessMm), s(d.carrier.forkTopDepthMm), 2, s(d.carrier.forkTopRadiusMm)),
        chassisMat
      )
      forkTop.name = `single-head-fork-top-${side}`
      forkTop.position.set(sx * s(L.carrier.forkTopCenterXMm), s(d.carrier.forkTopCenterYMm), 0)
      carrierGroup.add(forkTop)

      for (const linkY of d.carrier.linkCenterYMm) {
        const link = new THREE.Mesh(
          new THREE.BoxGeometry(s(d.carrier.linkWidthMm), s(d.carrier.linkHeightMm), s(d.carrier.linkDepthMm)),
          chassisMat
        )
        link.name = `single-head-carrier-link-${side}`
        link.position.set(sx * s(L.carrier.linkCenterXMm), s(linkY), 0)
        carrierGroup.add(link)
      }

      const bearing = new THREE.Mesh(
        new THREE.CylinderGeometry(s(d.carrier.bearingRadiusMm), s(d.carrier.bearingRadiusMm), s(d.carrier.bearingThicknessXMm), 24),
        axleMat
      )
      bearing.name = `single-head-bearing-${side}`
      bearing.rotation.z = Math.PI / 2
      bearing.position.set(sx * s(L.carrier.bearingCenterXMm), axleY, 0)
      carrierGroup.add(bearing)

      const stubAxle = new THREE.Mesh(
        new THREE.CylinderGeometry(s(d.carrier.stubAxleRadiusMm), s(d.carrier.stubAxleRadiusMm), s(d.carrier.stubAxleLengthMm), 18),
        axleMat
      )
      stubAxle.name = `single-head-stub-axle-${side}`
      stubAxle.rotation.z = Math.PI / 2
      stubAxle.position.set(sx * s(L.carrier.stubAxleCenterXMm), axleY, 0)
      carrierGroup.add(stubAxle)
    }
  }

  // 内置示意货件：与既有标准托盘同足印，适配新顶板并严格落在顶板上表面。
  let cargoGroup = null
  if (cargo) {
    const c = d.cargo
    cargoGroup = new THREE.Group()
    cargoGroup.name = 'cargo'
    const palletMat = mk(0x8d6b43, { roughness: 0.8, metalness: 0.05 })
    const cartonMat = mk(0xd9a15b, { roughness: 0.72, metalness: 0.06 })
    const bandMat = mk(0x9c7a45, { roughness: 0.8, metalness: 0.05 })

    const pallet = new THREE.Mesh(
      new RoundedBoxGeometry(s(c.palletWidthMm), s(c.palletHeightMm), s(c.palletLengthMm), 2, s(c.palletRadiusMm)),
      palletMat
    )
    pallet.position.y = s(L.plate.topYMm + c.palletHeightMm / 2)
    pallet.castShadow = pallet.receiveShadow = true
    cargoGroup.add(pallet)

    const cartonBottomMm = L.plate.topYMm + c.palletHeightMm
    const cartonTopMm = cartonBottomMm + c.cartonHeightMm
    const carton = new THREE.Mesh(
      new RoundedBoxGeometry(s(c.cartonWidthMm), s(c.cartonHeightMm), s(c.cartonLengthMm), 3, s(c.cartonRadiusMm)),
      cartonMat
    )
    carton.position.y = s(cartonBottomMm + c.cartonHeightMm / 2)
    carton.castShadow = carton.receiveShadow = true
    cargoGroup.add(carton)

    for (const bandZ of c.bandCenterZMm) {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(s(c.bandWidthMm), s(c.bandHeightMm), s(c.bandLengthZMm)),
        bandMat
      )
      band.position.set(0, s(cartonTopMm + c.bandOffsetAboveCartonTopMm), s(bandZ))
      cargoGroup.add(band)
    }
    cargoGroup.visible = false
    group.add(cargoGroup)
  }

  let steerAngle = 0
  let disposed = false
  function applySteer() {
    for (const wheelGroup of wheels) wheelGroup.rotation.y = steerAngle
  }

  function applyTheme(dark) {
    const theme = dark ? DARK_THEME : LIGHT_THEME
    deckMat.color.setHex(theme.deck)
    coverMat.color.setHex(theme.cover)
    coverRimMat.color.setHex(theme.coverRim)
    screenMat.color.setHex(theme.screen)
    chassisMat.color.setHex(theme.chassis)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    marks.clear()
    mounts.clearPayloads()
    const geometries = new Set()
    const materials = new Set()
    group.traverse((obj) => {
      if (obj.geometry) geometries.add(obj.geometry)
      const list = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
      for (const material of list) materials.add(material)
    })
    for (const geometry of geometries) geometry.dispose?.()
    for (const material of materials) material.dispose?.()
    screenTexture.dispose()
  }

  return {
    group,
    setBodyMarks: marks.setBodyMarks,
    wheels,
    axleCount: 1,
    axleZ: 0,
    // 明确不提供双轴距；现有双车头两点法算法不得把该值当作前后轴距使用。
    wheelBase: null,
    axleY,
    stateMat,
    lampStrips,
    layout: L,
    dimensions: d,
    screenTexture,
    materials: { deckMat, coverMat, coverRimMat, screenMat, chassisMat, metalMat, frameMat },
    setLampColor(hex) {
      stateMat.color.set(hex || '#58616c')
    },
    setSteer(angle = 0) {
      steerAngle = angle
      applySteer()
    },
    payloadMount,
    ...mounts,
    setCargoVisible(visible) {
      const want = !!visible
      cargoRequested = want
      const payload = mounts.getPayload()
      if (payload?.setCargoVisible) payload.setCargoVisible(want)
      if (cargoGroup) cargoGroup.visible = want && !payload
    },
    spinWheels(delta) {
      for (const wheelGroup of wheels) wheelGroup.rotation.x += delta
    },
    setScreenValue(value) {
      drawScreen(value)
    },
    applyTheme,
    dispose
  }
}
