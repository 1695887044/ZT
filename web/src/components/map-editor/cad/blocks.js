import { buildPortIndex, getModule, worldPaths, stationWorld, validateMapMarkers } from '../../track-models/trackRegistry.js'
import { pathSegments, sampleAttachment } from '../../track-models/trackAttachmentPlacement.js'
import { resolveEditorPlacement } from '../mapEditorPlacement.js'
import { requireCad as check } from './dxf.js'

// 图块插入点和旋转角给出安装位姿。参数按注册表逐项要求，不借用预览默认值。
export const rails = Object.freeze({
  'track-straight':'straight', 'track-pin-rack':'straight', 'track-curve-left':'curve-left', 'track-curve-right':'curve-right',
  'track-rotation-left':'rotation-left', 'track-rotation-right':'rotation-right', 'track-lift':'lift',
  'track-translation':'translation', 'track-dual-transfer':'dual-transfer', 'track-rot90':'rot90_single', 'track-end-transfer':'end-transfer'
})
export const mounts = Object.freeze({'attachment-rfid':'rfid','attachment-qrcode':'qrcode','attachment-mark':'mark','attachment-sensor':'photoelectric'})
const fields = {length:'LENGTH',pitch:'PITCH',opening:'OPENING',slopeDeg:'SLOPEDEG',travel:'TRAVEL'}
export const blockSpec = {
  carSeparator:',', horizontalOnly:false, stations:['RGV_STOP'],
  blocks: {RGV_TRACK:['ID','PART','HEIGHT','OPEN'],RGV_STOP:['HOST','KEY','OFFSET'],RGV_MOUNT:['HOST','PART','ID','PATH','OFFSET']},
  reference:'XY 为模型原点，HEIGHT 为模型 Y 毫米，插入角为 yawDeg。OPEN 填全部开放端口，逗号分隔，无则填 -。',
  placement:'每个 drawing 参数必填，无关参数留 -。工位从直轨中心量取，附件从实体路径起点量取。插入点与里程投影须一致。分侧附件要求 SIDE。',
  parts:{
    ...Object.fromEntries(Object.entries(rails).map(([id,moduleId])=>{
      const plate = id==='track-pin-rack'?'pin-rack':'friction'
      return [id,{layer:'RGV_{line}_MODULE',entity:'INSERT',block:'RGV_TRACK',plate:plate.toUpperCase(),
        params:Object.fromEntries(Object.keys(getModule(moduleId,plate).params).map(key=>[key,fields[key]]))}]
    })),
    ...Object.fromEntries(Object.keys(mounts).map(id=>[id,{layer:'RGV_{line}_MOUNT',entity:'INSERT',block:'RGV_MOUNT'}])),
    'rgv-dual':{layer:'RGV_INFO',entity:'INSERT',block:'RGV_LINE',drive:'FRICTION'},
    'rgv-pin-rack':{layer:'RGV_INFO',entity:'INSERT',block:'RGV_LINE',drive:'PIN-RACK'}
  }
}
function read(e, extra=[]) {
  const required=blockSpec.blocks[e.block]
  for (const k of required) check(e.attrs.get(k),e.label+' 缺少块属性 '+k)
  for (const k of e.attrs.keys()) check(required.includes(k)||extra.includes(k),e.label+' 不支持块属性 '+k)
  return Object.fromEntries(e.attrs)
}
function number(e,k) {
  const v=e.attrs.get(k)
  check(/^[+-]?(?:[0-9]+[.]?[0-9]*|[.][0-9]+)$/.test(v) && Number.isFinite(+v),e.label+' 请明确填写数值 '+k)
  return +v
}
function track(e,line,ids) {
  const a=read(e,Object.values(fields))
  check(/^[A-Za-z0-9_-]{1,48}$/.test(a.ID)&&!ids.has(a.ID),e.label+' 轨段编号无效或重复 '+a.ID)
  ids.add(a.ID)
  const {plateId}=line
  check(Object.hasOwn(rails,a.PART),e.label+' 未支持的轨道型号 '+a.PART)
  const moduleId=rails[a.PART], def=getModule(moduleId,plateId)
  check(def && blockSpec.parts[a.PART].plate===plateId.toUpperCase(),e.label+' 轨道与线路板型不匹配 '+a.PART)
  const params={}
  for (const [key,tag] of Object.entries(fields)) {
    if (Object.hasOwn(def.params,key)) params[key]=number(e,tag)
    else check(!a[tag]||a[tag]==='-',e.label+' 当前型号不接受 '+tag)
  }
  const status=resolveEditorPlacement(def,params)
  check(status.ok,e.label+' '+status.message)
  const item={id:a.ID,lineId:line.id,plateId,moduleId,params,name:def.name+' '+a.ID,
    x:e.x,z:e.z,y:number(e,'HEIGHT'),rot:e.angle*Math.PI/180,station:null}
  check(Math.abs(item.y)<=1e7,e.label+' 高度超出 10 km。')
  const open=a.OPEN==='-'?[]:a.OPEN.split(',').map(s=>s.trim())
  check(new Set(open).size===open.length && open.every(id=>def.ports(params).some(p=>p.id===id)),e.label+' OPEN 端口无效或重复。')
  return {item,open,source:e.label,partId:a.PART,yawDeg:e.angle}
}
function verifyPorts(rows) {
  const {entries,links}=buildPortIndex(rows.map(r=>r.item))
  const byId=new Map(rows.map(r=>[r.item.id,r]))
  const byKey=new Map(entries.map(p=>[p.key,p]))
  for (const p of entries) {
    const row=byId.get(p.instance.id), peer=byKey.get(links.get(p.key))
    const hint=row.source+' '+p.key+' '
    check(row.open.includes(p.portId)===!peer,hint+(peer?'已接通却声明开放':'端口没有对接，请核实连接或 OPEN'))
    if (!peer) continue
    check(Math.hypot(p.world.x-peer.world.x,p.world.z-peer.world.z,p.world.y-peer.world.y)<=0.0001 &&
      Math.abs(p.dir.dirX*peer.dir.dirZ-p.dir.dirZ*peer.dir.dirX)<=1e-6 &&
      p.dir.dirX*peer.dir.dirX+p.dir.dirZ*peer.dir.dirZ<0,hint+'与 '+peer.key+' 端面或水平朝向不一致。')
  }
}
function point(e,items,stops,tags,otherIds,allTags) {
  const station=e.block==='RGV_STOP'
  const a=read(e,station?[]:['SIDE'])
  const item=items.find(m=>m.id===a.HOST)
  check(item,e.label+' 找不到本线宿主 '+a.HOST)
  const offset=number(e,'OFFSET'),info={module:item.id,offset,source:e.label}
  let p
  if (station) {
    check(item.moduleId==='straight'&&item.plateId==='friction'&&!item.station&&Math.abs(offset)<item.params.length/2,
      e.label+' 每根摩擦直轨内部限一个工位。')
    check(['P','A','B'].includes(a.KEY)&&!stops.has(a.KEY),e.label+' 工位名无效或重复。')
    stops.add(a.KEY)
    item.station={key:a.KEY,offset}
    p=stationWorld(item).world
    Object.assign(info,{kind:'station',id:a.KEY})
  } else {
    check(Object.hasOwn(mounts,a.PART),e.label+' 未支持的附件 '+a.PART)
    const kind=mounts[a.PART], mount=getModule(item.moduleId,item.plateId).railPlate.mounts[kind]
    check(mount && /^[A-Za-z0-9_-]{1,80}$/.test(a.ID)&&!otherIds.has(a.ID)&&!(kind==='rfid'?tags:allTags).has(a.ID),e.label+' 附件不匹配或编号无效、重复。')
    if (kind==='rfid') {tags.add(a.ID);allTags.add(a.ID)} else otherIds.add(a.ID)
    check(mount.sided ? ['LEFT','RIGHT'].includes(a.SIDE) : !a.SIDE||a.SIDE==='-',e.label+' SIDE 与安装面不符。')
    const path=worldPaths(item,{physical:true}).find(x=>x.id===a.PATH)
    check(path,e.label+' 宿主无此实体安装路径 '+a.PATH)
    const marker={id:a.ID,offset,pathId:a.PATH,anchor:mount.anchor,...(mount.sided&&{side:a.SIDE.toLowerCase()})}
    item.markers??={}
    item.markers[kind]??=[]
    item.markers[kind].push(marker)
    const {error}=validateMapMarkers(item)
    check(!error,e.label+' '+error)
    p=sampleAttachment(pathSegments(path),offset)
    Object.assign(info,{kind,...marker})
  }
  check(p && Math.hypot(e.x-p.x,e.z-p.z)<=0.01,e.label+' 插入点与宿主里程位置不一致，请核对 HOST、OFFSET 和方向。')
  return {...info,x:p.x,y:p.y,z:p.z}
}
export function buildBlocks(entities, lines) {
  const tracks=entities.filter(e=>e.role==='MODULE')
  check(tracks.length && tracks.length<=256,'请在 MODULE 专用层放置 1 至 256 个 RGV_TRACK。')
  const cadOrigin={x:Math.min(...tracks.map(e=>e.x)),y:Math.max(...tracks.map(e=>e.y))}
  for (const e of entities) if (e.line) {
    e.x-=cadOrigin.x
    e.z=cadOrigin.y-e.y
    check(Math.max(Math.abs(e.x),Math.abs(e.z))<=1e7,e.label+' 超出 10 km。')
  }
  const ids=new Set(),otherIds=new Set(),allTags=new Set()
  const built=lines.map(line=>{
    const rows=tracks.filter(e=>e.line===line.id).map(e=>track(e,line,ids))
    check(rows.length,line.id+' 没有轨道块。')
    verifyPorts(rows)
    const modules=rows.map(r=>r.item),stops=new Set(),tags=new Set()
    const points=entities.filter(e=>e.line===line.id&&e.role==='MOUNT').map(e=>point(e,modules,stops,tags,otherIds,allTags))
    const segments=rows.map(({item, ...details})=>({module:item.id,type:item.moduleId,...details,x:item.x,y:item.y,z:item.z,params:item.params}))
    return {modules,config:{...line,segments,points}}
  })
  return {cadOrigin,built}
}
