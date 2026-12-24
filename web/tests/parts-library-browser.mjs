/**
 * 真实 Edge + 真实 Vite 应用页（/#/parts）的「部件库」交互与 3D 证据。
 * 离线数据桩只回显空状态；不启动/触碰 RGV 后端、真实设备或共享调度。
 * 用法：node tests/parts-library-browser.mjs
 * 证据目录：docs/code-changes/assets/2026-12-22-parts-library/
 */
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'
import { PART_CATEGORIES, PARTS_CATALOG } from '../src/parts-library/catalog.js'
import { twin } from '../src/twin/workspace.js'
import { partChoices } from '../src/parts-library/partChoices.js'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const evidenceDir = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', process.env.RGV_EVIDENCE_DIR || '2026-12-22-parts-library')
const edgePath = [process.env.RGV_EDGE_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean).find(existsSync)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const checks = [], consoleEntries = [], exceptions = [], screenshots = [], models = {}, layouts = {}, actions = {}
let exitCode = 1, vite, browser, socket, profileDir, stub, stubSockets = []
const report = { status: 'failed', generatedAt: new Date().toISOString(), browser: edgePath, checks, consoleEntries, exceptions, screenshots, models, layouts, actions }

const MODEL_IDS = PARTS_CATALOG.map((part) => part.id)
const cards = partChoices()
const countParts = category => partChoices(category).length
const STATIC_IDS = PARTS_CATALOG.filter((part) => part.badge === 'static').map((part) => part.id)

