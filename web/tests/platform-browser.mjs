// 在 web 下运行 node tests/platform-browser.mjs。需要 Release 后端、Edge 和前端生产构建。
// 使用临时 Home 与回环端口，测试帧仅发送到这个新实例。
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, cp, writeFile, readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { startTestDeviceFeeds } from '../../tests/rgv-test-frames.mjs'

const web = resolve(import.meta.dirname, '..')
const project = join(web, '../src/RgvCollector')
const dll = process.env.RGV_TEST_EXE || process.env.RGV_TEST_DLL || join(project, 'bin/Release/net9.0-windows/RgvCollector.dll')
const build = process.argv[2] ? resolve(process.argv[2]) : join(project, 'wwwroot')
const edge = [process.env.RGV_EDGE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(path => path && existsSync(path))
assert.ok(edge && existsSync(dll) && existsSync(join(build, 'index.html')), '需要 Edge、Release 后端及前端产物')
const host = '127.0.0.1'
const freePort = () => new Promise((ok, fail) => {
  const server = createServer().once('error', fail)
  server.listen(0, host, () => { const { port } = server.address(); server.close(() => ok(port)) })
})
const [port, tcp, debugPort] = await Promise.all([freePort(), freePort(), freePort()])
const origin = 'http://' + host + ':' + port
const work = join(web, '.build-tmp')
await mkdir(work, { recursive: true })
const home = await mkdtemp(join(work, 'platform-check-'))
console.log(home)
await mkdir(join(home, 'config'))
await writeFile(join(home, 'config/service.json'), JSON.stringify({
  tcp: { listenAddress: host, port: tcp }, web: { listenAddress: host, port }, history: { enabled: true }
}))
await cp(build, join(home, 'wwwroot'), { recursive: true })
const report = { checks: [], errors: [], screenshots: [] }
function check(label, pass, detail) {
  report.checks.push({ label, pass: !!pass, detail })
  console.log(pass ? 'OK' : 'FAIL', label, detail ?? '')
  assert.ok(pass, label)
}
async function until(fn, label) {
  const end = Date.now() + 22000
  let error
  while (Date.now() < end) {
    try { const result = await fn(); if (result) return result } catch (e) { error = e }
    await wait(100)
  }
  throw Error(label + ' timeout ' + (error || ''))
}
const api = async (path, method = 'GET') => {
  const r = await fetch(origin + '/api/' + path, { method })
  if (!r.ok) throw Error(path + ' ' + r.status)
  return r.json()
}
const targets = () => fetch('http://' + host + ':' + debugPort + '/json/list').then(r => r.json())
const backend = spawn(process.env.RGV_TEST_EXE || 'dotnet', [...(process.env.RGV_TEST_EXE ? [] : [dll]), '--home=' + home], { cwd: home, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let browser, socket, sequence = 0, logs = '', stopDeviceFeeds = null
for (const stream of [backend.stdout, backend.stderr]) stream.on('data', b => { logs = (logs + b).slice(-3000) })
const pending = new Map(), requests = []
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    // 纯软件 WebGL 在切换场景后抓取窄屏全图可能超过 30 秒。
    const timeout = setTimeout(() => reject(Error(method + ' timeout')), method === 'Page.captureScreenshot' ? 120000 : 30000)
    pending.set(id, msg => {
      clearTimeout(timeout)
      msg.error ? reject(Error(msg.error.message)) : resolve(msg.result)
    })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text)
  return reply.result?.value
}
const show = expression => until(() => evaluate(expression), expression)
async function viewport(width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 920, deviceScaleFactor: 1, mobile: false })
  if (await evaluate('!!document.querySelector(".sidebar")')) {
    await show('document.querySelector(".sidebar").offsetWidth === ' + (width <= 860 ? 0 : 244))
    await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))')
  }
}
async function click(selector) {
  const point = await show(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el || el.disabled) return null
    if (el.closest('.nav')) el.scrollIntoView({block:'nearest'})
    const r = el.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
    return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null
  })()`)
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 })
  await wait(230)
}
async function shot(name) {
  await wait(280)
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(home, name + '.png'), Buffer.from(data, 'base64'))
  report.screenshots.push(name + '.png')
}
const appCalls = () => requests.filter(s => (s.startsWith('/api/') && !['/api/twin/projects', '/api/collection'].includes(s)) || s === '/ws')
const noOverflow = () => evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".topbar > *, .project-bar > *")].every(el => el.getBoundingClientRect().right <= innerWidth)')
const clients = n => until(async () => (await api('status')).wsClients === n, 'ws clients ' + n)
async function raw() {
  const dir = join(home, 'data/raw')
  const paths = (await readdir(dir, { recursive: true })).filter(s => s.endsWith('.log'))
  return (await Promise.all(paths.map(path => readFile(join(dir, path), 'utf8')))).join('').trim().split('\n')
}
try {
  const status = await until(async () => { const s = await api('status'); return s.tcp?.listening && s }, 'isolated backend')
  check('隔离实例只监听回环，使用独立数据目录', status.tcp.runtimeAddress === host && status.tcp.runtimePort === tcp && status.web.runtimeAddress === host && resolve(status.home) === home)
  const webVisuOnly = process.argv.includes('--webvisu')
  const propertiesOnly = process.argv.includes('--properties')
  const projectsOnly = propertiesOnly || process.argv.includes('--projects')
  const sidebarOnly = process.argv.includes('--sidebar')
  const motionOnly = process.argv.includes('--motion')
  const caseOnly = process.argv.includes('--case')
  const uiContextOnly = process.argv.includes('--ui-context')
  const profilesOnly = process.argv.includes('--device-profiles')
  if (!webVisuOnly && !projectsOnly && !sidebarOnly && !motionOnly && !caseOnly && !uiContextOnly) {
    stopDeviceFeeds = await startTestDeviceFeeds(host, tcp)
    await until(async () => (await api('status')).onlineCount === 3, '3 loopback test devices')
  }
  browser = spawn(edge, ['--headless=new', '--remote-debugging-port=' + debugPort, '--user-data-dir=' + join(home, 'edge'),
    '--no-first-run', '--disable-background-networking', '--disable-extensions', '--no-default-browser-check', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--hide-scrollbars', '--disable-gpu-compositing', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  const target = await until(async () => (await targets()).find(t => t.type === 'page'), 'headless Edge')
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    const { id, method, params } = message
    if (method === 'Page.javascriptDialogOpening' && params.type === 'confirm' &&
        params.message.includes('会替换当前地图、线路和信息牌')) {
      void send('Page.handleJavaScriptDialog', { accept: true })
    }
    if (id) { pending.get(id)?.(message); pending.delete(id) }
    if (method === 'Runtime.exceptionThrown' || (method === 'Runtime.consoleAPICalled' && params.type === 'error')) report.errors.push(params)
    if (method === 'Network.requestWillBeSent' || method === 'Network.webSocketCreated') requests.push(new URL(params.url || params.request.url).pathname)
  }
  for (const domain of ['Runtime', 'Network', 'Page']) await send(domain + '.enable')
  await viewport(1536)
  if (webVisuOnly) {
    const { checkWebVisu } = await import('./codesys-browser.mjs')
    await checkWebVisu({ send, show, evaluate, click, shot, check, origin, home, until })
  } else if (propertiesOnly) {
    const { checkProperties } = await import('./properties-browser.mjs')
    await checkProperties({ send, show, evaluate, click, shot, check, origin, home, viewport, until })
  } else if (profilesOnly) {
    const { checkDeviceProfiles } = await import('./device-profiles-browser.mjs')
    await checkDeviceProfiles({ send, show, evaluate, click, shot, check, origin, viewport, noOverflow, requests })
  } else if (caseOnly) {
    const { checkCase } = await import('./motion-case-browser.mjs')
    await checkCase({ send, show, evaluate, click, shot, check, origin, home, viewport, requests })
  } else if (motionOnly) {
    const { checkMotion } = await import('./live-motion-browser.mjs')
    await checkMotion({ send, show, evaluate, click, shot, check, origin, home, viewport, noOverflow, until })
  } else if (sidebarOnly) {
    const { checkSidebar } = await import('./sidebar-browser-checks.mjs')
    await checkSidebar({ send, show, evaluate, click, shot, check, origin, viewport, noOverflow, clients, appCalls })
  } else if (projectsOnly) {
    const { checkProjects } = await import('./twin-projects-checks.mjs')
    await checkProjects({ send, show, evaluate, click, shot, check, origin, home, viewport, noOverflow, until })
  } else if (uiContextOnly) {
    const { checkUiContext } = await import('./ui-context-browser.mjs')
    await checkUiContext({ send, show, evaluate, click, shot, check, origin, home, viewport, noOverflow, until })
  } else {
  await send('Page.navigate', { url: origin + '/#/parts' })
  await show('window.__partsLibraryApp?.info()?.frames > 0')
  await clients(0)
  check('独立打开部件库，工程导航按需加载且不显示虚拟小车，无设备数据订阅', !appCalls().length && !requests.some(p => /MonitorView|HistoryView|DemoView/.test(p)) && await evaluate('(()=>{const links=[...document.querySelectorAll("#nav-twin .nav-btn")];return links.length>=5&&!!document.querySelector("[data-page=projects]")&&!document.querySelector(".sys-card")&&!links.some(el=>el.textContent.includes("虚拟小车"))})()'))
  await shot('parts')
  await click('[data-page=monitor]')
  await show('document.querySelectorAll(".device-pill:not(.offline)").length === 3 && !!document.querySelector(".lf-row")')
  await clients(1)
  await click('.device-pill:nth-child(2)')
  await show('!!document.querySelector(".device-pill:nth-child(2).active") && document.querySelector(".lf-hex")?.innerText.length > 0')
  check('采集区六个入口（含独立现场操作读写卡）、单车和历史开关', await evaluate('document.querySelectorAll("#nav-collector .nav-btn").length === 6 && document.querySelectorAll("#nav-collector-field .nav-btn").length === 1 && document.querySelector("#nav-collector-field .nav-btn")?.dataset.page === "rfid" && !!document.querySelector(".agv-canvas canvas") && document.querySelector(".history-policy")?.innerText.includes("已开启")'))
  const vehicleActions = () => evaluate('[...document.querySelectorAll(".agv-actions button")].map(b => b.getAttribute("aria-label") || b.innerText.trim()).join(",")')
  check('单车只保留车体与视角操作，轨道预览归部件库', await vehicleActions() === '面板特写,复位视角,聚焦大屏')
  await click('.agv-actions .agv-detail-btn')
  await show('!!document.querySelector(".agv-stage.panel-focus")')
  await click('.agv-actions [aria-label="复位视角"]')
  await show('!document.querySelector(".agv-stage.panel-focus")')
  await click('.agv-actions [aria-label="聚焦大屏"]')
  await show('!!document.querySelector(".agv-full-panel")')
  check('车体大屏保持精简工具栏', await vehicleActions() === '面板特写,复位视角,退出大屏')
  await click('.agv-actions [aria-label="退出大屏"]')
  await show('!document.querySelector(".agv-full-panel")')
  await shot('monitor')
  await click('.wall-open')
  await show('document.querySelectorAll(".mwall canvas").length >= 3')
  await click('.mwall-head button.primary')
  await show('!document.querySelector(".mwall")')
  check('三车监控墙打开和退出', true)
  const widths = [1536, 1440, 1366, 1280, 1172, 1024, 900, 861, 760, 640, 390]
  const broken = []
  for (const width of widths) {
    await viewport(width)
    await wait(170)
    if (width === 390 || width === 760) await shot('monitor-' + width)
    if (!await noOverflow()) broken.push([width, await evaluate('[...document.querySelectorAll("body *")].filter(el=>el.getBoundingClientRect().right>innerWidth+1).map(el=>[el.className,el.getBoundingClientRect().right]).slice(0,6)')])
  }
  report.widths = broken
  console.log('overflow', broken)
  await viewport(1536); await wait(360)
  await click('[data-page=parts]')
  await show('window.__partsLibraryApp?.info()?.frames > 0')
  await clients(0)
  const count = appCalls().length
  const before = await api('frames?limit=1')
  const beforeRaw = (await raw()).length
  await click('[data-page=mapeditor]')
  await click('[data-show-files]')
  await click('[data-lines-example]')
  const modules = await show('document.querySelectorAll("[data-module-id]").length')
  await shot('map')
  await wait(5300)
  const after = await api('frames?limit=50')
  const rawLines = await raw()
  const added = after.items.filter(f => f.id > before.items[0].id)
  const matched = added.find(f => f.fields?.length && rawLines.some(line => line.trimEnd().endsWith(f.rawHex)))
  check('编辑期间无网页采集连接及轮询，三车仍写入解析历史和原始文件',
    (await api('status')).wsClients === 0 && appCalls().length === count && after.total > before.total && rawLines.length > beforeRaw && new Set(added.map(f => f.deviceKey)).size === 3 && matched,
    { history: [before.total, after.total], raw: [beforeRaw, rawLines.length], exampleId: matched?.id, extraCalls: appCalls().slice(count) })
  await evaluate('(()=>{const area=document.querySelector("[data-area=collector]");if(area?.getAttribute("aria-expanded")!=="true")area?.click();const group=document.querySelector("[data-group=collector-monitoring]");if(group?.getAttribute("aria-expanded")!=="true")group?.click();return true})()')
  await click('[data-page=monitor]')
  await clients(1)
  await show('!!document.querySelector(".device-pill:nth-child(2).active") && !!document.querySelector(".lf-row")')
  check('返回监控恢复选车，实时推送恢复', true)
  await click('[data-page=history]')
  await show('document.querySelectorAll(".hist-raw").length > 0')
  check('报文历史可见，监控内跳转复用连接', appCalls().filter(p => p === '/ws').length === 2)
  await shot('history')
  await click('[data-page=files]')
  await show('Number(document.querySelector(".files-page .stat:nth-child(2) b")?.innerText) >= 3')
  check('报文文件可见', true)
  await click('[data-page=mapeditor]')
  await clients(0)
  await show('document.querySelectorAll("[data-module-id]").length === ' + modules)
  await click('.me-undo-btn')
  await show('!document.querySelector("[data-module-id]")')
  await click('.me-redo-btn')
  await show('document.querySelectorAll("[data-module-id]").length === ' + modules)
  check('地图跨系统切换后可撤销、重做', true, modules)
  // 本轮临时图未存档。恢复初始状态后再测试旧网址，避免触发离开未保存页面提示。
  await click('.me-undo-btn')
  await show('!document.querySelector(".design-bar .dirty")')
  await evaluate('(()=>{const area=document.querySelector("[data-area=twin]");if(area?.getAttribute("aria-expanded")!=="true")area?.click();const group=document.querySelector("[data-group=twin-simulation]");if(group?.getAttribute("aria-expanded")!=="true")group?.click();return true})()')
  await click('[data-page=demo]')
  await show('!!document.querySelector(".demo-hub canvas")')
  await click('.demo-hub-tab:nth-child(2)')
  await show('!!window.__singleModeLineApp && location.hash === "#/demo?scene=single"')
  await shot('demo')
  await click('[data-page=files]')
  await show('!!document.querySelector(".files-page")')
  await clients(1)
  await click('[data-page=demo]')
  await show('!!window.__singleModeLineApp && location.hash === "#/demo?scene=single"')
  await clients(0)
  check('左侧切换工作区后恢复齿轮线场景', true)
  await send('Page.navigate', { url: origin + '/#/singleline' })
  await show('location.hash === "#/demo?scene=single" && !!window.__singleModeLineApp')
  await click('.theme-btn')
  await viewport(760); await wait(600)
  await shot('narrow')
  check('旧入口及窄屏暗色布局', await noOverflow() && await evaluate('document.documentElement.dataset.theme === "dark"'))
  check('监控顶栏及页面多种宽度适配', !broken.length, widths)
  await click('.mobile-open')
  await click('.workspace-popout')
  const other = await until(async () => (await targets()).find(t => t.id !== target.id && t.url === origin + '/#/monitor'), 'popout')
  await clients(1)
  check('两个标签同时打开，孪生场景保留，只有监控订阅', !!other && await evaluate('!!window.__singleModeLineApp'))
  }
  check('无浏览器脚本异常', report.errors.length === 0)
  report.status = 'passed'
} catch (error) {
  report.status = 'failed'
  report.error = String(error.stack)
  console.error(report.error, logs)
  if (socket?.readyState === 1) {
    console.error(await evaluate('document.body.innerText.slice(0,400)').catch(() => ''))
    await shot('failure').catch(() => {})
  }
  process.exitCode = 1
} finally {
  stopDeviceFeeds?.()
  if (socket?.readyState === 1) await send('Browser.close').catch(() => {})
  socket?.close()
  browser?.kill()
  backend.kill()
  await writeFile(join(home, 'report.json'), JSON.stringify(report, null, 2))
}
