import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { checkCatalog, checkInput, checkExternalPayload } from '../engineering/validate.mjs'
import { compileProject, reviewIssue } from '../engineering/project.mjs'
import { compileCad } from '../engineering/cad.mjs'
import { buildPortIndex, parseMap, stationWorld } from '../src/components/track-models/trackRegistry.js'
import { describePlugin } from '../src/components/payloads/pluginHost.js'
import plugin from '../../deploy/payloads/xyz-stage.payload.js'
import lift, { LIFT } from '../../deploy/payloads/side-lift.payload.js'
import parts from '../../docs/ai-engineering/parts.json' with { type: 'json' }
import schema from '../../docs/ai-engineering/project.schema.json' with { type: 'json' }
import partSchema from '../../docs/ai-engineering/part.schema.json' with { type: 'json' }
import sample from '../../docs/ai-engineering/examples/two-lines.input.json' with { type: 'json' }
import project from '../../docs/ai-engineering/examples/two-lines.project.json' with { type: 'json' }
import expected from '../../docs/ai-engineering/examples/two-lines.map.json' with { type: 'json' }
import report from '../../docs/ai-engineering/examples/two-lines.report.json' with { type: 'json' }
import review from '../../docs/ai-engineering/examples/review.json' with { type: 'json' }

test('设计器模板独立于建图目录，背负机构只认两种已声明顶板', () => {
  const { templates } = parts.equipmentDesigner
  assert.equal(templates.length, 5)
  assert.ok(templates.every(t => !part(t.id) && !t.display.automatic && !t.display.map3d))
  assert.deepEqual(templates[0].compatibility.faces.map(f => f.modelId), ['rgv-dual','rgv-pin-rack'])
  const bad = structuredClone(parts)
  bad.equipmentDesigner.templates[0].compatibility.faces[0].faceId='bottom'
  assert.throws(()=>checkCatalog(bad), /设备设计器/)
})

test('设计器导出装配、拾取和流程约束，拒绝自动放行和放宽并行限制',()=>{
  const {assembly,picking,flow}=parts.equipmentDesigner
  assert.deepEqual(assembly.snap,{gridMm:5,angleDeg:15,plateMm:8})
  assert.equal(assembly.moveBoundMaterial,false)
  assert.deepEqual(picking.rotate,['cylinder','circular-face'])
  assert.deepEqual(flow.actions,['move','wait','condition','pick','release','convey','parallel'])
  assert.equal(flow.scope,'designer-only')
  assert.equal(flow.release,'require-target-before-detach')
  for (const change of [d=>d.flow.nestedParallel=true,d=>d.picking.requireConfirmation=false,d=>d.assembly.moveBoundMaterial=true]) {
    const copy=structuredClone(parts)
    change(copy.equipmentDesigner)
    assert.throws(()=>checkCatalog(copy),/设备设计器/)
  }
})

const cad = number => readFileSync(new URL('../../docs/examples/rgv-cad-v1/DEMO-0' + number + '_R01.dxf', import.meta.url), 'utf8')
const part = id => parts.parts.find(p => p.id === id)
function rejects(change, pattern) {
  const doc = structuredClone(sample)
  change(...doc.lines, doc)
  assert.throws(() => compileProject(doc), pattern)
}

test('离线 Schema、部件声明、工程输入、地图与报告均与源码一致', () => {
  const ajv = new Ajv({ strict: true })
  const validate = ajv.compile(partSchema), validDoc = ajv.compile(schema)
  assert.ok(parts.parts.every(p => validate(p)))
  assert.ok(validDoc(sample) && validDoc(review))
  assert.deepEqual(JSON.parse(JSON.stringify(checkCatalog())), parts)
  assert.deepEqual(compileProject(sample), { status: 'generated', project, map: expected, report })
  assert.equal(project.kind, 'rgv-project')
  assert.deepEqual(project.designs[0].document.payloads, {})
  assert.deepEqual(project.designs[0].document.map, expected)
})

