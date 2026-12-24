import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(here, '..', '..')
const previewPath = join(here, 'rgv-single-head-preview.html')
const assetsDir = join(projectRoot, 'docs', 'code-changes', 'assets', '2026-12-21-rgv-single-head')
const reportPath = join(assetsDir, 'browser-check.json')
const edgeCandidates = [
  process.env.RGV_EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean)
const edgePath = edgeCandidates.find((candidate) => existsSync(candidate))

if (!edgePath) throw new Error('未找到 Microsoft Edge，可通过 RGV_EDGE_PATH 指定浏览器路径。')
if (!existsSync(previewPath)) throw new Error('缺少独立预览 HTML，请先运行 node web/tests/rgv-single-head-build-preview.mjs')
await mkdir(assetsDir, { recursive: true })

const checks = []
const consoleEntries = []
const exceptions = []
const networkRequests = []
const screenshots = []
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

function check(name, passed, detail = '') {
  checks.push({ name, passed: !!passed, detail })
  return !!passed
}
function near(actual, expected, eps = 1e-9) {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= eps
}

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

class Cdp {
  constructor(url) {
    this.url = url
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
  }
  async open() {
    this.socket = new WebSocket(this.url)
    await new Promise((resolveOpen, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket 打开超时')), 10000)
      this.socket.addEventListener('open', () => { clearTimeout(timer); resolveOpen() }, { once: true })
      this.socket.addEventListener('error', (event) => { clearTimeout(timer); reject(new Error(`CDP WebSocket 错误：${event.message || 'unknown'}`)) }, { once: true })
    })
    this.socket.addEventListener('message', (event) => {
      let message
      try { message = JSON.parse(String(event.data)) } catch { return }
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        clearTimeout(pending.timer)
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`))
        else pending.resolve(message.result)
        return
      }
      for (const handler of this.listeners.get(message.method) || []) handler(message.params || {})
    })
    this.socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer)
        pending.reject(new Error('CDP 连接已关闭'))
      }
      this.pending.clear()
    })
  }
  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(handler)
  }
  send(method, params = {}, timeoutMs = 20000) {
    const id = this.nextId++
    return new Promise((resolveSend, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 调用超时：${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolveSend, reject, method, timer })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }
  close() {
    try { this.socket?.close() } catch { /* 已关闭 */ }
  }
}

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now()
  let lastError
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await wait(150)
  }
  throw new Error(`等待超时：${label}${lastError ? `（${lastError.message}）` : ''}`)
}

function remoteValue(remote) {
  if (!remote) return undefined
  if ('value' in remote) return remote.value
  return remote.description ?? remote.type
}

const report = {
  status: 'failed',
  generatedAt: new Date().toISOString(),
  previewPath,
  previewBytes: (await readFile(previewPath)).byteLength,
  browser: { executable: edgePath, userAgent: null },
  viewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
  checks,
  consoleEntries,
  exceptions,
  networkRequests,
  screenshots,
  initialState: null,
  interactionState: null,
  error: null
}

let profileDir = null
let child = null
let client = null
let exitCode = 0

try {
  const port = await freePort()
  profileDir = await mkdtemp(join(tmpdir(), 'rgv-single-head-edge-'))
  const args = [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--hide-scrollbars',
    '--window-size=1440,900',
    '--force-device-scale-factor=1',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--allow-file-access-from-files',
    'about:blank'
  ]
  child = spawn(edgePath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  let browserStderr = ''
  child.stderr.on('data', (chunk) => { browserStderr += chunk.toString() })

  const targets = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`)
    if (!response.ok) return null
    const list = await response.json()
    return list.find((target) => target.type === 'page' && target.webSocketDebuggerUrl) || null
  }, 20000, 'Edge CDP 调试端口')

