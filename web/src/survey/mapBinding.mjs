import { lineOf } from '../components/track-models/lineConfig.js'
import {
  buildPortIndex, getModule, mapMarkerPaths, parseMap, resolveParams, serializeMap, validateMapMarkers
} from '../components/track-models/trackRegistry.js'
import { pathSegments, physicalRailPaths } from '../components/track-models/trackAttachmentPlacement.js'

const MATCH_TOLERANCE_MM = 5
const SAMPLE_STEP_MM = 20
const DEFAULT_MAX_DISTANCE_MM = 20000
const LOOKAHEAD_STEPS = 3

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const round = (value, digits = 3) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
export const pathKeyOf = (instanceId, pathId) => JSON.stringify([instanceId, pathId])
const portKey = (instanceId, portId) => `${instanceId}:${portId}`

export function listBindablePaths(items, { lineId } = {}) {
  const rows = []
  for (const item of items) {
    if (lineId !== undefined && lineOf(item) !== lineId) continue
    const def = getModule(item.moduleId, item.plateId)
    const plate = def?.railPlate
    if (!plate?.mounts?.rfid) continue
    for (const path of mapMarkerPaths(item)) {
      const limits = plate.range(path.lengthMm, 'rfid')
      rows.push({
        key: pathKeyOf(item.id, path.id),
        instanceId: item.id,
        instanceName: item.name || item.moduleId,
        moduleId: item.moduleId,
        pathId: path.id,
        pathLabel: path.label || `${path.from || ''} → ${path.to || ''}`,
        lengthMm: path.lengthMm,
        minOffset: limits.min,
        maxOffset: limits.max,
        markerCount: item.markers?.rfid?.filter(m => m.pathId === path.id).length || 0
      })
    }
  }
  return rows
}

// 现场只读记录按 1-based 行号选段；连续停在同一张卡上的重复回报折叠为一次经过。
export function prepareBindingSequence(rows, { first = 1, last = rows?.length } = {}) {
  if (!Array.isArray(rows) || !rows.length) throw Error('没有可用的读卡记录。')
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > rows.length)
    throw Error('读卡记录起止行无效。')
  const sequence = []
  let previousTime = -Infinity
  for (let index = first - 1; index < last; index++) {
    const raw = rows[index]
    const uid = String(raw?.rfid ?? '').trim().toUpperCase()
    if (!/^[0-9A-F]{8}$/.test(uid)) throw Error(`第 ${index + 1} 条记录的 UID 不是 8 位十六进制。`)
    const time = Number(raw.time)
    if (!Number.isFinite(time) || time < previousTime) throw Error(`第 ${index + 1} 条记录时间无效或顺序异常。`)
    previousTime = time
    const mark = Number(raw.mark) || 0
    const previous = sequence.at(-1)
    if (previous && previous.uid === uid) {
      previous.lastRow = index + 1
      previous.count++
      previous.endTime = time
      previous.mark = Math.max(previous.mark, mark)
    } else {
      sequence.push({ uid, firstRow: index + 1, lastRow: index + 1, count: 1, time, endTime: time, mark, dist: raw.dist })
    }
  }
  return sequence
}

function closestOffset(segments, point) {
  let best = null
  for (const seg of segments) {
    const dx = seg.b.x - seg.a.x, dy = (seg.b.y || 0) - (seg.a.y || 0), dz = seg.b.z - seg.a.z
    const len2 = dx * dx + dy * dy + dz * dz || 1
    const t = clamp(((point.x - seg.a.x) * dx + ((point.y || 0) - (seg.a.y || 0)) * dy + (point.z - seg.a.z) * dz) / len2, 0, 1)
    const q = { x: seg.a.x + t * dx, y: (seg.a.y || 0) + t * dy, z: seg.a.z + t * dz }
    const distance = Math.hypot(point.x - q.x, (point.y || 0) - q.y, point.z - q.z)
    if (!best || distance < best.distance) best = { distance, offset: seg.start + t * seg.length }
  }
  return best
}