test('轨道车型默认一对多，手选车型不得用于自动建图，关联不能覆盖驱动及接入级别', () => {
  const links = parts.vehicleLinks
  assert.deepEqual(links.defaults, { manyToMany: false, byPlate: {
    friction: ['rgv-dual','rgv-single-head'], 'pin-rack': ['rgv-pin-rack']
  } })
  assert.equal(links.lineModes['rgv-single-head'], 'manual')
  assert.equal(links.lineModes['rgv-side-mounted'], 'review')
  assert.equal(links.lineModes['rgv-suspended'], 'review')
  assert.deepEqual(compileProject(sample).map, expected)
  rejects(a => { a.vehicle.partId = 'rgv-single-head' }, /未接入/)
  rejects(a => { a.vehicle.partId = 'rgv-pin-rack' }, /不适配/)
  for (const alter of [l => { l.defaults.manyToMany = true }, l => l.defaults.byPlate.friction.push('rgv-suspended'),
    l => { l.requiresConfirmedFit = false }, l => { l.lineModes['rgv-single-head'] = 'map' }]) {
    const bad = structuredClone(parts)
    alter(bad.vehicleLinks)
    assert.throws(() => checkCatalog(bad), /车型/)
  }
})

test('运行属性目录覆盖地图、预览和独立插件，拒绝缺失或重定向的动作', () => {
  assert.ok(parts.parts.every(p => p.motion?.length))
  assert.equal(part('rgv-dual').motion.find(f=>f.key==='tag').driver, 'rfid')
  assert.equal(part('track-translation').motion.find(f=>f.key==='position').driver, 'axis')
  for (const mutate of [p=>delete p.motion, p=>{p.motion[0].driver='number'},p=>p.motion.push(p.motion[0])]) {
    const clone = structuredClone(parts)
    mutate(clone.parts.find(p=>p.id==='rgv-dual'))
    assert.throws(()=>checkCatalog(clone),/运行属性/)
  }
})

test('五款小车不含物料反馈，内置及插件负载各自声明有无物料，拒绝错挂和漏项', () => {
  const material = { key: 'cargo', label: '有无物料', driver: 'flag', unit: '' }
  for (const entry of parts.parts) {
    assert.deepEqual(entry.motion.filter(f => f.key === 'cargo'), entry.category === 'payload' ? [material] : [], entry.id)
  }
  for (const id of ['rgv-single-head', 'payload-pallet', 'side-lift']) {
    const catalog = structuredClone(parts), entry = catalog.parts.find(p => p.id === id)
    if (entry.category === 'vehicle') entry.motion.push(material)
    else entry.motion = entry.motion.filter(f => f.key !== 'cargo')
    assert.throws(() => checkCatalog(catalog), /运行属性/)
  }
})

test('固定弯轨和旋转切轨各有两个符号变量，接入口与建图编号保持独立', () => {
  for (const [family, entryPort, left, right] of [['curve','entry','左弯','右弯'],['rotation','common','左分岔','右分岔']]) {
    for (const [hand,key,label] of [['left','A',left],['right','B',right]]) {
      const moduleId = family + '-' + hand
      const p = part('track-' + moduleId)
      assert.deepEqual(p.display.symbol, { family, key, label })
      assert.equal(p.connections.moduleId, moduleId)
      assert.equal(p.connections.entryPort, entryPort)
    }
  }
  assert.equal(parts.parts.filter(p => p.display.symbol).length, 4)
})

test('变量缺失、左右错配、模块互换或无关部件冒用变量均拒绝', () => {
  for (const change of [
    p => { delete p.display.symbol }, p => { p.display.symbol.key = 'B' },
    p => { p.connections.moduleId = 'rotation-right' },
    (p, rows) => { rows.find(r => r.id === 'track-straight').display.symbol = p.display.symbol }
  ]) {
    const catalog = structuredClone(parts)
    change(catalog.parts.find(p => p.id === 'track-rotation-left'), catalog.parts)
    assert.throws(() => checkCatalog(catalog), /符号变量|图块轨道型号不一致/)
  }
})

test('缺少必需规则、目录漏件、重复标识、未知宿主和悬空端口均阻止验收', () => {
  for (const change of [
    rows => rows.pop(), rows => rows.push(rows[0]),
    ...['parameters', 'connections', 'compatibility', 'display'].map(field => rows => { delete rows[0][field] }),
    rows => { rows.find(p => p.category === 'payload').compatibility.hostIds = ['missing'] },
    rows => { rows.find(p => p.id === 'track-end-transfer').connections.paths[0].to = 'missing' },
    rows => { rows.find(p => p.id === 'track-straight').parameters.length.default = -1 }
  ]) {
    const catalog = structuredClone(parts)
    change(catalog.parts)
    assert.throws(() => checkCatalog(catalog))
  }
})

