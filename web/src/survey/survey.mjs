// 距离一律为 mm。只有绘图时换算为 Three 场景单位。
import { getModule, placeModuleAtPort, worldPaths, worldPorts } from '../components/track-models/trackRegistry.js'
import { pathSegments, sampleAttachment } from '../components/track-models/trackAttachmentPlacement.js'
import { RFID_CARD_MM, MARK_PLATE_MM } from '../components/track-models/trackAttachments.js'
import { CURVE_RADIUS } from '../components/track-models/curveTrack.js'
import { MM } from '../components/track-models/railProfile.js'

export const types = {
  straight: { name: '直轨', options: [['straight','直行','straight','through']], hint: '按前进时间估算直轨长度，停车后可以修改。' },
  bend: { name: '固定弯轨', options: [['left','左弯','curve-left','through'],['right','右弯','curve-right','through']], hint: '演示采用部件库 R300 弯轨，两端各有 220 mm 直段。' },
  rotation: { name: '旋转切轨', options: [
    ['a-through','A 型 · 直行','rotation-left','a'],['a-left','A 型 · 左转','rotation-left','b'],
    ['b-through','B 型 · 直行','rotation-right','a'],['b-right','B 型 · 右转','rotation-right','b']
  ], hint: '直行走 A 口，转弯走 B 口。选择仅记录本趟走向，机械到位待核对。' },
  trapezoid: { name: '梯形切轨', options: [['p1','位置 1'],['p2','位置 2'],['p3','位置 3']], hint: '出口对应关系和尺寸待核对。三条虚线仅示意三个位置。' },
  servo: { name: '伺服三向切轨', options: [['left','左位 −90°'],['center','中位 0°'],['right','右位 +90°']], hint: '使用部件库单件预览。位置仅用于显示，现场端口待核对。' }
}
export const SPEED = 300 // mm/s，示例恒速
export const straightRange = getModule('straight').params.length
export const round = n => Math.round(n * 1e6) / 1e6
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
export const count = (s, kind) => s?.points.filter(p => p.kind === kind).length ?? 0
export const maxOffset = s => Math.floor(s.lengthMm + 1e-7)
export const isReview = s => !s.moduleId || (s.mode === 'straight' && (s.lengthMm < straightRange.min || s.lengthMm > straightRange.max))
export const isFree = s => s.mode === 'straight' || s.mode === 'trapezoid'
export const widthMm = kind => kind === 'mark' ? MARK_PLATE_MM.stepLength * 2 + MARK_PLATE_MM.gap : RFID_CARD_MM.length
const origin = () => ({ world: {x:0,y:0,z:0}, dir: {dirX:1,dirY:0,dirZ:0} })
const two = n => String(n).padStart(2,'0')
const hex = n => n.toString(16).padStart(2,'0').toUpperCase()

// 预览件只提供局部可视化基准，不推导工程端口或可用连接。
// 伺服轨中位直轨与弧轨尾端取自单件模型的包围盒（见 scene.mjs）。
export function previewPoints(s) {
  if (s.mode !== 'servo') return [{x:0,z:0},{x:0,z:s.lengthMm}]
  const { half, tailEnd } = s.previewSize
  if (s.route === 'center') return [{x:0,z:0},{x:0,z:2*half}]
  const side = s.route === 'left' ? -1 : 1, radius = CURVE_RADIUS / MM
  const points = []
  for (let i=0; i<=96; i++) {
    const a = i * Math.PI / 192
    points.push({ x:side*radius*(1-Math.cos(a)), z:radius*Math.sin(a) })
  }
  points.push({x:side*tailEnd, z:radius})
  return points
}

export function makeSegment(serial, mode, route, previewSize, example=false) {
  const model = types[mode], row = model?.options.find(r=>r[0] === route)
  if (!row) throw Error('轨型与走向不匹配')
  const [, direction, moduleId=null, pathId=null] = row
  const partId = moduleId ? 'track-'+moduleId : mode === 'servo' ? 'track-servo-three-way' : null
  const s = {
    id:(example?'E':'S')+two(serial), mode, route, moduleId, partId, pathId,
    name:model.name+(mode==='straight'?'':' · '+direction),
    lengthMm:mode==='straight'?3200:1200, speedMmS:SPEED, points:[], collectedMm:0,
    ...(mode==='servo'?{ previewSize }:{}), ...(mode==='rotation'||!moduleId?{mechanicalFeedback:null}:{})
  }
  if (!isFree(s)) {
    const path = moduleId ? getModule(moduleId).paths({}).find(p=>p.id===pathId) : {points:previewPoints(s)}
    s.lengthMm=pathSegments(path).length
  }
  return s
}

