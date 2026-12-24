import { LineProperties } from '../../twin/properties.js'
import { FRICTION_PLATE, PIN_RACK_PLATE } from './railPlates.js'
import { listParts, VEHICLE_MARK_KINDS } from '../../parts-library/catalog.js'

// 地图只在每条线路上保存板型。读取后为轨段派生 plateId，供独立预览使用。
export const PLATES = Object.freeze([FRICTION_PLATE, PIN_RACK_PLATE])
export const DEFAULT_LINE = 'line-1'
export const lineOf = item => item.lineId ?? DEFAULT_LINE
export const plateOf = item => item.plateId ?? FRICTION_PLATE.id
export const sameLine = (a, b) => lineOf(a) === lineOf(b) && plateOf(a) === plateOf(b)
export const driveName = id => id === PIN_RACK_PLATE.id ? '齿轮齿条驱动' : id === FRICTION_PLATE.id ? '摩擦驱动' : '驱动待确认'
export const plateName = id => PLATES.find(p => p.id === id)?.name ?? '未知轨道板'
// 旧单车地图仍只写 vehicle，多车写 vehicles。车号在整张地图中唯一，归属由所在的线路决定。
export const lineVehicles = line => line?.vehicles ?? (line?.vehicle ? [line.vehicle] : [])
export const vehicleIds = lines => lines?.flatMap(line => lineVehicles(line).map(car => car.id)) ?? ['RGV-01']

export const vehicleModels = Object.freeze(listParts('vehicle'))
const byId = new Map(vehicleModels.map(part => [part.id, part]))
export function defaultVehicle(plateId) {
  const model = vehicleModels.find(p => p.vehicle.lineMode === 'map' && p.vehicle.driveType === plateId && p.vehicle.plateIds.includes(plateId))
  if (!model) throw Error('没有对应的默认车型，请检查线路板型')
  return model
}

// 只有没写型号的旧地图按原驱动回读。显式型号永远由车号携带，换板也不能替换。
export function vehiclePart(car, plateId) {
  if (!Object.hasOwn(car, 'partId')) return defaultVehicle(car.driveType ?? plateId)
  const part = byId.get(car.partId)
  if (!part) throw Error('小车 ' + car.id + ' 的型号不在部件库中')
  return part
}
// 工程文件只允许保存只读设备键，拒绝夹带网络地址、运行数据或控制配置。
function sourceFields(source) {
  if (source === undefined) return {}
  const key = source?.deviceKey
  if (typeof key !== 'string' || !key.trim() || key.length > 256 || /[\u0000-\u001f\u007f]/.test(key) ||
    Array.isArray(source) || Object.keys(source).some(k => k !== 'deviceKey')) throw Error('小车现场来源无效，请仅填写设备键')
  return { liveSource: { deviceKey: key.trim() } }
}
export function bindVehicle(id, partId, liveSource) {
  const part = vehiclePart({ id, partId })
  return { id, partId: part.id, driveType: part.vehicle.driveType, ...sourceFields(liveSource) }
}
export function editVehicle(previous, car, plateId) {
  if (!previous || vehiclePart(previous, plateId).id !== car.partId)
    return bindVehicle(car.id, car.partId, car.liveSource)
  const { liveSource, ...design } = previous
  return { ...design, ...sourceFields(car.liveSource) }
}
// 方案可以收窄允许运行的车型。新增关联只记录选型意向，不能改变部件库的驱动及接入级别。
export function modelFitIssue(part, plateId) {
  const spec = part.vehicle
  if (!spec.driveType || !['map', 'manual'].includes(spec.lineMode)) return '车头与' + plateName(plateId) + '的适配待确认'
  if (spec.driveType !== plateId || !spec.plateIds.includes(plateId)) return driveName(spec.driveType) + '车头不适配' + plateName(plateId)
  return ''
}
export const DEFAULT_VEHICLE_LINKS = Object.freeze({
  manyToMany: false,
  byPlate: Object.freeze(Object.fromEntries(PLATES.map(({ id }) => [id,
    Object.freeze(vehicleModels.filter(part => !modelFitIssue(part, id)).map(part => part.id))])))
})

// 仅缺少整项时沿用旧版规则。显式空数组表示该类轨道暂不允许运行任何车型。
export function normalizeVehicleLinks(value = DEFAULT_VEHICLE_LINKS) {
  const record = x => x && typeof x === 'object' && !Array.isArray(x)
  if (!record(value) || typeof value.manyToMany !== 'boolean' || !record(value.byPlate) ||
      Object.keys(value).some(k => !['manyToMany', 'byPlate'].includes(k))) throw Error('轨道与车型关联配置无效')
  if (Object.keys(value.byPlate).some(id => !PLATES.some(p => p.id === id))) throw Error('车型关联包含未知轨道类型')
  const owners = new Set(), byPlate = {}
  for (const { id, name } of PLATES) {
    const models = value.byPlate[id]
    if (!Array.isArray(models)) throw Error(name + '缺少车型关联列表')
    const seen = new Set()
    for (const model of models) {
      if (!byId.has(model)) throw Error(name + '关联了部件库中不存在的小车型号')
      if (seen.has(model)) throw Error(name + '的关联车型重复')
      if (!value.manyToMany && owners.has(model)) throw Error('一对多模式下，' + byId.get(model).name + ' 只能关联一种轨道类型')
      owners.add(model)
      seen.add(model)
    }
    byPlate[id] = vehicleModels.filter(p => seen.has(p.id)).map(p => p.id)
  }
  return { manyToMany: value.manyToMany, byPlate }
}

