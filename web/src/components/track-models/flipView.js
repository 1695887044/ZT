/**
 * 单根固定工字轨翻转演示页的纯展示规则（不操作 DOM、不驱动 Three.js）。
 * 状态机仍是 flipState.js 的唯一真相源；这里只把快照映射为操作提示与合法下一步。
 */
export const FLIP_ACTION_VIEWS = Object.freeze([
  Object.freeze({ action: 'START_FLIP', label: '翻转 180°', hint: '工字轨与小车（含车货）同组绕工字轨纵向中心轴同步旋转 180°，从轨顶侧转到轨底侧' }),
  Object.freeze({ action: 'RELEASE', label: '放车解锁', hint: '倒挂到位后解除演示夹持，准备沿同一根工字轨的底面侧行驶' }),
  Object.freeze({ action: 'DRIVE', label: '轨底送出', hint: '倒挂小车沿同一根工字轨下方朝 −Z 送出，车头仍朝 +Z' }),
  Object.freeze({ action: 'RETURN', label: '轨底回座', hint: '倒挂小车沿工字轨下方朝 +Z 返回翻转座口' }),
  Object.freeze({ action: 'ATTACH', label: '收车锁定', hint: '回到座口后重新夹持锁定，等待沿原路径逆序回转' }),
  Object.freeze({ action: 'RETURN_FLIP', label: '逆序回转', hint: '已夹持的倒挂小车沿相反角度绕纵向 Z 轴回转，回到轨顶侧' }),
])

export const FLIP_STATE_COPY = Object.freeze({
  topReady: Object.freeze({ label: '轨顶就绪', phaseLabel: 'TOP', description: '小车在工字轨上方，等待显式触发翻转。' }),
  flipping: Object.freeze({ label: '翻转中', phaseLabel: 'ROLL', description: '工字轨与小车（含车货）同组绕工字轨纵向中心轴（Z 轴）同步做 180° 圆周翻转。' }),
  invertedReady: Object.freeze({ label: '轨底到位', phaseLabel: 'UNDERSIDE', description: '小车倒挂于同一根工字轨下方，仍保持夹持锁定。' }),
  invertedFree: Object.freeze({ label: '轨底解锁', phaseLabel: 'UNDERSIDE', description: '倒挂小车停在轨底座口，可沿 −Z 送出，或收车锁定后逆序回转。' }),
  undersideExiting: Object.freeze({ label: '轨底送出中', phaseLabel: 'UNDERSIDE', description: '倒挂小车沿同一根工字轨下方朝 −Z 行驶，车头仍朝 +Z。' }),
  undersideOut: Object.freeze({ label: '轨底远端停稳', phaseLabel: 'UNDERSIDE', description: '倒挂小车已离开翻转区，可沿同一根工字轨下方回座。' }),
  undersideReturning: Object.freeze({ label: '轨底回座中', phaseLabel: 'UNDERSIDE', description: '倒挂小车沿工字轨下方朝 +Z 返回翻转座口。' }),
  returning: Object.freeze({ label: '逆序回转中', phaseLabel: 'RETURN', description: '已夹持的小车与车货带着工字轨同步沿相反角度绕 Z 轴回转，回到轨顶侧。' }),
})

/** 与 flipState 的守卫一一对应；RESET 始终允许。 */
export function flipActionEnabled(snapshot, action) {
  if (!snapshot) return false
  const { state, vehicleZ } = snapshot
  switch (action) {
    case 'START_FLIP': return state === 'topReady' && vehicleZ === 0
    case 'RELEASE': return state === 'invertedReady' && vehicleZ === 0
    case 'DRIVE': return state === 'invertedFree' && vehicleZ === 0
    case 'RETURN': return state === 'undersideOut'
    case 'ATTACH': return state === 'invertedFree' && vehicleZ === 0
    case 'RETURN_FLIP': return state === 'invertedReady' && vehicleZ === 0 && snapshot.attached
    case 'RESET': return true
    default: return false
  }
}

/**
 * 演示自动推进/单步推进的策略：先完成轨底送出、回座、收车，再逆序带回轨顶。
 * history 只记录本轮人工/自动交接进度，不参与状态机守卫：
 *   returned=true  已回座，下一步应“收车锁定”而不是再次送出；
 *   collected=true 已收车锁定，下一步应逆序回转而不是再次“放车解锁”。
 */
export function nextFlipAction(snapshot, history = {}) {
  if (!snapshot) return null
  if (snapshot.config?.flipOnly) {
    if (snapshot.state === 'topReady') return 'START_FLIP'
    if (snapshot.state === 'invertedReady') return 'RETURN_FLIP'
    return null
  }
  const { returned = false, collected = false } = history
  switch (snapshot.state) {
    case 'topReady': return 'START_FLIP'
    case 'invertedReady': return 'RETURN_FLIP'
    default: return null
  }
}

/** 仅在一次动作被状态机接受后推进演示交接历史；拒绝命令返回同一 history。 */
export function recordFlipFlow(history, action, before, next) {
  if (!history || !before || !next || next.commandCount === before.commandCount) return history
  switch (action) {
    case 'START_FLIP':
    case 'RELEASE':
    case 'RETURN_FLIP':
      return { returned: false, collected: false }
    case 'DRIVE':
    case 'RETURN':
    case 'ATTACH':
      return history
    default:
      return history
  }
}

