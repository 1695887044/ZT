import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createFlipState } from '../src/components/track-models/flipState.js'
import {
  FLIP_ACTION_VIEWS,
  FLIP_STATE_COPY,
  flipActionEnabled,
  nextFlipAction,
  recordFlipFlow,
  flipInMotion,
  flipPrimaryLabel,
  flipSafetyHint,
  flipStatusView,
} from '../src/components/track-models/flipView.js'

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fast = { flipDuration: 0.8, exitDuration: 0.4, returnDuration: 0.8, exitDistance: 3.27 }
const actions = ['START_FLIP', 'RELEASE', 'DRIVE', 'RETURN', 'ATTACH', 'RETURN_FLIP', 'RESET', 'UNKNOWN']

function advance(state, seconds, dt = 0.1) {
  let elapsed = 0
  while (elapsed < seconds - 1e-10) {
    const step = Math.min(dt, seconds - elapsed)
    state.tick(step)
    elapsed += step
  }
  return state.get()
}

function driver(name) {
  return () => {
    const s = createFlipState(fast)
    if (name === 'topReady') return s
    s.dispatch('START_FLIP')
    if (name === 'flipping') { advance(s, 0.4); return s }
    advance(s, fast.flipDuration)
    if (name === 'invertedReady') return s
    s.dispatch('RELEASE')
    if (name === 'invertedFree') return s
    s.dispatch('DRIVE')
    if (name === 'undersideExiting') { advance(s, 0.2); return s }
    advance(s, fast.exitDuration)
    if (name === 'undersideOut') return s
    s.dispatch('RETURN')
    if (name === 'undersideReturning') { advance(s, 0.2); return s }
    advance(s, fast.exitDuration)
    s.dispatch('ATTACH')
    s.dispatch('RETURN_FLIP')
    if (name === 'returning') { advance(s, 0.4); return s }
    throw new Error(`unexpected state ${name}`)
  }
}

test('展示字典：六个动作、八个状态全部是单轨语义，无活动托轨/上下层旧词', () => {
  assert.deepEqual(FLIP_ACTION_VIEWS.map((v) => v.action), ['START_FLIP', 'RELEASE', 'DRIVE', 'RETURN', 'ATTACH', 'RETURN_FLIP'])
  assert.ok(FLIP_ACTION_VIEWS.every((v) => v.label && v.hint && Object.isFrozen(v)))
  assert.deepEqual(Object.keys(FLIP_STATE_COPY), ['topReady', 'flipping', 'invertedReady', 'invertedFree', 'undersideExiting', 'undersideOut', 'undersideReturning', 'returning'])
  assert.ok(Object.values(FLIP_STATE_COPY).every((v) => v.label && v.phaseLabel && v.description && Object.isFrozen(v)))
  assert.deepEqual([...new Set(Object.values(FLIP_STATE_COPY).map((v) => v.phaseLabel))], ['TOP', 'ROLL', 'UNDERSIDE', 'RETURN'])
  const prose = [...FLIP_ACTION_VIEWS.flatMap((v) => [v.label, v.hint]), ...Object.values(FLIP_STATE_COPY).flatMap((v) => Object.values(v))].join('\n')
  assert.match(prose, /一根|同一根/)
  assert.match(prose, /同组.*同步|同步.*同组/)
  assert.doesNotMatch(prose, /工字轨固定|工字轨固定不动/)
  assert.match(prose, /轨顶|工字轨上方/)
  assert.match(prose, /轨底|工字轨下方/)
  for (const word of ['上层', '下层', '上下层', '活动托轨', '托轨', '第二根']) assert.ok(!prose.includes(word), `展示字典不应出现：${word}`)
})

