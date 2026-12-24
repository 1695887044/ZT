import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Group, Vector3 } from 'three'
import { createMounts, mountFaces, resolveFace, SIDE_ID } from '../src/components/track-models/vehicleMounts.js'
import { SIDE_FACES, SIDE_PLUGIN, createSideMountedRgv, sidePacket } from '../src/components/track-models/sideMountedRgv.js'
import { MM } from '../src/components/track-models/railProfile.js'
import { createPluginInstance, describePlugin } from '../src/components/payloads/pluginHost.js'
import { restoreMounts, saveMounts, validateMountSettings } from '../src/components/payloads/mountSettings.js'
import { makePacket } from '../src/components/payloads/payloadData.js'
import { blankDesign, readFile, designFile } from '../src/twin/designDocument.js'
import { bindVehicle, vehicleIssue } from '../src/components/track-models/lineConfig.js'
import { buildPart } from '../src/parts-library/partModels.js'
import topPlugin from '../../deploy/payloads/xyz-stage.payload.js'

const named = (root, name) => root.getObjectsByProperty('name', name)
const xyz = obj => obj.getWorldPosition(new Vector3()).divideScalar(MM)
const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-4, a + ' ≠ ' + b)
const [a,b] = SIDE_FACES, [deck] = mountFaces('rgv-dual')
const cfg = height => ({ source: {kind:'manual'}, fields:{ height:{value:height}, grip:{value:false} } })

test('侧挂双板 · 两板接触面、相反外法向、四组夹爪、同一车体随行', t => {
  const v = createSideMountedRgv()
  t.after(() => v.releasePayload())
  const [first, second] = v.lifts
  assert.notEqual(first.mount, second.mount)
  assert.equal(named(v.car, 'side-mounting-plate').length,2)
  const positions = v.lifts.map(l => named(l.tool, 'side-jaw').map(xyz))
  first.setPacket(sidePacket(240,false,120,0))
  second.setPacket(sidePacket(880,false,0,100))
  v.update(5)
  for (const [i, lift] of v.lifts.entries()) {
    const sign = i === 0 ? 1 : -1
    const plate = v.car.getObjectByName(lift.face.plateId).getObjectByName('side-mounting-plate')
    const edge = new Box3().setFromObject(plate)
    near((i ? edge.min.x : edge.max.x)/MM, sign*114)
    near(xyz(lift.mount).x, sign*114)
    near(lift.mount.getWorldDirection(new Vector3()).x,sign)
    assert.equal(lift.mount.parent.parent, plate.parent)
    assert.equal(named(lift.mount,'side-clamp').length,2)
    const fingers = named(lift.tool,'side-jaw')
    assert.equal(fingers.length,4)
    for (const [j, finger] of fingers.entries()) {
      const diff = xyz(finger).sub(positions[i][j])
      near(diff.y, i ? 880 : 240)
      near(diff.x, i ? j<2 ? 0 : -100 : j<2 ? 120 : 0)
    }
  }
  const starts = v.lifts.map(l => xyz(l.tool))
  for (const z of [190, -190, 0]) {
    v.setTravel(z)
    v.lifts.forEach((l,i) => near(xyz(l.tool).z-starts[i].z,z))
  }
})

test('装配拒绝 · 不能缺板、错面、假冒板尺寸或把上装插件挂到侧面', () => {
  assert.throws(()=>resolveFace({ ...a, faceId:'inner' }),/未声明/)
  assert.throws(()=>createMounts(SIDE_ID,()=>({node:new Group()})),/缺少安装板/)
  const top = describePlugin(topPlugin)
  for (const [def, address] of [[top,{}], [top,undefined], [top,a], [top,{...deck,widthMm:300}], [SIDE_PLUGIN,{...a,normal:'-X'}],
    [SIDE_PLUGIN,deck], [SIDE_PLUGIN,{ ...a,plateId:'deck' }], [SIDE_PLUGIN,{ ...b,faceId:'top' }],
    [top,mountFaces('rgv-single-head')[0]], [top,mountFaces('rgv-suspended')[0]]]) {
    let failed = 0, constructed = 0
    const mock = { ...def, create() { constructed++ } }
    assert.equal(createPluginInstance(mock,'car',address,()=>null,()=>failed++),null)
    assert.equal(failed,1)
    assert.equal(constructed,0)
  }
})

test('同面最多一件 · 拒绝跨面复用、漏选和不存在的板，替换先校验、按面释放', () => {
  const root = new Group()
  const mounts = createMounts(SIDE_ID, () => {
    const board = new Group(), plate = new Group(), node = new Group()
    root.add(board);board.add(plate,node)
    return {plate,node}
  })
  let disposed = 0
  const make = mountFace => ({type:'side-lift',def:SIDE_PLUGIN,mountFace,group:new Group(),dispose(){disposed++}})
  const first=make(a), other=make(b)
  assert.equal(a.capacity,1)
  assert.throws(()=>mounts.mountPayload(first), /请选择/)
  assert.throws(()=>mounts.mountPayload(first,{face:b}),/不匹配/)
  mounts.mountPayload(first,{face:a});mounts.mountPayload(other,{face:b})
  assert.throws(()=>mounts.mountPayload(first,{face:b}),/已挂载/)
  assert.throws(()=>mounts.mountPayload(make(a),{face:{...a,plateId:'none'}}),/请选择/)
  assert.throws(()=>mounts.mountPayload({...make(a),type:'xyz-stage'},{face:a}),/不匹配/)
  assert.equal(mounts.getPayload(a),first)
  const next = make(a)
  mounts.mountPayload(next,{face:a})
  assert.equal(disposed,1);assert.equal(first.group.parent,null)
  assert.equal(next.group.parent.children.length,1)
  assert.equal(mounts.getPayload(b),other)
  root.remove(root.children[0])
  assert.throws(()=>mounts.mountPayload(make(a),{face:a}), /请选择/)
  mounts.clearPayloads();mounts.clearPayloads();assert.equal(disposed,3)
})

