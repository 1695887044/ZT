import { ref } from 'vue'
import { newLine, DEFAULT_LINE, lineVehicles, vehiclePart } from '../track-models/lineConfig.js'
import { emptySigns } from '../signs/signModel.js'
import { createMapHistory } from './mapEditorHistory.js'

// 地图文档在应用生命周期内共享：从「地图编辑」切到「3D 演示」再回来，
// 编辑内容不会因视图卸载而丢失。首次从空白开始，示例仅在用户主动加载时进入编辑图。
// 内置双车演示由 DemoView 自己创建示例地图，不读写这份编辑文档。
export const editLines = ref([newLine()])
// 未定制关联的旧地图不补写字段。配置按整张地图共享，与单个车号和线路归属相互独立。
export const editVehicleLinks = ref(undefined)
export const activeLineId = ref(DEFAULT_LINE)
export const editMap = ref([])
export const editSigns = ref(emptySigns())
// 撤销记录与编辑文档同寿命，切到监控再回来仍可撤销，不保留隐藏的渲染器。
export const editHistory = ref(createMapHistory())

// 仅用于筛选保留的点位和负载，不作为地图存档。
export function retainedVehicleLines(before, after) {
  const oldLines = new Map(before.map(line => [line.id, line]))
  return after.flatMap(line => {
    const old = oldLines.get(line.id)
    if (old?.plateId !== line.plateId) return []
    const models = new Map(lineVehicles(old).map(car => [car.id, vehiclePart(car, old.plateId).id]))
    const vehicles = lineVehicles(line).filter(car => models.get(car.id) === vehiclePart(car, line.plateId).id)
    return vehicles.length ? [{ id: line.id, plateId: line.plateId, vehicles }] : []
  })
}

// 一并移除失效绑定，避免删除小车或轨段后复用其编号时接续旧设备的反馈。
export function keepMapBindings(config, lines, targets) {
  if (!config) return config
  const keys = new Set(targets.map(target => target.key))
  const cars = new Map(lines.flatMap(line => lineVehicles(line).map(car => [car.id, vehiclePart(car, line.plateId).id])))
  const entries = Object.entries(config.bindings)
  function retain(target, part) {
    if (target.startsWith('equipment:')) return true
    if (target.startsWith('payload:')) {
      const model = cars.get(target.slice(8))
      return model === 'rgv-dual' || (model === 'rgv-pin-rack' && part.startsWith('plugin:'))
    }
    if (target.startsWith('vehicle:')) {
      return part === cars.get(target.slice(8))
    }
    return keys.has(target) && targets.some(t=>t.key===target && t.partId===part)
  }
  const kept = entries.filter(([key]) => retain(...JSON.parse(key)))
  const instances = config.properties?.instances.filter(i=>retain(i.id,i.partId))
  if (kept.length===entries.length && instances?.length===config.properties?.instances.length) return config
  return { ...config, bindings:Object.fromEntries(kept), ...(instances && { properties:{...config.properties,instances} }) }
}

export function resetEditMap() {
  editLines.value = [newLine()]
  editVehicleLinks.value = undefined
  activeLineId.value = DEFAULT_LINE
  editMap.value = []
  editSigns.value = emptySigns()
  editHistory.value = createMapHistory()
}
