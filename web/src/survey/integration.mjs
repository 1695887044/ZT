// 这里仅构建本地地图候选。工程端口、车型、板型、附件和序列化都由正式编辑器内核校验。
import { buildPortIndex, getModule, nextInstanceId, parseMap, serializeMap, validateMapMarkers, worldPaths } from '../components/track-models/trackRegistry.js'
import { lineOf, lineVehicles, newLine, vehicleIssue, vehiclePart, initialVehicleId } from '../components/track-models/lineConfig.js'
import { layout, isReview, isUnsupported, types, widthMm, sorted } from './survey.mjs'

const close=(a,b)=>Math.abs(a-b)<1e-5
export function destinations({items,lines,links}) {
  const choices=[]
  for (const line of lines) {
    if (line.plateId!=='friction') continue
    const cars=lineVehicles(line)
    if (!cars.length||cars.some(car=>vehicleIssue(car,line.plateId,links))) continue
    const own=items.filter(item=>lineOf(item)===line.id)
    if (!own.length) choices.push({line,key:'empty:'+line.id,label:line.name+' · 空线路'})
    else for (const port of buildPortIndex(own).free) {
      if (port.tap||Math.abs(port.dir.dirY)>1e-7) continue
      choices.push({line,port,key:'port:'+port.key,label:line.name+' · '+port.instance.id+' / '+(port.port.label||port.portId)})
    }
  }
  const model=initialVehicleId('friction',links)
  if (model) {
    const line=newLine(lines,'friction','',model)
    const name=vehiclePart(line.vehicle,line.plateId).name
    choices.push({key:'new',line,create:true,label:'新建 '+line.name+' · '+line.vehicle.id+' / '+name})
  }
  return choices
}
export function reviewSurvey(segments) {
  if (!segments.length) throw Error('请先巡线生成轨段。')
  const cards=new Set(),ids=new Set(),lasts=new Map()
  let mm=0
  for (const s of segments) {
    const fail=msg=>{throw Error(s.id+' '+s.name+'，'+msg)}
    if (!/^S\d+$/.test(s.id)||ids.has(s.id)) fail('只接受本次巡线生成的独立轨段。')
    ids.add(s.id)
    const row=types[s.mode]?.options.find(opt=>opt[0]===s.route)
    if (!row||!s.moduleId||row[2]!==s.moduleId||row[3]!==s.pathId||s.partId!=='track-'+s.moduleId)
      fail('该位置尚无已确认的地图端口，仅保留在巡线草稿。')
    if (!Number.isFinite(s.lengthMm)||isReview(s)) fail('直轨须在部件库长度范围内，请先调整长度。')
    if (s.partial) fail('未采到出口。请撤回这一段后重新采集。')
    if (s.mode!=='straight'&&(!Number.isFinite(s.collectedMm)||!close(s.lengthMm,s.collectedMm))) fail('固定件未完整采集。')
    if(s.source?.kind==='live'&&s.source.projectId!==segments[0].source?.projectId) fail('读卡记录所属项目不一致。')
    for(const p of sorted(s)) {
      if(!['rfid','mark'].includes(p.kind)||!Number.isFinite(p.offsetMm)||p.offsetMm<0||p.offsetMm>s.lengthMm) fail('点位类型或里程无效。')
      if(p.kind==='rfid') {
        if(!/^[0-9A-F]{8}$/.test(p.label)||p.side!=='right') fail('请核对卡号与安装侧。')
        if(cards.has(p.label))fail('UID '+p.label+' 重复。请核对采集区间。')
        cards.add(p.label)
      }
      if(isUnsupported(s,p))fail(p.label+' 位于开放导向区，请调整至有安装面的轨段。')
      const previous=lasts.get(p.kind)
      if(previous!==undefined && mm+p.offsetMm-previous<widthMm(p.kind)-1e-6)fail(p.label+' 与同面附件重叠，请调整间距。')
      lasts.set(p.kind,mm+p.offsetMm)
    }
    mm+=s.lengthMm
  }
}
function zRange(items) {
  let low=Infinity,high=-Infinity
  for(const item of items)for(const path of worldPaths(item,{physical:true}))for(const p of path.points){
    low=Math.min(low,p.z);high=Math.max(high,p.z)
  }
  return {low,high}
}
function checkJoins(before,after,expected) {
  const links=buildPortIndex(after).links
  for(const [key,value] of before) if(links.get(key)!==value)throw Error('原图连接 '+key+' 会改变，已取消加入。')
  for(const [a,b] of expected) if(links.get(a)!==b)throw Error('端口 '+a+' 与 '+b+' 无法正确接合。')
  if(links.size!==before.size+2*expected.length) throw Error('巡线路径会接到其他未选择的端口，请核对路线与起点。')
}
export function prepareSurvey(segments,ctx,key) {
  reviewSurvey(segments)
  if(segments.some(s=>s.source?.kind==='live'&&s.source.projectId!==ctx.projectId)) throw Error('读卡记录不属于当前编辑项目。')
  const dest=destinations(ctx).find(item=>item.key===key)
  if(!dest)throw Error('请选择可用的摩擦板空线路、空闲端口或独立新线。')
  const {line,port,create}=dest, initial=port?{world:port.world,dir:port.dir}:undefined
  const parts=layout(segments,initial),lines=create?[...ctx.lines,line]:ctx.lines
  const added=[],items=ctx.items.slice(),expected=[]
  let exit=port?.key
  for(const part of parts) {
    const {s,instance,path}=part
    if(!close(path.length,s.lengthMm))throw Error(s.id+' 的里程与部件库规格不一致。')
    const spec=getModule(instance.moduleId).paths(instance.params).find(p=>p.id===s.pathId)
    const id=nextInstanceId(items),markers={rfid:[],mark:[]}
    for(const p of s.points) markers[p.kind].push({id:p.label,pathId:s.pathId,offset:p.offsetMm,
      ...(p.kind==='rfid'?{side:p.side,anchor:'rail-web'}:{anchor:'rail-top'})})
    const item={id,name:s.name,lineId:line.id,plateId:line.plateId,moduleId:instance.moduleId,
      x:instance.x,y:instance.y,z:instance.z,rot:instance.rot,params:instance.params,station:null}
    const check=validateMapMarkers(item,markers,items)
    if(check.error)throw Error(s.id+' '+check.error)
    if(check.markers)item.markers=check.markers
    if(exit)expected.push([exit,id+':'+spec.from])
    exit=id+':'+spec.to
    items.push(item);added.push(item)
  }
  if(!port&&ctx.items.length){
    const top=zRange(ctx.items).high,bottom=zRange(added).low
    if(!Number.isFinite(top-bottom))throw Error('无法确认当前线路范围，请检查原有轨段。')
    for(const item of added)item.z+=top-bottom+1000
  }
  const before=buildPortIndex(ctx.items).links
  checkJoins(before,items,expected)
  const map=serializeMap(items,{lines,vehicleLinks:ctx.links})
  const back=parseMap(map)
  if(back.error)throw Error(back.error)
  checkJoins(before,back.instances,expected)
  for(const item of added){
    const saved=back.instances.find(i=>i.id===item.id)
    if(!saved||saved.moduleId!==item.moduleId||saved.lineId!==line.id)throw Error('轨道回读不一致。')
    for(const kind of ['mark','rfid']){
      const markers=item.markers?.[kind]??[],restored=saved.markers?.[kind]??[]
      if(markers.length!==restored.length||markers.some((p,i)=>p.id!==restored[i].id||p.pathId!==restored[i].pathId||p.side!==restored[i].side||!close(p.offset,restored[i].offset)))throw Error('附件回读不一致。')
    }
  }
  return {items,added,lines,lineId:line.id,create,label:dest.label}
}
