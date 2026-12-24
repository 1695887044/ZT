import * as T from 'three'

const vec = () => new T.Vector3()
const flat = 1 - 1e-7
const rounded = Math.cos(T.MathUtils.degToRad(24))
const notCircular = '未识别到完整圆柱，请选圆柱侧面或圆形端面，也可手动填写轴向和轴心。'
const cache = new WeakMap()

// STEP 在缝线和端面处分开顶点。按位置建立共享边，既不修改原几何，也不跨过相邻但不相连的零件。
function topology(geometry) {
  const { position, normal } = geometry.attributes
  const index = geometry.index
  const version = [position.version, index?.version, normal?.version].join('/')
  const found = cache.get(geometry)
  if (found?.version === version) return found
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const tolerance = Math.max(1e-7, geometry.boundingBox.getSize(vec()).length() * 1e-6)
  const ids = new Map(), points = [], welded = new Uint32Array(position.count)
  for (let i=0; i<position.count; i++) {
    const p = vec().fromBufferAttribute(position,i)
    const key = p.toArray().map(x => Math.round(x/tolerance)).join(',')
    if (!ids.has(key)) {
      ids.set(key,points.length)
      points.push(p)
    }
    welded[i] = ids.get(key)
  }
  const edges = new Map(), faces = []
  for (let i=0; i<(index?.count ?? position.count); i+=3) {
    const vertices = [i,i+1,i+2].map(j => index ? index.getX(j) : j)
    const [a,b,c] = vertices.map(j => welded[j])
    const n = T.Triangle.getNormal(points[a],points[b],points[c],vec())
    const smooth = normal && vertices.some(j => Math.abs(vec().fromBufferAttribute(normal,j).normalize().dot(n)) < flat)
    const face = { a,b,c,n,smooth,adjacent:[] }
    faces.push(face)
    if (!n.lengthSq()) continue
    for (const [u,v] of [[a,b],[b,c],[c,a]]) {
      const key = Math.min(u,v) * points.length + Math.max(u,v)
      const other = edges.get(key)
      if (other) {
        face.adjacent.push(other)
        other.adjacent.push(face)
        edges.delete(key)
      } else edges.set(key,face)
    }
  }
  const result = { faces, points, tolerance, version }
  cache.set(geometry,result)
  return result
}

function region(seed,accept) {
  const faces = new Set([seed])
  for (const f of faces) for (const g of f.adjacent) {
    if (!faces.has(g) && accept(f,g)) faces.add(g)
  }
  return faces
}

// 沿候选轴投影，取长弦及离弦最远点求圆心。再用所有顶点检验半径与整圈覆盖，排除椭圆、棱柱和局部圆弧。
function circle(faces, points, axis, cap, tolerance) {
  const ids = new Set()
  for (const f of faces) { ids.add(f.a); ids.add(f.b); ids.add(f.c) }
  if (ids.size < 16) throw Error(notCircular)
  const base = points[ids.values().next().value]
  const samples = []
  let lo=0, hi=0
  for (const i of ids) {
    const p = points[i].clone().sub(base)
    const height = p.dot(axis)
    lo = Math.min(lo,height)
    hi = Math.max(hi,height)
    samples.push(p.addScaledVector(axis,-height))
  }
  const farthest = score => {
    let best, max = -1
    for (const p of samples) {
      const value = score(p)
      if (value > max) { best=p; max=value }
    }
    return best
  }
  const a = farthest(p=>p.lengthSq()), b = farthest(p=>p.distanceToSquared(a))
  const x = b.clone().sub(a).normalize(), y = vec().crossVectors(axis,x)
  const c = farthest(p=>Math.abs(p.dot(y)-a.dot(y))).clone().sub(a)
  if (Math.abs(c.dot(y)) < tolerance) throw Error(notCircular)
  const half = a.distanceTo(b)/2
  const center = a.clone().addScaledVector(x,half).addScaledVector(y,(c.lengthSq()/2-half*c.dot(x))/c.dot(y))
  const radius = a.distanceTo(center), angles = []
  const epsilon = Math.max(tolerance*3,radius*.001)
  // 即便缺口窄于一个角度阈值，开放圆弧也不能作为整圆。侧壁只允许沿两个端面留边。
  if (!cap) {
    const boundary = new Map()
    for (const {a,b,c} of faces) for (const [u,v] of [[a,b],[b,c],[c,a]]) {
      const key = Math.min(u,v) * points.length + Math.max(u,v)
      if (!boundary.delete(key)) boundary.set(key,[u,v])
    }
    for (const [u,v] of boundary.values()) {
      if (Math.abs(points[u].dot(axis)-points[v].dot(axis)) > tolerance*3) throw Error(notCircular)
    }
  }
  for (const p of samples) {
    const v = p.sub(center), delta = v.length()-radius
    // 端面三角网格可能包含中心点及内圈孔。侧面每个顶点都应在同一圆柱上。
    if (delta > epsilon || (!cap && delta < -epsilon)) throw Error(notCircular)
    if (delta >= -epsilon) angles.push(Math.atan2(v.dot(y),v.dot(x)))
  }
  angles.sort((a,b)=>a-b)
  const gap = T.MathUtils.degToRad(24)
  if (angles.length<16 || angles.some((angle,i)=>angle-(angles[i-1] ?? angles.at(-1)-2*Math.PI)>gap)) throw Error(notCircular)
  return center.add(base).addScaledVector(axis,(hi+lo)/2)
}