function check(name, passed, detail = '') { checks.push({ name, passed: !!passed, detail: String(detail).slice(0, 1500) }); return !!passed }
function freePort() { return new Promise((ok, fail) => { const s = createNetServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) }) }
let seq = 0
const pending = new Map(), listeners = new Map()
function send(method, params = {}, timeoutMs = 45000) {
  return new Promise((ok, fail) => { const id = ++seq, timer = setTimeout(() => { pending.delete(id); fail(new Error(`CDP timeout ${method}`)) }, timeoutMs); pending.set(id, { ok, fail, timer }); socket.send(JSON.stringify({ id, method, params })) })
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`)
  return r.result.value
}
async function waitFor(fn, ms, label) {
  const start = Date.now(); let last
  while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v } catch (e) { last = e } await wait(70) }
  throw new Error(`waitFor ${label}: ${last?.message || 'timeout'}`)
}
const info = () => evaluate('window.__partsLibraryApp?.info() || null')
const sample = () => evaluate('window.__partsLibraryApp?.sample() || null')
const flip = async () => (await info())?.flip || null
const ui = () => evaluate(`(() => {
  const page = document.querySelector('.parts-page'); if (!page) return null;
  const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1) }; };
  const style = (sel) => { const el = document.querySelector(sel); if (!el) return null; const s = getComputedStyle(el); return { color: s.color, bg: s.backgroundColor, display: s.display, overflowX: s.overflowX }; };
  const text = (sel) => document.querySelector(sel)?.innerText?.trim() ?? null;
  const list = document.querySelector('.parts-list'); const body = document.querySelector('.parts-body');
  return {
    hash: location.hash, activeNav: document.querySelector('button.nav-btn.active')?.innerText?.trim() || null,
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    title: text('.parts-title'), sub: text('.parts-sub'), tally: text('.parts-tally'), hint: text('.parts-hint'),
    tabs: [...document.querySelectorAll('.parts-tab')].map((b) => ({ id: b.dataset.category, label: b.innerText.trim(), pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('active') })),
    cards: [...document.querySelectorAll('.part-card')].map((b) => ({ id: b.dataset.partId, name: b.querySelector('.part-name')?.innerText?.trim(), tagline: b.querySelector('.part-tagline')?.innerText?.trim(), meta: b.querySelector('.part-meta')?.innerText?.trim(), badge: b.querySelector('.part-badge')?.innerText?.trim(), selected: b.classList.contains('selected'), pressed: b.getAttribute('aria-pressed'), rect: (() => { const r = b.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) } })() })),
    actions: [...document.querySelectorAll('.parts-actions .parts-btn[data-action]')].map((b) => ({ id: b.dataset.action, label: b.innerText.trim(), disabled: b.disabled, pressed: b.getAttribute('aria-pressed') })),
    stageName: text('.parts-stage-name'), stageBadge: text('.stage-badge'), stageHint: text('.parts-stage-hint'),
    infoTitle: text('.parts-info-title'), infoSub: text('.parts-info-sub'), desc: text('.parts-desc'), statusText: text('.parts-status'), statusDetail: text('.parts-status-detail'), warning: text('.parts-warning'),
    specs: [...document.querySelectorAll('.parts-specs li')].map((li) => li.innerText.trim()),
    error: text('.parts-error'),
    rootText: page.innerText,
    canvasCount: page.querySelectorAll('canvas').length, totalCanvas: document.querySelectorAll('canvas').length,
    rects: { body: rect('.parts-body'), list: rect('.parts-list'), main: rect('.parts-main'), stage: rect('.parts-stage'), canvas: rect('.parts-canvas'), controls: rect('.parts-controls'), info: rect('.parts-info'), toolbar: rect('.parts-toolbar'), head: rect('.parts-head') },
    styles: { body: style('.parts-body'), list: style('.parts-list'), info: style('.parts-info'), desc: style('.parts-desc'), title: style('.parts-info-title'), status: style('.parts-status'), pageBg: getComputedStyle(document.body).backgroundColor },
    listScrollW: list?.scrollWidth ?? null, listClientW: list?.clientWidth ?? null,
    scrollWidth: document.documentElement.scrollWidth, innerWidth, scrollHeight: document.documentElement.scrollHeight, innerHeight, scrollX, scrollY
  };
})()`)
function parseColor(s) { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map((v) => parseFloat(v)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
function luminance(c) { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
function contrast(a, b) { const ca = parseColor(a), cb = parseColor(b); if (!ca || !cb) return 0; const la = luminance(ca), lb = luminance(cb); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) }
async function click(selector, index = 0) {
  const r = await evaluate(`(() => { const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, text: el.innerText?.trim(), hit: !!hit && (hit === el || el.contains(hit)), disabled: !!el.disabled }; })()`)
  if (!r || r.w < 1 || r.h < 1) throw new Error(`click target invisible: ${selector}[${index}]`)
  if (!r.hit) throw new Error(`click target obscured: ${selector}[${index}] ${JSON.stringify(r)}`)
  await wait(90)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 })
  await wait(110)
  return r
}
async function top() { await evaluate('window.scrollTo(0, 0)'); await wait(160) }
async function shot(name) {
  await wait(220)
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  const path = join(evidenceDir, name)
  await writeFile(path, Buffer.from(data, 'base64')); screenshots.push(name)
  const s = await evaluate(`(() => { const c = document.querySelector('.parts-page canvas'); const g = c?.getContext('webgl2') || c?.getContext('webgl'); const r = c?.getBoundingClientRect(); return { w: c?.width || 0, h: c?.height || 0, gl: !!g, attached: !!c?.isConnected, cssW: r?.width || 0, cssH: r?.height || 0 }; })()`)
  check(`截图 ${name} 含真实 WebGL 画布（已挂载、非零尺寸）`, s.w > 400 && s.h > 200 && s.gl && s.attached && s.cssW > 200 && s.cssH > 200, JSON.stringify(s))
  return s
}
function nonBlank(label, s) {
  return check(`${label}：画布像素非空白（方差与前景占比）`, !!s && s.width > 400 && s.height > 200 && s.stddev > 2 && s.nonBackgroundRatio >= 0.012 && Number.isFinite(s.mean), JSON.stringify(s))
}
const rgb = (s) => s.replace(/\s+/g, ' ')

async function selectModel(id) {
  let before = await info()
  if (before && before.selectedId === id) {
    await wait(260)
    const s = await sample(); const u = await ui()
    return { before, after: await info(), s, u, r: null, same: true }
  }
  const family = cards.find(card => card.variants?.some(v => v.partId === id))
  const variant = family?.variants.find(v => v.partId === id)
  if (family && !family.variants.some(v => v.partId === before.selectedId) && id !== family.id) {
    await selectModel(family.id)
    before = await info()
  }
  const r = await click(family?.variants.some(v => v.partId === before.selectedId)
    ? '[data-part-variant="'+variant.key+'"]' : '.part-card[data-part-id="'+id+'"]')
  const after = await waitFor(async () => { const i = await info(); return i && i.selectedId === id && i.instanceId !== before.instanceId && i.frames > before.frames && i.built === before.built + 1 ? i : null }, 20000, `rebuild ${id}`)
  await wait(260)
  const s = await sample()
  const u = await ui()
  return { before, after, s, u, r }
}

try {
  if (!edgePath) throw new Error('未找到 Edge，可设置 RGV_EDGE_PATH')
  await mkdir(evidenceDir, { recursive: true })
  // 离线回显桩：只提供壳层启动所需最小响应，不代理到真实服务。
  stub = createHttpServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    const body = path === '/api/status' ? { version: 'parts-offline-stub', tcp: { listening: false, runtimePort: null }, uptimeSeconds: 42 }
      : path === '/api/devices/bindings' ? []
        : path === '/api/connections' ? []
          : path === '/api/assistant/state' ? { sessions: [], maxSessions: 4 }
            : path === '/api/protocols' ? { profiles: [] } : {}
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body))
  })
  stub.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key']; if (!key) return sock.destroy()
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    stubSockets.push(sock); sock.on('error', () => {}); sock.on('close', () => { stubSockets = stubSockets.filter((s) => s !== sock) })
  })
  await new Promise((ok) => stub.listen(0, '127.0.0.1', ok))
  const stubPort = stub.address().port, stubOrigin = `http://127.0.0.1:${stubPort}`
  const port = await freePort()
  vite = await createViteServer({ root: webRoot, logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true, proxy: { '/api': { target: stubOrigin, changeOrigin: false }, '/ws': { target: `ws://127.0.0.1:${stubPort}`, ws: true } }, watch: { ignored: ['**/.build-tmp/**', '**/.build-tmp*/**', '**/node_modules/**'] } } })
  await vite.listen()
  report.url = `http://127.0.0.1:${port}/#/parts`; report.stub = 'offline-echo-only'
  const cdpPort = await freePort()
  profileDir = await mkdtemp(join(tmpdir(), 'parts-library-edge-'))
  browser = spawn(edgePath, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--hide-scrollbars', '--window-size=1600,1000', '--force-device-scale-factor=1', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  browser.stderr.on('data', () => {})
  const version = await waitFor(async () => (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json(), 20000, 'CDP discovery')
  const page = await waitFor(async () => (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json().then((a) => a.find((t) => t.type === 'page')), 20000, 'page target')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, fail) => { socket.addEventListener('open', ok, { once: true }); socket.addEventListener('error', fail, { once: true }) })
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data))
    if (msg.id) { const p = pending.get(msg.id); if (!p) return; pending.delete(msg.id); clearTimeout(p.timer); msg.error ? p.fail(new Error(msg.error.message)) : p.ok(msg.result); return }
    if (msg.method === 'Runtime.consoleAPICalled') consoleEntries.push({ type: msg.params.type, text: msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ') })
    if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text)
    if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) consoleEntries.push({ type: `log:${msg.params.entry.level}`, text: msg.params.entry.text, url: msg.params.entry.url })
    for (const fn of listeners.get(msg.method) || []) fn(msg.params)
  })
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
  async function setViewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await wait(700)
  }
  await setViewport(1600, 1000)
  const loaded = new Promise((ok) => { if (!listeners.has('Page.loadEventFired')) listeners.set('Page.loadEventFired', []); listeners.get('Page.loadEventFired').push(ok) })
  await send('Page.navigate', { url: report.url }); await loaded
  try {
    await waitFor(async () => { const p = await info(), u = await ui(); return p && u && p.frames >= 1 && p.selectedId === 'rgv-dual' && p.canvasAttached }, 20000, 'parts library boot')
  } catch (bootErr) {
    report.bootDiag = await evaluate(`(() => ({ href: location.href, title: document.title, hasProbe: typeof window.__partsLibraryApp, probe: window.__partsLibraryApp?.info?.() || null, hasPartsPage: !!document.querySelector('.parts-page'), errorText: document.querySelector('.parts-error')?.innerText || null, activeNav: document.querySelector('button.nav-btn.active')?.innerText || null, canvases: document.querySelectorAll('canvas').length }))()`).catch((e) => ({ evalError: String(e) }))
    throw bootErr
  }
  report.browserVersion = version.Browser; report.userAgent = version['User-Agent']

  // ===== 1600×1000 桌面：壳层、导航、目录、筛选 =====
  let u = await ui()
  check('实际应用壳层以 #/parts 打开部件库：hash、激活导航、页面标题', u.hash === '#/parts' && (u.activeNav || '').includes('部件库') && u.title === '部件库', JSON.stringify({ hash: u.hash, nav: u.activeNav, title: u.title }))
  check('顶部副标题说明纯前端模型演示、不连接设备', /纯前端模型演示/.test(u.sub || '') && /不连接设备|不连接真实设备/.test(u.sub || '') && /复用既有工厂/.test(u.sub || ''), u.sub)
  const navOrder = await evaluate(`[...document.querySelectorAll('#nav-twin button.nav-btn')].map(b => b.getAttribute('aria-label'))`)
  report.navOrder = navOrder
  check('工程区导航按工作区登记顺序显示，部件库位于仿真演示之前', navOrder.join('|') === twin.groups.flatMap(g => g.pages.map(p => p.label)).join('|') && navOrder.indexOf('部件库') < navOrder.indexOf('3D 演示'), navOrder.join(' | '))
  check('类别筛选包含安装附件，名称与计数均对应目录', u.tabs.length === PART_CATEGORIES.length && PART_CATEGORIES.every((cat, index) => u.tabs[index].id === cat.id && u.tabs[index].label.includes(cat.label) && u.tabs[index].label.includes(String(countParts(cat.id)))), JSON.stringify(u.tabs))
  check('同类符号合并为一张卡片，每卡含名称/徽标/特征/类别', u.cards.length === cards.length && u.cards.every((c) => c.name && c.tagline && c.meta && ['静态', '可动作', '单轨翻转'].includes(c.badge)) && cards.every(({ id }) => u.cards.some((c) => c.id === id)), JSON.stringify(u.cards.map((c) => [c.id, c.name, c.badge])))
  const flipCard = u.cards.find((card) => card.id === 'track-flip')
  const oldFlipTerms = ['上层', '下层', '上下层', '活动托轨', '第二根', '双轨', '托轨'].filter((word) => [flipCard?.name, flipCard?.tagline, flipCard?.meta].some((s) => s?.includes(word)))
  check('翻转轨卡片只用单轨口径，其他切轨允许双轨', flipCard?.badge === '单轨翻转' && /绕轨纵向轴原位翻转/.test(flipCard.tagline) && !oldFlipTerms.length, JSON.stringify({ flipCard, old: oldFlipTerms }))
  {
    const r = u.rects
    const desktopOk = r.list.right <= r.main.x + 1 && Math.abs(r.list.y - r.main.y) < 2 && r.stage.w >= 700 && r.stage.h >= 420 && u.scrollWidth <= u.innerWidth + 1 && u.canvasCount === 1
    layouts['1600x1000'] = { rects: r, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth, ok: desktopOk }
    check('1600×1000：左侧列表 + 右侧舞台并排、无横向溢出、舞台与画布有稳定高度', desktopOk, JSON.stringify({ list: r.list, main: r.main, stage: r.stage, canvas: r.canvas, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth }))
  }
  let s = await sample(); nonBlank('初始 rgv-dual 画布', s)
  await shot('01-1600x1000-rgv-dual.png')

  // 类别筛选（真实点击）
  await click('.parts-tab[data-category="payload"]'); await wait(350)
  u = await ui()
  check('点击「载荷」筛选：只剩 3 张载荷卡片，当前选中自动落到第一张载荷', u.cards.length === 3 && u.cards.every((c) => c.id.startsWith('payload-')) && u.tabs.find((t) => t.id === 'payload').pressed === 'true' && (await info()).selectedId === 'payload-pallet', JSON.stringify({ cards: u.cards.map((c) => c.id), selected: (await info()).selectedId }))
  await click('.parts-tab[data-category="vehicle"]'); await wait(350)
  u = await ui()
  check('点击「小车」筛选显示五款车，含侧挂式 RGV', u.cards.map((c) => c.id).join(',') === 'rgv-dual,rgv-single-head,rgv-pin-rack,rgv-suspended,rgv-side-mounted' && (await info()).selectedId === 'rgv-dual', JSON.stringify(u.cards.map((c) => c.id)))
  {
    const car = await selectModel('rgv-side-mounted')
    nonBlank('侧挂式 RGV 整车', car.s)
    await click('[data-action="side-run"]')
    await waitFor(async () => (await info()).moving, 5000, '侧挂车往复')
    for (const id of ['side-mount', 'side-tool']) {
      await click('[data-action="' + id + '"]')
      const close = await info()
      check(id + ' 聚焦后停稳', !close.moving && close.cameraDistance < car.after.cameraDistance)
      nonBlank(id, await sample())
    }
    await click('[data-action="reset-view"]')
    check('侧挂车恢复整车取景', Math.abs((await info()).cameraDistance - car.after.cameraDistance) < 0.001)
  }
  {
    const gear = await selectModel('rgv-pin-rack')
    nonBlank('齿轮版单车头整车', gear.s)
    await click('[data-action="drive-view"]')
    await click('[data-action="drive-run"]')
    await waitFor(async () => (await info()).moving, 5000, '开始齿轮往复')
    await wait(400)
    await click('[data-action="drive-run"]')
    const detail = await info()
    check('啮合近景可往复和暂停', !detail.moving && detail.cameraDistance < gear.after.cameraDistance && /剖视/.test(detail.status.text) && detail.status.detail !== gear.after.status.detail, detail.status.detail)
    await click('[data-action="drive-view"]')
    check('从啮合近景恢复完整车身', /整车/.test((await info()).status.text))
  }
  {
    const car = await selectModel('rgv-suspended')
    nonBlank('天车单件预览', car.s)
    const action = (id) => click('[data-action="' + id + '"]')
    const stopped = () => waitFor(async () => { const i = await info(); return !i.moving && i }, 20000, '天车到位')
    await action('raise')
    await waitFor(async () => (await info()).moving, 5000, '天车开始收带')
    await action('pause')
    const paused = await info()
    await wait(300)
    check('天车升降暂停后保持高度', !paused.moving && /已暂停/.test(paused.status.text) && paused.status.detail === (await info()).status.detail, paused.status.detail)
    await action('pause')
    const up = await stopped()
    check('天车收起安装板', up.disabledActions.includes('raise') && /已收起/.test(up.status.text), up.status.detail)
    await action('lower')
    const down = await stopped()
    check('天车下放到位且没有重建模型', down.disabledActions.includes('lower') && /已下放到位/.test(down.status.text) && down.instanceId === car.after.instanceId, down.status.detail)
  }
  await click('.parts-tab[data-category="track"]'); await wait(350)
  u = await ui()
  check('点击「轨道」筛选可查看全部轨道，含翻转轨和伺服三向切轨', u.cards.length === countParts('track') && u.cards.every((c) => c.id.startsWith('track-')) && ['track-flip', 'track-servo-three-way'].every(id => u.cards.some(c => c.id === id)), JSON.stringify(u.cards.map((c) => c.id)))
  {
    const entry = await selectModel('track-servo-three-way')
    const id = entry.after.instanceId
    const act = key => click('[data-action="' + key + '"]')
    const stopped = () => waitFor(async () => { const i = await info(); return !i.moving && i }, 25000, '三向切轨到位')
    nonBlank('三向切轨中位画布', entry.s)
    check('三向切轨默认中位', entry.after.status.text === '直行到位' && entry.after.disabledActions.includes('to-center'), entry.after.status.detail)
    await top(); await shot('servo-center.png')
    await act('to-left')
    const left = await stopped()
    check('左弧轨到位', left.status.text === '左转到位' && left.status.detail.includes('-90°'), left.status.detail)
    await top(); await shot('servo-left.png')
    await act('to-right')
    const center = await waitFor(async () => { const i = await info(); return i.moving && i.status.text === '直行到位' && i }, 15000, '跨侧先回中')
    const right = await stopped()
    check('由左到右先回中再到右位', center.status.detail.includes(' 0°') && right.status.text === '右转到位' && right.status.detail.includes('+90°'), right.status.detail)
    await top(); await shot('servo-right.png')
    await act('to-center'); await stopped()
    await act('cycle')
    const stops = []
    const end = await waitFor(async () => {
      const i = await info()
      if (i.status.text.endsWith('到位') && stops.at(-1) !== i.status.text) stops.push(i.status.text)
      return !i.moving && i
    }, 45000, '三向切轨完整一轮')
    check('一轮动作顺序正确，复用同一模型', stops.join('/') === '左转到位/直行到位/右转到位/直行到位' && end.instanceId === id, JSON.stringify({ stops, id, end }))
  }
  await click('.parts-tab[data-category="attachment"]'); await wait(350)
  u = await ui()
  check('点击「安装附件」筛选：RFID、二维码、Mark、传感器四个单件模型', u.cards.length === 4 && u.cards.every((c) => c.id.startsWith('attachment-')) && (await info()).selectedId === 'attachment-rfid', JSON.stringify(u.cards.map((c) => c.id)))
  await click('.parts-tab[data-category="all"]'); await wait(350)
  u = await ui()
  check('点回「全部」：恢复完整模型目录', u.cards.length === cards.length, u.cards.length)
  actions.filters = Object.fromEntries(PART_CATEGORIES.map(({ id }) => [id, countParts(id)]))

  // ===== 逐个真实点击全部模型卡片 =====
  for (const id of MODEL_IDS) {
    const before = await info()
    let r
    try { r = await selectModel(id) } catch (e) { check(`模型 ${id}：真实点击后重建成功`, false, e.message); continue }
    const { after, s: sm, u: um } = r
    const rec = { name: um.stageName, badge: um.stageBadge, statusText: um.statusText, statusDetail: um.statusDetail, sample: sm, frames: after.frames, actions: um.actions.map((a) => `${a.id}:${a.label}${a.disabled ? '[disabled]' : ''}`), specs: um.specs, info: { built: after.built, disposedInstances: after.disposedInstances, moving: after.moving } }
    models[id] = rec
    const rebuilt = after.selectedId === id && after.built === before.built + 1 && after.disposedInstances === before.disposedInstances + 1 && after.frames > before.frames && after.error === '' && um.error === null && um.stageName === um.infoTitle && um.canvasCount === 1 && um.canvasCount === u.canvasCount
    check(`模型 ${id}（${um.stageName}）：真实点击重建，旧实例已 dispose，单画布、无报错、状态文案非空`, rebuilt && !!um.statusText && !!um.desc && um.specs.length >= 2, JSON.stringify({ built: after.built, disposed: after.disposedInstances, stageName: um.stageName, badge: um.stageBadge, statusText: um.statusText, error: after.error || um.error }))
    nonBlank(`${id}（${um.stageName}）`, sm)
    const isStatic = STATIC_IDS.includes(id)
    if (isStatic) {
      check(`静态模型 ${id}：仅允许查看操作，不自动运动，徽标为「静态」`, um.stageBadge === '静态' && um.actions.every((a) => a.id === 'reset-view' || a.id === 'auto-rotate' || (id.startsWith('attachment-') && a.id === 'view-mount') || (id === 'track-pin-rack' && ['rack-install','rack-support','rack-upper','rack-lower'].includes(a.id))) && after.moving === false, JSON.stringify(um.actions.map((a) => a.id)))
      const f0 = after.frames; await wait(320); const f1 = (await info()).frames
      check(`静态模型 ${id}：空闲时不重绘（无自动动画）`, f1 === f0, `${f0} → ${f1}`)
    }
    if (id === 'track-flip') { check('翻转轨徽标为「单轨翻转」，初始状态「工字轨上方 · 待命」', um.stageBadge === '单轨翻转' && /工字轨上方/.test(um.statusText) && after.flip?.state === 'topReady' && after.flip?.railFixed === true && after.flip?.direction === 1, JSON.stringify({ badge: um.stageBadge, statusText: um.statusText, flip: after.flip })) }
  }
  check('全部模型构建成功且逐个释放旧实例（disposed = built − 1）', Object.keys(models).length === MODEL_IDS.length && (() => { const i = models[Object.keys(models).at(-1)]?.info; return i && i.disposedInstances === i.built - 1 })(), JSON.stringify(models['track-flip']?.info))

  // ===== 动作演示（真实点击按钮） =====
  const act = async (selector) => { const r = await click(selector); return r }

  // 1) 三轴动作开关
  {
    await selectModel('payload-three-axis')
    let i = await info()
    const before = i.status.detail
    check('三轴：初始静止，按钮「三轴动作」可用', i.moving === false && /三轴静止/.test(i.status.text) && i.actionIds.includes('demo-toggle') && !i.disabledActions.includes('demo-toggle'), JSON.stringify(i.status))
    await act('.parts-actions [data-action="demo-toggle"]')
    await waitFor(async () => { const x = await info(); return x.moving && x.actionIds.includes('demo-toggle') && /三轴往复演示中/.test(x.status.text) ? x : null }, 5000, 'three_axis demo on')
    await wait(500)
    i = await info(); const moved = i.status.detail !== before
    const sm = await sample()
    check('三轴：点「三轴动作」后进入往复演示，三轴位置读数变化，画布仍非空白', moved && i.moving === true && /三轴往复演示中/.test(i.status.text) && sm.stddev > 2 && sm.nonBackgroundRatio >= 0.012, JSON.stringify({ before, after: i.status.detail, sample: sm }))
    await shot('03-1600x1000-three-axis-demo.png')
    await act('.parts-actions [data-action="demo-toggle"]')
    await waitFor(async () => { const x = await info(); return !x.moving && /三轴静止/.test(x.status.text) ? x : null }, 5000, 'three_axis demo off')
    actions.threeAxis = { before, during: i.status.detail, stopped: (await info()).status.text }
    check('三轴：再次点击停止动作，按钮回到「三轴动作」', true, actions.threeAxis.stopped)
  }

  // 2) 顶升 + 双皮带
  {
    await selectModel('payload-lift-dual-belt')
    let i = await info()
    check('顶升双皮带：初始下降位、皮带停止，按钮含 顶升/下降、正转、反转、停止', /下降位/.test(i.status.detail) && /皮带：停止/.test(i.status.detail) && ['lift-toggle', 'belt-forward', 'belt-reverse', 'belt-stop'].every((x) => i.actionIds.includes(x)) && i.disabledActions.includes('belt-stop') && !i.disabledActions.includes('belt-forward') && !i.disabledActions.includes('belt-reverse'), JSON.stringify({ status: i.status.detail, disabled: i.disabledActions }))
    await act('.parts-actions [data-action="lift-toggle"]')
    await waitFor(async () => { const x = await info(); return !x.moving && /顶升位/.test(x.status.detail) ? x : null }, 7000, 'lift up')
    actions.liftBelt = { up: (await info()).status.detail }
    await act('.parts-actions [data-action="belt-forward"]')
    await waitFor(async () => { const x = await info(); return x.moving && /皮带：正转/.test(x.status.detail) ? x : null }, 4000, 'belt forward')
    await wait(350); actions.liftBelt.forward = (await info()).status.detail
    await act('.parts-actions [data-action="belt-reverse"]')
    await waitFor(async () => { const x = await info(); return x.moving && /皮带：反转/.test(x.status.detail) ? x : null }, 4000, 'belt reverse')
    await wait(250); actions.liftBelt.reverse = (await info()).status.detail
    await act('.parts-actions [data-action="belt-stop"]')
    await waitFor(async () => { const x = await info(); return !x.moving && /皮带：停止/.test(x.status.detail) ? x : null }, 4000, 'belt stop')
    await act('.parts-actions [data-action="lift-toggle"]')
    await waitFor(async () => { const x = await info(); return !x.moving && /下降位/.test(x.status.detail) ? x : null }, 7000, 'lift down')
    actions.liftBelt.down = (await info()).status.detail
    check('顶升双皮带：顶升到位→皮带正转→反转→停止→下降到位，状态与 moving 同步', /顶升位/.test(actions.liftBelt.up) && /正转/.test(actions.liftBelt.forward) && /反转/.test(actions.liftBelt.reverse) && /下降位/.test(actions.liftBelt.down), JSON.stringify(actions.liftBelt))
  }

  // 3) 旋转切轨 A/B ×2、平移、90° 旋转、端头切轨
  const switchTracks = [
    // 初始均停在 A/0/1 位；必须点击目标 B/90/2 动作，旧版此处反点了已禁用的起点按钮，
    // 导致浏览器脚本在 rotation-left 首次动作处无条件超时，而单元测试未覆盖真实 disabled DOM 点击。
    { id: 'track-rotation-left', from: 'to-b', to: 'to-a', a: 'A 口', b: 'B 口' },
    { id: 'track-rotation-right', from: 'to-b', to: 'to-a', a: 'A 口', b: 'B 口' },
    { id: 'track-translation', from: 'to-b', to: 'to-a', a: 'A 车位', b: 'B 车位' },
    { id: 'track-dual-transfer', from: 'to-b', to: 'to-a', a: '1 号位', b: '2 号位' },
    { id: 'track-rot90', from: 'to-90', to: 'to-0', a: '0°', b: '90°' },
    { id: 'track-end-transfer', from: 'to-b', to: 'to-a', a: '1 号位', b: '2 号位' }
  ]
  for (const t of switchTracks) {
    await selectModel(t.id)
    let i = await info()
    const initial = i.status.text
    // `from` is the first target action (move A→B); `to` is the return action.
    // Initial state disables the already-selected A action (`to`), not the first target.
    const ok0 = i.status.text.includes(t.a) && i.moving === false && i.disabledActions.includes(t.to) && !i.disabledActions.includes(t.from)
    await act(`.parts-actions [data-action="${t.from}"]`)
    await waitFor(async () => { const x = await info(); return x.moving === true ? x : null }, 3000, `${t.id} moving`).catch(() => {})
    const mid = await waitFor(async () => { const x = await info(); return x.moving === false && (x.status.text.includes(t.b) || x.status.detail.includes(t.b)) && x.disabledActions.includes(t.from) && !x.disabledActions.includes(t.to) ? x : null }, 6000, `${t.id} to B`)
    const smB = await sample()
    await act(`.parts-actions [data-action="${t.to}"]`)
    const back = await waitFor(async () => { const x = await info(); return x.moving === false && (x.status.text.includes(t.a) || x.status.detail.includes(t.a)) && x.disabledActions.includes(t.to) && !x.disabledActions.includes(t.from) ? x : null }, 6000, `${t.id} back to A`)
    actions[t.id] = { initial, mid: mid.status.detail, back: back.status.detail }
    check(`${t.id}：初始 ${t.a}，点「${t.from}」平滑切到 ${t.b} 并停稳（到位按钮禁用），再点「${t.to}」回到 ${t.a}，画面非空白`, ok0 && smB.stddev > 2 && smB.nonBackgroundRatio >= 0.012, JSON.stringify({ ok0, ...actions[t.id], sample: smB }))
  }

  // 4) 提升切轨
  {
    await selectModel('track-lift')
    let i = await info()
    const smUp = await sample()
    const ok0 = /上位/.test(i.status.text) && i.moving === false && i.disabledActions.includes('to-upper') && !i.disabledActions.includes('to-lower')
    check('track-lift：初始上位（载车可见），「升到上位」禁用、「降到下位」可用，画布非空白', ok0 && smUp.stddev > 2 && smUp.nonBackgroundRatio >= 0.012, JSON.stringify({ status: i.status.detail, disabled: i.disabledActions, sample: smUp }))
    await top(); await shot('04-1600x1000-lift-upper.png')
    await act('.parts-actions [data-action="to-lower"]')
    await waitFor(async () => { const x = await info(); return x.moving === true ? x : null }, 3000, 'lift moving down').catch(() => {})
    const mid = await info()
    const down = await waitFor(async () => { const x = await info(); return x.moving === false && /下位/.test(x.status.text) && x.disabledActions.includes('to-lower') ? x : null }, 9000, 'lift lower')
    const smDown = await sample()
    await shot('05-1600x1000-lift-lower.png')
    await act('.parts-actions [data-action="to-upper"]')
    const up = await waitFor(async () => { const x = await info(); return x.moving === false && /上位/.test(x.status.text) ? x : null }, 9000, 'lift upper again')
    actions['track-lift'] = { initial: i.status.detail, mid: mid.status.detail, lower: down.status.text, upper: up.status.text }
    check('track-lift：无需人工放车，直接从上位降到下位再升回上位，载车随行、画布非空白', /下位/.test(actions['track-lift'].lower) && /上位/.test(actions['track-lift'].upper) && smDown.stddev > 2 && smDown.nonBackgroundRatio >= 0.012, JSON.stringify({ ...actions['track-lift'], sampleDown: smDown }))
  }

  // 5) 翻转轨：反转 −180°、复位、原位自动回转、手动逐步、正转 +180°、暂停
  {
    await selectModel('track-flip')
    let f = await flip(); let i = await info()
    const smTop = await sample()
    check('track-flip：初始工字轨上方待命 +0°、railFixed、车在轨上、按钮含 下一步/正转/反转/自动/复位', f.state === 'topReady' && f.angleDeg === 0 && f.vehicleZ === 0 && f.railFixed === true && f.attached === true && f.onRail === true && f.autoRun === false && ['next', 'flip-forward', 'flip-reverse', 'auto', 'reset'].every((x) => i.actionIds.includes(x)) && /工字轨上方/.test(i.status.text), JSON.stringify({ f, status: i.status.text, actions: i.actionIds }))
    nonBlank('track-flip 初始画布', smTop)
    await top(); await shot('06-1600x1000-flip-top-ready.png')

    // 反转 −180°
    await act('.parts-actions [data-action="flip-reverse"]')
    const revFlip = await waitFor(async () => { const x = await flip(); return x && x.state === 'flipping' && x.angleDeg < -1 && x.direction === -1 ? x : null }, 6000, 'flip reverse in motion')
    const rev = await waitFor(async () => { const x = await flip(); return x && x.state === 'invertedReady' && x.angleDeg <= -179.9 ? x : null }, 12000, 'flip reverse inverted')
    await wait(250)
    const revInfo = await info(); const smRev = await sample()
    await top(); await shot('07-1600x1000-flip-reverse-underside.png')
    actions.flip = { reverseMid: revFlip, reverseDone: rev, reverseStatus: revInfo.status }
    check('翻转轨反转：真实点击「反转 −180°」→ direction −1、flipping 中为负角、到位 invertedReady ≈ −180°，仍在同一固定轨', rev.direction === -1 && rev.angleDeg <= -179.9 && rev.railFixed === true && rev.attached === true && rev.vehicleZ === 0 && revInfo.status.text.includes('工字轨下方') && smRev.stddev > 2, JSON.stringify({ revFlip, rev, status: revInfo.status.text, sample: smRev }))
    await act('.parts-actions [data-action="reset"]')
    await waitFor(async () => { const x = await flip(); return x && x.state === 'topReady' && x.angleDeg === 0 && x.vehicleZ === 0 && x.attached === true && x.autoRun === false ? x : null }, 4000, 'reset after reverse')
    check('翻转轨复位：点「复位到工字轨上方」回到 topReady +0°、Z=0、夹持锁定', true, JSON.stringify(await flip()))

    // 单件工厂启用 flipOnly。复位保留上次选择的转向，倒挂只持续一帧。
    const beforeAuto = await flip()
    await evaluate(`(() => {
      const log = window.__flipSamples = []
      function record() {
        const f = window.__partsLibraryApp?.info()?.flip
        if (!f || log.length >= 1500) return
        log.push(f)
        if (f.autoRun || !log.some(x => x.autoRun)) requestAnimationFrame(record)
      }
      requestAnimationFrame(record)
    })()`)
    await act('.parts-actions [data-action="auto"]')
    const samples = await waitFor(async () => evaluate('window.__flipSamples.some(x=>x.autoRun) && !window.__flipSamples.at(-1).autoRun ? window.__flipSamples : null'), 40000, 'auto complete topReady')
    const autoDone = samples.at(-1)
    const doneInfo = await info()
    const states = [...new Set(samples.filter(x=>x.autoRun).map(x=>x.state))]
    actions.flip.auto = { before:beforeAuto, states, done:autoDone, statusDone:doneInfo.status }
    check('自动翻转和回转经过倒挂位置，全程在同一根轨道上',
      states.includes('flipping') && states.includes('returning') && samples.some(x=>x.state==='invertedReady' && Math.abs(x.angleDeg)>=179.9) &&
      samples.every(x=>x.vehicleZ===0 && x.attached && x.railFixed && x.direction===beforeAuto.direction), JSON.stringify(actions.flip.auto))
    check('自动回转后在上方停稳，按钮恢复，无警告', autoDone.state==='topReady' && autoDone.angleDeg===0 && !doneInfo.status.warning && !doneInfo.disabledActions.includes('auto') && !doneInfo.moving, JSON.stringify(doneInfo))
    await act('.parts-actions [data-action="next"]')
    const inverted = await waitFor(async () => { const f = await flip(); return f.state==='invertedReady' ? f : null }, 18000, 'step invertedReady')
    const smInv=await sample()
    await top(); await shot('08-1600x1000-flip-inverted.png')
    check('手动翻转 180° 后车仍被夹持，画面非空白', inverted.attached && inverted.railFixed && inverted.vehicleZ===0 && Math.abs(inverted.angleDeg)>=179.9 && smInv.stddev>2, JSON.stringify(inverted))
    await act('.parts-actions [data-action="next"]')
    const returned = await waitFor(async () => { const f = await flip(); return f.state==='topReady' ? f : null }, 18000, 'step topReady')
    actions.flip.steps = [inverted, returned]
    check('下一步直接逆序回转到上方，未沿轨送出', returned.angleDeg===0 && returned.vehicleZ===0 && returned.attached && returned.railFixed, JSON.stringify(returned))

    // 正转 +180°
    await act('.parts-actions [data-action="flip-forward"]')
    await waitFor(async () => { const x = await flip(); return x && x.state === 'flipping' && x.angleDeg > 1 ? x : null }, 6000, 'flip forward in motion')
    const fwd = await waitFor(async () => { const x = await flip(); return x && x.state === 'invertedReady' && x.angleDeg >= 179.9 ? x : null }, 12000, 'flip forward inverted')
    actions.flip.forward = fwd
    check('翻转轨正转：真实点击「正转 +180°」→ direction +1、到位 invertedReady ≈ +180°、仍在固定轨上', fwd.direction === 1 && fwd.angleDeg >= 179.9 && fwd.railFixed === true && fwd.vehicleZ === 0 && fwd.attached === true, JSON.stringify(fwd))
    await act('.parts-actions [data-action="reset"]')
    await waitFor(async () => { const x = await flip(); return x && x.state === 'topReady' && x.angleDeg === 0 ? x : null }, 4000, 'reset after forward')

    // 取消后续自动动作，当前动作会先完成。
    await act('.parts-actions [data-action="auto"]')
    await waitFor(async () => { const x = await flip(); return x && x.state === 'flipping' && x.autoRun === true && x.angleDeg > 8 && x.angleDeg < 170 ? x : null }, 8000, 'auto mid flip')
    const pauseBtn = await click('.parts-actions [data-action="pause-auto"]')
    await waitFor(async () => { const x = await flip(); return x && x.autoRun === false ? x : null }, 3000, 'paused')
    const p1 = await waitFor(async () => { const x = await info(); return !x.moving && x.flip.state === 'invertedReady' ? x.flip : null }, 18000, 'pause at next stop'); const p1i = await info()
    await top(); await shot('10-1600x1000-flip-paused.png')
    await wait(650)
    const p2 = await flip(); const p2i = await info()
    actions.flip.pause = { pauseLabel: pauseBtn.text, first: p1, second: p2, status: p2i.status }
    check('翻转轨自动演示可暂停：暂停后停在下一静止位，650 ms 内角度、位置、状态稳定，画面非空白，可继续复位', p1.autoRun === false && p2.autoRun === false && p2.state === p1.state && p2.angleDeg === p1.angleDeg && p2.vehicleZ === p1.vehicleZ && p2i.status.text === p1i.status.text && p2i.moving === false && p2i.status.warning === '', JSON.stringify({ pauseLabel: pauseBtn.text, p1, p2 }))
    await act('.parts-actions [data-action="reset"]')
    await waitFor(async () => { const x = await flip(); return x && x.state === 'topReady' && x.angleDeg === 0 && x.autoRun === false ? x : null }, 4000, 'reset after pause')
    check('暂停后复位：回到工字轨上方待命，可重新选择转向', true, JSON.stringify(await flip()))
  }

  // ===== 视角：自动旋转、重置视角、拖拽 =====
  {
    await selectModel('track-straight')
    const i0 = await info(); const f0 = i0.frames
    await act('.parts-actions [data-action="auto-rotate"]')
    await waitFor(async () => { const x = await info(); return x.autoRotate === true ? x : null }, 3000, 'auto rotate on')
    await wait(700)
    const i1 = await info()
    const onUi = await ui()
    check('自动旋转视角：点击后 autoRotate=true、文案变「停止自动旋转」、空闲也持续重绘', i1.autoRotate === true && i1.frames > f0 + 3 && onUi.actions.find((a) => a.id === 'auto-rotate')?.label === '停止自动旋转', JSON.stringify({ f0, f1: i1.frames, autoRotate: i1.autoRotate }))
    await act('.parts-actions [data-action="auto-rotate"]')
    await waitFor(async () => { const x = await info(); return x.autoRotate === false ? x : null }, 3000, 'auto rotate off')
    await wait(250); const f2 = (await info()).frames; await wait(350); const f3 = (await info()).frames
    check('停止自动旋转后空闲不再重绘', f3 === f2, `${f2} → ${f3}`)
    // 偏心指针缩放应改变距离并平移观察目标；复位须回到原取景。
    const zoomStart = await info()
    const offCenter = await evaluate(`(() => { const r=document.querySelector('.parts-page canvas').getBoundingClientRect(); return {x:r.left+r.width*.76,y:r.top+r.height*.43}; })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: offCenter.x, y: offCenter.y })
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: offCenter.x, y: offCenter.y, deltaY: -120, deltaX: 0 })
    await wait(200)
    const zoomed = await info()
    check('部件库偏心滚轮缩放：zoomToCursor 启用、距离缩短且观察目标随锚点平移', zoomStart.zoomToCursor === true && zoomed.cameraDistance < zoomStart.cameraDistance && zoomed.cameraTarget.some((v, i) => Math.abs(v - zoomStart.cameraTarget[i]) > 1e-5), JSON.stringify({ before: zoomStart, after: zoomed }))
    await act('.parts-actions [data-action="reset-view"]'); await wait(250)
    const zoomReset = await info()
    check('缩放后重置视角：相机距离与目标恢复初始取景', Math.abs(zoomReset.cameraDistance - zoomStart.cameraDistance) < 1e-5 && zoomReset.cameraTarget.every((v, i) => Math.abs(v - zoomStart.cameraTarget[i]) < 1e-5), JSON.stringify({ before: zoomStart, reset: zoomReset }))
    // 拖拽旋转 + 重置视角
    const c = await evaluate(`(() => { const el = document.querySelector('.parts-page canvas'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`)
    await wait(200)
    const f4 = (await info()).frames
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1 })
    for (let k = 1; k <= 6; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x + k * 14, y: c.y - k * 4, button: 'left', buttons: 1 }); await wait(25) }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x + 84, y: c.y - 24, button: 'left', buttons: 0, clickCount: 1 })
    await wait(320)
    const f5 = (await info()).frames
    check('画布拖拽：OrbitControls 响应指针事件并重绘（frames 增加），无异常', f5 > f4, `${f4} → ${f5}`)
    await act('.parts-actions [data-action="reset-view"]'); await wait(350)
    const i6 = await info(); const sm = await sample()
    check('重置视角：点击后无报错、画布仍非空白', i6.error === '' && sm.stddev > 2 && sm.nonBackgroundRatio >= 0.012, JSON.stringify({ sample: sm }))
  }

  // ===== 主题：暗色/亮色可读 =====
  {
    await selectModel('track-flip')
    const light = await ui()
    const lightInfoBg = rgb(light.styles.info?.bg || light.styles.body?.bg || '')
    const lightMetrics = { title: +contrast(light.styles.title?.color, lightInfoBg).toFixed(2), desc: +contrast(light.styles.desc?.color, lightInfoBg).toFixed(2), status: +contrast(light.styles.status?.color, light.styles.status?.bg).toFixed(2), bodyBg: light.styles.pageBg, theme: light.theme }
    await click('button.theme-btn'); await wait(450)
    const dark = await ui()
    const darkInfoBg = rgb(dark.styles.info?.bg || dark.styles.body?.bg || '')
    const darkMetrics = { title: +contrast(dark.styles.title?.color, darkInfoBg).toFixed(2), desc: +contrast(dark.styles.desc?.color, darkInfoBg).toFixed(2), status: +contrast(dark.styles.status?.color, dark.styles.status?.bg).toFixed(2), bodyBg: dark.styles.pageBg, theme: dark.theme }
    actions.theme = { light: lightMetrics, dark: darkMetrics }
    check('亮色主题：信息区标题/说明/状态徽标对比度可读（标题≥7、说明≥4.5、徽标≥3）', light.theme === 'light' && lightMetrics.title >= 7 && lightMetrics.desc >= 4.5 && lightMetrics.status >= 3, JSON.stringify(lightMetrics))
    check('点击主题按钮切到暗色：暗色令牌生效，标题/说明/状态徽标对比度可读（标题≥7、说明≥4.5、徽标≥3）', dark.theme === 'dark' && darkMetrics.title >= 7 && darkMetrics.desc >= 4.5 && darkMetrics.status >= 3 && dark.styles.pageBg !== light.styles.pageBg, JSON.stringify(darkMetrics))
    const smDark = await sample(); nonBlank('暗色主题下翻转轨画布', smDark)
    await top(); await shot('11-1600x1000-dark-flip.png')
    await click('button.theme-btn'); await wait(400)
    check('再次点击主题按钮回到亮色主题', (await ui()).theme === 'light', (await ui()).theme)
  }

  // ===== 1366×768 =====
  await setViewport(1366, 768); await wait(500)
  u = await ui()
  {
    const r = u.rects
    const ok = r.list.right <= r.main.x + 1 && r.stage.w >= 600 && r.stage.h >= 360 && u.scrollWidth <= u.innerWidth + 1 && u.canvasCount === 1
    layouts['1366x768'] = { rects: r, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth, ok }
    const sz = (await info()).canvasSize
    check('1366×768：左侧列表 + 右侧舞台并排、无横向溢出、画布有稳定高度并随视口自适应', ok && sz && Math.abs(sz[0] - r.canvas.w) <= 2 && Math.abs(sz[1] - r.canvas.h) <= 2, JSON.stringify({ list: r.list, main: r.main, stage: r.stage, canvas: r.canvas, canvasSize: sz, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth }))
  }
  await selectModel('track-flip'); await wait(300)
  await top(); await shot('12-1366x768-flip.png'); nonBlank('1366×768 翻转轨画布', await sample())
  await act('.parts-actions [data-action="auto"]')
  await waitFor(async () => { const x = await flip(); return x && x.state === 'flipping' && x.autoRun === true && x.angleDeg > 20 && x.angleDeg < 160 ? x : null }, 8000, '1366 auto flipping mid')
  await top(); await shot('13-1366x768-flip-midflip.png')
  await act('.parts-actions [data-action="reset"]'); await waitFor(async () => { const x = await flip(); return x && x.state === 'topReady' ? x : null }, 4000, '1366 reset')
  check('1366×768：翻转轨在较小视口仍可点击启动并复位', true, JSON.stringify(await flip()))

  // ===== 760×900 窄屏 =====
  await setViewport(760, 900); await wait(800)
  u = await ui()
  {
    const r = u.rects
    const stacked = r.list.bottom <= r.main.y + 2 && r.main.w >= 560 && r.stage.w >= 560 && r.stage.h >= 300
    const noOverflow = u.scrollWidth <= u.innerWidth + 1
    const listScrolls = u.listScrollW > u.listClientW && ['auto', 'scroll'].includes(u.styles.list?.overflowX)
    layouts['760x900'] = { rects: r, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth, listScrollW: u.listScrollW, listClientW: u.listClientW, stacked, noOverflow, listScrolls }
    check('760×900：上下堆叠（列表在舞台上方）、列表横向滚动、无页面横向溢出、画布稳定高度 ≥300', stacked && noOverflow && listScrolls && u.canvasCount === 1, JSON.stringify({ list: r.list, main: r.main, stage: r.stage, canvas: r.canvas, listScrollW: u.listScrollW, listClientW: u.listClientW, scrollWidth: u.scrollWidth, innerWidth: u.innerWidth, overflowX: u.styles.list?.overflowX }))
  }
  await selectModel('track-lift'); await wait(300)
  await top(); await shot('14-760x900-lift.png'); nonBlank('760×900 提升轨画布', await sample())
  await act('.parts-actions [data-action="to-lower"]')
  await waitFor(async () => { const x = await info(); return !x.moving && /下位/.test(x.status.text) ? x : null }, 9000, '760 lift down')
  await top(); await shot('15-760x900-lift-lower.png'); nonBlank('760×900 提升轨下降后画布', await sample())
  check('760×900：动作按钮可点（真实点击「降到下位」生效，按钮命中测试通过）', /下位/.test((await info()).status.text), (await info()).status.detail)
  // 窄屏切到载荷筛选并点一张卡
  await click('.parts-tab[data-category="payload"]'); await wait(350)
  u = await ui()
  check('760×900：筛选后只剩 3 张载荷卡，选中落到第一张载荷', u.cards.length === 3 && (await info()).selectedId === 'payload-pallet', JSON.stringify({ cards: u.cards.map((c) => c.id), selected: (await info()).selectedId }))
  await selectModel('payload-lift-dual-belt'); await wait(300)
  await act('.parts-actions [data-action="lift-toggle"]')
  await waitFor(async () => { const x = await info(); return !x.moving && /顶升位/.test(x.status.detail) ? x : null }, 7000, '760 payload lift up')
  await act('.parts-actions [data-action="belt-forward"]')
  await waitFor(async () => { const x = await info(); return x.moving && /正转/.test(x.status.detail) ? x : null }, 4000, '760 belt forward')
  await top(); await shot('16-760x900-payload-lift-belt.png')
  u = await ui()
  check('760×900：载荷卡片可选中，顶升/皮带按钮可点，无横向溢出', u.scrollWidth <= u.innerWidth + 1 && /正转/.test((await info()).status.detail) && /顶升位/.test((await info()).status.detail), JSON.stringify({ scrollWidth: u.scrollWidth, innerWidth: u.innerWidth, status: (await info()).status.detail }))

  // ===== 卸载清理：切走导航后组件停止 RAF 并释放渲染器 =====
  await setViewport(1366, 768); await wait(500)
  const beforeLeave = await info()
  await evaluate('window.__partsProbeStale = window.__partsLibraryApp')
  async function openMenu(area) {
    const point = await evaluate(`document.querySelector('[data-area="${area}"]').getBoundingClientRect().toJSON()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x:point.x+point.width/2, y:point.y+point.height/2 })
    await wait(250)
  }
  await openMenu('collector')
  const monBtn = await click('button.nav-btn[data-page="monitor"]')
  await waitFor(async () => evaluate('typeof window.__partsLibraryApp === "undefined"'), 6000, 'parts view unmounted')
  await wait(350)
  const stale = await evaluate('(() => { const p = window.__partsProbeStale; const i = p.info(); return { ...i, partsPagePresent: !!document.querySelector(".parts-page"), totalCanvas: document.querySelectorAll("canvas").length }; })()')
  await wait(450)
  const stale2 = await evaluate('window.__partsProbeStale.info()')
  report.unmount = { beforeLeave: { frames: beforeLeave.frames, built: beforeLeave.built, disposedInstances: beforeLeave.disposedInstances }, stale }
  check('切走导航后部件库卸载：探针移除、页面消失、RAF 停止、最后一个实例已 dispose、画布脱离文档、帧计数不再增长', stale.partsPagePresent === false && stale.disposed === true && stale.rafActive === false && stale.canvasAttached === false && stale.built === stale.disposedInstances && stale.disposedInstances === beforeLeave.disposedInstances + 1 && stale2.frames === stale.frames && stale.totalCanvas === 0, JSON.stringify({ stale, laterFrames: stale2.frames, monClicked: monBtn.text }))
  // 再切回部件库：重新挂载只创建一个画布与一个渲染器，可继续演示
  await openMenu('twin')
  await click('button.nav-btn[data-page="parts"]')
  await waitFor(async () => { const p = await info(); const um = await ui(); return p && um && p.frames >= 1 && p.built >= 1 && p.canvasAttached && um.canvasCount === 1 ? p : null }, 20000, 'parts view remounted')
  await wait(400)
  const back = await info(); const backUi = await ui()
  check('切回部件库：重新挂载正常，仅一个画布、模型可再次展示', backUi.canvasCount === 1 && backUi.totalCanvas === 1 && back.disposed === false && back.rafActive === true && back.selectedId === 'rgv-dual' && (await sample()).stddev > 2, JSON.stringify({ info: back, canvasCount: backUi.canvasCount, totalCanvas: backUi.totalCanvas }))
  await top(); await shot('17-1366x768-remount.png')

  // ===== 控制台 =====
  const errs = consoleEntries.filter((e) => e.type === 'error' || e.type === 'assert' || e.type === 'log:error')
  const warns = consoleEntries.filter((e) => e.type === 'warning' || e.type === 'log:warning')
  report.consoleSummary = { errors: errs, warnings: warns }
  check('整个验收过程无控制台 error 日志、无未捕获异常', errs.length === 0 && exceptions.length === 0, JSON.stringify({ errors: errs, exceptions }))
  const failed = checks.filter((c) => !c.passed)
  report.status = failed.length === 0 ? 'passed' : 'failed'
  report.summary = { total: checks.length, passed: checks.length - failed.length, failed: failed.length }
  exitCode = failed.length === 0 ? 0 : 1
} catch (e) {
  report.fatal = e.stack || String(e)
  console.error('FATAL', e)
} finally {
  try { report.summary = report.summary || { total: checks.length, passed: checks.filter((c) => c.passed).length, failed: checks.filter((c) => !c.passed).length } } catch { /* ignore */ }
  try { await mkdir(evidenceDir, { recursive: true }); await writeFile(join(evidenceDir, 'browser-report.json'), JSON.stringify(report, null, 2)) } catch { /* ignore */ }
  try { socket?.close() } catch { /* ignore */ }
  try { browser?.kill() } catch { /* ignore */ }
  for (const s of stubSockets) { try { s.destroy() } catch { /* ignore */ } }
  try { await new Promise((ok) => stub ? stub.close(() => ok()) : ok()) } catch { /* ignore */ }
  try { await vite?.close() } catch { /* ignore */ }
  try { if (profileDir) { await wait(300); await rm(profileDir, { recursive: true, force: true }).catch(() => {}) } } catch { /* ignore */ }
  console.log(JSON.stringify({ status: report.status, summary: report.summary, fatal: report.fatal || null, bootDiag: report.bootDiag || null, failed: checks.filter((c) => !c.passed).map((c) => c.name + ' :: ' + c.detail), errors: report.consoleSummary?.errors || [], exceptions, consoleEntries: report.consoleSummary ? report.consoleEntries : undefined }, null, 1))
  process.exit(exitCode)
}
