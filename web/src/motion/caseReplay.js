import { pointKey } from './timeline.js'

// 仅供双线教学工程在浏览器内回放。卡号按轨道顺序出现，与数值大小无关。
export const casePeriod = 20000
const servo = [[0, 0]]
for (const start of [5500, 9300]) {
  for (let i = 0; i <= 20; i++) servo.push([start + i * 100, start === 5500 ? i * 25 : 500 - i * 25])
}
export const caseSignals = {
  '主线当前卡号': [[0,'0018'],[1300,'0001'],[3800,'0006'],[4700,'0023'],[4800,'0024'],
    [5200,'0011'],[8000,'0009'],[8600,'0072'],[8700,'0073'],[10600,'0002'],
    [13100,'0005'],[13900,'0047'],[14000,'0048'],[14400,'0012'],[17400,'0015'],[19900,'0017']],
  '往返线当前卡号': ['0030','0003','0020','0050','0040','0050','0020','0003'].map((v,i)=>[i*2500,v]),
  '右端横移毫米': servo,
  '右端在桥': [[0,0],[5200,1],[8000,0]],
  '左端原位': [[0,1],[14900,0],[19800,1]],
  '左端到位': [[0,0],[16900,1],[18300,0]],
  '左端在桥': [[0,0],[14400,1],[17400,0]]
}
export const caseSource = {
  source: { kind:'sample', deviceId:'rfid-loop-v1' }, label:'双线案例 · 本地模拟',
  points: Object.keys(caseSignals).map(variable=>({variable,label:variable}))
}
export const isSample = point => point.kind === 'sample'
export const isCasePoint = p => isSample(p) && p.deviceId === caseSource.source.deviceId &&
  Object.hasOwn(caseSignals,p.variable) && p.bit === undefined

const events = Object.entries(caseSignals).flatMap(([variable, rows]) => {
  const id = pointKey({...caseSource.source,variable})
  return rows.map(([time,value])=>({time,value,id}))
}).sort((a,b)=>a.time-b.time)

// 仅向通用历史缓存放入模拟时钟已抵达的事件。预热前几轮，切换延时可直接比较。
export function createCaseReplay(history) {
  let cursor = -Infinity
  return now => {
    const first = Math.floor(Math.max(cursor,now-85000)/casePeriod)
    for (let i=first; i<=Math.floor(now/casePeriod); i++) {
      for (const e of events) {
        const t=i*casePeriod+e.time
        if (t>cursor && t<=now) history.append(e.id,t,e.value)
      }
    }
    cursor=now
  }
}