test('车身图文只在匹配的车头分面展示，默认留白，禁止给单头车配置副头', () => {
  const front = ['mainFront','mainBack']
  for (const id of ['rgv-dual','rgv-suspended','rgv-single-head','rgv-pin-rack']) {
    const spec = part(id).display.bodyMarks
    assert.deepEqual(spec.faces, ['rgv-dual','rgv-suspended'].includes(id) ? [...front,'rearFront','rearBack'] : front)
    assert.deepEqual([spec.widthMm,spec.heightMm,spec.defaultBlank,spec.independent],[132,44,true,true])
  }
  const catalog = structuredClone(parts)
  catalog.parts.find(p => p.id === 'rgv-pin-rack').display.bodyMarks.faces.push('rearFront')
  assert.throws(() => checkCatalog(catalog),/车身标识面/)
  assert.equal(expected.signs.bodyMarks,undefined)
})

test('签发只接受独立 ID、已审核的顶装宿主和只读声明', () => {
  const entry = structuredClone(part('xyz-stage'))
  entry.display.previewId = entry.id = 'fixture-lift'
  entry.compatibility.hostIds = ['rgv-dual']
  assert.doesNotThrow(() => checkExternalPayload(entry))
  for (const change of [
    p => { p.id = p.display.previewId = 'XYZ-stage' }, p => { p.id = p.display.previewId = 'load-000000000001' },
    p => { p.compatibility.hostIds = ['rgv-single-head'] }, p => { p.display.map3d = true },
    p => { p.connections.fields[0].key = 'constructor' }, p => { p.connections.readOnly = false },
    p => { p.connections.fields.push(p.connections.fields[0]) }, p => { p.parameters = {} }
  ]) {
    const copy = structuredClone(entry)
    change(copy)
    assert.throws(() => checkExternalPayload(copy))
  }
})

test('独立插件只读字段与受审样例一致，不启用地图挂载', () => {
  const def = describePlugin(plugin), entry = part(def.id)
  assert.equal(entry.capability, 'plugin')
  assert.deepEqual(entry.connections.fields, def.fields)
  assert.equal(entry.connections.readOnly, true)
  assert.equal(entry.display.map3d, false)
})

test('侧挂升降插件的三段行程和独立伸缩与车模一致，拒绝装在上装背板', () => {
  const def = describePlugin(lift), entry = part(def.id), car = part('rgv-side-mounted')
  assert.equal(def.anchor, car.connections.anchor)
  assert.deepEqual(entry.connections.fields, def.fields)
  assert.deepEqual(entry.compatibility.hostIds, [car.id])
  assert.equal(LIFT.outerStroke + LIFT.middleStroke + LIFT.innerStroke, 1000)
  for (const [key, value] of Object.entries(LIFT)) assert.equal(car.parameters[key].value, value)
  for (const [key, param] of Object.entries(entry.parameters)) assert.equal(LIFT[key], param.value)
  const bad = structuredClone(parts)
  bad.parts.find(p => p.id === def.id).compatibility.hostIds = ['rgv-dual']
  assert.throws(() => checkCatalog(bad), /插件安装面/)
  assert.throws(() => lift.create({plate:{anchor:'payloadMount'}}), /侧面安装座/)
})

test('行车路径与实体安装线分离，板型决定侧别、端部余量和定位贴尺寸', () => {
  const transfer = part('track-end-transfer').connections
  assert.equal(transfer.paths[0].jumps.length, 1)
  assert.equal(transfer.installationPaths[0].lengthMm, 470)
  assert.deepEqual(part('track-dual-transfer').connections.installationPaths.map(p => p.id), ['main', 'aux'])
  const card = part('attachment-rfid')
  assert.equal(card.parameters.length.plateId, 'friction')
  assert.equal(card.parameters.length.value, 30)
  assert.deepEqual(card.connections.mounts.map(m => [m.anchor, m.startMarginMm]), [['rail-web', 0], ['rack-tag', 34]])
  assert.deepEqual(part('attachment-mark').connections.mounts.map(m => m.sided), [false, true])
})

