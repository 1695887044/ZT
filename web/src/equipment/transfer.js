import * as C from 'cannon-es'
import * as T from 'three'

// 视图坐标为毫米，求解器使用米。按装配体外包盒近似每件物料，台体逐零件建立碰撞盒。
const v = () => new T.Vector3()
const quat = () => new T.Quaternion()
const world = node => node.getWorldPosition(v())
const orient = node => node.getWorldQuaternion(quat())
const shape = size => new C.Box(new C.Vec3(...size.toArray().map(n => Math.max(.0005, n / 2000))))
function setBody(body, center, rotation) {
  body.position.set(center.x/1000, center.y/1000, center.z/1000)
  body.quaternion.copy(rotation)
  body.aabbNeedsUpdate = true
  body.wakeUp()
}
function clearMotion(body) {
  body.velocity.setZero()
  body.angularVelocity.setZero()
  body.force.setZero()
  body.torque.setZero()
}
export function transferScene(mode) {
  const physics = mode === 'physics'
  const solver = new C.World({ gravity: new C.Vec3(0,-9.81,0), allowSleep: true })
  solver.solver.iterations = 18
  const floor = new C.Body({ mass:0, shape:new C.Plane() })
  floor.quaternion.setFromEuler(-Math.PI/2,0,0)
  solver.addBody(floor)
  const boxes = new Map(), slots = new Map(), grips = new Map(), surfaces = []
  function surface(mesh) {
    if (!physics) return
    const bounds = mesh.geometry.boundingBox
    const body = new C.Body({ mass:0, shape:shape(bounds.getSize(v())) })
    solver.addBody(body)
    surfaces.push(() => setBody(body,mesh.localToWorld(bounds.getCenter(v())),orient(mesh)))
  }
  function add(item, node, size, offset) {
    const body = new C.Body({ mass:item.mass, shape:shape(size), linearDamping:.08, angularDamping:.3 })
    const box = { id:item.model.id, node, body, size, offset, slot:'', held:'', moving:null }
    boxes.set(box.id,box)
    if (physics) solver.addBody(body)
    align(box)
    return box
  }
  function align(box) {
    setBody(box.body,box.node.localToWorld(box.offset.clone()),orient(box.node))
    clearMotion(box.body)
  }
  function place(box, point) {
    box.node.quaternion.copy(orient(point))
    const base = box.offset.clone()
    base.y -= box.size.y/2
    box.node.position.copy(world(point)).sub(base.applyQuaternion(box.node.quaternion))
    align(box)
  }
  function bottom(box) {
    const base = box.offset.clone()
    base.y -= box.size.y/2
    return box.node.localToWorld(base)
  }
  const occupant = id => [...boxes.values()].find(b => b.slot === id || b.moving?.id === id)
  const fits = (b,s) => b.size.x <= s.size[0] && b.size.z <= s.size[2]
  function near(b,s) {
    const p = s.node.worldToLocal(bottom(b))
    return fits(b,s) && Math.abs(p.x) <= (s.size[0]-b.size.x)/2 + .5 && Math.abs(p.z) <= (s.size[2]-b.size.z)/2 + .5 &&
      Math.abs(p.y) <= s.size[1] && orient(b.node).angleTo(orient(s.node)) < .09
  }
  function initial(id,slot) {
    const b = boxes.get(id), s = slots.get(slot)
    if (!s || occupant(slot) || !fits(b,s)) throw Error('初始料位已占用或小于物料外形')
    b.slot = slot
    place(b,s.node)
  }
  function pick(id, grip) {
    const b = boxes.get(id), node = grips.get(grip)
    if (!b || !node) throw Error('请选择物料和背负机构')
    if (b.held || b.moving || [...boxes.values()].some(x => x.held === grip)) throw Error('物料或抓取点正在使用')
    if (bottom(b).distanceTo(world(node)) > 10 || orient(node).angleTo(orient(b.node)) > .09) throw Error('请将抓取点对准物料底面中心，允许偏差 10 mm、5°')
    b.slot = ''
    b.held = grip
    // 抓取期间将刚体锁到运动学抓取点，保留刚体身份。松开后恢复动力学。
    b.body.type = C.Body.KINEMATIC
    b.body.updateMassProperties()
    place(b,node)
  }
  function release(id,target='') {
    const b = boxes.get(id)
    if (!b?.held) throw Error('请先抓取物料')
    const s = target ? slots.get(target) : [...slots.values()].find(s => !occupant(s.id) && near(b,s))
    // 指定料位的流程动作必须先确认能承接。手动松开仍允许自由落下。
    if (target) {
      if (!s) throw Error('目标料位不存在')
      if (occupant(target)) throw Error('目标料位已占用，物料仍由抓取点保持')
      if (!near(b,s)) throw Error('未对准目标料位，物料仍由抓取点保持')
    }
    b.held = ''
    b.body.type = C.Body.DYNAMIC
    b.body.updateMassProperties()
    align(b)
    if (s) {
      b.slot = s.id
      if (!physics) place(b,s.node)
    } else if (!physics) throw Error('没有对准空闲承接区，物料已松开并保持原位')
    return s?.name || '已解除约束，物料自由运动'
  }
  function convey(id,target) {
    const b = boxes.get(id), start = slots.get(b?.slot), dest = slots.get(target)
    if (!start || !dest || b.moving || start.dock !== dest.dock || start.dock.drive === 'fixed') throw Error('请选择同一动力台的两个不同料位')
    if (occupant(target) || !fits(b,dest)) throw Error('目标料位已占用或尺寸不足')
    const delta = start.node.worldToLocal(world(dest.node))
    if (Math.abs(delta.y)>1 || orient(start.node).angleTo(orient(dest.node)) > .01) throw Error('输送仅支持同一平面上的料位')
    b.moving = dest
    b.body.type = C.Body.KINEMATIC
    b.body.updateMassProperties()
  }
  function step(dt) {
    for (const sync of surfaces) sync()
    for (const b of boxes.values()) {
      if (b.held) place(b,grips.get(b.held))
      else if (b.moving) {
        const delta = world(b.moving.node).sub(bottom(b)), length = delta.length(), stride = b.moving.dock.speed*dt
        if (length <= stride) {
          place(b,b.moving.node)
          b.slot = b.moving.id
          b.moving = null
          b.body.type = C.Body.DYNAMIC
          b.body.updateMassProperties()
        } else {
          b.node.position.addScaledVector(delta,stride/length)
          align(b)
        }
      } else if (b.slot && !physics) place(b,slots.get(b.slot).node)
    }
    if (!physics || dt <= 0) return
    solver.step(1/120,Math.min(dt,.05),8)
    for (const b of boxes.values()) {
      if (b.held || b.moving) continue
      b.node.quaternion.copy(b.body.quaternion)
      b.node.position.copy(b.body.position).multiplyScalar(1000).sub(b.offset.clone().applyQuaternion(b.node.quaternion))
      if (b.slot && !near(b,slots.get(b.slot))) b.slot = ''
      if (!b.slot && b.body.velocity.length() < .08) b.slot = [...slots.values()].find(s => !occupant(s.id) && near(b,s))?.id || ''
    }
  }
  return { boxes, slots, grips, add, surface, initial, pick, release, convey, step, occupant, bottom }
}
