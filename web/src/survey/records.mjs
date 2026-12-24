import { makeSegment, isFree, straightRange } from './survey.mjs'

// 只接收已经展示的读卡回报，不引用设备请求、命令或连接对象。
export function readSnapshot({rows,vehicle,kind,projectId,carId,connectionId}) {
  if(!Array.isArray(rows)||!rows.length)return null
  return {vehicle,kind,projectId,carId,connectionId,
    rows:rows.map(({rfid,time,mark,dist,count,seq})=>({rfid,time,mark,dist,count,seq}))}
}
export function recordSegment(snapshot,settings,existing,size) {
  if(!snapshot?.rows.length)throw Error('没有可复核的读卡记录。')
  const {mode,route,first,last,speed,offset,length,markMode}=settings
  const {rows,...source}=snapshot
  if(existing.some(s=>s.source?.kind!==source.kind||s.source?.projectId!==source.projectId||s.source?.carId!==source.carId||s.source?.connectionId!==source.connectionId))
    throw Error('当前草稿来自其他采集来源，请先导出并重置。')
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>rows.length)throw Error('请按读取顺序选择有效的起止记录。')
  if(!Number.isFinite(speed)||speed<=0||!Number.isInteger(offset)||offset<0)throw Error('请填写正的估算速度和非负整数首卡里程。')
  const section=rows.slice(first-1,last)
  const s=makeSegment(existing.length+1,mode,route,size)
  if(isFree(s)){
    if(!Number.isInteger(length)||length<1||length>straightRange.max)throw Error('请填写本段长度，范围为 1 到 '+straightRange.max+' mm。')
    s.lengthMm=length
  }
  if(!['raw','coincident'].includes(markMode))throw Error('请核对 mark 字段的处理方式。')
  const used=new Set(existing.flatMap(t=>t.points.filter(p=>p.kind==='rfid').map(p=>p.label)))
  let previous=section[0].time,marks=0
  for(const [i,row] of section.entries()){
    const label=String(row.rfid??'').toUpperCase()
    if(!/^[0-9A-F]{8}$/.test(label))throw Error('第 '+(i+first)+' 条记录的 UID 不是 8 位十六进制。')
    if(used.has(label))throw Error('UID '+label+' 重复，请核对采集区间。')
    if(!Number.isFinite(row.time)||row.time<previous)throw Error('缺少有效回报时间或时间顺序异常。')
    if(!Number.isInteger(row.mark)||row.mark<0||row.mark>255||!Number.isInteger(row.dist))throw Error('读卡回报的 mark 或 dist 无效。')
    previous=row.time;used.add(label)
    const elapsedS=(row.time-section[0].time)/1000,mm=Math.round(offset+elapsedS*speed)
    if(mm>s.lengthMm)throw Error('第 '+(first+i)+' 条记录估算为 '+mm+' mm，超过本段长度。请核对选段和速度。')
    function add(kind,id){
      s.points.push({id:s.id+'-'+(s.points.length+1),kind,label:id,elapsedS,estimateMm:mm,offsetMm:mm,report:{...row},
        ...(kind==='rfid'?{side:'right'}:{})})
    }
    add('rfid',label)
    if(markMode==='coincident'&&row.mark>0)add('mark','M'+String(++marks).padStart(2,'0'))
  }
  s.source={...source,first,last,markMode,offset,firstTime:section[0].time,lastTime:previous}
  s.speedMmS=speed;s.elapsedS=(previous-section[0].time)/1000
  s.collectedMm=s.estimatedLengthMm=s.lengthMm
  s.stopReason='人工核对轨段范围';s.partial=false
  return s
}