test('按钮可用性与状态机守卫一一对应（全部八个状态 × 八种命令）', () => {
  for (const state of Object.keys(FLIP_STATE_COPY)) {
    const snap = driver(state)().get()
    assert.equal(snap.state, state)
    for (const action of actions) {
      const s = driver(state)()
      const before = s.get()
      const next = s.dispatch(action)
      const accepted = action === 'RESET' || next.commandCount === before.commandCount + 1
      assert.equal(flipActionEnabled(snap, action), accepted, `${state} / ${action}`)
      assert.equal(!!next.warning, !accepted || action === 'UNKNOWN', `${state} / ${action} 警告`)
    }
  }
  assert.equal(flipActionEnabled(null, 'START_FLIP'), false)
  assert.equal(flipActionEnabled({}, 'START_FLIP'), false)
})

test('自动闭环策略：正反方向和两种载荷都只原位翻转并逆序回转，全程夹持', () => {
  for (const direction of [1, -1]) {
    for (const loaded of [true, false]) {
      const s = createFlipState({ ...fast, direction, loaded })
      let history = {}
      const visited = []
      const seenActions = []
      for (let i = 0; i < 80 && (i === 0 || s.get().state !== 'topReady'); i++) {
        const st = s.get()
        assert.equal(st.vehicleZ, 0)
        assert.equal(st.attached, true)
        if (i > 0) visited.push(st.state)
        const action = nextFlipAction(st, history)
        if (!action) { s.tick(0.1); continue }
        assert.equal(flipActionEnabled(st, action), true)
        const before = st
        const next = s.dispatch(action)
        assert.equal(next.warning, null, `${direction}/${loaded} ${st.state} -> ${action}`)
        seenActions.push(action)
        history = recordFlipFlow(history, action, before, next)
      }
      const end = s.get()
      assert.equal(end.state, 'topReady', `方向 ${direction}、${loaded ? '载车' : '空载'} 应回到轨顶原位`)
      assert.deepEqual(seenActions, ['START_FLIP', 'RETURN_FLIP'])
      assert.deepEqual(history, { returned: false, collected: false })
      assert.equal(end.angleDeg, 0)
      assert.equal(end.vehicleZ, 0)
      assert.equal(end.attached, true)
      assert.equal(end.loaded, loaded)
      assert.equal(end.cargoSecured, loaded)
      assert.equal(end.cargoWithVehicle, loaded)
      assert.equal(end.commandCount, 2)
      assert.deepEqual([...new Set(visited)], ['flipping', 'invertedReady', 'returning'])
      assert.ok(!visited.includes('topReady'))
    }
  }
  const s = createFlipState(fast)
  s.dispatch('START_FLIP'); advance(s, fast.flipDuration); s.dispatch('RELEASE')
  const history = { returned: false }
  const before = s.get()
  const rejected = recordFlipFlow(history, 'RETURN', before, s.dispatch('RETURN'))
  assert.equal(rejected, history)
  assert.equal(s.get().commandCount, before.commandCount)
  const rejectedReset = recordFlipFlow(history, 'RESET', s.get(), s.reset())
  assert.equal(rejectedReset, history)
})

test('单步提示与按钮主文案：正反方向、原位回转、运动态与手动解锁等待', () => {
  const s = createFlipState({ ...fast, direction: -1 })
  assert.equal(flipPrimaryLabel(s.get()), '翻转 −180° · 反向')
  assert.equal(flipPrimaryLabel(s.get(), {}), '翻转 −180° · 反向')
  assert.equal(flipPrimaryLabel(createFlipState(fast).get()), '翻转 +180° · 正向')
  s.dispatch('START_FLIP')
  assert.equal(flipPrimaryLabel(s.get()), '动作进行中 · 可暂停观察')
  advance(s, fast.flipDuration)
  assert.equal(flipPrimaryLabel(s.get()), '逆序回转 · 回轨顶侧')
  assert.equal(flipPrimaryLabel(s.get(), { collected: true }), '逆序回转 · 回轨顶侧')
  s.dispatch('RELEASE')
  assert.equal(nextFlipAction(s.get()), null)
  assert.equal(flipPrimaryLabel(s.get(), { returned: true }), '等待停稳')
  s.dispatch('DRIVE')
  assert.equal(flipPrimaryLabel(s.get()), '动作进行中 · 可暂停观察')
  advance(s, fast.exitDuration)
  assert.equal(nextFlipAction(s.get()), null)
  assert.equal(flipPrimaryLabel(s.get()), '等待停稳')
  s.dispatch('RETURN')
  assert.equal(flipPrimaryLabel(s.get()), '动作进行中 · 可暂停观察')
  advance(s, fast.exitDuration)
  s.dispatch('ATTACH')
  assert.equal(flipPrimaryLabel(s.get(), { collected: true }), '逆序回转 · 回轨顶侧')
  s.dispatch('RETURN_FLIP')
  assert.equal(flipPrimaryLabel(s.get()), '动作进行中 · 可暂停观察')
  advance(s, fast.returnDuration)
  assert.equal(flipPrimaryLabel(s.get()), '翻转 −180° · 反向')
  assert.equal(flipPrimaryLabel(null), '')
})

