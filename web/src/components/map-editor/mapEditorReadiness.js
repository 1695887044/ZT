// 2D 编辑图与静态预览 / 运行演示之间的纯状态推导。
// 不读取 DOM、不修改地图，便于回归测试与界面共享同一份提示。

export const DEMO_MODES = Object.freeze(['edit', 'preview', 'run'])

/**
 * @param {{moduleCount?: number, assembled?: {length?: number, steps?: Array<{instanceId?: string}>}|null, freePortCount?: number, routedCount?: number}} input
 */
export function describeMapReadiness({ moduleCount = 0, assembled = null, freePortCount = 0, routedCount = 0 } = {}) {
  const count = Math.max(0, Number(moduleCount) || 0)
  const free = Math.max(0, Number(freePortCount) || 0)
  const length = assembled && Number.isFinite(assembled.length) ? Math.round(assembled.length) : null
  const hasRoute = length !== null
  const routed = hasRoute ? Math.min(count, Math.max(0, Number(routedCount) || 0)) : 0
  const base = { moduleCount: count, freePortCount: free, routeLength: length, routedCount: routed }

  if (!count) {
    return {
      ...base,
      state: 'empty',
      tone: 'neutral',
      chip: '空图',
      canRunCurrent: false,
      fullyClosed: false,
      title: '当前编辑图为空',
      previewDetail: '请返回「编辑地图」放置首件轨道；3D 预览不会启动小车。',
      runEntryMessage: '当前编辑图为空，无法按当前图行车；已切换到内置双车闭环。'
    }
  }
  if (!hasRoute) {
    return {
      ...base,
      state: 'unrunnable',
      tone: 'warn',
      chip: '未形成闭环',
      canRunCurrent: false,
      fullyClosed: false,
      title: '当前编辑图尚未形成可运行闭环',
      previewDetail: '仅可静态查看，不启动行车。请返回编辑补齐缺口；仍可运行内置双车演示。',
      runEntryMessage: '当前编辑图尚未形成可运行闭环，无法按当前图行车；已切换到内置双车闭环。'
    }
  }
  if (free > 0) {
    return {
      ...base,
      state: 'partial',
      tone: 'warn',
      chip: `局部环可运行 · 仍有 ${free} 个空闲口`,
      canRunCurrent: true,
      fullyClosed: false,
      title: `局部环可运行 · ${length} mm`,
      previewDetail: `未全闭合（仍有 ${free} 个空闲端口）；静态预览不启动行车，切到运行仅行驶当前已连通的局部环（途经 ${routed}/${count} 件），其余轨道不参与行车。`,
      runEntryMessage: `当前编辑图仍有 ${free} 个空闲端口（未全闭合）；仅运行已连通的局部环 ${length} mm（途经 ${routed}/${count} 件），其余轨道不参与行车。`
    }
  }
  if (routed < count) {
    return {
      ...base,
      state: 'partial-coverage',
      tone: 'warn',
      chip: `端口已全配对 · 局部环 ${length} mm`,
      canRunCurrent: true,
      fullyClosed: false,
      title: `端口已全部配对 · 路线覆盖 ${routed}/${count} 件`,
      previewDetail: `当前路线只取其中一条已连通的局部环（${length} mm）；静态预览不启动行车，切到运行仅行驶该局部环，其余支路 / 外圈不参与行车。`,
      runEntryMessage: `全图端口虽已配对，但当前路线仅覆盖 ${routed}/${count} 件；运行仅使用已连通的局部环 ${length} mm，其余支路 / 外圈不参与行车。`
    }
  }
  return {
    ...base,
    state: 'closed',
    tone: 'ok',
    chip: `已完整闭合 · ${length} mm`,
    canRunCurrent: true,
    fullyClosed: true,
    title: `已完整闭合 · ${length} mm（${count} 件）`,
    previewDetail: '端口已全部配对；静态预览不启动行车，切到「运行演示」将直接使用当前拼装闭环（单车）。',
    runEntryMessage: ''
  }
}

export function decideRunEntry(readiness) {
  if (readiness?.canRunCurrent) {
    return {
      runSource: 'custom',
      notice: readiness.tone === 'ok' || !readiness.runEntryMessage
        ? null
        : { tone: 'warn', text: readiness.runEntryMessage }
    }
  }
  return {
    runSource: 'builtin',
    notice: {
      tone: 'warn',
      text: readiness?.state === 'empty'
        ? '当前编辑图为空，无法按当前图行车；运行演示已切换到内置双车闭环。'
        : '当前编辑图尚未形成可运行闭环，无法按当前图行车；运行演示已切换到内置双车闭环。'
    }
  }
}
