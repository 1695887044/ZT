/**
 * 真实 Edge + 真实 Vite 应用页（/#/flip）的单根固定工字轨交互与 3D 证据。
 * 离线数据桩只回显状态；不启动/触碰 RGV 后端、真实设备或共享调度。
 * 用法：node tests/flip-track-app-browser.mjs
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

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const evidenceDir = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', '2026-12-22-flip-track-single-rail-app')
const edgePath = [process.env.RGV_EDGE_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean).find(existsSync)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const checks = [], consoleEntries = [], exceptions = [], screenshots = [], snapshots = {}, uiSnapshots = {}
let exitCode = 1, vite, browser, socket, profileDir, stub, stubSockets = []
const report = { status: 'failed', generatedAt: new Date().toISOString(), browser: edgePath, viewport: { width: 1366, height: 768, deviceScaleFactor: 1 }, checks, consoleEntries, exceptions, screenshots, snapshots, uiSnapshots }
function check(name, passed, detail = '') { checks.push({ name, passed: !!passed, detail: String(detail).slice(0, 1800) }); return !!passed }
const near = (a, b, eps = 1e-5) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps
const vectorNear = (a, b, eps = 1e-5) => Array.isArray(a) && a.length === b.length && a.every((v, i) => near(v, b[i], eps))
function orbit(source, angleRad, pivotY = 0.345) {
  const p = Array.isArray(source) ? source : [source.x, source.y, source.z]
  const y = p[1] - pivotY, c = Math.cos(angleRad), s = Math.sin(angleRad)
  return [p[0] * c - y * s, pivotY + p[0] * s + y * c, p[2]]
}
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
  while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v } catch (e) { last = e } await wait(120) }
  throw new Error(`waitFor ${label}: ${last?.message || 'timeout'}`)
}
const state = () => evaluate(`(() => { const p = window.__flipTrackApp; if (!p?.state) return null; const i = p.info(); return { ...p.state, paused: i.paused, auto: i.auto }; })()`)
const metrics = () => evaluate('window.__flipTrackApp?.getMetrics() || null')
const info = () => evaluate('window.__flipTrackApp?.info() || null')
const paused = () => evaluate('window.__flipTrackApp.info().paused')
const ui = () => evaluate(`(() => {
  const root = document.querySelector('[data-flip-track-view]'); if (!root) return null;
  const text = (s) => document.querySelector(s)?.innerText?.trim() || null;
  const attr = (s, a) => document.querySelector(s)?.getAttribute(a) ?? null;
  const canvas = root.querySelector('canvas'); const r = root.getBoundingClientRect(); const c = canvas?.getBoundingClientRect();
  const manual = {};
  for (const b of root.querySelectorAll('[data-flip-action]')) { if (b.dataset.flipAction !== 'RESET') manual[b.dataset.flipAction] = b.getAttribute('aria-disabled') === 'false'; }
  return { hash: location.hash, title: document.title, dataset: { ...root.dataset }, activeNav: text('button.nav-btn.active'), phase: text('[data-flip-metric="phase"] strong'), angle: text('[data-flip-metric="angle"] strong'), position: text('[data-flip-metric="position"] strong'), lock: text('[data-flip-metric="lock"] strong'), primary: text('[data-flip-primary]'), primaryDisabled: document.querySelector('[data-flip-primary]')?.disabled ?? null, auto: text('[data-flip-auto]'), autoPressed: attr('[data-flip-auto]', 'aria-pressed'), pause: text('[data-flip-pause]'), paused: attr('[data-flip-pause]', 'aria-pressed'), warning: text('[data-flip-warning]'), safety: text('[data-flip-safety]'), pausedNote: text('.flip-paused-note'), config: text('[data-flip-chip="config"]'), top: text('[data-flip-chip="top"]'), underside: text('[data-flip-chip="underside"]'), directionPressed: attr('[data-flip-direction="1"]', 'aria-pressed'), reversePressed: attr('[data-flip-direction="-1"]', 'aria-pressed'), loadedPressed: attr('[data-flip-load="true"]', 'aria-pressed'), emptyPressed: attr('[data-flip-load="false"]', 'aria-pressed'), directionDisabled: document.querySelector('[data-flip-direction="1"]')?.disabled ?? null, loadDisabled: document.querySelector('[data-flip-load="true"]')?.disabled ?? null, manual, rootText: root.innerText, rootRect: { x: r.x, y: r.y, w: r.width, h: r.height }, canvasRect: c ? { x: c.x, y: c.y, w: c.width, h: c.height } : null, canvasCount: document.querySelectorAll('canvas').length, scrollWidth: document.documentElement.scrollWidth, innerWidth, scrollHeight: document.documentElement.scrollHeight, scrollY };
})()`)
async function snap(name) { const s = await state(), m = await metrics(), u = await ui(); snapshots[name] = { s, m }; uiSnapshots[name] = u; return { s, m, u } }
async function click(selector, index = 0) {
  const r = await evaluate(`(() => { const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, text: el.innerText?.trim(), hit: !!hit && (hit === el || el.contains(hit)) }; })()`)
  if (!r || r.w < 1 || r.h < 1) throw new Error(`click target invisible: ${selector}[${index}]`)
  if (!r.hit) throw new Error(`click target obscured: ${selector}[${index}] ${JSON.stringify(r)}`)
  await wait(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 })
  await wait(120)
  return r
}
async function top() { await evaluate('window.scrollTo(0, 0)'); await wait(180) }
async function shot(name) {
  await wait(150)
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  const path = join(evidenceDir, name)
  await writeFile(path, Buffer.from(data, 'base64')); screenshots.push(path)
  const pixels = await evaluate(`(() => { const c = document.querySelector('[data-flip-track-view] canvas'); const g = c?.getContext('webgl2') || c?.getContext('webgl'); return { w: c?.width || 0, h: c?.height || 0, gl: !!g, attached: !!c?.isConnected }; })()`)
  check(`截图 ${name} 有真实 WebGL 画布`, pixels.w > 400 && pixels.h > 300 && pixels.gl && pixels.attached, JSON.stringify(pixels))
}
function railFixedCheck(label, m, baseline) {
  check(`${label}：仍只有一根 1720 mm 固定工字轨，直接挂在 root、不属于 rig，姿态/世界矩阵与初态一致`, m.railCount === 1 && m.railLengthMm === 1720 && m.railName === 'single-fixed-i-rail' && m.railParentIsRoot && !m.railParentIsRig && m.railFixed && m.railPoseUnchanged && m.uniqueRailMaterials === 1 && vectorNear(m.railPosition, [0, 0, 0], 1e-9) && vectorNear(m.railRotation, [0, 0, 0], 1e-9) && vectorNear(m.railWorldPosition, baseline.railWorldPosition, 1e-9) && vectorNear(m.railWorldQuaternion, baseline.railWorldQuaternion, 1e-9) && m.railZRange[0] === baseline.railZRange[0] && m.railZRange[1] === baseline.railZRange[1], JSON.stringify({ railCount: m.railCount, length: m.railLengthMm, parentRoot: m.railParentIsRoot, parentRig: m.railParentIsRig, poseUnchanged: m.railPoseUnchanged, worldPos: m.railWorldPosition }))
}
function undersideCheck(label, m, baseline) {
  return check(`${label}：倒挂四轮顶面 y=0.555 贴合同一根轨上翼缘下表面，轮心 0.362、半径 0.193，轮对 Z=localZ+vehicleZ`, m.wheelContactSurface === 'rail-underside' && m.wheelContactGap <= 1e-5 && m.wheelWorld.length === 4 && m.wheelWorld.every((w, i) => near(w.y, 0.362, 1e-5) && near(w.topY, 0.555, 1e-5) && near(w.topY, m.undersideCeilingY, 1e-5) && near(w.x, -baseline.wheelWorld[i].x, 1e-5) && near(w.z, baseline.wheelWorld[i].localZ + m.vehicleZ, 1e-5)), JSON.stringify({ surface: m.wheelContactSurface, gap: m.wheelContactGap, wheels: m.wheelWorld }))
}

try {
  if (!edgePath) throw new Error('未找到 Edge，可设置 RGV_EDGE_PATH')
  await mkdir(evidenceDir, { recursive: true })
  // 离线回显桩：仅提供现有壳层启动所需最小响应；不代理到真实服务。
  stub = createHttpServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    const body = path === '/api/status' ? { version: 'flip-offline-stub', tcp: { listening: false, runtimePort: null }, uptimeSeconds: 42 }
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
  report.url = `http://127.0.0.1:${port}/#/flip`; report.stub = 'offline-echo-only'
  const cdpPort = await freePort()
  profileDir = await mkdtemp(join(tmpdir(), 'flip-track-single-rail-app-edge-'))
  browser = spawn(edgePath, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--hide-scrollbars', '--window-size=1366,768', '--force-device-scale-factor=1', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  browser.stderr.on('data', () => {})
  const version = await waitFor(async () => (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json(), 15000, 'CDP discovery')
  const page = await waitFor(async () => (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json().then((a) => a.find((t) => t.type === 'page')), 15000, 'page target')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, fail) => { socket.addEventListener('open', ok, { once: true }); socket.addEventListener('error', fail, { once: true }) })
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data))
    if (msg.id) { const p = pending.get(msg.id); if (!p) return; pending.delete(msg.id); clearTimeout(p.timer); msg.error ? p.fail(new Error(msg.error.message)) : p.ok(msg.result); return }
    if (msg.method === 'Runtime.consoleAPICalled') consoleEntries.push({ type: msg.params.type, text: msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ') })
    if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text)
    if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) consoleEntries.push({ type: `log:${msg.params.entry.level}`, text: msg.params.entry.text })
    for (const fn of listeners.get(msg.method) || []) fn(msg.params)
  })
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  const loaded = new Promise((ok) => { if (!listeners.has('Page.loadEventFired')) listeners.set('Page.loadEventFired', []); listeners.get('Page.loadEventFired').push(ok) })
  await send('Page.navigate', { url: report.url }); await loaded
  await waitFor(async () => { const u = await ui(), p = await info(); return u?.dataset.sceneReady === 'true' && p?.trackPresent && p?.renders > 0 && p?.frames > 2 }, 90000, 'application boot and first render')
  report.browserVersion = version.Browser; report.webgl = await info()
  check('实际应用壳层加载 #/flip，翻转轨导航为当前页', (await ui()).hash === '#/flip' && (await ui()).activeNav?.includes('翻转轨'), JSON.stringify({ hash: (await ui()).hash, nav: (await ui()).activeNav }))
  check('WebGL 渲染器在真实应用实例中可用', !!(await info()).renderer && (await ui()).canvasCount === 1, JSON.stringify(await info()))

  // 01 轨顶就绪：一根固定轨、原车四轮在下翼缘上表面、默认不自动运行。
  let a = await snap('topReadyLoaded'); let { s, m, u } = a
  const loadedTop = m, initialId = (await info()).instanceId
  check('默认轨顶就绪：+0°、Z=0、夹持锁定、载车固定、无警告、零命令', s.state === 'topReady' && s.angleDeg === 0 && s.vehicleZ === 0 && s.attached && s.warning === null && s.commandCount === 0 && s.cargoSecured && s.cargoWithVehicle && s.direction === 1 && s.loaded === true, JSON.stringify({ state: s.state, angle: s.angleDeg, z: s.vehicleZ, warning: s.warning }))
  check('默认自动/暂停关闭，主按钮为翻转 +180° · 正向，方向与载货配置可操作', u.autoPressed === 'false' && u.paused === 'false' && u.primary.includes('翻转 +180° · 正向') && u.primaryDisabled === false && u.directionDisabled === false && u.loadDisabled === false && u.dataset.state === 'topReady' && u.dataset.paused === 'false' && u.dataset.auto === 'false', JSON.stringify({ auto: u.autoPressed, pause: u.paused, primary: u.primary }))
  railFixedCheck('轨顶初始', m, loadedTop)
  check('单轨布局无上下层/活动轨旧键，截面中心轴 y=0.345、下翼缘上表面 0.135、轨顶外表面 0.67、上翼缘下表面 0.555、轨底面 0.02', !Object.keys(m.layout).some((k) => /upper|lower|cradle|activeRail/i.test(k)) && near(m.railAxisY, 0.345, 1e-9) && near(m.pivotY, 0.345, 1e-9) && near(m.layout.runwayY, 0.135, 1e-9) && near(m.railTopSurfaceY, 0.67, 1e-9) && near(m.undersideCeilingY, 0.555, 1e-9) && near(m.railBottomSurfaceY, 0.02, 1e-9), JSON.stringify({ layoutKeys: Object.keys(m.layout), axis: m.railAxisY, runwayY: m.layout.runwayY, railTopSurfaceY: m.railTopSurfaceY }))
  check('初始 rig 位于 y=0.345，小车始终是 rig 子节点（局部 y=-0.345），rig 轴为 Z、局部车体不另旋转', vectorNear(m.rigPosition, [0, 0.345, 0], 1e-9) && m.mountedToRig && vectorNear(m.vehiclePositionInRig, [0, -0.345, 0], 1e-9) && m.rigRollAxis.every((v, i) => v === [0, 0, 1][i]) && vectorNear(m.rigQuaternion, [0, 0, 0, 1], 1e-9) && vectorNear(m.vehicleLocalQuaternion, [0, 0, 0, 1], 1e-9), JSON.stringify({ rig: m.rigPosition, local: m.vehiclePositionInRig }))
  check('初始四轮在工字轨下翼缘上表面 y=0.135：轮心 0.328、半径 0.193、轮底 0.135、轮顶 0.521、x=±0.24、z=±0.66', m.wheelWorld.length === 4 && m.wheelWorld.every((w) => near(w.y, 0.328, 1e-5) && near(w.bottomY, 0.135, 1e-5) && near(w.topY, 0.521, 1e-5) && near(Math.abs(w.x), 0.24, 1e-5) && near(Math.abs(w.z), 0.66, 1e-5)) && near(m.wheelBase, 1.32, 1e-6) && near(m.wheelRadiusScene, 0.193, 1e-6), JSON.stringify(m.wheelWorld))
  check('初始轮轨接触：surface=rail-top、间隙≈0；车体 [0,0,0]、车头 +Z、车顶 +Y；原货为原车子节点、可见并位于车体上方', m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-6 && vectorNear(m.vehiclePosition, [0, 0, 0], 1e-9) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [0, 1, 0], 1e-6) && m.cargoChildOfVehicle && m.cargoVisible && m.cargoPosition[1] > m.vehiclePosition[1] + 0.7, JSON.stringify({ vehicle: m.vehiclePosition, cargo: m.cargoPosition }))
  check('轨顶 UI 读数：轨顶就绪/TOP、+0.0° Rz(+θ)、0.0 mm 座口、夹持锁定/原货随车固定、可入料、轨底侧待命', u.phase.includes('轨顶就绪') && u.phase.includes('TOP') && u.angle.includes('+0.0°') && u.angle.includes('Rz(+θ)') && u.position.includes('0.0 mm') && u.position.includes('座口') && u.lock.includes('夹持锁定') && u.lock.includes('原货随车固定') && u.config === '载车 · 带货 · 正向 +180°' && u.top === '轨顶入口 · 可入料' && u.underside === '轨底侧 · 待命' && u.warning === null && u.dataset.warning === 'false', JSON.stringify({ ...u, rootText: undefined }))
  check('轨顶提示明确默认等待不自动翻转、工字轨上方、固定不动与轨底侧隔离', /默认等待，不自动翻转/.test(u.safety) && /工字轨上方/.test(u.safety) && /工字轨固定/.test(u.safety) && /轨底侧路径隔离/.test(u.safety), u.safety)
  check('轨顶手动守卫仅 START_FLIP 可用，其余交接动作灰显', u.manual.START_FLIP === true && ['RELEASE', 'DRIVE', 'RETURN', 'ATTACH', 'RETURN_FLIP'].every((x) => u.manual[x] === false), JSON.stringify(u.manual))
  const oldWords = ['上层', '下层', '上下层', '活动托轨', '第二根回流轨', '托轨', '切轨', 'RETURN_CRADLE']
  check('真实应用页全部可见文案无上层/下层/活动托轨/切轨旧词，并说明正向经 +X、反向经 −X', u.title.includes('翻转轨') && !oldWords.some((w) => u.rootText.includes(w)) && u.rootText.includes('正向在横向 XY 平面内经 +X 侧，反向经 −X 侧'), oldWords.filter((w) => u.rootText.includes(w)).join(','))
  check('脚注明确单根 1720 mm、轴 y=0.345、轨底送出 588.6 mm 及未做净空/碰撞验证', /单根固定工字轨 1720 mm/.test(u.rootText) && /截面中心 y=0\.345/.test(u.rootText) && /轨底侧送出 588\.6 mm/.test(u.rootText) && /未做轮缘与腹板\/翼缘的净空、碰撞/.test(u.rootText))
  await top(); await shot('01-top-ready-loaded.png')
  await wait(1300); const idle = await state()
  check('空闲 1.3 秒后仍轨顶等待，不自动翻转/行走/增命令', idle.state === 'topReady' && idle.angleDeg === 0 && idle.vehicleZ === 0 && idle.commandCount === 0 && idle.warning === null, JSON.stringify(idle))

  // 02 真实点击主按钮启动，再真实点击暂停；验证 RAF 冻结，再由同一状态机确定推进到 90°。
  await click('[data-flip-primary]')
  await waitFor(async () => (await state())?.state === 'flipping', 8000, 'flipping after real primary click')
  await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'paused true')
  const pausedA = await snap('pausedDuringFlip')
  check('真实点击暂停：翻转中、0°<角度<180°、paused=true、主按钮禁用、显示已暂停说明', pausedA.s.state === 'flipping' && pausedA.s.angleDeg > 0 && pausedA.s.angleDeg < 180 && pausedA.u.paused === 'true' && pausedA.u.primaryDisabled === true && /已暂停/.test(pausedA.u.pausedNote || ''), JSON.stringify({ angle: pausedA.s.angleDeg, paused: pausedA.u.paused, note: pausedA.u.pausedNote }))
  await top(); await shot('02-paused-during-flip.png')
  await wait(550); const pausedB = await snap('pausedStill')
  check('暂停 550 ms：角度、Z、进度、模拟时间、四元数与轮位完全冻结', pausedB.s.angleDeg === pausedA.s.angleDeg && pausedB.s.vehicleZ === pausedA.s.vehicleZ && pausedB.s.progress === pausedA.s.progress && pausedB.s.motionTime === pausedA.s.motionTime && pausedB.m.rigQuaternion.every((v, i) => v === pausedA.m.rigQuaternion[i]) && pausedB.m.wheelWorld.every((w, i) => w.x === pausedA.m.wheelWorld[i].x && w.y === pausedA.m.wheelWorld[i].y && w.z === pausedA.m.wheelWorld[i].z) && pausedB.u.paused === 'true', JSON.stringify({ before: pausedA.s.angleDeg, after: pausedB.s.angleDeg }))
  const to90 = await evaluate(`(() => { const p = window.__flipTrackApp; const s = p.state; if (!p.info().paused || s.state !== 'flipping' || s.progress > 0.5) return { ok: false, progress: s.progress }; const dt = (0.5 - s.progress) * s.config.flipDuration; const next = p.advance(Math.max(0, dt)); return { ok: true, dt, state: next.state, angle: next.angleDeg }; })()`)
  if (!to90.ok) { await evaluate('window.__flipTrackApp.reset(); window.__flipTrackApp.setPaused(true); window.__flipTrackApp.dispatch("START_FLIP"); window.__flipTrackApp.advance(1.4)'); await wait(80) }
  a = await snap('flip90Loaded'); ({ s, m, u } = a)
  check('正向翻转 90°：状态 flipping、转角≈+90°，rig 四元数 [0,0,0.7071,0.7071]、rigRotationZ=+π/2、轴 Z', s.state === 'flipping' && near(s.angleDeg, 90, 0.03) && near(m.rigQuaternion[0], 0, 1e-8) && near(m.rigQuaternion[1], 0, 1e-8) && near(m.rigQuaternion[2], Math.SQRT1_2, 1e-5) && near(m.rigQuaternion[3], Math.SQRT1_2, 1e-5) && m.rigRollAxis.every((v, i) => v === [0, 0, 1][i]) && near(m.rigRotationZ, Math.PI / 2, 1e-5) && m.mountedToRig && vectorNear(m.vehicleLocalQuaternion, [0, 0, 0, 1], 1e-9), JSON.stringify({ angle: s.angleDeg, q: m.rigQuaternion, rz: m.rigRotationZ }))
  railFixedCheck('正向翻转 90°', m, loadedTop)
  check('90°：车体绕轴圆周到 +X 侧 [0.345,0.345,0]、Z=0；车头仍 +Z，车顶朝 −X', vectorNear(m.vehiclePosition, [0.345, 0.345, 0], 2e-5) && near(m.vehiclePosition[2], 0, 1e-9) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [-1, 0, 0], 1e-6), JSON.stringify({ vehicle: m.vehiclePosition, forward: m.vehicleForwardWorld, up: m.vehicleUpWorld }))
  check('90°：四轮随唯一 rig 绕同一纵向轴圆周运动，轮位=初态 Rz(+90°)、到轴半径守恒', m.wheelWorld.every((w, i) => vectorNear([w.x, w.y, w.z], orbit(loadedTop.wheelWorld[i], Math.PI / 2), 2e-5) && near(Math.hypot(w.x, w.y - 0.345), Math.hypot(loadedTop.wheelWorld[i].x, loadedTop.wheelWorld[i].y - 0.345), 1e-5) && near(w.z, loadedTop.wheelWorld[i].z, 1e-5)), JSON.stringify(m.wheelWorld))
  check('90°：货物仍是原车子节点、可见，与车体同一刚体绕轴 Rz(+90°) 圆周运动，世界 Z 不变', m.cargoChildOfVehicle && m.cargoVisible && vectorNear(m.cargoPosition, orbit(loadedTop.cargoPosition, Math.PI / 2), 1e-4) && near(m.cargoPosition[2], loadedTop.cargoPosition[2], 1e-4), JSON.stringify({ cargo: m.cargoPosition, vehicle: m.vehiclePosition }))
  check('翻转 90°：轨顶入口/轨底出口均隔离、仍夹持、无警告，运动中不声称轮轨接触', !s.topEntryEnabled && !s.undersideExitEnabled && s.attached && s.warning === null && m.wheelContactSurface === null)
  check('翻转 90° UI：翻转中/ROLL、+90.0° Rz(+θ)、夹持锁定、轨顶入口隔离、轨底侧隔离、主按钮禁用、配置禁用', u.phase.includes('翻转中') && u.phase.includes('ROLL') && u.angle.includes('+90.0°') && u.angle.includes('Rz(+θ)') && u.lock.includes('夹持锁定') && u.top === '轨顶入口 · 隔离' && u.underside === '轨底侧 · 隔离' && u.primaryDisabled === true && u.directionDisabled === true && u.loadDisabled === true && u.paused === 'true' && u.dataset.state === 'flipping', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('03-flip-90deg-loaded.png')

  // 03 真实点击继续，RAF 将剩余 90° 跑完，倒挂停稳在工字轨下方。
  await click('[data-flip-pause]'); await waitFor(async () => (await state())?.state === 'invertedReady', 25000, 'invertedReady after resume')
  a = await snap('invertedReadyLoaded'); ({ s, m, u } = a)
  check('真实继续后停稳轨底到位：+180°、Z=0、仍夹持、无警告、轨道固定', s.state === 'invertedReady' && near(s.angleDeg, 180, 1e-6) && s.vehicleZ === 0 && s.attached && s.warning === null && s.paused === false && m.railCount === 1 && m.railPoseUnchanged, JSON.stringify({ state: s.state, angle: s.angleDeg, z: s.vehicleZ, attached: s.attached }))
  railFixedCheck('倒挂到位', m, loadedTop)
  check('180° 到位：Rz(+π) q=[0,0,1,0]、rigRotationZ=π；车体原点 [0,0.69,0] 位于轨下方侧、车顶 −Y、车头仍 +Z 不调头不镜像', vectorNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && near(m.rigRotationZ, Math.PI, 1e-5) && vectorNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [0, -1, 0], 1e-6) && m.mountedToRig, JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition, up: m.vehicleUpWorld, forward: m.vehicleForwardWorld }))
  undersideCheck('180° 到位', m, loadedTop)
  check('180° 倒挂：四轮贴合上翼缘下表面 0.555（轮顶 metric topY），轮底 0.169；x 相对初态取反、z 不变', m.wheelWorld.every((w, i) => near(w.bottomY, 0.169, 1e-5) && near(w.x, -loadedTop.wheelWorld[i].x, 1e-5) && near(w.z, loadedTop.wheelWorld[i].localZ, 1e-5) && near(w.rotationX, loadedTop.wheelWorld[i].rotationX, 1e-6)), JSON.stringify(m.wheelWorld))
  check('180°：原货随原车翻到轨底侧，货物中心低于轨底面 y=0.02，世界位置=初态绕轴 Rz(180°)，仍为原车子节点且可见', m.cargoChildOfVehicle && m.cargoVisible && s.cargoSecured && vectorNear(m.cargoPosition, orbit(loadedTop.cargoPosition, Math.PI), 1e-4) && m.cargoPosition[1] < m.vehiclePosition[1] - 0.7 && m.cargoPosition[1] < m.railBottomSurfaceY, JSON.stringify({ cargo: m.cargoPosition, railBottom: m.railBottomSurfaceY }))
  check('轨底到位 UI：轨底到位/UNDERSIDE、+180.0°、0.0 mm、夹持锁定、主按钮“放车 · 解锁待送出”、座口锁定、配置禁用', u.phase.includes('轨底到位') && u.phase.includes('UNDERSIDE') && u.angle.includes('+180.0°') && u.position.includes('0.0 mm') && u.lock.includes('夹持锁定') && u.lock.includes('原货随车固定') && u.primary.includes('放车 · 解锁待送出') && u.primaryDisabled === false && u.top === '轨顶入口 · 隔离' && u.underside === '轨底侧 · 座口锁定' && u.directionDisabled === true && u.loadDisabled === true && u.dataset.state === 'invertedReady', JSON.stringify({ ...u, rootText: undefined }))
  check('轨底到位提示：倒挂同一根轨下方、车轮贴上翼缘下表面、仍夹持，可解锁送出或逆序回转', /倒挂于同一根工字轨下方/.test(u.safety) && /车轮贴住上翼缘下表面/.test(u.safety) && /保持夹持锁定/.test(u.safety) && /逆序回转/.test(u.safety), u.safety)
  await top(); await shot('04-inverted-ready-loaded.png')

  // 04 锁定态非法 DRIVE：真实点击灰显手动按钮，警告出现且姿态/进度不动。
  const countBeforeWarn = s.commandCount
  await click('[data-flip-action="DRIVE"]'); await waitFor(async () => (await state())?.warning !== null, 3000, 'warning after rejected DRIVE'); await wait(80)
  a = await snap('warningLockedDrive'); ({ s, m, u } = a)
  check('锁定态真实点击 DRIVE 被拒：警告可见，仍 invertedReady/+180°/Z=0/进度与命令数不动', s.state === 'invertedReady' && near(s.angleDeg, 180, 1e-6) && s.vehicleZ === 0 && s.commandCount === countBeforeWarn && s.attached && /拒绝 DRIVE/.test(s.warning || '') && /拒绝 DRIVE/.test(u.warning || '') && u.dataset.warning === 'true' && /未执行该动作/.test(u.warning || ''), JSON.stringify({ warning: s.warning, count: s.commandCount, ui: u.warning }))
  check('被拒后仍只有单根固定轨、车体/四轮/货物保持倒挂原位，主按钮仍为放车解锁', m.railCount === 1 && m.railPoseUnchanged && vectorNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && undersideCheck('被拒后', m, loadedTop) && u.primary.includes('放车 · 解锁待送出') && u.primaryDisabled === false, JSON.stringify({ vehicle: m.vehiclePosition, primary: u.primary }))
  await evaluate('document.querySelector("[data-flip-warning]")?.scrollIntoView({ block: "center" })'); await shot('05-warning-locked-drive.png')
  await top(); await click('[data-flip-primary]'); await waitFor(async () => (await state())?.state === 'invertedFree', 5000, 'invertedFree after RELEASE'); await wait(80)
  a = await snap('invertedFree'); ({ s, m, u } = a)
  check('合法放车解锁：清警告、解除夹持、仍倒挂 Z=0、轨顶入口隔离、轨底出口使能、车货可见', s.state === 'invertedFree' && s.warning === null && !s.attached && !s.topEntryEnabled && s.undersideExitEnabled && s.vehicleZ === 0 && s.angleDeg === 180 && u.dataset.warning === 'false' && u.warning === null && u.phase.includes('轨底解锁') && u.lock.includes('轨底行驶解锁') && u.top === '轨顶入口 · 隔离' && u.underside === '轨底侧 · 待命/可送出' && u.primary.includes('轨底 −Z 送出') && u.primaryDisabled === false && m.cargoChildOfVehicle && m.cargoVisible, JSON.stringify({ state: s.state, warning: s.warning, primary: u.primary, underside: u.underside }))
  undersideCheck('解锁停稳', m, loadedTop)
  await top(); await shot('06-underside-unlocked.png')

  // 05 真实沿同一根轨下方 −Z 送出，中途暂停冻结；再继续到远端。
  await click('[data-flip-primary]'); await waitFor(async () => { const p = await state(); return p?.state === 'undersideExiting' && p.vehicleZ < -0.8 }, 25000, 'undersideExiting moving')
  await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'paused during exit'); await wait(80)
  a = await snap('undersideExitingLoaded'); ({ s, m, u } = a)
  check('轨底送出中：沿世界 −Z 实际位移（-3.27<Z<0）、仍倒挂 Rz(π)、车头 +Z、车顶 −Y、未随行二次旋转或夹持', s.state === 'undersideExiting' && s.vehicleZ < 0 && s.vehicleZ > -3.27 && s.angleDeg === 180 && !s.attached && s.paused === true && vectorNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && near(m.rigRotationZ, Math.PI, 1e-5) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [0, -1, 0], 1e-6) && vectorNear(m.vehiclePosition, [0, 0.69, s.vehicleZ], 1e-5) && m.mountedToRig, JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition, q: m.rigQuaternion }))
  railFixedCheck('轨底送出中', m, loadedTop)
  undersideCheck('轨底送出中', m, loadedTop)
  check('轨底送出中：四轮轮转 Δθ=dz/R 为负（沿 −Z 反向行驶纯滚动），货物随原车同速平移且可见', m.wheelWorld.every((w, i) => near(w.rotationX - loadedTop.wheelWorld[i].rotationX, s.vehicleZ / m.wheelRadiusScene, 1e-4) && w.rotationX - loadedTop.wheelWorld[i].rotationX < 0) && m.cargoChildOfVehicle && m.cargoVisible && near(m.cargoPosition[2] - m.vehiclePosition[2], loadedTop.cargoPosition[2] - loadedTop.vehiclePosition[2], 1e-4) && near(m.cargoPosition[1], snapshots.invertedReadyLoaded.m.cargoPosition[1], 1e-5), JSON.stringify({ z: s.vehicleZ, rot: m.wheelRotationX }))
  check('轨底送出 UI：轨底送出中/UNDERSIDE、+180°、负 Z 毫米读数、轨底行驶解锁/原货随车固定、占用/行驶、主按钮禁用', u.phase.includes('轨底送出中') && u.phase.includes('UNDERSIDE') && u.angle.includes('+180.0°') && u.position.includes(`${(s.vehicleZ * 180).toFixed(1)} mm`) && u.lock.includes('轨底行驶解锁') && u.lock.includes('原货随车固定') && u.top === '轨顶入口 · 隔离' && u.underside === '轨底侧 · 占用/行驶' && u.primaryDisabled === true && /沿同一根工字轨下方朝 −Z 直线行驶/.test(u.safety) && /反向行驶/.test(u.safety) && u.dataset.state === 'undersideExiting', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('07-underside-exiting-paused.png')
  const exitPausedA = await snap('exitPausedA'); await wait(480); const exitPausedB = await snap('exitPausedB')
  check('轨底行驶中暂停 480 ms：Z、四轮 Z、轮转角与进度完全冻结', exitPausedA.s.state === 'undersideExiting' && exitPausedA.s.vehicleZ === exitPausedB.s.vehicleZ && exitPausedA.s.progress === exitPausedB.s.progress && exitPausedA.m.wheelWorld.every((w, i) => w.z === exitPausedB.m.wheelWorld[i].z && w.rotationX === exitPausedB.m.wheelWorld[i].rotationX) && exitPausedB.u.paused === 'true', JSON.stringify({ z1: exitPausedA.s.vehicleZ, z2: exitPausedB.s.vehicleZ }))
  await click('[data-flip-pause]'); await waitFor(async () => (await state())?.state === 'undersideOut', 25000, 'undersideOut parked'); await wait(80)
  a = await snap('undersideOutLoaded'); ({ s, m, u } = a)
  check('轨底远端停稳：Z=-3.27（-588.6 mm）、+180°、解锁、无警告、轨底占用/回程路径使能、轨顶入口隔离', s.state === 'undersideOut' && near(s.vehicleZ, -3.27, 1e-6) && s.angleDeg === 180 && !s.attached && s.warning === null && s.undersideOccupied && s.undersideReturnPath && !s.topEntryEnabled && s.undersideExitEnabled === false, JSON.stringify({ z: s.vehicleZ, state: s.state }))
  railFixedCheck('轨底远端停稳', m, loadedTop)
  undersideCheck('轨底远端停稳', m, loadedTop)
  check('远端停稳：Rz(π) 倒挂保持、车体 [0,0.69,-3.27]、车头仍 +Z、车顶 −Y，原货随车固定', vectorNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && vectorNear(m.vehiclePosition, [0, 0.69, -3.27], 1e-5) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [0, -1, 0], 1e-6) && m.cargoChildOfVehicle && m.cargoVisible && near(m.cargoPosition[1], snapshots.invertedReadyLoaded.m.cargoPosition[1], 1e-5) && near(m.cargoPosition[2] - m.vehiclePosition[2], loadedTop.cargoPosition[2] - loadedTop.vehiclePosition[2], 1e-4) && near(m.wheelRotationX[0] - loadedTop.wheelRotationX[0], -3.27 / m.wheelRadiusScene, 1e-4), JSON.stringify({ vehicle: m.vehiclePosition, cargo: m.cargoPosition, rot: m.wheelRotationX }))
  check('远端四轮与整车均在单根 1720 mm 轨 Z 范围 [-4.7778,4.7778] 内，整车已离开翻转扫掠区 [-1.28,1.28] 且四轮仍在轨底高度', m.railZRange[0] === -1720 / 360 && m.railZRange[1] === 1720 / 360 && m.wheelWorld.every((w) => w.z >= m.railZRange[0] && w.z <= m.railZRange[1] && near(w.y, 0.362, 1e-5)) && m.vehicleParkedZRange[0] >= m.railZRange[0] && m.vehicleParkedZRange[1] < m.layout.rotatingSweepZRange[0], JSON.stringify({ wheelsZ: m.wheelWorld.map((w) => w.z), rail: m.railZRange, parked: m.vehicleParkedZRange }))
  check('轨底远端 UI：轨底远端停稳/UNDERSIDE、+180°、-588.6 mm、轨底行驶解锁、占用/行驶、主按钮“轨底 +Z 回座”、配置禁用', u.phase.includes('轨底远端停稳') && u.phase.includes('UNDERSIDE') && u.angle.includes('+180.0°') && u.position.includes('-588.6 mm') && u.lock.includes('轨底行驶解锁') && u.primary.includes('轨底 +Z 回座') && u.primaryDisabled === false && u.underside === '轨底侧 · 占用/行驶' && u.top === '轨顶入口 · 隔离' && u.directionDisabled === true && u.loadDisabled === true && u.dataset.state === 'undersideOut', JSON.stringify({ ...u, rootText: undefined }))
  check('远端提示：倒挂整车仍在同一根工字轨下方、贴合上翼缘下表面，必须先轨底回座再收车逆序', /仍在同一根工字轨下方/.test(u.safety) && /车轮贴合上翼缘下表面/.test(u.safety) && /先“轨底回座”/.test(u.safety) && /停稳后才可“收车锁定”/.test(u.safety), u.safety)
  await top(); await shot('08-underside-out-loaded.png')

  // 06 真实回座，暂停在途中；继续回座停稳后收车锁定，再逆序带车回轨顶。
  await click('[data-flip-primary]'); await waitFor(async () => { const p = await state(); return p?.state === 'undersideReturning' && p.vehicleZ > -2.9 }, 20000, 'undersideReturning moving back')
  await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'paused during return'); await wait(80)
  a = await snap('undersideReturning'); ({ s, m, u } = a)
  check('轨底回座中：沿 +Z 返回（-3.27<Z<0）、尚未锁定、角度仍 +180°、无警告、暂停冻结', s.state === 'undersideReturning' && s.vehicleZ < 0 && s.vehicleZ > -3.27 && s.angleDeg === 180 && !s.attached && s.warning === null && s.paused === true && vectorNear(m.vehiclePosition, [0, 0.69, s.vehicleZ], 1e-5) && vectorNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5), JSON.stringify({ z: s.vehicleZ, angle: s.angleDeg, attached: s.attached }))
  railFixedCheck('轨底回座中', m, loadedTop)
  undersideCheck('轨底回座中', m, loadedTop)
  check('回座中四轮轮转 Δθ=(+Δz)/R 为正（沿 +Z 回座），货物仍随原车倒挂固定可见', m.wheelWorld.every((w, i) => near(w.rotationX - snapshots.undersideOutLoaded.m.wheelWorld[i].rotationX, (s.vehicleZ + 3.27) / m.wheelRadiusScene, 1e-4) && w.rotationX - snapshots.undersideOutLoaded.m.wheelWorld[i].rotationX > 0) && m.cargoChildOfVehicle && m.cargoVisible && near(m.cargoPosition[1], snapshots.invertedReadyLoaded.m.cargoPosition[1], 1e-5), JSON.stringify({ z: s.vehicleZ, rot: m.wheelRotationX }))
  check('轨底回座 UI：轨底回座中/UNDERSIDE、+180°、负 Z 毫米读数、轨底行驶解锁、占用/行驶、主按钮禁用', u.phase.includes('轨底回座中') && u.phase.includes('UNDERSIDE') && u.angle.includes('+180.0°') && u.position.includes(`${(s.vehicleZ * 180).toFixed(1)} mm`) && u.lock.includes('轨底行驶解锁') && u.underside === '轨底侧 · 占用/行驶' && u.primaryDisabled === true && /沿工字轨下方朝 \+Z 返回座口/.test(u.safety) && u.dataset.state === 'undersideReturning', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('09-underside-returning.png')
  await click('[data-flip-pause]'); await waitFor(async () => { const p = await state(); return p?.state === 'invertedFree' && p.vehicleZ === 0 }, 25000, 'invertedFree after return'); await wait(80)
  a = await snap('invertedFreeReturned'); ({ s, m, u } = a)
  check('回座停稳：Z=0、仍解锁、+180°、无警告；四轮贴回同一根轨上翼缘下表面，轮转回到 180° 初值，车货仍倒挂可见', s.state === 'invertedFree' && near(s.vehicleZ, 0, 1e-9) && !s.attached && s.angleDeg === 180 && s.warning === null && undersideCheck('回座停稳', m, loadedTop) && m.wheelWorld.every((w, i) => near(w.rotationX, snapshots.invertedReadyLoaded.m.wheelWorld[i].rotationX, 1e-4)) && m.cargoChildOfVehicle && m.cargoVisible, JSON.stringify({ z: s.vehicleZ, attached: s.attached }))
  check('回座停稳 UI：轨底解锁/UNDERSIDE、主按钮改为“收车 · 夹持锁定”（不重复送出）、轨底待命/可送出、解锁态', u.phase.includes('轨底解锁') && u.primary.includes('收车 · 夹持锁定') && u.primaryDisabled === false && u.underside === '轨底侧 · 待命/可送出' && u.top === '轨顶入口 · 隔离' && u.lock.includes('轨底行驶解锁') && u.dataset.state === 'invertedFree', JSON.stringify({ ...u, rootText: undefined }))
  await click('[data-flip-primary]'); await waitFor(async () => (await state())?.attached === true, 5000, 'ATTACH relock'); await wait(80)
  a = await snap('collectedLoaded'); ({ s, m, u } = a)
  check('收车锁定：同一车重新夹持，状态 invertedReady/Z=0/+180°/无警告，仍倒挂 y=0.69，车货为原节点且可见，轨道固定', s.state === 'invertedReady' && s.attached && s.vehicleZ === 0 && s.angleDeg === 180 && s.warning === null && m.mountedToRig && vectorNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && undersideCheck('收车锁定', m, loadedTop) && m.cargoChildOfVehicle && m.cargoVisible, JSON.stringify({ state: s.state, mounted: m.mountedToRig, vehicle: m.vehiclePosition }))
  railFixedCheck('收车锁定', m, loadedTop)
  check('收车锁定 UI：轨底到位/UNDERSIDE、夹持锁定、轨底座口锁定、主按钮改为“逆序回转 · 回轨顶侧”', u.phase.includes('轨底到位') && u.lock.includes('夹持锁定') && u.underside === '轨底侧 · 座口锁定' && u.top === '轨顶入口 · 隔离' && u.primary.includes('逆序回转 · 回轨顶侧') && u.primaryDisabled === false && u.dataset.state === 'invertedReady', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('10-reattached-underside.png')
  await click('[data-flip-primary]'); await waitFor(async () => (await state())?.state === 'returning', 8000, 'returning with vehicle'); await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'paused during reverse')
  let back90 = await evaluate(`(() => { const p = window.__flipTrackApp; const s = p.state; if (!p.info().paused || s.state !== 'returning' || s.progress > 0.5) return { ok: false, state: s.state, progress: s.progress }; const dt = (0.5 - s.progress) * s.config.returnDuration; const next = p.advance(Math.max(0, dt)); return { ok: true, dt, state: next.state, angle: next.angleDeg }; })()`)
  if (!back90.ok) {
    // 极慢或极快帧率下若已越过 90°，用同一公开状态机确定性重建载车倒挂→收车→逆序 90°（暂停态）。
    await evaluate(`(() => { const p = window.__flipTrackApp; p.reset(); p.setPaused(true); for (const a of ['START_FLIP']) p.dispatch(a); p.advance(2.8); p.dispatch('RELEASE'); p.dispatch('DRIVE'); p.advance(1.6); p.dispatch('RETURN'); p.advance(1.6); p.dispatch('ATTACH'); p.dispatch('RETURN_FLIP'); p.advance(1.4); })()`)
    await wait(80); back90 = { ok: true, state: (await state()).state, angle: (await state()).angleDeg, fallback: true }
  }
  a = await snap('reverse90Carried'); ({ s, m, u } = a)
  check('逆序带车 90°：状态 returning、角度≈+90°、仍夹持、无警告，Rz(+π/2) 四元数 [0,0,0.7071,0.7071]', s.state === 'returning' && near(s.angleDeg, 90, 0.03) && s.attached && s.warning === null && m.mountedToRig && near(m.rigQuaternion[0], 0, 1e-8) && near(m.rigQuaternion[1], 0, 1e-8) && near(m.rigQuaternion[2], Math.SQRT1_2, 1e-5) && near(m.rigQuaternion[3], Math.SQRT1_2, 1e-5), JSON.stringify({ angle: s.angleDeg, q: m.rigQuaternion, fallback: !!back90.fallback }))
  railFixedCheck('逆序回转 90°', m, loadedTop)
  check('逆序带车 90°：车体原点回到 +X 侧 [0.345,0.345,0]、车头仍 +Z、车顶 −X；四轮与货物为同一刚体绕轴回到 90° 轨迹', vectorNear(m.vehiclePosition, [0.345, 0.345, 0], 2e-5) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [-1, 0, 0], 1e-6) && m.wheelWorld.every((w, i) => vectorNear([w.x, w.y, w.z], orbit(loadedTop.wheelWorld[i], Math.PI / 2), 2e-5)) && vectorNear(m.cargoPosition, orbit(loadedTop.cargoPosition, Math.PI / 2), 1e-4) && m.cargoChildOfVehicle && m.cargoVisible, JSON.stringify({ vehicle: m.vehiclePosition, cargo: m.cargoPosition, wheels: m.wheelWorld }))
  check('逆序回转 UI：逆序回转中/RETURN、+90.0° Rz(+θ)、夹持锁定、轨顶入口隔离、轨底侧隔离、主按钮禁用、暂停', u.phase.includes('逆序回转中') && u.phase.includes('RETURN') && u.angle.includes('+90.0°') && u.angle.includes('Rz(+θ)') && u.lock.includes('夹持锁定') && u.top === '轨顶入口 · 隔离' && u.underside === '轨底侧 · 隔离' && u.primaryDisabled === true && u.paused === 'true' && /工字轨保持固定/.test(u.safety) && /车头方向不变/.test(u.safety) && u.dataset.state === 'returning', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('11-reverse-carry-90deg.png')
  await click('[data-flip-pause]'); await waitFor(async () => (await state())?.state === 'topReady', 25000, 'returned topReady'); await wait(80)
  a = await snap('returnedTopLoaded'); ({ s, m, u } = a)
  check('逆序回转完成：回轨顶 +0°/Z=0/夹持/无警告/六次命令；车体、四轮、货物全部回初值，轮转整程归零，仍贴合下翼缘上表面', s.state === 'topReady' && near(s.angleDeg, 0, 1e-6) && s.vehicleZ === 0 && s.attached && s.warning === null && s.commandCount === 6 && m.mountedToRig && vectorNear(m.rigQuaternion, [0, 0, 0, 1], 1e-5) && near(m.rigRotationZ, 0, 1e-5) && vectorNear(m.vehiclePosition, [0, 0, 0], 1e-5) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [0, 1, 0], 1e-6) && m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-5 && m.wheelWorld.every((w, i) => vectorNear([w.x, w.y, w.z], [loadedTop.wheelWorld[i].x, loadedTop.wheelWorld[i].y, loadedTop.wheelWorld[i].z], 1e-4) && near(w.rotationX, loadedTop.wheelWorld[i].rotationX, 1e-4)) && vectorNear(m.cargoPosition, loadedTop.cargoPosition, 1e-4) && m.cargoChildOfVehicle && m.cargoVisible, JSON.stringify({ state: s.state, angle: s.angleDeg, vehicle: m.vehiclePosition, cargo: m.cargoPosition, q: m.rigQuaternion, count: s.commandCount }))
  railFixedCheck('逆序回顶停稳', m, loadedTop)
  check('回顶 UI：轨顶就绪/TOP、+0.0°、0.0 mm、夹持锁定/原货随车固定、可入料、主按钮复位为翻转 +180° · 正向、配置恢复可用', u.phase.includes('轨顶就绪') && u.phase.includes('TOP') && u.angle.includes('+0.0°') && u.position.includes('0.0 mm') && u.lock.includes('夹持锁定') && u.lock.includes('原货随车固定') && u.top === '轨顶入口 · 可入料' && u.underside === '轨底侧 · 待命' && u.primary.includes('翻转 +180° · 正向') && u.primaryDisabled === false && u.directionDisabled === false && u.loadDisabled === false && u.warning === null && u.paused === 'false' && u.dataset.state === 'topReady', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('12-returned-top-loaded.png')

  // 07 运行中暂停后复位：状态/角度/轮转/警告/命令数/暂停/自动全部回确定初态。
  await click('[data-flip-primary]'); await waitFor(async () => (await state())?.state === 'flipping', 6000, 'second flip for reset')
  await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'paused before reset')
  await evaluate('window.__flipTrackApp.advance(0.8)'); await wait(60); s = await state()
  check('复位前处于暂停的翻转中且已推进到非零角', s.state === 'flipping' && s.angleDeg > 0 && s.angleDeg < 180 && s.paused === true, JSON.stringify({ state: s.state, angle: s.angleDeg }))
  await click('[data-flip-reset]'); await wait(100)
  a = await snap('resetLoaded'); ({ s, m, u } = a)
  check('翻转中复位：状态/角度/Z/警告/命令数清零，解除暂停并回轨顶原姿态，车轮与货物回初值、轨道固定', s.state === 'topReady' && s.angleDeg === 0 && s.vehicleZ === 0 && s.warning === null && s.commandCount === 0 && s.attached && m.mountedToRig && m.railCount === 1 && m.railPoseUnchanged && vectorNear(m.rigQuaternion, [0, 0, 0, 1], 1e-9) && vectorNear(m.vehiclePosition, [0, 0, 0], 1e-9) && m.wheelWorld.every((w, i) => vectorNear([w.x, w.y, w.z], [loadedTop.wheelWorld[i].x, loadedTop.wheelWorld[i].y, loadedTop.wheelWorld[i].z], 1e-6) && near(w.rotationX, loadedTop.wheelWorld[i].rotationX, 1e-6)) && vectorNear(m.cargoPosition, loadedTop.cargoPosition, 1e-6) && u.paused === 'false' && u.autoPressed === 'false' && u.warning === null && u.phase.includes('轨顶就绪') && u.primary.includes('翻转 +180° · 正向') && u.dataset.state === 'topReady', JSON.stringify({ state: s.state, count: s.commandCount, paused: u.paused, q: m.rigQuaternion }))

  // 08 真实点击反向按钮重建实例；再真实点击空载按钮重建。旧实例释放，页面始终仅一个 canvas。
  await top(); const oldBeforeReverse = await info()
  await click('[data-flip-direction="-1"]')
  await waitFor(async () => { const p = await info(), q = await ui(); return p?.instanceId !== initialId && q?.dataset.direction === '-1' && q.dataset.sceneReady === 'true' }, 20000, 'reverse config rebuild')
  const newReverse = await info(); await wait(100)
  check('点击反向 −180°：重建新实例 ID，旧轨道已替换、只有一个 canvas 且新轨道/画布在线', oldBeforeReverse.instanceId === initialId && newReverse.instanceId !== initialId && newReverse.trackPresent && newReverse.canvasAttached && (await ui()).canvasCount === 1, JSON.stringify({ old: oldBeforeReverse, new: newReverse }))
  a = await snap('reverseLoadedTop'); ({ s, m, u } = a)
  const reverseBase = m
  check('反向载车初态：direction=-1、+0°、Z=0、载车固定、无警告、零命令，单根固定轨且四轮在下翼缘上表面', s.state === 'topReady' && s.direction === -1 && s.loaded === true && s.angleDeg === 0 && s.warning === null && s.commandCount === 0 && s.attached && m.railCount === 1 && m.railPoseUnchanged && m.cargoVisible && m.cargoChildOfVehicle && m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-5 && m.wheelWorld.every((w) => near(w.y, 0.328, 1e-5) && near(w.bottomY, 0.135, 1e-5)), JSON.stringify({ state: s.state, direction: s.direction, vehicle: m.vehiclePosition }))
  check('反向初态 UI：翻转 −180° · 反向、反向按钮选中、Rz(−θ) 标注、可配置', u.dataset.direction === '-1' && u.reversePressed === 'true' && u.directionPressed === 'false' && u.loadedPressed === 'true' && u.primary.includes('翻转 −180° · 反向') && u.primaryDisabled === false && u.angle.includes('Rz(−θ)') && u.config === '载车 · 带货 · 反向 −180°' && u.directionDisabled === false && u.loadDisabled === false, JSON.stringify({ ...u, rootText: undefined }))
  const reverseId = newReverse.instanceId, oldBeforeEmpty = newReverse
  await click('[data-flip-load="false"]')
  await waitFor(async () => { const p = await info(), q = await ui(); return p?.instanceId !== reverseId && q?.dataset.loaded === 'false' && q.dataset.sceneReady === 'true' }, 20000, 'empty config rebuild')
  const newEmpty = await info(); await wait(100)
  check('点击空载 · 空车翻转：再次独立重建新实例 ID，旧轨道替换、只有一个 WebGL canvas', oldBeforeEmpty.instanceId === reverseId && newEmpty.instanceId !== reverseId && newEmpty.trackPresent && newEmpty.canvasAttached && (await ui()).canvasCount === 1, JSON.stringify({ old: oldBeforeEmpty, new: newEmpty }))
  a = await snap('reverseEmptyTop'); ({ s, m, u } = a)
  const reverseEmptyBase = m
  check('反向空载初态：真实车仍在轨、四轮在下翼缘上表面、原货物节点保留但隐藏；loaded=false/direction=-1、无货可锁', s.loaded === false && s.direction === -1 && s.cargoSecured === false && s.cargoWithVehicle === false && s.angleDeg === 0 && s.attached && m.cargoChildOfVehicle && m.cargoVisible === false && m.wheelWorld.length === 4 && m.wheelWorld.every((w) => near(w.y, 0.328, 1e-5) && near(w.bottomY, 0.135, 1e-5)) && m.railCount === 1 && m.railPoseUnchanged && m.mountedToRig, JSON.stringify({ visible: m.cargoVisible, child: m.cargoChildOfVehicle, loaded: s.loaded }))
  check('反向空载 UI：空载 · 空车 · 反向 −180°、夹持锁定/空车 · 无货、空载按钮选中、主按钮翻转 −180° · 反向', u.config === '空载 · 空车 · 反向 −180°' && u.lock.includes('夹持锁定') && u.lock.includes('空车 · 无货') && u.emptyPressed === 'true' && u.loadedPressed === 'false' && u.reversePressed === 'true' && u.primary.includes('翻转 −180° · 反向') && u.primaryDisabled === false && u.underside === '轨底侧 · 待命' && u.top === '轨顶入口 · 可入料', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('13-reverse-empty-top.png')

  // 09 反向空载自动演示：真实 RAF 跑完整轮；中途暂停确定采 −90° 刚体证据，再恢复自动到结束。
  await click('[data-flip-auto]'); await waitFor(async () => (await state())?.state === 'flipping', 10000, 'auto reverse flipping')
  await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === true, 3000, 'pause auto reverse flip'); await wait(60)
  s = await state(); let neg90
  if (s.state === 'flipping' && s.progress <= 0.5) { neg90 = await evaluate(`(() => { const p = window.__flipTrackApp; const s = p.state; const dt = (0.5 - s.progress) * s.config.flipDuration; const next = p.advance(Math.max(0, dt)); return { ok: true, state: next.state, angle: next.angleDeg }; })()`); await wait(80) }
  else { await evaluate(`(() => { const p = window.__flipTrackApp; p.reset(); p.setPaused(true); p.dispatch('START_FLIP'); p.advance(1.4); })()`); await wait(80); neg90 = { ok: true, fallback: true, state: (await state()).state, angle: (await state()).angleDeg } }
  a = await snap('reverseEmpty90'); ({ s, m, u } = a)
  check('反向空载翻转 −90°：绕同一纵向 Z 轴 Rz(−π/2)，q=[0,0,-0.7071,0.7071]、rigRotationZ=−π/2、仍 mountedToRig', neg90.ok && s.state === 'flipping' && near(s.angleDeg, -90, 0.03) && near(m.rigQuaternion[0], 0, 1e-8) && near(m.rigQuaternion[1], 0, 1e-8) && near(m.rigQuaternion[2], -Math.SQRT1_2, 1e-5) && near(m.rigQuaternion[3], Math.SQRT1_2, 1e-5) && near(m.rigRotationZ, -Math.PI / 2, 1e-5) && m.mountedToRig, JSON.stringify({ angle: s.angleDeg, q: m.rigQuaternion, rz: m.rigRotationZ, fallback: !!neg90.fallback }))
  railFixedCheck('反向空载 −90°', m, reverseEmptyBase)
  check('反向空载 −90°：车体经 −X 侧到 [-0.345,0.345,0]、Z=0，车头仍 +Z、车顶朝 +X；四轮按初态 Rz(−90°) 圆周运动且半径守恒', vectorNear(m.vehiclePosition, [-0.345, 0.345, 0], 2e-5) && near(m.vehiclePosition[2], 0, 1e-9) && vectorNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vectorNear(m.vehicleUpWorld, [1, 0, 0], 1e-6) && m.wheelWorld.every((w, i) => vectorNear([w.x, w.y, w.z], orbit(reverseEmptyBase.wheelWorld[i], -Math.PI / 2), 2e-5) && near(Math.hypot(w.x, w.y - 0.345), Math.hypot(reverseEmptyBase.wheelWorld[i].x, reverseEmptyBase.wheelWorld[i].y - 0.345), 1e-5) && near(w.z, reverseEmptyBase.wheelWorld[i].z, 1e-5)), JSON.stringify({ vehicle: m.vehiclePosition, up: m.vehicleUpWorld, wheels: m.wheelWorld }))
  check('反向空载 −90°：货物仍为原车子节点并随刚体 Rz(−90°) 转动，但 cargoVisible=false、不声称有货', m.cargoChildOfVehicle && m.cargoVisible === false && vectorNear(m.cargoPosition, orbit(reverseEmptyBase.cargoPosition, -Math.PI / 2), 1e-4) && s.cargoWithVehicle === false && s.cargoSecured === false, JSON.stringify({ cargo: m.cargoPosition, visible: m.cargoVisible }))
  check('反向空载 −90° UI：翻转中/ROLL、−90.0° Rz(−θ)、夹持锁定/空车 · 无货、空载反向配置、主按钮与配置禁用', u.phase.includes('翻转中') && u.phase.includes('ROLL') && u.angle.includes('−90.0°') && u.angle.includes('Rz(−θ)') && u.lock.includes('夹持锁定') && u.lock.includes('空车 · 无货') && u.config === '空载 · 空车 · 反向 −180°' && u.primaryDisabled === true && u.directionDisabled === true && u.loadDisabled === true && u.paused === 'true' && u.dataset.state === 'flipping', JSON.stringify({ ...u, rootText: undefined }))
  await top(); await shot('14-reverse-empty-90deg.png')
  let inf = await info()
  if (inf.paused) { await click('[data-flip-pause]'); await waitFor(async () => (await info()).paused === false, 3000, 'resume auto flip') }
  inf = await info()
  if (!inf.auto) { await click('[data-flip-auto]'); await waitFor(async () => (await info()).auto === true, 3000, 're-enable auto for remaining cycle') }
  const visited = [(await state()).state]; const autoStart = Date.now(); let lastState = visited[0]
  while (Date.now() - autoStart < 110000) {
    const p = await state(), current = await info()
    if (p.state !== lastState) { visited.push(p.state); lastState = p.state }
    if (!current.auto && p.state === 'topReady' && visited.length > 1) break
    await wait(140)
  }
  report.autoReverseEmpty = { visited, wallMs: Date.now() - autoStart }
  a = await snap('autoReverseEmptyDone'); ({ s, m, u } = a)
  check('反向空载自动演示真实跑完整轮：翻转→放车→轨底送出→回座→收车→逆序回转→停轨顶；全程仍单轨固定', ['flipping', 'invertedReady', 'invertedFree', 'undersideExiting', 'undersideOut', 'undersideReturning', 'returning', 'topReady'].every((x) => visited.includes(x)) && s.state === 'topReady' && near(s.angleDeg, 0, 1e-6) && s.vehicleZ === 0 && s.attached && s.warning === null && s.commandCount === 6 && s.loaded === false && s.direction === -1 && u.autoPressed === 'false' && u.warning === null && m.railCount === 1 && m.railPoseUnchanged, JSON.stringify({ visited, wallMs: Date.now() - autoStart, count: s.commandCount, state: s.state }))
  check('自动一轮结束：空车四轮回轨顶下翼缘上表面 y=0.135、无货可见、原车仍 mountedToRig、主按钮可再翻转 −180° 反向', m.wheelWorld.every((w) => near(w.y, 0.328, 1e-5) && near(w.bottomY, 0.135, 1e-5)) && m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-5 && !m.cargoVisible && m.cargoChildOfVehicle && m.mountedToRig && vectorNear(m.vehiclePosition, [0, 0, 0], 1e-5) && vectorNear(m.rigQuaternion, [0, 0, 0, 1], 1e-5) && u.primary.includes('翻转 −180° · 反向') && u.primaryDisabled === false && u.phase.includes('轨顶就绪') && u.lock.includes('夹持锁定') && u.lock.includes('空车 · 无货') && u.config === '空载 · 空车 · 反向 −180°', JSON.stringify({ vehicle: m.vehiclePosition, primary: u.primary }))
  await wait(850); const afterAuto = await state()
  check('自动演示结束等待 850 ms 后保持轨顶，不重复运行或增命令', afterAuto.state === 'topReady' && afterAuto.commandCount === 6 && afterAuto.angleDeg === 0 && (await info()).auto === false, JSON.stringify({ state: afterAuto.state, count: afterAuto.commandCount }))
  await top(); await shot('15-auto-reverse-empty-complete.png')

  // 10 760×900：无横向溢出、3D 可用、主操作可点；切页卸载清理旧实例，再进入为全新默认单轨实例。
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(650)
  const narrow = await ui()
  check('760×900 窄视口：无横向溢出，画布/根节点在视口内且保持可用尺寸、单 canvas', narrow.innerWidth === 760 && narrow.scrollWidth <= 761 && narrow.canvasCount === 1 && narrow.canvasRect && narrow.canvasRect.w >= 500 && narrow.canvasRect.h >= 380 && narrow.rootRect.x >= 0 && narrow.rootRect.x + narrow.rootRect.w <= 760.5, JSON.stringify({ innerWidth: narrow.innerWidth, scrollWidth: narrow.scrollWidth, root: narrow.rootRect, canvas: narrow.canvasRect }))
  await top(); await shot('16-narrow-760x900.png')
  await click('[data-flip-primary]'); await waitFor(async () => (await state())?.state === 'flipping', 8000, 'narrow primary works')
  check('760×900 下真实点击下一步可开始翻转（空载反向）', (await state()).state === 'flipping' && (await state()).direction === -1 && (await state()).loaded === false && (await ui()).paused === 'false', JSON.stringify({ state: (await state()).state }))
  await click('[data-flip-reset]'); await waitFor(async () => (await state())?.state === 'topReady', 4000, 'narrow reset'); await wait(80)
  check('760×900 复位后回轨顶就绪且保留空载反向配置', (await state()).state === 'topReady' && (await state()).angleDeg === 0 && (await ui()).dataset.state === 'topReady')
  await top(); const leaving = await info(); await evaluate('window.__previousFlipProbe = window.__flipTrackApp')
  await click('button.nav-btn', 0)
  await waitFor(async () => !(await evaluate('!!document.querySelector("[data-flip-track-view]")')) && !(await evaluate('location.hash === "#/flip"')), 12000, 'leave flip page')
  const gone = await evaluate('window.__previousFlipProbe.info()')
  check('切换到其它页面：翻转轨卸载，RAF/观察器/控制器/场景释放，canvas 从 DOM 移除', gone.disposed && !gone.trackPresent && !gone.canvasAttached && gone.instanceId === leaving.instanceId && (await evaluate('document.querySelectorAll("[data-flip-track-view] canvas").length')) === 0, JSON.stringify(gone))
  await click('[aria-label="翻转轨"]')
  await waitFor(async () => { const p = await info(), q = await ui(); return p && p.instanceId !== leaving.instanceId && p.trackPresent && p.renders > 0 && q?.dataset.sceneReady === 'true' }, 25000, 'return to flip page'); await wait(100)
  a = await snap('returnedFromOtherPage'); ({ s, m, u } = a)
  check('从导航重新进入：新实例全新默认初态（载车正向/轨顶等待/无暂停/无警告/零命令/单 canvas/一根固定轨）', s.state === 'topReady' && s.direction === 1 && s.loaded === true && s.angleDeg === 0 && s.vehicleZ === 0 && s.commandCount === 0 && s.warning === null && s.attached && u.paused === 'false' && u.autoPressed === 'false' && u.warning === null && u.primary.includes('翻转 +180° · 正向') && u.canvasCount === 1 && u.dataset.loaded === 'true' && u.dataset.direction === '1' && m.cargoVisible && m.cargoChildOfVehicle && m.mountedToRig && m.railCount === 1 && m.railPoseUnchanged && vectorNear(m.vehiclePosition, [0, 0, 0], 1e-5) && m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-5 && m.wheelWorld.every((w) => near(w.bottomY, 0.135, 1e-5)), JSON.stringify({ state: s.state, dir: s.direction, loaded: s.loaded, count: s.commandCount, canvases: u.canvasCount }))
  await top(); await shot('17-returned-fresh-760x900.png')

  const known = (e) => /ReadPixels|GL Driver Message|SwiftShader|Automatic fallback to software WebGL/i.test(e.text)
  const unexpected = consoleEntries.filter((e) => ['error', 'assert'].includes(e.type) || (e.type.includes('warning') && !known(e)))
  report.unexpectedConsole = unexpected
  check('真实 Edge 过程无未捕获异常', exceptions.length === 0, JSON.stringify(exceptions))
  check('无意外 console error/警告（仅允许 Vite debug 与 SwiftShader 软件渲染性能日志）', unexpected.length === 0 && consoleEntries.filter((e) => ['error', 'assert'].includes(e.type)).length === 0, JSON.stringify(unexpected))
  const failed = checks.filter((c) => !c.passed)
  report.summary = { total: checks.length, passed: checks.length - failed.length, failed: failed.length }
  report.status = failed.length === 0 ? 'passed' : 'failed'
  exitCode = report.status === 'passed' ? 0 : 1
} catch (error) {
  report.error = error?.stack || String(error)
  report.summary = { total: checks.length, passed: checks.filter((c) => c.passed).length, failed: checks.filter((c) => !c.passed).length }
  console.error(error?.stack || error)
} finally {
  report.finishedAt = new Date().toISOString()
  await writeFile(join(evidenceDir, 'browser-report.json'), JSON.stringify(report, null, 2), 'utf8').catch(() => {})
  try { socket?.close() } catch {}
  try { browser?.kill() } catch {}
  try { for (const s of stubSockets) s.destroy() } catch {}
  try { await new Promise((ok) => stub ? stub.close(ok) : ok()) } catch {}
  try { await vite?.close() } catch {}
  try { if (profileDir) await rm(profileDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 }) } catch {}
  console.log(JSON.stringify({ status: report.status, summary: report.summary, error: report.error?.split('\n')[0], failed: checks.filter((c) => !c.passed).map((c) => ({ name: c.name, detail: c.detail })), consoleEntries: consoleEntries.map((e) => ({ type: e.type, text: e.text.slice(0, 240) })), exceptions, screenshots: screenshots.length, autoReverseEmpty: report.autoReverseEmpty }, null, 2))
  process.exitCode = exitCode
}
