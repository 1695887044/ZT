// 侧挂式 RGV 的独立 v1 插件。无需网络、设备或外部模块。所有尺寸均为示意毫米值。
export const LIFT = Object.freeze({ mastWidth: 118, mastHeight: 628, middleHeight: 596, innerHeight: 564, clampPitch: 108,
  toolLength: 494, toolHeight: 216, toolDepth: 114, liftTravel: 1000, jawTravel: 22, reachTravel: 120,
  outerStroke: 320, middleStroke: 340, innerStroke: 340 })
const STROKES = [LIFT.outerStroke, LIFT.middleStroke, LIFT.innerStroke]
const BOTTOM = [-486, -834, -1182]
const sides = [-1, 1]
const quarterTurn = Math.PI / 2

export function createSideKit(THREE, RoundedBoxGeometry) {
  function group(parent, name, x = 0, y = 0, z = 0) {
    const node = new THREE.Group()
    node.name = name
    node.position.set(x, y, z)
    parent?.add(node)
    return node
  }

  // 相同尺寸共享几何，紧固件按刚体批量绘制。
  const paint = (color, metalness = 0.46, roughness = 0.37) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness })
  const m = {
    pearl: paint(0xf1f2f3, 0.21, 0.29), lip: paint(0xc6ccd1, 0.32),
    alloy: paint(0xb5bfc9, 0.68), bright: paint(0xe8edf2, 0.78, 0.23),
    gun: paint(0x536272, 0.6), dark: paint(0x303946, 0.52),
    belt: paint(0x1d232b, 0.15, 0.54), rubber: paint(0x0d131b, 0.12, 0.59),
    red: paint(0xab382c, 0.22, 0.22), titanium: paint(0x8999a9, 0.78, 0.26),
    enamel: paint(0xeceff2, 0.29, 0.26), accent: paint(0x195493, 0.43, 0.26),
    blue: new THREE.MeshBasicMaterial({ color: 0x217cff, toneMapped: false }),
    ice: new THREE.MeshBasicMaterial({ color: 0xb4f6ff, toneMapped: false })
  }
  const cache = new Map()
  const fasteners = new Map()
  function mesh(parent, key, geo, mat, x, y, z) {
    if (!cache.has(key)) cache.set(key, geo())
    const obj = new THREE.Mesh(cache.get(key), mat)
    obj.position.set(x, y, z)
    parent.add(obj)
    return obj
  }
  function box(parent, mat, w, h, d, x, y, z, radius = 0) {
    return mesh(parent, [w,h,d,radius].join('/'), () => radius && RoundedBoxGeometry
      ? new RoundedBoxGeometry(w, h, d, radius > 3 ? 3 : 1, radius)
      : new THREE.BoxGeometry(w, h, d), mat, x, y, z)
  }
  function pin(parent, mat, radius, depth, x, y, z, axis = 'z') {
    const part = mesh(parent, 'c' + radius + '/' + depth, () => new THREE.CylinderGeometry(radius, radius, depth, 32), mat, x, y, z)
    if (axis === 'x') part.rotation.z = quarterTurn
    if (axis === 'z') part.rotation.x = quarterTurn
    return part
  }
  function bolt(parent, x, y, z, radius = 3) {
    if (!fasteners.has(parent)) fasteners.set(parent, [])
    fasteners.get(parent).push({ x, y, z, radius })
  }
  function teeth(rack, gear, length, zero, pitch) {
    const tooth = RoundedBoxGeometry ? new RoundedBoxGeometry(4.2, 2.85, 9.6, 1, 0.52) : new THREE.BoxGeometry(4.2, 2.85, 9.6)
    const offset = (zero + pitch/2) % pitch
    const first = Math.ceil((-length/2+19-offset)/pitch)
    const last = Math.floor((length/2-19-offset)/pitch)
    const row = new THREE.InstancedMesh(tooth, m.alloy, last-first+1)
    for (let k = first; k <= last; k++) row.setMatrixAt(k-first, new THREE.Matrix4().makeTranslation(-0.15, offset+k*pitch, 0))
    rack.add(row)
    const crown = new THREE.InstancedMesh(tooth, m.bright, 16)
    for (let k = 0; k < 16; k++) crown.setMatrixAt(k, new THREE.Matrix4().makeRotationZ(k*Math.PI/8).multiply(new THREE.Matrix4().makeTranslation(16, 0, 0)))
    gear.add(crown)
  }
  function finish() {
    const layers = [[m.rubber, 1.06, 0.15, 24], [m.bright, 0.88, 0.37, 24], [m.rubber, 0.45, 0.04, 6]]
    for (const [mat, r, h, n] of layers) {
      const geom = new THREE.CylinderGeometry(r, r, h, n).rotateX(quarterTurn)
      const offset = n === 6 ? 0.53 : mat === m.bright ? 0.15 : 0
      geom.translate(0, 0, offset + h / 2)
      for (const [parent, rows] of fasteners) {
        const screws = new THREE.InstancedMesh(geom, mat, rows.length)
        rows.forEach(({ x, y, z, radius }, i) => screws.setMatrixAt(i,
          new THREE.Matrix4().makeScale(radius, radius, radius).setPosition(x, y, z)))
        parent.add(screws)
      }
    }
  }
  return { m, group, box, pin, bolt, teeth, finish }
}

