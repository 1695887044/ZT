import { createMounts, mountingPlates } from './vehicleMounts.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM, runwayY } from './railProfile.js'
import { PAYLOAD_MOUNT_Y } from './payloadRegistry.js'
import { createMarkMount } from './bodyMarkMount.js'

// 静轨与车体分离：createStaticRail 产出不随车移动的工字形直轨（含运行流光），
// createRgvVehicle 产出可任意多台并存的车体（灯光、轮组转向、货物各自独立）。

function mk(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.35, ...opts })
}

const LIGHT_THEME = Object.freeze({
  rail: 0xc9cfd8,
  groove: 0x4e5663,
  deck: 0x30343a,
  cover: 0xe8ebef,
  coverRim: 0x1b1e23,
  screen: 0x15181c,
  chassis: 0x171a1f
})
const DARK_THEME = Object.freeze({
  rail: 0xaeb7c4,
  groove: 0x3d4654,
  deck: 0x2a2e35,
  cover: 0xdfe4ea,
  coverRim: 0x12151a,
  screen: 0x0c1016,
  chassis: 0x0f1319
})

/** 工字形直轨。lengthMm 为轨长（mm），沿局部 +Z 延伸，原点在轨中。 */
export function createStaticRail(profile, { lengthMm = 1296, flow = true, materials = null } = {}) {
  const group = new THREE.Group()
  group.name = 'static-rail'
  const depth = lengthMm * MM
  const railMat = materials?.rail ?? mk(LIGHT_THEME.rail, { roughness: 0.3, metalness: 0.82 })
  const grooveMat = materials?.groove ?? mk(LIGHT_THEME.groove, { roughness: 0.5, metalness: 0.6 })

  const topFlange = new THREE.Mesh(
    new RoundedBoxGeometry(profile.flangeWidth, profile.flangeThickness, depth, 4, profile.flangeRadius),
    railMat
  )
  topFlange.position.y = profile.topFlangeY
  topFlange.castShadow = topFlange.receiveShadow = true
  group.add(topFlange)

  const web = new THREE.Mesh(new THREE.BoxGeometry(profile.webWidth, profile.webHeight, depth), railMat)
  web.position.y = profile.webY
  web.castShadow = web.receiveShadow = true
  group.add(web)

  const bottomFlange = new THREE.Mesh(topFlange.geometry, railMat)
  bottomFlange.position.y = profile.bottomFlangeY
  bottomFlange.castShadow = bottomFlange.receiveShadow = true
  group.add(bottomFlange)

  // 型材槽细节：翼缘顶/底面 30 系列槽、腹板两侧 20 系列槽（深色槽线）。
  for (const sx of [-1, 1]) {
    const topSlot = new THREE.Mesh(new THREE.BoxGeometry(profile.flangeSlotWidth, profile.flangeSlotThickness, depth), grooveMat)
    topSlot.position.set(sx * profile.flangeSlotOffset, profile.topSlotY, 0)
    group.add(topSlot)
    const bottomSlot = new THREE.Mesh(new THREE.BoxGeometry(profile.flangeSlotWidth, profile.flangeSlotThickness, depth), grooveMat)
    bottomSlot.position.set(sx * profile.flangeSlotOffset, profile.bottomSlotY, 0)
    group.add(bottomSlot)
    const webSlot = new THREE.Mesh(new THREE.BoxGeometry(profile.webSlotWidth, profile.webSlotHeight, depth), grooveMat)
    webSlot.position.set(sx * profile.webSlotOffset, profile.webY, 0)
    group.add(webSlot)
  }

  // 运行态流光：沿轨道顶面两条 30 系列槽口反向流动。
  const flowMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0, depthWrite: false })
  const flowDots = []
  if (flow) {
    const flowGeo = new THREE.BoxGeometry(0.024, 0.006, 0.34)
    for (const x of [-0.155, 0.155]) {
      for (let i = 0; i < 8; i++) {
        const mesh = new THREE.Mesh(flowGeo, flowMat)
        mesh.position.set(x, profile.topSlotY + 0.0015, 0)
        group.add(mesh)
        flowDots.push({ mesh, phase: i / 8 })
      }
    }
  }

  function applyTheme(dark) {
    const t = dark ? DARK_THEME : LIGHT_THEME
    railMat.color.setHex(t.rail)
    grooveMat.color.setHex(t.groove)
  }

  return { group, railMat, grooveMat, flowMat, flowDots, depth, applyTheme }
}