  client = new Cdp(targets.webSocketDebuggerUrl)
  await client.open()
  client.on('Runtime.consoleAPICalled', (params) => {
    consoleEntries.push({
      source: 'console',
      type: params.type,
      text: (params.args || []).map(remoteValue).join(' ')
    })
  })
  client.on('Runtime.exceptionThrown', (params) => {
    exceptions.push({
      source: 'exception',
      text: params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'unknown exception'
    })
  })
  client.on('Log.entryAdded', (params) => {
    const entry = params.entry || {}
    consoleEntries.push({ source: `log:${entry.source || 'unknown'}`, type: entry.level || 'info', text: entry.text || '' })
  })
  client.on('Network.requestWillBeSent', (params) => {
    networkRequests.push({ url: params.request?.url || '', method: params.request?.method || '', type: params.type || '' })
  })
  client.on('Network.loadingFailed', (params) => {
    consoleEntries.push({ source: 'network', type: 'error', text: `${params.errorText || 'loading failed'} (${params.type || ''})` })
  })

  await Promise.all([
    client.send('Runtime.enable'),
    client.send('Page.enable'),
    client.send('Log.enable'),
    client.send('Network.enable'),
    client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  ])
  await client.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await client.send('Page.bringToFront')
  await client.send('Page.navigate', { url: pathToFileURL(previewPath).href })

