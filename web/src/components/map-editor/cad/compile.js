import { readDrawing, requireCad as check } from './dxf.js'
import { buildPortIndex, getModule, parseMap, serializeMap, validateMapMarkers } from '../../track-models/trackRegistry.js'
import { normalizeLines, vehicleIds } from '../../track-models/lineConfig.js'
import { planLineRuns } from '../../track-models/lineRoutes.js'
import { planTraffic } from '../../track-models/lineTraffic.js'
import { checkLayout } from './layoutChecks.js'
import { buildBlocks } from './blocks.js'
import { createBoard, signTargets, starterTemplates } from '../../signs/signModel.js'

function attributes(entity, tags) {
  for (const tag of tags) check(entity.attrs.get(tag), entity.label + ' 缺少块属性 ' + tag + '。')
  for (const tag of entity.attrs.keys()) check(tags.includes(tag), entity.label + ' 不支持属性 ' + tag + '。')
  return Object.fromEntries(entity.attrs)
}

function readInfo(items) {
  const projects = items.filter(e => e.block === 'RGV_PROJECT')
  check(projects.length === 1, 'RGV_INFO 层必须有且只有一个 RGV_PROJECT 块。')
  const { PROJECT: project, REV: revision, SPEC: spec } = attributes(projects[0], ['PROJECT','REV','SPEC'])
  check(['RGV-CAD-1','RGV-CAD-2'].includes(spec), '不支持的交图协议，请按 RGV-CAD-1 或 RGV-CAD-2 出图。')
  for (const e of items) if (e.line) check((spec === 'RGV-CAD-2') === ['MODULE','MOUNT'].includes(e.role), e.label+' 图层与交图协议 '+spec+' 不符，请勿混用两版实体。')
  check(/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(project) && /^R\d{2}$/.test(revision), '请检查 PROJECT 项目编号和 REV 版次（例如 R01）。')
  const lines = normalizeLines(items.filter(e => e.block === 'RGV_LINE').map(e => {
    const { LINE: id, PLATE, DRIVE, CAR: car } = attributes(e, ['LINE','PLATE','DRIVE','CAR'])
    const ids = car.split(',').map(value => value.trim())
    check(/^[A-Z0-9][A-Z0-9-]{0,7}$/.test(id) && ids.every(value => /^[A-Z0-9][A-Z0-9-]{0,15}$/.test(value)),
      e.label + ' 线号或车号格式错误。多辆车请用英文逗号分隔，不能留空。')
    check(['FRICTION','PIN-RACK'].includes(PLATE) && DRIVE === PLATE, id + ' 的板型与驱动须同为 FRICTION 或 PIN-RACK。')
    return {id, name: id + ' · ' + project + ' ' + revision, plateId: PLATE.toLowerCase(),
      vehicles: ids.map(id => ({id, driveType: DRIVE.toLowerCase()})) }
  }).sort((a,b) => a.id.localeCompare(b.id,'en')))
  check(lines.length <= 16, '本版每张图最多 16 条独立线路。')
  for (const e of items) if (e.line) check(lines.some(l => l.id === e.line), e.label + ' 在 RGV_INFO 中找不到对应的线路块。')
  return {spec, project, revision, lines}
}

// 保留各条线路之间的相对位置。全图只平移一次，CAD +Y 朝上，地图 +Z 朝下。
function normalizeGeometry(items) {
  const segments = items.filter(e => e.role === 'RAIL' || e.role === 'END')
  check(segments.length && segments.length <= 256, '请在专用层绘制 1 至 256 根中心线。')
  const origin = {x: Math.min(...segments.flatMap(e => [e.x,e.endX])), y: Math.max(...segments.map(e => e.y))}
  for (const e of items) {
    if (e.role === 'INFO') continue
    const mm = n => {
      check(Math.abs(n) <= 1e7 && Math.abs(n-Math.round(n)) < 1e-5, e.label + ' 相对坐标应为整数毫米，跨度不超过 10 km。')
      return Math.round(n) || 0
    }
    e.x = mm(e.x-origin.x)
    e.z = mm(origin.y-e.y)
    if (e.role === 'POINT') continue
    check(mm(origin.y-e.endY) === e.z, e.label + ' 请沿 X 轴画水平直线。')
    const x2 = mm(e.endX-origin.x)
    e.right = Math.max(e.x,x2)
    e.x = Math.min(e.x,x2)
    e.length = e.right-e.x
  }
  return origin
}