for (const n of [1, 2]) test('DXF 样图 ' + n + ' 能重建工程并逐端回比', () => {
  const { doc, map, report: summary } = compileCad(cad(n))
  assert.deepEqual(compileProject(doc).map, map)
  assert.equal(map.lines.length, n)
  assert.equal(summary.routes[0].lengthMm, 13200)
  if (n === 2) {
    assert.deepEqual(doc, sample)
    assert.equal(summary.routes[1].lengthMm, 6000)
    assert.equal(summary.inventory.length, 12)
  }
  const { instances, signs } = parseMap(map)
  const points = instances.filter(m => m.station).map(m => stationWorld(m).world)
  assert.deepEqual(points.map(p => Math.round(p.x)), [1800, 5400])
  assert.equal(buildPortIndex(instances).free.length, n === 2 ? 2 : 0)
  assert.ok(signs.templates.every(t => t.items.every(i => !i.plc)))
  assert.equal(signs.boards.filter(b => b.mode === 'always').length, 2)
  assert.equal(signs.boards.filter(b => b.mode === 'timed' && b.seconds === 30).length, n)
})

test('参数和首件角度改变后重新解算，不复用默认端口几何或调长补缝', () => {
  const doc = structuredClone(sample)
  const line = doc.lines[1]
  line.origin.yawDeg = 0
  line.tracks[1].params.length = 3000
  const { map, report } = compileProject(doc)
  assert.equal(report.routes[1].lengthMm, 5400)
  assert.equal(map.modules.at(-1).z, line.origin.z + 2700)
  assert.equal(map.modules.at(-1).x, line.origin.x)
  assert.equal(map.modules.at(-1).params.length, 3000)
})

test('待确认不生成半张地图，缺尺寸返回原始图号和字段', () => {
  assert.deepEqual(compileProject(review), review)
  assert.throws(() => checkInput({ ...review, lines: sample.lines }))
  const doc = structuredClone(sample)
  delete doc.lines[0].tracks[2].params.pitch
  assert.throws(() => compileProject(doc), error => {
    const issue = reviewIssue(error)
    checkInput(issue)
    assert.match(issue.issues[0].source, /DEMO-02_R01/)
    assert.equal(issue.issues[0].field, 'L01-TR.params.pitch')
    return true
  })
})

test('协议、单位、项目、版次、图号和未知控制字段在组装前拦截', () => {
  for (const patch of [{ spec: 'rgv.project/v2' }, { units: 'm' }, { project: 'OTHER' }, { revision: 'R03' }, { plc: {} }]) {
    rejects((a, b, doc) => Object.assign(doc, patch))
  }
  rejects(a => { a.tracks[0].station.evidence.sheet = 'UNKNOWN' }, /找不到依据/)
  rejects(a => { a.tracks[0].command = 'run' }, /禁止/)
  assert.throws(() => compileCad(cad(1).replaceAll('RGV-CAD-1', 'UNKNOWN')), /协议/)
})

test('拒绝字符串、非有限值、越界、模型常量覆盖、缺坡度与开口超长', () => {
  for (const bad of ['3000', true, null, NaN, Infinity, 199, 10001]) rejects(a => { a.tracks[0].params.length = bad })
  rejects(a => { a.tracks[0].params.flangeWidth = 80 }, /不接受参数/)
  rejects(a => { delete a.tracks[0].params.slopeDeg }, /缺少坡度/)
  rejects(a => { a.tracks[2].partId = 'track-translation'; a.tracks[2].params.opening = 599 }, /开口/)
})

test('倒吊天车零位贴底盖，行程、高度与速度按实例配置，禁止自动建图', () => {
  const entry = part('rgv-suspended')
  assert.equal(entry.capability, 'preview')
  assert.equal(entry.parameters.retractedGap.value, entry.parameters.caseBottom.value)
  for (const [key, initial, unit, driver] of [['travel',240,'mm','number'],['hoist',0,'mm','axis'],['speed',80,'mm/s','number']]) {
    const param = entry.parameters[key], field = entry.motion.find(f => f.key === key)
    assert.deepEqual([param.role, param.default, param.unit, field.unit, field.driver], ['instance',initial,unit,unit,driver])
  }
  const bad = structuredClone(parts)
  bad.parts.find(p => p.id === entry.id).parameters.speed.unit = 'mm'
  assert.throws(() => checkCatalog(bad), /实例参数/)
  const plate = entry.connections.plates.find(p => p.id === 'hoist')
  assert.equal(plate.faces.find(f => f.id === 'bottom').normal, '-Y')
  rejects(a => { a.vehicle.partId = entry.id }, /未接入/)
})

