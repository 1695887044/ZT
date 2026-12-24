import { MARK_AREA } from './bodyMarks.js'

// 同一次设计或地图加载期间，多个车头共享已解码的图片。
const decoded = new WeakMap()
export function loadLogo(row) {
  if (!row) return Promise.reject(new Error('缺少 Logo 图片'))
  const cached = decoded.get(row)
  if (cached) return cached
  const image = new Image()
  image.src = row.src
  const ready = image.decode().then(() => image)
  decoded.set(row, ready)
  return ready
}
export async function readLogo(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('请选择 5 MB 以内的 PNG、JPG 或 WebP 图片。')
  }
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 768 / image.width, 384 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    let src = canvas.toDataURL('image/png')
    if (src.length >= 600000) {
      canvas.width = Math.max(1, Math.floor(canvas.width / 2))
      canvas.height = Math.max(1, Math.floor(canvas.height / 2))
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      src = canvas.toDataURL('image/png')
    }
    return src
  } finally { image.close() }
}

function draw(ctx, i, image) {
  const { x, y, w, h } = i
  if (i.type === 'logo') {
    if (!image) return
    const scale = Math.min(w / image.width, h / image.height)
    const width = image.width * scale, height = image.height * scale
    ctx.drawImage(image, x + (w - width) / 2, y + (h - height) / 2, width, height)
    return
  }
  ctx.fillStyle = i.color
  if (i.type === 'line') return ctx.fillRect(x, y, w, h)
  const font = size => (i.bold ? '700 ' : '400 ') + size + 'px "Microsoft YaHei", "Segoe UI", sans-serif'
  ctx.font = font(i.font)
  const size = Math.min(i.font, h * .9, i.font * w / Math.max(1, ctx.measureText(i.text).width))
  ctx.font = font(size)
  ctx.textAlign = i.align
  ctx.textBaseline = 'middle'
  ctx.fillText(i.text, x + ({ left: 0, center: .5, right: 1 }[i.align] * w), y + h / 2, w)
}

// 异步解码完成时只更新本轮画布，避免旧 Logo 覆盖新图或已销毁的纹理。
export function drawMark(canvas, items, images, ready, onError) {
  let active = true
  const logos = new Map()
  function paint() {
    if (!active) return
    const ctx = canvas.getContext('2d')
    ctx.setTransform(canvas.width / MARK_AREA.width, 0, 0, canvas.height / MARK_AREA.height, 0, 0)
    ctx.clearRect(0, 0, MARK_AREA.width, MARK_AREA.height)
    for (const i of items) draw(ctx, i, logos.get(i.image))
    ready?.()
  }
  paint()
  const ids = new Set(items.filter(i => i.type === 'logo').map(i => i.image))
  if (ids.size) Promise.all(Array.from(ids, async id => {
    try { logos.set(id, await loadLogo(images.find(row => row.id === id))) }
    catch { if (active) onError?.('Logo 图片无法读取，请替换或删除。') }
  })).then(paint)
  return () => { active = false }
}
