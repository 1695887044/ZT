import { acceptsPayload, mountFaces, resolveFace, SIDE_ID } from '../track-models/vehicleMounts.js'
import { lineVehicles, vehiclePart } from '../track-models/lineConfig.js'

const object = x => !!x && typeof x === 'object' && !Array.isArray(x)
const same = (a, b) => a.vehicleId === b.vehicleId && a.plateId === b.plateId && a.faceId === b.faceId
const check = (ok, msg) => { if (!ok) throw Error(msg) }
const allowed = (face, id) => id === 'none' || acceptsPayload(face, id, face.anchor)

export function mapVehicles(lines) {
  return lines.flatMap(line => lineVehicles(line).map(car => ({
    vehicleId: car.id, modelId: vehiclePart(car, line.plateId).id
  })))
}

// 保留仍属于同一辆车、同一车型的安装面。旧索引用最后一个斜线分隔插件 ID。
export function pruneMapPayloads(settings, lines) {
  const vehicles = new Map(mapVehicles(lines).map(row => [row.vehicleId, row.modelId]))
  const next = { ...settings }
  if (settings.mounts) {
    next.mounts = settings.mounts.filter(row => {
      if (vehicles.get(row.vehicleId) === row.modelId) return true
      vehicles.delete(row.vehicleId)
      return false
    })
  }
  function keep(id, payloadId) {
    const model = vehicles.get(id)
    return model && allowed(mountFaces(model)[0], payloadId)
  }
  if (settings.selected) next.selected = Object.fromEntries(Object.entries(settings.selected).filter(([id, choice]) => keep(id, choice)))
  if (settings.bindings) next.bindings = Object.fromEntries(Object.entries(settings.bindings).filter(([key]) => {
    const split = key.lastIndexOf('/')
    return split > 0 && keep(key.slice(0, split), key.slice(split + 1))
  }))
  return next
}

// 方案沿用旧格式。mounts 为按安装面记录的扩展，单顶板保留旧版选择和变量索引。
export function validateMountSettings(settings, lines) {
  if (!Object.hasOwn(settings, 'mounts')) return
  check(Array.isArray(settings.mounts), '安装面配置应为列表')
  const vehicles = lines && new Map(mapVehicles(lines).map(row => [row.vehicleId, row.modelId]))
  const seen = []
  for (const row of settings.mounts) {
    check(object(row) && typeof row.vehicleId === 'string' && row.vehicleId.trim(), '缺少安装车辆')
    const face = resolveFace(row)
    check(!seen.some(s => same(s, row)), '同一安装面不能重复装载')
    seen.push(row)
    if (vehicles) check(vehicles.get(row.vehicleId) === row.modelId, '安装面与方案车型不符，请重新确认小车型号和负载')
    check(allowed(face, row.payloadId), '负载与安装面不匹配')
    check(object(row.bindings), '请检查安装面绑定')
    for (const [id, cfg] of Object.entries(row.bindings)) {
      check(id !== 'none' && allowed(face, id) && ['manual','plc','car'].includes(cfg?.source?.kind) && object(cfg.fields), '请检查安装面负载变量绑定')
    }
    if (face.anchor === 'payloadMount' && Object.hasOwn(settings.selected ?? {}, row.vehicleId)) {
      check(row.payloadId === settings.selected[row.vehicleId], '安装面与旧版负载选择冲突')
    }
  }
}

export function restoreMounts(saved, modelId, ids) {
  return restoreVehicleMounts(saved, ids.map(vehicleId => ({ vehicleId, modelId })))
}

export function restoreVehicleMounts(saved, vehicles) {
  if (saved != null) {
    check(object(saved), '负载存档无效')
    validateMountSettings(saved)
  }
  return vehicles.flatMap(({ vehicleId, modelId }) => mountFaces(modelId).map((face, i, faces) => {
    const address = { vehicleId, modelId, plateId: face.plateId, faceId: face.faceId }
    const stored = saved?.mounts?.find(s => same(s, address))
    if (stored) {
      check(stored.modelId === modelId, '负载存档车型不匹配')
      return { ...address, payloadId: stored.payloadId, bindings: { ...stored.bindings } }
    }
    const side = modelId === SIDE_ID
    const selected = Object.hasOwn(saved?.selected ?? {}, vehicleId) ? saved.selected[vehicleId] : undefined
    // 旧侧挂预览的唯一挂点明确位于 +X，新增 B 侧不得继承其变量。
    const legacy = !saved?.mounts && (faces.length === 1 || (side && face.plateId === 'side-a'))
    const bindings = {}
    if (legacy) for (const [key, cfg] of Object.entries(saved?.bindings || {})) {
      if (key.startsWith(vehicleId + '/')) {
        const id = key.slice(vehicleId.length + 1)
        if (allowed(face, id)) bindings[id] = cfg
      }
    }
    const payloadId = side && saved == null ? 'side-lift' : legacy ? selected ?? (side ? 'side-lift' : 'none') : 'none'
    check(allowed(face, payloadId), '旧负载无法确定适配面，请复核')
    return { ...address, payloadId, bindings }
  }))
}

export function saveMounts(rows, saved = {}, map = false) {
  const mounts = rows.map(r => ({ ...r, bindings: { ...r.bindings } }))
  const settings = { mounts }
  if (mounts.every(r => resolveFace(r).anchor === 'payloadMount')) {
    Object.assign(settings, saved, { mounts })
    settings.selected = map ? Object.create(null) : { ...saved?.selected }
    settings.bindings = map ? {} : { ...saved?.bindings }
    for (const row of mounts) {
      settings.selected[row.vehicleId] = row.payloadId
      for (const [id, cfg] of Object.entries(row.bindings)) settings.bindings[row.vehicleId + '/' + id] = cfg
    }
  }
  validateMountSettings(settings)
  return JSON.parse(JSON.stringify(settings))
}