test('侧挂小车有独立预览和侧面挂点，不推定驱动、板型或自动生成线路', () => {
  const entry = part('rgv-side-mounted')
  assert.equal(entry.capability, 'preview')
  const { plates, ...connection } = entry.connections
  assert.deepEqual(connection, { type: 'vehicle', anchor: 'side-mount', forward: '+Z' })
  assert.deepEqual(plates.map(p => [p.id, p.faces[0].normal, p.faces[0].payloadIds, p.faces[0].capacity]),
    [['side-a', '+X', ['side-lift'], 1], ['side-b', '-X', ['side-lift'], 1]])
  assert.equal(entry.parameters.mountBX.value, -114)
  for (const modify of [p => p.pop(), p => p[0].faces.push(p[0].faces[0]), p => { p[1].id = p[0].id },
    p => { p[1].faces[0].normal = '+X' }, p => { p[0].faces[0].payloadIds.push('xyz-stage') }, p => { p[0].faces[0].capacity = 2 }]) {
    const invalid = structuredClone(parts)
    modify(invalid.parts.find(p => p.id === entry.id).connections.plates)
    assert.throws(() => checkCatalog(invalid))
  }
  assert.deepEqual(entry.compatibility, { plateIds: [], driveType: null })
  assert.equal(entry.parameters.mountX.value, entry.parameters.width.value / 2)
  assert.deepEqual(entry.display, { ...part('rgv-suspended').display, previewId: entry.id, boards:{...part('rgv-suspended').display.boards,mechanisms:[]} })
  assert.equal(parts.drawings['RGV-CAD-1'].parts[entry.id], undefined)
  rejects(a => { a.vehicle.partId = entry.id }, /未接入/)
  rejects((_, b) => { b.vehicle.partId = entry.id }, /未接入/)
  const invalid = structuredClone(parts)
  invalid.parts.find(p => p.id === 'track-flip').compatibility = entry.compatibility
  assert.throws(() => checkCatalog(invalid), /留空板型/)
})

test('不以相似名称代替未适配的机构或车模', () => {
  for (const partId of ['track-flip', 'track-servo-three-way', 'track-telescopic-transfer', 'track-missing', 'payload-pallet']) {
    rejects(a => { a.tracks[0].partId = partId }, /未接入|未知部件/)
  }
  rejects(a => { a.vehicle.partId = 'rgv-single-head' }, /未接入/)
  rejects((_, b) => { b.vehicle.partId = 'rgv-dual' }, /不适配/)
  rejects((_, b) => { b.vehicle.driveType = 'friction' }, /驱动/)
  for (const hand of ['left', 'right']) rejects((_, b) => { b.tracks[0].partId = 'track-rotation-' + hand }, /禁止用于/)
  rejects((_, b) => { b.tracks[0].params.slopeDeg = 1 }, /不接受参数/)
})

test('重复编号、跨线、重复占口、缺失端口与孤立段阻断', () => {
  rejects((a, b) => { b.tracks[0].id = a.tracks[0].id }, /编号重复/)
  rejects((a, b) => { b.links[0][0] = 'L01-U1:out' }, /跨线/)
  rejects(a => { a.links.push(a.links[0]) }, /重复使用/)
  rejects(a => { a.links.pop() }, /未说明/)
  rejects((a, b) => { b.openPorts.push(...b.links.pop()) }, /孤立轨段/)
})

test('闭合边尺寸矛盾、意外吸附和销齿啮合面翻转均拦截', () => {
  rejects(a => { a.tracks[3].params.length += 10 }, /未按图对接/)
  rejects(a => { a.openPorts.push(...a.links.pop()) }, /意外连接/)
  rejects((a, b) => { b.links = [['L02-U1:out', 'L02-U2:out']]; b.openPorts = ['L02-U1:in', 'L02-U2:in'] }, /未按图对接/)
})