function buildLine(line, entities) {
  const {id, plateId} = line, rack = plateId === 'pin-rack'
  const byX = (a,b) => a.x-b.x
  const rails = entities.filter(e => e.role === 'RAIL').sort(byX)
  const ends = entities.filter(e => e.role === 'END').sort(byX)
  const levels = [...new Set(rails.map(e => e.z))].sort((a,b) => a-b)
  check(levels.length === (rack ? 1 : 2), id + (rack ? ' 销齿往返线需要一排连续直轨。' : ' 摩擦闭环需要上下两排固定直轨。'))
  check(ends.length === (rack ? 0 : 2), id + (rack ? ' 销齿往返线不可加切轨。' : ' 左右两端各画一根活动轨，另一停靠位用辅助层表示。'))
  const [top,bottom] = levels, pitch = bottom-top
  const modules = [], points = [], segments = []
  function add(e, suffix, name, isEnd = false) {
    const moduleId = isEnd ? 'end-transfer' : 'straight'
    const def = getModule(moduleId,plateId)
    check(def, id + ' 板型不支持 ' + name)
    const params = isEnd ? {length:e.length, pitch} : {length:e.length}
    for (const [key, value] of Object.entries(params)) {
      const {min,max,label} = def.params[key]
      check(value >= min && value <= max, e.label + ' ' + label + ' 应为 ' + min + ' 至 ' + max + ' mm。')
    }
    const item = {id:id+'-'+suffix, lineId:id, plateId, moduleId, name:id+' '+name, params,
      x:e.x+e.length/2, y:0, z:isEnd ? top+pitch/2 : e.z, rot: suffix === 'TR' ? 3*Math.PI/2 : Math.PI/2, station:null}
    modules.push(item)
    segments.push({module:item.id, type:moduleId, x:e.x, z:e.z, length:e.length})
    e.item = item
  }
  for (const z of levels) {
    const row = rails.filter(r => r.z === z)
    row.forEach((e,i) => {
      check(!i || row[i-1].right === e.x, e.label + ' 与前一段有断口或重叠，请捕捉端点。')
      const upper = z === top
      add(e, (upper ? 'U' : 'D')+(i+1), (rack ? '销齿直轨' : upper ? '上直轨' : '下直轨')+(i+1))
    })
    if (!rack) {
      const [left,right] = ends
      check(left.right === row[0].x && right.x === row.at(-1).right && left.z === bottom && right.z === top,
        id+' 两排固定轨的左右接缝须对齐，左活动轨接下排左端，右活动轨接上排右端。')
      if (z === top) add(right,'TR','右端切轨',true)
      else add(left,'TL','左端切轨',true)
    }
  }
  const stops = new Set(), usedTags = new Set()
  for (const p of entities.filter(e => e.role === 'POINT').sort((a,b) => a.z-b.z || byX(a,b))) {
    const rail = rails.find(e => p.z === e.z && p.x > e.x && p.x < e.right)
    check(rail, p.label + ' 插入点必须落在本线某一根固定直轨内部，请避开接缝。')
    const item = rail.item, offset = p.x-rail.x
    const point = {module:item.id, x:p.x, z:p.z, offset}
    if (p.block === 'RGV_RFID') {
      const {ID: tag, SIDE} = attributes(p,['ID','SIDE'])
      check(/^[A-Za-z0-9_-]{1,80}$/.test(tag) && !usedTags.has(tag), p.label + ' RFID 编号无效或重复 ' + tag)
      usedTags.add(tag)
      check(['LEFT','RIGHT'].includes(SIDE), p.label + ' SIDE 请填 LEFT 或 RIGHT。')
      const side = SIDE.toLowerCase()
      item.markers ??= {rfid:[]}
      check(!item.markers.rfid.some(t => t.offset === offset && t.side === side), p.label + ' 同侧 RFID 安装点重复。')
      item.markers.rfid.push({id:tag, offset, side, anchor:getModule('straight',plateId).railPlate.mounts.rfid.anchor})
      points.push({...point, kind:'rfid', id:tag, side})
    } else {
      attributes(p,[])
      const key = p.block.slice(4)
      check(!rack && !stops.has(key) && p.z === (key === 'P' ? top : bottom), p.label + ' 仅摩擦闭环上排放一个 P、下排放一个 A。')
      stops.add(key)
      item.station = {key,offset:p.x-item.x}
      points.push({...point,kind:'station',id:key})
    }
  }
  check(rack || stops.size === 2, id+' 缺少 P 取货或 A 卸货工位块。')
  for (const item of modules) {
    const {error} = validateMapMarkers(item)
    check(!error, item.name + ' ' + error)
  }
  const x = Math.min(...segments.map(s => s.x)), width = Math.max(...segments.map(s => s.x+s.length))-x
  return {modules, config:{...line, flow:rack?'shuttle':'clockwise', x, z:top, width, pitch:rack?0:pitch, segments, points}}
}