export function flipInMotion(snapshot) {
  return !!snapshot && ['flipping', 'undersideExiting', 'undersideReturning', 'returning'].includes(snapshot.state)
}

export function flipPrimaryLabel(snapshot, history = {}) {
  if (!snapshot) return ''
  const action = nextFlipAction(snapshot, history)
  if (!action) return flipInMotion(snapshot) ? '动作进行中 · 可暂停观察' : '等待停稳'
  switch (action) {
    case 'START_FLIP': return `翻转 ${snapshot.direction > 0 ? '+180° · 正向' : '−180° · 反向'}`
    case 'RETURN_FLIP': return '逆序回转 · 回轨顶侧'
    default: return '推进'
  }
}

export function flipSafetyHint(snapshot) {
  if (!snapshot) return ''
  switch (snapshot.state) {
    case 'topReady': return '默认等待，不自动翻转。小车在工字轨上方、车头朝 +Z；工字轨与小车同组，轨顶入口就绪，轨底侧路径隔离。'
    case 'flipping': return '翻转中：工字轨与小车（含车货）同组绕工字轨纵向中心轴（Z 轴）同步圆周运动，不调头、不镜像；轨顶入口与轨底出口均关闭。'
    case 'invertedReady': return '轨底到位：小车倒挂于同一根工字轨下方，车轮贴住上翼缘下表面，仍保持夹持锁定。可“放车解锁”后沿轨底侧送出，或直接“逆序回转”带回轨顶侧。'
    case 'invertedFree': return '倒挂小车已解锁并停在轨底座口：可沿工字轨下方朝 −Z 送出，或“收车锁定”后逆序回转；车头仍朝 +Z，轨顶入口保持隔离。'
    case 'undersideExiting': return '轨底送出中：倒挂小车沿同一根工字轨下方朝 −Z 直线行驶，轮对随行驶滚动；车头仍朝 +Z，这是反向行驶，轨顶入口保持隔离。'
    case 'undersideOut': return '轨底远端停稳：倒挂整车仍在同一根工字轨下方，车轮贴合上翼缘下表面。先“轨底回座”，停稳后才可“收车锁定”并逆序回转。'
    case 'undersideReturning': return '轨底回座中：倒挂小车沿工字轨下方朝 +Z 返回座口，尚未重新夹持；停稳前禁止收车或回转。'
    case 'returning': return '逆序回转中：已夹持的小车与车货带着工字轨沿相反角度绕纵向 Z 轴同步滚回轨顶侧，车头方向不变；禁止中途反转。'
    default: return ''
  }
}

/** 快照 → 界面读数。行程百分比只用于进度显示，不参与状态判定。 */
export function flipStatusView(snapshot) {
  if (!snapshot) return null
  const copy = FLIP_STATE_COPY[snapshot.state] || { label: snapshot.state, phaseLabel: '—', description: '' }
  const motion = flipInMotion(snapshot)
  let progress = 0
  if (snapshot.state === 'undersideExiting' || snapshot.state === 'undersideReturning') {
    progress = snapshot.config.exitDistance > 0 ? Math.abs(snapshot.vehicleZ) / snapshot.config.exitDistance : 0
  } else if (snapshot.state === 'flipping' || snapshot.state === 'returning') {
    progress = snapshot.progress
  } else if (snapshot.state !== 'topReady') {
    progress = 1
  }
  const progressPercent = Math.max(0, Math.min(100, progress * 100))
  const topText = snapshot.topEntryEnabled && snapshot.vehicleZ === 0 ? '轨顶入口 · 可入料' : '轨顶入口 · 隔离'
  const undersideText = snapshot.undersideReturnPath
    ? '轨底侧 · 占用/行驶'
    : snapshot.state === 'invertedReady'
      ? '轨底侧 · 座口锁定'
      : snapshot.state === 'invertedFree'
        ? '轨底侧 · 待命/可送出'
        : ['flipping', 'returning'].includes(snapshot.state)
          ? '轨底侧 · 隔离'
          : '轨底侧 · 待命'
  return Object.freeze({
    ...copy,
    state: snapshot.state,
    motion,
    tone: snapshot.state === 'topReady' ? 'ready' : motion ? 'moving' : snapshot.state === 'undersideOut' ? 'parked' : 'inverted',
    angleDeg: snapshot.angleDeg,
    angleText: `${snapshot.angleDeg >= 0 ? '+' : '−'}${Math.abs(snapshot.angleDeg).toFixed(1)}°`,
    positionMm: snapshot.vehicleZ * 180,
    positionText: `${snapshot.vehicleZ > 0 ? '+' : ''}${(snapshot.vehicleZ * 180).toFixed(1)} mm`,
    progressPercent,
    progressText: `${Math.round(progressPercent)}%`,
    lockText: snapshot.attached ? '夹持锁定' : '轨底行驶解锁',
    topText,
    undersideText,
    undersideOccupied: snapshot.undersideOccupied,
  })
}