test('每个状态的安全提示都说明固定单轨、车头 +Z、轨顶/轨底关系与允许动作', () => {
  const hints = {}
  for (const state of Object.keys(FLIP_STATE_COPY)) {
    const snap = driver(state)().get()
    const hint = flipSafetyHint(snap)
    hints[state] = hint
    assert.ok(hint.length > 20)
    assert.match(hint, /工字轨/)
    if (!['topReady', 'flipping', 'returning'].includes(state)) assert.match(hint, /倒挂/)
    for (const word of ['上层', '下层', '上下层', '活动托轨', '托轨', '第二根']) assert.ok(!hint.includes(word), `${state} 提示不应出现 ${word}`)
  }
  assert.match(hints.topReady, /默认等待.*同组.*轨顶入口就绪.*轨底侧路径隔离/)
  assert.match(hints.flipping, /同组.*Z 轴.*同步.*不调头、不镜像.*轨顶入口与轨底出口均关闭/)
  assert.match(hints.returning, /小车与车货带着工字轨.*同步.*车头方向不变/)
  assert.match(hints.invertedReady, /上翼缘下表面.*夹持锁定.*放车解锁.*逆序回转/)
  assert.match(hints.invertedFree, /−Z 送出.*收车锁定.*车头仍朝 \+Z/)
  assert.match(hints.undersideExiting, /−Z.*轮对.*反向行驶/)
  assert.match(hints.undersideOut, /同一根工字轨下方.*轨底回座.*停稳后才可/)
  assert.match(hints.undersideReturning, /\+Z.*尚未重新夹持.*停稳前禁止/)
  assert.match(hints.returning, /沿相反角度.*绕纵向 Z 轴同步.*车头方向不变.*禁止中途反转/)
  assert.equal(flipSafetyHint(null), '')
})

