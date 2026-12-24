// 独立 ES 模块。使用宿主提供的 THREE 与毫米比例，每次 create 都返回独立的模型和状态。
export default {
  apiVersion: 1,
  id: 'xyz-stage',
  name: '三轴取放台',
  getDataSchema() {
    return [
      { key: 'axisX', label: 'X轴位置', type: 'number', unit: 'mm' },
      { key: 'axisY', label: 'Y轴位置', type: 'number', unit: 'mm' },
      { key: 'axisZ', label: 'Z轴位置', type: 'number', unit: 'mm' },
      { key: 'grip', label: '夹爪闭合', type: 'boolean', optional: true }
    ]
  },
  create({ THREE, mm }) {
    const group = new THREE.Group()
    group.name = 'xyz-stage'
    group.scale.setScalar(mm)
    const materials = new Map()
    function box(parent, color, size, position) {
      if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, metalness: 0.48, roughness: 0.38 }))
      const part = new THREE.Mesh(new THREE.BoxGeometry(...size), materials.get(color))
      part.position.set(...position)
      part.castShadow = true
      parent.add(part)
      return part
    }
    const steel = 0xc5d2df, dark = 0x263547, blue = 0x1683c4, amber = 0xffac29
    box(group, dark, [172, 9, 216], [0, 4.5, 0])
    box(group, steel, [140, 3, 190], [0, 10.5, 0])
    for (const s of [-1, 1]) {
      for (const z of [-96, 96]) box(group, steel, [12, 130, 12], [76 * s, 74, z])
      box(group, dark, [15, 12, 213], [76 * s, 145, 0])
      box(group, steel, [7, 4, 199], [76 * s, 153, 0])
    }
    const bridge = box(group, blue, [168, 16, 24], [0, 163, 0])
    box(bridge, steel, [146, 4, 12], [0, 10, 0])
    const carriage = box(bridge, dark, [34, 29, 35], [0, 0, 0])
    const tool = box(carriage, steel, [18, 105, 18], [0, -25, 0])
    box(tool, amber, [40, 12, 24], [0, -58, 0])
    const jaws = [-1, 1].map(s => box(tool, dark, [6, 18, 16], [s * 16, -73, 0]))
    let target = null
    const clamp = v => Math.max(-1, Math.min(1, v))
    return {
      group,
      signNodes: { x:carriage, y:tool, z:bridge, gripper:jaws[0], jaws },
      onData({ ready, data }) {
        // 按内置模拟车的 ±1500 / ±900 / ±450 mm 量程缩放到示意模型。
        target = ready ? { x: 51 * clamp(data.axisX / 1500), y: -25 + 30 * clamp(data.axisY / 900),
          z: 77 * clamp(data.axisZ / 450), jaw: data.grip == null ? null : data.grip ? 6 : 16 } : null
      },
      isMoving() {
        if (!target) return false
        const moving = (a, b) => Math.abs(a - b) > 0.0001
        return moving(target.x, carriage.position.x) || moving(target.y, tool.position.y) ||
          moving(target.z, bridge.position.z) || (target.jaw != null && moving(target.jaw, jaws[1].position.x))
      },
      update(dt) {
        if (!target) return
        const blend = 1 - Math.exp(-12 * dt)
        carriage.position.x += (target.x - carriage.position.x) * blend
        tool.position.y += (target.y - tool.position.y) * blend
        bridge.position.z += (target.z - bridge.position.z) * blend
        if (target.jaw != null) jaws.forEach((j, i) => { j.position.x += ((i ? 1 : -1) * target.jaw - j.position.x) * blend })
      },
      dispose() {
        group.traverse(part => part.geometry?.dispose())
        for (const material of materials.values()) material.dispose()
      }
    }
  }
}
