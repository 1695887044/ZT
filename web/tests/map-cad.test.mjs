import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileDxf } from '../src/components/map-editor/cad/compile.js'
import { parseMap, serializeMap } from '../src/components/track-models/trackRegistry.js'
import { planLineRuns } from '../src/components/track-models/lineRoutes.js'

const read = file => readFileSync(new URL('../../docs/examples/rgv-cad-v1/'+file,import.meta.url),'utf8')
const base = read('DEMO-01_R01.dxf'), mixed = read('DEMO-02_R01.dxf')

// 在实际交付图的 ENTITIES 区修改组码，保持图框、标注、块定义不变。
function edit(source, change) {
  const lines = source.trimEnd().split(/\r?\n/)
  const pairs = []
  for (let i=0;i<lines.length;i+=2) pairs.push([Number(lines[i]),lines[i+1]])
  let start = pairs.findIndex(([k,v])=>k===2 && v==='ENTITIES')+1
  while (pairs[start][1] !== 'ENDSEC') {
    let end = start+1
    while (pairs[end][0] !== 0) end++
    const record = pairs.slice(start,end)
    const get = k => record.find(p=>p[0]===k)?.[1]
    const set = (k,v) => {
      const p = record.find(p=>p[0]===k)
      if (p) p[1] = v
      else record.push([k,v])
    }
    change({get,set,layer:get(8),type:get(0),name:get(2)})
    pairs.splice(start,end-start,...record)
    start += record.length
  }
  return pairs.flat().join('\n')+'\n'
}
for (const name of ['DEMO-01_R01','DEMO-02_R01']) {
  test(name+' 交付 CAD 直接生成对应地图和配置，JSON 可往返',()=>{
    const {map,config} = compileDxf(read(name+'.dxf'))
    assert.deepEqual(map,JSON.parse(read(name+'.map.json')))
    assert.deepEqual(config,JSON.parse(read(name+'.config.json')))
    const {instances,lines,signs,error} = parseMap(map)
    assert.equal(error,null)
    assert.deepEqual(serializeMap(instances,{lines,signs}),map)
    assert.ok(signs.templates.every(t=>t.items.every(item=>!item.plc)))
    const [loop,rack] = planLineRuns(instances,lines)
    assert.ok(Math.abs(loop.route.length-13200)<1e-5)
    assert.equal(loop.route.marks.P.x,1800)
    assert.equal(loop.route.marks.A.x,5400)
    assert.equal(loop.route.jumps.length,2)
    assert.equal(instances[0].markers.rfid[0].id,'0001')
    if (rack) {
      assert.equal(rack.state,'直轨往返')
      assert.equal(rack.route.length,6000)
      assert.equal(rack.items[0].z,2000)
      assert.equal(rack.items[0].markers.rfid[0].anchor,'rack-tag')
      assert.equal(config.lines[0].route.connections,5)
    } else assert.equal(config.lines[0].route.connections,4)
    assert.equal(signs.boards.length,2+lines.length)
  })
}
test('实线、插入点和属性改变时按实际值生成，允许反向画线、图纸整体平移和 BOM',()=>{
  const changed = edit(base,({get,set,type,name,layer})=>{
    if (type==='ATTRIB' && name==='CAR') set(1,'CAR-78')
    if (type==='ATTRIB' && name==='REV') set(1,'R08')
    if (!layer?.startsWith('RGV_') || layer==='RGV_INFO') return
    if (name==='RGV_P') set(10,2150)
    if (name==='RGV_RFID' && +get(20)===500) set(10,3101)
    if (type==='LINE') {
      const a = +get(10), b = +get(11)
      set(10,(b===7200?7180:b)-4444.25)
      set(11,a-4444.25)
      set(21,+get(21)?632:7)
    } else set(10,+get(10)-4444.25)
    set(20,+get(20)?632:7)
  })
  const {config,map} = compileDxf('\uFEFF'+changed)
  const [line] = config.lines
  assert.equal(config.revision,'R08')
  assert.deepEqual(config.cadOrigin,{x:-4444.25,y:632})
  assert.equal(line.width,7180)
  assert.equal(line.pitch,625)
  assert.equal(line.route.length,13180)
  assert.equal(map.modules[0].station.offset,-1450)
  assert.equal(map.modules[0].markers.rfid[0].offset,2501)
  assert.ok(map.signs.boards.some(b=>b.target==='vehicle:CAR-78' && b.mode==='timed'))
})
test('移到第二段的工位按本段左端定位，路线从含 P 的轨段起算',()=>{
  const {map,config} = compileDxf(edit(mixed,({set,name})=>{if(name==='RGV_P')set(10,3800)}))
  assert.equal(config.lines[0].route.modules[0],'L01-U2')
  assert.equal(map.modules.find(m=>m.id==='L01-U2').station.offset,-1300)
})
test('拒绝错误单位、DWG、二进制、截断、错误版本和缺标',()=>{
  for (const input of ['AC1032','AutoCAD Binary DXF\0',base.trimEnd().slice(0,-4),
    base.replace(/\$INSUNITS\s+70\s+4/,'$INSUNITS\n70\n1'),base.replace('RGV-CAD-1','RGV-CAD-3'),
    base.replaceAll('RGV_PROJECT','NO_PROJECT'),base.replaceAll('RGV_A\n','WRONG\n').replaceAll('RGV_A\r','WRONG\r')]) {
    assert.notEqual(input,base)
    assert.throws(()=>compileDxf(input))
  }
})
test('专用图层不猜测，阻断错层、非直线、斜线、断口、越界、非整数和错误插入点',()=>{
  for (const [key,value] of [[0,'ARC'],[8,'RGV_L11_RAIL'],[8,'RGV_L01_XXX'],[30,2],[21,123],[10,602],[10,600.3],[11,662],[11,'']]) {
    const bad = edit(base,({set,layer})=>{if(layer==='RGV_L01_RAIL')set(key,value)})
    assert.throws(()=>compileDxf(bad))
  }
  for (const [key,value] of [[10,600],[10,6600],[20,499],[50,90],[41,2],[8,'NOTE'],[67,1],[70,2]]) {
    assert.throws(()=>compileDxf(edit(base,({name,set})=>{if(name==='RGV_P')set(key,value)})))
  }
})
test('CAD 在 CAR 里列出同线多车，跨线可共用 RFID，生成独立车牌',()=>{
  const source = edit(mixed,({type,name,get,set})=>{
    if (type !== 'ATTRIB') return
    if (name === 'CAR') set(1, get(1) === 'RGV-01' ? 'RGV-01, RGV-03' : 'RGV-02,RGV-04')
    if (name === 'ID' && get(1) !== '0002') set(1, '2C00010D')
  })
  const { map, config } = compileDxf(source)
  assert.deepEqual(map.lines.map(l => l.vehicles.map(v => v.id)), [['RGV-01','RGV-03'],['RGV-02','RGV-04']])
  assert.deepEqual(config.lines.map(l => l.vehicles), map.lines.map(l => l.vehicles))
  assert.deepEqual(config.lines.map(l => l.points.find(p => p.kind === 'rfid').id), ['2C00010D','2C00010D'])
  assert.equal(map.signs.boards.filter(b => b.target.startsWith('vehicle:')).length, 4)
  assert.equal(parseMap(map).error, null)
})
test('CAD 拒绝多车空项、重复编号、错误格式、轨长不够及同线不同轨段重复卡号',()=>{
  const change = cars => edit(mixed,({name,type,get,set})=>{ if(type==='ATTRIB' && name==='CAR' && get(1)==='RGV-02') set(1,cars) })
  for (const cars of ['RGV-02,','RGV-02,RGV-02','RGV-02,RGV-01','RGV-02,wrong']) assert.throws(()=>compileDxf(change(cars)),/车号|小车编号/)
  assert.throws(()=>compileDxf(change(Array.from({length:20}, (_,i) => 'C'+i).join(','))),/车距不足/)
  assert.throws(()=>compileDxf(edit(mixed,({name,type,get,set})=>{ if(type==='ATTRIB' && name==='ID' && get(1)==='0002') set(1,'0001') })),/RFID.*重复/)
})
test('阻断板型不匹配、车号冲突、重复卡号、无效侧别、未知属性和销齿附件越界',()=>{
  for (const [key,value] of [['DRIVE','FRICTION'],['CAR','RGV-01'],['ID','0001'],['SIDE','UP'],['LINE','L01']]) {
    assert.throws(()=>compileDxf(edit(mixed,({name,type,set})=>{if(type==='ATTRIB' && name===key)set(1,value)})))
  }
  assert.throws(()=>compileDxf(edit(mixed,({get,name,set})=>{if(name==='RGV_RFID' && +get(20)<0)set(10,612)})),/里程/)
  assert.throws(()=>compileDxf(edit(base,({name,set})=>{if(name==='DRIVE')set(2,'PLC')})),/DRIVE/)
})
