import { computed, onBeforeUnmount, onMounted, reactive, watch } from 'vue'
import { request } from '../api.js'

export function emptyCar() {
  return { id: 0, carId: 0, title: '等待连接', address: '未识别 R_UI 小车', online: false, index: 1,
    read: { mode: 1, speed: '', start: '', end: '' }, rows: [], state: '等待读取',
    single: { start: '', target: '' }, groups: [{ start: '', end: '', target: '' }],
    selected: 0, flags: [false, false, false], log: [], writeState: '' }
}

export function trafficState(car, error) {
  if (error) return '通信异常'
  if (!car.id) return '等待识别'
  if (!car.online) return '已断开'
  if (car.conflict) return car.conflict
  if (!car.fresh) return car.pending ? '心跳过期，未确认' : '心跳过期'
  if (car.pending) return car.pending === 'hold' ? '停车待确认' : '解除待确认'
  if (!car.commandStop) return '未交管'
  return car.speed === 0 && !car.running ? '已交管 · 速度为零' : '已交管 · 仍在运动'
}

export function applyEvent(car, event) {
  if (event.kind === 'read') {
    car.rows = []
    car.state = '已请求读卡，等待回报'
  } else if (event.kind === 'stopRead') car.state = '已请求停读，需核实'
  else if (event.kind === 'readReport') {
    car.rows.push({ ...event.payload, time: event.time, seq: event.seq, raw: event.raw })
    car.state = car.readRequested ? '收到读卡回报' : '收到回报，核实读卡状态'
  } else if (['write', 'batch', 'writeReport'].includes(event.kind)) {
    car.log.unshift(event)
    car.writeState = event.kind === 'writeReport' ? '收到回报 · 待核实' : '写入请求 · 待回报'
  }
}

export const targetOf = car => ({ connectionId: car.id, carId: car.carId, revision: car.revision })

// 绑定组件创建时的任务令牌。跨项目重建页面，旧请求不会改用新任务的令牌。
export function useRfidLive(run, selection) {
  const state = reactive({ cars: [], port: null, listening: false, silent: [], others: 0, error: '',
    message: '', warning: '', failed: false, sending: false, tracking: false, stops: [] })
  const headers = { 'X-Rgv-Run': run }
  const fallback = reactive(emptyCar())
  const current = computed(() => state.cars.find(c => c.id === selection.value) || fallback)
  let cursor = 0, pollTimer, beatTimer, disposed = false, polling = false, again = false, ticket = 0
  const followUps = new Set()
  function apply(data) {
    state.port = data.port
    state.listening = data.listening
    state.error = ''
    state.silent = data.links.filter(l => !l.carId && l.canProbe)
    state.others = data.links.filter(l => !l.carId && !l.canProbe).length
    const online = new Set()
    for (const link of data.links) {
      if (!link.carId) continue
      online.add(link.connectionId)
      let car = state.cars.find(c => c.id === link.connectionId)
      if (!car) {
        state.cars.push({ ...emptyCar(), id: link.connectionId, title: 'RGV-' + String(link.carId).padStart(2, '0') })
        car = state.cars.at(-1)
      }
      Object.assign(car, link, { online: true })
      if (link.readRequested && link.lastRead) Object.assign(car.read, link.lastRead)
      if (!selection.value) selection.value = car.id
    }
    for (const car of state.cars) if (!online.has(car.id)) car.online = car.fresh = false
    if (data.truncated) state.warning = '较早的回报已超出后台缓存，当前记录可能不完整。'
    for (const event of data.events) {
      const car = state.cars.find(c => c.id === event.connectionId)
      if (car) applyEvent(car, event)
    }
    cursor = data.cursor
  }
  async function poll() {
    if (disposed) return
    if (polling) { again = true; return }
    clearTimeout(pollTimer)
    polling = true
    try {
      const data = await request('/api/rfid?after=' + cursor, { headers, signal: AbortSignal.timeout(2200) })
      if (!disposed) apply(data)
    } catch (e) { state.error = '采集通信异常，车辆状态未知。' + e.message }
    finally {
      polling = false
      if (!disposed) pollTimer = setTimeout(poll, again ? 0 : 500)
      again = false
    }
  }
  async function heartbeat(target) {
    if (disposed || !target.carId) return
    try { await post({ ...target, action: 'heartbeat' }) }
    catch (e) { state.error = '查询心跳失败。' + e.message; state.tracking = false }
    poll()
  }
  function post(body, emergency = false) {
    return request(emergency ? '/api/rfid/stop' : '/api/rfid', { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(3500) })
  }
  // 查询一次 02 后的状态。仅对已成功发出交管请求的原连接执行，无重发和广播探测。
  function confirmTraffic(result) {
    const timer = setTimeout(() => {
      followUps.delete(timer)
      const car = state.cars.find(c => c.id === result.connectionId && c.online && !c.conflict)
      if (car) heartbeat(targetOf(car))
    }, 350)
    followUps.add(timer)
  }
  async function send(commands) {
    const action = commands[0]?.action
    const emergency = ['hold', 'holdAll', 'stopRead'].includes(action)
    if (!action || disposed || (!emergency && state.sending)) return
    if (!emergency) state.sending = true
    const id = ++ticket
    state.message = '正在发送…'
    state.failed = false
    const results = (await Promise.all(commands.map(async body => {
      try { return (await post(body, emergency)).results }
      catch (e) { return [{ carId: body.carId, message: e.message, accepted: false }] }
    }))).flat()
    if (disposed) return
    const errors = results.filter(r => !r.accepted)
    if (['hold', 'holdAll', 'release'].includes(action)) results.filter(r => r.accepted).forEach(confirmTraffic)
    if (ticket === id) {
      if (action === 'holdAll') state.stops = results.filter(r => r.connectionId)
      const label = { hold: '停车', holdAll: '全部停车', release: '解除', read: '读卡', stopRead: '停读',
        write: '写卡', batch: '批量写卡', heartbeat: '心跳查询' }[action]
      state.failed = !!errors.length
      state.message = (action === 'finishWrite' ? (errors.length ? '人工核实未保存' : results[0].message) :
        label + '已发送 ' + (results.length - errors.length) + '/' + results.length + ' 台' + (errors.length ? '' : '，请核对反馈')) +
        errors.map(r => ' · ' + (r.carId ? '车号 ' + r.carId + ' ' : '') + r.message).join('')
    }
    if (!emergency) state.sending = false
    poll()
  }
  watch(selection, () => { state.tracking = false; state.message = '' })
  watch(() => state.tracking, enabled => {
    clearInterval(beatTimer)
    if (!enabled) return
    const tick = () => {
      if (!current.value.online || current.value.conflict) { state.tracking = false; return }
      heartbeat(targetOf(current.value))
    }
    tick()
    beatTimer = setInterval(tick, 1500)
  })
  onMounted(poll)
  onBeforeUnmount(() => {
    disposed = true
    clearTimeout(pollTimer)
    clearInterval(beatTimer)
    followUps.forEach(clearTimeout)
  })
  return { state, current, send }
}
