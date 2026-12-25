import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeDocument } from '../src/twin/designDocument.js'
import { buildRouteFromMap } from '../src/components/track-models/trackRegistry.js'
import { createWebVisuExport, createGearLineExport } from '../src/codesys/exportModel.js'
import { controlName, controlXml, elementWrapper, makeWebVisuZip, packageEntries, variableCsv, zipEntries } from '../src/codesys/package.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const example = JSON.parse(fs.readFileSync(path.join(root, 'docs/ai-engineering/examples/two-lines.project.json'), 'utf8'))
const baseDocument = () => normalizeDocument(example.designs[0].document)
const runtime = 'var RgvWebVisuRuntime = { mount: function() {} };'

function localZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()
  const rows = new Map()
  let offset = 0
  while (view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true)
    const size = view.getUint32(offset + 18, true)
    const nameLength = view.getUint16(offset + 26, true)
    const extraLength = view.getUint16(offset + 28, true)
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength))
    const start = offset + 30 + nameLength + extraLength
    assert.equal(method, 0, 'ZIP export is store-only')
    rows.set(name, decoder.decode(bytes.subarray(start, start + size)))
    offset = start + size
  }
  return rows
}

test('WebVisu export preserves map routes, RFID and all configured board fields as semantic slots', () => {
  const model = createWebVisuExport({ name: '双线测试', document: baseDocument() })
  assert.equal(model.format, 'rgv-webvisu-export')
  assert.equal(model.scene.map.lines.length, 2)
  assert.deepEqual(model.scene.vehicles.map(v => v.routeKind), ['closed-loop', 'straight-shuttle'])
  assert.ok(model.scene.vehicles.every(v => Number.isFinite(v.routeLengthMm) && v.routeLengthMm > 0))
  assert.ok(model.variables.some(v => v.id === 'vehicle:RGV-01/currentRfid' && v.iecType === 'UDINT'))
  assert.ok(model.variables.some(v => v.id === 'vehicle:RGV-01/routePositionMm' && v.iecType === 'LREAL' && v.unit === 'mm'))
  assert.ok(model.scene.boards.length > 0)
  assert.ok(model.scene.boardReferences.length > 0)
  for (const ref of model.scene.boardReferences) assert.ok(model.variables.some(v => v.id === ref.variableId))
})

test('bound board point addresses are normalized and never enter the PLC-facing package', () => {
  const document = baseDocument()
  const board = document.map.signs.boards[0]
  const template = document.map.signs.templates.find(row => row.id === board.templateId)
  const item = template.items.find(row => ['field', 'number', 'lamp', 'bar', 'enum'].includes(row.type))
  assert.ok(item)
  item.slot = true
  board.bindings = [{ id: item.id, plc: { deviceId: 'PRIVATE_DEVICE_42', variable: 'SECRET_POINT_NAME', bit: 4 } }]
  const model = createWebVisuExport({ name: '脱敏校验', document })
  const boardItem = model.scene.boards.find(row => row.id === board.id).template.items.find(row => row.id === item.id)
  assert.ok(boardItem.variableId)
  assert.equal(JSON.stringify(model).includes('PRIVATE_DEVICE_42'), false)
  assert.equal(JSON.stringify(model).includes('SECRET_POINT_NAME'), false)
  assert.equal(JSON.stringify(boardItem).includes('deviceId'), false)
})