function buildTemplates(items) {
  const templates = []
  const byInstance = new Map()
  for (const item of items) {
    const def = getModule(item.moduleId, item.plateId)
    const plate = def?.railPlate
    if (!plate?.mounts?.rfid) continue
    const params = resolveParams(def, item.params)
    const physical = new Map(physicalRailPaths(def, params).map(path => [path.id, { path, geometry: pathSegments(path) }]))
    const markerPaths = new Map(mapMarkerPaths(item).map(path => [path.id, path]))
    const portCount = def.ports(params).length
    const list = []
    for (const variant of def.paths(params, item)) {
      for (const reverse of [false, true]) {
        const n = variant.points.length
        const points = reverse ? [...variant.points].reverse() : variant.points
        const jumpIndices = new Set((variant.jumps || []).map(j => reverse ? n - 2 - j.index : j.index))
        const pieces = []
        let distance = 0
        for (let i = 0; i < points.length - 1; i++) {
          if (jumpIndices.has(i)) continue
          const a = points[i], b = points[i + 1]
          const length = Math.hypot(b.x - a.x, (b.y || 0) - (a.y || 0), b.z - a.z)
          if (length < 1e-6) continue
          pieces.push({ a, b, length, start: distance })
          distance += length
        }
        if (!pieces.length) continue
        const samples = []
        for (const piece of pieces) {
          const count = Math.max(1, Math.ceil(piece.length / SAMPLE_STEP_MM))
          for (let k = 0; k <= count; k++) {
            const t = k / count
            samples.push({
              s: piece.start + t * piece.length,
              point: { x: piece.a.x + (piece.b.x - piece.a.x) * t, y: (piece.a.y || 0) + ((piece.b.y || 0) - (piece.a.y || 0)) * t, z: piece.a.z + (piece.b.z - piece.a.z) * t }
            })
          }
        }
        const variantFrom = reverse ? variant.to : variant.from
        const variantTo = reverse ? variant.from : variant.to
        const exactPaths = [...markerPaths.values()].filter(p => p.from === variantFrom && p.to === variantTo)
        const targetPaths = exactPaths.length ? exactPaths.map(p => [p.id, p]) : [...markerPaths]
        for (const [pathId, markerPath] of targetPaths) {
          const rail = physical.get(pathId)
          if (!rail) continue
          const matched = samples.map(sample => ({ s: sample.s, ...closestOffset(rail.geometry.segments, sample.point) }))
            .filter(match => match && match.distance <= MATCH_TOLERANCE_MM)
            .sort((a, b) => a.s - b.s)
          if (matched.length < 2 || matched.at(-1).s - matched[0].s < 5) continue
          const span = matched.at(-1).s - matched[0].s
          const loRaw = Math.min(...matched.map(m => m.offset)), hiRaw = Math.max(...matched.map(m => m.offset))
          if (hiRaw - loRaw < 5) continue
          const limits = plate.range(markerPath.lengthMm, 'rfid')
          const entryRaw = matched[0].offset, exitRaw = matched.at(-1).offset
          const entryOffset = clamp(entryRaw, limits.min, limits.max)
          const exitOffset = clamp(exitRaw, limits.min, limits.max)
          const lo = Math.max(limits.min, Math.min(entryOffset, exitOffset))
          const hi = Math.min(limits.max, Math.max(entryOffset, exitOffset))
          if (hi - lo < 1) continue
          const template = {
            key: `${item.id}|${pathId}|${variant.id}|${reverse ? 'r' : 'f'}|${lo.toFixed(1)}`,
            instanceId: item.id,
            instanceName: item.name || item.moduleId,
            moduleId: item.moduleId,
            pathId,
            variantId: variant.id,
            reversed: reverse,
            entryPort: reverse ? variant.to : variant.from,
            exitPort: reverse ? variant.from : variant.to,
            entryKey: portKey(item.id, reverse ? variant.to : variant.from),
            exitKey: portKey(item.id, reverse ? variant.from : variant.to),
            entryOffset: round(entryRaw < limits.min || entryRaw > limits.max ? (entryRaw < limits.min ? lo : hi) : entryOffset),
            exitOffset: round(exitRaw < limits.min || exitRaw > limits.max ? (exitRaw < limits.min ? lo : hi) : exitOffset),
            lo: round(lo), hi: round(hi),
            lengthMm: markerPath.lengthMm,
            weight: Math.max(1, span || markerPath.lengthMm),
            portsCount: portCount,
            isBranch: portCount > 2 || /transfer|rotation/.test(item.moduleId)
          }
          list.push(template)
          templates.push(template)
        }
      }
    }
    byInstance.set(item.id, list)
  }
  return { templates, byInstance }
}

