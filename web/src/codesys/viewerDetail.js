import { BoxGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// 仅登记平台原装车体和销排。登记后再装车贴、负载，避免改变用户模型、关节和标识。
export function createViewerDetail() {
  const entries = []
  const labels = []
  const size = new Vector3(), center = new Vector3()

  function register(root, choose) {
    const parts = []
    root.traverse(node => {
      if (!node.isMesh || !node.layers.isEnabled(0)) return
      const mode = choose(node)
      if (!mode) return
      const original = node.geometry
      let simple
      if (mode === 'box') {
        if (!original.boundingBox) original.computeBoundingBox()
        original.boundingBox.getSize(size)
        original.boundingBox.getCenter(center)
        simple = new BoxGeometry(size.x, size.y, size.z).translate(center.x, center.y, center.z)
      }
      parts.push({ node, original, simple })
    })
    if (!parts.length) return
    entries.push({ root, far: false, set(far) {
      if (this.far === far) return
      this.far = far
      for (const { node, original, simple } of parts) {
        if (simple) node.geometry = far ? simple : original
        else if (far) node.layers.disable(0)
        else node.layers.enable(0)
      }
    }, dispose() {
      this.set(false)
      for (const { simple } of parts) simple?.dispose()
    } })
  }

  function vehicle(veh) {
    if (veh.visual || !veh.stateMat || !veh.materials) return
    const { deckMat, coverMat, coverRimMat, chassisMat, frameMat } = veh.materials
    const body = new Set([deckMat, coverMat, coverRimMat, chassisMat, frameMat, veh.stateMat])
    register(veh.group, node => {
      if (node.parent.name === 'cargo' || node.material.map) return
      if (veh.wheels?.includes(node.parent) && node === node.parent.children[0]) return
      if (body.has(node.material) && node.geometry instanceof RoundedBoxGeometry) {
        if (node.name.includes('-slot-') || node.name.includes('-foot-')) return 'hide'
        return 'box'
      }
      if (node.name === 'load-roller' || node.name === 'guide-roller') return
      return 'hide'
    })
  }

  function track(group) {
    if (group.name !== 'pin-rack-track') return
    register(group, node => {
      if (!['rack-upper', 'rack-lower', 'rack-carrier'].includes(node.parent.name)) return
      if (node.isInstancedMesh || ['slot-shadow', 'guide-lip'].includes(node.name)) return 'hide'
      if (['inner-cheek', 'outer-cheek', 'rack-spine'].includes(node.name)) return 'box'
    })
  }

  function station(group) {
    const label = group.children.find(node => node.isSprite)
    if (label) labels.push({ label, original: label.scale.clone() })
  }

  // 按屏幕上 180 mm 的投影大小切换，保留滞回区。长轨使用相机到观察点的距离。
  function update(camera, target, height, quality) {
    const scale = height * camera.projectionMatrix.elements[5] / 2
    const range = camera.position.distanceTo(target)
    // 近景工位名最多占 112 个 CSS 像素。保持三维锚点和拾取区域一致。
    for (const { label, original } of labels) {
      const depth = -label.getWorldPosition(center).applyMatrix4(camera.matrixWorldInverse).z
      const ratio = depth > 0 ? Math.min(1, 112 * depth / (original.x * scale)) : 1
      label.scale.copy(original).multiplyScalar(ratio)
    }
    for (const entry of entries) {
      const { root, far } = entry
      const distance = root.name === 'pin-rack-track' ? range : camera.position.distanceTo(root.position)
      const threshold = (far ? 76 : 60) * (quality === 'eco' ? 1.25 : 1)
      entry.set(quality !== 'full' && scale < threshold * distance)
    }
  }

  return {
    vehicle, track, station, update,
    count: () => entries.filter(e => e.far).length,
    dispose() { for (const entry of entries) entry.dispose() }
  }
}
