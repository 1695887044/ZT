import { compileDxf } from '../src/components/map-editor/cad/compile.js'
import { MAX_DXF_BYTES } from '../src/components/map-editor/cad/dxf.js'
import { buildPortIndex, parseMap, worldPorts } from '../src/components/track-models/trackRegistry.js'
import { PROJECT_SPEC } from './catalog.mjs'
import { check, checkCatalog } from './validate.mjs'
import { compileProject } from './project.mjs'
import { lineVehicles } from '../src/components/track-models/lineConfig.js'

// RGV-CAD-1 负责图层、图块及几何解释。只在这个适配器中使用其水平约束。
export function compileCad(text) {
  check(Buffer.byteLength(text) <= MAX_DXF_BYTES, 'DXF 超出文件大小限制', 'drawing')
  const { map, config } = compileDxf(text)
  const { instances, lines, error } = parseMap(map)
  check(!error, error, 'drawing')
  const { project, revision, spec } = config
  const { parts, drawings } = checkCatalog()
  check(Object.hasOwn(drawings, spec), '目录未声明图纸协议 ' + spec, 'drawing')
  const sheet = project + '_' + revision
  const evidence = location => ({ sheet, location })
  const doc = { spec: PROJECT_SPEC, status: 'ready', project, revision, units: 'mm',
    drawings: [{ id: sheet, title: spec + ' 线路布置图', project, revision }], lines: [] }
  for (const line of lines) {
    const items = instances.filter(m => m.lineId === line.id)
    const { links, free } = buildPortIndex(items)
    const partId = (type, match) => {
      const candidates = parts.filter(p => Object.hasOwn(drawings[spec].parts, p.id) && p.capability === 'map' && p.compatibility.plateIds.includes(line.plateId)
        && p.connections.type === type && match(p.connections))
      check(candidates.length === 1, line.id + ' 无法唯一确定部件 ' + type, line.id)
      return candidates[0].id
    }
    const tracks = items.map(item => {
      const { id, moduleId, params, station } = item
      const track = { id, partId: partId('rail', c => c.moduleId === moduleId), params: { ...params },
        evidence: evidence(item.name + ' / ' + id) }
      if (spec === 'RGV-CAD-1' && moduleId === 'straight' && line.plateId === 'friction') track.params.slopeDeg = 0
      if (station) track.station = { ...station, evidence: evidence(id + ' RGV_' + station.key) }
      for (const [kind, rows] of Object.entries(item.markers ?? {})) {
        for (const row of rows) {
          track.attachments ??= []
          track.attachments.push({ id: row.id, partId: partId('mount', c => c.kind === kind),
            pathId: row.pathId, offset: row.offset, ...(row.side && {side:row.side}), evidence: evidence(id + ' ' + kind + ' ' + row.id) })
        }
      }
      return track
    })
    const { x, y, z } = items[0]
    const vehicles = lineVehicles(line).map(car => ({ ...car, partId: partId('vehicle', () => true) }))
    doc.lines.push({ ...line, evidence: evidence('RGV_INFO / RGV_LINE ' + line.id),
      ...(line.vehicles ? { vehicles } : { vehicle: vehicles[0] }),
      origin: { x, y, z, yawDeg: spec === 'RGV-CAD-1' ? 90 : config.lines.find(l=>l.id===line.id).segments[0].yawDeg }, tracks,
      links: [...links].filter(([a, b]) => a < b), openPorts: free.map(p => p.key) })
  }
  const result = compileProject(doc)
  // 逐端回比 CAD 源模型，避免整体偏移、错选入口或镜像后仍能闭合。
  const built = parseMap(result.map).instances
  for (const item of instances) {
    const match = built.find(m => m.id === item.id)
    const ports = worldPorts(match)
    for (const p of worldPorts(item)) {
      const q = ports.find(candidate => candidate.id === p.id)
      check(q && Math.hypot(...['x', 'y', 'z'].map(k => q.world[k] - p.world[k])) < 1e-4,
        '与 DXF 端口不一致 ' + item.id + ':' + p.id, item.id)
    }
  }
  return { doc, ...result }
}
