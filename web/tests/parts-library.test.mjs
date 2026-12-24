/**
 * 部件库（#/parts）Node 测试：目录覆盖、模型构建/释放、动作 API 与翻转轨状态机流程。
 * 不依赖真实浏览器：车模在 Node 下只缺 Canvas2D，桩只提供绘制能力，不替代工厂/几何。
 */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'

function installCanvasStub() {
  const previous = globalThis.document
  if (previous?.createElement) return () => {}
  const gradient = { addColorStop() {} }
  const context = new Proxy({}, {
    get(target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      return () => {}
    }
  })
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      return { width: 0, height: 0, getContext: () => context }
    }
  }
  return () => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
}
const restoreCanvas = installCanvasStub()
after(() => restoreCanvas())

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readWeb = (rel) => fs.readFileSync(path.join(webRoot, rel), 'utf8')

const catalog = await import('../src/parts-library/catalog.js')
const models = await import('../src/parts-library/partModels.js')
const { TRACK_MODULES } = await import('../src/components/track-models/trackRegistry.js')
const { createFlipTrack } = await import('../src/components/track-models/flipTrack.js')
const { createFlipState } = await import('../src/components/track-models/flipState.js')
const { RAIL_PROFILE, MM } = await import('../src/components/track-models/railProfile.js')
const { HOIST } = await import('../src/components/track-models/suspendedRgv.js')
const { createTrackAttachment } = await import('../src/components/track-models/trackAttachments.js')
const { PARTS_CATALOG, PART_CATEGORIES, PART_BADGES, getPart, listParts, countParts, categoryLabel } = catalog
const { buildPart, FLIP_STATE_LABELS, FLIP_ACTION_LABELS, DEFAULT_FLIP_TRACK_LENGTH_MM, PARTS_MIN_TRACK_LENGTH_MM, RGV_VEHICLE_LENGTH_MM } = models

const TRACK_MODULE_IDS = Object.keys(TRACK_MODULES)
const FLIP_FORBIDDEN = ['上下层', '第二根轨', '活动托轨', '上下两根', '两根固定轨']

function advance(instance, { dt = 0.05, maxSteps = 400, until } = {}) {
  let steps = 0
  while (steps < maxSteps) {
    if (until ? until(instance) : !instance.isMoving()) return steps
    instance.update(dt)
    steps += 1
  }
  throw new Error(`advance: 超过 ${maxSteps} 步仍未到达条件（status=${JSON.stringify(instance.getStatus())}）`)
}

function countNamed(root, name) {
  let n = 0
  root.traverse((obj) => { if (obj.name === name) n += 1 })
  return n
}

