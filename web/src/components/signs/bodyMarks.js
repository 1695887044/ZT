import { copy, nextId } from './signModel.js'

// 正反两面使用观察者视角的同一坐标系。每毫米 4 个设计像素，纹理按 2 倍绘制。
export const MARK_AREA = Object.freeze({ width: 528, height: 176, widthMm: 132, heightMm: 44 })
export const FACES = Object.freeze({ mainFront: '主头正面', mainBack: '主头反面', rearFront: '副头正面', rearBack: '副头反面' })
export const faceKeys = kind => Object.keys(FACES).slice(0, ['single', 'gear'].includes(kind) ? 2 : 4)
export const emptyMarks = () => ({ images: [], faces: [] })
export const markItems = (doc, vehicle, face) => doc?.faces.find(f => f.vehicle === vehicle && f.face === face)?.items || []
export function putMark(doc, vehicle, face, items) {
  const current = doc.faces.find(f => f.vehicle === vehicle && f.face === face)
  if (current) current.items = copy(items)
  else doc.faces.push({ vehicle, face, items: copy(items) })
}
export function addImage(doc, src) {
  const image = doc.images.find(row => row.src === src)
  if (image) return image.id
  const id = nextId(doc.images, 'img')
  doc.images.push({ id, src })
  return id
}
// 同一张 Logo 复制到多台车后，存档只需一份。
export function pruneMarks(doc, accept = () => true) {
  const faces = doc.faces.filter(f => f.items.length && accept(f))
  const templates = doc.templates || []
  const used = new Set([...faces, ...templates].flatMap(f => f.items.map(i => i.image)))
  return { images: doc.images.filter(i => used.has(i.id)), faces, ...(templates.length && { templates }) }
}
export function withMarks(signs, marks) {
  const next = { ...signs }
  if (marks.faces.length || marks.templates?.length) next.bodyMarks = marks
  else delete next.bodyMarks
  return next
}

function check(ok, field) {
  if (!ok) throw new Error('车身标识无效，请检查' + field)
}
function checkId(id, used) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(id) && !used.has(id), '图层或图片编号')
  used.add(id)
}
function checkPng(src) {
  check(typeof src === 'string' && src.length >= 54 && src.length < 600000 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(src), 'Logo 图片格式或大小')
  const header = atob(src.slice(22, 54))
  const size = offset => Array.from(header.slice(offset, offset + 4)).reduce((sum, ch) => sum * 256 + ch.charCodeAt(0), 0)
  check(header.slice(12, 16) === 'IHDR' && size(16) > 0 && size(16) <= 768 && size(20) > 0 && size(20) <= 384, 'Logo 图片尺寸')
}
export function validateMarks(doc, cars) {
  check(Array.isArray(doc?.images) && Array.isArray(doc?.faces), '数据格式')
  const vehicles = new Map(cars.map(c => [c.id, faceKeys(c.kind)]))
  const seen = new Set(), assets = new Set()
  let total = 0
  const images = doc.images.map(row => {
    checkId(row?.id, assets)
    checkPng(row.src)
    total += row.src.length
    check(total <= 2000000, '图片总大小，请减少不同的 Logo')
    return { id: row.id, src: row.src }
  })
  function readItems(row) {
    check(Array.isArray(row.items) && row.items.length <= 24, '图层数量')
    const ids = new Set()
    return row.items.map(i => {
      checkId(i?.id, ids)
      const { id, type, x, y, w, h } = i
      check([x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && w >= 12 && h >= 2 && x + w <= MARK_AREA.width && y + h <= MARK_AREA.height, '图层位置和尺寸')
      const item = { id, type, x, y, w, h }
      if (type === 'logo') {
        check(assets.has(i.image), 'Logo 引用')
        return { ...item, image: i.image }
      }
      check(typeof i.color === 'string' && /^#[a-f0-9]{6}$/i.test(i.color), '颜色')
      if (type === 'line') return { ...item, color: i.color }
      check(type === 'text' && typeof i.text === 'string' && i.text.length <= 100 && ['left', 'center', 'right'].includes(i.align) && typeof i.bold === 'boolean' && Number.isInteger(i.font) && i.font >= 8 && i.font <= 160, '文字和字号')
      return { ...item, text: i.text, font: i.font, align: i.align, bold: i.bold, color: i.color }
    })
  }
  const templateIds = new Set(), byId = new Map()
  check(doc.templates === undefined || Array.isArray(doc.templates), '模板列表')
  const templates = (doc.templates || []).map(row => {
    checkId(row?.id, templateIds)
    check(typeof row.name === 'string' && row.name.trim() && row.name.length <= 48, '模板名称')
    const items = readItems(row)
    check(items.length, '模板内容')
    byId.set(row.id, items)
    return { id: row.id, name: row.name.trim(), items }
  })
  const faces = doc.faces.map(row => {
    check(vehicles.get(row?.vehicle)?.includes(row.face), '小车或安装面')
    const key = JSON.stringify([row.vehicle, row.face])
    check(!seen.has(key), '重复安装面')
    seen.add(key)
    const { vehicle, face, templateId } = row
    if (templateId === undefined) return { vehicle, face, items: readItems(row) }
    check(byId.has(templateId), '模板引用')
    // 旧版渲染器也能独立显示每面。每次保存从模板重建各面，杜绝快照与模板分叉。
    return { vehicle, face, templateId, items: copy(byId.get(templateId)) }
  })
  return pruneMarks({ images, faces, templates })
}

export function referenceMark(doc, cars, vehicle, face, templateId) {
  const faces = doc.faces.filter(f => f.vehicle !== vehicle || f.face !== face)
  if (templateId) faces.push({ vehicle, face, templateId })
  return validateMarks({ ...doc, faces }, cars)
}

export function saveMarkTemplate(doc, cars, id, name, graphic) {
  const images = [...doc.images]
  const source = importMark(graphic)
  const ids = new Map(source.images.map(img => [img.id, addImage({ images }, img.src)]))
  const items = source.faces[0].items.map(i => i.type === 'logo' ? { ...i, image: ids.get(i.image) } : i)
  const templates = [...(doc.templates || [])]
  const index = templates.findIndex(t => t.id === id)
  check(!id || index >= 0, '要编辑的模板')
  check(!templates.some(t => t.id !== id && t.name === name.trim()), '模板名称重复')
  templates[index < 0 ? templates.length : index] = { id:id || nextId(templates,'mark'), name, items }
  return validateMarks({ ...doc, images, templates }, cars)
}

export function exportMark(doc, vehicle, face) {
  const items = markItems(doc, vehicle, face)
  const { images } = pruneMarks({ images: doc.images, faces: [{ items }] })
  return { format: 'rgv-body-mark-v1', items, images }
}
export function importMark(raw) {
  check(raw?.format === 'rgv-body-mark-v1' && raw.items?.length, '模板版本或图层')
  return validateMarks({ images: raw.images, faces: [{ vehicle: 'sample', face: 'mainFront', items: raw.items }] }, [{ id: 'sample' }])
}
