import * as T from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { deck } from './model.js'
import { reshape } from './parts.js'
import { makePayload } from './runtime.mjs'

const vec = () => new T.Vector3()
const angleDeg = rad => Number(T.MathUtils.radToDeg(rad).toFixed(8))
const degrees = q => new T.Euler().setFromQuaternion(q).toArray().slice(0,3).map(angleDeg)
const y = new T.Vector3(0,1,0)
export const ASSEMBLY_SNAP = Object.freeze({gridMm:5, angleDeg:15, plateMm:8})
const {gridMm:grid, angleDeg:angle, plateMm:tolerance} = ASSEMBLY_SNAP

// 首次改动几何时保留旧版自动贴底基准。修改颜色、名称和分组无需解码网格。
export function lockOrigin(previousItem, nextItem) {
  const before = previousItem.model, after = nextItem.model
  if (before.id !== after.id || after.installation.origin) return
  const changed = before.installation.yaw !== after.installation.yaw || before.parts.length !== after.parts.length ||
    before.parts.some((p,i) => p.vertices !== after.parts[i].vertices || String(p.rotation) !== String(after.parts[i].rotation))
  if (!changed) return
  const free = previousItem.kind !== 'load'
  const rig = makePayload(before,free).create({ THREE:T, mm:1, plate:free ? null : deck(before) })
  after.installation.origin = rig.origin.toArray()
  rig.dispose()
}

// 操作轴独立于渲染节点，拖动预览不写入文档。结束时还原旧对象，校验通过后由上层替换。
function binding(row,index,mode,handle) {
  const { item, rig, node } = row
  const part = index >= 0, mounted = item.kind === 'load', turning = mode === 'rotate'
  const plate = mounted && deck(item.model)
  if (!part && item.slot) throw Error('该物料已绑定料位。先将初始位置改为自由放置。')
  const target = part ? rig.meshes[index] : mounted ? rig.root : node
  if (!target?.parent) throw Error('请重新选择装配对象。')
  const start = target.position.clone(), rotation = target.quaternion.clone()
  const center = part && target.geometry.boundingBox.getCenter(vec())
  const mount = item.model.installation
  // 旋转以零件中心、安装原点或自由设备原点为轴心。平移轴使用父级的 XYZ。
  if (part) handle.position.copy(center)
  else if (mounted) handle.position.fromArray(mount.offset)
  else handle.position.copy(start)
  handle.quaternion.identity()
  if (turning && (part || !mounted)) handle.quaternion.copy(rotation)
  target.parent.add(handle)
  const initial = handle.position.clone()
  const yawOnly = mounted && !part && turning
  // 计算距顶板的间隙及水平投影。按真实网格求最小高度，仅在开始装配时遍历一次。
  const bounds = new T.Box3()
  let normal
  if (mounted && !turning) {
    if (part) {
      const matrix = new T.Matrix4().copy(rig.group.matrixWorld).invert().multiply(target.matrixWorld)
      const a = target.geometry.attributes.position, p = vec()
      for (let i=0;i<a.count;i++) bounds.expandByPoint(p.fromBufferAttribute(a,i).applyMatrix4(matrix))
      normal = y.clone().transformDirection(new T.Matrix4().extractRotation(matrix).invert()).applyQuaternion(rotation)
    } else {
      bounds.copy(rig.bounds).translate(start)
      normal = y
    }
  }
  function snapToPlate() {
    const delta = handle.position.clone().sub(initial)
    if (part) delta.applyQuaternion(rig.root.quaternion)
    const gap = bounds.min.y + delta.y
    if (Math.abs(gap) > tolerance || bounds.min.x + delta.x > plate.widthMm/2 || bounds.max.x + delta.x < -plate.widthMm/2 ||
        bounds.min.z + delta.z > plate.lengthMm/2 || bounds.max.z + delta.z < -plate.lengthMm/2) return
    handle.position.addScaledVector(normal,-gap)
  }
  function preview(snap) {
    if (mounted && !turning && snap) snapToPlate()
    if (part) {
      if (turning) target.quaternion.copy(handle.quaternion)
      target.position.copy(handle.position).sub(center.clone().applyQuaternion(target.quaternion))
    } else if (mounted) {
      if (turning) target.quaternion.multiplyQuaternions(handle.quaternion,rotation)
      target.position.copy(handle.position).sub(rig.origin.clone().applyQuaternion(target.quaternion))
    } else if (turning) target.quaternion.copy(handle.quaternion)
    else target.position.copy(handle.position)
  }
  function result() {
    if (target.position.distanceToSquared(start) < 1e-12 && rotation.angleTo(target.quaternion) < 1e-7) return null
    if (!part && !mounted) {
      return { ...item, ...(turning ? {rotation:degrees(target.quaternion)} : {position:target.position.toArray()}) }
    }
    const installation = { ...mount, origin:rig.origin.toArray() }, model = { ...item.model, installation }
    if (part) {
      const changes = turning ? { rotation:degrees(target.quaternion) } : { center:handle.position.toArray() }
      model.parts = item.model.parts.slice()
      model.parts[index] = reshape(model.parts[index],changes)
    } else if (turning) {
      const q = handle.quaternion
      installation.yaw += angleDeg(2*Math.atan2(q.y,q.w))
    } else installation.offset = handle.position.toArray()
    return { ...item, model }
  }
  function restore() {
    target.position.copy(start)
    target.quaternion.copy(rotation)
    handle.position.copy(initial)
    if (turning && !yawOnly) handle.quaternion.copy(rotation)
    else handle.quaternion.identity()
  }
  return { yawOnly, preview, result, restore }
}