// 侧板坐标：横向为车身 −Z，竖向为 +Y，朝观察者为 +X。两组夹座共用一块背板。
function buildMast(mount, { m, group, box, bolt, pin, teeth }) {
  const { mastWidth: w, mastHeight: h, clampPitch } = LIFT
  box(mount, m.dark, 182, 184, 6, 0, 0, 3, 3)
  box(mount, m.alloy, 180, 179, 10, 0, 0, 11, 3)
  for (const s of sides) {
    for (const y of [-76, -38, 0, 38, 76]) bolt(mount, 80*s, y, 16, 4.4)
    const clamp = group(mount, 'side-clamp', 0, s * clampPitch / 2, 16)
    box(clamp, m.gun, 140, 48, 22, 0, 0, 11, 3)
    box(clamp, m.bright, 138, 43, 11, 0, 0, 27.5, 2)
    for (const hand of sides) {
      const ear = group(clamp, 'side-bearing', hand * (w / 2 + 5), 0, 50)
      ear.rotation.y = hand * quarterTurn
      box(ear, m.alloy, 62, 45, 10, 0, 0, 0, 2)
      box(ear, m.dark, 30, 8, 1, 0, 0, 5, 0.5)
      for (const x of [-19, 19]) for (const y of [-14, 14]) bolt(ear, x, y, 5, 3.4)
      box(clamp, m.lip, 13, 45, 9, hand * 62, 0, 85.5, 1.5)
      for (const y of [-13, 13]) bolt(clamp, hand * 62, y, 90, 3.5)
    }
  }
  // 每级的零位是该级完全伸出时的位置，子级相对上一级运动。侧夹座始终留在车上。
  const outer = group(mount, 'side-mast', 0, 0, 49)
  const middle = group(outer, 'side-middle', 0, 0, 40)
  const inner = group(middle, 'side-inner', 0, 0, 40)
  const slides = [outer, middle, inner]
  const lengths = [h, LIFT.middleHeight, LIFT.innerHeight]
  const widths = [w, 96, 74]
  const bottom = BOTTOM
  const drives = []
  for (const [i, slide] of slides.entries()) {
    const length = lengths[i], width = widths[i], half = width / 2
    const body = group(slide, 'mast-profile', 0, bottom[i] + length / 2)
    box(body, m.gun, width, length - 30, 21, 0, 0, 10.5, 2.6)
    box(body, m.dark, width - 12, length - 32, 9, -2, 0, 25, 2)
    box(body, m.titanium, width - 42, length - 36, 6, -2, 0, 31, 2).name = 'mast-guard'
    box(body, m.belt, width - 49, length - 40, 3, -2, 0, 34, 1.3)
    for (const side of sides) {
      const x = side * (half - 13) - 2
      box(body, m.alloy, 12, length - 32, 13, x, 0, 27, 1.4)
      box(body, m.bright, 9, length - 32, 4, x, 0, 35, 1)
      box(body, m.gun, 1.2, length - 38, 1, x + 3.5*side, 0, 37)
      box(body, m.titanium, 3, length - 32, 14, side*(half-1.5), 0, 11, 1)
      for (let y = 34; y < length - 26; y += 44) bolt(body, x, y-length/2, 37, 2.1)
      const cap = group(body, 'mast-end-cap', 0, side*(length/2-7.5))
      box(cap, m.dark, width+2, 15, 38, 0, 0, 19, 2.3)
      box(cap, m.titanium, width-5, 2, 35, 0, side*6.4, 20, 0.8)
      for (const sign of sides) bolt(cap, sign*(half-8), 0, 38, 2.7)
      // 一、二、三条蓝色嵌条对应三个独立的伸缩级。
      for (let j = 0; j <= i; j++) box(cap, m.blue, 10, 2.8, 1, 14*(j-i/2), 0, 38, 0.6)
    }
    // 导向滑座与驱动箱跟随上一级，齿条固定在本级。啮合仅用于示意传动。
    const y = i ? bottom[i-1] + 69 : 0
    if (i) {
      for (const side of sides) for (const dy of [0, 91]) {
        if (side > 0 && !dy) continue
        const shoe = group(slide.parent, 'mast-bearing', side*(half+4), y+dy, 40)
        box(shoe, m.gun, 15, 47, 20, 0, 0, -10, 1.5)
        box(shoe, m.alloy, 9, 44, 39, side*1.2, 0, 12, 1.8)
        for (const v of [-13, 13]) bolt(shoe, 0, v, 31.5, 2.5)
      }
    }
    const parent = slide.parent, z = slide.position.z
    const axis = half + 14, pitch = 2*Math.PI
    const drive = group(parent, 'mast-drive', axis, y, z)
    box(drive, m.gun, 33, 44, i ? 43 : 36, 4, 0, i ? -2 : 1, 4)
    box(drive, m.alloy, i ? 44 : 35, 36, i ? 9 : 20, i ? -4 : 1, 0, i ? -24 : -23, 2)
    pin(drive, m.dark, 21, 4, 1, 0, 21)
    const gear = group(drive, 'mast-pinion', 0, 0, 29)
    pin(gear, m.titanium, 14.6, 10, 0, 0, 0)
    pin(gear, m.bright, 11.7, 2, 0, 0, 5.5)
    pin(gear, m.dark, 7.5, 3, 0, 0, 7)
    pin(gear, m.alloy, 5, 2, 0, 0, 9)
    for (let k = 0; k < 4; k++) bolt(gear, Math.cos(k*quarterTurn)*9.4, Math.sin(k*quarterTurn)*9.4, 6.5, 1.5)
    box(gear, m.accent, 2, 7, 1, 0, 0, 10, 0.45)
    const rack = group(body, 'mast-rack', half-2, 0, 29)
    box(rack, m.gun, 5, length-32, 10, -4.6, 0, 0, 1)
    teeth(rack, gear, length, y - body.position.y, pitch)
    drives.push(gear)
  }
  return { inner, setHeight(height) {
    let remaining = height
    for (let i = slides.length-1; i >= 0; i--) {
      const distance = Math.min(remaining, STROKES[i])
      slides[i].position.y = distance
      drives[i].rotation.z = -distance / 16
      remaining -= distance
    }
  } }
}

