// 按收到的相邻样本补帧。没有下一点时只走到最后一次反馈，不按速度外推。
export function sampleMotion(state, now) {
  if (!state.duration) return state.to
  const t = Math.max(0, (now - state.start) / state.duration)
  if (t >= 1) return state.to
  return state.from + state.delta * t
}

export function pushMotion(state, value, now, { enabled, limit, length = 0, transfers = [] }) {
  const interval = now - state.start
  const from = sampleMotion(state, now)
  let delta = value - from
  if (length) delta -= Math.round(delta / length) * length
  // 交接点两侧可能不在同一根轨道上。跨过交接点或进出停车点时直接对齐实测值。
  const crosses = transfers.some(({ routePositionMm: stop }) => {
    let d = stop - from
    if (length) d -= Math.round(d / length) * length
    return d >= Math.min(0, delta) - 0.5 && d <= Math.max(0, delta) + 0.5
  })
  const smooth = enabled && interval >= 16 && interval <= 450 &&
    Math.abs(delta) > 0 && Math.abs(delta) <= limit && !crosses
  state.start = now
  state.from = from
  state.to = value
  state.delta = delta
  state.duration = smooth ? Math.min(interval, 250) : 0
  return !smooth
}
