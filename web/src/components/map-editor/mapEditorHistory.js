/**
 * 2D 地图编辑器的纯函数撤销/重做栈。
 * 快照保存地图文档（模块和信息牌），也兼容旧实例数组。预览、悬停、拖线等不入栈。
 * 每次入栈/出栈都深拷贝，调用方或浏览器外部事件无法回写已经保存的历史快照。
 */
export const MAP_HISTORY_LIMIT = 80

export function cloneMapSnapshot(snapshot) {
  return JSON.parse(JSON.stringify(snapshot ?? []))
}

function normalizedLimit(limit) {
  const n = Math.floor(Number(limit))
  return Number.isFinite(n) && n > 0 ? n : MAP_HISTORY_LIMIT
}

export function createMapHistory(limit = MAP_HISTORY_LIMIT) {
  return { past: [], future: [], limit: normalizedLimit(limit) }
}

/** 提交一次新编辑：把提交前的地图放入 past，并清空 redo 分支。 */
export function pushMapHistory(history, currentSnapshot, label = '编辑地图') {
  const limit = normalizedLimit(history?.limit)
  const past = [
    ...(Array.isArray(history?.past) ? history.past : []),
    { snapshot: cloneMapSnapshot(currentSnapshot), label: String(label || '编辑地图') }
  ].slice(-limit)
  return { past, future: [], limit }
}

export function undoMapHistory(history, currentSnapshot) {
  const limit = normalizedLimit(history?.limit)
  const past = Array.isArray(history?.past) ? history.past : []
  const future = Array.isArray(history?.future) ? history.future : []
  if (!past.length) {
    return { changed: false, snapshot: cloneMapSnapshot(currentSnapshot), label: '', history: { past, future, limit } }
  }
  const entry = past[past.length - 1]
  const nextPast = past.slice(0, -1)
  const nextFuture = [
    { snapshot: cloneMapSnapshot(currentSnapshot), label: entry.label },
    ...future
  ].slice(0, limit)
  return {
    changed: true,
    snapshot: cloneMapSnapshot(entry.snapshot),
    label: entry.label,
    history: { past: nextPast, future: nextFuture, limit }
  }
}

export function redoMapHistory(history, currentSnapshot) {
  const limit = normalizedLimit(history?.limit)
  const past = Array.isArray(history?.past) ? history.past : []
  const future = Array.isArray(history?.future) ? history.future : []
  if (!future.length) {
    return { changed: false, snapshot: cloneMapSnapshot(currentSnapshot), label: '', history: { past, future, limit } }
  }
  const entry = future[0]
  const nextPast = [
    ...past,
    { snapshot: cloneMapSnapshot(currentSnapshot), label: entry.label }
  ].slice(-limit)
  return {
    changed: true,
    snapshot: cloneMapSnapshot(entry.snapshot),
    label: entry.label,
    history: { past: nextPast, future: future.slice(1), limit }
  }
}
