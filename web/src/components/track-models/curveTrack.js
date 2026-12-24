import * as THREE from 'three'
import { MM } from './railProfile.js'

// 一件完整 90° R300 固定弯：两端各留 220 直段，翼缘宽 108，端面按居中偏移 67 内收。
// 源件（hand='right'）沿 +Z 进入、沿 −X 离开；镜像件（hand='left'）沿 +Z 进入、沿 +X 离开。
export const CURVE_RADIUS = 300 * MM
export const CURVE_TANGENT = 220 * MM

export function curveCenter(profile) {
  return (CURVE_RADIUS + profile.flangeWidth / 2 - CURVE_TANGENT) / 2
}

// 端面与切点，单位 mm，坐标轴 +X 东 / +Z 南。
export function curvePorts(hand = 'right') {
  const s = hand === 'left' ? 1 : -1
  return {
    entry: { x: -s * 233, z: -287, dirX: 0, dirZ: 1 },
    entryTangent: { x: -s * 233, z: -67 },
    // 源件弧形心在 (−67, −67)，镜像后为 (67, −67)
    center: { x: s * 67, z: -67 },
    exitTangent: { x: s * 67, z: 233 },
    exit: { x: s * 287, z: 233, dirX: s, dirZ: 0 }
  }
}

/**
 * 生成一件固定 90° 弯，返回可自由摆放的 group（原点即端面偏移基准点）。
 * hand='left' 用 scale.x = -1 镜像源件，并把材质改为双面以保持镜像后的正面朝向。
 */
export function createCurveTrack(profile, { hand = 'right', markers = false, materials = null } = {}) {
  const group = new THREE.Group()
  group.name = hand === 'left' ? 'fixed-90-curve-left' : 'fixed-90-curve-right'
  const mirrored = hand === 'left'
  const side = mirrored ? THREE.DoubleSide : THREE.FrontSide
  // 允许调用方复用既有材质（单件预览里弯轨与直轨共用一套银灰/槽线材质，换主题时才一起变色）。
  const railMat = materials?.rail ?? new THREE.MeshStandardMaterial({ color: 0xc9cfd8, roughness: 0.3, metalness: 0.82, side })
  const grooveMat = materials?.groove ?? new THREE.MeshStandardMaterial({ color: 0x4e5663, roughness: 0.5, metalness: 0.6, side })
  const center = curveCenter(profile)

  const arcSegments = 192
  const samples = [{ x: CURVE_RADIUS, z: -CURVE_TANGENT, nx: 1, nz: 0 }]
  for (let i = 0; i <= arcSegments; i++) {
    const angle = i / arcSegments * Math.PI / 2
    const nx = Math.cos(angle)
    const nz = Math.sin(angle)
    samples.push({ x: CURVE_RADIUS * nx, z: CURVE_RADIUS * nz, nx, nz })
  }
  samples.push({ x: -CURVE_TANGENT, z: CURVE_RADIUS, nx: 0, nz: 1 })

  // 所有板件与槽线共用采样及解析法向，切点不分件、不留缝、不扭转截面。
  addSweptRail(group, profile, samples.map(s => ({ ...s, x: s.x - center, z: s.z - center })), railMat, grooveMat)

  // 两个切点各放一段短蓝线，仅贴在顶翼缘中央的无槽表面。
  if (markers) {
    const markerMaterial = new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide })
    const markerWidth = (profile.flangeSlotOffset - profile.flangeSlotWidth / 2) * 1.4
    const markerGeometry = new THREE.PlaneGeometry(markerWidth, 0.006)
    for (const sample of [samples[1], samples[samples.length - 2]]) {
      const marker = new THREE.Mesh(markerGeometry, markerMaterial)
      marker.rotation.set(-Math.PI / 2, 0, -Math.atan2(sample.nz, sample.nx))
      marker.position.set(
        sample.x - center,
        profile.topFlangeY + profile.flangeThickness / 2 + 0.0008,
        sample.z - center
      )
      group.add(marker)
    }
  }

  if (mirrored) group.scale.x = -1
  return { group, hand, ports: curvePorts(hand) }
}

function sweepOptions(samples) {
  const pathPoints = samples.map(s => new THREE.Vector3(s.x, s.y ?? 0, s.z))
  const frames = {
    normals: samples.map(s => new THREE.Vector3(s.nx, 0, s.nz)),
    binormals: samples.map(s => s.up ?? new THREE.Vector3(0, 1, 0))
  }
  const path = new THREE.Curve()
  path.getSpacedPoints = () => pathPoints
  path.computeFrenetFrames = () => frames
  return { extrudePath: path, steps: samples.length - 1, bevelEnabled: false, curveSegments: 4 }
}

/** 依次直连工字轨截面。坡顶补缝时，翼缘可单独延伸到两端的圆角起点。 */
export function addSweptRail(group, profile, samples, railMat, grooveMat, stripeMat = null, flangeSamples = null) {
  const options = sweepOptions(samples)
  const flangeOptions = flangeSamples ? sweepOptions(flangeSamples) : options

  function sweep(offset, width, centerY, height, material, radius = 0) {
    const left = offset - width / 2
    const right = offset + width / 2
    const bottom = centerY - height / 2
    const top = centerY + height / 2
    const shape = new THREE.Shape()
    if (radius) {
      shape.absarc(right - radius, top - radius, radius, 0, Math.PI / 2, false)
      shape.absarc(left + radius, top - radius, radius, Math.PI / 2, Math.PI, false)
      shape.absarc(left + radius, bottom + radius, radius, Math.PI, Math.PI * 1.5, false)
      shape.absarc(right - radius, bottom + radius, radius, Math.PI * 1.5, Math.PI * 2, false)
      shape.closePath()
    } else {
      shape.moveTo(left, bottom)
      shape.lineTo(right, bottom)
      shape.lineTo(right, top)
      shape.lineTo(left, top)
      shape.closePath()
    }
    const geometry = new THREE.ExtrudeGeometry(shape, radius ? flangeOptions : options)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
  }

  for (const y of [profile.topFlangeY, profile.bottomFlangeY]) {
    sweep(0, profile.flangeWidth, y, profile.flangeThickness, railMat, profile.flangeRadius)
  }
  sweep(0, profile.webWidth, profile.webY, profile.webHeight, railMat)
  for (const s of [-1, 1]) {
    sweep(s * profile.flangeSlotOffset, profile.flangeSlotWidth, profile.topSlotY, profile.flangeSlotThickness, grooveMat)
    sweep(s * profile.flangeSlotOffset, profile.flangeSlotWidth, profile.bottomSlotY, profile.flangeSlotThickness, grooveMat)
    sweep(s * profile.webSlotOffset, profile.webSlotWidth, profile.webY, profile.webSlotHeight, grooveMat)
  }

  if (stripeMat) sweep(0, 15 * MM, profile.topSlotY, profile.flangeSlotThickness, stripeMat)
}