function buildGraph(items) {
  const index = buildPortIndex(items)
  const { templates } = buildTemplates(items)
  const adjacency = new Map()
  const ensure = key => {
    if (!adjacency.has(key)) adjacency.set(key, [])
    return adjacency.get(key)
  }
  for (const entry of index.entries) ensure(entry.key)
  for (const [u, peer] of index.links) ensure(u).push({ to: peer, weight: 0.01, link: true })
  for (const template of templates) {
    ensure(template.entryKey).push({ to: template.exitKey, weight: template.weight, template })
  }
  return { adjacency, templates, links: index.links }
}

function templatesForPlacement(graph, placement) {
  const matching = graph.templates.filter(t => t.instanceId === placement.instanceId && t.pathId === placement.pathId)
  const inRange = matching.filter(t => placement.offset >= Math.min(t.entryOffset, t.exitOffset) - 2 && placement.offset <= Math.max(t.entryOffset, t.exitOffset) + 2)
  return { matching, usable: inRange.length ? inRange : matching }
}

function fractionOf(template, offset) {
  const delta = template.exitOffset - template.entryOffset
  if (Math.abs(delta) < 1e-6) return 0.5
  return clamp((offset - template.entryOffset) / delta, 0, 1)
}

// 多源 Dijkstra：允许小车从当前卡沿底图正向或反向行驶；每次仍沿明确的变体路径前进。
function dijkstraFrom(graph, placement) {
  const { usable } = templatesForPlacement(graph, placement)
  const dist = new Map(), parent = new Map(), done = new Set()
  for (const template of usable) {
    const fraction = fractionOf(template, placement.offset)
    for (const [node, cost] of [[template.entryKey, fraction * template.weight], [template.exitKey, (1 - fraction) * template.weight]]) {
      if (cost < (dist.get(node) ?? Infinity)) {
        dist.set(node, cost)
        parent.set(node, null)
      }
    }
  }
  while (true) {
    let current = null, best = Infinity
    for (const [node, cost] of dist) if (!done.has(node) && cost < best) { best = cost; current = node }
    if (current === null) break
    done.add(current)
    for (const edge of graph.adjacency.get(current) || []) {
      const nextCost = best + edge.weight
      if (nextCost > DEFAULT_MAX_DISTANCE_MM || nextCost >= (dist.get(edge.to) ?? Infinity)) continue
      dist.set(edge.to, nextCost)
      parent.set(edge.to, { from: current, edge })
    }
  }
  return { dist, parent }
}

function routeToNode(search, node) {
  const edges = [], nodes = [node]
  let cursor = node
  while (search.parent.get(cursor)) {
    const link = search.parent.get(cursor)
    edges.unshift(link.edge)
    nodes.unshift(link.from)
    cursor = link.from
  }
  return { edges, nodes }
}

function targetPlacement(t, offset) {
  return { instanceId: t.instanceId, pathId: t.pathId, offset: round(offset) }
}

