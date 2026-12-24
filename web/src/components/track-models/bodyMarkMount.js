import * as THREE from 'three'
import { MM } from './railProfile.js'
import { MARK_AREA, faceKeys, markItems } from '../signs/bodyMarks.js'
import { drawMark } from '../signs/markCanvas.js'

// 批量复制到全车队时，每种相同的图文只需一份画布和 GPU 纹理。
// 以应用后的文档为边界，不跨项目共用同名图片。
const textures = new WeakMap()
function acquireTexture(doc, items, invalidate) {
  if (!textures.has(doc)) textures.set(doc, new Map())
  const cache = textures.get(doc), key = JSON.stringify(items)
  let entry = cache.get(key)
  if (!entry) {
    const canvas = document.createElement('canvas')
    canvas.width = MARK_AREA.width * 2
    canvas.height = MARK_AREA.height * 2
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    const users = new Set()
    const cancel = drawMark(canvas, items, doc.images, () => {
      map.needsUpdate = true
      for (const update of users) update()
    })
    entry = { map, users, cancel }
    cache.set(key, entry)
  }
  const update = () => invalidate?.()
  entry.users.add(update)
  return { map: entry.map, release() {
    entry.users.delete(update)
    if (entry.users.size) return
    entry.cancel()
    entry.map.dispose()
    cache.delete(key)
  } }
}

// X 为侧罩外表面，Z 为主车头中心。反面绕 Y 轴旋转，正反两面从车外看都正读。
export function createMarkMount(parent, xMm, zMm, yMm = 73) {
  const mount = new THREE.Group()
  mount.name = 'vehicle-body-marks'
  parent.add(mount)
  let cleanups = []
  function clear() {
    for (const release of cleanups) release()
    cleanups = []
    mount.clear()
  }
  function setBodyMarks(doc, vehicle, invalidate) {
    clear()
    if (!doc) return
    for (const face of faceKeys(zMm ? 'dual' : 'single')) {
      const items = markItems(doc, vehicle, face)
      if (!items.length) continue
      const { map, release } = acquireTexture(doc, items, invalidate)
      const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      const geometry = new THREE.PlaneGeometry(MARK_AREA.widthMm * MM, MARK_AREA.heightMm * MM)
      const mesh = new THREE.Mesh(geometry, mat)
      const side = face.endsWith('Front') ? 1 : -1
      mesh.position.set(side * (xMm + .12) * MM, yMm * MM, (face.startsWith('main') ? zMm : -zMm) * MM)
      mesh.rotation.y = side * Math.PI / 2
      mesh.name = 'body-mark-' + face
      mesh.raycast = () => {} // 让选择和点击牌继续命中原侧罩。
      mount.add(mesh)
      cleanups.push(() => { release(); mat.dispose(); geometry.dispose() })
    }
    invalidate?.()
  }
  return { setBodyMarks, clear }
}
