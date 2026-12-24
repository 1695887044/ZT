// 时间单位毫秒。只记录变化，但数值在长时间恒定后变化时，使用最近一次恒值采样作为插值起点。
const invalid = status => ({ status })
export function pointKey(p) {
  return JSON.stringify([p.kind || 'plc',p.deviceId,p.protocolId,p.templateId,p.variable,p.bit,!!p.hex])
}

// rows 为按采集时钟校验并处理完同线冲突的现场反馈。延后播放时也只看最新读数。
export function liveFeedback(rows, history, now, previous) {
  if (!rows.length) return { state:'unbound', label:'未接入数据' }
  let valid=0, seen=false, updatedAt=previous?.updatedAt
  for (const row of rows) {
    const times=Object.values(row.binding.points).map(p=>history.read(p,now).updatedAt)
    if (!times.length || !times.every(Number.isFinite)) continue
    seen=true
    if (row.value==null) continue
    valid++
    updatedAt=Math.max(updatedAt ?? 0,...times)
  }
  if (valid===rows.length) return {state:'valid',label:'反馈有效',updatedAt}
  if (valid) return {state:'partial',label:'部分反馈有效 '+valid+'/'+rows.length,updatedAt}
  if (updatedAt!=null || seen) return {state:'invalid',label:'反馈已失效',updatedAt}
  return {state:'waiting',label:'等待首帧'}
}

export function makeHistory() {
  const series = new Map()
  function append(id, t, value) {
    if (!Number.isFinite(t)) return
    let rows = series.get(id)
    if (!rows) series.set(id, rows = [])
    const prev = rows.at(-1)
    if (prev && t < prev.last) return
    if (prev && Object.is(prev.value,value)) prev.last = t
    else rows.push({ t, last: t, value })
    while (rows.length > 2 && rows[1].last < t - 65000) rows.shift()
    if (rows.length > 8192) rows.splice(0,1024)
  }
  function around(id,t) {
    const a = series.get(id) || []
    let lo=0, hi=a.length
    while (lo<hi) {
      const mid = (lo+hi) >>> 1
      if (a[mid].t <= t) lo=mid+1
      else hi=mid
    }
    return { prev:a[lo-2], left:a[lo-1], right:a[lo] }
  }
  function sample(p,t) { return around(pointKey(p), t) }
  function read(p,t) {
    const { left } = sample(p,t)
    return left ? { value:left.value, updatedAt:Math.min(t,left.last) } : invalid('正在缓冲')
  }
  return { append, around, sample, read, drop:id=>series.delete(id), clear:()=>series.clear() }
}
function bool(x, p) {
  if (x === undefined) return undefined
  if (![true,false,0,1,'0','1'].includes(x)) return null
  return Boolean(Number(x)) !== !!p.invert
}
function number(x) {
  return typeof x === 'number' || (typeof x === 'string' && x.trim()) ? Number(x) : NaN
}
function level(row) {
  const { left, right, point } = row
  const on=bool(left.value,point)
  return { on, time:left.t, next: right && bool(right.value,point) ? right.t : null }
}
function endPositions(samples,t,b) {
  const { home, end, forward, reverse } = Object.fromEntries(Object.entries(samples).map(([key,row])=>[key,level(row)]))
  if ([home,end,forward,reverse].some(v=>v?.on===null)) return invalid('开关量需要 0 或 1')
  if ((home?.on && end?.on) || (forward?.on && reverse?.on)) return invalid('互斥信号冲突')
  if (home?.on || end?.on) return { value:home?.on ? 0 : 1, status:home?.on ? '起点到位' : '终点到位' }
  // 必须实际见过有效端位再离开，否则两个低电平也可能是未知位置。
  const departed = key => {
    const row=samples[key]
    return row && bool(row.prev?.value,row.point) ? row.left.t : null
  }
  const a=departed('home'), z=departed('end')
  const from = a==null && z==null ? null : (a??-Infinity)>(z??-Infinity) ? 0 : 1
  const to=forward?.on ? 1 : reverse?.on ? 0 : from===null ? null : 1-from
  if (to===null) return invalid('等待端位或方向')
  const dest=to ? end : home, command=to ? forward : reverse
  const depart=to ? a : z
  const start=from===1-to && depart!=null ? depart : command?.on ? command.time : null
  const arrival=dest?.next
  if (start==null) return invalid('位置未知')
  const returnTime=(to ? home : end)?.next
  if (!command?.on && (arrival==null || arrival<=start || (returnTime!=null && returnTime<=arrival))) return invalid('等待对端确认')
  const seconds=to ? b.outSec : b.backSec
  const duration=arrival>start ? arrival-start : seconds*1000
  const f=Math.max(0,Math.min(0.999,(t-start)/duration))
  return { value:to ? f : 1-f, estimate:true, status:t-start>=duration ? '估算超时，待到位' : '行程估算' }
}
export function evaluate(b,history,t) {
  const rows={}
  for (const [key,p] of Object.entries(b.points)) {
    const row=history.sample(p,t)
    if (!row.left) return invalid('正在缓冲')
    rows[key]={...row,point:p}
  }
  if (b.mode==='switch') return endPositions(rows,t,b)
  const {left,right,point}=rows.value
  if (b.mode==='text') return { value:String(left.value), status:String(left.value) }
  if (b.mode==='rfid') return { left,right, value:left.value }
  if (b.mode==='flag') {
    const value=bool(left.value,point)
    return value==null ? invalid('开关量需要 0 或 1') : { value, status:value?'有效':'无效' }
  }
  let n=number(left.value)
  if (!Number.isFinite(n)) return invalid('数值无效')
  if (b.mode==='number') return { value:n,status:String(n) }
  const valid=x=>Number.isFinite(x) && x>=Math.min(b.min,b.max) && x<=Math.max(b.min,b.max)
  if (!valid(n)) return invalid('反馈超出标定范围')
  const lerp=right && t>left.last && right.t>left.last && valid(number(right.value))
  if (lerp) n+=(number(right.value)-n)*(t-left.last)/(right.t-left.last)
  const value=n===b.min ? 0 : (n-b.min)/(b.max-b.min)
  return { value, estimate:!!lerp, status:(lerp?'插值 ':'反馈 ')+Math.round(value*100)+'%' }
}
