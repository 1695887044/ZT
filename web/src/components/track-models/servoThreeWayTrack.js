import * as THREE from 'three'
import { MM, RAIL_PROFILE } from './railProfile.js'
import { addSweptRail, CURVE_RADIUS } from './curveTrack.js'

// 草图示意尺寸。俯视上方是 −Z，三根轨共用原点处的竖轴。
const HALF = 480 * MM
const TAIL = 115 * MM

function curveSamples(side) {
  // 中位时从左/右外端走向 +Z，圆弧末端与短直段相切。
  const samples = []
  const segments = 96
  for (let i = 0; i <= segments; i++) {
    const angle = i / segments * Math.PI / 2
    const nx = Math.sin(angle)
    const nz = side * Math.cos(angle)
    samples.push({
      x: side * (HALF - CURVE_RADIUS * nx), z: CURVE_RADIUS * (1 - Math.cos(angle)), nx, nz
    })
  }
  samples.push({ x: side * (HALF - CURVE_RADIUS), z: CURVE_RADIUS + TAIL, nx: 1, nz: 0 })
  return samples
}

/** 单件动作演示，只显示三根工字轨。 */
export function createServoThreeWayTrack(profile = RAIL_PROFILE) {
  const group = new THREE.Group()
  group.name = 'servo-three-way'
  const rail = new THREE.MeshStandardMaterial({ color: 0xc9cfd8, metalness: 0.52, roughness: 0.38 })
  const groove = new THREE.MeshStandardMaterial({ color: 0x45566a, metalness: 0.3, roughness: 0.5 })
  function add(name, samples, color) {
    const track = new THREE.Group()
    track.name = name
    const stripe = new THREE.MeshBasicMaterial({ color, toneMapped: false })
    addSweptRail(track, profile, samples, rail, groove, stripe)
    group.add(track)
  }
  add('left-curve', curveSamples(-1), 0xff9b35)
  add('center-straight', [-HALF, HALF].map(z => ({ x: 0, z, nx: 1, nz: 0 })), 0x10c4ac)
  add('right-curve', curveSamples(1), 0x3c93ff)

  // 包住转动期间的翼缘外角，保证重置视角后仍绕直轨中点取景。
  const radius = Math.max(Math.hypot(HALF, profile.flangeWidth / 2),
    Math.hypot(HALF - CURVE_RADIUS + profile.flangeWidth / 2, CURVE_RADIUS + TAIL))
  return {
    group, radius,
    setAngle(degrees) {
      group.rotation.y = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(degrees, -90, 90))
    }
  }
}
