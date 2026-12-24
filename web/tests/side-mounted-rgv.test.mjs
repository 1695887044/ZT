import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { SIDE_RGV, SIDE_PLUGIN, createSideMountedRgv, sidePacket } from '../src/components/track-models/sideMountedRgv.js'
import { makePacket } from '../src/components/payloads/payloadData.js'
import { MM, RAIL_PROFILE, runwayY } from '../src/components/track-models/railProfile.js'
import { buildPart } from '../src/parts-library/partModels.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' ≠ ' + b)
const bounds = obj => new THREE.Box3().setFromObject(obj)
const xyz = obj => obj.getWorldPosition(new THREE.Vector3()).divideScalar(MM)
const named = (root, name) => root.getObjectsByProperty('name', name)

test('侧挂车 · A 板外法向为 +X，立柱与两个工位仅经侧面连接，没有顶底挂点', () => {
  const part = buildPart('rgv-side-mounted')
  const { root } = part
  const mount = root.getObjectByName('side-mount')
  const mast = root.getObjectByName('side-mast')
  const tool = root.getObjectByName('side-end-tool')
  const clamps = named(mount, 'side-clamp')
  const center = xyz(mount)
  near(center.x, SIDE_RGV.width / 2)
  near(center.y, RAIL_PROFILE.webY / MM)
  near(center.z, 0)
  near(mount.getWorldDirection(new THREE.Vector3()).x, 1)
  assert.equal(mast.parent, mount)
  assert.equal(tool.parent.name, 'side-inner')
  assert.equal(tool.parent.parent.name, 'side-middle')
  assert.equal(tool.parent.parent.parent, mast)
  assert.equal(clamps.length, 2)
  near(Math.abs(xyz(clamps[0]).y - xyz(clamps[1]).y), SIDE_RGV.clampPitch)
  for (const c of clamps) assert.ok(bounds(c).intersectsBox(bounds(mast)))
  const stations = named(tool, 'work-station')
  assert.equal(stations.length, 2)
  near(xyz(stations[0]).z, -xyz(stations[1]).z)
  assert.ok(bounds(tool).min.x > SIDE_RGV.width/2 * MM)
  assert.equal(root.getObjectByName('payloadMount'), undefined)
  assert.equal(named(root, 'blue-status-strip').length, 2)
  assert.equal(named(root, 'side-cover').length, 2)
  assert.equal(named(root, 'rail-opening').length, 2)
  part.dispose()
})

test('侧挂车 · 贯通轨道与罩壳分离，四轮踏面贴合下翼缘，行程外的输入拒绝', () => {
  const { car, shell, setTravel } = createSideMountedRgv()
  const pass = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(0, RAIL_PROFILE.webY, 0),
    new THREE.Vector3(RAIL_PROFILE.flangeWidth, RAIL_PROFILE.topFlangeY-RAIL_PROFILE.bottomFlangeY+RAIL_PROFILE.flangeThickness, SIDE_RGV.railLength*MM))
  car.updateMatrixWorld(true)
  shell.traverse(obj => {
    if (!obj.isMesh) return
    if (!obj.isInstancedMesh) return assert.ok(!pass.intersectsBox(bounds(obj)), '车罩侵入示意轨道')
    // 同一批螺栓分布在开口四周，逐个核对，整批的包围盒会跨越轨道。
    obj.geometry.computeBoundingBox()
    for (let i = 0; i < obj.count; i++) {
      const local = new THREE.Matrix4()
      obj.getMatrixAt(i, local)
      const screw = obj.geometry.boundingBox.clone().applyMatrix4(local.premultiply(obj.matrixWorld))
      assert.ok(!pass.intersectsBox(screw), '紧固件侵入示意轨道')
    }
  })
  const wheels = named(car, 'side-wheel')
  assert.equal(wheels.length, 4)
  for (const wheel of wheels) near(bounds(wheel).min.y, runwayY(RAIL_PROFILE))
  for (const bad of [Infinity, NaN, -191, 191, '0']) assert.throws(() => setTravel(bad), RangeError)
  for (const z of [-190, 0, 190]) {
    setTravel(z)
    near(xyz(car).z, z)
    for (const wheel of wheels) near(wheel.rotation.x * 34, z)
    assert.ok(pass.min.z < bounds(car).min.z && pass.max.z > bounds(car).max.z)
  }
})

test('侧挂车 · 一个周期内车罩、立柱与末端刚性同行，固定轨不动，近景停车和资源回收', () => {
  const part = buildPart('rgv-side-mounted')
  const rail = part.root.getObjectByName('side-reference-rail')
  const nodes = ['side-housing','side-mast','side-end-tool'].map(name => part.root.getObjectByName(name))
  const start = nodes.map(xyz)
  assert.equal(part.invoke('lower').accepted, false)
  assert.equal(part.invoke('side-run').view, 'full')
  for (let i = 1; i <= 480; i++) {
    part.update(1/60)
    near(xyz(rail).z, 0)
    nodes.forEach((node, j) => {
      const delta = xyz(node).sub(start[j])
      near(delta.x, 0); near(delta.y, 0); near(delta.z, 190 * Math.sin(i * Math.PI/240))
    })
  }
  part.update(2)
  for (const action of ['side-mount', 'side-tool']) {
    assert.equal(part.invoke(action).view, action)
    assert.ok(!part.isMoving())
    part.update(10)
    near(xyz(nodes[2]).z, 190)
    const frame = new THREE.Box3()
    part.getFrameBox(frame, action)
    near(frame.getCenter(new THREE.Vector3()).z/MM, 190)
    assert.ok(frame.containsPoint(nodes[action === 'side-tool' ? 2 : 0].getWorldPosition(new THREE.Vector3())))
  }
  const resources = new Set()
  part.root.traverse(obj => {
    if (obj.isInstancedMesh) resources.add(obj)
    if (obj.isMesh) { resources.add(obj.geometry); resources.add(obj.material) }
  })
  for (const obj of resources) obj.addEventListener('dispose', () => assert.ok(resources.delete(obj)))
  part.dispose(); part.dispose()
  assert.equal(resources.size, 0)
  assert.equal(part.root.children.length, 0)
})