function buildStation(tool, hand, { m, group, box, pin, bolt }, jaws, extensions) {
  const base = group(tool, hand < 0 ? 'left-extension' : 'right-extension', hand * 110, 0, 0)
  const unit = group(base, 'work-station')
  const stages = [group(base, 'reach-sleeve'), group(base, 'reach-sleeve'), unit]
  extensions.push(stages)
  // 每组两支导向套筒与中央推杆逐段套合，横梁、夹指和夹垫始终随本组前进。
  box(base, m.dark, 138, 103, 12, 0, 1, -42, 3)
  box(base, m.gun, 66, 42, 53, 0, -19, -9.5, 3)
  for (const s of sides) {
    const x = s * 52
    pin(base, m.gun, 13, 59, x, 16, -6.5)
    pin(base, m.bright, 14, 6, x, 16, 23)
    pin(base, m.rubber, 11.6, 3, x, 16, 26.5)
    box(unit, m.gun, 23, 43, 10, x, 6, 33, 2.5)
    pin(unit, m.alloy, 10, 4, x, 16, 39)
    bolt(unit, x, 16, 41, 3.5)
    for (const [i, stage] of stages.entries()) {
      pin(stage, i === 1 ? m.titanium : m.bright, 10.8-2.5*i, 54, x, 16, 1)
      if (i < 2) pin(stage, m.dark, 10.9-2.5*i, 3, x, 16, 26)
    }
  }
  for (const [i, stage] of stages.entries()) {
    box(stage, i === 1 ? m.titanium : m.alloy, 55-9*i, 34-7*i, 52, 0, -19, -9, 1.8)
  }
  box(unit, m.dark, 94, 23, 11, 0, -18, 22, 2)
  box(unit, m.dark, 80, 58, 12, 0, 24, 9, 2)
  box(unit, m.gun, 86, 42, 38, 0, 77, 5, 2)
  box(unit, m.belt, 66, 33, 9, 0, 77, 28, 1.5)
  box(unit, m.alloy, 38, 24, 23, 0, 50, 20, 2)
  box(unit, m.enamel, 56, 15, 26, 0, 35, 29, 1.5)
  box(unit, m.rubber, 34, 13, 12, 0, 21, 36, 1.5)
  box(unit, m.red, 24, 5, 4, 0, 21, 42, 1.2)
  box(unit, m.dark, 142, 31, 22, 0, -32, 31, 2)
  for (let i = -10; i <= 10; i++) box(unit, m.gun, 2.5, 8, 3, i * 6, -41, 42)
  box(unit, m.bright, 156, 20, 23, 0, -18, 39, 2)
  box(unit, m.gun, 130, 6, 2, 0, -18, 50, 1)
  box(unit, m.lip, 39, 17, 6, 0, -18, 53, 1)
  for (const s of sides) {
    box(unit, m.alloy, 13, 45, 14, s*38, 71, 30, 1)
    for (const y of [54, 73, 88]) bolt(unit, s*38, y, 37, 2.8)
    bolt(unit, s*20, 35, 42, 3)
    pin(unit, m.bright, 5, 47, s*24, 9, 25, 'y')
    pin(unit, m.gun, 8, 10, s*24, -2, 25, 'y')
    bolt(unit, s*14, -18, 56, 2.4)
    // 滑块、夹指、软垫和螺钉作为一个刚体在导向槽前左右对称平移。
    const jaw = group(unit, 'side-jaw', s * 59, 0, 0)
    jaws.push({ jaw, sign: s })
    box(jaw, m.gun, 23, 25, 10, 0, -18, 53, 1.5)
    box(jaw, m.bright, 19, 65, 14, 0, -15, 60, 2.3)
    box(jaw, m.alloy, 15, 23, 14, 0, -56, 60, 2)
    box(jaw, m.titanium, 6, 22, 2, 0, -10, 67, 1)
    for (const y of [10,-33]) bolt(jaw, 0, y, 67, 3)
    box(jaw, m.belt, 23, 11, 23, -s*3, -69, 57, 2)
    box(jaw, m.gun, 13, 7, 16, 0, -62, 57, 1)
    for (let i = -1; i <= 1; i++) box(jaw, m.titanium, 1.3, 6, 1.4, i*3, -69, 68.4, 0.45)
  }
  box(unit, m.gun, 18, 79, 26, hand*69, 56, 4, 2)
  box(unit, m.dark, 15, 75, 5, hand*69, 56, 18, 2)
  box(unit, m.titanium, 2.5, 48, 2, hand*69, 56, 20, 0.8)
  for (const y of [24, 87]) bolt(unit, hand*69, y, 20, 2.2)
}

