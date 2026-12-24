import { signSpec } from '../src/components/signs/signRegistry.js'
import Ajv from 'ajv'
import { equipmentRules } from './equipment.mjs'
import { existsSync, readdirSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { PARTS_CATALOG, PART_BADGES, VEHICLE_MARK_KINDS } from '../src/parts-library/catalog.js'
import { listBuildablePartIds } from '../src/parts-library/partSpecs.js'
import { MODULE_LIST, getModule, MAP_MARKER_KINDS } from '../src/components/track-models/trackRegistry.js'
import { PLATES, DEFAULT_VEHICLE_LINKS, normalizeVehicleLinks } from '../src/components/track-models/lineConfig.js'
import { mountingPlates } from '../src/components/track-models/vehicleMounts.js'
import { PAYLOAD_LIST } from '../src/components/track-models/payloadRegistry.js'
import { resolveEditorPlacement } from '../src/components/map-editor/mapEditorPlacement.js'
import { starterTemplates } from '../src/components/signs/signModel.js'
import { MARK_AREA, faceKeys } from '../src/components/signs/bodyMarks.js'
import { buildCatalog, CATALOG_SPEC, trackSymbolDisplay } from './catalog.mjs'
import { blockSpec, mounts, rails } from '../src/components/map-editor/cad/blocks.js'
import { layoutLimits } from '../src/components/map-editor/cad/layoutChecks.js'
import { partSchema, projectSchema } from './schemas.mjs'
import { payloadPolicy, validateExternalPart } from './payload-policy.mjs'

const ajv = new Ajv({ strict: true, ownProperties: true })
import { motionFields } from '../src/motion/registry.js'
import { HOIST_FIELDS } from '../src/components/track-models/hoistSettings.js'
const validPart = ajv.compile(partSchema)
const projectValidators = Object.fromEntries(['ready', 'review'].map(status => [status,
  ajv.compile({ definitions: projectSchema.definitions, $ref: '#/definitions/' + status })]))

export function check(ok, message, field = 'project', evidence) {
  if (!ok) throw Object.assign(new Error(message), { field, evidence })
}

export function checkInput(doc) {
  const validate = projectValidators[doc?.status === 'review' ? 'review' : 'ready']
  if (validate(doc)) return
  const { instancePath, keyword, params } = validate.errors[0]
  const extra = params.missingProperty || params.additionalProperty
  const path = instancePath + (extra ? '/' + extra : '')
  const reason = { required: '缺少必填项', additionalProperties: '未知或禁止的字段', type: '字段类型错误',
    pattern: '文本为空或标识格式错误', minItems: '条目不足', uniqueItems: '条目重复', const: '固定值不符' }
  check(false, (path || '/') + ' ' + (reason[keyword] ?? '格式或取值不符'), path || '/')
}

function sameIds(actual, expected, label) {
  check(new Set(actual).size === actual.length && isDeepStrictEqual([...actual].sort(), [...expected].sort()),
    label + ' 重复、缺失或与源码不一致。实际 ' + actual.join(', ') + '，预期 ' + expected.join(', '))
}

// 检查覆盖面及交叉引用，不能仅靠重新导出快照消除错误。
export function checkExternalPayload(part, catalog = buildCatalog()) {
  check(validPart(part), '插件部件声明不完整 ' + ajv.errorsText(validPart.errors))
  validateExternalPart(part, catalog)
}

export function checkCatalog(catalog = buildCatalog()) {
  const { parts } = catalog
  const links = catalog.vehicleLinks
  check(links?.requiresConfirmedFit === true && links.onMismatch === 'keep-and-block' &&
    isDeepStrictEqual(links.defaults, DEFAULT_VEHICLE_LINKS) && !links.defaults.manyToMany, '轨道与车型的默认关联或拦截规则不符')
  normalizeVehicleLinks(links.defaults)
  sameIds(Object.keys(links.lineModes ?? {}), PARTS_CATALOG.filter(p => p.category === 'vehicle').map(p => p.id), '车型接入级别')
  check(isDeepStrictEqual(catalog.payloadPolicy, payloadPolicy), '插件签发或适配策略不一致')
  sameIds(parts.filter(p => p.capability === 'plugin').map(p => p.id), payloadPolicy.builtins, '内置插件')
  check(isDeepStrictEqual(catalog.layoutLimits, layoutLimits), '轨道组合尺寸规则不一致')
  check(isDeepStrictEqual(catalog.drawings['RGV-CAD-2'],blockSpec), 'RGV-CAD-2 图块规范不一致')
  for (const [id,moduleId] of Object.entries(rails)) {
    const part=parts.find(p=>p.id===id)
    check(part?.connections?.moduleId===moduleId, id+' 图块轨道型号不一致')
    const params=blockSpec.parts[id].params
    check(Object.values(params).every(Boolean),id+' 图块属性缺失')
    sameIds(Object.keys(params), Object.keys(part.parameters).filter(k=>part.parameters[k].role==='drawing'),id+' 图块参数')
  }
  for (const [id,kind] of Object.entries(mounts)) check(parts.find(p=>p.id===id)?.connections?.kind===kind,id+' 图块附件不一致')
  check(isDeepStrictEqual(catalog.equipmentDesigner, equipmentRules()), '设备设计器模板或适配规则不符')
  check(catalog.spec === CATALOG_SPEC && catalog.defaultsAreEvidence === false, '目录版本或证据策略不符')
  const builtins = parts.filter(p => p.capability !== 'plugin').map(p => p.id)
  check(new Set(parts.map(p => p.id)).size === parts.length, '部件或插件 ID 重复')
  for (const drawing of Object.values(catalog.drawings)) {
    for (const id of Object.keys(drawing.parts)) {
      check(parts.some(p => p.id === id && p.capability === 'map'), '图纸引用不可建图的型号 ' + id)
    }
  }
  sameIds(builtins, PARTS_CATALOG.map(p => p.id), '部件库')
  sameIds(builtins, listBuildablePartIds(), '单件工厂')
  const files = readdirSync(new URL('../../deploy/payloads/', import.meta.url)).filter(f => f.endsWith('.payload.js'))
  sameIds(parts.filter(p => p.capability === 'plugin').map(p => p.source), files.map(f => 'deploy/payloads/' + f), '插件工程声明')
  const templates = starterTemplates()
  for (const part of parts) {
    const { id, category, connections: c, display, compatibility, parameters } = part
    check(validPart(part), id + ' ' + ajv.errorsText(validPart.errors))
    check(JSON.stringify(part.motion) === JSON.stringify(motionFields(id, c.fields)) && new Set(part.motion.map(f => f.key)).size === part.motion.length, id + ' 运行属性与注册表不一致')
    const material = part.motion.find(f => f.key === 'cargo')
    check(category === 'payload' ? material?.driver === 'flag' : !material, id + ' 有无物料只能是负载的开关量运行属性')
    check(existsSync(new URL('../../' + part.source, import.meta.url)), id + ' 找不到依据文件')
    const source = PARTS_CATALOG.find(p => p.id === id)
    const map = part.capability === 'map'
    const plugin = part.capability === 'plugin'
    if (plugin) {
      check(category === 'payload' && c.type === 'plugin' && display.whenInvalid === 'freeze', id + ' 插件规则不完整')
      check(new Set(c.fields.map(f => f.key)).size === c.fields.length, id + ' 插件字段重复')
    }
    check((plugin || (source.category === category && source.badge === display.badge)) && Object.hasOwn(PART_BADGES, display.badge)
      && display.previewId === id && display.map3d === map && display.map2d === (map && category !== 'vehicle'), id + ' 显示规则不符')
    check(isDeepStrictEqual(display.boards,signSpec(id)), id + ' 信息板与机构声明不符')
    check(isDeepStrictEqual(display.symbol, trackSymbolDisplay(source?.moduleId)) &&
      (!display.symbol || (map && c.type === 'rail' && c.moduleId === source.moduleId)), id + ' 符号变量与轨道型号不符')
    if (display.sign) check(map && templates.some(t => t.id === display.sign.templateId), id + ' 信息牌模板无效')
    if (category === 'vehicle') {
      check(isDeepStrictEqual(c.plates, mountingPlates(id)), id + ' 安装板或安装面与车模不符')
      if (id === 'rgv-side-mounted') {
        check(parameters.mountX.value === parameters.width.value / 2 && parameters.mountBX.value === -parameters.mountX.value,
          id + ' 侧面安装位置不符')
      }
      for (const board of c.plates) for (const face of board.faces) for (const key of face.payloadIds) {
        const load = parts.find(p => p.category === 'payload' && (p.connections.payloadId ?? p.id) === key)
        check(load?.connections.anchor === face.anchor && load.compatibility.hostIds.includes(id), id + ' 插件安装面或负载宿主不匹配')
      }
      const marks = display.bodyMarks
      check(marks?.widthMm === MARK_AREA.widthMm && marks.heightMm === MARK_AREA.heightMm, id + ' 车身标识区域不符')
      check(Object.hasOwn(VEHICLE_MARK_KINDS, id), id + ' 未定义车身标识面')
      sameIds(marks.faces, faceKeys(VEHICLE_MARK_KINDS[id]), id + ' 车身标识面')
    } else check(!display.bodyMarks, id + ' 只有车体可配置车身标识')
    const instanceFields = id === 'rgv-suspended' ? HOIST_FIELDS : {}
    sameIds(Object.keys(parameters).filter(k => parameters[k].role === 'instance'), Object.keys(instanceFields), id + ' 实例参数')
    for (const [key, spec] of Object.entries(instanceFields)) {
      check(isDeepStrictEqual(parameters[key], { type: 'number', role: 'instance', ...spec }), id + ' 实例参数不符 ' + key)
    }
    for (const [key, param] of Object.entries(parameters)) {
      const value = param.role === 'fixed' ? param.value : param.default
      check((c.type === 'mount' && key === 'offset' && param.role === 'drawing') ||
        (Number.isFinite(value) && value >= (param.min ?? -Infinity) && value <= (param.max ?? Infinity)), id + '.' + key + ' 缺少数值或越界')
    }
    if (category === 'payload') {
      check(!map && (plugin || c.type === 'payload') && compatibility.hostIds?.every(host => parts.some(p => p.id === host && p.category === 'vehicle')), id + ' 缺少载荷宿主')
      for (const host of compatibility.hostIds) {
        const vehicle = parts.find(p => p.id === host)
        check(vehicle.connections.plates?.some(b => b.faces.some(f => f.anchor === c.anchor && f.payloadIds.includes(c.payloadId ?? id))),
          id + ' 插件安装面与车辆不匹配')
      }
      continue
    }
    check(compatibility.plateIds?.every(pid => PLATES.some(p => p.id === pid)), id + ' 未知板型')
    check(compatibility.plateIds.length || (category === 'vehicle' && !map && compatibility.driveType === null),
      id + ' 仅未定驱动的预览车可留空板型')
    check(!(compatibility.excludedPlateIds ?? []).some(pid => compatibility.plateIds.includes(pid)), id + ' 板型允许和禁止规则冲突')
    if (category === 'vehicle') {
      const mode = links.lineModes[id]
      check(['map', 'manual', 'review'].includes(mode) && mode === source.vehicle.lineMode, id + ' 车型接入级别不符')
      const owners = PLATES.filter(p => links.defaults.byPlate[p.id].includes(id))
      check(mode === 'review' ? !owners.length : owners.length === 1 && owners[0].id === compatibility.driveType &&
        compatibility.plateIds.includes(owners[0].id), id + ' 默认关联与驱动或轨道板不符')
      check(compatibility.driveType === source.vehicle.driveType && map === (source.vehicle.lineMode === 'map'), id + ' 车型驱动或建图权限与部件库不符')
      sameIds(compatibility.plateIds, source.vehicle.plateIds, id + ' 车型板型')
      check(c.type === 'vehicle' && (!map || (compatibility.plateIds.includes(compatibility.driveType) && display.sign)), id + ' 车辆驱动或信息牌不符')
    } else if (category === 'attachment') {
      check(map && c.type === 'mount' && c.kind === source.attachmentKind && parameters.offset?.role === 'drawing', id + ' 附件规则不符')
      sameIds(c.mounts.map(m => m.plateId), compatibility.plateIds, id + ' 安装面')
      for (const mount of c.mounts) {
        const plate = PLATES.find(p => p.id === mount.plateId)
        const range = plate.range(2000, c.kind)
        check(plate.mounts[c.kind]?.anchor === mount.anchor && plate.mounts[c.kind].sided === mount.sided &&
          range.min === mount.startMarginMm && range.max === 2000 - mount.endMarginMm, id + ' 安装面或边距不符')
      }
    } else if (!map) {
      check(c.type === 'standalone', id + ' 预览件不得暴露自动拼接端口')
    } else {
      check(c.type === 'rail' && display.color && compatibility.plateIds.length === 1, id + ' 地图轨道规则缺失')
      const def = getModule(c.moduleId, compatibility.plateIds[0])
      check(def && def.railPlate.id === source.railPlate.id, id + ' 轨道未适配')
      sameIds(Object.keys(parameters).filter(k => parameters[k].role === 'drawing'), Object.keys(def.params), id + ' 参数')
      for (const [key, spec] of Object.entries(def.params)) {
        const param = parameters[key]
        check(['unit', 'min', 'max', 'default', 'step'].every(k => param[k] === spec[k]), id + '.' + key + ' 与注册表不一致')
      }
      const result = resolveEditorPlacement(def)
      check(result.ok, id + ' ' + result.message)
      const ports = new Set(c.ports.map(p => p.id))
      check(ports.size === c.ports.length && ports.has(c.entryPort), id + ' 端口重复或入口无效')
      sameIds([...ports], def.ports(result.params).map(p => p.id), id + ' 端口')
      sameIds(c.paths.map(p => p.id), def.paths(result.params).map(p => p.id), id + ' 行车路径')
      for (const p of c.ports) check(Math.abs(Math.hypot(p.dirX, p.dirY, p.dirZ) - 1) < 1e-8, id + ' 端口方向须为单位向量')
      for (const path of c.paths) check(ports.has(path.from) && ports.has(path.to) && path.from !== path.to, id + ' 路径引用无效端口')
      for (const lock of c.interlocks) check((lock.ports ?? []).every(key => ports.has(key)), id + ' 互锁引用无效端口')
      check(!c.actions.length || (c.interlocks.length && display.sign), id + ' 活动轨缺少互锁或显示规则')
    }
  }
  const ofType = type => parts.filter(p => p.connections.type === type)
  sameIds(ofType('payload').map(p => p.connections.payloadId), PAYLOAD_LIST.map(p => p.id), '载荷')
  sameIds(ofType('mount').map(p => p.connections.kind), MAP_MARKER_KINDS, '附件')
  sameIds(catalog.lines.map(line => line.plateId), PLATES.map(plate => plate.id), '线路板型')
  for (const plate of PLATES) {
    const rule = catalog.lines.find(line => line.plateId === plate.id)
    check(rule.driveType === plate.id && rule.minVehicles === 1 && !Object.hasOwn(rule, 'vehicleCount') &&
      rule.vehicleIdScope === 'map' && rule.rfidIdScope === 'line', plate.id + ' 车辆归属或 RFID 编号范围不符')
    const supported = type => ofType(type).filter(p => p.compatibility.plateIds.includes(plate.id))
    sameIds(supported('rail').map(p => p.connections.moduleId), MODULE_LIST.filter(m => getModule(m.id, plate.id)).map(m => m.id), plate.id + ' 轨道')
    sameIds(supported('mount').map(p => p.connections.kind), Object.keys(plate.mounts), plate.id + ' 附件')
    check(supported('vehicle').filter(p => p.capability === 'map').length === 1, plate.id + ' 当前地图须能唯一确定车模')
  }
  return catalog
}