function infer(hit,row,kind) {
  const mesh = hit?.object, root = row?.rig?.root
  if (!root || !mesh?.isMesh || !row.rig.meshes.includes(mesh)) throw Error('请在当前设备的零件表面拾取。')
  const { points, faces, tolerance } = topology(mesh.geometry)
  const seed = faces[hit.faceIndex]
  if (!seed?.n.lengthSq()) throw Error('该位置没有可用的三角面，请重新拾取。')
  const plane = region(seed,(_,g)=>seed.n.dot(g.n)>flat)
  let neighbor
  for (const f of plane) {
    neighbor = f.adjacent.find(g=>!plane.has(g) && seed.n.dot(g.n)>rounded)
    if (neighbor) break
  }
  mesh.updateWorldMatrix(true,false)
  const toRoot = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
  let axis=seed.n.clone(), pivot, patch=plane, label
  if (kind==='slide') {
    if (neighbor && seed.smooth) throw Error('此处是曲面，请点击平面或圆柱的平端面。')
    pivot = mesh.worldToLocal(hit.point.clone())
    label = '平面法向'
  } else if (kind==='rotate') {
    if (neighbor) {
      axis.cross(neighbor.n).normalize()
      patch = region(seed,(f,g)=>Math.abs(g.n.dot(axis))<.002 && f.n.dot(g.n)>rounded)
      if (mesh.geometry.attributes.normal && ![...patch].some(f=>f.smooth)) throw Error(notCircular)
    } else if (mesh.geometry.attributes.normal) {
      // 多边棱柱顶面的顶点也会共圆。若相连的侧面全部是硬折面，则不自动给出旋转轴。
      const walls = [...plane].flatMap(f=>f.adjacent.filter(g=>!plane.has(g)))
      if (walls.length && !walls.some(g=>g.smooth)) throw Error(notCircular)
    }
    pivot = circle(patch,points,axis,!neighbor,tolerance)
    label = neighbor ? '圆柱中心轴' : '圆形端面中心轴'
  } else throw Error('请选择移动副或转动副。')
  axis.applyNormalMatrix(new T.Matrix3().getNormalMatrix(toRoot))
  // 侧面的网格遍历方向可能相反。统一让主分量为正，端面保留选取面朝向。
  if (kind==='rotate' && neighbor) {
    const main = axis.toArray().sort((a,b)=>Math.abs(b)-Math.abs(a))[0]
    if (main<0) axis.negate()
  }
  pivot.applyMatrix4(toRoot)
  return { patch,points,toRoot,axis,pivot,label }
}

const colors = { slide:0x0099df, rotate:0xff911e }
function arrow(parent,kind,axis,pivot,length) {
  const base = new T.Group()
  base.position.copy(pivot)
  base.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis)
  base.scale.setScalar(length)
  parent.add(base)
  const material = new T.MeshBasicMaterial({ color:colors[kind],depthTest:false,depthWrite:false,transparent:true })
  const add = geometry => {
    const m = new T.Mesh(geometry,material)
    m.renderOrder=1001
    m.raycast=()=>{}
    base.add(m)
    return m
  }
  add(new T.CylinderGeometry(.009,.009,1.2,10))
  add(new T.ConeGeometry(.045,.13,20)).position.y=.655
  add(new T.SphereGeometry(.031,16,8))
  if (kind==='rotate') {
    add(new T.TorusGeometry(.24,.008,8,40,Math.PI*1.7)).rotation.x=-Math.PI/2
    const tip = add(new T.ConeGeometry(.028,.09,14))
    tip.position.set(.24,0,0)
    tip.rotation.x=Math.PI/2
  }
}

// 预览使用独立材质，不更改设备原色、选中状态或射线命中集。
export function createPicking({scene,invalidate}) {
  const overlay = new T.Group()
  overlay.name='equipment-axis-preview'
  overlay.matrixAutoUpdate=false
  function clear() {
    if (!overlay.parent) return
    overlay.removeFromParent()
    const materials = new Set()
    overlay.traverse(o=>{ o.geometry?.dispose(); if (o.material) materials.add(o.material) })
    materials.forEach(m=>m.dispose())
    overlay.clear()
    invalidate()
  }
  function draw(row,kind,axis,pivot,parent) {
    scene.updateWorldMatrix(true,false)
    parent.updateWorldMatrix(true,false)
    overlay.matrix.copy(scene.matrixWorld).invert().multiply(parent.matrixWorld)
    overlay.matrixWorldNeedsUpdate=true
    scene.add(overlay)
    const span = row.rig.bounds?.getSize(vec()).length() || 300
    arrow(overlay,kind,axis,pivot,Math.max(75,span*.65))
    invalidate()
  }
  function preview(hit,row,kind) {
    clear()
    const { patch,points,toRoot,axis,pivot,label } = infer(hit,row,kind)
    const positions = new Float32Array(patch.size*9)
    let offset = 0
    for (const f of patch) for (const i of [f.a,f.b,f.c]) {
      points[i].toArray(positions,offset)
      offset+=3
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.BufferAttribute(positions,3))
    geometry.applyMatrix4(toRoot)
    const highlight = new T.Mesh(geometry,new T.MeshBasicMaterial({ color:colors[kind],transparent:true,opacity:.43,
      depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,side:T.DoubleSide }))
    highlight.renderOrder=1000
    highlight.raycast=()=>{}
    overlay.add(highlight)
    draw(row,kind,axis,pivot,row.rig.root)
    const rounded = (v,n) => v.toArray().map(x=>Number(x.toFixed(n)) || 0)
    return {axis:rounded(axis,8),pivot:rounded(pivot,5),label}
  }
  function show(row,joint) {
    clear()
    if (!joint || !row) return
    const axis=vec().fromArray(joint.axis).normalize(),pivot=vec().fromArray(joint.pivot)
    draw(row,joint.kind,axis,pivot,row.rig.groups[joint.parent])
  }
  return {preview,show,clear,dispose:clear}
}