export function createAssembly({scene,camera,canvas,controls,invalidate,commit,report}) {
  const handle = new T.Object3D(), tool = new TransformControls(camera,canvas)
  // 自管捕获阶段和指针生命周期，手柄命中时禁止 OrbitControls 与场景拾取同时接收事件。
  tool.disconnect()
  canvas.style.touchAction = 'none'
  tool.setSpace('local')
  tool.setSize(.85)
  const helper = tool.getHelper()
  scene.add(helper)
  tool.addEventListener('change',invalidate)
  const view = canvas.ownerDocument.defaultView
  let active, pointer = null, orbitEnabled, snap = false
  function sync(row,index,mode,magnetic) {
    stop(false)
    tool.detach()
    handle.removeFromParent()
    active = null
    invalidate()
    if (!row || !['translate','rotate'].includes(mode)) return
    snap = magnetic
    try {
      row.node.updateWorldMatrix(true,true)
      active = binding(row,index,mode,handle)
      tool.showX = tool.showZ = !active.yawOnly
      tool.setMode(mode)
      tool.setTranslationSnap(snap ? grid : null)
      tool.setRotationSnap(snap ? T.MathUtils.degToRad(angle) : null)
      tool.attach(handle)
      helper.updateMatrixWorld(true)
    } catch(e) { handle.removeFromParent(); report(e.message) }
  }
  function point(e) {
    const r = canvas.getBoundingClientRect()
    return { x:2*(e.clientX-r.left)/r.width-1, y:1-2*(e.clientY-r.top)/r.height, button:e.button }
  }
  function down(e) {
    if (!active || e.button!==0 || e.isPrimary===false || pointer!==null) return
    const p = point(e)
    helper.updateMatrixWorld(true)
    tool.pointerHover(p)
    if (!tool.axis) return
    e.stopImmediatePropagation()
    e.preventDefault()
    pointer = e.pointerId
    orbitEnabled = controls.enabled
    controls.enabled = false
    canvas.setPointerCapture(pointer)
    // 在第一次触摸前先把交互平面定向到当前轴。
    helper.updateMatrixWorld(true)
    tool.pointerDown(p)
  }
  function move(e) {
    if (!active) return
    if (pointer === null) {
      if (!e.buttons && e.pointerType!=='touch') tool.pointerHover(point(e))
      return
    }
    if (pointer!==e.pointerId) return
    e.stopImmediatePropagation()
    tool.pointerMove(point(e))
    active.preview(snap)
    invalidate()
  }
  function stop(save) {
    if (pointer===null) return
    const id=pointer
    pointer=null
    tool.pointerUp(null)
    controls.enabled=orbitEnabled
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    let next
    try { if (save) next=active.result() }
    catch(e) { report(e.message) }
    active.restore()
    invalidate()
    if (next) commit(next)
  }
  function up(e) {
    if (pointer!==e.pointerId) return
    e.stopImmediatePropagation()
    stop(e.type==='pointerup')
  }
  function cancel(e) {
    if (e.type==='blur' || e.key==='Escape') stop(false)
  }
  const events = { pointerdown:down, pointermove:move, pointerup:up, pointercancel:up, lostpointercapture:up }
  for (const [name,fn] of Object.entries(events)) canvas.addEventListener(name,fn,true)
  view.addEventListener('keydown',cancel)
  view.addEventListener('blur',cancel)
  return { sync, get dragging(){return pointer!==null}, get busy(){return pointer!==null || !!tool.axis}, dispose(){
    sync(null,-1,'select',false)
    for (const [name,fn] of Object.entries(events)) canvas.removeEventListener(name,fn,true)
    view.removeEventListener('keydown',cancel)
    view.removeEventListener('blur',cancel)
    tool.removeEventListener('change',invalidate)
    helper.removeFromParent()
    tool.dispose()
  } }
}