export function vehicleIssue(car, plateId, links = DEFAULT_VEHICLE_LINKS) {
  const part = vehiclePart(car, plateId)
  return modelFitIssue(part, plateId) || (links.byPlate[plateId]?.includes(part.id) ? '' : '本方案未将该车型关联到' + plateName(plateId))
}

// 旧车始终按原驱动解释。仅给新增车辆预选允许自动建图的默认车型，手选车型必须由用户指定。
export function initialVehicleId(plateId, links) {
  const part = defaultVehicle(plateId)
  return vehicleIssue({ partId: part.id }, plateId, links) ? '' : part.id
}

export function vehicleOptions(plateId, links) {
  return vehicleModels.map(part => {
    const issue = vehicleIssue({ partId: part.id }, plateId, links)
    const status = !issue ? '' : !part.vehicle.driveType ? '待确认' : modelFitIssue(part, plateId) ? '驱动不适配' : '未关联'
    return { id: part.id, name: part.name, status }
  }).sort((a, b) => Number(!!a.status) - Number(!!b.status))
}
export function vehicleMarks(lines) {
  return lines.flatMap(line => lineVehicles(line).map(car => {
    const part = vehiclePart(car, line.plateId)
    return { id: car.id, partId: part.id, name: car.id, kind: VEHICLE_MARK_KINDS[part.id], lineId: line.id }
  }))
}

export function nextVehicleId(ids) {
  const used = new Set(ids)
  let n = 1
  while (used.has('RGV-' + String(n).padStart(2, '0'))) n++
  return 'RGV-' + String(n).padStart(2, '0')
}

export function newLine(lines = [], plateId = 'friction', name = '', partId = defaultVehicle(plateId).id) {
  let n = 1
  const number = () => String(n).padStart(2, '0')
  const cars = new Set(vehicleIds(lines))
  while (cars.has('RGV-' + number()) || lines.some(line => line.id === 'line-' + n || line.name === '线路 ' + number())) n++
  return { id: 'line-' + n, name: name.trim() || '线路 ' + number(), plateId,
    vehicle: bindVehicle('RGV-' + number(), partId) }
}

// 两款旋转切轨现场已明确排除。未核对的机构保留现有摩擦板配置。
export function compatibilityError(moduleId, plateId) {
  if (plateId === FRICTION_PLATE.id) return ''
  if (plateId !== PIN_RACK_PLATE.id) return '未知轨道板型'
  if (moduleId === 'straight') return ''
  if (moduleId === 'rotation-left' || moduleId === 'rotation-right') return '旋转切轨 A、B 仅适配摩擦板，齿轮齿条板线路不可使用'
  return '该机构的齿轮齿条板适配尚未确认'
}

export function normalizeLines(lines) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('地图至少需要一条线路')
  const ids = new Set(), names = new Set(), cars = new Set()
  function unique(raw, used, label) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 64) throw new Error(label + '无效')
    const value = raw.trim()
    if (used.has(value)) throw new Error(label + '重复：' + value)
    used.add(value)
    return value
  }
  return lines.map(line => {
    const id = unique(line?.id, ids, '线路编号')
    const name = unique(line.name, names, '线路名称')
    const plateId = line.plateId
    if (!PLATES.some(p => p.id === plateId)) throw new Error(name + ' 的板型无效')
    if (Object.hasOwn(line, 'vehicles') && Object.hasOwn(line, 'vehicle')) throw new Error(name + ' 不能同时指定 vehicle 和 vehicles')
    const entries = Object.hasOwn(line, 'vehicles') ? line.vehicles : lineVehicles(line)
    if (!Array.isArray(entries) || !entries.length) throw new Error(name + ' 至少需要一辆小车')
    const vehicles = Array.from(entries, car => {
      if (car && Object.hasOwn(car, 'partId')) {
        const bound = bindVehicle(unique(car.id, cars, '小车编号'), car.partId, car.liveSource)
        if (car.driveType !== bound.driveType) throw Error(bound.id + ' 的驱动与部件库车型不一致')
        return bound
      }
      if (!car || car.driveType !== plateId) throw new Error(name + ' 只能使用' + driveName(plateId) + '小车')
      return { id: unique(car.id, cars, '小车编号'), driveType: plateId, ...sourceFields(car.liveSource) }
    })
    return { id, ...new LineProperties({ name, plateId, liveDelay: line.liveDelay }), ...(vehicles.length === 1 ? { vehicle: vehicles[0] } : { vehicles }) }
  })
}

export function validateLineModule(item, line) {
  if (!line || item?.lineId !== line.id) return '轨道未指定有效线路'
  if (item.plateId !== undefined && item.plateId !== line.plateId) return '轨道板型与所属线路不一致'
  const error = compatibilityError(item.moduleId, line.plateId)
  if (error) return error
  if (line.plateId === PIN_RACK_PLATE.id) {
    if (item.taps?.length) return '齿轮齿条板的 T 形支线尚未确认'
    if (item.params?.slopeDeg) return '齿轮齿条直轨目前仅支持水平放置'
    const length = item.params?.length ?? 480
    if (!Number.isFinite(length) || length < 200 || length > 10000) return '齿轮齿条直轨长度应为 200–10000 mm'
  }
  return ''
}

export function bindLineModules(instances, lines) {
  const index = new Map(lines.map(line => [line.id, line]))
  const ids = new Set()
  return instances.map((item, i) => {
    const line = index.get(item?.lineId)
    const error = validateLineModule(item, line)
    if (error) throw new Error('第 ' + (i + 1) + ' 件：' + error)
    if (typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) throw new Error('轨道编号为空或重复：' + item.id)
    ids.add(item.id)
    return { ...item, plateId: line.plateId }
  })
}