function approx(actual, expected, message, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message}: 实际 ${actual}，期望 ${expected}`)
}

function named(root, name) {
  const node = root.getObjectByName(name)
  assert.ok(node, `缺少节点 ${name}`)
  return node
}

function maxGeometrySizeMm(root, parameter) {
  const axis = parameter === 'width' ? 'x' : parameter === 'height' ? 'y' : 'z'
  const size = new THREE.Vector3()
  let max = 0
  root.traverse((obj) => {
    if (!obj.geometry) return
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox()
    const box = obj.geometry.boundingBox
    if (!box) return
    box.getSize(size)
    max = Math.max(max, size[axis] * 180)
  })
  assert.ok(max > 0, `未测得 geometry.${axis} 尺寸`)
  // BufferGeometry 顶点为 Float32，包围盒换算回毫米后按 0.001 mm 取整即可。
  return Math.round(max * 1000) / 1000
}
// ---------------------------------------------------------------- 目录覆盖

test('目录：按类别覆盖全部轨道模块、五款小车、三类载荷与四类安装附件', () => {
  const ids = PARTS_CATALOG.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length, '目录 id 不得重复')
  assert.deepEqual(PART_CATEGORIES.map((c) => c.id), ['all', 'vehicle', 'payload', 'track', 'attachment'])
  assert.deepEqual(PART_CATEGORIES.map((c) => c.label), ['全部', '小车', '载荷', '轨道', '安装附件'])
  assert.equal(countParts('all'), PARTS_CATALOG.length)
  assert.equal(countParts('all'), countParts('vehicle') + countParts('payload') + countParts('track') + countParts('attachment'))
  assert.equal(listParts('all').length, PARTS_CATALOG.length)

  // 共享注册表的每个模块都恰好对应一张卡片。
  const tracks = listParts('track')
  for (const moduleId of TRACK_MODULE_IDS) {
    const hit = tracks.find((p) => p.moduleId === moduleId)
    assert.ok(hit, `目录缺少注册模块 ${moduleId}`)
  }
  assert.equal(tracks.filter((p) => p.moduleId).length, TRACK_MODULE_IDS.length, '注册模块各对应且只对应一张卡片')
  // 独立演示轨不进入共享注册表。
  const flip = getPart('track-flip')
  assert.ok(flip && flip.category === 'track' && flip.badge === 'flip')
  assert.deepEqual(tracks.filter(p => !p.moduleId).map(p => p.id).sort(), ['track-flip', 'track-pin-rack', 'track-servo-three-way', 'track-telescopic-transfer'])
  assert.equal(getPart('track-telescopic-transfer').badge, 'action')
  assert.equal(getPart('track-servo-three-way').badge, 'action')
  assert.equal(flip.moduleId, undefined, 'flip 不进共享注册表')

  // 五款小车
  const vehicles = listParts('vehicle')
  assert.deepEqual(vehicles.map((p) => p.id), ['rgv-dual', 'rgv-single-head', 'rgv-pin-rack', 'rgv-suspended', 'rgv-side-mounted'])
  assert.equal(vehicles[4].badge, 'action')
  assert.match(vehicles[4].name, /侧挂式/)
  assert.equal(vehicles[2].badge, 'action')
  assert.match(vehicles[2].name, /齿轮版/)
  assert.equal(vehicles[3].badge, 'action')
  assert.match(vehicles[3].name, /倒吊式升降天车/)
  assert.match(vehicles[0].name, /双头 RGV/)
  assert.match(vehicles[1].name, /窄型单车头 RGV/)

  // 三类载荷
  const payloads = listParts('payload')
  assert.deepEqual(payloads.map((p) => p.id), ['payload-pallet', 'payload-three-axis', 'payload-lift-dual-belt'])
  assert.match(payloads[0].name, /托盘/)
  assert.match(payloads[1].name, /三轴/)
  assert.match(payloads[2].name, /顶升.*皮带/)
  const attachments = listParts('attachment')
  assert.deepEqual(attachments.map((p) => p.id), ['attachment-rfid', 'attachment-qrcode', 'attachment-mark', 'attachment-sensor'])
  assert.deepEqual(attachments.map((p) => p.attachmentKind), ['rfid', 'qrcode', 'mark', 'photoelectric'])
  assert.equal(countParts('attachment'), 4)

  for (const part of PARTS_CATALOG) {
    assert.ok(part.name && part.tagline && part.description, `${part.id} 缺少文案`)
    assert.ok(PART_BADGES[part.badge], `${part.id} 徽标无效`)
    assert.ok(Array.isArray(part.specs) && part.specs.length > 0, `${part.id} 缺少关键参数`)
    assert.equal(categoryLabel(part.category).length > 0, true)
  }
  assert.equal(getPart('nope'), null)
})

test('目录与模型适配层：翻转轨为随 rig 同步翻转的单根工字轨，不出现旧文案', () => {
  const flip = getPart('track-flip')
  assert.match(flip.description, /单根/)
  assert.match(flip.description, /工字轨.*小车.*同步.*翻转/)
  assert.match(flip.description, /原位翻转/)
  assert.match(flip.description, /纵向/)
  for (const label of Object.values(FLIP_STATE_LABELS)) {
    assert.match(label, /工字轨(上方|下方)/, `翻转状态文案需明确工字轨上方/下方：${label}`)
  }
  const sources = [
    flip.name, flip.tagline, flip.description, ...flip.specs,
    ...Object.values(FLIP_STATE_LABELS), ...Object.values(FLIP_ACTION_LABELS),
    readWeb('src/parts-library/catalog.js'), readWeb('src/parts-library/partModels.js'), readWeb('src/views/PartsLibraryView.vue')
  ]
  for (const text of sources) {
    for (const bad of FLIP_FORBIDDEN) {
      assert.equal(text.includes(bad), false, `出现旧翻转轨文案「${bad}」：${text.slice(0, 40)}`)
    }
  }
})

test('直轨：默认/自定义长度的实测几何与状态读数一致，并按 200..10000 mm 校验（覆盖单模线 7240 mm）', () => {
  const defaultTrack = buildPart('track-straight')
  approx(maxGeometrySizeMm(defaultTrack.root, 'depth'), 1200, '默认直轨几何长度')
  assert.match(defaultTrack.getStatus().detail, /共享注册表模块 straight · 轨长 1200 mm/)
  assert.doesNotMatch(defaultTrack.getStatus().detail, /默认参数创建/)
  defaultTrack.dispose()

  const custom = buildPart('track-straight', { params: { length: 760 } })
  approx(maxGeometrySizeMm(custom.root, 'depth'), 760, '自定义直轨几何长度')
  assert.match(custom.getStatus().detail, /轨长 760 mm/)
  custom.dispose()

  for (const length of [200, 7240, 10000]) {
    const edge = buildPart('track-straight', { params: { length } })
    approx(maxGeometrySizeMm(edge.root, 'depth'), length, `${length} mm 直轨几何长度`)
    assert.match(edge.getStatus().detail, new RegExp(`轨长 ${length} mm`))
    edge.dispose()
  }
  assert.throws(
    () => buildPart('track-straight', { params: { length: 199 } }),
    (err) => err instanceof RangeError && /轨长 必须在 200\.\.10000 内/.test(err.message)
  )
  assert.throws(
    () => buildPart('track-straight', { params: { length: 10001 } }),
    (err) => err instanceof RangeError && /轨长 必须在 200\.\.10000 内/.test(err.message)
  )
  assert.throws(
    () => buildPart('track-straight', { params: { length: Number.NaN } }),
    (err) => err instanceof TypeError && /轨长 必须是有限数值/.test(err.message)
  )
})

test('平移切轨：总长缩短时开口按总长−20 mm 限幅，实测几何、读数、中心距与行程一致', () => {
  const defaultTrack = buildPart('track-translation')
  assert.match(defaultTrack.getStatus().detail, /活动桥偏移 -486\.1 mm · 中心距 972\.2 mm · 总长 860 mm · 开口 600 mm/)
  const defaultMoving = named(defaultTrack.root, 'moving-rail')
  approx(maxGeometrySizeMm(defaultMoving, 'depth'), 596, '默认开口的活动轨长')
  const defaultStubs = named(defaultTrack.root, 'translation-track').children.filter((obj) => obj.name.startsWith('fixed-'))
  assert.equal(defaultStubs.length, 4)
  approx(maxGeometrySizeMm(defaultStubs[0], 'depth'), 130, '默认固定短轨长')
  approx(Math.abs(defaultStubs[0].position.z) * 180 + maxGeometrySizeMm(defaultStubs[0], 'depth') / 2, 430, '默认半总长')
  defaultTrack.dispose()

  const short = buildPart('track-translation', { params: { length: 500 } })
  assert.match(short.getStatus().detail, /活动桥偏移 -486\.1 mm · 中心距 972\.2 mm · 总长 500 mm · 开口 480 mm/)
  const moving = named(short.root, 'moving-rail')
  approx(maxGeometrySizeMm(moving, 'depth'), 476, '限幅后活动轨长（开口 480 − 两端接缝 4）')
  const stubs = named(short.root, 'translation-track').children.filter((obj) => obj.name.startsWith('fixed-'))
  assert.equal(stubs.length, 4)
  approx(maxGeometrySizeMm(stubs[0], 'depth'), 10, '总长 500 时固定短轨长')
  approx(Math.abs(stubs[0].position.x) * 180, 486.1, '固定轨保持中心距的一半')
  approx(Math.abs(stubs[0].position.z) * 180 + maxGeometrySizeMm(stubs[0], 'depth') / 2, 250, '固定短轨外缘与总长一致')
  approx(moving.position.x * 180, -486.1, 'A 位横移位置')

  assert.equal(short.invoke('to-b').accepted, true)
  advance(short, { until: (inst) => !inst.isMoving() })
  assert.match(short.getStatus().detail, /活动桥偏移 \+486\.1 mm · 中心距 972\.2 mm · 总长 500 mm · 开口 480 mm/)
  approx(moving.position.x * 180, 486.1, 'B 位横移行程仍为中心距 972.2 mm')
  assert.equal(short.invoke('to-a').accepted, true)
  advance(short, { until: (inst) => !inst.isMoving() })
  assert.match(short.getStatus().detail, /活动桥偏移 -486\.1 mm/)
  approx(moving.position.x * 180, -486.1, '回到 A 位')
  short.dispose()

  const wideOpening = buildPart('track-translation', { params: { length: 500, opening: 900 } })
  assert.match(wideOpening.getStatus().detail, /总长 500 mm · 开口 480 mm/)
  approx(maxGeometrySizeMm(named(wideOpening.root, 'moving-rail'), 'depth'), 476, '显式大开口仍按总长限幅')
  wideOpening.dispose()

  const edge = buildPart('track-translation', { params: { length: 200 } })
  assert.match(edge.getStatus().detail, /总长 200 mm · 开口 180 mm/)
  approx(maxGeometrySizeMm(named(edge.root, 'moving-rail'), 'depth'), 176, '200 mm 平移轨活动轨长')
  const edgeStubs = named(edge.root, 'translation-track').children.filter((obj) => obj.name.startsWith('fixed-'))
  approx(maxGeometrySizeMm(edgeStubs[0], 'depth'), 10, '200 mm 平移轨固定短轨长')
  approx(Math.abs(edgeStubs[0].position.z) * 180 + maxGeometrySizeMm(edgeStubs[0], 'depth') / 2, 100, '200 mm 平移轨半总长')
  edge.dispose()
})

test('单轨 90° 旋转切轨：自定义旋转轨长的实测几何与读数一致，90° 行程与动作不变', () => {
  const defaultTrack = buildPart('track-rot90')
  assert.match(defaultTrack.getStatus().detail, /旋转轨转角 0\.0° · 旋转轨长 1100 mm/)
  approx(maxGeometrySizeMm(named(defaultTrack.root, 'rot90-beam'), 'width'), 1100, '默认旋转轨几何长度')
  defaultTrack.dispose()

  const custom = buildPart('track-rot90', { params: { length: 1040 } })
  const beam = named(custom.root, 'rot90-beam')
  const rotor = named(custom.root, 'rot90-rotor')
  approx(maxGeometrySizeMm(beam, 'width'), 1040, '自定义旋转轨几何长度')
  assert.match(custom.getStatus().detail, /旋转轨转角 0\.0° · 旋转轨长 1040 mm/)
  approx(rotor.rotation.y, 0, '初始转角')

  assert.equal(custom.invoke('to-90').accepted, true)
  custom.update(0.55)
  assert.ok(rotor.rotation.y > 0 && rotor.rotation.y < Math.PI / 2, `旋转中角度应在 (0, π/2)，实际 ${rotor.rotation.y}`)
  advance(custom, { until: (inst) => !inst.isMoving() })
  approx(rotor.rotation.y, Math.PI / 2, '90° 到位转角')
  assert.match(custom.getStatus().detail, /旋转轨转角 90\.0° · 旋转轨长 1040 mm/)

  assert.equal(custom.invoke('to-0').accepted, true)
  advance(custom, { until: (inst) => !inst.isMoving() })
  approx(rotor.rotation.y, 0, '回到 0°')
  assert.match(custom.getStatus().detail, /旋转轨转角 0\.0° · 旋转轨长 1040 mm/)
  custom.dispose()
})

test('端头单轨切轨：自定义活动轨长的实测几何与读数一致，默认轨距/横移行程保持', () => {
  const defaultTrack = buildPart('track-end-transfer')
  assert.match(defaultTrack.getStatus().detail, /活动轨偏移 -125\.0 mm · 轨距 250 mm · 活动轨长 470 mm/)
  approx(maxGeometrySizeMm(named(defaultTrack.root, 'moving-rail'), 'depth'), 466, '默认活动轨几何长度')
  defaultTrack.dispose()

  const custom = buildPart('track-end-transfer', { params: { length: 360 } })
  const moving = named(custom.root, 'moving-rail')
  approx(maxGeometrySizeMm(moving, 'depth'), 356, '自定义活动轨几何长度（活动轨长 − 两端接缝 4）')
  assert.equal(named(custom.root, 'end-transfer-track').children.filter((obj) => obj.name.startsWith('fixed-')).length, 0, '端头单轨不生成固定短轨')
  assert.match(custom.getStatus().detail, /活动轨偏移 -125\.0 mm · 轨距 250 mm · 活动轨长 360 mm/)

  assert.equal(custom.invoke('to-b').accepted, true)
  advance(custom, { until: (inst) => !inst.isMoving() })
  assert.match(custom.getStatus().detail, /活动轨偏移 \+125\.0 mm · 轨距 250 mm · 活动轨长 360 mm/)
  approx(moving.position.x * 180, 125, 'B 位横移行程仍为默认轨距 250 mm 的一半')
  custom.dispose()

  const pitched = buildPart('track-end-transfer', { params: { length: 360, pitch: 300 } })
  const pitchedMoving = named(pitched.root, 'moving-rail')
  assert.match(pitched.getStatus().detail, /活动轨偏移 -150\.0 mm · 轨距 300 mm · 活动轨长 360 mm/)
  assert.equal(pitched.invoke('to-b').accepted, true)
  advance(pitched, { until: (inst) => !inst.isMoving() })
  assert.match(pitched.getStatus().detail, /活动轨偏移 \+150\.0 mm · 轨距 300 mm · 活动轨长 360 mm/)
  approx(pitchedMoving.position.x * 180, 150, '自定义轨距 300 mm 的横移行程')
  pitched.dispose()
})

test('提升切轨：自定义轨长/行程的实测几何、升降位移与状态读数一致，单程时长不变', () => {
  const custom = buildPart('track-lift', { params: { length: 840 } })
  const vehicle = named(custom.root, 'lift-sim-vehicle')
  const assembly = named(custom.root, 'lift-moving-assembly')
  approx(maxGeometrySizeMm(named(custom.root, 'lift-moving-rail-profile'), 'depth'), 840, '自定义提升轨几何长度')
  assert.equal(vehicle.visible, true)
  assert.match(custom.getStatus().detail, /升降进度 0% · 行程 700 mm · 轨长 840 mm · 单程 2\.8 s/)

  assert.equal(custom.invoke('to-lower').accepted, true)
  const steps = advance(custom, { until: (inst) => !inst.isMoving() })
  assert.ok(steps * 0.05 <= 2.9, `提升单程仍应约 2.8 s，实际步数 ${steps}`)
  assert.match(custom.getStatus().text, /下位（载车）/)
  assert.match(custom.getStatus().detail, /升降进度 100% · 行程 700 mm · 轨长 840 mm · 单程 2\.8 s/)
  approx(assembly.position.y * 180, -700, '下位升降位移仍为 700 mm')
  assert.equal(vehicle.visible, true)
  assert.equal(custom.invoke('to-upper').accepted, true)
  advance(custom, { until: (inst) => !inst.isMoving() })
  approx(assembly.position.y, 0, '回到上位')
  custom.dispose()

  const shorter = buildPart('track-lift', { params: { length: 840, travel: 500 } })
  assert.match(shorter.getStatus().detail, /升降进度 0% · 行程 500 mm · 轨长 840 mm · 单程 2\.8 s/)
  assert.equal(shorter.invoke('to-lower').accepted, true)
  advance(shorter, { until: (inst) => !inst.isMoving() })
  approx(named(shorter.root, 'lift-moving-assembly').position.y * 180, -500, '自定义行程 500 mm 的实际位移')
  assert.match(shorter.getStatus().detail, /行程 500 mm · 轨长 840 mm/)
  shorter.dispose()
})

test('翻转轨：默认 520.8 mm、自定义长度与 200 mm 边界的实测几何、读数及原位翻转一致', () => {
  assert.equal(DEFAULT_FLIP_TRACK_LENGTH_MM, RGV_VEHICLE_LENGTH_MM + 60)
  assert.equal(RGV_VEHICLE_LENGTH_MM, 2.56 * 180)
  const cases = [
    { options: {}, debugLength: DEFAULT_FLIP_TRACK_LENGTH_MM, readout: '520.8' },
    { options: { railLengthMm: 900 }, debugLength: 900, readout: '900' },
    { options: { railLengthMm: PARTS_MIN_TRACK_LENGTH_MM }, debugLength: 200, readout: '200' }
  ]
  for (const item of cases) {
    const instance = buildPart('track-flip', item.options)
    const rail = named(instance.root, 'single-flipping-i-rail')
    approx(maxGeometrySizeMm(rail, 'depth'), item.debugLength, `${item.readout} mm 翻转轨实测几何`)
    assert.equal(instance.debug().railLengthMm, item.debugLength)
    assert.match(instance.getStatus().detail, new RegExp(`轨长 ${item.readout.replace('.', '\\.')} mm`))

    if (item.debugLength === 200) {
      const rig = named(instance.root, 'flip-rail-and-vehicle-roll-about-Z')
      const railPos0 = rail.position.toArray()
      const railQuat0 = rail.quaternion.toArray()
      const rigPos0 = rig.position.toArray()
      assert.equal(instance.invoke('next').accepted, true)
      instance.update(1.4)
      assert.equal(instance.debug().state, 'flipping')
      assert.ok(instance.debug().angleDeg > 0 && instance.debug().angleDeg < 180)
      advance(instance, { until: (inst) => inst.debug().state !== 'flipping', maxSteps: 100 })
      let d = instance.debug()
      assert.equal(d.state, 'invertedReady')
      approx(d.angleDeg, 180, '200 mm 翻转到位角')
      assert.equal(d.vehicleZ, 0)
      assert.equal(d.onRail, true)
      assert.match(instance.getControls()[0].label, /下一步：逆序回转回上方/)
      assert.equal(instance.invoke('next').accepted, true)
      assert.equal(instance.debug().state, 'returning')
      instance.update(1.4)
      assert.equal(instance.debug().state, 'returning')
      assert.ok(instance.debug().angleDeg > 0 && instance.debug().angleDeg < 180)
      advance(instance, { until: (inst) => inst.debug().state !== 'returning', maxSteps: 100 })
      d = instance.debug()
      assert.equal(d.state, 'topReady')
      approx(d.angleDeg, 0, '200 mm 逆序回转回正角')
      assert.equal(d.vehicleZ, 0)
      assert.equal(d.onRail, true)
      assert.deepEqual(rail.position.toArray(), railPos0)
      assert.deepEqual(rail.quaternion.toArray(), railQuat0)
      assert.deepEqual(rig.position.toArray(), rigPos0)
    }
    instance.dispose()
  }
  assert.throws(
    () => buildPart('track-flip', { railLengthMm: PARTS_MIN_TRACK_LENGTH_MM - 1 }),
    (err) => err instanceof RangeError && /railLengthMm must be >= 200/.test(err.message)
  )
  assert.throws(() => buildPart('track-flip', { railLengthMm: Number.NaN }), RangeError)

  const vue = readWeb('src/views/PartsLibraryView.vue')
  assert.match(vue, /data-testid="track-length"/)
  assert.match(vue, /:min="lengthMin"/)
  assert.match(vue, /:max="Number\.isFinite\(lengthMax\) \? lengthMax : undefined"/)
  assert.match(vue, /TRACK_MODULES\[current\.value\.moduleId\]\?\.params\?\.length/)
  assert.match(vue, /lengthEditable = computed\(\(\) => selectedId\.value === 'track-flip' \|\| !!lengthDefinition\.value\)/)
  assert.match(vue, /@change="setTrackLength\(\$event\.target\.value\)"/)
})

test('直轨与切轨按各模块注册表的参数范围校验上下限，非有限值拒绝', () => {
  const registryParts = {
    'track-straight': 'straight',
    'track-translation': 'translation',
    'track-dual-transfer': 'dual-transfer',
    'track-rot90': 'rot90_single',
    'track-end-transfer': 'end-transfer',
    'track-lift': 'lift'
  }
  for (const [partId, moduleId] of Object.entries(registryParts)) {
    const specs = TRACK_MODULES[moduleId].params
    assert.ok(Object.keys(specs).length > 0, `${moduleId} 应有注册参数`)
    for (const [key, spec] of Object.entries(specs)) {
      for (const value of [spec.min, spec.max]) {
        const edge = buildPart(partId, { params: { [key]: value } })
        assert.equal(edge.getStatus().detail.length > 0, true)
        edge.dispose()
      }
      assert.throws(
        () => buildPart(partId, { params: { [key]: spec.min - 1 } }),
        (err) => err instanceof RangeError && err.message.includes(spec.label) && err.message.includes(`${spec.min}..${spec.max}`),
        `${partId}.${key} 低于下限`
      )
      assert.throws(
        () => buildPart(partId, { params: { [key]: spec.max + 1 } }),
        (err) => err instanceof RangeError && err.message.includes(spec.label) && err.message.includes(`${spec.min}..${spec.max}`),
        `${partId}.${key} 高于上限`
      )
      for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, 'abc']) {
        assert.throws(
          () => buildPart(partId, { params: { [key]: invalid } }),
          (err) => err instanceof TypeError && err.message.includes(spec.label),
          `${partId}.${key} 非有限值 ${String(invalid)}`
        )
      }
    }
  }
})

// ---------------------------------------------------------------- 导航与页面接入

test('工程、采集与公共设置各自注册，每个页面均有唯一的按需加载入口', async () => {
  const { pages, resolveRoute } = await import('../src/platform/navigation.js')
  assert.deepEqual(pages.filter(p => p.workspace.id === 'collector').map(p => p.key),
    ['monitor', 'history', 'files', 'rfid', 'debug', 'assistant'])
  assert.deepEqual(pages.filter(p => p.workspace.id === 'twin').map(p => p.key), ['designs', 'mapeditor', 'survey', 'mapbind', 'vehicles', 'signs', 'marks', 'equipment', 'parts', 'simulation', 'demo'])
  assert.deepEqual(pages.filter(p => p.workspace.id === 'settings').map(p => p.key), ['projects', 'protocol', 'plc', 'xpico', 'service', 'plugins', 'upgrade'])
  assert.equal(resolveRoute('#/plugins').page.group.id, 'settings-platform')
  for (const page of pages) {
    assert.equal(resolveRoute('#/' + page.key).page, page)
    assert.equal(typeof page.load, 'function')
    assert.ok(page.label && page.icon)
  }
  const app = readWeb('src/App.vue')
  assert.match(app, /defineAsyncComponent\(page.load\)/)
  assert.match(app, /<component :is="currentComponent" :key="pageKey"/)
  assert.match(readWeb('src/twin/workspace.js'), /import\('\.\.\/views\/PartsLibraryView\.vue'\)/)
})

test('页面：单个渲染器/场景/相机/控制器，含取景、自适应与卸载清理；探针只读', () => {
  const vue = readWeb('src/views/PartsLibraryView.vue')
  assert.equal((vue.match(/new THREE\.WebGLRenderer/g) || []).length, 1)
  assert.equal((vue.match(/new THREE\.Scene/g) || []).length, 1)
  assert.equal((vue.match(/new THREE\.PerspectiveCamera/g) || []).length, 1)
  assert.equal((vue.match(/new OrbitControls/g) || []).length, 1)
  assert.match(vue, /controls\.zoomToCursor = true/)
  assert.match(vue, /controls\.screenSpacePanning = true/)
  assert.match(vue, /controls\.minDistance = dist \* 0\.22/)
  assert.match(vue, /controls\.maxDistance = dist \* 4\.5/)
  assert.equal((vue.match(/new ResizeObserver/g) || []).length, 1)
  assert.match(vue, /new THREE\.Box3\(\)\.setFromObject\(instance\.root\)/)
  assert.match(vue, /resetView/)
  assert.match(vue, /toggleAutoRotate/)
  assert.match(vue, /requestAnimationFrame\(animate\)/)
  assert.match(vue, /cancelAnimationFrame\(raf\)/)
  assert.match(vue, /renderer\.dispose\(\)/)
  assert.match(vue, /controls\.dispose\(\)/)
  assert.match(vue, /resizeObserver\.disconnect\(\)/)
  assert.match(vue, /instance\.dispose\(\)/)
  assert.match(vue, /onBeforeUnmount\(/)
  // 页面不连接后端/调度/真实设备
  for (const forbidden of ['fetch(', 'EventSource', 'WebSocket', '/api/', 'store.js']) {
    assert.equal(vue.includes(forbidden), false, `部件库页面不应包含 ${forbidden}`)
  }
  // 标题、副标题、分类筛选
  assert.match(vue, /<h1 class="parts-title">部件库<\/h1>/)
  assert.match(vue, /纯前端模型演示，不连接设备/)
  assert.match(vue, /data-category="cat\.id"/)
  assert.match(vue, /data-part-id="part\.id"/)
})

// ---------------------------------------------------------------- 构建与释放

test('齿轮齿条直轨：销距、接缝、夹板与侧向啮合空间', () => {
  const part = buildPart('track-pin-rack')
  const root = part.root
  assert.equal(getPart(part.id).badge, 'static')
  assert.equal(part.isMoving(), false)
  assert.deepEqual(part.getControls(), [])
  const bounds = new THREE.Box3().setFromObject(root)
  approx(bounds.min.z / MM, -240, '轨道起点', 1e-4)
  approx(bounds.max.z / MM, 240, '轨道终点', 1e-4)
  const ray = new THREE.Raycaster()
  const direction = new THREE.Vector3(-1, 0, 0)
  let releases = 0
  for (const sign of [1, -1]) {
    const rack = named(root, sign > 0 ? 'rack-upper' : 'rack-lower')
    const pins = named(rack, 'vertical-pins')
    const ends = named(rack, 'pin-ends')
    assert.equal(pins.count, 40)
    assert.equal(ends.count, pins.count)
    pins.addEventListener('dispose', () => releases++)
    const box = new THREE.Box3().setFromObject(pins)
    const inner = new THREE.Box3().setFromObject(named(rack, 'inner-cheek'))
    const outer = new THREE.Box3().setFromObject(named(rack, 'outer-cheek'))
    approx(box.min.y, (sign > 0 ? inner : outer).max.y, '圆销底端接触下夹板')
    approx(box.max.y, (sign > 0 ? outer : inner).min.y, '圆销顶端接触上夹板')
    const origin = new THREE.Vector3(50 * MM, sign * 39 * MM, 0)
    for (let i = 0; i < pins.count; i++) {
      const shaft = new THREE.Matrix4(), cap = new THREE.Matrix4()
      pins.getMatrixAt(i, shaft)
      ends.getMatrixAt(i, cap)
      const z = -240 + 6 + i * 12
      assert.equal(shaft.elements[14], z, '两端半节距，连续对接')
      assert.equal(cap.elements[14], z)
      assert.equal(cap.elements[12], shaft.elements[12])
      origin.z = z * MM
      ray.set(origin, direction)
      const hit = ray.intersectObject(root)[0]
      assert.ok(hit?.object === pins, '侧向先接触对应行驶面的圆销')
      assert.equal(hit.instanceId, sign > 0 ? i : pins.count - i - 1)
      if (i + 1 < pins.count) {
        origin.z += 6 * MM
        ray.set(origin, direction)
        assert.equal(ray.intersectObject(root)[0]?.object.name, 'rack-spine', '销间开口直达背板')
      }
    }
  }
  part.dispose()
  part.dispose()
  assert.equal(releases, 2)
})

test('RFID：薄卡竖贴腹板外侧，长边沿轨且上下不穿过翼缘', () => {
  const preview = buildPart('attachment-rfid')
  const card = named(preview.root, 'rfid-card')
  const bounds = new THREE.Box3().setFromObject(card)
  const size = bounds.getSize(new THREE.Vector3()).multiplyScalar(180)
  approx(size.x, 0.8, '卡片厚度', 0.001)
  approx(size.y, 20, '卡片高度', 0.001)
  approx(size.z, 30, '沿轨长度', 0.001)
  const face = Math.max(RAIL_PROFILE.webWidth / 2, RAIL_PROFILE.webSlotOffset + RAIL_PROFILE.webSlotWidth / 2)
  approx(bounds.min.x, face + 0.15 / 180, '胶层外侧与卡片内侧贴合', 1e-6)
  assert.ok(bounds.min.y > RAIL_PROFILE.bottomFlangeY + RAIL_PROFILE.flangeThickness / 2)
  assert.ok(bounds.max.y < RAIL_PROFILE.topFlangeY - RAIL_PROFILE.flangeThickness / 2)
  assert.equal(preview.root.children[0].userData.anchor, 'rail-web')
  named(preview.root, 'rfid-label')
  preview.dispose()
})

test('二维码定位贴：30×20 mm 薄贴与 RFID 共用安装面，编号生成独立黑白码面并保留静区', () => {
  const rfid = buildPart('attachment-rfid')
  const qr = buildPart('attachment-qrcode')
  const rfidBounds = new THREE.Box3().setFromObject(named(rfid.root, 'rfid-card'))
  const qrBounds = new THREE.Box3().setFromObject(named(qr.root, 'qrcode-card'))
  assert.ok(rfidBounds.equals(qrBounds), '两类定位贴使用同一外形与安装面')
  assert.equal(qr.root.children[0].userData.anchor, 'rail-web')
  const label = named(qr.root, 'qrcode-label')
  const texture = label.material.map
  assert.ok(texture?.isDataTexture, '码面必须为编码纹理')
  assert.equal(texture.image.width, texture.image.height, '二维码保持正方形')
  assert.equal(texture.userData.payload, 'QR-000001')
  const { data, width } = texture.image
  const values = new Set()
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4
    values.add(data[p])
    if (x < 4 || y < 4 || x >= width - 4 || y >= width - 4) assert.equal(data[p], 255, '四周 4 模块静区')
  }
  assert.deepEqual([...values].sort((a, b) => a - b), [0, 255])
  const other = createTrackAttachment('qrcode', { id: '定位-000002', side: 'right' })
  const otherTexture = named(other, 'qrcode-label').material.map
  assert.equal(other.userData.positioningPayload, '定位-000002')
  assert.notDeepEqual(otherTexture.image.data, data, '编号改变须更新码面')
  assert.ok(new THREE.Box3().setFromObject(named(other, 'qrcode-card')).max.x < 0, '支持右侧安装')
  const resources = new Set()
  other.traverse((obj) => {
    if (obj.geometry) resources.add(obj.geometry)
    if (obj.material) resources.add(obj.material)
    if (obj.material?.map) resources.add(obj.material.map)
  })
  resources.forEach((resource) => resource.dispose())
  rfid.dispose()
  qr.dispose()
})

 test('Mark：两个台阶各长 30 mm，中央净缝 1 mm，底座插入顶部纵槽', () => {
  const preview = buildPart('attachment-mark')
  const first = new THREE.Box3().setFromObject(named(preview.root, 'mark-step-1'))
  const second = new THREE.Box3().setFromObject(named(preview.root, 'mark-step-2'))
  const base = new THREE.Box3().setFromObject(named(preview.root, 'mark-slot-base'))
  approx((first.max.z - first.min.z) * 180, 30, '前台阶沿轨长', 0.001)
  approx((second.max.z - second.min.z) * 180, 30, '后台阶沿轨长', 0.001)
  approx((second.min.z - first.max.z) * 180, 1, '真实净缝', 0.001)
  approx((base.max.z - base.min.z) * 180, 61, '码片总长', 0.001)
  approx(base.getCenter(new THREE.Vector3()).x, RAIL_PROFILE.flangeSlotOffset, '位于顶部槽横坐标')
  const top = RAIL_PROFILE.topFlangeY + RAIL_PROFILE.flangeThickness / 2
  assert.ok(base.min.y < top && first.max.y > top)
  approx(base.max.y, first.min.y, '插入底座与外露台阶相接')
  assert.equal(preview.root.children[0].userData.anchor, 'rail-top')
  preview.dispose()
})

test('漫反射传感器：有壳体、双窗口、安装通孔、调节件与金属接头，左右光轴均朝上', () => {
  const preview = buildPart('attachment-sensor')
  assert.equal(preview.root.children[0].userData.anchor, 'rail-side')
  for (const name of ['sensor-rail-clamp', 'sensor-bracket-arm', 'sensor-bracket-return',
    'sensor-front-window', 'sensor-emitter', 'sensor-receiver', 'sensor-lens-1', 'sensor-lens-2',
    'sensor-sensitivity-dial', 'sensor-status-led-1', 'sensor-status-led-2', 'sensor-connector', 'sensor-brand-label']) named(preview.root, name)
  const body = named(preview.root, 'sensor-body')
  approx(maxGeometrySizeMm(body, 'width'), 12, '窄型壳体宽')
  approx(maxGeometrySizeMm(body, 'height'), 28.5, '参考壳体高')
  approx(maxGeometrySizeMm(body, 'depth'), 9, '窄型壳体厚')
  const windowWidth = maxGeometrySizeMm(named(preview.root, 'sensor-front-window'), 'width')
  assert.ok(windowWidth < 12, '光学窗不能突出窄壳两侧')
  assert.equal(body.geometry.parameters.shapes.holes.length, 2, '安装孔必须是实际通孔')
  const left = named(preview.root, 'sensor-housing-assembly')
  const mirrored = createTrackAttachment('photoelectric', { side: 'right', id: 'PE-01' })
  const right = named(mirrored, 'sensor-housing-assembly')
  approx(right.position.x, -left.position.x, '右侧安装镜像')
  for (const assembly of [left, right]) {
    assembly.updateWorldMatrix(true, true)
    const opticalAxis = new THREE.Vector3(0, 0, 1).transformDirection(assembly.matrixWorld)
    approx(opticalAxis.x, 0, '光轴无侧向分量')
    approx(opticalAxis.y, 1, '发射接收光轴朝上')
    approx(opticalAxis.z, 0, '光轴无沿轨分量')
  }
  assert.equal(mirrored.userData.attachmentId, 'PE-01')
  assert.throws(() => createTrackAttachment('unknown'), /未知安装附件/)
  const disposable = new Set()
  mirrored.traverse((obj) => {
    if (obj.geometry) disposable.add(obj.geometry)
    if (obj.material?.map) disposable.add(obj.material.map)
    if (obj.material) disposable.add(obj.material)
  })
  disposable.forEach((resource) => resource.dispose())
  preview.dispose()
})

test('传感器向上光路：左右及旧图安装不被支架或翼缘遮挡，能照到经过的车头与车板', () => {
  for (const vehicleId of ['rgv-dual', 'rgv-single-head']) {
    const preview = buildPart(vehicleId)
    const vehicle = named(preview.root, vehicleId === 'rgv-dual' ? 'rcv-vehicle' : 'rgv-single-head-vehicle')
    for (const side of ['left', 'right']) {
      for (const anchor of ['rail-side', 'rail-underside']) {
        const attachment = createTrackAttachment('photoelectric', { side, anchor })
        preview.root.add(attachment)
        const assembly = named(attachment, 'sensor-housing-assembly')
        for (const yaw of [0, Math.PI / 3]) {
          preview.root.rotation.y = yaw
          for (const vehicleOffsetMm of [0, -110]) {
            vehicle.position.z = vehicleOffsetMm / 180
            preview.root.updateWorldMatrix(true, true)
            const direction = new THREE.Vector3(0, 0, 1).transformDirection(assembly.matrixWorld)
            for (const lensName of ['sensor-lens-1', 'sensor-lens-2']) {
              const lens = named(attachment, lensName)
              for (const [dx, dy] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
                const origin = assembly.localToWorld(lens.position.clone().add(new THREE.Vector3(dx, dy, 0.3).divideScalar(180)))
                const ray = new THREE.Raycaster(origin, direction, 0, 2)
                assert.equal(ray.intersectObject(attachment, true).length, 0, '上方无本体或支架遮光')
                const hits = ray.intersectObject(preview.root, true).filter(({ object }) => {
                  for (let current = object; current; current = current.parent) if (!current.visible) return false
                  return true
                })
                assert.ok(hits.length > 0, `${vehicleId}/${side}/${anchor} 应照到经过的小车`)
                let first = hits[0].object
                while (first && first !== vehicle) first = first.parent
                assert.equal(first, vehicle, '首先照到小车，而非轨道或支架')
              }
            }
          }
        }
        attachment.removeFromParent()
        const resources = new Set()
        attachment.traverse((obj) => {
          if (obj.geometry) resources.add(obj.geometry)
          if (obj.material) resources.add(obj.material)
          if (obj.material?.map) resources.add(obj.material.map)
        })
        resources.forEach((resource) => resource.dispose())
      }
    }
    preview.dispose()
  }
})

 test('附件安装示意可往返切换，保持附件原位并释放参照轨道与纹理', () => {
  for (const id of ['attachment-rfid', 'attachment-qrcode', 'attachment-mark', 'attachment-sensor']) {
    const preview = buildPart(id)
    const object = preview.root.children[0]
    const pose = object.position.toArray()
    assert.equal(preview.root.children.length, 1)
    assert.equal(preview.getControls()[0].label, '查看安装位置')
    assert.equal(preview.invoke('view-mount').accepted, true)
    const rail = named(preview.root, 'attachment-reference-rail')
    assert.deepEqual(object.position.toArray(), pose)
    assert.match(preview.getStatus().text, /轨道安装示意/)
    assert.equal(preview.getControls()[0].label, '只看附件')
    assert.equal(preview.isMoving(), false)
    let disposed = false
    rail.traverse((node) => node.geometry?.addEventListener('dispose', () => { disposed = true }))
    const textures = new Set()
    object.traverse((node) => { if (node.material?.map) textures.add(node.material.map) })
    let texturesDisposed = 0
    textures.forEach((texture) => texture.addEventListener('dispose', () => texturesDisposed++))
    assert.equal(preview.invoke('view-mount').accepted, true)
    assert.equal(rail.parent, null)
    assert.equal(preview.root.children.length, 1)
    preview.dispose()
    preview.dispose()
    assert.equal(disposed, true, '隐藏的参照轨道仍须释放')
    assert.equal(texturesDisposed, textures.size, '标签纹理必须释放')
  }
})

test('全部目录条目都能构建，且 dispose 幂等、释放全部几何与材质、脱离父节点', () => {
  for (const part of PARTS_CATALOG) {
    const instance = buildPart(part.id)
    assert.ok(instance.root?.isGroup, `${part.id} root 应为 Group`)
    assert.equal(typeof instance.dispose, 'function')
    const scene = new THREE.Scene()
    scene.add(instance.root)
    assert.equal(instance.root.parent, scene)

    const geometries = new Set()
    const materials = new Set()
    instance.root.traverse((obj) => {
      if (obj.geometry) geometries.add(obj.geometry)
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
      mats.forEach((m) => materials.add(m))
    })
    assert.ok(geometries.size > 0 && materials.size > 0, `${part.id} 应包含网格`)
    const geoDisposed = new Map([...geometries].map((g) => [g, 0]))
    const matDisposed = new Map([...materials].map((m) => [m, 0]))
    for (const g of geometries) g.addEventListener('dispose', () => geoDisposed.set(g, geoDisposed.get(g) + 1))
    for (const m of materials) m.addEventListener('dispose', () => matDisposed.set(m, matDisposed.get(m) + 1))

    assert.doesNotThrow(() => instance.dispose())
    assert.doesNotThrow(() => instance.dispose(), 'dispose 必须幂等')
    assert.equal(instance.root.parent, null, `${part.id} dispose 后应脱离父节点`)
    assert.equal(instance.root.children.length, 0, `${part.id} dispose 后根组应清空`)
    const missedGeo = [...geoDisposed.entries()].filter(([, n]) => n === 0)
    const missedMat = [...matDisposed.entries()].filter(([, n]) => n === 0)
    assert.equal(missedGeo.length, 0, `${part.id} 有 ${missedGeo.length} 个几何未释放`)
    assert.equal(missedMat.length, 0, `${part.id} 有 ${missedMat.length} 个材质未释放`)
  }
  assert.throws(() => buildPart('not-a-part'), /未知部件/)
})

test('静态模型：没有动作按钮，不移动；小车/载荷/轨道工厂对象与展示内容一致', () => {
  for (const id of ['rgv-dual', 'rgv-single-head', 'payload-pallet', 'track-straight', 'track-curve-left', 'track-curve-right', 'attachment-rfid', 'attachment-qrcode', 'attachment-mark', 'attachment-sensor']) {
    const instance = buildPart(id)
    assert.deepEqual(instance.getControls().map((control) => control.id), id.startsWith('attachment-') ? ['view-mount'] : [], `${id} 仅允许查看操作`)
    assert.equal(instance.isMoving(), false)
    assert.equal(instance.invoke('anything').accepted, false)
    const status = instance.getStatus()
    assert.ok(status.text.length > 0 && status.detail.length > 0)
    assert.match(status.text + status.detail, /静态|已挂载|双头|单车头|共享注册表/)
    instance.dispose()
  }
  const dual = buildPart('rgv-dual')
  assert.equal(countNamed(dual.root, 'rcv-vehicle'), 1)
  assert.equal(countNamed(dual.root, 'parts-static-rail'), 1)
  dual.dispose()

  const single = buildPart('rgv-single-head')
  assert.equal(countNamed(single.root, 'rgv-single-head-vehicle'), 1)
  assert.equal(countNamed(single.root, 'rcv-vehicle'), 0)
  single.dispose()

  const payload = buildPart('payload-pallet')
  assert.equal(countNamed(payload.root, 'payload-pallet'), 1, '托盘载荷挂在双头车 payloadMount 上')
  assert.equal(countNamed(payload.root, 'rcv-vehicle'), 1)
  const cargo = payload.root.getObjectByName('cargo')
  assert.ok(cargo, '双头车内置货箱组应存在但隐藏')
  assert.equal(cargo.visible, false, '挂载托盘载荷后内置货箱必须隐藏')
  payload.dispose()

  const straight = buildPart('track-straight')
  assert.equal(straight.root.children.length, 1)
  straight.dispose()
})

test('倒吊天车：轨车同向倒置，平板底面挂点正向朝上，四带始终从卷筒切点接至夹座', () => {
  const instance = buildPart('rgv-suspended')
  const { root } = instance
  const bounds = (obj) => new THREE.Box3().setFromObject(obj)
  const pos = (obj) => obj.getWorldPosition(new THREE.Vector3())
  const rail = named(root, 'overhead-rail')
  const car = named(root, 'rcv-vehicle')
  const plate = named(root, 'hoist-mounting-plate')
  const mount = named(root, 'suspended-payload-mount')
  const belts = root.getObjectsByProperty('name', 'hoist-belt')
  const drums = root.getObjectsByProperty('name', 'hoist-drum')
  const clamps = root.getObjectsByProperty('name', 'hoist-clamp')
  root.updateMatrixWorld(true)
  const shell = named(root, 'suspended-housing')
  assert.equal(countNamed(shell, 'suspended-head'), 4, '两对走行罩')
  assert.equal(countNamed(shell, 'housing-status-light'), 2)
  assert.equal(countNamed(shell, 'lamp-halo'), 4, '两侧蓝灯和竖向绿灯均保留光晕')
  for (const label of ['lamp-legend', 'fleet-number-010', 'housing-emblem']) {
    assert.equal(countNamed(root, label), 0, '车身和灯旁不显示文字、编号或标志')
  }
  assert.doesNotMatch(getPart('rgv-suspended').description, /010/)
  assert.equal(countNamed(shell, 'hoist-guide'), 4)
  assert.equal(named(shell, 'hoist-bottom').geometry.parameters.shapes.holes.length, 4)
  assert.equal(plate.material.color.getHex(), 0x202126)
  assert.equal(named(root, 'plate-indicators').children.length, 9)
  for (const belt of belts) {
    assert.equal(belt.children[0].material.color.getHex(), 0xffffff, '现场白色皮带')
    const p = pos(belt)
    // 只投射实际带段，卷筒切点以上的顶盖本来就应当封闭。
    const length = bounds(belt).max.y - bounds(belt).min.y
    for (const dz of [-HOIST.beltWidth / 2, 0, HOIST.beltWidth / 2]) {
      const origin = new THREE.Vector3(p.x, p.y - length, p.z + dz * MM)
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 1, 0), 0, length)
      assert.equal(ray.intersectObject(shell, true).length, 0, '出带口不穿机罩')
    }
  }
  assert.ok(bounds(named(root, 'hoist-drive')).min.y > bounds(named(root, 'hoist-bottom')).max.y, '驱动位于底盖上方')
  assert.equal(countNamed(root, 'hoist-motor'), 1)
  assert.equal(countNamed(root, 'hoist-shaft'), 2)
  assert.equal(countNamed(root, 'cargo'), 0)
  assert.equal(mount.children.length, 0)
  for (const items of [belts, drums, clamps]) assert.equal(items.length, 4)
  for (const node of [rail, car]) approx(new THREE.Vector3(0, 1, 0).transformDirection(node.matrixWorld).y, -1, '安装姿态倒吊')
  approx(new THREE.Vector3(0, 1, 0).transformDirection(mount.matrixWorld).y, 1, '后续箱体保持正向')
  const size = bounds(plate).getSize(new THREE.Vector3()).multiplyScalar(1 / MM)
  approx(size.x, 228, '板宽', 0.001)
  approx(size.y, 22, '板厚', 0.001)
  approx(size.z, 450, '板长', 0.001)
  assert.equal(plate.geometry.parameters.shapes.holes.length, 10)
  const motor = named(root, 'hoist-motor')
  const motorOrigin = pos(motor)
  const frame = instance.getFrameBox(bounds(root))
  const check = () => {
    root.updateMatrixWorld(true)
    approx(pos(motor).distanceTo(motorOrigin), 0, '电机留在车上')
    approx(pos(mount).y, bounds(plate).min.y, '挂点贴合板底')
    approx(bounds(shell).min.y - bounds(plate).max.y, instance.getStatus().progress * HOIST.travel * MM, '实际板面间距等于下放量')
    approx(instance.getFrameBox(bounds(root)).min.y, frame.min.y, '重置视角包含全部行程')
    for (const belt of belts) {
      const top = pos(belt)
      const sameCorner = (node) => Math.sign(pos(node).x) === Math.sign(top.x) && Math.sign(pos(node).z) === Math.sign(top.z)
      const clamp = clamps.find(sameCorner), drum = drums.find(sameCorner)
      approx(bounds(belt).max.y, pos(drum).y, '出带高度')
      approx(Math.abs(top.x - pos(drum).x), HOIST.drumRadius * MM, '出带切线')
      approx(top.z, pos(drum).z, '扁带与卷筒中心对齐')
      approx(top.x, pos(clamp).x, '带端横向对齐')
      approx(top.z, pos(clamp).z, '带端纵向对齐')
      approx(bounds(belt).min.y, bounds(clamp).max.y, '带端贴合夹座')
      approx(bounds(clamp).min.y, bounds(plate).max.y, '夹座贴合板面')
      approx(drum.rotation.z, -Math.sign(top.x) * instance.getStatus().progress * HOIST.travel / HOIST.drumRadius, '两侧卷筒反向同步')
    }
  }
  check()
  instance.invoke('raise')
  advance(instance)
  check()
  const up = pos(mount)
  const floor = named(shell, 'hoist-bottom')
  approx(bounds(plate).max.y, bounds(floor).min.y, '收起后板面贴底盖，零位没有悬空间隙')
  for (const clamp of clamps) {
    const { min, max } = bounds(clamp)
    const guide = shell.getObjectsByProperty('name', 'hoist-guide').find(g =>
      Math.abs(pos(g).x - pos(clamp).x) < 1e-6 && Math.abs(pos(g).z - pos(clamp).z) < 1e-6)
    approx(bounds(guide).min.y - max.y, MM, '夹座上方留 1 mm，导向框不碰夹座')
    // 从底盖外向上穿过夹座包围盒四角，确保四个真实开孔都能容纳夹座。
    for (const x of [min.x, max.x]) for (const z of [min.z, max.z]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, min.y - MM, z), new THREE.Vector3(0, 1, 0), 0, max.y - min.y + MM)
      assert.equal(ray.intersectObject(shell, true).length, 0, '夹座完全进入槽内且不穿模')
    }
  }
  for (const belt of belts) assert.ok(bounds(belt).min.y > bounds(floor).min.y, '白带完全收入底盖')
  assert.ok(bounds(plate).max.y < bounds(named(root, 'hoist-drive')).min.y)
  instance.invoke('lower')
  for (let step = 0; step < 30; step++) { instance.update(0.1); check() }
  approx(up.y - pos(mount).y, 240 * MM, '挂点全行程')
  instance.dispose()
})

test('天车逐台设置行程和下放高度，匀速升降、动态调速、手动定位及越界拒绝', () => {
  const a = buildPart('rgv-suspended', { params: { travel: 1200, hoist: 400, speed: 200 } })
  const b = buildPart('rgv-suspended', { params: {} })
  const state = () => a.getStatus().hoistSettings
  const plate = named(a.root, 'hoist-mounting-plate')
  const top = () => { a.root.updateMatrixWorld(true); return new THREE.Box3().setFromObject(plate).max.y }
  const y = top()
  a.invoke('lower'); a.update(0.5)
  approx(state().hoist, 500, '0.5 秒走 100 mm')
  a.setHoist({ speed: 350 }); a.update(2)
  assert.equal(a.isMoving(), false)
  approx((y - top()) / MM, 800, '真实板面随行程下放超过 240 mm')
  assert.equal(a.getStatus().progress, 1)
  const frame = a.getFrameBox(new THREE.Box3().setFromObject(a.root))
  a.setHoist({ hoist: 0 })
  approx((top() - y) / MM, 400, '手动设置回零')
  approx(a.getFrameBox(new THREE.Box3().setFromObject(a.root)).min.y, frame.min.y, '取景含完整行程')
  a.setHoist({ travel: 60, hoist: 20, speed: 40 }); a.invoke('raise'); a.update(0.25)
  approx(state().hoist, 10, '缩短行程后按配置速度上升')
  for (const invalid of [{ travel: 9 }, { speed: 0 }, { speed: NaN }, { hoist: -1 }, { hoist: 61 }, { travel: Infinity }]) {
    assert.throws(() => a.setHoist(invalid), RangeError)
    assert.deepEqual(state(), { travel: 60, hoist: 10, speed: 40 })
  }
  assert.deepEqual(b.getStatus().hoistSettings, { travel: 240, hoist: 0, speed: 80 })
  a.dispose(); b.dispose()
})

test('天车安装板可暂停、续行和中途反向，到位后禁止重复收放', () => {
  const instance = buildPart('rgv-suspended')
  const progress = () => instance.getStatus().progress
  assert.equal(instance.invoke('pause').accepted, false)
  assert.equal(instance.invoke('raise').accepted, true)
  instance.update(0.6)
  assert.equal(instance.invoke('pause').accepted, true)
  const held = progress()
  instance.update(10)
  assert.equal(progress(), held)
  assert.equal(instance.isMoving(), false)
  assert.equal(instance.invoke('pause').accepted, true)
  instance.update(0.2)
  assert.ok(progress() < held)
  const turning = progress()
  assert.equal(instance.invoke('lower').accepted, true)
  assert.equal(progress(), turning)
  instance.update(0.15)
  assert.ok(progress() > turning)
  advance(instance)
  assert.equal(progress(), 1)
  assert.equal(instance.invoke('lower').accepted, false)
  instance.invoke('raise')
  advance(instance)
  assert.equal(progress(), 0)
  assert.equal(instance.invoke('raise').accepted, false)
  instance.dispose()
})

// ---------------------------------------------------------------- 切换类轨道动作

test('rotation-left / rotation-right：A 口 ↔ B 口平滑切换，到位后禁用重复触发', () => {
  for (const id of ['track-rotation-left', 'track-rotation-right']) {
    const instance = buildPart(id)
    assert.match(instance.getStatus().text, /A 口（直行）/)
    assert.deepEqual(instance.getControls().map((c) => c.id), ['to-a', 'to-b'])
    assert.equal(instance.getControls().find((c) => c.id === 'to-a').disabled, true)
    assert.equal(instance.getControls().find((c) => c.id === 'to-b').disabled, false)

    assert.equal(instance.invoke('to-b').accepted, true)
    assert.equal(instance.isMoving(), true)
    assert.equal(instance.invoke('to-b').accepted, false, '已在切向 B 口时不得重复触发')
    instance.update(0.25)
    const mid = instance.getStatus()
    assert.match(mid.text, /切换中 → B 口（分支）/)
    assert.ok(mid.progress > 0 && mid.progress < 1, `中间进度应在 (0,1)，实际 ${mid.progress}`)

    advance(instance, { until: (inst) => !inst.isMoving() })
    assert.match(instance.getStatus().text, /停在 B 口（分支）/)
    assert.match(instance.getStatus().detail, /分支 B 口抬起/)
    assert.equal(instance.getControls().find((c) => c.id === 'to-b').disabled, true)
    assert.equal(instance.getControls().find((c) => c.id === 'to-a').disabled, false)
    assert.equal(instance.invoke('to-b').accepted, false)

    assert.equal(instance.invoke('to-a').accepted, true)
    advance(instance, { until: (inst) => !inst.isMoving() })
    assert.match(instance.getStatus().text, /停在 A 口（直行）/)
    assert.match(instance.getStatus().detail, /直行 A 口抬起/)
    instance.dispose()
  }
})

test('平移、双轨平移、单轨旋转和端头切轨在两车位之间平滑切换并停稳', () => {
  const cases = [
    { id: 'track-dual-transfer', a: '1 号位', b: '2 号位', toA: 'to-a', toB: 'to-b', detailB: /主轨对接支轨，副轨接通主干道/, detailA: /主轨接通主干道/ },
    { id: 'track-translation', a: 'A 车位（−X 线）', b: 'B 车位（+X 线）', toA: 'to-a', toB: 'to-b', detailB: /\+486\.1 mm/, detailA: /-486\.1 mm/ },
    { id: 'track-rot90', a: '0°（沿 X 轴）', b: '90°（沿 Z 轴）', toA: 'to-0', toB: 'to-90', detailB: /转角 90\.0°/, detailA: /转角 0\.0°/ },
    { id: 'track-end-transfer', a: '1 号位（−X）', b: '2 号位（+X）', toA: 'to-a', toB: 'to-b', detailB: /\+125\.0 mm/, detailA: /-125\.0 mm/ }
  ]
  for (const c of cases) {
    const instance = buildPart(c.id)
    assert.match(instance.getStatus().text, new RegExp(c.a.replace(/[()（）]/g, '.')))
    assert.match(instance.getStatus().detail, c.detailA)
    assert.equal(instance.isMoving(), false)
    assert.equal(instance.invoke('nope').accepted, false)

    assert.equal(instance.invoke(c.toB).accepted, true)
    assert.equal(instance.isMoving(), true)
    assert.equal(instance.invoke(c.toB).accepted, false, `${c.id} 重复触发应被忽略`)
    instance.update(0.2)
    const mid = instance.getStatus()
    assert.match(mid.text, /切换中 → /)
    assert.ok(mid.progress > 0 && mid.progress < 1)

    advance(instance, { until: (inst) => !inst.isMoving() })
    assert.match(instance.getStatus().text, new RegExp(c.b.replace(/[()（）]/g, '.')))
    assert.match(instance.getStatus().detail, c.detailB)
    assert.equal(instance.getControls().find((x) => x.id === c.toB).disabled, true)

    // 中途反向也允许：从 B 位切回 A 位
    assert.equal(instance.invoke(c.toA).accepted, true)
    advance(instance, { until: (inst) => !inst.isMoving() })
    assert.match(instance.getStatus().text, new RegExp(c.a.replace(/[()（）]/g, '.')))
    assert.match(instance.getStatus().detail, c.detailA)
    instance.dispose()
  }
})

test('translation 与 end-transfer 共享同一横移动作和模型工厂，默认尺寸保持差异', async () => {
  const { createTranslationTrack } = await import('../src/components/track-models/translationTrack.js')
  const { createEndTransferTrack } = await import('../src/components/track-models/endTransferTrack.js')
  const full = createTranslationTrack(RAIL_PROFILE)
  const end = createEndTransferTrack(RAIL_PROFILE)
  assert.equal(full.pitch, 400)
  assert.equal(full.length, 1380)
  assert.equal(full.opening, 1000)
  assert.equal(end.pitch, 250)
  assert.equal(end.length, 470)
  assert.equal(end.opening, 470)
  assert.equal(full.group.getObjectByName('moving-rail')?.isGroup, true)
  assert.equal(end.group.getObjectByName('moving-rail')?.isGroup, true)
  const module = TRACK_MODULES['end-transfer']
  assert.deepEqual(module.actions.map((action) => action.id), ['translate'])
  assert.equal(module.interlocks[0].id, TRACK_MODULES.translation.interlocks[0].id)
  full.setProgress(1)
  end.setProgress(1)
  assert.ok(Math.abs(full.group.getObjectByName('moving-rail').position.x - 400 / 360) < 1e-9)
  assert.ok(Math.abs(end.group.getObjectByName('moving-rail').position.x - 250 / 360) < 1e-9)
  for (const model of [full, end]) {
    const geometry = new Set()
    model.group.traverse((obj) => { if (obj.geometry) geometry.add(obj.geometry) })
    geometry.forEach((item) => item.dispose())
    model.group.traverse((obj) => obj.material?.dispose?.())
  }
})

test('lift：载车可见，上位/下位可直接升降（无需人工放车），行程 700 mm / 2.8 s', () => {
  const instance = buildPart('track-lift')
  const vehicle = instance.root.getObjectByName('lift-sim-vehicle')
  assert.ok(vehicle, '提升轨应带模拟车')
  assert.equal(vehicle.visible, true, '模拟车必须可见')
  assert.match(instance.getStatus().text, /上位（载车）/)
  assert.equal(instance.getControls().find((c) => c.id === 'to-upper').disabled, true)
  assert.equal(instance.getControls().find((c) => c.id === 'to-lower').disabled, false)

  assert.equal(instance.invoke('to-lower').accepted, true)
  assert.equal(instance.isMoving(), true)
  assert.equal(instance.invoke('to-lower').accepted, false)
  instance.update(1.4)
  assert.match(instance.getStatus().text, /切换中 → 下位（载车）/)
  assert.ok(instance.getStatus().progress > 0.4 && instance.getStatus().progress < 0.6, `半程进度约 0.5，实际 ${instance.getStatus().progress}`)

  const steps = advance(instance, { until: (inst) => !inst.isMoving() })
  assert.ok(steps * 0.05 <= 2.9, `下降应在 2.8 s 左右完成，实际步数 ${steps}`)
  assert.match(instance.getStatus().text, /下位（载车）/)
  assert.equal(vehicle.visible, true, '下降后模拟车仍可见')
  const assembly = instance.root.getObjectByName('lift-moving-assembly')
  assert.ok(Math.abs(assembly.position.y - (-700 * 0.005555555555555556)) < 1e-6, `下位位移应为 −700 mm，实际 ${assembly.position.y}`)

  // 空轨/载车均可直接上升，无需复位或人工放车
  assert.equal(instance.invoke('to-upper').accepted, true)
  advance(instance, { until: (inst) => !inst.isMoving() })
  assert.match(instance.getStatus().text, /上位（载车）/)
  assert.ok(Math.abs(assembly.position.y) < 1e-9)
  instance.dispose()
})

// ---------------------------------------------------------------- 载荷动作

test('three_axis：三轴动作开关驱动 axes 往复并停止', () => {
  const instance = buildPart('payload-three-axis')
  assert.match(instance.getStatus().text, /三轴静止/)
  assert.equal(instance.isMoving(), false)
  assert.deepEqual(instance.getControls().map((c) => [c.id, c.label, c.disabled]), [['demo-toggle', '三轴动作', false]])
  const before = instance.getStatus().detail

  assert.equal(instance.invoke('demo-toggle').accepted, true)
  assert.equal(instance.isMoving(), true)
  assert.match(instance.getStatus().text, /三轴往复演示中/)
  assert.equal(instance.getControls()[0].label, '停止三轴动作')
  assert.equal(instance.getControls()[0].tone, 'active')
  instance.update(0.4)
  const moved = instance.getStatus().detail
  assert.notEqual(moved, before, '演示时 axes 读数应变化')
  assert.match(moved, /X -?\d+ mm · Y -?\d+ mm · Z -?\d+ mm/)

  assert.equal(instance.invoke('demo-toggle').accepted, true)
  assert.equal(instance.isMoving(), false)
  assert.match(instance.getStatus().text, /三轴静止/)
  assert.equal(instance.getStatus().detail, moved, '停止后保持当前姿态')
  instance.dispose()
})

test('lift_dual_belt：升降、皮带正反转和停止', () => {
  const instance = buildPart('payload-lift-dual-belt')

  assert.match(instance.getStatus().text, /顶升：下降位 · 皮带：停止/)
  const ids = instance.getControls().map((c) => c.id)
  assert.deepEqual(ids, ['lift-toggle', 'belt-forward', 'belt-reverse', 'belt-stop'])
  assert.equal(instance.getControls().find((c) => c.id === 'belt-stop').disabled, true)
  assert.equal(instance.isMoving(), false)

  // 顶升：toggleLift → 目标 LIFT_MAX，平滑上升
  assert.equal(instance.invoke('lift-toggle').accepted, true)
  assert.equal(instance.isMoving(), true)
  assert.match(instance.getControls()[0].label, /下降到最低位/)
  instance.update(0.2)
  assert.match(instance.getStatus().text, /顶升：顶升中 · 皮带：停止/)
  advance(instance, { until: (inst) => !inst.isMoving() })
  assert.match(instance.getStatus().text, /顶升：顶升位 · 皮带：停止/)
  assert.match(instance.getStatus().detail, /顶升高度 100%/)

  // 皮带正转
  assert.equal(instance.invoke('belt-forward').accepted, true)
  assert.equal(instance.isMoving(), true)
  assert.equal(instance.getControls().find((c) => c.id === 'belt-forward').disabled, true)
  assert.equal(instance.invoke('belt-forward').accepted, true, '重复点击正转不改变方向')
  instance.update(0.3)
  assert.match(instance.getStatus().text, /皮带：正转/)
  assert.equal(instance.isMoving(), true, '皮带持续运转时保持 moving，RAF 继续驱动')

  // 皮带反转
  assert.equal(instance.invoke('belt-reverse').accepted, true)
  assert.match(instance.getStatus().text, /皮带：反转/)
  assert.equal(instance.getControls().find((c) => c.id === 'belt-reverse').disabled, true)

  // 皮带停止
  assert.equal(instance.invoke('belt-stop').accepted, true)
  assert.match(instance.getStatus().text, /皮带：停止/)
  assert.equal(instance.isMoving(), false)

  // 下降回最低位
  assert.equal(instance.invoke('lift-toggle').accepted, true)
  assert.match(instance.getControls()[0].label, /顶升到最高位/)
  advance(instance, { until: (inst) => !inst.isMoving() })
  assert.match(instance.getStatus().text, /顶升：下降位 · 皮带：停止/)
  assert.match(instance.getStatus().detail, /顶升高度 0%/)
  assert.equal(instance.isMoving(), false)
  instance.dispose()
})

// ---------------------------------------------------------------- 翻转轨

test('flip：工字轨与小车同组绕纵向 Z 轴同步原位翻转并逆序回转（手动逐步状态机）', () => {
  const instance = buildPart('track-flip')
  const d0 = instance.debug()
  assert.equal(d0.state, 'topReady')
  assert.equal(d0.direction, 1)
  assert.equal(d0.vehicleZ, 0)
  assert.equal(d0.onRail, true)
  assert.equal(d0.railFixed, true, '表示单轨有效，不再表达轨道静止')
  assert.match(instance.getStatus().text, /工字轨上方/)
  assert.match(instance.getStatus().detail, /滚转 \+0\.0°/)
  assert.equal(instance.isMoving(), false)

  // 结构：只有一根工字轨，且轨道和小车均在旋转 rig 下
  assert.equal(countNamed(instance.root, 'single-flipping-i-rail'), 1, '只能有一根工字轨')
  assert.equal(countNamed(instance.root, 'flip-rail-and-vehicle-roll-about-Z'), 1)
  const rail = instance.root.getObjectByName('single-flipping-i-rail')
  const rig = instance.root.getObjectByName('flip-rail-and-vehicle-roll-about-Z')
  const flipRoot = instance.root.getObjectByName('flip-track-single-flipping-rail')
  assert.equal(rail.parent, rig, '工字轨属于同步翻转 rig')
  assert.equal(rig.parent, flipRoot, 'rig 属于翻转轨根组')
  const railPos0 = rail.position.toArray()
  const railQuat0 = rail.quaternion.toArray()
  const rigPos0 = rig.position.toArray()

  // 初始按钮：下一步为翻转；正/反转可用；重复触发保护
  assert.deepEqual(instance.getControls().map((c) => c.id), ['next', 'flip-forward', 'flip-reverse', 'auto', 'reset'])
  assert.match(instance.getControls()[0].label, /下一步：翻转 180°/)
  assert.equal(instance.getControls().find((c) => c.id === 'flip-forward').disabled, false)
  assert.equal(instance.getControls().find((c) => c.id === 'flip-reverse').disabled, false)

  // 1) START_FLIP
  assert.equal(instance.invoke('next').accepted, true)
  let d = instance.debug()
  assert.equal(d.state, 'flipping')
  assert.equal(instance.isMoving(), true)
  assert.equal(instance.invoke('next').accepted, false, '运动中不得重复触发下一步')
  assert.equal(instance.getControls().find((c) => c.id === 'next').disabled, true)
  assert.equal(instance.getControls().find((c) => c.id === 'flip-reverse').disabled, true)
  assert.equal(instance.getControls().find((c) => c.id === 'auto').disabled, true)
  assert.equal(instance.invoke('flip-reverse').accepted, false, '运动中不得切换转向')

  instance.update(1.4)
  d = instance.debug()
  assert.equal(d.state, 'flipping')
  assert.ok(d.angleDeg > 0 && d.angleDeg < 180, `翻转中角度应在 (0,180)，实际 ${d.angleDeg}`)
  assert.deepEqual(rail.position.toArray(), railPos0, '翻转中工字轨在 rig 内局部位置不变')
  assert.deepEqual(rail.quaternion.toArray(), railQuat0, '翻转中工字轨在 rig 内局部姿态不变')
  assert.ok(Math.abs(rail.getWorldQuaternion(new rail.quaternion.constructor()).z) > 0.01, '工字轨世界姿态随 rig 翻转')
  assert.deepEqual(rig.position.toArray(), rigPos0, 'rig 原点固定在工字轨截面中心轴')
  assert.ok(Math.abs(rig.quaternion.z) > 0.01 && Math.abs(rig.quaternion.x) < 1e-9 && Math.abs(rig.quaternion.y) < 1e-9, '旋转只绕纵向 Z 轴（四元数只有 z 分量）')
  assert.match(instance.getStatus().text, /翻转中（工字轨上方 → 工字轨下方）/)

  advance(instance, { until: (inst) => inst.debug().state !== 'flipping', maxSteps: 100 })
  d = instance.debug()
  assert.equal(d.state, 'invertedReady')
  assert.ok(Math.abs(d.angleDeg - 180) < 1e-9)
  assert.equal(d.vehicleZ, 0)
  assert.equal(d.attached, true)
  assert.match(instance.getStatus().text, /工字轨下方 · 倒挂到位（夹持）/)
  assert.match(instance.getStatus().detail, /滚转 \+180\.0°/)
  assert.equal(instance.isMoving(), false)
  assert.deepEqual(rail.position.toArray(), railPos0)
  assert.deepEqual(rail.quaternion.toArray(), railQuat0)

  // 2) 翻转到位后直接原位逆序回转：不进入轨下送出/回座
  assert.match(instance.getControls()[0].label, /下一步：逆序回转回上方/)
  assert.equal(instance.invoke('next').accepted, true)
  d = instance.debug()
  assert.equal(d.state, 'returning')
  assert.equal(instance.isMoving(), true)
  assert.equal(instance.getControls().find((c) => c.id === 'next').disabled, true)
  assert.equal(instance.getControls().find((c) => c.id === 'auto').disabled, true)
  assert.match(instance.getStatus().text, /逆序回转中（工字轨下方 → 工字轨上方）/)

  instance.update(1.4)
  d = instance.debug()
  assert.equal(d.state, 'returning')
  assert.ok(d.angleDeg > 0 && d.angleDeg < 180, `逆序回转中角度应在 (0,180)，实际 ${d.angleDeg}`)
  assert.equal(d.vehicleZ, 0)
  assert.equal(d.onRail, true)
  assert.match(instance.getStatus().detail, /夹持锁定/)
  assert.match(instance.getStatus().detail, /正向 \+180°（经 \+X 侧） · 轨长 520\.8 mm/)
  assert.deepEqual(rail.position.toArray(), railPos0, '逆序回转中工字轨在 rig 内局部位置不变')
  assert.deepEqual(rail.quaternion.toArray(), railQuat0, '逆序回转中工字轨在 rig 内局部姿态不变')
  assert.deepEqual(rig.position.toArray(), rigPos0, '逆序回转中 rig 原点保持固定')
  assert.ok(Math.abs(rig.quaternion.z) > 0.01 && Math.abs(rig.quaternion.x) < 1e-9 && Math.abs(rig.quaternion.y) < 1e-9, '逆序回转仍只绕纵向 Z 轴')
  assert.ok(Math.abs(rail.getWorldQuaternion(new THREE.Quaternion()).z) > 0.01, '逆序回转中工字轨世界姿态随 rig 变化')

  advance(instance, { until: (inst) => inst.debug().state !== 'returning', maxSteps: 100 })
  d = instance.debug()
  assert.equal(d.state, 'topReady')
  assert.ok(Math.abs(d.angleDeg) < 1e-9)
  assert.equal(d.vehicleZ, 0)
  assert.equal(d.onRail, true)
  assert.equal(instance.isMoving(), false)
  assert.match(instance.getStatus().text, /工字轨上方 · 待命/)
  assert.match(instance.getStatus().detail, /滚转 \+0\.0° · 小车位置 0\.0 mm/)
  assert.match(instance.getStatus().detail, /轨长 520\.8 mm/)
  assert.deepEqual(rail.position.toArray(), railPos0)
  assert.deepEqual(rail.quaternion.toArray(), railQuat0)
  assert.deepEqual(rig.position.toArray(), rigPos0)
  approx(rig.quaternion.z, 0, '回到上方后 rig 回转归零')
  assert.equal(instance.getStatus().warning, '')

  instance.dispose()
})

test('flip：自动演示一次完成原位往返（上方→下方→逆序回转→上方）', () => {
  const instance = buildPart('track-flip')
  assert.equal(instance.invoke('auto').accepted, true)
  assert.equal(instance.debug().state, 'flipping')
  assert.equal(instance.isMoving(), true)
  assert.equal(instance.getControls().find((c) => c.id === 'auto').disabled, true)
  assert.match(instance.getControls()[0].label, /暂停自动演示/)
  assert.equal(instance.invoke('next').accepted, false, '自动演示中不响应单步')

  const seen = new Set()
  let minZ = 0
  let maxAbsAngle = 0
  for (let i = 0; i < 600 && instance.isMoving(); i += 1) {
    instance.update(0.05)
    const d = instance.debug()
    seen.add(d.state)
    minZ = Math.min(minZ, d.vehicleZ)
    maxAbsAngle = Math.max(maxAbsAngle, Math.abs(d.angleDeg))
  }
  assert.equal(instance.isMoving(), false, '自动演示应自行结束')
  const d = instance.debug()
  assert.equal(d.state, 'topReady')
  assert.equal(d.autoRun, false)
  assert.equal(d.vehicleZ, 0)
  assert.ok(Math.abs(d.angleDeg) < 1e-9)
  assert.equal(minZ, 0, '原位翻转不应产生轨下送出位移')
  assert.ok(Math.abs(maxAbsAngle - 180) < 1e-9, '自动演示应完成 180° 翻转')
  for (const state of ['flipping', 'invertedReady', 'returning', 'topReady']) {
    assert.ok(seen.has(state), `自动演示未经过状态 ${state}`)
  }
  for (const state of seen) {
    assert.ok(['flipping', 'invertedReady', 'returning', 'topReady'].includes(state), `自动演示不应进入轨下送出/回座状态：${state}`)
  }
  assert.match(instance.getControls()[0].label, /下一步：翻转 180°/)
  assert.match(instance.getStatus().detail, /轨长 520\.8 mm/)
  assert.equal(instance.getStatus().warning, '')
  instance.dispose()
})

test('flip：正转 +180° / 反转 −180°（相反转向、同一根固定轨），复位随时可用', () => {
  const forward = buildPart('track-flip')
  assert.equal(forward.invoke('flip-forward').accepted, true)
  assert.equal(forward.debug().direction, 1)
  advance(forward, { until: (inst) => inst.debug().state !== 'flipping', maxSteps: 100 })
  assert.ok(Math.abs(forward.debug().angleDeg - 180) < 1e-9)
  assert.equal(forward.invoke('reset').accepted, true)
  assert.equal(forward.debug().state, 'topReady')
  assert.ok(Math.abs(forward.debug().angleDeg) < 1e-9)
  assert.equal(forward.isMoving(), false)
  forward.dispose()

  const reverse = buildPart('track-flip')
  assert.equal(reverse.invoke('flip-reverse').accepted, true)
  assert.equal(reverse.debug().direction, -1)
  assert.equal(reverse.debug().state, 'flipping')
  reverse.update(1.4)
  assert.ok(reverse.debug().angleDeg < 0 && reverse.debug().angleDeg > -180, `反向翻转中角度应为负，实际 ${reverse.debug().angleDeg}`)
  advance(reverse, { until: (inst) => inst.debug().state !== 'flipping', maxSteps: 100 })
  const dr = reverse.debug()
  assert.equal(dr.state, 'invertedReady')
  assert.ok(Math.abs(dr.angleDeg + 180) < 1e-9, `反向翻转到位应为 −180°，实际 ${dr.angleDeg}`)
  assert.match(reverse.getStatus().detail, /反向 −180°/)
  // 倒挂后仍只有一根固定轨
  assert.equal(countNamed(reverse.root, 'single-flipping-i-rail'), 1)
  // 复位：回到工字轨上方待命
  assert.equal(reverse.invoke('reset').accepted, true)
  assert.equal(reverse.debug().state, 'topReady')
  assert.ok(Math.abs(reverse.debug().angleDeg) < 1e-9)
  // 反向演示同样可走自动回流
  assert.equal(reverse.invoke('flip-reverse').accepted, true)
  advance(reverse, { until: (inst) => !inst.isMoving(), maxSteps: 100 })
  assert.equal(reverse.debug().state, 'invertedReady', '单次反向翻转在倒挂到位后停住')
  assert.equal(reverse.invoke('reset').accepted, true)
  assert.equal(reverse.debug().direction, -1, '复位不清除转向选择')
  assert.equal(reverse.invoke('auto').accepted, true)
  advance(reverse, { until: (inst) => !inst.isMoving(), maxSteps: 700 })
  assert.equal(reverse.debug().state, 'topReady')
  assert.equal(reverse.debug().direction, -1)
  reverse.dispose()
})

test('flip：自动演示中可暂停观察、可复位；暂停后保持当前角度且可单步续走', () => {
  const instance = buildPart('track-flip')
  assert.equal(instance.invoke('auto').accepted, true)
  for (let i = 0; i < 10; i += 1) instance.update(0.05)
  const paused = instance.debug()
  assert.equal(instance.invoke('pause-auto').accepted, true)
  assert.equal(instance.debug().autoRun, false)
  // 暂停时若仍在翻转运动中，isMoving 仍为 true（由状态机继续推进）；此处尚未到 1.4 s
  assert.equal(paused.state, 'flipping')
  const angleBefore = paused.angleDeg
  instance.update(0.05)
  assert.ok(instance.debug().angleDeg >= angleBefore)
  advance(instance, { until: (inst) => !inst.isMoving(), maxSteps: 200 })
  const d = instance.debug()
  assert.ok(['invertedReady'].includes(d.state), `暂停后应停在下一个静止状态，实际 ${d.state}`)
  assert.ok(Math.abs(d.angleDeg - 180) < 1e-9)
  // 暂停后仍可用单步继续走完
  assert.match(instance.getControls()[0].label, /下一步：逆序回转回上方/)
  assert.equal(instance.invoke('auto').accepted, false, '倒挂状态不可直接重新开始自动演示')
  instance.dispose()
})

test('翻转轨工厂状态机（直接调用 createFlipTrack）：全部 7 个动作按序推进，拒绝不改变状态', () => {
  const track = createFlipTrack(RAIL_PROFILE, { direction: 1, loaded: true })
  const step = (dt) => track.update(dt)
  const runUntil = (predicate, max = 200) => {
    let n = 0
    while (n < max && !predicate(track.state.get())) { step(0.05); n += 1 }
    assert.ok(predicate(track.state.get()), '状态机未在限定步数内到达预期状态')
  }
  assert.equal(track.state.get().state, 'topReady')
  assert.equal(track.dispatch('RELEASE').warning, '拒绝 RELEASE：当前为 topReady')
  assert.equal(track.state.get().state, 'topReady')
  assert.equal(track.dispatch('START_FLIP').state, 'flipping')
  runUntil((s) => s.state === 'invertedReady')
  assert.equal(track.dispatch('DRIVE').state, 'invertedReady')
  assert.equal(track.state.get().warning, '拒绝 DRIVE：当前为 invertedReady')
  assert.equal(track.dispatch('RELEASE').state, 'invertedFree')
  assert.equal(track.dispatch('RETURN').state, 'invertedFree')
  assert.equal(track.dispatch('DRIVE').state, 'undersideExiting')
  runUntil((s) => s.state === 'undersideOut')
  assert.equal(track.dispatch('RETURN').state, 'undersideReturning')
  runUntil((s) => s.state === 'invertedFree')
  assert.equal(track.dispatch('ATTACH').state, 'invertedReady')
  assert.equal(track.dispatch('RETURN_FLIP').state, 'returning')
  runUntil((s) => s.state === 'topReady')
  const metrics = track.getMetrics()
  assert.equal(metrics.railCount, 1)
  assert.equal(metrics.railParentIsRig, true)
  assert.equal(metrics.railMovesWithRig, true)
  assert.equal(metrics.mountedToRig, true)
  assert.equal(metrics.rigRollAxis[2], 1, '翻转轴为纵向 Z 轴')
  assert.equal(metrics.railParentIsRoot, false)
  assert.equal(metrics.railParentIsRig, true)
  track.dispose()
})

test('翻转状态机工厂：纯函数流程无需 canvas 也可推进（createFlipState）', () => {
  const state = createFlipState({ direction: -1 })
  const tick = (dt) => state.tick(dt)
  let s = state.dispatch('START_FLIP')
  assert.equal(s.state, 'flipping')
  while (s.state === 'flipping') s = tick(0.05)
  assert.equal(s.state, 'invertedReady')
  assert.equal(s.angleDeg, -180)
  s = state.dispatch('RESET')
  assert.equal(s.state, 'topReady')
  assert.equal(s.commandCount, 0)
  assert.equal(s.warning, null)
  assert.throws(() => tick(0.5), RangeError)
})

import { previewTargets, previewSign } from '../src/components/signs/modelSigns.js'
test('信息板 · 每个单件、两侧机构、轨道附件均有唯一且可达的实体挂点',()=>{
  for (const part of PARTS_CATALOG) {
    const view=buildPart(part.id)
    try {
      const targets=previewTargets(view,part)
      assert.ok(targets.length>0)
      assert.equal(new Set(targets.map(t=>t.key)).size,targets.length)
      for (const t of targets) {
        const state=previewSign(view,t)
        assert.ok(state?.group?.isObject3D,t.caption)
        assert.ok(view.root.getObjectById(state.group.id),t.caption)
      }
      if (part.id!=='rgv-side-mounted') continue
      const tools=targets.filter(t=>t.subId==='left')
      assert.equal(tools.length,2)
      assert.equal(targets.length,13)
      const [a,b]=tools.map(t=>previewSign(view,t).group)
      assert.notEqual(a,b)
      const start=a.getWorldPosition(new THREE.Vector3()), other=b.getWorldPosition(new THREE.Vector3())
      view.invoke('side-left')
      advance(view)
      assert.ok(start.distanceTo(a.getWorldPosition(new THREE.Vector3()))>0.1)
      assert.equal(other.distanceTo(b.getWorldPosition(new THREE.Vector3())),0)
      assert.equal(previewSign(view,tools[0]).values.leftReach,120)
      assert.equal(previewSign(view,tools[1]).values.leftReach,0)
      view.setPayloadPacket(null,null,0)
      assert.deepEqual(previewTargets(view,part).filter(t=>t.subId==='left').map(t=>t.key),[tools[1].key])
    } finally { view.dispose() }
  }
})
