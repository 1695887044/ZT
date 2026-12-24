// node engineering/motion-case.mjs <新目录>。原图三张 RFID 保留，教学补卡单独标记。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileCad } from './cad.mjs'
import { compileProject } from './project.mjs'
import { casePeriod, caseSignals, caseSource } from '../src/motion/caseReplay.js'
import { bindingKey } from '../src/motion/registry.js'
import { tagMap, targetsFor } from '../src/motion/route.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'
import { lineVehicles } from '../src/components/track-models/lineConfig.js'
import { projectFile, readDocument } from '../src/twin/designDocument.js'

const extras = {
  'L01-U1': [['0015',60],['0017',1160],['0018',1200]],
  'L01-U2': [['0006',2000],['0023',2900],['0024',2940]],
  'L01-TR': [['0011',300]],
  'L01-D1': [['0009',5940],['0072',5440],['0073',5400],['0005',950],['0047',100],['0048',60]],
  'L01-TL': [['0012',300]],
  'L02-U1': [['0030',300]],
  'L02-U2': [['0020',800],['0050',2350],['0040',3300]]
}
export function makeCase() {
  const dxf = new URL('../../docs/examples/rgv-cad-v1/DEMO-02_R01.dxf',import.meta.url)
  const base=compileCad(readFileSync(dxf,'utf8'))
  if (base.status!=='generated') throw Error('双线教学底图需要复核')
  const doc=base.doc, sheet='RFID-SIM-01'
  doc.drawings.push({id:sheet,title:'仿真附表 · 补充卡点，不属于原图',project:doc.project,revision:doc.revision})
  for (const line of doc.lines) {
    line.name=line.id==='L01'?'主线':'往返线'
    for (const track of line.tracks) {
      const bridge=track.partId==='track-end-transfer'
      for (const [id,offset] of extras[track.id]) {
        track.attachments??=[]
        track.attachments.push({id,offset,partId:'attachment-rfid',pathId:bridge?'transfer':'through',
          side:track.id==='L01-D1'?'right':'left',evidence:{sheet,location:track.id+' / '+id+' / '+offset+' mm'}})
      }
    }
  }
  const {project,map,report}=compileProject(doc)
  const design=project.designs[0], data=readDocument(design.document)
  const plans=planLineRuns(data.instances,data.lines), targets=targetsFor(plans)
  const bindings={}
  function bind(id,field,mode,points,settings={}) {
    const target=targets.find(t=>t.id===id)
    if(!target?.fields.some(f=>f.key===field)) throw Error('找不到部件属性 '+id+' / '+field)
    bindings[bindingKey(target,field)]={mode,...settings,points:Object.fromEntries(
      Object.entries(points).map(([key,variable])=>[key,{...caseSource.source,variable}]))}
  }
  const cards=[]
  for (const plan of plans) {
    const cars=lineVehicles(plan.line)
    if (cars.length!==1) throw Error('双线教学回放每条线仅提供一组模拟读卡变量')
    const vehicle=cars[0].id
    const variable=plan.line.name+'当前卡号'
    const {sorted,tags}=tagMap(plan)
    const expected=new Set(caseSignals[variable].map(row=>row[1]))
    if (expected.size!==sorted.length || [...expected].some(id=>tags.get(id)?.s==null)) throw Error('仿真卡号与地图不符')
    cards.push(...sorted.map(t=>({vehicle,card:t.id,track:t.module,routeMm:Math.round(t.s)})))
    bind('vehicle:'+vehicle,'tag','rfid',{value:variable})
  }
  bind('module:L01-TR','position','axis',{value:'右端横移毫米'},{min:0,max:500})
  bind('module:L01-TR','onboard','flag',{value:'右端在桥'})
  bind('module:L01-TL','position','switch',{home:'左端原位',end:'左端到位'},{outSec:2,backSec:1.5})
  bind('module:L01-TL','onboard','flag',{value:'左端在桥'})
  design.name='双车联动 · RFID 与端头切轨'
  design.document.motion={delay:3,bindings}
  const file=projectFile({...project,code:sheet,name:'双线输送 · RFID 定位案例',
    note:'打开设计后选「案例回放」。20 秒一轮，整场延时默认 3 秒。RGV-01 经右端伺服和左端气缸切轨闭环运行，RGV-02 往返。基于 DEMO-02 R01，补充卡点与信号均为本地模拟。'})
  return {project:file,map,input:doc,report:{...report,caseCode:file.code,cards,periodMs:casePeriod,events:caseSignals}}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const output=process.argv[2]
  if (!output) throw Error('请指定新的输出目录')
  const result=makeCase()
  mkdirSync(output)
  for (const [key,value] of Object.entries(result)) {
    writeFileSync(join(output,'RFID-SIM-01.'+key+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
  }
  console.table(result.report.cards)
}
