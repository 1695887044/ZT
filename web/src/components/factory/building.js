import * as T from 'three'
import {
  bayX,
  halfZ,
  gate,
  halfLoop,
  ringAt,
  loop,
  branchAt,
  branch,
  turn,
  gearZ,
  highY,
  highZ,
  east,
  west
} from './layout.js'

const steel = 0x596e82,
  ink = 0x223545,
  pale = 0xe1e9ef,
  silver = 0xb3c1cf,
  gold = 0xf4aa32,
  blue = 0x1975bd,
  teal = 0x147f88
// 静态零件按材质合批。地坪用平面图生成一次，接触阴影不会跟随镜头游动。
export function architecture(scene,station) {
  const pieces = [],
    lights = []
  const box = (x, y, z, w, h, d, color) => pieces.push({ x, y, z, w, h, d, color })
  const canvas = document.createElement('canvas')
  canvas.width = 3072
  canvas.height = 1706
  const g = canvas.getContext('2d')
  g.scale(canvas.width / 36, canvas.height / 20)
  g.translate(18, 10)
  const pad = (x, z, w, d, col) => {
    g.fillStyle = col
    g.fillRect(x - w / 2, z - d / 2, w, d)
  }
  const stripe = (x, z, w, d, color) => {
    g.strokeStyle = color
    g.lineWidth = 0.044
    g.strokeRect(x - w / 2, z - d / 2, w, d)
  }
  const shade = (x, z, w, d) => {
    for (let i = 0; i < 13; i++) pad(x, z, w + 0.046 * i, d + 0.038 * i, 'rgba(25,43,63,.032)')
  }
  pad(0, 0, 36, 20, '#b8c7d1')
  for (let i = -18; i < 18; i += 1.5) pad(i, 0, 0.012, 20, '#a6b7c3')
  for (let i = -10; i < 10; i += 1.5) pad(0, i, 36, 0.012, '#a6b7c3')
  stripe(0, 0, 35.62, 19.62, '#fefefe')
  const floorText = (x, z, text, size, col = '#ffffff') => {
    g.font = 'bold ' + size * 100 + 'px Arial'
    g.fillStyle = col
    g.textAlign = 'center'
    g.save()
    g.translate(x, z)
    g.scale(0.01, 0.01)
    g.fillText(text, 0, 0)
    g.restore()
  }
  const railMark = (at, total, color, width) => {
    g.beginPath()
    for (let i = 0; i <= 320; i++) {
      const p = at((total * i) / 320)
      g.lineTo(p.x, p.z)
    }
    g.strokeStyle = color
    g.lineWidth = width
    g.stroke()
  }
  for (const [path, len] of [
    [ringAt, loop],
    [branchAt, branch]
  ]) {
    railMark(path, len, '#f8cb62', 1.18)
    railMark(path, len, '#71869a', 1.07)
    railMark(path, len, '#526c84', 0.25)
  }
  for (let i = 0; i < loop; i += 2.65) {
    const p = ringAt(i)
    g.save()
    g.translate(p.x, p.z)
    g.rotate(-p.yaw)
    g.beginPath()
    g.moveTo(-0.4, -0.13)
    g.lineTo(-0.29, 0)
    g.lineTo(-0.4, 0.13)
    g.strokeStyle = '#deecf6'
    g.lineWidth = 0.06
    g.stroke()
    g.restore()
  }
  for (let i = 0; i < 4; i++) stripe(branchAt(branch - turn - 0.3 - 1.85 * i).x, -1.85, 1.25, 0.91, '#ffe292')
  floorText(3.2, -0.82, 'BUFFER   /   04', 0.32, '#486477')
  floorText(-4, 1.98, 'RGV    |    INTRALOGISTICS', 0.48, '#7990a0')
  function stand(x, z, h = 0.71) {
    box(x, h / 2, z, 0.085, h, 0.085, steel)
    box(x, 0.04, z, 0.26, 0.08, 0.26, ink)
    box(x, h - 0.02, z, 0.17, 0.04, 0.17, silver)
    shade(x, z, 0.14, 0.14)
  }
  function conveyor(x, z, length, axis = 'z', height = 0.99, width = 0.52) {
    const along = axis === 'z'
    const part = (a, b, y, w, h, d, color) =>
      along ? box(x + a, y, z + b, w, h, d, color) : box(x + b, y, z + a, d, h, w, color)
    part(0, 0, height - 0.075, width, 0.11, length, ink)
    for (let j = -length / 2 + 0.06; j < length / 2; j += 0.116)
      part(0, j, height - 0.017, width - 0.08, 0.036, 0.09, silver)
    for (const i of [-1, 1]) {
      part(i * width * 0.47, 0, height - 0.03, 0.043, 0.12, length, steel)
      part(i * width * 0.47, 0, height + 0.035, 0.04, 0.016, length, gold)
      for (const k of [-1, 1])
        part(i * width * 0.39, k * length * 0.34, height * 0.46, 0.065, height * 0.92, 0.065, steel)
    }
    shade(x, z, along ? width : length, along ? length : width)
  }
  for (const sign of [1, -1]) {
    const col = sign === 1 ? blue : teal
    pad(0, -sign * 7.38, 16.6, 3.95, '#8ba2b2')
    stripe(0, -sign * 7.38, 16.6, 3.95, '#ffcf6d')
    pad(0, -sign * gearZ, 15.7, 0.77, '#496378')
    for (let j = -7; j <= 7; j++) {
      stand(j, -sign * gearZ, 0.68)
      box(j, 0.665, -sign * gearZ, 0.08, 0.066, 0.42, steel)
    }
    for (let j = 0; j < 10; j++) {
      const x = sign * bayX(j),
        z = -sign * 7.56
      const p = (a, y, b, w, h, d, c) => box(x + a * sign, y, z + b * sign, w, h, d, c)
      shade(x, z, 1.16, 1.63)
      p(0, 0.13, 0, 1.22, 0.24, 1.65, ink)
      p(0, 0.53, 0, 1.23, 0.61, 1.67, pale)
      p(0, 0.87, 0, 1.24, 0.09, 1.69, col)
      p(0, 1.26, -0.27, 1.15, 0.72, 1.02, 0x335267)
      p(0, 1.68, -0.17, 1.25, 0.15, 1.37, pale)
      p(0, 1.775, -0.18, 1.16, 0.05, 1.26, silver)
      p(0, 1.81, -0.28, 0.76, 0.045, 0.67, steel)
      for (let k = 0; k < 6; k++) p(0, 1.84, -0.5 + 0.09 * k, 0.68, 0.012, 0.028, ink)
      for (const i of [-1, 1]) {
        p(0.56 * i, 1.3, -0.14, 0.1, 0.76, 1.29, pale)
        p(0.525 * i, 1.36, 0.51, 0.066, 0.58, 0.044, col)
        p(0.3 * i, 0.55, 0.84, 0.52, 0.44, 0.02, silver)
      }
      p(0, 0.8, 0.87, 0.43, 0.11, 0.71, ink)
      p(0, 0.86, 0.87, 0.32, 0.02, 0.68, steel)
      p(0.46, 1.22, 0.58, 0.24, 0.27, 0.13, ink)
      p(0.46, 1.245, 0.652, 0.19, 0.135, 0.018, 0x5dcfea)
      p(-0.48, 1.89, -0.68, 0.052, 0.24, 0.052, ink)
      p(-0.48, 2.01, -0.68, 0.085, 0.085, 0.085, gold)
      lights.push({ x: x - 0.48 * sign, z: z - 0.68 * sign, j, sign })
      floorText(x, -9 * sign, (sign > 0 ? 'A' : 'B') + '-' + String(j + 1).padStart(2, '0'), 0.32, '#3e596d')
    }
    const line = sign > 0 ? 0 : 1
    const dest = halfZ + (line ? 1.32 : 0.78)
    const start = dest + 0.155,
      finish = gearZ - 0.23
    conveyor(-3.1 * sign, (-sign * (start + finish)) / 2, finish - start)
    pad(-3.1 * sign, -sign * (halfZ + 0.4), 1.44, 2.04, '#50687e')
    stripe(-3.1 * sign, -sign * (halfZ + 0.4), 1.44, 2.04, '#ffcd68')
    for (let u of [-0.32, 0.32]) box(-3.1 * sign + u, 0.52, -sign * (halfZ + 0.29), 0.065, 0.1, 2.25, steel)
    for (let i = 0.3; i < halfLoop; i += 1.37) {
      if (Math.abs(i - gate) < 0.76) continue
      const p = ringAt(i + line * halfLoop)
      stand(p.x, p.z)
    }
  }
  for (let i = 1; i < branch - 1; i += 1.38) {
    const p = branchAt(i)
    stand(p.x, p.z)
  }
  // 仓储货架和出入库输送线
  for (const sign of [-1, 1]) {
    for (const row of [-1, 1]) {
      const x = sign * 13.37,
        z = row * 6.52
      pad(x, z, 7.24, 5.56, '#99acbb')
      stripe(x, z, 7.24, 5.56, '#eff6fb')
      for (const off of [-1.07, 1.07]) {
        shade(x, z + off, 6.51, 1.1)
        for (let i = -3; i <= 3; i++)
          for (const k of [-1, 1]) box(x + i * 1.06, 1.28, z + off + k * 0.51, 0.073, 2.56, 0.073, 0x225889)
        for (let h = 0; h < 3; h++) {
          const y = 0.22 + h * 0.81
          box(x, y, z + off, 6.45, 0.072, 1.03, steel)
          for (const k of [-1, 1]) box(x, y, z + off + k * 0.52, 6.49, 0.096, 0.046, gold)
          for (let i = 0; i < 6; i++) {
            if ((i * 7 + h * 5 + off * 100 + row * 2 + sign) % 5 === 0) continue
            const cx = x + (i - 2.5) * 1.06
            box(cx, y + 0.094, z + off, 0.9, 0.105, 0.88, 0xac8050)
            box(
              cx,
              y + 0.41,
              z + off,
              0.81,
              0.52,
              0.75,
              sign === 1 ? 0xcc9c62 : [0x4989ae, 0x519a9d, 0xb98d62][(i + h) % 3]
            )
            for (const k of [-1, 1]) box(cx + 0.24 * k, y + 0.414, z + off, 0.036, 0.544, 0.764, 0xe4ddc1)
            box(cx, y + 0.393, z + off - row * 0.382, 0.24, 0.15, 0.012, pale)
          }
        }
      }
    }
    const x = sign * 13.2
    conveyor(sign * 12.08, -sign * 1.25, 1.86, 'x')
    conveyor(sign * 14.67, -sign * 1.25, 2.32, 'x')
    for (let k = 0; k < 3; k++)
      box(sign * (14.1 + k * 0.62), 1.145, -sign * 1.25, 0.43, 0.3, 0.37, sign < 0 ? gold : teal)
    for (let dz of [-0.37, 0.37]) box(sign * 12.28, 0.78, -sign * 1.25 + dz, 0.12, 1.56, 0.16, steel)
    box(sign * 12.28, 1.6, -sign * 1.25, 0.29, 0.17, 0.91, pale)
    box(sign * 12.28, 1.5, -sign * 1.25, 0.1, 0.05, 0.67, 0x1acaac)
    for (const u of [-1, 1]) box(x + u * 0.31, 1.43, highZ, 0.08, 2.86, 0.43, steel)
    for (const u of [-1, 1]) box(x + u * 0.265, 1.51, highZ + 0.18, 0.028, 2.87, 0.036, silver)
    shade(x, highZ, 0.69, 0.6)
    // 背墙和厂房立柱，前侧开敞便于观察。
    for (let j = 0; j < 5; j++) {
      const z = -9.64 + j * 4.82
      box(sign * 17.59, 1.45, z, 0.25, 2.9, 0.26, steel)
      box(sign * 17.59, 0.42, z, 0.29, 0.84, 0.3, gold)
      box(sign * 17.59, 2.87, z, 0.42, 0.19, 0.38, silver)
    }
    for (let k = 0; k < 4; k++) {
      box(sign * 17.6, 0.34, -7.23 + 4.82 * k, 0.07, 0.68, 4.57, silver)
      box(sign * 17.6, 0.7, -7.23 + 4.82 * k, 0.085, 0.06, 4.57, blue)
    }
  }
  for (let x = -16; x <= 16; x += 4) {
    box(x, 1.9, -9.77, 0.21, 3.8, 0.24, steel)
    box(x, 0.45, -9.77, 0.25, 0.9, 0.29, gold)
  }
  box(0, 0.72, -9.85, 35.2, 1.44, 0.08, pale)
  box(0, 1.42, -9.79, 35.2, 0.12, 0.08, blue)
  box(0, 3.71, -9.75, 35.38, 0.21, 0.28, steel)
  for (let x = -14; x <= 14; x += 4) {
    box(x, 2.54, -9.87, 3.8, 2, 0.06, 0x7797af)
    box(x, 2.53, -9.8, 0.057, 2, 0.08, silver)
    box(x, 3.53, -9.59, 2.6, 0.05, 0.21, 0xf6ffff)
  }
  for (let x of [-14.02, -8.45, -0.25, 8.45, 14.02]) {
    const z = highZ + 0.76
    box(x, 1.94, z, 0.11, 3.88, 0.11, steel)
    box(x, 3.87, highZ + 0.35, 0.12, 0.13, 1.12, steel)
    box(x, 3.72, highZ, 0.077, 0.29, 0.08, silver)
    box(x, 0.45, z, 0.135, 0.9, 0.135, gold)
    box(x, 0.06, z, 0.34, 0.12, 0.34, ink)
    shade(x, z, 0.24, 0.24)
  }
  for (const z of [-1.25, -0.21, 0.74]) stand(east, z, 0.73)
  box(0, -0.215, 0, 36.1, 0.4, 20.1, steel)
  box(0, -0.47, 0, 35.7, 0.145, 19.7, ink)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  const floor = new T.Mesh(
    new T.PlaneGeometry(36, 20),
    new T.MeshStandardMaterial({ map: tex, roughness: 0.86 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  const cube = new T.BoxGeometry(),
    matrix = new T.Matrix4(),
    tint = new T.Color()
  const batch = new T.InstancedMesh(
    cube,
    new T.MeshStandardMaterial({ roughness: 0.66, metalness: 0.16 }),
    pieces.length
  )
  pieces.forEach((p, i) => {
    matrix.makeScale(p.w, p.h, p.d)
    matrix.setPosition(p.x, p.y, p.z)
    batch.setMatrixAt(i, matrix)
    batch.setColorAt(i, tint.setHex(p.color))
  })
  batch.castShadow = true
  batch.receiveShadow = true
  scene.add(batch)
  const lamps = new T.InstancedMesh(cube, new T.MeshBasicMaterial(), lights.length)
  lights.forEach((p, i) => {
    matrix.makeScale(0.095, 0.135, 0.095)
    matrix.setPosition(p.x, 2.118, p.z)
    lamps.setMatrixAt(i, matrix)
  })
  scene.add(lamps)
  // 批量灯具共享几何，用独立命中区域保留各工位的身份。
  if (station) {
    const zone=new T.MeshBasicMaterial({visible:false})
    lights.forEach(({x,z,j,sign})=>{
      const anchor=new T.Mesh(cube,zone)
      anchor.position.set(x,2.118,z)
      anchor.scale.set(.24,.32,.24)
      scene.add(anchor)
      station((sign>0?'A':'B')+'-'+String(j+1).padStart(2,'0'),anchor,sign>0?0:1,j)
    })
  }
  return (s) => {
    lights.forEach(({ j, sign }, i) => {
      const line = s.lines[sign === 1 ? 0 : 1]
      lamps.setColorAt(
        i,
        tint.setHex(s.flags.full && i === 6 ? 0xff4525 : line.busy[j] > s.time ? 0xffb021 : 0x23e5ac)
      )
    })
    lamps.instanceColor.needsUpdate = true
  }
}