function buildTool(mast, hardware, jaws, extensions) {
  const { m, group, box, bolt, pin } = hardware
  const { toolLength: l, toolHeight: h, toolDepth: d } = LIFT
  const tool = group(mast, 'side-end-tool', 0, BOTTOM[2] - 12 - h/2, 19)
  box(tool, m.dark, 180, 12, 78, 0, h/2 + 6, 0, 2)
  box(tool, m.gun, l-14, h-12, 9, 0, 0, 4.5 - d/2, 2)
  // 朝 +X 的工作面敞开，双工位和中央导向件在同一框内。
  for (const s of sides) {
    box(tool, m.enamel, l, 10, d, 0, s*(h/2-5), 0, 2)
    box(tool, m.enamel, 10, h-20, d, s*(l/2-5), 0, 0, 1.4)
    for (const y of [-86, -29, 29, 86]) bolt(tool, s*(l/2-5), y, d/2, 2.5)
    for (const x of [-212, -64, 64, 212]) bolt(tool, x, s*(h/2-5), d/2, 2.6)
    const end = group(tool, 'tool-end', s*l/2)
    end.rotation.y = s * quarterTurn
    for (const y of [-49, 49]) box(end, m.dark, 53, 6, 4, 0, y, -1.5, 2)
    for (const x of [-41,41]) for (const y of [-84,84]) bolt(end, x, y, 0, 3.5)
    box(tool, m.alloy, 445, 20, 18, 0, 61*s, -39, 2)
    box(tool, m.gun, 440, 6, 2, 0, 61*s, -30)
    box(tool, m.lip, 27, 98, 31, s*210, -17, 33, 2)
    box(tool, m.rubber, 9, 33, 7, s*210, 0, 46, 3.5)
    box(tool, m.dark, 23, 27, 27, s*210, -79, 30, 2)
    for (const y of [-49,24]) bolt(tool, s*210, y, 48.5, 3)
    box(tool, m.bright, 14, 101, 23, s*28, -13, 42, 2)
    box(tool, m.belt, 6, 35, 5, s*28, -10, 51.5, 2)
    for (const y of [31,-53]) bolt(tool, s*28, y, 53.5, 2.7)
    buildStation(tool, s, hardware, jaws, extensions)
  }
  box(tool, m.dark, l-4, 6, d-4, 0, -h/2-3, 0, 1.5)
  for (const z of [-32,-21,21,32]) box(tool, m.gun, l-20, 2, 4, 0, -h/2-6, z)
  box(tool, m.gun, 44, 184, 55, 0, 5, -14, 2)
  pin(tool, m.bright, 12, 110, 0, 42, 22, 'y')
  for (const y of [55, 77, 90]) pin(tool, m.dark, 15, 6, 0, y, 22, 'y')
  box(tool, m.lip, 43, 84, 24, 0, -4, 35, 2)
  box(tool, m.alloy, 29, 61, 6, 0, -4, 48, 1)
  box(tool, m.dark, 22, 49, 6, 0, -4, 50, 2)
  box(tool, m.titanium, 16, 44, 5, 0, -4, 52, 1.8)
  box(tool, m.belt, 416, 21, 32, 0, -87, -28, 2).name = 'tool-guard'
  box(tool, m.gun, 405, 15, 4, 0, -87, -11, 1.5)
  for (const x of [-191, -76, 0, 76, 191]) bolt(tool, x, -87, -9, 2.4)
  for (const s of sides) {
    box(tool, m.bright, 462, 2, 4, 0, s*98, 54, 0.9)
    box(tool, m.gun, 2.6, 189, 4, s*235, 0, 54, 1.2)
  }
  return tool
}

