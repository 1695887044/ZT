// R_UI V2.0 原型。只生成界面核对的字节和样例，不访问采集会话。
export const groupLimit = 39 // RFIDinfo.btn_selectSend_Click 要求 list.Count < 40
export const readLimit = 256 // 连续编号示例的显示上限，不代表车辆容量
export const hex = (n, width = 8) => n.toString(16).toUpperCase().padStart(width, '0')
const uid = value => /^[0-9a-f]{8}$/i.test(value)
const numberOf = value => Number.parseInt(value, 16)

export function makeDemo(id) {
  const base = id === 1 ? 0x1f000c12 : 0x1f000e21
  const point = offset => hex(base + offset)
  const read = { mode: 1, start: point(0), end: point(7), speed: 300 }
  return {
    id, title: 'RGV-0' + id, address: '192.168.125.' + (210 + id), read,
    rows: sampleCards(read, new Date().setHours(14, 32, 8, 0)), state: '示例数据',
    single: { start: point(0), target: point(256) },
    groups: [{ start: point(0), end: point(3), target: point(259) },
      { start: point(4), end: point(7), target: point(263) }],
    flags: [true, true, false], selected: 0, log: [], index: 1
  }
}

export function readError(read) {
  if (!Number.isInteger(read.speed) || read.speed < -32768 || read.speed > 32767) return '速度应为 −32768 到 32767 的整数。'
  if (read.mode === 0) return ''
  if (!uid(read.start) || !uid(read.end)) return '起止 UID 都需要 8 位十六进制字符。'
  return ''
}

// 只演示等差卡号。按所填起止值构造请求，反向时仅反转示例的展示顺序。
export function sampleCards(read, time) {
  if (!read.mode || readError(read)) return []
  const start = numberOf(read.start), end = numberOf(read.end)
  const step = Math.sign(end - start)
  const count = Math.abs(end - start) + 1
  const distances = [7, 482, 361, 545, 426, 592, 373, 508]
  return Array.from({ length: Math.min(count, readLimit) }, (_, i) => {
    const position = read.mode === 2 ? count - i - 1 : i
    return { rfid: hex(start + position * step), mark: position % 8 + 1,
      dist: distances[i % distances.length], count: i + 1, time: time + i * 1000 }
  })
}

export function writeError(plan, batch) {
  if (!plan.length || plan.length > groupLimit) return 'A0 每次支持 1 至 39 组。'
  for (const [i, item] of plan.entries()) {
    const prefix = batch ? '第 ' + (i + 1) + ' 组，' : ''
    if (!uid(item.start) || !uid(item.target) || (batch && !uid(item.end))) return prefix + '请填写 8 位十六进制 UID。'
    if (numberOf(item.start) === numberOf(item.target)) return prefix + '新旧起始 UID 相同，请修改。'
    for (const other of plan.slice(0, i)) {
      if (numberOf(other.target) === numberOf(item.target)) return prefix + '目标起始 UID 重复。'
      if (numberOf(other.start) === numberOf(item.start) && numberOf(other.end) === numberOf(item.end)) return prefix + '查找范围重复。'
    }
  }
  return ''
}

const word = n => [(n >>> 8) & 255, n & 255]
const bytes = n => [...word(n >>> 16), ...word(n)]
export function checksum(data) {
  let crc = 0xffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ ((crc & 1) ? 0xa001 : 0)
  }
  return word(crc)
}

function requestPreview(id, index, command, payload) {
  const frame = [0xa5, numberOf(command), ...word(payload.length + 4), ...word(index), ...word(id), ...payload]
  frame.push(...checksum(frame))
  return { size: frame.length, hex: frame.map(b => hex(b, 2)).join(' ') }
}

// TOOL 逐车调用 TrafficControl，使用固定序号 0，不占用读写卡序号。
export function trafficPreview(id, hold) {
  return requestPreview(id, 0, '02', [hold ? 1 : 0])
}

export function previewFrame(car, command, stop = false) {
  const { read, single, groups, flags } = car
  const error = command === '09' ? readError({ ...read, mode: stop ? 0 : read.mode })
    : writeError(command === '0A' ? [single] : groups, command === 'A0')
  if (error) return { error }
  let payload
  if (command === '09') {
    const mode = stop ? 0 : read.mode
    payload = [mode, ...word(read.speed), ...bytes(mode ? numberOf(read.start) : 0), ...bytes(mode ? numberOf(read.end) : 0)]
  } else if (command === '0A') {
    payload = [...bytes(numberOf(single.start)), 0, ...bytes(numberOf(single.target)), 0, 0, 0, 0, 0, 0]
  } else {
    const mode = flags.reduce((n, enabled, i) => n | (Number(enabled) << i), 0)
    payload = [mode, groups.length, 0, 0]
    for (const { start, end, target } of groups) payload.push(...bytes(numberOf(start)), ...bytes(numberOf(end)), ...bytes(numberOf(target)))
  }
  return requestPreview(car.carId ?? car.id, car.index, command, payload)
}

export function exportRoadInfo(rows) {
  return rows.map(({ rfid, mark, dist }) => ({ rfid, mark, dist, Dist_1F: 0, list: [], newRfid: null, rowColor: 0, selectCnt: 0 }))
}