function checkSingleMarker(item, placement, uid = '__bind_probe__') {
  const def = getModule(item.moduleId, item.plateId)
  const mount = def.railPlate.mounts.rfid
  const check = validateMapMarkers(item, { rfid: [{
    id: uid, pathId: placement.pathId, offset: placement.offset, anchor: mount.anchor, ...(mount.sided ? { side: 'right' } : {})
  }] })
  if (check.error) throw Error(`${item.name || item.id}（${item.id} / ${placement.pathId}）：${check.error}`)
}

export function proposeMapBindings({ items, lineId, rows, first, last, anchor, startPoint, overrides = {}, maxDistanceMm = DEFAULT_MAX_DISTANCE_MM }) {
  const scopeItems = items.filter(item => lineOf(item) === lineId)
  if (!scopeItems.length) throw Error('当前线路还没有预铺轨道，请先在地图编辑中铺设轨道。')
  const sequence = prepareBindingSequence(rows, { first, last })
  const paths = listBindablePaths(scopeItems)
  const pathLookup = new Map(paths.map(p => [p.key, p]))
  const graph = buildGraph(scopeItems)
  const existingByUid = new Map()
  for (const item of scopeItems) {
    for (const marker of item.markers?.rfid || []) {
      const placement = { instanceId: item.id, instanceName: item.name || item.moduleId, pathId: marker.pathId, offset: marker.offset, existing: true, label: marker.label || '' }
      if (!existingByUid.has(marker.id)) existingByUid.set(marker.id, [])
      existingByUid.get(marker.id).push(placement)
    }
  }

  const manualPlacement = (raw, stepIndex) => {
    if (!raw?.instanceId || !raw?.pathId) throw Error(`第 ${stepIndex + 1} 步人工轨道选择不完整。`)
    const spec = pathLookup.get(pathKeyOf(raw.instanceId, raw.pathId))
    if (!spec) throw Error(`第 ${stepIndex + 1} 步所选轨道不在当前线路或不可安装 RFID。`)
    const item = scopeItems.find(i => i.id === raw.instanceId)
    const placement = { instanceId: item.id, pathId: raw.pathId, offset: Number(raw.offset) }
    checkSingleMarker(item, placement, sequence[stepIndex].uid)
    return placement
  }

  const futureTargetAt = startIndex => {
    for (let j = startIndex; j < Math.min(sequence.length, startIndex + LOOKAHEAD_STEPS); j++) {
      const manual = overrides[j]
      if (manual?.instanceId && manual?.pathId) return { instanceId: manual.instanceId, pathId: manual.pathId, offset: Number(manual.offset) || 0 }
      const found = existingByUid.get(sequence[j].uid)
      if (found?.length === 1) return found[0]
    }
    return null
  }

  const describeCandidate = (placement, cost, template, connected = true) => {
    const spec = pathLookup.get(pathKeyOf(placement.instanceId, placement.pathId))
    return {
      ...placement,
      instanceName: spec?.instanceName || placement.instanceId,
      pathLabel: spec?.pathLabel || placement.pathId,
      label: `${spec?.instanceName || placement.instanceId}（${placement.instanceId}）· ${spec?.pathLabel || placement.pathId}`,
      costMm: Number.isFinite(cost) ? Math.round(cost) : null,
      exitPort: template?.exitPort || null,
      variantId: template?.variantId || null,
      connected
    }
  }

  const evaluateCandidate = (search, candidate, offset) => {
    const { usable } = templatesForPlacement(graph, candidate)
    let best = null
    for (const template of usable) {
      const toEntry = search.dist.get(template.entryKey) ?? Infinity
      const cost = toEntry + fractionOf(template, offset) * template.weight
      if (!Number.isFinite(cost) || cost > maxDistanceMm) continue
      if (!best || cost < best.cost) {
        const prefix = routeToNode(search, template.entryKey)
        best = { cost, template, routeEdges: [...prefix.edges, { template }], nodes: [...prefix.nodes, template.exitKey] }
      }
    }
    return best
  }

  const canReach = (fromPlacement, target) => {
    const search = dijkstraFrom(graph, fromPlacement)
    const templates = graph.templates.filter(t => t.instanceId === target.instanceId && t.pathId === target.pathId)
    return templates.some(t => (search.dist.get(t.entryKey) ?? Infinity) <= maxDistanceMm)
  }

  const steps = [], branches = [], branchSeen = new Set()
  const resolvedByUid = new Map()
  const initialStart = startPoint ? manualPlacement(startPoint, 0) : null
  let prev = initialStart ? { placement: initialStart, step: { time: sequence[0].time }, info: { uid: '起点', order: 0, isStartPoint: true } } : null, blockedBy = -1

  for (let index = 0; index < sequence.length; index++) {
    const entry = sequence[index]
    const rowLabel = entry.firstRow === entry.lastRow ? `第 ${entry.firstRow} 条` : `第 ${entry.firstRow}–${entry.lastRow} 条（折叠 ${entry.count} 次重复）`
    const baseStep = { step: index, order: index + 1, uid: entry.uid, sourceRange: rowLabel, rowCount: entry.count, time: entry.time, mark: entry.mark }

    if (blockedBy >= 0 && !overrides[index]) {
      steps.push({ ...baseStep, status: 'blocked', message: `第 ${blockedBy + 1} 步尚未确认，顺序定位暂停；也可先单独指定本步位置。` })
      continue
    }
    // 若用户直接给被阻塞的后续步骤指定了位置，可从该人工锚点恢复后续顺序判断。
    if (blockedBy >= 0 && overrides[index]) {
      const manual = manualPlacement(overrides[index], index)

      const result = { ...baseStep, status: 'proposed', manual: true, connected: false, warning: `本步为人工指定位置，前面仍有第 ${blockedBy + 1} 步未确认；分支证据仅从本步之后连续计算。`, offset: manual.offset, placement: manual, instanceId: manual.instanceId, pathId: manual.pathId, candidates: [] }
      steps.push(result)
      if (!resolvedByUid.has(entry.uid)) resolvedByUid.set(entry.uid, { instanceId: manual.instanceId, pathId: manual.pathId, offset: manual.offset })
      prev = { placement: manual, step: entry, info: result }
      blockedBy = -1

      continue
    }

    const existingForUid = existingByUid.get(entry.uid) || []
    let conflictingOverride = null
    if (overrides[index] && existingForUid.length) {
      const candidate = manualPlacement(overrides[index], index)
      const exact = existingForUid.some(p => p.instanceId === candidate.instanceId && p.pathId === candidate.pathId && Math.abs(p.offset - candidate.offset) < 1e-6)
      if (!exact) conflictingOverride = { candidate, existing: existingForUid[0] }
    }
    if (conflictingOverride) {
      const old = conflictingOverride.existing
      steps.push({ ...baseStep, status: 'unreachable', message: `UID ${entry.uid} 已在底图绑定于 ${old.instanceName}（${old.pathId}，${old.offset} mm），本模式不覆盖旧点位；请先在地图编辑器调整旧点，或清除本行人工指定。` })
      blockedBy = index
      continue
    }

    if (!prev) {
      let placement = null, manual = false, existing = false
      if (overrides[0]) {
        placement = manualPlacement(overrides[0], 0); manual = true
      } else {
        const found = existingByUid.get(entry.uid) || []
        if (found.length > 1) {
          steps.push({ ...baseStep, status: 'ambiguous', message: '底图中存在多个相同 UID 点位，请指定首卡位置。', candidates: found.map(p => describeCandidate(p, 0, null, true)) })
          blockedBy = 0
          continue
        }
        if (found.length === 1) { placement = { instanceId: found[0].instanceId, pathId: found[0].pathId, offset: found[0].offset }; existing = true }
        else if (anchor?.instanceId && anchor?.pathId) {
          placement = manualPlacement(anchor, 0); manual = true
        }
      }
      if (!placement) {
        steps.push({ ...baseStep, status: 'needs-anchor', message: '首卡尚未在底图上，请选择它所在的轨道与初始里程作为起点锚点。', candidates: paths.map(p => ({ instanceId: p.instanceId, pathId: p.pathId, offset: round((p.minOffset + p.maxOffset) / 2), label: `${p.instanceName}（${p.instanceId}）· ${p.pathLabel}` })) })
        blockedBy = 0
        continue
      }
      const result = { ...baseStep, status: existing ? 'existing' : 'proposed', manual, connected: true, offset: placement.offset, placement, instanceId: placement.instanceId, pathId: placement.pathId, message: existing ? '首卡已在底图上，直接作为起点锚点' : (manual ? '人工指定首卡锚点' : '') }
      steps.push(result)
      if (!resolvedByUid.has(entry.uid)) resolvedByUid.set(entry.uid, { ...placement })
      prev = { placement, step: entry, info: result }
      continue
    }

    const foundExisting = existingByUid.get(entry.uid) || []
    let status, candidates = [], best = null, chosen = null, manual = false, message = '', warning = ''

    if (overrides[index]) {
      manual = true
      chosen = manualPlacement(overrides[index], index)
      status = 'proposed'
      const search = dijkstraFrom(graph, prev.placement)
      best = evaluateCandidate(search, chosen, chosen.offset)
      if (best) chosen = { ...chosen, offset: round(chosen.offset) }
    } else if (resolvedByUid.has(entry.uid)) {
      chosen = { ...resolvedByUid.get(entry.uid) }
      const search = dijkstraFrom(graph, prev.placement)
      best = evaluateCandidate(search, chosen, chosen.offset)
      if (best) { status = 'proposed'; message = '本次序列再次回到同一 UID，复用前面已确定的位置' }
      else { status = 'unreachable'; message = `本次序列回到同一 UID $ {entry.uid}，但与上一卡位置在底图上无法连通。` }
    } else if (foundExisting.length > 1) {
      status = 'ambiguous'
      message = '同一 UID 在当前线路出现多个点位。'
      candidates = foundExisting.map(p => describeCandidate(p, 0, null, true))
    } else if (foundExisting.length === 1) {
      const p = foundExisting[0]
      chosen = { instanceId: p.instanceId, pathId: p.pathId, offset: p.offset }
      const search = dijkstraFrom(graph, prev.placement)
      best = evaluateCandidate(search, chosen, chosen.offset)
      if (best) status = 'existing'
      else { status = 'unreachable'; message = `底图已有卡 ${entry.uid} 的位置与前一卡在当前搜索距离内无法连通，请核对前序分支。` }
    } else {
      const search = dijkstraFrom(graph, prev.placement)
      const grouped = new Map()
      for (const template of graph.templates) {
        if (search.dist.get(template.entryKey) === undefined) continue
        const key = pathKeyOf(template.instanceId, template.pathId)
        if (!grouped.has(key)) { const spec = pathLookup.get(key); grouped.set(key, { instanceId: template.instanceId, pathId: template.pathId, offset: round((spec.minOffset + spec.maxOffset) / 2) }) }
      }
      for (const raw of grouped.values()) {
        const offset = raw.offset
        const target = { ...raw, offset }
        const evaluated = evaluateCandidate(search, target, offset)
        if (evaluated) candidates.push({ target, evaluated, info: describeCandidate(target, evaluated.cost, evaluated.template, true) })
      }
      candidates.sort((a, b) => a.evaluated.cost - b.evaluated.cost)
      // 若前后序列中近期存在已知卡位（底图已绑或已人工指定），剔除无法继续衔接该后续卡的候选分支。
      const future = futureTargetAt(index + 1)
      if (future && candidates.length > 1) {
        const filtered = candidates.filter(c => canReach(c.target, future))
        if (!filtered.length) {
          candidates = []
          status = 'unreachable'
          message = `候选位置均无法衔接后续已知卡点 ${sequence[futureAtIndex(sequence, index, overrides, existingByUid)]?.uid || ''}，请核对底图连接或人工指定。`
        } else candidates = filtered
      }
      if (!status) {
        if (!candidates.length) { status = 'unreachable'; message = `从上一卡出发在可搜索距离内找不到能到达新卡 ${entry.uid} 的底图路径。` }
        else if (candidates.length === 1) { status = 'proposed'; chosen = candidates[0].target; best = candidates[0].evaluated; message = '按前后顺序与底图连通唯一匹配，里程为估算占位' }
        else { status = 'ambiguous'; message = '有多条底图路径可到达该新卡，请结合现场变轨/分支选择具体轨道。' }
      }
      if (chosen && !best) {
        best = candidates.find(c => c.target.instanceId === chosen.instanceId && c.target.pathId === chosen.pathId)?.evaluated
      }
    }

    const chosenCandidates = candidates.map(c => c.info || c)
    if (status === 'proposed' || status === 'existing') {
      const connected = manual && !best ? canReach(prev.placement, chosen) : Boolean(best)
      const result = {
        ...baseStep, status, manual, connected, offset: chosen.offset, placement: chosen,
        instanceId: chosen.instanceId, pathId: chosen.pathId,
        candidates: chosenCandidates,
        fromStartPoint: index === 0 && !!initialStart,
        message: (index === 0 && initialStart ? '从定义的空间起点向后匹配；' : '') + (message || (status === 'existing' ? '沿用底图已有卡位' : manual ? (connected ? '人工指定位置，与前一卡连通' : '人工指定位置，与前一卡未直接连通') : '')),
        ...(warning ? { warning } : {})
      }
      if (manual && !connected) result.warning = '所选位置与前一卡在底图上未找到连通路径，请确认是否跨线、轨道未接好或分支选错。'
      steps.push(result)
      if (best) {
        for (const edge of best.routeEdges) {
          const t = edge.template
          if (!t?.isBranch) continue
          const key = `${t.instanceId}|${t.variantId}|${prev.info.uid}|${result.uid}|${t.entryPort}|${t.exitPort}`
          if (branchSeen.has(key)) continue
          branchSeen.add(key)
          branches.push({
            instanceId: t.instanceId, instanceName: t.instanceName, moduleId: t.moduleId,
            variantId: t.variantId, entryPort: t.entryPort, exitPort: t.exitPort,
            fromUid: prev.info.uid, toUid: result.uid, fromOrder: prev.info.order, toOrder: result.order,
            basis: manual ? 'manual-plus-sequence' : status === 'existing' ? 'sequence-existing-card' : 'sequence-unique-path'
          })
        }
      }
      if (!resolvedByUid.has(entry.uid)) resolvedByUid.set(entry.uid, { instanceId: result.instanceId, pathId: result.pathId, offset: result.offset })
      prev = { placement: { instanceId: result.instanceId, pathId: result.pathId, offset: result.offset }, step: entry, info: result }
    } else {
      steps.push({ ...baseStep, status, message, candidates: chosenCandidates })
      blockedBy = index
    }
  }

  const summary = {
    total: steps.length,
    existing: steps.filter(s => s.status === 'existing').length,
    proposed: steps.filter(s => s.status === 'proposed').length,
    unresolved: steps.filter(s => !['existing', 'proposed'].includes(s.status)).length,
    connectedWarnings: steps.filter(s => s.warning).length
  }
  return { lineId, steps, branches, summary, ready: summary.unresolved === 0 }
}