test('双侧绑定 · 一侧实时读数失效冻结，另一侧可以继续演示和装卸', t => {
  const p=buildPart(SIDE_ID)
  t.after(()=>p.dispose())
  const live = (ok) => makePacket(SIDE_ID,SIDE_PLUGIN.fields,{source:{kind:'plc',deviceId:'PLC'},
    fields:{ height:{variable:'height'},grip:{variable:'grip'} }},({variable})=> ok ? {value:variable==='height'?1000:true,updatedAt:1} : {status:'已断开'})
  p.setPayloadPacket(live(true),SIDE_PLUGIN,0);p.update(1)
  const old = p.getStatus().lift
  assert.equal(old.height,250)
  p.setPayloadPacket(live(false),SIDE_PLUGIN,0)
  assert.equal(p.invoke('side-up').accepted,false)
  p.selectFace(1);p.invoke('side-up');p.invoke('side-left');p.invoke('side-grip');p.update(5)
  assert.equal(p.getStatus().lift.height,1000)
  assert.equal(p.getStatus().lift.left,120)
  assert.equal(p.getStatus().lift.closure,1)
  assert.deepEqual(p.getStatus().faces[0].lift,old)
  assert.match(p.getStatus().faces[0].text,/冻结/)
  const prev = p.root.getObjectByName('side-b-outer').children[0]
  assert.throws(()=>p.setPayloadPacket(sidePacket(0,false),{...SIDE_PLUGIN,create:()=>({group:new Group(),onData(){},dispose(){}})},1), /缺少/)
  assert.equal(prev,p.root.getObjectByName('side-b-outer').children[0])
  p.setPayloadPacket(null,null,1)
  assert.equal(p.getStatus().faces[1].mounted,false)
  assert.equal(named(p.root,'side-mounting-plate').length,2)
  assert.equal(named(p.root,'side-mount').length,1)
  assert.equal(p.invoke('side-up').accepted,false)
  assert.throws(()=>p.selectFace(2),/安装面/)
  p.setPayloadPacket(live(true),SIDE_PLUGIN,0);p.update(5)
  p.setPayloadPacket(sidePacket(600,false),SIDE_PLUGIN,1);p.update(5)
  assert.deepEqual(p.getStatus().faces.map(x=>x.lift.height),[1000,600])
})

test('侧挂旧存档仅恢复 +X，新存档按车、板、面定位，换序不串值', () => {
  const legacy={selected:{[SIDE_ID]:'side-lift'},bindings:{[SIDE_ID+'/side-lift']:cfg(87)}}
  const rows=restoreMounts(legacy,SIDE_ID,[SIDE_ID])
  assert.deepEqual(rows.map(x=>x.payloadId),['side-lift','none'])
  assert.deepEqual(rows[1].bindings,{})
  rows[1].payloadId='side-lift';rows[1].bindings['side-lift']=cfg(999)
  const saved=saveMounts(rows)
  saved.mounts.reverse()
  assert.deepEqual(restoreMounts(saved,SIDE_ID,[SIDE_ID]),rows)
  assert.deepEqual(Object.keys(legacy.bindings),[SIDE_ID+'/side-lift'])
  for (const edit of [r=>r.push(r[0]), r=>{r[1].faceId='bottom'},r=>{r[1].plateId='deck'},
    r=>{r[0].payloadId='xyz-stage'},r=>{r[0].bindings['side-lift'].source.kind='unknown'}]) {
    const bad=structuredClone(saved);edit(bad.mounts);assert.throws(()=>validateMountSettings(bad))
  }
})

test('方案往返 · 旧顶板绑定按单面迁移，拒绝重复、跨车型和冲突装配，侧挂车可保存但不运行', () => {
  const document=blankDesign()
  const legacy={selected:{'RGV-01':'xyz-stage'},bindings:{'RGV-01/xyz-stage':cfg(108)}}
  const rows=restoreMounts(legacy,'rgv-dual',['RGV-01'])
  document.payloads=saveMounts(rows,legacy,true)
  const file=designFile({name:'单面装配',document})
  assert.deepEqual(readFile(JSON.stringify(file),'rgv-design').document.payloads,document.payloads)
  const copy=structuredClone(file)
  copy.document.payloads.mounts.push(copy.document.payloads.mounts[0])
  assert.throws(()=>readFile(JSON.stringify(copy),'rgv-design'), /重复/)
  file.document.payloads.selected['RGV-01']='pallet'
  assert.throws(()=>readFile(JSON.stringify(file),'rgv-design'), /冲突/)
  document.payloads=saveMounts(restoreMounts(null,SIDE_ID,['RGV-01']))
  assert.throws(()=>designFile({name:'拒绝',document}), /安装面与方案车型不符/)
  document.map.lines[0].vehicle = bindVehicle('RGV-01', SIDE_ID)
  const side = designFile({ name:'待确认', document }).document
  assert.deepEqual(side.payloads, document.payloads)
  assert.equal(side.payloads.mounts.length, 2)
  assert.match(vehicleIssue(side.map.lines[0].vehicle, 'friction'), /适配待确认/)
})
