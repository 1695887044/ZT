// 模板仅声明可绑定的控件。以控件 ID 关联本牌的变量，重排图层不改变绑定。
export function bindingOf(board, item) {
  return board?.bindings?.find(b => b.id === item.id)
}
export function setBinding(board, id, spec) {
  const rows = (board.bindings || []).filter(b => b.id !== id)
  if (spec) rows.push({ ...spec, id })
  if (rows.length) board.bindings = rows
  else delete board.bindings
}
// 单独选点和按同名变量换设备必须使用相同的目标点表格式。
export function pointFormat(point, bit) {
  if (bit != null) return { unit: '', decimals: 0 }
  if (!point) return {}
  const places = n => {
    const [mantissa, exponent = 0] = String(n ?? 0).toLowerCase().split('e')
    return (mantissa.split('.')[1]?.length || 0) - Number(exponent)
  }
  const decimals = Math.min(6, Math.max(places(point.scale), places(point.offset), /float|double|single/i.test(point.type) ? 2 : 0))
  return { unit: (point.unit || '').slice(0, 20), decimals }
}
export function assignPoint(doc, board, item, plc) {
  // 首次将仿真控件改成变量槽时，其他已挂牌的设备继续使用原来的仿真字段。
  if (!item.slot) {
    for (const other of doc.boards) {
      if (other.templateId === board.templateId && other.id !== board.id && !bindingOf(other, item)) {
        setBinding(other, item.id, { source: item.source })
      }
    }
    item.slot = true
  }
  const format = item.type === 'number' ? { unit: item.unit === '%' ? '' : item.unit, decimals: item.decimals } : {}
  setBinding(board, item.id, { plc, ...format })
}
export function resolveLayout(template, board) {
  const bindings = new Map(board?.bindings?.map(b => [b.id, b]))
  return { ...template, items: template.items.map(item => {
    const b = bindings.get(item.id)
    if (b) return { ...item, ...b }
    if (item.slot) return { ...item, plc: { deviceId: '', variable: '' } }
    return item
  }) }
}
// 同名套用只在用户选定设备后发生，找不到同名点或位时整次拒绝，避免半张牌串用数据。
export function rebindDevice(template, from, to, device) {
  const slots = new Map(template.items.filter(i => i.slot).map(i => [i.id, i]))
  const points = new Map((device.variables || []).map(p => [p.name, p]))
  const copied = []
  for (const b of from.bindings || []) {
    if (!b.plc || !slots.has(b.id)) continue
    const { variable, bit } = b.plc
    const p = points.get(variable)
    if (!p || (bit != null && !Object.hasOwn(p.bits || {}, bit))) throw Error('目标设备缺少「' + variable + '」' + (bit == null ? '' : '位 ' + bit))
    const format = slots.get(b.id).type === 'number' ? pointFormat(p, bit) : {}
    copied.push({ id: b.id, plc: { ...b.plc, deviceId: device.id }, ...format })
  }
  if (!copied.length) throw Error('来源牌尚未绑定变量')
  for (const b of copied) setBinding(to, b.id, b)
  return copied.length
}
