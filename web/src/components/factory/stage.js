import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { buildFactory } from './hardware.js'
import { smooth, gearZ, highY, highZ, east } from './layout.js'

export const angles = {
  global: '全景',
  top: '俯视',
  A: 'A 横移',
  B: 'B 伸缩',
  gear: '齿轮线',
  buffer: '分流',
  qc: '质检',
  sky: '天车'
}
export const tour = [
  [0, 'global', '全厂联动', '主环配送，两条生产线并行加工。高架天车独立回收空箱。'],
  [20, 'source', '原料出库', '双头车在西侧取料，沿主环顺时针配送。'],
  [45, 'A', '载车横移', '车辆停稳后主轨对接机台，副轨接通后放行后车。'],
  [55, 'B', '两段伸缩', '伺服带动双轨，副轨到位后气缸继续推出主轨。'],
  [75, 'gear', '端头换线', '齿轮车保持车头方向，端头横移后倒行。'],
  [105, 'buffer', '质检分流', '待检车辆进入缓存区，合流时独占出口。'],
  [124, 'qc', '检测与包装', '质检放行后，齿条车将成品送往装箱位。'],
  [151, 'sky', '空箱回收', '倒吊天车在高架接驳台提箱，沿独立轨道返回原料区。'],
  [173, 'global', '全厂总览', '从原料出库到空箱回收，完成一次厂内周转。']
]
export const chapter = (t) => tour.findLastIndex((item) => t >= item[0])
const labels = [
  ['A 线 · 10 工位', 0, 2.1, -7.7, 'A'],
  ['B 线 · 10 工位', 0, 2.1, 7.6, 'B'],
  ['原料库', -13.8, 2.8, -5.1, 'source'],
  ['成品库', 14, 2.8, 5.4, 'qc'],
  ['缓存支线', 4, 1.18, -1.85, 'buffer'],
  ['空箱回送', -5.7, highY, highZ, 'sky']
]
export function makeStage(host, onPick, onMove) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  host.append(renderer.domElement)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(39, 1, 0.035, 160)
  const sun = new T.DirectionalLight(0xfff4df, 2.05)
  sun.position.set(-8, 15, 9)
  // 烘焙一次厂房和固定设备阴影。移动机构不写入静态贴图。
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  sun.position.multiplyScalar(2)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 19, bottom: -19, near: 1, far: 70 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.023
  sun.shadow.bias = -0.00015
  const rim = new T.DirectionalLight(0xc7e3ff, 1.25)
  rim.position.set(10, 8, -6)
  scene.add(sun, rim, new T.HemisphereLight(0xeaf6ff, 0x8c9aad, 1.72))
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.minDistance = 0.38
  controls.maxDistance = 100
  controls.zoomToCursor = true
  controls.maxPolarAngle = 1.54
  const plant = buildFactory(scene),
    target = new T.Vector3(),
    desired = new T.Vector3(),
    point = new T.Vector3()
  let view = 'global',
    first = true,
    selected = 'R01',
    down = null,
    follow = false,
    animating = false
  const V = (x, y, z) => new T.Vector3(x, y, z)
  function project(p) {
    const v = point.copy(p).project(camera)
    return {
      x: ((v.x + 1) * host.clientWidth) / 2,
      y: ((1 - v.y) * host.clientHeight) / 2,
      front: Math.abs(v.z) < 1
    }
  }
  let dirty = true
  function resize() {
    dirty = true
  }
  function applySize() {
    dirty = false
    if (!host.clientWidth || !host.clientHeight) return
    renderer.setSize(host.clientWidth, host.clientHeight, false)
    camera.aspect = host.clientWidth / host.clientHeight
    camera.updateProjectionMatrix()
    if (view === 'global' || view === 'top') first = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  function navigation() {
    view = 'free'
    follow = false
    animating = false
    onMove()
  }
  controls.addEventListener('start', navigation)
  function begin(e) {
    down = [e.clientX, e.clientY]
  }
  function pick(e) {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
    const bounds = host.getBoundingClientRect()
    let best = 22,
      id = null
    for (const [key, node] of plant.nodes) {
      const p = project(node.position.clone().add(V(0, key === 'H01' ? -0.2 : 0.15, 0)))
      const d = Math.hypot(p.x - e.clientX + bounds.left, p.y - e.clientY + bounds.top)
      if (p.front && d < best) {
        best = d
        id = key
      }
    }
    if (id) onPick(id)
  }
  host.addEventListener('pointerdown', begin)
  host.addEventListener('pointerup', pick)
  function focus(name, id) {
    view = name
    selected = id || selected
    follow = name === 'follow' || name === 'sky'
    animating = true
  }
  function position(view, progress) {
    const aspect = camera.aspect,
      k = Math.min(2.3, Math.max(1, 1.28 / aspect)),
      pan = progress == null ? 0 : smooth(progress) * 2 - 1
    const preset = {
      A: [-3.1, 0.92, -4.15, 1.46, 1.52, 1.84],
      B: [3.1, 0.92, 4.22, -1.66, 1.54, -2.38],
      gear: [7.12, 0.85, -gearZ, -0.78, 0.72, 1.12],
      buffer: [3.42, 0.83, -2.6, 0.8, 10.5, 2.2],
      qc: [east, 1.24, -0.36, -3.72, 2.85, 2.33],
      source: [-11.85, 0.9, 1.25, 3.44, 2.08, -2.76]
    }[view]
    if (view === 'global' || view === 'top') {
      const overhead = view === 'top',
        d = Math.max(overhead ? 34 : 36, (overhead ? 55 : 66) / aspect)
      target.set(0, 0.25, 0)
      desired
        .set(overhead ? 0 : 0.245 + pan * 0.12, overhead ? 1 : 0.79, overhead ? 0.0001 : 0.82)
        .normalize()
        .multiplyScalar(d)
    } else if (preset) {
      target.set(...preset.slice(0, 3))
      desired
        .set(...preset.slice(3))
        .applyAxisAngle(V(0, 1, 0), pan * 0.23)
        .multiplyScalar(k)
    } else if (follow) {
      const sky = view === 'sky' || selected === 'H01'
      target.copy(plant.nodes.get(sky ? 'H01' : selected).position)
      target.y += sky ? -0.26 : 0.14
      desired.copy(sky ? V(0.86, 0.46, 1.85) : V(0.81, 0.64, 1.03)).multiplyScalar(k)
    } else return
    desired.add(target)
  }
  function draw(s, dt, wall, tourTime, show) {
    if (dirty) applySize()
    plant.update(s, dt, camera)
    const index = tourTime == null ? -1 : chapter(tourTime)
    if (index >= 0) {
      const item = tour[index]
      focus(item[1])
      position(view, (tourTime - item[0]) / ((tour[index + 1]?.[0] ?? 180) - item[0]))
    } else position(view, null)
    if (first || animating || follow) {
      const amount = first ? 1 : 1 - Math.exp(-wall * (follow ? 16 : 6))
      camera.position.lerp(desired, amount)
      controls.target.lerp(target, amount)
      if (view === 'top' && camera.position.distanceTo(desired) < 0.12) camera.position.copy(desired)
      if (camera.position.distanceTo(desired) < 0.004) animating = false
      first = false
    }
    controls.update()
    renderer.render(scene, camera)
    const tags = []
    if (show) {
      const d = camera.position.distanceTo(controls.target)
      const add = (text, p, key, offset) => {
        const a = project(p)
        a.y -= offset
        if (
          a.front &&
          a.x > 55 &&
          a.y > 48 &&
          a.x < host.clientWidth - 55 &&
          a.y < host.clientHeight - 57 &&
          !tags.some((b) => Math.abs(b.x - a.x) < 114 && Math.abs(b.y - a.y) < 35)
        )
          tags.push({ ...a, key, text })
      }
      if (d >= 14) for (const [text, x, y, z, key] of labels) add(text, V(x, y, z), key, 21)
      else
        for (const c of [...s.ring, ...s.lines.flatMap((l) => l.cars), s.hoist, s.rack]) {
          const node = plant.nodes.get(c.id)
          if (
            node.position.distanceTo(controls.target) > d * 0.62 ||
            (view === 'buffer' && !c.id.startsWith('R'))
          )
            continue
          const caption = c.id + ' · ' + (c.box?.id || c.state)
          add(caption, node.position.clone().add(V(0, c.id === 'H01' ? 0.1 : 0.37, 0)), c.id, 22)
        }
    }
    return tags
  }
  function dispose() {
    plant.setBodyMarks(null)
    observer.disconnect()
    controls.dispose()
    host.removeEventListener('pointerdown', begin)
    host.removeEventListener('pointerup', pick)
    const owned = new Set()
    scene.traverse((o) => {
      if (o.isInstancedMesh) owned.add(o)
      if (o.geometry) owned.add(o.geometry)
      for (const m of [o.material].flat().filter(Boolean)) {
        owned.add(m)
        for (const t of Object.values(m)) if (t?.isTexture) owned.add(t)
      }
    })
    owned.forEach((r) => r.dispose())
    sun.shadow.dispose()
    renderer.dispose()
    renderer.domElement.remove()
    renderer.forceContextLoss()
  }
  return { camera, signTargets:plant.targets, resolveSign:plant.resolveSign, focus, resize, draw, dispose, setBodyMarks: plant.setBodyMarks }
}
