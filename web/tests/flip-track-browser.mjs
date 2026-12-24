import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..')
const evidenceDir = resolve(webRoot, '..', 'docs', 'code-changes', 'assets', '2026-12-22-flip-track-single-rail-prototype')
const edgePath = [process.env.RGV_EDGE_PATH, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean).find(existsSync)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const checks = [], consoleEntries = [], exceptions = [], screenshots = [], snapshots = {}
let exitCode = 1, vite, browser, socket, profileDir
const report = { status: 'failed', generatedAt: new Date().toISOString(), browser: edgePath, viewport: { width: 1600, height: 1000, deviceScaleFactor: 1 }, checks, consoleEntries, exceptions, screenshots, snapshots }
function check(name, passed, detail = '') { checks.push({ name, passed: !!passed, detail }); return !!passed }
const near = (a, b, eps = 1e-5) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps
const vecNear = (a, b, eps = 1e-5) => Array.isArray(a) && a.length === b.length && a.every((v, i) => near(v, b[i], eps))
function orbit(source, angleRad, pivotY = 0.345) {
  const p = Array.isArray(source) ? source : [source.x, source.y, source.z]
  const y = p[1] - pivotY, c = Math.cos(angleRad), s = Math.sin(angleRad)
  return [p[0] * c - y * s, pivotY + p[0] * s + y * c, p[2]]
}
function freePort() { return new Promise((ok, fail) => { const s = createNetServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) }) }
let seq = 0
const pending = new Map(), listeners = new Map()
function send(method, params = {}, timeoutMs = 30000) {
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
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  const path = join(evidenceDir, name)
  await writeFile(path, Buffer.from(data, 'base64')); screenshots.push(path)
  const pixels = await evaluate("(()=>{const c=document.querySelector('#viewport canvas');const g=c.getContext('webgl2')||c.getContext('webgl');return {w:c.width,h:c.height,gl:!!g}})()")
  check(`截图 ${name} 有真实 WebGL 画面`, pixels.w > 100 && pixels.h > 100 && pixels.gl, JSON.stringify(pixels))
}
const metrics = () => evaluate('window.flipPreview.getMetrics()')
const state = () => evaluate('window.flipPreview.state')
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
const advance = (sec) => evaluate(`window.flipPreview.advance(${sec})`)
const ui = () => evaluate(`(()=>{const ids=['state-name','state-code','angle','progress','vehicle-z','lock','top-lock','underside-lock','phase-chip','cargo'];const out={};for(const id of ids){const e=document.getElementById(id);out[id]=e.textContent.trim()}const p=document.getElementById('phase-chip');const w=document.getElementById('warning');out.phase=p.dataset.phase;out.warningHidden=w.hidden;out.warningText=w.textContent.trim();out.bodyState=document.body.dataset.state;out.bodyWarning=document.body.dataset.warning;out.bodyAuto=document.body.dataset.auto;out.available=Object.fromEntries([...document.querySelectorAll('[data-action]')].map(b=>[b.dataset.action,b.getAttribute('aria-disabled')==='false']));out.title=document.title;out.text=document.body.innerText;return out})()`)
async function expectState(expected, angle, angleTolerance = 0.05) {
  const s = await state()
  check(`状态=${expected}，转角≈${angle}°`, s.state === expected && Math.abs(s.angleDeg - angle) <= angleTolerance, JSON.stringify({ state: s.state, angle: s.angleDeg, z: s.vehicleZ, warning: s.warning }))
  return s
}
function railFixedCheck(label, m, baseline) {
  check(`${label}：轨道仍唯一且属于 rig，局部姿态不变`, m.railCount === 1 && m.railLengthMm === 1720 && m.railName === 'single-flipping-i-rail' && !m.railParentIsRoot && m.railParentIsRig && !m.railFixed && m.railMovesWithRig && m.railPoseUnchanged && m.uniqueRailMaterials === 1 && vecNear(m.railPosition, [0, -m.pivotY, 0], 1e-9) && vecNear(m.railRotation, [0, 0, 0], 1e-9) && vecNear(m.railWorldPosition, baseline.railWorldPosition, 1e-9) && vecNear(m.railWorldQuaternion, baseline.railWorldQuaternion, 1e-9) && m.railZRange[0] === baseline.railZRange[0] && m.railZRange[1] === baseline.railZRange[1], JSON.stringify({ railCount: m.railCount, length: m.railLengthMm, parentRoot: m.railParentIsRoot, parentRig: m.railParentIsRig, poseUnchanged: m.railPoseUnchanged, worldPos: m.railWorldPosition }))
}
function undersideCheck(label, m, baseline) {
  check(`${label}：倒挂四轮顶面 y=0.555 贴合上翼缘下表面，轮心 0.362，轮对随同一根轨下方移动`, m.wheelContactSurface === 'rail-underside' && m.wheelContactGap <= 1e-5 && m.wheelWorld.length === 4 && m.wheelWorld.every((w, i) => near(w.y, 0.362, 1e-5) && near(w.topY, 0.555, 1e-5) && near(w.topY, m.undersideCeilingY, 1e-5) && near(w.x, -baseline.wheelWorld[i].x, 1e-5) && near(w.z, baseline.wheelWorld[i].localZ + m.vehicleZ, 1e-5)), JSON.stringify({ surface: m.wheelContactSurface, gap: m.wheelContactGap, wheels: m.wheelWorld }))
}