/**
 * RGV 车体（不含静轨）。局部 +Z 为主车头方向，轮组在 z=±0.66 处骑在下翼缘上。
 * 返回的控制接口供多车独立使用：灯光颜色、轮组转向、货物显隐、轮子滚动、屏幕读数。
 */
export function createRgvVehicle(profile, { cargo = true, anisotropy = 4, screenText = '—', customCovers = false } = {}) {
  const group = new THREE.Group()
  group.name = 'rcv-vehicle'
  const marks = customCovers ? null : createMarkMount(group, 0.5795 / MM, 0.66 / MM)

  const deckMat = mk(LIGHT_THEME.deck, { roughness: 0.52, metalness: 0.42 })
  const [deck] = mountingPlates('rgv-dual')
  const plate = new THREE.Mesh(new RoundedBoxGeometry(deck.widthMm * MM, 0.075, deck.lengthMm * MM, 4, 0.03), deckMat)
  plate.position.y = 0.7575
  plate.castShadow = plate.receiveShadow = true
  const board = new THREE.Group()
  board.name = 'deck-assembly'
  group.add(board)
  board.add(plate)

  // 背板载荷挂载锚点：顶板上表面中心，+Y 朝上。载荷模型原点位于自身底面中心，
  // 直接 add 到此组即可与背板贴合；未挂载时保持原有 cargo 外观与行为。
  const payloadMount = new THREE.Group()
  payloadMount.name = 'payload-mount'
  payloadMount.position.set(0, PAYLOAD_MOUNT_Y, 0)
  board.add(payloadMount)
  const mounts = createMounts('rgv-dual', () => ({ plate, node: payloadMount }), next => {
    if (cargoGroup) cargoGroup.visible = cargoRequested && !next
  })
  // 记录外部对“是否载货”的请求，动态卸载载荷后据此恢复原有 cargo 外观。
  let cargoRequested = false

  const holeMat = mk(0x14171b, { roughness: 0.7, metalness: 0.3 })
  const metalMat = mk(0xb7bfcb, { roughness: 0.28, metalness: 0.82 })
  for (const hx of [-0.26, 0.26]) {
    for (const hz of [-0.8, 0.8]) {
      const screwRing = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.006, 20), metalMat)
      screwRing.position.set(hx, 0.795, hz)
      group.add(screwRing)
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.01, 16), holeMat)
      hole.position.set(hx, 0.797, hz)
      group.add(hole)
    }
  }

  // 顶板下方薄车架，位于顶板与轨道顶面之间的窄间隙内。
  const chassisMat = mk(LIGHT_THEME.chassis, { roughness: 0.6, metalness: 0.45 })
  const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.045, 2.08, 2, 0.012), chassisMat)
  chassis.position.y = 0.6975
  chassis.castShadow = true
  group.add(chassis)

  // 两侧银白侧罩 + 深色边框（+Z 端为主车头带按键，−Z 端为副车头无按键）。
  const coverMat = mk(LIGHT_THEME.cover, { roughness: 0.4, metalness: 0.22 })
  const coverRimMat = mk(LIGHT_THEME.coverRim, { roughness: 0.55, metalness: 0.4 })
  const screenMat = mk(LIGHT_THEME.screen, { roughness: 0.35, metalness: 0.3 })
  const display = document.createElement('canvas')
  display.width = 1024
  display.height = 512
  const screenTexture = new THREE.CanvasTexture(display)
  screenTexture.colorSpace = THREE.SRGBColorSpace
  screenTexture.anisotropy = Math.max(1, Math.min(8, anisotropy))
  const displayMaterial = new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false })

  // 屏幕读数：仅在上报值变化时重绘纹理。
  function drawScreen(value) {
    const ctx = display.getContext('2d')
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
    screenTexture.needsUpdate = true
  }
  drawScreen(screenText)

  // 主副车头共用灯色，避免环境光和色调映射改变配置的 RGB 值。
  const stateMat = new THREE.MeshBasicMaterial({ color: 0x58616c, toneMapped: false })
  const lampStrips = []

  function buildControlPanel(side, centerZ) {
    // 局部坐标以千分之一车体单位建模，+Z 朝外，旋转到另一侧时保持屏幕正读。
    const panel = new THREE.Group()
    panel.scale.setScalar(0.001)
    panel.rotation.y = side * Math.PI / 2
    panel.position.set(side * 0.5795, 0.19, centerZ)
    group.add(panel)
    const seal = mk(0x090e13, { roughness: 0.78, metalness: 0.05 })
    const satin = mk(0x87939f, { roughness: 0.32, metalness: 0.76 })
    const face = mk(0x202731, { roughness: 0.56, metalness: 0.28 })
    function part(geometry, material, x, z, y = 0) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x * side, y, z)
      panel.add(mesh)
      return mesh
    }
    // 按截面旋转出倒角、内壁和曲面，避免圆柱端面互相遮挡。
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

    // Mini-USB Type-B 母座：整体顺时针旋转 90°，金属壳由带孔截面拉伸而成。
    const usbX = 134
    const usb = new THREE.Group()
    usb.position.set(usbX * side, 0, 0)
    usb.rotation.z = -Math.PI / 2
    panel.add(usb)
    function usbPart(geometry, material, x, z, y = 0) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      usb.add(mesh)
      return mesh
    }
    usbPart(new RoundedBoxGeometry(54, 34, 4, 4, 2), seal, 0, 14)
    const outline = inset => [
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

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cz = sz * 0.66
      const isMainHead = sz > 0
      const rim = new THREE.Mesh(new RoundedBoxGeometry(0.195, 0.66, 0.89, 4, 0.045), coverRimMat)
      rim.position.set(sx * 0.455, 0.39, cz)
      rim.castShadow = true
      group.add(rim)
      // 倒吊车复用轮组和内框，外壳、灯窗和面板随车型单独装配。
      if (customCovers) continue

      // 银白侧罩几乎盖满深色边框，只留一圈细边。
      const panel = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.632, 0.862, 4, 0.03), coverMat)
      panel.position.set(sx * 0.552, 0.39, cz)
      panel.castShadow = true
      group.add(panel)

      // 侧罩上部的三色指示灯
      const lampBezel = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.106, 0.452, 2, 0.014), metalMat)
      lampBezel.position.set(sx * 0.582, 0.62, cz)
      group.add(lampBezel)
      const lampRecess = new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.082, 0.424, 2, 0.012), screenMat)
      lampRecess.position.set(sx * 0.586, 0.62, cz)
      group.add(lampRecess)
      const lampStrip = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.05, 0.376, 4, 0.006), stateMat)
      lampStrip.position.set(sx * 0.592, 0.62, cz)
      group.add(lampStrip)
      lampStrips.push(lampStrip)

      // 主车头仅在操作侧（+X）保留一套屏幕、按键和 USB 接口。
      if (isMainHead && sx > 0) buildControlPanel(sx, cz)
    }
  }

  // 车头端部白色门形框架（参考 CAD：包围轨道通行口、连接两侧侧罩，带减重槽与底脚）
  const frameMat = mk(0xd5dbe3, { roughness: 0.38, metalness: 0.45 })
  for (const sz of [-1, 1]) {
    const fz = sz * 1.135
    const topBar = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.05, 0.05, 3, 0.014), frameMat)
    topBar.position.set(0, 0.695, fz)
    topBar.castShadow = true
    group.add(topBar)
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.64, 0.05, 3, 0.015), frameMat)
      post.position.set(sx * 0.395, 0.38, fz)
      post.castShadow = true
      group.add(post)
      for (const sy of [0.30, 0.40]) {
        const slot = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.07, 0.056, 2, 0.01), coverRimMat)
        slot.position.set(sx * 0.4, sy, fz)
        group.add(slot)
      }
      const foot = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.035, 0.05, 2, 0.012), coverRimMat)
      foot.position.set(sx * 0.395, 0.045, fz)
      group.add(foot)
    }
  }

  // 以两翼缘内表面为基准，踏面落在下翼缘，上方留出运行间隙。
  const runway = runwayY(profile)
  const ceiling = profile.topFlangeY - profile.flangeThickness / 2
  const radius = (ceiling - runway - 0.034) / 2
  const axleY = runway + radius
  const drumMat = mk(0x929da9, { roughness: 0.46, metalness: 0.45 })
  const tread = new THREE.LatheGeometry([
    [0, -0.042], [radius - 0.012, -0.042], [radius - 0.004, -0.04],
    [radius, -0.034], [radius, 0.034], [radius - 0.004, 0.04],
    [radius - 0.012, 0.042], [0, 0.042]
  ].map(([r, x]) => new THREE.Vector2(r, x)), 96)
  const drumEdgeMat = mk(0x9ba6b4, { roughness: 0.35, metalness: 0.75 })
  const axleMat = mk(0x8792a1, { roughness: 0.3, metalness: 0.85 })
  const wheels = []
  const frontWheels = []
  const rearWheels = []
  const wheelBase = 1.32
  for (const hz of [-0.66, 0.66]) {
    for (const sx of [-1, 1]) {
      const wheelGroup = new THREE.Group()
      wheelGroup.position.set(sx * 0.24, axleY, hz)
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
      // 朝向车身外侧的轮毂、中心盖与 6 颗均布螺钉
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
      ;(hz > 0 ? frontWheels : rearWheels).push(wheelGroup)

      // 轮组与车体的连接：轮叉轴承板、上部固定座、侧向连接块、轴承座与轮轴
      const fork = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.5, 0.24, 2, 0.01), chassisMat)
      fork.position.set(sx * 0.322, 0.34, hz)
      fork.castShadow = true
      group.add(fork)
      const forkTop = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.03, 0.28, 2, 0.01), chassisMat)
      forkTop.position.set(sx * 0.335, 0.705, hz)
      group.add(forkTop)
      for (const cy of [0.16, 0.6]) {
        const link = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.16), chassisMat)
        link.position.set(sx * 0.338, cy, hz)
        group.add(link)
      }
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.026, 24), axleMat)
      bearing.rotation.z = Math.PI / 2
      bearing.position.set(sx * 0.335, axleY, hz)
      group.add(bearing)
      const stubAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 18), axleMat)
      stubAxle.rotation.z = Math.PI / 2
      stubAxle.position.set(sx * 0.3, axleY, hz)
      group.add(stubAxle)
    }
  }

  // 货物（演示用示意件）：取货后出现在顶板上方，卸货后隐藏。
  let cargoGroup = null
  if (cargo) {
    cargoGroup = new THREE.Group()
    cargoGroup.name = 'cargo'
    const palletMat = mk(0x8d6b43, { roughness: 0.8, metalness: 0.05 })
    const cartonMat = mk(0xd9a15b, { roughness: 0.72, metalness: 0.06 })
    const pallet = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.05, 1.24, 2, 0.012), palletMat)
    pallet.position.y = 0.822
    pallet.castShadow = pallet.receiveShadow = true
    cargoGroup.add(pallet)
    const carton = new THREE.Mesh(new RoundedBoxGeometry(0.82, 0.34, 1.06, 3, 0.03), cartonMat)
    carton.position.y = 1.017
    carton.castShadow = carton.receiveShadow = true
    cargoGroup.add(carton)
    for (const sz of [-0.34, 0.34]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.012, 0.05), mk(0x9c7a45, { roughness: 0.8 }))
      band.position.set(0, 1.188, sz)
      cargoGroup.add(band)
    }
    cargoGroup.visible = false
    group.add(cargoGroup)
  }

  let steerFront = 0
  let steerRear = 0
  function applySteer() {
    for (const w of frontWheels) w.rotation.y = steerFront
    for (const w of rearWheels) w.rotation.y = steerRear
  }

  function applyTheme(dark) {
    const t = dark ? DARK_THEME : LIGHT_THEME
    deckMat.color.setHex(t.deck)
    coverMat.color.setHex(t.cover)
    coverRimMat.color.setHex(t.coverRim)
    screenMat.color.setHex(t.screen)
    chassisMat.color.setHex(t.chassis)
  }

  function dispose() {
    marks?.clear()
    screenTexture.dispose()
    // 插件可能另外持有纹理或动画资源。先移出车体，确保只调用一次插件的释放钩子。
    mounts.clearPayloads()
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose?.()
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : [])
      for (const m of mats) m.dispose?.()
    })
  }

  return {
    group,
    setBodyMarks: marks?.setBodyMarks,
    wheels,
    frontWheels,
    rearWheels,
    wheelBase,
    axleY,
    stateMat,
    materials: { deckMat, coverMat, coverRimMat, screenMat, chassisMat, metalMat, frameMat },
    setLampColor(hex) { stateMat.color.set(hex || '#58616c') },
    setSteer(front = 0, rear = front) {
      steerFront = front
      steerRear = rear
      applySteer()
    },
    payloadMount,
    ...mounts,
    setCargoVisible(visible) {
      const want = !!visible
      cargoRequested = want
      // 托盘类载荷自行决定料箱显隐；其余载荷没有料箱接口时只影响原有 cargo。
      const payload = mounts.getPayload()
      if (payload?.setCargoVisible) payload.setCargoVisible(want)
      if (cargoGroup) cargoGroup.visible = want && !payload
    },
    spinWheels(delta) {
      for (const w of wheels) w.rotation.x += delta
    },
    setScreenValue(value) { drawScreen(value) },
    applyTheme,
    dispose
  }
}
