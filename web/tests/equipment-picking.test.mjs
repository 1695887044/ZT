import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createPicking } from '../src/equipment/picking.js'
import { makePayload } from '../src/equipment/runtime.mjs'
import { deck } from '../src/equipment/model.js'
import lift from '../src/equipment/lift.json' with { type:'json' }

function setup(geometry) {
  const scene = new T.Scene(), root = new T.Group(), mesh = new T.Mesh(geometry,new T.MeshBasicMaterial({side:T.DoubleSide}))
  scene.add(root)
  root.add(mesh)
  const rig = { root,meshes:[mesh],groups:{fixed:root} }
  let frames=0
  const widget = createPicking({scene,invalidate(){frames++}})
  const overlay = () => scene.getObjectByName('equipment-axis-preview')
  function cast(from,kind='rotate',target=[0,0,0]) {
    const origin = root.localToWorld(new T.Vector3(...from))
    const direction = root.localToWorld(new T.Vector3(...target)).sub(origin).normalize()
    scene.updateMatrixWorld(true)
    const hit = new T.Raycaster(origin,direction).intersectObject(mesh)[0]
    assert.ok(hit)
    return widget.preview(hit,{rig},kind)
  }
  return {scene,root,mesh,rig,cast,widget,overlay,frames:()=>frames}
}
const close = (actual,expected) => actual.forEach((n,i) => assert.ok(Math.abs(expected[i]-n)<1e-4,actual.join(',')))

test('平面拾取按装配毫米坐标返回法向和落点，不修改原网格，拒绝方柱回转',()=>{
  const {root,mesh,cast,overlay,widget,frames}=setup(new T.BoxGeometry(40,30,20))
  root.position.set(125,200,-75)
  root.rotation.set(.3,.45,-1.3)
  root.scale.setScalar(1/180)
  mesh.rotation.z=Math.PI/2
  const plane=cast([0,100,0],'slide')
  close(plane.axis,[0,1,0]);close(plane.pivot,[0,20,0])
  assert.equal(plane.label,'平面法向')
  assert.equal(overlay().children[0].geometry.attributes.position.count,6)
  assert.equal(mesh.material.color.getHex(),0xffffff)
  assert.throws(()=>cast([0,100,0]),/圆柱/)
  assert.equal(overlay(),undefined)
  assert.throws(()=>widget.preview(null,null,'rotate'),/当前设备/)
  assert.ok(frames()>=2)
})

test('自建圆柱端面与侧面给出同一轴线，包含零件中心旋转和安装变换',()=>{
  const {root,mesh,cast}=setup(new T.CylinderGeometry(15,15,70,32,3))
  root.position.set(50,123,-8)
  root.rotation.set(.3,.42,1)
  mesh.position.set(23,40,-4)
  mesh.rotation.z=-Math.PI/2
  const target=mesh.position.toArray()
  const cap=cast([200,40,-4],'rotate',target)
  const wall=cast([23,30,100],'rotate',target)
  close(cap.axis,[1,0,0]);close(cap.pivot,[58,40,-4])
  close(wall.axis,[1,0,0]);close(wall.pivot,target)
  assert.equal(wall.label,'圆柱中心轴')
  assert.equal(cap.label,'圆形端面中心轴')
  assert.throws(()=>cast([23,30,100],'slide',target),/曲面/)
})

test('STEP 样例导套缝线和端面分离，侧面拟合与端面中心同轴',()=>{
  const scene=new T.Scene(), rig=makePayload(lift).create({THREE:T,mm:1,plate:deck(lift)})
  scene.add(rig.group)
  const widget=createPicking({scene,invalidate(){}})
  const mesh=rig.meshes.find(m=>m.name==='导套-1')
  for (const [index,y,sign] of [[0,49,1],[56,88,1],[107,10,-1]]) {
    const result=widget.preview({object:mesh,faceIndex:index},{rig},'rotate')
    close(result.axis,[0,sign,0]);close(result.pivot,[-58,y,-73])
  }
  widget.dispose();rig.dispose()
})

test('拒绝椭圆、截锥、局部弧面、棱柱和球面',()=>{
  const hard = new T.CylinderGeometry(20,20,60,32).toNonIndexed()
  hard.computeVertexNormals()
  for (const geometry of [new T.CylinderGeometry(20,20,60,32).scale(1,1,.6),new T.CylinderGeometry(20,20,60,8),hard]) {
    const {cast}=setup(geometry)
    assert.throws(()=>cast([0,90,0]),/圆柱/)
    assert.throws(()=>cast([5,0,100]),/圆柱/)
  }
  for (const geometry of [new T.CylinderGeometry(20,5,60,32),new T.SphereGeometry(20,32,32),new T.CylinderGeometry(20,20,60,32,1,true,0,Math.PI*1.95)]) {
    assert.throws(()=>setup(geometry).cast([100,1,1]),/圆柱/)
  }
})

test('已有运动副按父级坐标展示，切换和退出释放高亮几何',()=>{
  const {root,rig,overlay,cast,widget}=setup(new T.BoxGeometry(20,40,30))
  const parent=new T.Group()
  parent.position.set(13,35,2)
  root.add(parent)
  rig.groups.axis1=parent
  cast([100,0,0],'slide')
  let dropped=0
  overlay().children[0].geometry.addEventListener('dispose',()=>dropped++)
  widget.show({rig},{kind:'rotate',axis:[0,1,0],pivot:[2,0,0],parent:'axis1'})
  assert.equal(dropped,1)
  close(overlay().children[0].getWorldPosition(new T.Vector3()).toArray(),[15,35,2])
  widget.clear();widget.dispose()
  assert.equal(overlay(),undefined)
})