try {
  if (!edgePath) throw new Error('未找到 Edge，可设置 RGV_EDGE_PATH')
  await mkdir(evidenceDir, { recursive: true })
  const port = await freePort()
  vite = await createViteServer({ root: webRoot, logLevel: 'error', appType: 'mpa', server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/.build-tmp/**', '**/.build-tmp*/**', '**/node_modules/**'] } } })
  await vite.listen()
  report.url = `http://127.0.0.1:${port}/flip-track.html`
  const cdpPort = await freePort()
  profileDir = await mkdtemp(join(tmpdir(), 'flip-track-single-rail-edge-'))
  browser = spawn(edgePath, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--hide-scrollbars', '--window-size=1600,1000', '--force-device-scale-factor=1', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  const loaded = new Promise((ok) => { if (!listeners.has('Page.loadEventFired')) listeners.set('Page.loadEventFired', []); listeners.get('Page.loadEventFired').push(ok) })
  await send('Page.navigate', { url: report.url }); await loaded
  await waitFor(() => evaluate('!!window.flipPreview && document.body.dataset.frames > 3'), 30000, 'preview boot')
  report.browserVersion = version.Browser; report.webgl = await evaluate('window.flipPreview.info()')
  check('真实 Edge 使用 WebGL 渲染器（非 2D 假画布）', /WebGL/i.test(report.webgl.renderer || ''), JSON.stringify(report.webgl))
  await evaluate('window.flipPreview.setPaused(true)')

  // 01 轨顶就绪：一根固定轨、原车四轮在下翼缘上表面，默认不自动翻转。
  let m = await metrics(); snapshots.topReady = m
  check('默认轨顶就绪：+0°、Z=0、夹持锁定、无警告、零命令', m.state.state === 'topReady' && m.state.angleDeg === 0 && m.state.vehicleZ === 0 && m.state.attached && m.state.onRail && m.state.railFixed && m.state.warning === null && m.state.commandCount === 0, JSON.stringify(m.state))
  railFixedCheck('轨顶初始', m, m)
   check('初始 rig 位于工字轨截面中心 y=0.345，轨道与小车均为 rig 子节点', vecNear(m.rigPosition, [0, 0.345, 0], 1e-9) && m.mountedToRig && m.railParentIsRig && m.vehiclePositionInRig[1] === -0.345 && m.rigRollAxis.every((v, i) => v === [0, 0, 1][i]) && vecNear(m.rigQuaternion, [0, 0, 0, 1], 1e-9))
  check('初始四轮在下翼缘上表面 y=0.135：轮心 0.328、半径 0.193、x=±0.24、z=±0.66', m.wheelWorld.length === 4 && m.wheelWorld.every((w) => near(w.y, 0.328, 1e-5) && near(w.bottomY, 0.135, 1e-5) && near(w.topY, 0.521, 1e-5) && near(Math.abs(w.x), 0.24, 1e-5) && near(Math.abs(w.z), 0.66, 1e-5)) && near(m.wheelBase, 1.32, 1e-6) && near(m.wheelRadiusScene, 0.193, 1e-6), JSON.stringify(m.wheelWorld))
  check('初始轮轨接触：surface=rail-top，间隙≈0；车体原点 [0,0,0]、车头 +Z、车顶 +Y', m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-6 && vecNear(m.vehiclePosition, [0, 0, 0], 1e-9) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-6) && vecNear(m.vehicleUpWorld, [0, 1, 0], 1e-6))
  check('初始货物是原车子节点、可见且位于车体上方', m.cargoChildOfVehicle && m.cargoVisible && m.state.cargoSecured && m.state.cargoWithVehicle && m.cargoPosition[1] > m.vehiclePosition[1] + 0.7, JSON.stringify(m.cargoPosition))
  let u = await ui(); snapshots.uiTopReady = u
  check('初始 UI：轨顶就绪/TOP、0.0°/0%/0.00 Z、夹持锁定、轨顶入口可入料、轨底侧待命、警告隐藏', u['state-name'] === '轨顶就绪' && u['state-code'] === 'topReady' && u.phase === 'top' && u['phase-chip'] === 'TOP' && u.angle === '0.0°' && u.progress === '0%' && u['vehicle-z'] === '0.00 Z' && u.lock === '演示夹持锁定' && u['top-lock'] === '可入料' && u['underside-lock'] === '轨底侧 · 待命' && u.warningHidden && u.bodyState === 'topReady' && u.bodyWarning === 'false', JSON.stringify({ ...u, text: undefined }))
  check('独立页全部可见文案无上层/下层/上下层/活动托轨/第二根回流轨/托轨旧词', u.title.includes('单轨翻转') && !['上层', '下层', '上下层', '活动托轨', '托轨', '第二根回流轨', 'RETURN_CRADLE'].some((word) => u.text.includes(word)), u.text.slice(0, 240))
  check('初始仅 START_FLIP 可用（RESET 不计入 action 网格）', u.available.START_FLIP === true && ['RELEASE', 'DRIVE', 'RETURN', 'ATTACH', 'RETURN_FLIP'].every((a) => u.available[a] === false), JSON.stringify(u.available))
  await shot('01-top-ready.png')
  await advance(1.0); let s = await state()
  check('空闲 1 秒保持等待，不自动翻转', s.state === 'topReady' && s.angleDeg === 0 && s.vehicleZ === 0 && s.commandCount === 0)

  // 02 真实按钮启动，绕纵向 Z 轴滚到 90°。
  await click('[data-action="START_FLIP"]'); await expectState('flipping', 0)
  await advance(1.4); s = await expectState('flipping', 90, 0.1); m = await metrics(); snapshots.roll90 = m
  railFixedCheck('翻转 90°', m, snapshots.topReady)
  check('翻转 90°：唯一 rig 绕 Z 轴 Rz(+90°)，q=[0,0,0.7071,0.7071]，小车仍刚性挂在 rig、车体局部不另旋转', m.mountedToRig && vecNear(m.rigQuaternion, [0, 0, Math.SQRT1_2, Math.SQRT1_2], 1e-4) && near(m.rigRotationZ, Math.PI / 2, 1e-4) && m.rigRollAxis.every((v, i) => v === [0, 0, 1][i]) && vecNear(m.vehicleLocalQuaternion, [0, 0, 0, 1], 1e-9), JSON.stringify({ q: m.rigQuaternion, rz: m.rigRotationZ }))
  check('翻转 90°：车体原点 [0.345,0.345,0]（经 +X 侧），车头仍 +Z、车顶朝 −X', vecNear(m.vehiclePosition, [0.345, 0.345, 0], 1e-4) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [-1, 0, 0], 1e-5), JSON.stringify({ vehicle: m.vehiclePosition, forward: m.vehicleForwardWorld, up: m.vehicleUpWorld }))
  check('翻转 90°：四轮随车绕同一纵向轴圆周运动，轮心到轴半径守恒且世界位置等于初态 Rz(+90°) 的刚体变换', m.wheelWorld.every((w, i) => vecNear([w.x, w.y, w.z], orbit(snapshots.topReady.wheelWorld[i], Math.PI / 2), 1e-4) && near(Math.hypot(w.x, w.y - 0.345), Math.hypot(snapshots.topReady.wheelWorld[i].x, snapshots.topReady.wheelWorld[i].y - 0.345), 1e-4) && near(w.z, snapshots.topReady.wheelWorld[i].z, 1e-4)), JSON.stringify(m.wheelWorld))
  check('翻转 90°：货物仍是原车子节点、可见，并与车体同一刚体绕轴等半径圆周运动', m.cargoChildOfVehicle && m.cargoVisible && vecNear(m.cargoPosition, orbit(snapshots.topReady.cargoPosition, Math.PI / 2), 1e-4) && near(m.cargoPosition[2], snapshots.topReady.cargoPosition[2], 1e-4), JSON.stringify(m.cargoPosition))
  check('翻转中入口/轨底出口均隔离、仍夹持锁定、无警告，翻转途中不声称轮轨接触', !m.state.topEntryEnabled && !m.state.undersideExitEnabled && m.state.attached && m.state.warning === null && m.wheelContactSurface === null)
  u = await ui()
  check('翻转中 UI：翻转中/ROLL、90.0°、50%、夹持锁定、轨顶入口隔离、RELEASE/DRIVE 不可用', u['state-name'] === '翻转中' && u.phase === 'flipping' && u['phase-chip'] === 'ROLL' && u.angle === '90.0°' && u.progress === '50%' && u.lock === '演示夹持锁定' && u['top-lock'] === '隔离 · 禁止通车' && u.available.START_FLIP === false && u.available.RELEASE === false && u.available.DRIVE === false && u.bodyState === 'flipping', JSON.stringify({ ...u, text: undefined }))
  await shot('02-flip-90deg.png')

  // 03 180° 倒挂到位：车体在轨下方、四轮贴上翼缘下表面。
  await advance(1.4); s = await expectState('invertedReady', 180, 0.1); m = await metrics(); snapshots.invertedReady = m
  railFixedCheck('翻转 180° 到位', m, snapshots.topReady)
  check('180° 到位：Rz(+180°) q=[0,0,1,0]、rigRotationZ=π；车体原点 [0,0.69,0]，车顶朝 −Y，车头仍 +Z 不调头不镜像', vecNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && near(m.rigRotationZ, Math.PI, 1e-5) && vecNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && m.mountedToRig, JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition, up: m.vehicleUpWorld, forward: m.vehicleForwardWorld }))
  undersideCheck('180° 到位', m, snapshots.topReady)
  check('180° 车体位于工字轨下方侧：货物仍在原车内并翻到车体下方、低于轨底面 y=0.02，货物可见且固定', m.cargoChildOfVehicle && m.cargoVisible && m.state.cargoSecured && m.cargoPosition[1] < m.vehiclePosition[1] - 0.7 && m.cargoPosition[1] < m.railBottomSurfaceY && near(m.railBottomSurfaceY, 0.02, 1e-6) && vecNear(m.cargoPosition, orbit(snapshots.topReady.cargoPosition, Math.PI), 1e-4), JSON.stringify({ cargo: m.cargoPosition, railBottom: m.railBottomSurfaceY }))
  check('180° 到位状态：attached、vehicleZ=0、无警告、轨底占用；上翼缘下表面=0.555，轨道仍固定', m.state.attached && m.state.vehicleZ === 0 && m.state.warning === null && m.state.undersideOccupied && near(m.undersideCeilingY, 0.555, 1e-6) && m.state.railFixed)
  u = await ui()
  check('到位 UI：轨底到位·已夹持/UNDERSIDE、180.0°、100%、夹持锁定、轨顶入口隔离、轨底座口锁定，RELEASE/RETURN_FLIP 可用', u['state-name'] === '轨底到位 · 已夹持' && u.phase === 'underside' && u['phase-chip'] === 'UNDERSIDE' && u.angle === '180.0°' && u.progress === '100%' && u.lock === '演示夹持锁定' && u['top-lock'] === '隔离 · 禁止通车' && u['underside-lock'] === '轨底侧 · 座口锁定' && u.available.RELEASE && u.available.RETURN_FLIP && !u.available.DRIVE && !u.available.START_FLIP && u.bodyState === 'invertedReady', JSON.stringify({ ...u, text: undefined }))
  await shot('03-inverted-ready.png')

  // 04 守卫：锁定中真实点击 DRIVE 被拒并显示警告；解锁后沿同一根轨下方 −Z 送出。
  const countBeforeWarn = s.commandCount
  await click('[data-action="DRIVE"]'); s = await expectState('invertedReady', 180, 0.05)
  u = await ui()
  check('锁定中非法 DRIVE：仍 invertedReady/+180°/Z=0、命令数不增，状态与界面均有拒绝警告', s.vehicleZ === 0 && s.commandCount === countBeforeWarn && /拒绝 DRIVE/.test(s.warning || '') && u.bodyWarning === 'true' && !u.warningHidden && /未执行该动作/.test(u.warningText), JSON.stringify({ warning: s.warning, ui: u.warningText }))
  await shot('04-warning-locked.png')
  await click('[data-action="RELEASE"]'); s = await expectState('invertedFree', 180, 0.05)
  u = await ui()
  check('合法 RELEASE：清警告、解除夹持、仍倒挂 Z=0；UI 解锁并开放 DRIVE/ATTACH，禁用 RETURN_FLIP', s.warning === null && !s.attached && s.vehicleZ === 0 && u.bodyWarning === 'false' && u.warningHidden && u['state-name'] === '轨底解锁 · 可送出' && u.lock === '轨底行驶解锁' && u.available.DRIVE && u.available.ATTACH && !u.available.RELEASE && !u.available.RETURN_FLIP, JSON.stringify({ state: s.state, attached: s.attached, available: u.available }))
  await click('[data-action="DRIVE"]'); await advance(0.8); s = await expectState('undersideExiting', 180, 0.05); m = await metrics(); snapshots.exiting = m
  railFixedCheck('轨底送出中', m, snapshots.topReady)
  check('轨底送出中：沿世界 −Z 直线位移，x=0/y=0.69/z=vehicleZ，车头 +Z、车顶 −Y；倒挂姿态 Rz(π) 不变、rig 不额外旋转', s.vehicleZ < -1 && s.vehicleZ > -3.27 && vecNear(m.vehiclePosition, [0, 0.69, s.vehicleZ], 1e-5) && vecNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && near(m.rigRotationZ, Math.PI, 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && !m.state.attached, JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition, q: m.rigQuaternion }))
  undersideCheck('轨底送出中', m, snapshots.topReady)
  check('送出中：四轮 Z 随车体沿 −Z 移动，轮转 Δθ=dz/R 为负（反向行驶纯滚动）', m.wheelWorld.every((w, i) => near(w.rotationX - snapshots.invertedReady.wheelRotationX[i], s.vehicleZ / m.wheelRadiusScene, 1e-4) && w.rotationX - snapshots.invertedReady.wheelRotationX[i] < 0), JSON.stringify({ z: s.vehicleZ, rot: m.wheelRotationX, base: snapshots.invertedReady.wheelRotationX }))
  check('送出中货物随车同速平移、仍为原车子节点且可见', m.cargoChildOfVehicle && m.cargoVisible && near(m.cargoPosition[2] - m.vehiclePosition[2], snapshots.invertedReady.cargoPosition[2] - snapshots.invertedReady.vehiclePosition[2], 1e-4) && near(m.cargoPosition[1], snapshots.invertedReady.cargoPosition[1], 1e-5) && near(m.cargoPosition[0], snapshots.invertedReady.cargoPosition[0], 1e-5), JSON.stringify(m.cargoPosition))
  u = await ui()
  check('送出中 UI：轨底送出中/UNDERSIDE、负 Z 读数、约 50%、轨底行驶解锁、轨底侧行驶占用，DRIVE 禁用', u['state-name'] === '轨底送出中' && u.phase === 'underside' && near(Number(u['vehicle-z'].replace(' Z', '')), s.vehicleZ, 0.011) && u['vehicle-z'].endsWith(' Z') && u.progress === '50%' && u.lock === '轨底行驶解锁' && u['underside-lock'] === '轨底侧 · 行驶/占用' && u.available.DRIVE === false && u.available.RELEASE === false && u.bodyState === 'undersideExiting', JSON.stringify({ ...u, text: undefined }))
  await shot('05-underside-exiting.png')

  // 05 远端停稳：整车仍在同一根轨长度内，离开翻转扫掠区。
  await advance(0.8); s = await expectState('undersideOut', 180, 0.05); m = await metrics(); snapshots.undersideOut = m
  railFixedCheck('轨底远端停稳', m, snapshots.topReady)
  check('远端停稳：Z=-3.27（-588.6 mm），Rz(π) 倒挂保持、车头 +Z、车顶 −Y、未夹持、无警告', near(s.vehicleZ, -3.27, 1e-5) && vecNear(m.vehiclePosition, [0, 0.69, -3.27], 1e-5) && vecNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && !s.attached && s.warning === null, JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition }))
  undersideCheck('轨底远端停稳', m, snapshots.topReady)
  check('远端四轮与整车均在单根 1720 mm 轨的 Z 范围内，且整车已离开翻转扫掠区 [-1.28,1.28]', m.railZRange[0] === -1720 / 360 && m.railZRange[1] === 1720 / 360 && m.wheelWorld.every((w) => w.z >= m.railZRange[0] && w.z <= m.railZRange[1] && near(w.y, 0.362, 1e-5)) && m.vehicleParkedZRange[0] >= m.railZRange[0] && m.vehicleParkedZRange[1] < m.layout.rotatingSweepZRange[0], JSON.stringify({ wheelsZ: m.wheelWorld.map((w) => w.z), rail: m.railZRange, parked: m.vehicleParkedZRange }))
  check('远端货物仍为原车固定货物：随车翻转并平移 −3.27，车货相对偏移不变', m.cargoChildOfVehicle && m.cargoVisible && m.state.cargoSecured && near(m.cargoPosition[2] - m.vehiclePosition[2], snapshots.invertedReady.cargoPosition[2] - snapshots.invertedReady.vehiclePosition[2], 1e-4) && near(m.cargoPosition[1], snapshots.invertedReady.cargoPosition[1], 1e-5) && near(m.wheelRotationX[0] - snapshots.invertedReady.wheelRotationX[0], -3.27 / m.wheelRadiusScene, 1e-4), JSON.stringify({ cargo: m.cargoPosition, rot: m.wheelRotationX }))
  u = await ui()
  check('远端 UI：轨底远端停稳、-3.27 Z、100%、轨底侧行驶占用；仅 RETURN 可用，ATTACH/RETURN_FLIP 不可用', u['state-name'] === '轨底远端停稳' && u['vehicle-z'] === '-3.27 Z' && u.progress === '100%' && u['underside-lock'] === '轨底侧 · 行驶/占用' && u.available.RETURN === true && u.available.ATTACH === false && u.available.RETURN_FLIP === false && u.available.DRIVE === false && u.bodyState === 'undersideOut', JSON.stringify({ ...u, text: undefined }))
  await shot('06-underside-out.png')

  // 06 轨底 +Z 回座、重新锁定、逆序回转。
  await click('[data-action="RETURN"]'); await advance(0.8); s = await expectState('undersideReturning', 180, 0.05); m = await metrics(); snapshots.returning = m
  railFixedCheck('轨底回座中', m, snapshots.topReady)
  check('回座中：沿 +Z 向座口返回，仍倒挂、车头 +Z、未重新夹持；四轮仍贴合同一根轨上翼缘下表面', s.vehicleZ < 0 && s.vehicleZ > -3.27 && vecNear(m.vehiclePosition, [0, 0.69, s.vehicleZ], 1e-5) && vecNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && !s.attached, JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition }))
  undersideCheck('轨底回座中', m, snapshots.topReady)
  check('回座中：轮转 Δθ=(+Δz)/R 为正向滚动（沿 +Z 回座），相对远端已回滚；货物仍随车倒挂可见', m.wheelWorld.every((w, i) => near(w.rotationX - snapshots.undersideOut.wheelRotationX[i], (s.vehicleZ + 3.27) / m.wheelRadiusScene, 1e-4) && w.rotationX - snapshots.undersideOut.wheelRotationX[i] > 0) && m.cargoChildOfVehicle && m.cargoVisible && near(m.cargoPosition[1], snapshots.invertedReady.cargoPosition[1], 1e-5), JSON.stringify({ z: s.vehicleZ, rot: m.wheelRotationX }))
  u = await ui()
  check('回座中 UI：轨底回座中、负 Z、约 50%、轨底侧行驶占用，ATTACH 仍不可用', u['state-name'] === '轨底回座中' && near(Number(u['vehicle-z'].replace(' Z', '')), s.vehicleZ, 0.011) && u['underside-lock'] === '轨底侧 · 行驶/占用' && u.available.ATTACH === false && u.available.RETURN_FLIP === false && u.bodyState === 'undersideReturning', JSON.stringify({ ...u, text: undefined }))
  await shot('07-underside-returning.png')
  await advance(0.8); s = await expectState('invertedFree', 180, 0.05); m = await metrics(); snapshots.backAtPort = m
  check('回到座口停稳：Z=0、仍倒挂未夹持、无警告、四轮贴合上翼缘下表面，轮转回到 180° 时的初始角', s.vehicleZ === 0 && !s.attached && s.warning === null && vecNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && m.wheelWorld.every((w, i) => near(w.rotationX, snapshots.invertedReady.wheelRotationX[i], 1e-4)), JSON.stringify({ z: s.vehicleZ, rot: m.wheelRotationX }))
  undersideCheck('回座停稳', m, snapshots.topReady)
  u = await ui()
  check('回座停稳 UI：轨底解锁·可送出、180.0°、0.00 Z、解锁态；DRIVE/ATTACH 可用，禁止直接逆序', u['state-name'] === '轨底解锁 · 可送出' && u.angle === '180.0°' && u['vehicle-z'] === '0.00 Z' && u.lock === '轨底行驶解锁' && u.available.DRIVE && u.available.ATTACH && !u.available.RETURN && !u.available.RETURN_FLIP && u.bodyState === 'invertedFree', JSON.stringify({ ...u, text: undefined }))
  await click('[data-action="ATTACH"]'); s = await expectState('invertedReady', 180, 0.05); m = await metrics(); snapshots.reattached = m
  u = await ui()
   check('收车锁定：同一车重新夹持、Z=0、无警告，UI 锁定并开放 RELEASE/RETURN_FLIP；轨道仍与小车同组', s.attached && s.vehicleZ === 0 && m.railMovesWithRig && m.mountedToRig && vecNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && u.lock === '演示夹持锁定' && u.available.RELEASE && u.available.RETURN_FLIP && !u.available.DRIVE && u.bodyState === 'invertedReady', JSON.stringify({ attached: s.attached, available: u.available }))
  railFixedCheck('收车锁定', m, snapshots.topReady)
  await shot('08-reattached-underside.png')
  await click('[data-action="RETURN_FLIP"]'); await advance(1.4); s = await expectState('returning', 90, 0.1); m = await metrics(); snapshots.reverse90 = m
  railFixedCheck('逆序回转 90°', m, snapshots.topReady)
  check('逆序回转 90°：带同一辆车与货沿相反角速度回程，Rz(+90°)、车体原点回到 +X 侧 [0.345,0.345,0]、车头仍 +Z', vecNear(m.rigQuaternion, [0, 0, Math.SQRT1_2, Math.SQRT1_2], 1e-4) && vecNear(m.vehiclePosition, [0.345, 0.345, 0], 1e-4) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [-1, 0, 0], 1e-5) && m.mountedToRig && s.attached, JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition }))
  check('逆序回转仍携带原车原货：四轮/货物绕同一纵向轴等半径回到 90° 轨迹，货物可见固定', m.wheelWorld.every((w, i) => vecNear([w.x, w.y, w.z], orbit(snapshots.topReady.wheelWorld[i], Math.PI / 2), 1e-4)) && m.cargoChildOfVehicle && m.cargoVisible && m.state.cargoSecured && vecNear(m.cargoPosition, orbit(snapshots.topReady.cargoPosition, Math.PI / 2), 1e-4), JSON.stringify({ wheels: m.wheelWorld, cargo: m.cargoPosition }))
  u = await ui()
  check('逆序回转 UI：逆序回转中/RETURN、90.0°、50%、夹持锁定、入口与轨底动作禁用', u['state-name'] === '逆序回转中' && u.phase === 'returning' && u['phase-chip'] === 'RETURN' && u.angle === '90.0°' && u.progress === '50%' && u.lock === '演示夹持锁定' && u.available.START_FLIP === false && u.available.RETURN_FLIP === false && u.bodyState === 'returning', JSON.stringify({ ...u, text: undefined }))
  await shot('09-returning-90deg.png')
  await advance(1.4); s = await expectState('topReady', 0, 0.05); m = await metrics(); snapshots.finalTop = m
  railFixedCheck('逆序回顶停稳', m, snapshots.topReady)
  check('逆序回顶：车体原点/四轮/货物/rig 全部回初值，轮转整程归零，仍在同一根固定轨上表面、夹持锁定', vecNear(m.rigQuaternion, [0, 0, 0, 1], 1e-5) && near(m.rigRotationZ, 0, 1e-5) && vecNear(m.vehiclePosition, [0, 0, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, 1, 0], 1e-5) && m.wheelContactSurface === 'rail-top' && m.wheelContactGap <= 1e-5 && m.wheelWorld.every((w, i) => vecNear([w.x, w.y, w.z], [snapshots.topReady.wheelWorld[i].x, snapshots.topReady.wheelWorld[i].y, snapshots.topReady.wheelWorld[i].z], 1e-4) && near(w.rotationX, snapshots.topReady.wheelRotationX[i], 1e-4)) && vecNear(m.cargoPosition, snapshots.topReady.cargoPosition, 1e-4) && m.cargoChildOfVehicle && m.cargoVisible && m.state.attached && m.state.commandCount === 6 && m.state.warning === null, JSON.stringify({ vehicle: m.vehiclePosition, cargo: m.cargoPosition, q: m.rigQuaternion, rot: m.wheelRotationX }))
  u = await ui()
  check('回顶 UI 复位到轨顶就绪：0.0°/0%/0.00 Z、夹持锁定、可入料、警告隐藏、仅 START_FLIP 可用', u['state-name'] === '轨顶就绪' && u.angle === '0.0°' && u.progress === '0%' && u['vehicle-z'] === '0.00 Z' && u.lock === '演示夹持锁定' && u['top-lock'] === '可入料' && u['underside-lock'] === '轨底侧 · 待命' && u.warningHidden && u.bodyState === 'topReady' && u.available.START_FLIP && !u.available.RETURN_FLIP, JSON.stringify({ ...u, text: undefined }))
  await shot('10-returned-top.png')

  // 07 翻转中复位：硬复位立即清角度/轮转/警告/暂停之外的运动状态。
  await click('[data-action="START_FLIP"]'); await advance(0.7); s = await state()
  check('复位前正在翻转（非零角）', s.state === 'flipping' && s.angleDeg > 0 && s.angleDeg < 180)
  await click('#reset'); s = await expectState('topReady', 0, 0.001); m = await metrics()
   check('翻转中点击硬复位：立即回轨顶 +0°/Z=0/夹持/零命令/无警告，rig、轨道、车轮与货物回初值', s.attached && s.commandCount === 0 && s.warning === null && vecNear(m.rigQuaternion, [0, 0, 0, 1], 1e-9) && near(m.rigRotationZ, 0, 1e-9) && vecNear(m.vehiclePosition, [0, 0, 0], 1e-9) && m.railParentIsRig && vecNear(m.railWorldPosition, snapshots.topReady.railWorldPosition, 1e-6) && m.wheelWorld.every((w, i) => vecNear([w.x, w.y, w.z], [snapshots.topReady.wheelWorld[i].x, snapshots.topReady.wheelWorld[i].y, snapshots.topReady.wheelWorld[i].z], 1e-6) && near(w.rotationX, snapshots.topReady.wheelRotationX[i], 1e-6)) && vecNear(m.cargoPosition, snapshots.topReady.cargoPosition, 1e-6), JSON.stringify({ state: s.state, q: m.rigQuaternion, vehicle: m.vehiclePosition }))
  railFixedCheck('翻转中复位后', m, snapshots.topReady)

  // 08 真实按钮切换反向，验证另一侧圆周与同一 −Z 轨底送出。
  await click('[data-direction="-1"]'); s = await expectState('topReady', 0, 0.001); m = await metrics(); snapshots.negativeBase = m
  check('点击反向按钮重建独立单轨实例：direction=-1、loaded=true、轨仍一根固定且车货在新初态', s.direction === -1 && s.loaded === true && s.commandCount === 0 && m.railCount === 1 && m.railPoseUnchanged && m.cargoVisible && m.cargoChildOfVehicle && m.wheelWorld.length === 4, JSON.stringify({ dir: s.direction, loaded: s.loaded, rails: m.railCount }))
  await click('[data-action="START_FLIP"]'); await advance(1.4); s = await expectState('flipping', -90, 0.1); m = await metrics(); snapshots.negative90 = m
  railFixedCheck('反向翻转 90°', m, snapshots.negativeBase)
  check('反向 −90°：绕同一纵向 Z 轴走另一侧，q=[0,0,-0.7071,0.7071]，车体原点 [-0.345,0.345,0]，车头仍 +Z、车顶朝 +X', vecNear(m.rigQuaternion, [0, 0, -Math.SQRT1_2, Math.SQRT1_2], 1e-4) && near(m.rigRotationZ, -Math.PI / 2, 1e-4) && vecNear(m.vehiclePosition, [-0.345, 0.345, 0], 1e-4) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [1, 0, 0], 1e-5), JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition, up: m.vehicleUpWorld }))
  check('反向 −90°：四轮/货物按 Rz(−90°) 绕同一轴圆周运动，半径守恒且无镜像（车头 +Z）', m.wheelWorld.every((w, i) => vecNear([w.x, w.y, w.z], orbit(snapshots.negativeBase.wheelWorld[i], -Math.PI / 2), 1e-4)) && vecNear(m.cargoPosition, orbit(snapshots.negativeBase.cargoPosition, -Math.PI / 2), 1e-4), JSON.stringify({ wheels: m.wheelWorld, cargo: m.cargoPosition }))
  u = await ui(); check('反向翻转 UI 显示 −90.0° 与 ROLL', u.angle === '-90.0°' && u.phase === 'flipping' && u['state-name'] === '翻转中', JSON.stringify({ ...u, text: undefined }))
  await shot('11-negative-90deg.png')
  await advance(1.4); s = await expectState('invertedReady', -180, 0.1); m = await metrics(); snapshots.negative180 = m
  railFixedCheck('反向翻转 180°', m, snapshots.negativeBase)
  check('反向 −180° 同样倒挂：q=[0,0,-1,0]、rigRotationZ=-π，车体 [0,0.69,0]、车头仍 +Z、车顶 −Y，四轮贴合同一根轨上翼缘下表面', vecNear(m.rigQuaternion, [0, 0, -1, 0], 1e-5) && near(m.rigRotationZ, -Math.PI, 1e-5) && vecNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && m.wheelContactSurface === 'rail-underside' && m.wheelContactGap <= 1e-5 && m.cargoVisible && m.cargoPosition[1] < m.railBottomSurfaceY, JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition, cargo: m.cargoPosition }))
  undersideCheck('反向 180°', m, snapshots.negativeBase)
  await click('[data-action="RELEASE"]'); await click('[data-action="DRIVE"]'); await advance(1.6); s = await expectState('undersideOut', -180, 0.1); m = await metrics(); snapshots.negativeOut = m
  railFixedCheck('反向轨底远端', m, snapshots.negativeBase)
  check('反向翻转后同样沿世界 −Z 送出到 -3.27，仍倒挂、车头 +Z，四轮贴合上翼缘下表面且轮转为负；不是镜射路径', near(s.vehicleZ, -3.27, 1e-4) && vecNear(m.vehiclePosition, [0, 0.69, -3.27], 1e-4) && vecNear(m.rigQuaternion, [0, 0, -1, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && m.wheelWorld.every((w, i) => near(w.topY, 0.555, 1e-5) && near(w.z, snapshots.negativeBase.wheelWorld[i].localZ - 3.27, 1e-4) && w.rotationX - snapshots.negative180.wheelRotationX[i] < 0 && near(w.rotationX - snapshots.negative180.wheelRotationX[i], -3.27 / m.wheelRadiusScene, 1e-4)), JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition, wheels: m.wheelWorld }))
  await shot('12-negative-underside-out.png')

  // 09 真实控件切回正向并取消载货：空车仍随小车完整绕轴翻转、倒挂、送出，只隐藏货物。
  await click('[data-direction="1"]'); await expectState('topReady', 0, 0.001)
  await evaluate("(()=>{const e=document.getElementById('loaded');e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}))})()")
  s = await expectState('topReady', 0, 0.001); m = await metrics(); snapshots.emptyBase = m
  check('真实取消载货复选框：原车实例仍保留货物子节点但隐藏，loaded=false、cargoSecured=false，轨仍一根固定', s.direction === 1 && s.loaded === false && s.cargoSecured === false && s.cargoWithVehicle === false && !m.cargoVisible && m.cargoChildOfVehicle && m.railCount === 1 && m.railPoseUnchanged && m.mountedToRig && m.wheelWorld.length === 4, JSON.stringify({ loaded: s.loaded, visible: m.cargoVisible, child: m.cargoChildOfVehicle }))
  await click('[data-action="START_FLIP"]'); await advance(2.8); s = await expectState('invertedReady', 180, 0.1); m = await metrics(); snapshots.empty180 = m
  railFixedCheck('空载翻转 180°', m, snapshots.emptyBase)
  check('空载 180°：原车仍随 rig 绕纵向 Z 轴完整翻转（q≈[0,0,1,0]），倒挂于轨下方、车头仍 +Z、四轮贴合上翼缘下表面，仅货物隐藏', vecNear(m.rigQuaternion, [0, 0, 1, 0], 1e-5) && vecNear(m.vehiclePosition, [0, 0.69, 0], 1e-5) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && vecNear(m.vehicleUpWorld, [0, -1, 0], 1e-5) && m.mountedToRig && m.wheelContactSurface === 'rail-underside' && m.wheelContactGap <= 1e-5 && m.cargoChildOfVehicle && !m.cargoVisible && m.state.loaded === false, JSON.stringify({ q: m.rigQuaternion, vehicle: m.vehiclePosition, visible: m.cargoVisible }))
  undersideCheck('空载倒挂', m, snapshots.emptyBase)
  u = await ui(); check('空载 UI 明确显示空载车（无货）与已解锁前夹持锁定', u['cargo'] === '空载车（无货）' && u.lock === '演示夹持锁定' && u.bodyState === 'invertedReady', JSON.stringify({ cargo: u.cargo, lock: u.lock }))
  await shot('13-empty-inverted.png')
  await click('[data-action="RELEASE"]'); await click('[data-action="DRIVE"]'); await advance(1.6); s = await expectState('undersideOut', 180, 0.1); m = await metrics()
  check('空载仍沿同一根轨下方 −Z 送出到 -3.27：原车倒挂、四轮贴合上翼缘下表面、轮转负、货物仍隐藏且未从原车脱离', near(s.vehicleZ, -3.27, 1e-4) && vecNear(m.vehiclePosition, [0, 0.69, -3.27], 1e-4) && vecNear(m.vehicleForwardWorld, [0, 0, 1], 1e-5) && m.wheelContactSurface === 'rail-underside' && m.wheelContactGap <= 1e-5 && m.wheelWorld.every((w, i) => near(w.topY, 0.555, 1e-5) && w.rotationX - snapshots.empty180.wheelRotationX[i] < 0) && !m.cargoVisible && m.cargoChildOfVehicle && m.state.loaded === false, JSON.stringify({ z: s.vehicleZ, vehicle: m.vehiclePosition, visible: m.cargoVisible }))
  railFixedCheck('空载轨底远端', m, snapshots.emptyBase)
  await shot('14-empty-underside-out.png')
  await click('#reset'); s = await expectState('topReady', 0, 0.001); m = await metrics()
  check('空载复位：回轨顶原位、车轮归初值、轨仍一根固定、货物仍隐藏', s.commandCount === 0 && s.attached && !m.cargoVisible && m.cargoChildOfVehicle && vecNear(m.vehiclePosition, [0, 0, 0], 1e-6) && m.wheelContactSurface === 'rail-top' && m.wheelWorld.every((w, i) => near(w.rotationX, snapshots.emptyBase.wheelRotationX[i], 1e-5)))
  // 恢复载货，供自动演示检查。
  await evaluate("(()=>{const e=document.getElementById('loaded');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}))})()")
  s = await expectState('topReady', 0, 0.001); check('恢复载货后为载车正向轨顶就绪', s.loaded === true && s.direction === 1 && (await metrics()).cargoVisible)

  // 10 工厂独立实例/释放契约（页面内真实 THREE 对象，不注册共享地图）。
  const factory = await evaluate(`(async()=>{const m=await import('/src/components/track-models/flipTrack.js');const p=await import('/src/components/track-models/railProfile.js');const before=JSON.stringify(p.RAIL_PROFILE);const a=m.createFlipTrack(p.RAIL_PROFILE),b=m.createFlipTrack(p.RAIL_PROFILE,{direction:-1,loaded:false});const independent=a.vehicle.group!==b.vehicle.group&&a.rail.railMat!==b.rail.railMat&&a.root!==b.root&&a.rig!==b.rig;const oneRail=a.getMetrics().railCount===1&&b.getMetrics().railCount===1&&a.root.children.length===1&&b.root.children.length===1&&a.railGroup.parent===a.rig&&b.railGroup.parent===b.rig;const am0=a.getMetrics();a.dispatch('START_FLIP');for(let i=0;i<7;i++)a.update(.1);const moved=a.state.get().angleDeg>0;const am1=a.getMetrics();const railFixedDuringRoll=am1.railPoseUnchanged&&am1.railParentIsRig&&!am1.railParentIsRoot&&am1.railMovesWithRig&&am1.railCount===1&&JSON.stringify(am1.railWorldPosition)!==JSON.stringify(am0.railWorldPosition)&&JSON.stringify(am1.railWorldQuaternion)!==JSON.stringify(am0.railWorldQuaternion);b.dispatch('START_FLIP');for(let i=0;i<7;i++)b.update(.1);const otherStillValid=b.state.get().state==='flipping'&&b.getMetrics().wheelWorld.length===4&&b.state.get().angleDeg<0;a.dispose();a.dispose();const disposed=a.root.parent===null&&a.root.children.length===0&&a.rig.children.length===0&&a.vehicle.group.parent===null;const bStillValidAfterDispose=b.state.get().state==='flipping'&&b.getMetrics().railCount===1&&b.getMetrics().wheelWorld.length===4;b.dispose();const sameProfile=JSON.stringify(p.RAIL_PROFILE)===before;return {independent,oneRail,moved,railFixedDuringRoll,otherStillValid,disposed,bStillValidAfterDispose,sameProfile,bCleanup:b.root.children.length===0&&b.rig.children.length===0}})()`)
  snapshots.factory = factory
  for (const [name, value] of Object.entries(factory)) check(`工厂契约：${name}`, value === true, String(value))

  // 11 真实 RAF + 一键演示：自动到轨底远端后复位，回到轨顶。
  await evaluate('window.flipPreview.setPaused(false)')
  await click('#auto-demo')
  const seen = new Set()
  const autoStart = Date.now()
  let finished = false
  while (Date.now() - autoStart < 60000) {
    const now = await state(); seen.add(now.state)
    const info = await evaluate('window.flipPreview.info()')
    if (now.state === 'topReady' && !info.auto && seen.has('undersideOut')) { finished = true; break }
    await wait(50)
  }
  report.autoElapsedMs = Date.now() - autoStart; report.autoFinalInfo = await evaluate('window.flipPreview.info()'); report.autoSeenStates = [...seen]
  check('真实按钮一键演示由 RAF 推进：轨顶→翻转→轨底到位/解锁→沿同一轨下方送出→复位', finished && ['topReady', 'flipping', 'invertedReady', 'invertedFree', 'undersideExiting', 'undersideOut'].every((v) => seen.has(v)), JSON.stringify([...seen]))
  s = await state(); m = await metrics(); u = await ui()
  check('自动流程结束回到轨顶：+0°/Z=0/夹持/零命令/无警告，加载态仍为载车正向，UI 与状态一致', s.state === 'topReady' && s.angleDeg === 0 && s.vehicleZ === 0 && s.attached && s.commandCount === 0 && s.warning === null && s.loaded === true && s.direction === 1 && m.railCount === 1 && m.railPoseUnchanged && m.cargoVisible && m.wheelContactSurface === 'rail-top' && u['state-name'] === '轨顶就绪' && u.bodyState === 'topReady' && u.bodyAuto === 'false' && u.warningHidden, JSON.stringify({ state: s.state, angle: s.angleDeg, count: s.commandCount, ui: { ...u, text: undefined } }))
  await shot('15-after-auto-reset.png')

  report.consoleEntries = consoleEntries
  check('真实 Edge 全程无未捕获异常、无 console error/assert', exceptions.length === 0 && consoleEntries.filter((e) => ['error', 'assert'].includes(e.type) || e.type === 'log:error').length === 0, JSON.stringify({ consoleEntries, exceptions }))
  report.status = checks.every((c) => c.passed) ? 'passed' : 'failed'
  exitCode = report.status === 'passed' ? 0 : 1
} catch (error) {
  report.error = error.stack || String(error); exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  await writeFile(join(evidenceDir, 'browser-report.json'), JSON.stringify(report, null, 2))
  try { socket?.close() } catch {}
  try { if (browser && browser.exitCode === null) browser.kill() } catch {}
  try { await vite?.close() } catch {}
  if (profileDir) await rm(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => {})
  console.log(JSON.stringify({ status: report.status, passed: checks.filter((c) => c.passed).length, total: checks.length, error: report.error, screenshots: screenshots.length, autoSeenStates: report.autoSeenStates, consoleEntries, exceptions }, null, 2))
  if (report.status !== 'passed') console.log(checks.filter((c) => !c.passed).map((c) => `FAIL ${c.name} :: ${c.detail}`).join('\n'))
}
process.exit(exitCode)
