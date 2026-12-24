import { modelFields, markerParts, stationKey, trackPart, mechanismTargets } from './signRegistry.js'
import { vehicleMarks } from '../track-models/lineConfig.js'
// 每份文档只包含模板和设备引用，计时状态与仿真值不进存档。
export const TYPES = { text: '文字', field: '动态文本', number: '数值', lamp: '状态灯', bar: '进度条', enum: '枚举文本', line: '分隔线' }
export const SOURCES = { name: '设备名称', id: '设备标识', state: '状态', zone: '区段 / 位置', load: '载货 (0/1)', progress: '进度 (%)', length: '轨长 (mm)', offset: '安装偏移 (mm)', lineId:'线路编号', side:'安装侧', host:'所属设备', value:'机构读数', reading:'读数及单位', partId:'型号' }
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
export const copy = data => JSON.parse(JSON.stringify(data))
export const emptySigns = () => ({ templates: [], boards: [] })
export function nextId(rows, prefix) {
  const used = new Set(rows.map(row => row.id))
  let n = 1
  while (used.has(prefix + n)) n++
  return prefix + n
}
export function markerKey(instance, kind, marker) {
  return 'marker:' + JSON.stringify([instance.id, kind, marker.id])
}
export function signTargets(instances, cars = ['RGV-01'], lines) {
  const models = lines ? vehicleMarks(lines) : cars.map(id => ({ id, name: id, partId: 'rgv-dual' }))
  const targets = models.map(car => ({ key: 'vehicle:' + car.id, ...car, moving: true, fields:modelFields(car.partId) }))
  const extra=[]
  const names = { photoelectric: '光电传感器', mark: 'Mark', rfid: 'RFID', qrcode: '二维码' }
  for (const m of instances) {
    const partId=trackPart(m)
    const base={ key: 'module:' + m.id, id: m.id, name: m.name || m.moduleId, length: m.params?.length,
      partId, lineId:m.lineId, fields:modelFields(partId), moving:false }
    targets.push(base)
    extra.push(...mechanismTargets(base).map(t=>({...t,host:m.id,caption:m.id+' / '+t.name})))
    if (m.station) extra.push({ key:stationKey(m), id:m.station.key, name:m.station.key+' 工位',
      caption:'工位 · '+m.id+' / '+m.station.key, station:m.id, lineId:m.lineId, offset:m.station.offset, mode:'timed', moving:false })
    if (!m.markers) continue
    for (const [kind, markers] of Object.entries(m.markers)) {
      for (const marker of markers || []) {
        targets.push({ key: markerKey(m, kind, marker), id: marker.id, name: marker.label || names[kind] || kind,
          parent: m.id, partId:markerParts[kind], fields:modelFields(markerParts[kind]), kind, lineId:m.lineId,
          side:marker.side, offset: marker.offset, moving: false, mode:'timed',
          caption:'附件 · '+m.id+' / '+names[kind]+' '+marker.id+(marker.label?' · '+marker.label:'') })
      }
    }
  }
  return [...targets,...extra]
}
export function makeItem(type, id, props = {}) {
  return {
    id, type, x: 16, y: 14, w: type === 'line' ? 204 : 102, h: type === 'line' ? 4 : 24,
    text: type === 'text' ? '自定义文字' : '', source: ({ field: 'state', number: 'progress', lamp: 'load', enum: 'load', bar: 'progress' })[type] || 'name',
    color: type === 'bar' || type === 'lamp' ? '#36d5a3' : type === 'line' ? '#496078' : '#f1f6ff',
    font: 14, bold: false, align: 'left', unit: type === 'number' ? '%' : '', decimals: 0,
    choices: '0=空载,1=已载货', max: 100, ...props
  }
}
export function starterTemplates() {
  const title = makeItem('field', 'i1', { source: 'name', font: 17, bold: true, w: 206, y: 10, color: '#81caff' })
  const rule = makeItem('line', 'i2', { y: 40 })
  const row = (n, label, source, y) => [
    makeItem('text', 'l' + n, { text: label, y, w: 55, color: '#aec1da' }),
    makeItem('field', 'v' + n, { source, y, x: 73, w: 147, align: 'right' })
  ]
  const base = { width: 236, height: 112, background: '#122238', opacity: 95 }
  return copy([
    { ...base, id: 'car', name: '小车运行', height: 146, items: [title, rule, ...row(1, '状态', 'state', 50), ...row(2, '区段', 'zone', 78),
      makeItem('bar', 'i3', { y: 109, w: 108, h: 20 }), makeItem('number', 'i4', { y: 107, x: 132, w: 88, align: 'right' })] },
    { ...base, id: 'track', name: '轨道设备', items: [{ ...title, color: '#62dfc1' }, rule, ...row(1, '标识', 'id', 50), ...row(2, '状态', 'state', 76)] },
    { ...base, id: 'simple', name: '简洁名称', height: 52, width: 180, items: [{ ...title, w: 150, y: 14, align: 'center' }] }
  ])
}
export function createBoard(doc, target, templateId) {
  const count = doc.boards.filter(b => b.target === target.key).length
  return { id: nextId(doc.boards, 'b'), target: target.key, templateId, enabled: true,
    mode: target.mode || (target.moving ? 'timed' : 'always'), seconds: 30, x: 0, y: 32 + Math.min(count, 8) * 110 }
}
export function fitItem(item, template) {
  item.w = clamp(Math.round(item.w), 12, template.width)
  item.h = clamp(Math.round(item.h), 2, template.height)
  item.x = clamp(Math.round(item.x), 0, template.width - item.w)
  item.y = clamp(Math.round(item.y), 0, template.height - item.h)
}
export function itemValue(item, data, reading) {
  if (item.plc) return reading?.value
  return Object.hasOwn(data, item.source) ? data[item.source] : null
}
export function itemText(item, data, reading) {
  if (item.type === 'text') return item.text
  const v = itemValue(item, data, reading)
  if (v == null || v === '' || !['string','number','boolean'].includes(typeof v)) return '—'
  if (item.type === 'number') {
    const digits = clamp(item.decimals, 0, 6)
    // 后端用十进制原文传输 Int64 / UInt64，避免先转成浮点数丢失末位。
    if (item.plc && typeof v === 'string' && /^-?[0-9]+$/.test(v)) return v + (digits ? '.' + '0'.repeat(digits) : '') + item.unit
    return Number.isFinite(Number(v)) ? Number(v).toFixed(digits) + item.unit : '—'
  }
  if (item.type === 'enum') {
    const choices = item.choices.split(/[,，]/).map(s => s.trim())
    const lookup = key => choices.find(s => s.split('=')[0].trim() === String(key))
    const match = lookup(v) ?? (typeof v === 'boolean' ? lookup(Number(v)) : undefined)
    if (match?.includes('=')) return match.slice(match.indexOf('=') + 1).trim()
  }
  if (item.plc && typeof v === 'number' && !Number.isInteger(v)) return String(Number(v.toPrecision(15)))
  return String(v)
}
export function lampState(value) {
  if (value === 1 || value === true || value === '1') return 'on'
  if (value === 0 || value === false || value === '0') return 'off'
  return 'unknown'
}
export function remaining(board, deadlines, now) {
  if (!board.enabled) return 0
  if (board.mode === 'always') return Infinity
  return Math.max(0, Math.ceil(((deadlines.get(board.id) || 0) - now) / 1000))
}
export function triggerBoards(boards, target, deadlines, now) {
  let handled = false
  for (const b of boards) {
    if (b.target !== target || !b.enabled) continue
    handled = true
    if (b.mode === 'timed') deadlines.set(b.id, now + b.seconds * 1000)
  }
  return handled
}
export function keepTargets(doc, targets) {
  const keys = new Set(targets.map(t => t.key))
  const boards = doc.boards.filter(b => keys.has(b.target))
  return boards.length === doc.boards.length ? doc : { ...doc, boards }
}
