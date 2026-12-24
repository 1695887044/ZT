// 编辑器暂存文本。只有预览或保存时才生成与服务端契约一致的点表。
export function editPoint(point = {}) {
  const { bits, ...fields } = point
  return {
    name: '', address: '', type: 'UInt16', unit: '', scale: 1, offset: 0, mergeAdjacentRead: true,
    ...fields, bitText: Object.entries(bits || {}).map(([i, name]) => i + '=' + name).join('\n')
  }
}

export function editSource(source, protocols) {
  const protocol = protocols.find(p => p.id.toLowerCase() === source.protocol.toLowerCase())
  const options = { ...source.options }
  for (const field of protocol?.editor?.fields || []) {
    const key = Object.keys(options).find(k => k.toLowerCase() === field.key.toLowerCase())
    if (key && key !== field.key) {
      options[field.key] = options[key]
      delete options[key]
    }
    if (field.choices && key) {
      const choice = Object.keys(field.choices).find(k => k.toLowerCase() === String(options[field.key]).toLowerCase())
      if (choice) options[field.key] = choice
    }
  }
  return { ...source, protocol: protocol?.id || source.protocol, options,
    optionText: protocol?.editor ? undefined : JSON.stringify(options, null, 2),
    variables: source.variables.map(editPoint) }
}

export function newSource(protocol, sources, example = false) {
  let n = 1
  while (sources.some(s => s.id.toLowerCase() === 'plc' + n)) n++
  const editor = protocol.editor
  const options = Object.fromEntries((editor?.fields || []).map(f => [f.key, f.defaultValue]))
  if (example) Object.assign(options, editor.exampleOptions)
  return editSource({ id: 'plc' + n, name: (example ? '合并示例 ' : '设备 ') + n,
    protocol: protocol.id, enabled: !example, intervalMs: 500, options,
    variables: example ? editor.example : [] }, [protocol])
}

function toNumber(value, field) {
  if (value === null || String(value).trim() === '' || !Number.isFinite(Number(value))) throw Error(field + '应为有效数字')
  return Number(value)
}

export function packSource(source) {
  const { optionText, variables, ...data } = source
  if (optionText !== undefined) {
    try { data.options = JSON.parse(optionText) } catch { throw Error('请检查通讯参数 JSON 格式') }
  }
  data.intervalMs = toNumber(data.intervalMs, '采样周期')
  data.variables = variables.map(({ bitText, ...point }, i) => {
    const label = '第 ' + (i + 1) + ' 行 ' + point.name + ' '
    point.scale = toNumber(point.scale, label + '倍率')
    point.offset = toNumber(point.offset, label + '偏移')
    const bits = {}
    for (const line of bitText.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      const match = /^(\d+)\s*=\s*(.+)$/.exec(line)
      if (!match || Number(match[1]) > 63 || Number(match[1]) in bits) throw Error(label + '位定义需逐行填写「位号=名称」，位号为 0～63 且不能重复')
      bits[Number(match[1])] = match[2]
    }
    if (Object.keys(bits).length) point.bits = bits
    return point
  })
  return data
}

// Excel 复制的制表符优先，保留 00001 这类地址的前导零。
export function pastePoints(text, existing) {
  const names = new Set(existing.map(v => v.name.toLowerCase()))
  const lines = text.split(/\r?\n/).filter(line => line.trim())
  if (!lines.length) throw Error('请先粘贴变量')
  return lines.map((line, i) => {
    const fields = line.split(line.includes('\t') ? '\t' : /[,，]/).map(s => s.trim())
    const [name, address, type, unit = '', scale, offset] = fields
    const label = '粘贴的第 ' + (i + 1) + ' 行'
    if (!name || !address || !type || fields.length > 6) throw Error(label + '需要名称、地址、类型，最多 6 列')
    if (names.has(name.toLowerCase())) throw Error(label + '变量名重复（' + name + '）')
    names.add(name.toLowerCase())
    return editPoint({ name, address, type, unit, scale: toNumber(scale || 1, label + '倍率'), offset: toNumber(offset || 0, label + '偏移') })
  })
}