test('工位和附件校验覆盖路径、侧别、边界、重叠和编号', () => {
  rejects(a => { a.tracks[0].station.offset = 1501 }, /工位/)
  rejects(a => { a.tracks[0].attachments[0].pathId = 'cross-a-b' }, /实体安装路径/)
  rejects(a => { delete a.tracks[0].attachments[0].side }, /左右侧/)
  rejects(a => { a.tracks[0].attachments[0].partId = 'attachment-mark' }, /不分左右/)
  rejects((a, b) => { b.tracks[0].attachments[0].offset = 33 }, /里程/)
  rejects(a => { a.tracks[3].attachments[0].id = '0001' }, /重复/)
  rejects((a, b) => {
    const cards = b.tracks[0].attachments
    cards.push({ ...cards[0], id: 'overlap', offset: cards[0].offset + 10 })
  }, /重叠/)
  const doc = structuredClone(sample)
  doc.lines[1].tracks[0].attachments[0].offset = 34
  assert.equal(compileProject(doc).map.modules[5].markers.rfid[0].anchor, 'rack-tag')
})

test('两线四车逐车生成信息牌，跨线同号 RFID 按所属线路回读，旧图不变', () => {
  const dxf = cad(2).replace('RGV-01', 'RGV-01,RGV-03').replace('RGV-02', 'RGV-02,RGV-04')
  const { doc } = compileCad(dxf)
  for (const line of doc.lines) line.tracks[0].attachments[0].id = '2C00010D'
  const { map, project, report } = compileProject(doc)
  const ids = ['RGV-01', 'RGV-03', 'RGV-02', 'RGV-04']
  assert.deepEqual(map.lines.flatMap(l => l.vehicles.map(c => c.id)), ids)
  assert.deepEqual(report.signTargets.filter(k => k.startsWith('vehicle:')), ids.map(id => 'vehicle:' + id))
  assert.deepEqual(report.inventory.filter(r => r.id === '2C00010D').map(r => r.lineId), ['L01', 'L02'])
  assert.deepEqual(project.designs[0].document.map, map)
  assert.deepEqual(compileCad(cad(2)).map, expected)
})

test('车辆列表需有明确归属、匹配驱动和可用车距，禁止预览车型混入或放宽其他附件的编号规则', () => {
  function extra(line, fields = {}) {
    line.vehicles = [line.vehicle, { ...line.vehicle, id: 'RGV-03', ...fields }]
    delete line.vehicle
  }
  rejects(a => { a.vehicles = [a.vehicle] }, /格式|取值|同时/)
  rejects(a => { delete a.vehicle; a.vehicles = [] }, /条目不足/)
  rejects(a => extra(a, { id: 'RGV-02' }), /编号重复/)
  rejects(a => extra(a, { driveType: 'pin-rack' }), /摩擦驱动/)
  rejects(a => extra(a, { partId: 'rgv-suspended' }), /未接入/)
  rejects((_, b) => {
    b.vehicles = Array.from({ length: 30 }, (_, i) => ({ ...b.vehicle, id: 'B-' + i }))
    delete b.vehicle
  }, /车距不足/)
  rejects((a, b) => {
    const card = b.tracks[0].attachments[0]
    card.id = '0001'
    card.partId = 'attachment-qrcode'
  }, /重复/)
  const bad = structuredClone(parts)
  bad.lines[0].rfidIdScope = 'map'
  assert.throws(() => checkCatalog(bad), /编号范围/)
})

test('所有型号均支持独立信息板，默认创建策略和子机构声明分别校验',()=>{
  for (const p of [...parts.parts,...parts.equipmentDesigner.templates]) {
    assert.equal(p.display.boards.multiple,true)
    assert.deepEqual(p.display.boards.modes,['timed','always','hover','near'])
  }
  assert.equal(part('attachment-sensor').display.sign,null)
  assert.deepEqual(part('side-lift').display.boards.mechanisms.map(m=>m.id),['outer','middle','inner','left','right'])
  for (const mutate of [p=>delete p.display.boards,p=>p.display.boards.mechanisms.pop(),p=>p.display.boards.mechanisms[0].field='bad']) {
    const copy=structuredClone(parts)
    mutate(copy.parts.find(p=>p.id==='side-lift'))
    assert.throws(()=>checkCatalog(copy),/信息板/)
  }
})
