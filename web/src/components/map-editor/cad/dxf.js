// 两版交图均只读取文本 DXF 的标头、模型空间 LINE 和带属性的普通 INSERT。
// 不解释图框、标注、布局视口、外部参照或嵌套块，不按颜色推断实体。
export const MAX_DXF_BYTES = 8 * 1024 * 1024
export function requireCad(ok, message) {
  if (!ok) throw new Error(message)
}

// 保留空值行，按 0 组码划分记录。避免把块定义中的同名属性当作实例。
function* records(text) {
  const lines = text.replace(/^\uFEFF/, '').trimEnd().split(/\r\n?|\n/)
  requireCad(lines.length % 2 === 0, 'DXF 组码缺值，请重新导出完整文本 DXF。')
  let record
  for (let i = 0; i < lines.length; i += 2) {
    const raw = lines[i].trim(), value = lines[i + 1].trim()
    requireCad(/^\d{1,4}$/.test(raw), 'DXF 第 ' + (i+1) + ' 行组码无效。')
    const code = Number(raw)
    if (code === 999) continue
    if (code === 0) {
      if (record) yield record
      record = { type: value.toUpperCase(), pairs: [], row: i+1 }
    } else {
      requireCad(record, 'DXF 文件头缺失。')
      record.pairs.push([code, value])
    }
  }
  if (record) yield record
}

function field(r, code, fallback = '') {
  return r.pairs.find(p => p[0] === code)?.[1] ?? fallback
}
function numeric(r, code, fallback) {
  const value = field(r, code, fallback)
  requireCad(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value)),
    '第 ' + r.row + ' 行缺少有效数值，组码 ' + code)
  return Number(value)
}
function where(r) {
  return field(r,8) + ' · ' + r.type + ' #' + field(r,5,r.row)
}
function readHeader(r) {
  function variable(name, code) {
    const matches = r.pairs.filter(p => p[0] === 9 && p[1] === name)
    const next = r.pairs[r.pairs.indexOf(matches[0])+1]
    requireCad(matches.length === 1 && next?.[0] === code, '请检查 DXF 文件头 ' + name + '。')
    return next[1]
  }
  requireCad(['AC1021','AC1024','AC1027','AC1032'].includes(variable('$ACADVER',1)), '请另存为 2007 至 2018 格式的文本 DXF。')
  requireCad(Number(variable('$INSUNITS',70)) === 4, '图纸单位须为毫米（INSUNITS = 4），请核实实际尺寸后再导出。')
}
function entity(r) {
  const label = where(r), layer = field(r,8).toUpperCase()
  const block = r.type === 'INSERT' ? field(r,2).toUpperCase() : ''
  if (!layer.startsWith('RGV_') && !block.startsWith('RGV_')) return null
  requireCad(numeric(r,67,0) === 0 && !/^\*?paper_space/i.test(field(r,410)), label + ' 请移至模型空间。')
  const match = /^RGV_([A-Z0-9][A-Z0-9-]{0,7})_(RAIL|END|POINT|MODULE|MOUNT)$/.exec(layer)
  requireCad(layer === 'RGV_INFO' || match, label + ' 图层错误，请按样图命名。')
  const role = match?.[2] ?? 'INFO'
  const expected = role === 'RAIL' || role === 'END' ? 'LINE' : 'INSERT'
  requireCad(r.type === expected, label + ' 只接受 ' + expected + '。请将辅助图形移出专用图层。')
  requireCad(numeric(r,210,0) === 0 && numeric(r,220,0) === 0 && numeric(r,230,1) === 1 &&
    numeric(r,30,0) === 0 && numeric(r,39,0) === 0, label + ' 请使用世界坐标系 XY 平面，Z 和厚度均为 0。')
  const item = { role, line: match?.[1], label, x: numeric(r,10), y: numeric(r,20), block, attrs: new Map() }
  if (r.type === 'LINE') {
    requireCad(numeric(r,31,0) === 0, label + ' 终点 Z 必须为 0。')
    item.endX = numeric(r,11)
    item.endY = numeric(r,21)
  } else {
    item.angle = numeric(r,50,0)%360
    requireCad([41,42,43,70,71].every(code => numeric(r,code,1) === 1) && (role === 'MODULE' || item.angle === 0),
      label + ' 请使用原始比例的单个普通块，仅 MODULE 层可旋转。')
    const allowed = {INFO:['RGV_PROJECT','RGV_LINE'],POINT:['RGV_P','RGV_A','RGV_RFID'],
      MODULE:['RGV_TRACK'], MOUNT:['RGV_STOP','RGV_MOUNT']}[role]
    requireCad(allowed.includes(block), label + ' 此层不支持块 ' + block + '。')
  }
  return item
}

export function readDrawing(text) {
  requireCad(typeof text === 'string' && text.length <= MAX_DXF_BYTES, '请选择不超过 8 MB 的文本 DXF。')
  requireCad(!/^AC10\d\d|^AutoCAD Binary DXF/.test(text) && !text.includes('\0'), '不支持 DWG 或二进制 DXF，请另存为文本 DXF。')
  const items = [], sections = new Set()
  let section = '', eof = false, owner = null
  for (const r of records(text)) {
    requireCad(!eof, 'DXF 结束标记后仍有记录。')
    if (owner && r.type === 'ATTRIB') {
      const tag = field(r,2).toUpperCase()
      requireCad(tag && !owner.attrs.has(tag), owner.label + ' 属性为空或重复 ' + tag)
      owner.attrs.set(tag,field(r,1))
      continue
    }
    if (owner) {
      requireCad(r.type === 'SEQEND', owner.label + ' 属性序列不完整。')
      owner = null
      continue
    }
    if (r.type === 'SECTION') {
      const name = field(r,2)
      requireCad(!section && name && !sections.has(name), 'DXF 分节缺失或重复。')
      section = name
      sections.add(name)
      if (section === 'HEADER') readHeader(r)
    } else if (r.type === 'ENDSEC') {
      requireCad(section, 'DXF 分节错误。')
      section = ''
    } else if (r.type === 'EOF') {
      requireCad(!section, 'DXF 尚未结束当前分节。')
      eof = true
    } else if (section === 'BLOCKS' && (field(r,8).toUpperCase().startsWith('RGV_') ||
        (r.type === 'INSERT' && field(r,2).toUpperCase().startsWith('RGV_')))) {
      throw new Error(where(r) + ' 专用实体不可嵌套在其他图块内。')
    } else if (section === 'ENTITIES') {
      const item = entity(r)
      if (!item) continue
      requireCad(items.length < 1500, '单图最多 1500 个专用实体，请按项目拆分。')
      items.push(item)
      if (r.type === 'INSERT' && numeric(r,66,0) === 1) owner = item
    }
  }
  requireCad(eof && sections.has('HEADER') && sections.has('ENTITIES'), 'DXF 缺少文件头、实体区或结束标记。')
  return items
}