// 端口与路径共用正式地图求解器。每一段的位置由上一个出口从头求解，改长后无累积平移。
export function layout(segments, initial = origin()) {
  let cursor = initial
  return segments.map((s,index)=>{
    const start = cursor
    let instance=null, path, end, extra=null
    if (s.moduleId) {
      const pose = placeModuleAtPort(s.moduleId, {length:s.lengthMm}, start.world, start.dir)
      instance = { id:s.id,moduleId:s.moduleId,plateId:'friction',...pose }
      const route = worldPaths(instance,{physical:true}).find(p=>p.id===s.pathId)
      path = pathSegments(route)
      const ports = worldPorts(instance), exit = ports.find(p=>p.id===route.to)
      end = {world:exit.world,dir:exit.dir}
      if (s.mode==='rotation') extra=ports.find(p=>p.id!==route.to && p.id!==route.from)
    } else {
      const {dirX,dirZ} = start.dir
      const points = previewPoints(s).map(p=>({x:start.world.x+p.x*dirZ+p.z*dirX, y:0, z:start.world.z+p.z*dirZ-p.x*dirX}))
      path=pathSegments({points})
      const yaw=path.segments.at(-1).yaw
      end={world:points.at(-1),dir:{dirX:Math.sin(yaw),dirY:0,dirZ:Math.cos(yaw)}}
    }
    cursor=end
    return {s,instance,path,start,end,extra,previous:segments[index-1]??null}
  })
}
export const sample = (part, mm) => sampleAttachment(part.path,clamp(mm,0,part.path.length))
export const atPoint = (part,p) => sample(part,p.offsetMm)
export function eventPlan(s, serial) {
  const l = maxOffset(s)
  const rows = s.mode==='straight' ? [[180,510,960,1450,2210,2670,2860,3050],[760,2350]] :
    s.mode==='bend' ? [[64,198,375,590,770,864],[285,708]] :
    s.mode==='rotation' ? [[45,155,l-115,l-38],[99,l-77]] :
    [[.08,.30,.57,.82,.94].map(t=>Math.round(t*l)),[Math.round(.44*l)]]
  let n=0
  return rows.flatMap((mmList,k)=>mmList.map((mm,i)=>({
    id:s.id+'-'+(++n), kind:k?'mark':'rfid',
    label:k?'M'+two(i+1):(s.mode==='straight'?'1F':s.mode==='bend'?'2F':'2C')+'00'+hex((serial-1)%255+1)+hex(i+1),
    elapsedS:mm/s.speedMmS, estimateMm:mm, offsetMm:mm, ...(k?{}:{side:'right'})
  }))).sort((a,b)=>a.offsetMm-b.offsetMm)
}
export function collect(s,events,elapsedS) {
  s.elapsedS=clamp(elapsedS,0,s.lengthMm/s.speedMmS)
  s.collectedMm=Math.min(s.lengthMm,s.elapsedS*s.speedMmS)
  while(events[s.points.length]?.estimateMm <= s.collectedMm+1e-7) s.points.push(events[s.points.length])
}
export function stopSegment(s,auto) {
  if (s.collectedMm<.001) return false
  s.stopReason=auto?'段末自动停车':'手动停车'
  s.estimatedLengthMm=s.collectedMm
  if (isFree(s)) s.lengthMm=Math.max(1,Math.round(s.collectedMm),...s.points.map(p=>p.offsetMm))
  s.partial=!isFree(s) && s.collectedMm<s.lengthMm-.01
  return true
}
export function exampleLine() {
  return [['straight','straight',1770],['bend','left'],['straight','straight',500]].map(([mode,route,length],i)=>{
    const s=makeSegment(i+1,mode,route,null,true)
    if (length) s.lengthMm=length
    collect(s,eventPlan(s,i+1),s.lengthMm/SPEED)
    stopSegment(s,true)
    return s
  })
}
export const sorted = (s,kind) => s.points.filter(p=>!kind||p.kind===kind).sort((a,b)=>a.offsetMm-b.offsetMm||a.estimateMm-b.estimateMm)
// 跨段只延续已完整采集的标准通路。外段点位按当前段的起点折算，
// 原始里程单独保留供绘图使用，不在外段上写入修改。
export function neighbors(s,p,mixed=false,segments=[s]) {
  const kind=mixed?null:p.kind,group=sorted(s,kind),i=group.indexOf(p)
  function adjacent(step){
    let index=segments.indexOf(s),shift=0
    if(index<0)return undefined
    while(segments[index+step]){
      const a=segments[index],b=segments[index+step]
      if(isReview(a)||isReview(b)||(step<0?b:a).partial)return undefined
      shift+=step<0?-b.lengthMm:a.lengthMm
      const other=sorted(b,kind).at(step<0?-1:0)
      if(other)return {...other,segmentId:b.id,nativeOffsetMm:other.offsetMm,offsetMm:Math.round(shift+other.offsetMm)}
      index+=step
    }
  }
  return {prev:group[i-1]??adjacent(-1),next:group[i+1]??adjacent(1),group}
}
export function adjust(s,p,key,value,mixed=false,segments=[s]) {
  if (!s || !p || !Number.isInteger(value) || value<0) throw Error('请输入非负整数，单位为 mm。')
  const {prev,next} = neighbors(s,p,mixed,segments)
  if ((key==='prev'&&!prev)||(key==='next'&&!next)) throw Error('本段没有该相邻点。')
  const mm = key==='prev' ? prev.offsetMm+value : key==='next' ? next.offsetMm-value : value
  if (mm<0||mm>maxOffset(s)) throw Error('点位超出轨段。距段起点应在 0 到 '+maxOffset(s)+' mm 之间。')
  if (key==='prev'&&next&&mm>=next.offsetMm || key==='next'&&prev&&mm<=prev.offsetMm)
    throw Error('这个间距会越过另一侧的点，请先移动相邻点。')
  p.offsetMm=mm
}
export function resizeSegment(s,length) {
  if (!isFree(s)) throw Error('固定规格的轨道不能拉伸。')
  if (!Number.isInteger(length)||length<1||length>straightRange.max) throw Error('请输入 1 至 '+straightRange.max+' mm 的整数。')
  if (s.points.some(p=>p.offsetMm>length)) throw Error('有点位超出新长度，请先移动点位。')
  s.lengthMm=length
}
export function distribute(s,kind) {
  const group=sorted(s,kind)
  if(group.length<3) throw Error('至少需要三个同类点位。')
  const first=group[0].offsetMm, span=group.at(-1).offsetMm-first
  if (span<widthMm(kind)*(group.length-1)) throw Error('首尾之间的空间不足，请先拉开首尾点。')
  for(let i=1;i<group.length-1;i++) group[i].offsetMm=first+Math.round(i*span/(group.length-1))
}
export function isUnsupported(s,p) {
  // 旋转机构的开放导向区没有连续腹板或顶槽。仅标记采集参考点。
  if(s.mode!=='rotation') return false
  const half=widthMm(p.kind)/2, straight=p.offsetMm+half<=204
  return !straight && p.offsetMm-half<s.lengthMm-(s.pathId==='a'?156:152.2)
}
export function overlap(s,p) {
  return s.points.some(q=>q!==p&&q.kind===p.kind&&p.side===q.side&&Math.abs(q.offsetMm-p.offsetMm)<widthMm(p.kind))
}
export function draft(segments) {
  const placed=layout(segments)
  return {
    format:'rgv-rfid-survey-preview',version:4,simulated:true,importable:false,unit:'mm',vehicle:segments[0]?.source?.vehicle??'RGV-01',
    positionMethod:segments[0]?.source?'reader report times × entered speed + first offset':'simulated speed × elapsed travel time',platePreview:'friction',status:'review',
    segments:placed.map(part=>{
      const {s,start,end,instance,previous}=part
      const review = isReview(s) || !!s.partial || (!!previous && (isReview(previous)||!!previous.partial))
      return {...s,from:previous?.id??null,placementStatus:review?'review':'simulation',
        geometry:{start,end,instance:isReview(s)?null:instance,previewOnly:review},
        counts:{rfid:count(s,'rfid'),mark:count(s,'mark')},
        points:s.points.map(p=>{
          const {prev,next}=neighbors(s,p,false,segments)
          return {...p,changed:p.offsetMm!==p.estimateMm,centerline:atPoint(part,p),
            anchor:p.kind==='mark'?'rail-top':'rail-web',
            review:review||isUnsupported(s,p)||overlap(s,p),
            previousId:prev?.id??null,nextId:next?.id??null,
            previousGapMm:prev?p.offsetMm-prev.offsetMm:null,nextGapMm:next?next.offsetMm-p.offsetMm:null}
        })}
    })
  }
}