// 速度上限由展示节拍选定。无效输入不复位，反向时从当前位置继续。
function toward(value, goal, step) {
  return value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), step)
}

export default {
  apiVersion: 1, id: 'side-lift', name: '侧挂升降双夹爪', anchor: 'side-mount',
  getDataSchema() {
    return [
      { key: 'height', label: '升降高度', type: 'number', unit: 'mm' },
      { key: 'grip', label: '夹爪闭合', type: 'boolean' },
      { key: 'leftReach', label: '左爪伸出', type: 'number', unit: 'mm', optional: true },
      { key: 'rightReach', label: '右爪伸出', type: 'number', unit: 'mm', optional: true }
    ]
  },
  create({ THREE, RoundedBoxGeometry, mm, plate }) {
    if (plate?.anchor !== this.anchor) throw Error('需要侧挂式小车的侧面安装座')
    const kit = createSideKit(THREE, RoundedBoxGeometry)
    const group = kit.group(null, 'side-mount')
    group.scale.setScalar(mm)
    const mast = buildMast(group, kit)
    const jaws = [], extensions = []
    buildTool(mast.inner, kit, jaws, extensions)
    kit.finish()
    const reach = [0, 0]
    let height = 0, gapTravel = 0, aim = null, disposed = false
    function moving() {
      return !!aim && (aim.height !== height || aim.jaw !== gapTravel || reach.some((x, i) => x !== aim.reach[i]))
    }
    return {
      group, isMoving: moving,
      onData({ ready, data }) {
        aim = null
        if (!ready || !Number.isFinite(data?.height) || typeof data.grip !== 'boolean') return
        const requested = [data.leftReach, data.rightReach]
        if (requested.some(x => x != null && !Number.isFinite(x))) return
        aim = {
          height: Math.min(LIFT.liftTravel, Math.max(0, data.height)), jaw: data.grip ? LIFT.jawTravel : 0,
          // 兼容旧的两字段绑定。可选伸缩读数缺失时，仅该侧保持。
          reach: requested.map((x, i) => x == null ? reach[i] : Math.min(LIFT.reachTravel, Math.max(0, x)))
        }
      },
      update(dt) {
        if (disposed || !moving() || !Number.isFinite(dt) || dt <= 0) return
        height = toward(height, aim.height, dt * 250)
        gapTravel = toward(gapTravel, aim.jaw, dt * 44)
        mast.setHeight(height)
        for (const [i, stages] of extensions.entries()) {
          reach[i] = toward(reach[i], aim.reach[i], dt * 150)
          stages.forEach((stage, j) => { stage.position.z = reach[i] * ((j+1)/stages.length) })
        }
        for (const { jaw, sign } of jaws) jaw.position.x = sign * (59 - gapTravel)
      },
      dispose() {
        if (disposed) return
        disposed = true
        aim = null
        const geometries = new Set()
        group.traverse(obj => {
          if (obj.isInstancedMesh) obj.dispose()
          if (obj.geometry) geometries.add(obj.geometry)
        })
        for (const geometry of geometries) geometry.dispose()
        for (const material of Object.values(kit.m)) material.dispose()
        group.clear()
      }
    }
  }
}
