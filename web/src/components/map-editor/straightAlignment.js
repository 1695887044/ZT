import { buildPortIndex, autoCloseGap, getModule, nextInstanceId, placeModuleAtPort,
  resizeStraightFreeEnd, resolveParams, validateMapMarkers, worldPorts } from '../track-models/trackRegistry.js'
import { plateOf, sameLine } from '../track-models/lineConfig.js'

const EPS = 1e-6
const dot = (a,b) => a.dirX*b.dirX + a.dirZ*b.dirZ
const reject = message => ({ message, candidates: [] })

// 沿选中轨的伸长方向投影，用直轨端面作基准。弯轨外露端口只参与最后的闭合检查。
export function alignmentReferences(items, id) {
  const original = items.find(item => item.id === id)
  if (original?.moduleId !== 'straight' || plateOf(original) !== 'friction') return reject('请选择摩擦板直轨。')
  if (original.taps?.length) return reject('带 T 接驳口的直轨请先复核支线连接。')
  const index = buildPortIndex(items)
  const ends = index.entries.filter(e => e.instance.id === id && !e.tap)
  const free = ends.find(e => !index.links.has(e.key))
  const fixed = ends.find(e => index.links.has(e.key))
  if (!free || !fixed) return reject(free ? '请先连接直轨的一端。' : '两端已连接，请选有自由端的直轨。')
  if (Math.abs(free.dir.dirY) > EPS) return reject('坡轨不支持平行对齐。')
  const project = p => (p.x-fixed.world.x)*free.dir.dirX + (p.z-fixed.world.z)*free.dir.dirZ
  const candidates = []
  for (const ref of items) {
    if (ref.id === id || ref.moduleId !== 'straight' || !sameLine(original,ref) || ref.taps?.length) continue
    const ports = worldPorts(ref)
    const end = ports.find(p => dot(p.dir,free.dir)>0)
    if (!end || Math.abs(end.dir.dirY)>EPS || Math.abs(end.world.y-free.world.y)>EPS) continue
    const start = ports.find(p => p !== end)
    const offset = project(start.world), target = project(end.world)
    const { length } = resolveParams(getModule('straight'), ref.params)
    if (Math.abs((target-offset)-length)>EPS || Math.abs(end.dir.dirX*free.dir.dirZ-end.dir.dirZ*free.dir.dirX)>EPS) continue
    const distance = Math.abs((end.world.x-free.world.x)*free.dir.dirZ-(end.world.z-free.world.z)*free.dir.dirX)
    if (distance<=EPS || target<=EPS || offset>=project(free.world)) continue
    candidates.push({ id: ref.id, name: ref.name || ref.id, length, target, sameStart: Math.abs(offset)<EPS,
      point: end.world, endKey: ref.id+':'+end.id, distance })
  }
  return { original, free, fixed, candidates: candidates.sort((a,b)=>a.distance-b.distance),
    message: candidates.length ? '' : '同线同层没有可用的平行直轨。' }
}

// 只在当前线有唯一缺口、相对端是基准轨或其固定弯轨时补齐。新编号避开其他线路。
function closeSquare(items, all, freeKey, ref) {
  const before = buildPortIndex(items)
  if (before.free.length !== 2 || items.some(i=>i.taps?.length)) return null
  const other = before.free.find(e=>e.key!==freeKey)
  const from = before.free.find(e=>e.key===freeKey)
  const both = other?.key===ref.endKey
  if (!from || !other || (!both && (!other.instance.moduleId.startsWith('curve-') ||
    !worldPorts(other.instance).some(p=>before.links.get(ref.endKey)===other.instance.id+':'+p.id)))) return null
  const bends = (port, list) => ['curve-left','curve-right'].map(moduleId => {
    const pose = placeModuleAtPort(moduleId,{},port.world,port.dir,'entry')
    const { lineId,plateId } = port.instance
    return { id:nextInstanceId([...all,...list]),moduleId,name:getModule(moduleId).name,lineId,plateId,
      x:pose.x,y:pose.y,z:pose.z,rot:pose.rot,params:pose.params }
  })
  const solutions = []
  for (const first of bends(from,items)) {
    for (const second of both ? bends(other,[first]) : [null]) {
      const added=second?[first,second]:[first]
      const trial=[...items,...added]
      const result=autoCloseGap(trial,first.id+':exit',second?second.id+':exit':other.key,{id:nextInstanceId([...all,...added])})
      if (result.status!=='closed' || result.mode!=='coaxial' || result.lateral>EPS || result.maxDeflectionDeg>0.0001 ||
          !result.fullClosed || result.routedModuleIds.length!==result.instances.length || Math.abs(result.addedInstance.params.slopeDeg || 0)>EPS) continue
      const after=buildPortIndex(result.instances)
      if ([...before.links].some(([key,peer])=>after.links.get(key)!==peer)) continue
      solutions.push({ items:result.instances, added:[...added,result.addedInstance], length:result.length })
    }
  }
  return solutions.length===1 ? solutions[0] : null
}

export function planAlignment(items, id, referenceId, all = items, equalOnly = false) {
  const refs = alignmentReferences(items,id)
  const ref = referenceId ? refs.candidates.find(c=>c.id===referenceId) : refs.candidates.length===1 ? refs.candidates[0] : null
  if (!ref) return { ...refs, message:refs.message || '请先指定一条基准直轨。' }
  const length = equalOnly || ref.sameStart ? ref.length : ref.target
  const resized = resizeStraightFreeEnd(items,id,length,{exact:true})
  const base = { ...refs, ref, length }
  if (resized.status!=='resized') return { ...base,message:resized.message }
  let adjusted = resized.instances
  if (resized.changed && refs.original.markers) {
    // 附件里程从 in 口量起，伸缩 in 口时补偿原里程。
    const markers = Object.fromEntries(Object.entries(refs.original.markers).map(([kind,list])=>[kind,
      list.map(m=>({...m, offset:Number(m.offset)+(resized.freePortId==='in'?resized.delta:0)}))]))
    const track = {...resized.replacement,markers}
    adjusted = adjusted.map(i=>i.id===id?track:i)
    const check = validateMapMarkers(track,markers,adjusted)
    if (check.error) return { ...base,message:check.error }
  }
  const closure = ref.sameStart && !equalOnly ? closeSquare(adjusted,all,resized.freeKey,ref) : null
  const end = worldPorts(resized.replacement).find(p=>p.id===resized.freePortId).world
  return { ...base, adjusted, end, delta:resized.delta, closure }
}