test('侧挂车 · 三级导轨有各自的传动件，逐级收放 1000 mm，夹座不动，末端跟随内柱', () => {
  const p = buildPart('rgv-side-mounted')
  const tool = p.root.getObjectByName('side-end-tool'), start = xyz(tool)
  const clamps = named(p.root, 'side-clamp'), initial = clamps.map(xyz)
  const stages = [tool.parent.parent.parent, tool.parent.parent, tool.parent]
  const gears = stages.map(s => s.parent.children.find(c => c.name === 'mast-drive').getObjectByName('mast-pinion'))
  assert.equal(new Set(gears).size, 3)
  for (const mount of named(p.root, 'side-mount')) {
    assert.equal(named(mount, 'mast-rack').length, 3)
    assert.equal(named(mount, 'mast-guard').length, 3)
  }
  const frame = new THREE.Box3()
  p.getFrameBox(frame)
  for (const [height, a,b,c] of [[0,0,0,0], [205,0,0,205], [340,0,0,340], [525,0,185,340], [680,0,340,340],
    [1000,320,340,340], [815,135,340,340], [380,0,40,340], [120,0,0,120], [0,0,0,0]]) {
    p.setPayloadPacket(sidePacket(height, false))
    p.update(5)
    const pos = xyz(tool).sub(start)
    near(pos.y, height); near(pos.x, 0); near(pos.z, 0)
    assert.deepEqual(stages.map(node => node.position.y), [a,b,c])
    gears.forEach((gear,i) => near(gear.rotation.z * -16, [a,b,c][i]))
    clamps.forEach((node,i) => near(xyz(node).distanceTo(initial[i]), 0))
    assert.ok(frame.containsBox(bounds(p.root)))
  }
  p.dispose()
})

test('侧挂车 · 左右各带两根夹指朝车外独立伸出，四指同步开合，缩回不影响另一组', () => {
  const p = buildPart('rgv-side-mounted')
  const fingers = named(p.root.getObjectByName('side-a-outer'), 'side-jaw'), origins = fingers.map(xyz)
  assert.equal(fingers.length, 4)
  for (const [action,l,r,closed] of [['left',120,0,false], ['grip',120,0,true], ['right',120,120,true],
    ['left',0,120,true], ['grip',0,120,false], ['right',0,0,false]]) {
    assert.ok(p.invoke('side-' + action).accepted)
    p.update(1)
    fingers.forEach((finger, i) => {
      const delta = xyz(finger).sub(origins[i])
      near(delta.x, i < 2 ? l : r); near(delta.y, 0)
      near(delta.z, closed ? Math.sign(finger.position.x) * 22 : 0)
    })
  }
  p.dispose()
})

test('侧挂车 · 只读时拒绝手动控制，必需字段缺失冻结，缺少单侧读数仅保持该侧，越界限位', () => {
  const p = buildPart('rgv-side-mounted')
  function bind(data) {
    const fields = Object.fromEntries(Object.keys(data).map(variable => [variable, { variable }]))
    p.setPayloadPacket(makePacket('rgv-side-mounted', SIDE_PLUGIN.fields, { source:{ kind:'plc' }, fields },
      ({ variable }) => ({ value:data[variable], updatedAt:1 })))
  }
  bind({ height:1000, grip:true, leftReach:115, rightReach:90 })
  assert.equal(p.invoke('side-left').accepted, false)
  assert.equal(p.invoke('side-up').accepted, false)
  p.update(.3)
  const previous = p.getStatus().lift
  bind({ height:0, leftReach:10 }); p.update(5)
  assert.deepEqual(p.getStatus().lift, previous)
  bind({ height:1200, grip:false, rightReach:160 }); p.update(5)
  assert.equal(p.getStatus().lift.left,previous.left)
  assert.equal(p.getStatus().lift.right,120)
  assert.equal(p.getStatus().lift.height,1000)
  assert.match(p.getStatus().warning,/高度超出.*右爪超出/)
  bind({ height:-50, grip:false, leftReach:-3, rightReach:23 }); p.update(5)
  assert.deepEqual(p.getStatus().lift, {height:0, stages:[0,0,0], left:0, right:23, closure:0})
  p.dispose()
})

test('侧挂车 · 演示可暂停继续，低位左右先后伸出，高位右侧先伸，结束回到低位张开', () => {
  const p = buildPart('rgv-side-mounted')
  const start = p.getStatus().lift, states = []
  p.invoke('side-cycle')
  for (let i=0; i<13; i++) p.update(.05)
  p.invoke('side-pause')
  const paused = p.getStatus().lift
  assert.ok(paused.left > 0 && paused.left < 120)
  p.update(10); assert.deepEqual(p.getStatus().lift, paused)
  p.invoke('side-pause')
  for (let i=0; i<600 && p.isMoving(); i++) { p.update(.05); states.push(p.getStatus().lift) }
  assert.ok(states.some(x=>x.left===120 && x.right===0 && x.height===0))
  assert.ok(states.some(x=>x.left===0 && x.right===120 && x.height===1000))
  assert.ok(states.some(x=>x.left===120 && x.right===120 && x.closure===1))
  assert.ok(!p.isMoving())
  assert.deepEqual(p.getStatus().lift, start)
  p.dispose()
})