test('状态读数：初始、翻转中、倒挂锁定、轨底行驶与远端、回座与逆序回转', () => {
  const s = createFlipState(fast)
  let v = flipStatusView(s.get())
  assert.equal(v.label, '轨顶就绪'); assert.equal(v.phaseLabel, 'TOP'); assert.equal(v.tone, 'ready')
  assert.equal(v.motion, false); assert.equal(v.angleText, '+0.0°'); assert.equal(v.positionText, '0.0 mm')
  assert.equal(v.progressText, '0%'); assert.equal(v.progressPercent, 0)
  assert.equal(v.lockText, '夹持锁定'); assert.equal(v.topText, '轨顶入口 · 可入料'); assert.equal(v.undersideText, '轨底侧 · 待命')
  assert.equal(v.undersideOccupied, false); assert.equal(v.state, 'topReady'); assert.ok(Object.isFrozen(v))
  s.dispatch('START_FLIP'); advance(s, fast.flipDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '翻转中'); assert.equal(v.phaseLabel, 'ROLL'); assert.equal(v.tone, 'moving'); assert.equal(v.motion, true)
  assert.equal(v.angleText, '+90.0°'); assert.equal(v.progressText, '50%'); assert.equal(v.topText, '轨顶入口 · 隔离'); assert.equal(v.undersideText, '轨底侧 · 隔离')
  advance(s, fast.flipDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '轨底到位'); assert.equal(v.phaseLabel, 'UNDERSIDE'); assert.equal(v.tone, 'inverted'); assert.equal(v.motion, false)
  assert.equal(v.angleText, '+180.0°'); assert.equal(v.progressText, '100%'); assert.equal(v.lockText, '夹持锁定'); assert.equal(v.undersideText, '轨底侧 · 座口锁定'); assert.equal(v.undersideOccupied, true)
  s.dispatch('RELEASE')
  v = flipStatusView(s.get())
  assert.equal(v.label, '轨底解锁'); assert.equal(v.lockText, '轨底行驶解锁'); assert.equal(v.undersideText, '轨底侧 · 待命/可送出'); assert.equal(v.topText, '轨顶入口 · 隔离')
  s.dispatch('DRIVE'); advance(s, fast.exitDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '轨底送出中'); assert.equal(v.tone, 'moving'); assert.equal(v.motion, true)
  assert.ok(Math.abs(v.positionMm + fast.exitDistance * 90) < 1e-8); assert.match(v.positionText, /^-[0-9.]+ mm$/); assert.equal(v.progressText, '50%')
  assert.equal(v.undersideText, '轨底侧 · 占用/行驶'); assert.equal(v.topText, '轨顶入口 · 隔离')
  advance(s, fast.exitDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '轨底远端停稳'); assert.equal(v.tone, 'parked'); assert.equal(v.motion, false)
  assert.equal(v.progressText, '100%'); assert.equal(v.positionText, `${(-fast.exitDistance * 180).toFixed(1)} mm`); assert.equal(v.undersideOccupied, true)
  s.dispatch('RETURN'); advance(s, fast.exitDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '轨底回座中'); assert.equal(v.tone, 'moving'); assert.equal(v.progressText, '50%'); assert.equal(v.undersideText, '轨底侧 · 占用/行驶')
  advance(s, fast.exitDuration / 2); s.dispatch('ATTACH')
  assert.equal(flipStatusView(s.get()).undersideText, '轨底侧 · 座口锁定')
  s.dispatch('RETURN_FLIP'); advance(s, fast.returnDuration / 2)
  v = flipStatusView(s.get())
  assert.equal(v.label, '逆序回转中'); assert.equal(v.phaseLabel, 'RETURN'); assert.equal(v.tone, 'moving'); assert.equal(v.motion, true)
  assert.equal(v.angleText, '+90.0°'); assert.equal(v.progressText, '50%'); assert.equal(v.undersideText, '轨底侧 · 隔离')
  const reverse = flipStatusView(driver('flipping')().get())
  assert.equal(reverse.angleText, '+90.0°')
  const neg = createFlipState({ ...fast, direction: -1 })
  neg.dispatch('START_FLIP'); advance(neg, fast.flipDuration / 2)
  assert.equal(flipStatusView(neg.get()).angleText, '−90.0°')
  assert.equal(flipStatusView(null), null)
})

test('独立演示文案源码不再残留上层/下层、活动托轨或第二根回流轨等误导', () => {
  const files = [
    'src/components/track-models/flipState.js',
    'src/components/track-models/flipTrack.js',
    'src/components/track-models/flipView.js',
    'src/views/FlipTrackView.vue',
    'flip-track.html',
    'src/flipTrackPreview.js',
  ]
  for (const file of files) {
    const text = readFileSync(resolve(webRoot, file), 'utf8')
    for (const word of ['上层', '下层', '上下层', '活动托轨', '第二根回流轨', '托轨', '切轨', 'RETURN_CRADLE', 'cradleQuaternion', 'upperReady', 'lowerReady', 'lowerRail', 'upperRail', 'activeRail']) {
      assert.ok(!text.includes(word), `${file} 不应再出现：${word}`)
    }
  }
})
