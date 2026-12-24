import { worldPaths, localToWorld, buildPortIndex } from '../../track-models/trackRegistry.js'
import { MM, RAIL_PROFILE } from '../../track-models/railProfile.js'
import { WHEEL_SPAN } from '../../track-models/lineTraffic.js'
import { SEAM } from '../../track-models/translationTrack.js'
import { RFID_CARD_MM, QRCODE_CARD_MM } from '../../track-models/trackAttachments.js'

// 根据模型实体做必要条件检查，不作为现场承载、动载或机械安全判定。
const flange = Number((RAIL_PROFILE.flangeWidth / MM).toFixed(6))
export const layoutLimits = Object.freeze({
  frictionFlangeMm: flange, rackBaseWidthMm: 50, wheelbaseMm: WHEEL_SPAN * 2,
  bridgeSeamPerEndMm: SEAM, minEndTransferLengthMm: 2 * (WHEEL_SPAN + SEAM),
  frictionWebCards: '同面按卡片长度检查，接缝两侧累计。不同线路按同高型材及横移范围复核。'
})
const eps = 1e-4
const label = item => item.lineId + ' / ' + item.id
const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z)

// 每个水平中心线段沿其法向扩展，端面不加长。端面对接与仅相切不算重叠。
function footprint(item, a, b, width) {
  const length = Math.hypot(b.x-a.x,b.z-a.z)
  if (length < eps || Math.abs(b.y-a.y) > eps) return null
  const x = (b.x-a.x)/length, z = (b.z-a.z)/length
  const half = [length/2,width/2], axes = [[x,z],[-z,x]]
  const cx = (a.x+b.x)/2, cz = (a.z+b.z)/2
  const radius = ([u,v]) => Math.abs(x*u+z*v)*half[0]+Math.abs(x*v-z*u)*half[1]
  const extent = radius([1,0])
  return {item,axes,radius,cx,cz,y:a.y,min:cx-extent,max:cx+extent}
}
function intersects(a,b) {
  if (a.item === b.item || Math.abs(a.y-b.y)>eps) return false
  for (const axis of [...a.axes,...b.axes]) {
    const d = Math.abs((b.cx-a.cx)*axis[0]+(b.cz-a.cz)*axis[1])
    if (d >= a.radius(axis)+b.radius(axis)-eps) return false
  }
  return true
}
function addRails(item, paths, add) {
  const { moduleId, params:{ pitch, length, opening } } = item
  const width = item.plateId === 'pin-rack' ? layoutLimits.rackBaseWidthMm : flange
  if (moduleId === 'end-transfer' && pitch < flange-eps) throw Error(label(item)+' 中心距 '+pitch+' mm 小于翼缘宽度 '+flange+' mm，轨道重叠。')
  if (['end-transfer','translation'].includes(moduleId)) {
    const span = moduleId === 'translation' ? opening : length
    if (span+eps < layoutLimits.minEndTransferLengthMm) throw Error(label(item)+' 活动轨扣除两端接缝后无法容纳前后轮组，长度至少需 '+layoutLimits.minEndTransferLengthMm+' mm。')
  }
  if (['end-transfer','translation','dual-transfer'].includes(moduleId)) {
    const half = (moduleId === 'translation' ? opening : length)/2
    const extra = moduleId === 'dual-transfer' ? 2*pitch : pitch
    add(footprint(item,localToWorld(item,{x:0,z:-half}),localToWorld(item,{x:0,z:half}),width+extra))
  }
  for (const {points} of paths) for (let i=1;i<points.length;i++) add(footprint(item,points[i-1],points[i],width))
}

// 将接缝两边的侧别转成同一个观察方向。对接时两端同为起点/终点，左右相反。
function webCards(item, paths, nearPorts) {
  if (item.plateId !== 'friction' || !item.markers) return
  for (const path of paths) {
    const length = path.points.slice(1).reduce((n,p,i)=>n+dist(p,path.points[i]),0)
    const rows = [['rfid',RFID_CARD_MM],['qrcode',QRCODE_CARD_MM]].flatMap(([kind,card]) =>
      (item.markers[kind] || []).filter(m=>m.pathId===path.id).map(m=>({...m,half:card.length/2})))
    rows.sort((a,b)=>a.offset-b.offset)
    const last = new Map()
    for (const row of rows) {
      const prior = last.get(row.side)
      if (prior && row.offset-prior.offset < prior.half+row.half-eps) throw Error(label(item)+' 同侧定位卡 '+prior.id+' 与 '+row.id+' 重叠，请调整里程。')
      last.set(row.side,row)
      if (item.moduleId !== 'straight') continue
      for (const [port,d] of [['in',row.offset],['out',length-row.offset]]) {
        if (d >= row.half*2) continue
        const key = item.id+':'+port
        if (!nearPorts.has(key)) nearPorts.set(key,[])
        nearPorts.get(key).push({...row,d,left:(row.side==='left') === (port==='out')})
      }
    }
  }
}

export function checkLayout(items) {
  const shapes = [], near = new Map()
  for (const item of items) {
    const paths = worldPaths(item,{physical:true})
    addRails(item,paths,shape=>{ if (shape) shapes.push(shape) })
    webCards(item,paths,near)
  }
  if (near.size) {
    const {links}=buildPortIndex(items)
    for (const [key,rows] of near) {
      const peer=links.get(key)
      for (const a of rows) for (const b of near.get(peer) || []) {
        if (a.left!==b.left && a.d+b.d<a.half+b.half-eps) throw Error(key+' 和 '+peer+' 接缝同侧定位卡 '+a.id+' 与 '+b.id+' 重叠。')
      }
    }
  }
  shapes.sort((a,b)=>a.min-b.min)
  for (let i=0;i<shapes.length;i++) {
    const a=shapes[i]
    for (let j=i+1;j<shapes.length && shapes[j].min<a.max-eps;j++) {
      const b=shapes[j]
      if (intersects(a,b)) throw Error(label(a.item)+' 与 '+label(b.item)+' 的同高轨道或横移范围重叠，请核对图层和位置。')
    }
  }
}