function futureAtIndex(sequence, index, overrides, existingByUid) {
  for (let j = index + 1; j < Math.min(sequence.length, index + 1 + LOOKAHEAD_STEPS); j++) {
    if ((overrides[j]?.instanceId && overrides[j]?.pathId) || existingByUid.get(sequence[j].uid)?.length === 1) return j
  }
  return -1
}

// 原子生成写入快照：不增删轨道、不改尺寸/坐标/参数/端口连接，只追加新 RFID 点位并保留已有卡位。
export function prepareMapBinding(context, bindingResult) {
  const steps = Array.isArray(bindingResult) ? bindingResult : bindingResult?.steps
  if (!Array.isArray(steps) || !steps.length) throw Error('没有可写入的绑定结果。')
  const unresolved = steps.find(s => !['existing', 'proposed'].includes(s.status))
  if (unresolved) throw Error(`第 ${unresolved.order} 步（${unresolved.uid}）仍处于待确认或不可达状态，未写入任何点位。`)

  const { items, lines, vehicleLinks } = context
  const additionsByItem = new Map()
  for (const step of steps) {
    if (step.status === 'existing') continue
    if (!additionsByItem.has(step.instanceId)) additionsByItem.set(step.instanceId, [])
    additionsByItem.get(step.instanceId).push(step)
  }

  let addedCount = 0
  const addedPositions = new Map()
  const nextItems = items.map(item => {
    const additions = additionsByItem.get(item.id)
    if (!additions?.length) return item
    const def = getModule(item.moduleId, item.plateId)
    const mount = def?.railPlate?.mounts?.rfid
    if (!mount) throw Error(`轨道 ${item.id} 不支持 RFID 点位。`)
    const markers = Object.fromEntries(Object.entries(item.markers || {}).map(([kind, list]) => [kind, list.map(m => ({ ...m }))]))
    markers.rfid ||= []
    const rfidMarkers = [...markers.rfid]
    for (const step of additions) {
      if (addedPositions.has(step.uid)) {
        const prior = addedPositions.get(step.uid)
        if (prior.instanceId !== item.id || prior.pathId !== step.pathId || Math.abs(prior.offset - step.offset) > 1e-6)
          throw Error(`本次绑定结果中 UID $ {step.uid} 被分配到了不同位置，未写入。`)
        continue
      }
      addedPositions.set(step.uid, { instanceId: item.id, pathId: step.pathId, offset: step.offset })
      const existingIndex = rfidMarkers.findIndex(m => m.id === step.uid)
      if (existingIndex >= 0) {
        const existing = rfidMarkers[existingIndex]
        if (existing.pathId !== step.pathId || Math.abs(existing.offset - step.offset) > 1e-6)
          throw Error(`UID ${step.uid} 已在轨道 ${item.id} 绑定到其他位置，本次不覆盖旧点位。`)
        continue
      }
      addedCount++
      rfidMarkers.push({
        id: step.uid, pathId: step.pathId, offset: step.offset,
        label: step.manual ? '读卡绑定·人工确认' : '读卡绑定·估算',
        anchor: mount.anchor, ...(mount.sided ? { side: 'right' } : {})
      })
    }
    markers.rfid = rfidMarkers
    const check = validateMapMarkers(item, markers, items)
    if (check.error) throw Error(`${item.name || item.id}：${check.error}`)
    return { ...item, markers: check.markers || markers }
  })

  const beforeLinks = buildPortIndex(items).links
  const afterLinks = buildPortIndex(nextItems).links
  for (const [key, value] of beforeLinks) if (afterLinks.get(key) !== value) throw Error(`端口连接发生变化：${key}`)
  if (afterLinks.size !== beforeLinks.size) throw Error('端口连接数量发生变化。')
  for (let i = 0; i < items.length; i++) {
    const { markers: beforeMarkers, ...beforeRest } = items[i]
    const { markers: afterMarkers, ...afterRest } = nextItems[i]
    if (JSON.stringify(beforeRest) !== JSON.stringify(afterRest)) throw Error(`轨道 ${items[i].id} 的非点位属性发生变化。`)
  }
  if (lines) {
    const map = serializeMap(nextItems, { lines, vehicleLinks })
    const back = parseMap(map)
    if (back.error) throw Error(`地图回读校验失败：${back.error}`)
  }
  return { items: nextItems, added: addedCount, reused: steps.length - addedCount, lineId: bindingResult?.lineId }
}