  const evaluate = async (expression) => {
    const response = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) {
      throw new Error(`页面求值失败：${response.exceptionDetails.exception?.description || response.exceptionDetails.text}`)
    }
    return response.result?.value
  }
  const getState = () => evaluate('window.__RGV_SINGLE_HEAD_PREVIEW__.getState()')
  // 无头 Edge 没有可见桌面合成循环；用 CDP 截图读取强制产生合成帧，让页面里的 rAF/动画循环实际推进。
  const pumpFrames = async (durationMs, intervalMs = 70) => {
    const until = Date.now() + durationMs
    do {
      await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 1, fromSurface: true, captureBeyondViewport: false })
      await wait(intervalMs)
    } while (Date.now() < until)
  }

  await waitFor(() => evaluate('Boolean(window.__RGV_SINGLE_HEAD_PREVIEW__?.ready)'), 30000, '独立预览 WebGL 初始化')
  await wait(700)
  report.browser.userAgent = await evaluate('navigator.userAgent')
  report.pageTitle = await evaluate('document.title')

  const initial = await getState()
  report.initialState = initial
  check('离线预览已就绪且无初始化错误', initial.ready === true && !(await evaluate('Boolean(window.__RGV_SINGLE_HEAD_PREVIEW_ERROR__)')))
  check('WebGL 画布实际建立且未丢失上下文', initial.webgl.contextLost === false && initial.webgl.width === 1440 && initial.webgl.height === 900, JSON.stringify(initial.webgl))
  check('WebGL 版本可读', typeof initial.webgl.version === 'string' && initial.webgl.version.length > 0, initial.webgl.version)
  check('同尺度并排：原版双轴四轮，副本单轴两轮', initial.view === 'compare' && initial.originalWheels === 4 && initial.copyWheels === 2 && initial.copyAxleCount === 1 && initial.copyAxleZ === 0 && initial.copyWheelBase === null, `originalWheels=${initial.originalWheels}, copyWheels=${initial.copyWheels}, copyAxleCount=${initial.copyAxleCount}, copyWheelBase=${initial.copyWheelBase}`)
  check('两车原始位置与缩放未被预览篡改', near(initial.originalPositionX, -0.98, 1e-9) && near(initial.copyPositionX, 0.98, 1e-9) && initial.originalScale.every((value) => value === 1) && initial.copyScale.every((value) => value === 1), JSON.stringify({ originalX: initial.originalPositionX, copyX: initial.copyPositionX, originalScale: initial.originalScale, copyScale: initial.copyScale }))
  check('副本仅一个 +X 操作面板、两条状态灯，默认不含货', initial.copyPanelCount === 1 && initial.copyLampStrips === 2 && initial.copyCargoVisible === false && initial.originalCargoVisible === false)
  check('副本实测包围盒 180 × 230.4 × 139.55 mm', near(initial.copyEnvelopeMm.widthMm, 180, 1e-6) && near(initial.copyEnvelopeMm.lengthMm, 230.4, 1e-6) && near(initial.copyEnvelopeMm.heightMm, 139.55, 1e-6), JSON.stringify(initial.copyEnvelopeMm))

  const views = [
    { name: 'compare', file: '01-original-vs-single-head.png', originalVisible: true, fov: 20 },
    { name: 'side', file: '02-side-control-panel.png', originalVisible: false, fov: 30 },
    { name: 'end', file: '03-end-view-on-rail.png', originalVisible: false, fov: 34 },
    { name: 'top', file: '04-top-view.png', originalVisible: true, fov: 30 }
  ]
  for (const view of views) {
    await evaluate(`window.__RGV_SINGLE_HEAD_PREVIEW__.setView(${JSON.stringify(view.name)})`)
    await wait(350)
    const state = await getState()
    const caption = await evaluate(`({ eyebrow: document.getElementById('captionEyebrow').textContent, title: document.getElementById('captionTitle').textContent, note: document.getElementById('captionNote').textContent })`)
    check(`视图 ${view.name} 镜头、显隐与可见副本正确`, state.view === view.name && state.originalVisible === view.originalVisible && state.copyVisible === true && state.camera.fov === view.fov, JSON.stringify({ view: state.view, originalVisible: state.originalVisible, copyVisible: state.copyVisible, fov: state.camera.fov }))
    const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
    const png = Buffer.from(data, 'base64')
    const target = join(assetsDir, view.file)
    await writeFile(target, png)
    const validPng = png.length > 8 && png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    const width = validPng ? png.readUInt32BE(16) : 0
    const height = validPng ? png.readUInt32BE(20) : 0
    check(`视图 ${view.name} 真实渲染 PNG 为 1440 × 900`, validPng && width === 1440 && height === 900 && png.length > 30000, `${png.length} bytes, ${width}×${height}`)
    screenshots.push({
      view: view.name,
      file: view.file,
      relativePath: `docs/code-changes/assets/2026-12-21-rgv-single-head/${view.file}`,
      bytes: png.length,
      width,
      height,
      sha256: createHash('sha256').update(png).digest('hex'),
      caption
    })
  }

  // 通过真实 DOM 按钮驱动副本：状态灯、读数屏、货物接口与轮转。
  await evaluate(`document.querySelector('.swatch[data-lamp="#34c759"]').click()`)
  await evaluate(`document.getElementById('screenCycle').click()`)
  await evaluate(`document.getElementById('cargoToggle').click()`)
  await wait(250)
  let state = await getState()
  report.interactionState = { afterClicks: state }
  check('灯色按钮只更新副本状态灯', state.copyLamp === '34c759' && state.originalLamp === initial.originalLamp && state.lampControl === '#34c759', `copy=${state.copyLamp}, original=${state.originalLamp}`)
  check('屏幕按钮更新读数与纹理版本，不触碰原版纹理', state.screenValue === '48.0' && state.screenTextureVersionCopy > initial.screenTextureVersionCopy && state.screenTextureVersionOriginal === initial.screenTextureVersionOriginal && state.screenTextureVersionCopy > state.screenTextureVersionOriginal, JSON.stringify({ value: state.screenValue, copyVersion: state.screenTextureVersionCopy, originalVersion: state.screenTextureVersionOriginal }))
  check('货物按钮只显示副本内置载荷，原版仍隐藏', state.copyCargoVisible === true && state.originalCargoVisible === false)
  check('交互按钮的 aria-pressed 与副本状态同步', await evaluate(`document.querySelector('.swatch[data-lamp="#34c759"]').getAttribute('aria-pressed') === 'true' && document.getElementById('screenValue').textContent === '48.0' && document.getElementById('cargoToggle').getAttribute('aria-pressed') === 'true'`))

  await evaluate(`window.__RGV_SINGLE_HEAD_PREVIEW__.setView('compare')`)
  await wait(350)
  const cargoShot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  const cargoPng = Buffer.from(cargoShot.data, 'base64')
  const cargoFile = '05-interaction-cargo-and-status.png'
  await writeFile(join(assetsDir, cargoFile), cargoPng)
  check('交互态渲染可截图', cargoPng.length > 30000 && cargoPng.readUInt32BE(16) === 1440 && cargoPng.readUInt32BE(20) === 900, `${cargoPng.length} bytes`)
  screenshots.push({
    view: 'interaction',
    file: cargoFile,
    relativePath: `docs/code-changes/assets/2026-12-21-rgv-single-head/${cargoFile}`,
    bytes: cargoPng.length,
    width: 1440,
    height: 900,
    sha256: createHash('sha256').update(cargoPng).digest('hex'),
    caption: { title: '交互态：副本绿灯、48.0 读数、显示内置标准载荷；原版保持默认且不含货' }
  })

  const beforeSpin = await getState()
  await evaluate(`window.__rgvRafTicks = 0; requestAnimationFrame(function rgvTick() { window.__rgvRafTicks += 1; requestAnimationFrame(rgvTick) })`)
  await pumpFrames(360, 80)
  const rafTicks = await evaluate('window.__rgvRafTicks')
  report.rafTicksDuringPump = rafTicks
  check('CDP 泵帧期间 requestAnimationFrame 实际推进', rafTicks > 0, `rAF callbacks=${rafTicks}`)
  await evaluate(`document.getElementById('spinToggle').click()`)
  await pumpFrames(720, 70)
  const spinning = await getState()
  await evaluate(`document.getElementById('spinToggle').click()`)
  report.spinProbe = { before: beforeSpin.copyWheelRotationX, after: spinning.copyWheelRotationX, autoSpin: spinning.autoSpin, originalAfter: spinning.originalWheelRotationX }
  check('轮转开关仅让副本两轮持续转动', spinning.autoSpin === true && spinning.copyWheelRotationX.length === 2 && spinning.copyWheelRotationX.every((angle, index) => Math.abs(angle - beforeSpin.copyWheelRotationX[index]) > 0.05) && spinning.originalWheelRotationX.every((angle, index) => near(angle, beforeSpin.originalWheelRotationX[index], 1e-12)), JSON.stringify(report.spinProbe))
  await wait(150)
  const stopped = await getState()
  const delta = await evaluate(`window.__RGV_SINGLE_HEAD_PREVIEW__.spinCopy(0.1)`)
  const afterDelta = await getState()
  check('停止自动轮转后，手动步进同时推进副本两轮 0.1 rad', stopped.autoSpin === false && delta.length === 2 && delta.every((angle, index) => near(angle - stopped.copyWheelRotationX[index], 0.1, 1e-9)) && afterDelta.originalWheelRotationX.every((angle, index) => near(angle, initial.originalWheelRotationX[index], 1e-12)), JSON.stringify({ stopped: stopped.copyWheelRotationX, delta }))
  check('全部交互后原版灯色、屏幕版本、轮转、货物、位置、缩放保持基线', afterDelta.originalLamp === initial.originalLamp && afterDelta.screenTextureVersionOriginal === initial.screenTextureVersionOriginal && afterDelta.originalWheelRotationX.every((angle, index) => near(angle, initial.originalWheelRotationX[index], 1e-12)) && afterDelta.originalCargoVisible === false && afterDelta.originalPositionX === initial.originalPositionX && afterDelta.originalScale.every((value) => value === 1), JSON.stringify({ originalLamp: afterDelta.originalLamp, originalScreenVersion: afterDelta.screenTextureVersionOriginal, originalWheels: afterDelta.originalWheelRotationX, originalCargo: afterDelta.originalCargoVisible }))
  check('两车副本各自独立：副本灯/屏/轮转已变化而原版未变', afterDelta.copyLamp !== afterDelta.originalLamp && afterDelta.screenTextureVersionCopy !== afterDelta.screenTextureVersionOriginal && afterDelta.copyWheelRotationX.some((angle, index) => !near(angle, afterDelta.originalWheelRotationX[index], 1e-6)))

  // 镜头按钮与数字键路径。
  await evaluate(`document.querySelector('.view-button[data-view="side"]').click()`)
  await wait(150)
  const sideByClick = await getState()
  check('点击镜头按钮切换到操作侧，aria-pressed 同步', sideByClick.view === 'side' && await evaluate(`document.querySelector('.view-button[data-view="side"]').getAttribute('aria-pressed') === 'true' && document.querySelector('.view-button[data-view="compare"]').getAttribute('aria-pressed') === 'false'`))
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '4', code: 'Digit4', text: '4', unmodifiedText: '4', windowsVirtualKeyCode: 52, nativeVirtualKeyCode: 52 })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '4', code: 'Digit4', windowsVirtualKeyCode: 52, nativeVirtualKeyCode: 52 })
  await wait(200)
  const topByKey = await getState()
  check('按数字键 4 切换到俯视同尺度视图', topByKey.view === 'top' && topByKey.originalVisible === true)

  await wait(300)
  const finalState = await getState()
  report.finalState = finalState
  const pageErrors = consoleEntries.filter((entry) => entry.type === 'error')
  const allWarnings = consoleEntries.filter((entry) => entry.type === 'warning' || entry.type === 'warn')
  // 无头浏览器在 Page.captureScreenshot 的像素回读时会输出 GL 驱动性能提示，不是页面脚本日志。
  const gpuReadbackWarnings = allWarnings.filter((entry) => entry.source === 'log:rendering' && entry.text.includes('GPU stall due to ReadPixels'))
  const pageWarnings = allWarnings.filter((entry) => !gpuReadbackWarnings.includes(entry))
  check('控制台 0 error、页面 0 未捕获异常', pageErrors.length === 0 && exceptions.length === 0, JSON.stringify({ errors: pageErrors, exceptions }))
  check('应用层控制台 0 warning（截图回读的 GPU 性能提示单列，不冒充页面日志）', pageWarnings.length === 0, JSON.stringify(pageWarnings))
  const externalRequests = networkRequests.filter((request) => /^https?:/i.test(request.url))
  check('预览完全自含：无 HTTP(S) 资源请求', externalRequests.length === 0, JSON.stringify(externalRequests))
  report.consoleSummary = { errors: pageErrors.length, appWarnings: pageWarnings.length, harnessGpuReadbackWarnings: gpuReadbackWarnings.length, total: consoleEntries.length, exceptions: exceptions.length, httpRequests: externalRequests.length }
  report.status = checks.every((item) => item.passed) ? 'passed' : 'failed'
} catch (error) {
  report.error = String(error?.stack || error)
  console.error('[browser-check]', report.error)
  exitCode = 1
} finally {
  if (client) {
    try { await Promise.race([client.send('Browser.close', {}, 3000), wait(1500)]) } catch { /* 忽略关闭错误 */ }
    client.close()
  }
  if (child && child.exitCode === null) {
    await wait(1200)
    if (child.exitCode === null) {
      try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) } catch { /* 忽略清理错误 */ }
    }
  }
  if (profileDir && profileDir.startsWith(tmpdir())) {
    await wait(400)
    try { await rm(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) } catch { /* Edge 退出后可能短暂占用临时目录 */ }
  }
  if (report.status !== 'passed') exitCode = 1
  await writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8')
  console.log(JSON.stringify({
    status: report.status,
    checks: `${checks.filter((item) => item.passed).length}/${checks.length} passed`,
    consoleSummary: report.consoleSummary || null,
    screenshots: screenshots.map(({ file, bytes, width, height }) => ({ file, bytes, width, height })),
    report: reportPath,
    error: report.error
  }, null, 2))
}

process.exitCode = exitCode