function makeBoards(modules,lines) {
  const signs = {templates:starterTemplates().filter(t => ['car','track'].includes(t.id)), boards:[]}
  const targets = signTargets(modules,vehicleIds(lines))
  for (const target of targets) {
    if (!target.moving && !modules.some(m => target.key === 'module:'+m.id && getModule(m.moduleId,m.plateId).actions.length)) continue
    const board = createBoard(signs,target,target.moving?'car':'track')
    board.y = target.moving ? 70 : target.id.endsWith('-TL') ? 132 : 53
    signs.boards.push(board)
  }
  return signs
}

export function compileDxf(text) {
  const entities = readDrawing(text)
  const {spec, project, revision, lines} = readInfo(entities)
  const blocks = spec === 'RGV-CAD-2'
  const origin = blocks ? buildBlocks(entities,lines) : { cadOrigin:normalizeGeometry(entities) }
  const built = origin.built ?? lines.map(l => buildLine(l,entities.filter(e => e.line === l.id)))
  const modules = built.flatMap(b => b.modules)
  const map = serializeMap(modules,{lines, signs:makeBoards(modules,lines)})
  const read = parseMap(map)
  check(!read.error,read.error)
  checkLayout(read.instances)
  const plans = planLineRuns(read.instances,read.lines)
  const config = {spec,project,revision,units:'mm',cadOrigin:origin.cadOrigin, lines:built.map(b => b.config)}
  for (const {line,items,route,state} of plans) {
    const row = config.lines.find(l => l.id === line.id)
    const rack = line.plateId === 'pin-rack'
    const index = buildPortIndex(items)
    check(route && new Set(route.steps.map(s => s.instanceId)).size === items.length &&
      (blocks || (index.free.length === (rack?2:0) && route.jumps.length === (rack?0:2) &&
      Math.abs(route.length-items.reduce((sum,m) => sum+m.params.length,0)) < 1e-4)),
      line.id + ' 无法生成覆盖全部轨段的路线，请复核接缝和图层。')
    const { trialError } = planTraffic({ line, items, route })
    check(!trialError, line.id + ' ' + trialError)
    for (const p of row.points.filter(p => p.kind === 'station')) {
      const mark = route.marks[p.id]
      check(mark && Math.hypot(mark.x-p.x,mark.z-p.z,mark.y-(p.y??0)) < 1e-4,line.id+' 工位回读偏移 '+p.id)
    }
    row.route = {state,length:blocks ? Number(route.length.toFixed(3)) : Math.round(route.length),modules:route.steps.map(s => s.instanceId),connections:index.links.size/2}
  }
  return {map,config}
}