test('control XML exposes one scalar CODESYS property and callback per semantic variable', () => {
  const model = createWebVisuExport({ name: '双线测试', document: baseDocument() })
  const xml = controlXml(model)
  const wrapper = elementWrapper(model)
  assert.match(xml, /<File>ViewerRuntime\.js<\/File>\s*<File>ElementWrapper\.js<\/File>/)
  assert.equal((xml.match(/HierarchicalPropertiesDataEntryPropertyType/g) || []).length, model.variables.length + 5)
  assert.match(xml, /HierarchicalPropertiesDataEntryVariableType" Type="string">LREAL/)
  assert.match(xml, /HierarchicalPropertiesNodeBaseNodeName" Type="string">InputConfiguration<[\s\S]*?HierarchicalPropertiesDataEntryPropertyType" Type="int">0/)
  assert.match(xml, /<File>ViewerRuntime\.js<\/File>\s*<File>ElementWrapper\.js<\/File>/)
  const ids = [...xml.matchAll(/HierarchicalPropertiesNodeBaseNodeId" Type="long">(\d+)/g)].map(m => Number(m[1]))
  assert.equal(new Set(ids).size, ids.length, 'NodeId must be unique')
  assert.ok(ids.includes(0) && [1,2,3,4,5].every(n => ids.includes(n)))
  const callbacks = [...xml.matchAll(/HierarchicalPropertiesDataEntryVariable" Type="string">([^<]+)</g)].map(m => m[1])
  for (const cb of callbacks) assert.ok(wrapper.includes('prototype["' + cb + '"]'), 'callback ' + cb + ' present on wrapper prototype')
  assert.ok(wrapper.includes('var '+controlName(model)+'ElementWrapper;'))
  assert.match(wrapper, /set_vehicle_RGV_01_routePositionMm/)
  assert.doesNotMatch(wrapper, /import\s|require\s*\(/)
})

test('CSV, ST and ZIP form one self-contained frontend project', () => {
  const model = createWebVisuExport({ name: '双线测试', document: baseDocument() })
  const csv = variableCsv(model)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /IEC 类型/)
  assert.match(csv, /currentRfid/)
  const entries = packageEntries(model, runtime)
  const names = entries.map(row => row.name)
  assert.ok(names.some(name => name.endsWith('/ElementDescription.html5control.xml')))
  assert.ok(names.some(name => name.endsWith('/ElementWrapper.js')))
  assert.ok(names.some(name => name.endsWith('/ViewerRuntime.js')))
  assert.ok(names.some(name => name.endsWith('/变量表.csv')))
  assert.ok(names.some(name => name.endsWith('/PLC变量声明.st')))
  const zip = makeWebVisuZip(model, runtime)
  const opened = localZipEntries(zip)
  assert.equal(opened.size, entries.length)
  assert.ok(opened.has('RGV_WebVisu/变量表.csv'))
  assert.ok(opened.get('RGV_WebVisu/PLC变量声明.st').includes('VAR_GLOBAL'))
  assert.ok(opened.get(names[0]).includes('<Name>'+controlName(model)+'</Name>'))
  assert.throws(() => zipEntries([{ name: '../escape.txt', data: 'bad' }]), /ZIP 路径无效/)
})


test('install helper uses official repository API and ST declarations are valid', () => {
  const model = createWebVisuExport({ name: '双线测试', document: baseDocument() })
  const entries = packageEntries(model, '/* RgvWebVisuRuntime */')
  const names = entries.map(row => row.name)
  assert.ok(names.some(n => n.endsWith('/安装控件.py')))
  assert.ok(entries.find(n => n.name.endsWith('/安装控件.py')).data.includes('InstallHtml5Control'))
  const st = entries.find(n => n.name.endsWith('/PLC变量声明.st')).data
  assert.ok(st.includes('VAR_GLOBAL'))
  assert.equal(model.variables.length, (st.match(/ : /g) || []).length)
})


test('gear-line export exposes 11 single-head cars, UDINT RFID, 10 stations and 30s timed boards', () => {
  const model = createGearLineExport({ name: '齿轮线 11 车', version: '1.0.0.5' })
  assert.equal(model.controlVersion, '1.0.0.5')
  assert.equal(model.scene.gearLine.routeLengthMm, 15420)
  assert.equal(buildRouteFromMap(model.scene.map.modules)?.length, model.scene.gearLine.routeLengthMm)
  assert.equal(model.scene.vehicles.length, 11)
  assert.ok(model.scene.vehicles.every(v => v.partId === 'rgv-pin-rack'))
  assert.equal(model.scene.gearLine.stations.length, 10)
  assert.equal(model.scene.boards.filter(b => b.mode === 'timed' && b.seconds === 30).length, 21)
  assert.deepEqual(model.scene.boards.filter(b => b.mode === 'always').map(b => b.id).sort(), ['transfer-m3', 'transfer-m4'])
  assert.equal(model.variables.filter(v => v.iecType === 'UDINT').length, 11)
  assert.ok(model.variables.some(v => v.id === 'vehicle:RGV-11/routePositionMm' && v.iecType === 'LREAL'))
  assert.ok(model.variables.some(v => v.id === 'work:0/state'))
  assert.ok(model.variables.some(v => v.id === 'module:m3/animationProgress'))
  assert.equal(new Set(model.variables.map(v => v.variableName)).size, model.variables.length)
  for (const ref of model.scene.boardReferences) assert.ok(model.variables.some(v => v.id === ref.variableId), ref.variableId)
  const xml = controlXml(model)
  assert.match(xml, /<Version>1\.0\.0\.5<\/Version>/)
})


test('authored equipment load (背负机构) exports joint variables and payload definition', () => {
  const document = baseDocument()
  const lift = JSON.parse(fs.readFileSync(path.join(root, 'web/src/equipment/lift.json'), 'utf8'))
  document.equipment = { version: 1, mode: 'rule', items: [{ kind: 'load', model: lift, position: [0, 0, 0], rotation: [0, 0, 0], grip: { point: [0, 0, 0], joint: 'fixed' } }] }
  document.payloads = { mounts: [{ vehicleId: 'RGV-01', modelId: 'rgv-dual', plateId: 'deck', faceId: 'top', payloadId: lift.id, bindings: {} }] }
  const model = createWebVisuExport({ name: '背负机构', document })
  assert.ok(model.scene.payloads.defs.some(d => d.id === lift.id && d.fields.some(f => f.key === 'axis1')))
  assert.ok(model.variables.some(v => v.id.endsWith('/axis1') && v.iecType === 'LREAL'))
  assert.ok(model.variables.some(v => v.id.endsWith('/axis2')))
})

test('bundled plugin payload (xyz-stage) exports its data-schema fields as semantic variables', () => {
  const document = baseDocument()
  document.payloads = { mounts: [{ vehicleId: 'RGV-01', modelId: 'rgv-dual', plateId: 'deck', faceId: 'top', payloadId: 'xyz-stage', bindings: {} }] }
  const model = createWebVisuExport({ name: '三轴插件', document })
  for (const key of ['axisX', 'axisY', 'axisZ']) assert.ok(model.variables.some(v => v.id.includes('xyz-stage') && v.id.endsWith('/' + key)), key)
  assert.ok(model.variables.some(v => v.id.includes('xyz-stage') && v.id.endsWith('/grip') && v.iecType === 'BOOL'))
})
