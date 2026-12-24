import { itemValue } from './signModel.js'

export const LEVELS = {
  normal: { name: '正常', color: '#34d399', rank: 0 },
  warning: { name: '警告', color: '#facc15', rank: 1 },
  fault: { name: '故障', color: '#ff5058', rank: 2 }
}
export const OPERATORS = { eq: '等于', ne: '不等于', gte: '≥', gt: '>', lte: '≤', lt: '<' }
export const POPUPS = { warning: '警告或故障', fault: '仅故障', off: '不自动弹出' }
export function defaultRules(binary) {
  return binary ? { fault: { op: 'eq', value: '1' } }
    : { warning: { op: 'eq', value: '1' }, fault: { op: 'eq', value: '2' } }
}
function compare(raw, rule) {
  if (!rule) return false
  const expected = rule.value.trim()
  if (!expected) return null
  const left = typeof raw === 'boolean' ? Number(raw) : raw
  const right = typeof raw === 'boolean' && /^(true|false)$/i.test(expected) ? Number(expected.toLowerCase() === 'true') : expected
  const numeric = Number.isFinite(Number(left)) && Number.isFinite(Number(right))
  let a = left, b = right
  if (numeric) {
    if (/^-?[0-9]+$/.test(left) && /^-?[0-9]+$/.test(right)) {
      a = BigInt(left)
      b = BigInt(right)
    } else {
      a = Number(Number(left).toPrecision(15))
      b = Number(Number(right).toPrecision(15))
    }
  }
  if (rule.op === 'eq') return a === b
  if (rule.op === 'ne') return a !== b
  if (!numeric) return null
  if (rule.op === 'gte') return a >= b
  if (rule.op === 'gt') return a > b
  if (rule.op === 'lte') return a <= b
  if (rule.op === 'lt') return a < b
  return null
}
export function levelFor(rules, value) {
  if (!rules || !['number', 'string', 'boolean'].includes(typeof value) || String(value).trim() === '' || (typeof value === 'number' && !Number.isFinite(value))) return null
  const fault = compare(value, rules.fault)
  if (fault) return 'fault'
  const warn = compare(value, rules.warning)
  if (warn) return 'warning'
  return fault == null || warn == null ? null : 'normal'
}
export function itemLevel(item, value) {
  if ((item.type === 'number' || item.type === 'bar') && !Number.isFinite(Number(value))) return null
  return levelFor(item.rules, value)
}
export function alarmLevel(items, data, read) {
  let result = null
  for (const item of items) {
    const value = itemValue(item, data, item.plc ? read(item.plc) : null)
    const level = itemLevel(item, value)
    if (level === 'fault') return level
    if (level === 'warning') result = level
  }
  return result
}
export function alarmRank(board, level) {
  if (!board.enabled || board.popup === 'off') return 0
  const rank = LEVELS[level]?.rank || 0
  return rank >= (board.popup === 'fault' ? 2 : 1) ? rank : 0
}
// 手动收起只抑制本次报警。升级仍须弹出，恢复正常后允许再次触发。
export function shouldPopup(board, level, dismissed) {
  const rank = alarmRank(board, level)
  if (!rank) {
    dismissed.delete(board.id)
    return false
  }
  if (rank <= (dismissed.get(board.id) || 0)) return false
  dismissed.delete(board.id)
  return true
}
