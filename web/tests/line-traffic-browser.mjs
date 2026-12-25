// 在 web 目录用隔离构建和本机 Edge 验收，拦截全部业务接口。
import { createRequire } from 'node:module'
import { preview } from 'vite'
import { resolve } from 'node:path'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sample from '../../docs/ai-engineering/examples/two-lines.map.json' with { type: 'json' }

const { chromium } = createRequire(import.meta.url)('playwright')
const dir = resolve('../docs/code-changes/assets/2026-12-23-multi-cars')
await mkdir(dir, { recursive: true })
const outDir = process.argv[2] || '.build-tmp/fleet/dist'
const server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 4251 } })
const browser = await chromium.launch({ executablePath: process.env.RGV_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1460, height: 970 } })
const checks = [], errors = [], samples = [], writes = []
const check = (what, ok) => { assert.ok(ok, what); checks.push(what); console.log(what) }
page.on('pageerror', err => { errors.push(err.stack); console.log(err.stack) })
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
await page.routeWebSocket('**/ws**', () => {})
await page.route('**/api/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname
  if (request.method() !== 'GET') writes.push(path)
  if (path.startsWith('/api/payload-plugins/')) return route.fulfill({ contentType: 'text/javascript', body: await readFile('../deploy/payloads/' + path.split('/').pop()) })
  const data = { '/api/payload-plugins': ['xyz-stage.payload.js', 'side-lift.payload.js'].map(file => ({ file, version: 'test' })),
    '/api/status': { version: 'offline', tcp: { listening: false }, uptimeSeconds: 5 }, '/api/collection': { projectId: 'legacy', run: 1 },
    '/api/devices': [], '/api/plc/config': { config: { sources: [] } }, '/api/devices/bindings': [], '/api/connections': [],
    '/api/assistant/state': { sessions: [], maxSessions: 4 }, '/api/twin/projects': [], '/api/protocols': { profiles: [] } }
  return route.fulfill({ json: data[path] ?? {} })
})
const button = name => page.getByRole('button', { name, exact: true }).first().click()
const shot = name => page.screenshot({ path: dir + '/fleet-' + name + '.png', fullPage: true })
const choices = () => page.locator('.demo-payload-select').evaluateAll(list => list.map(el => el.value))
const positions = () => page.locator('[data-travel]').evaluateAll(list => list.map(el => Number.parseInt(el.textContent)))
const load = (id, type) => page.getByLabel(id + ' 载荷', { exact: true }).selectOption(type)
const map = structuredClone(sample)
for (const line of map.lines) {
  line.vehicles = [line.vehicle, { ...line.vehicle, id: line.id + '-B' }]
  delete line.vehicle
}
const ids = map.lines.flatMap(line => line.vehicles.map(v => v.id))
const importMap = async value => {
  await button('导入 / 导出')
  const editor = page.getByLabel('地图 JSON')
  await editor.fill(JSON.stringify(value))
  await button('导入')
  if (await editor.isVisible()) await button('导入 / 导出')
}
try {
  await page.goto(server.resolvedUrls.local[0] + '#/mapeditor')
  await importMap(map)
  await button('3D 预览')
  await page.locator('.line-summary[data-running-lines="0"]').waitFor()
  assert.deepEqual(await page.locator('.line-vehicle').evaluateAll(list => list.map(el => el.dataset.vehicleId)), ids)
  check('静态预览分线列出四车，未启动', await page.locator('[data-travel]').count() === 0)
  await page.getByLabel('仿真速度').fill('3200')
  await page.getByLabel('仿真速度').press('Tab')
  await button('试运行当前拼装')
  await page.locator('[data-running-lines="2"][data-running-cars="4"]').waitFor()
  await page.locator('.demo-payload-select option[value=xyz-stage]').first().waitFor({ state: 'attached' })
  check('双线四辆车均有独立载荷选择', (await choices()).length === 4)
  check('齿条车和侧挂插件适配限制', await page.locator('.demo-payload-select option[value=pallet]').count() === 2 && !await page.locator('.demo-payload-select option[value=side-lift]').count())
  await load(ids[0], 'pallet')
  await load(ids[1], 'lift_dual_belt')
  await button('顶升')
  await load(ids[2], 'xyz-stage')
  await load(ids[3], 'xyz-stage')
  const configured = ['pallet', 'lift_dual_belt', 'xyz-stage', 'xyz-stage']
  assert.deepEqual(await choices(), configured)
  check('两车分别挂载顶升与托盘，齿条两车各自加载插件', await page.locator('.payload-status').getByText('手动预览').count() === 2)
  for (const [id, x] of [[ids[2], '12'], [ids[3], '34']]) {
    await page.locator('.demo-payload-row').filter({ hasText: id }).locator('[data-bind-payload]').click()
    await page.getByLabel('axisX', { exact: true }).fill(x)
    await page.locator('.payload-dialog button[type=submit]').click()
  }
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('rgv.payloads.v1.map')))
  check('两齿条车插件手动值独立保存', [12, 34].every((x, i) => settings.bindings[ids[2 + i] + '/xyz-stage'].fields.axisX.value === x))
  await shot('run')
  // 软件渲染时一帧可能超过一秒，等里程真实变化再采样。
  for (let i = 0; i < 12; i++) {
    const row = await positions()
    samples.push(row)
    if (i >= 5 && ids.every((id, j) => new Set(samples.map(s => s[j])).size >= 4)) break
    await page.waitForFunction(last => [...document.querySelectorAll('[data-travel]')].some((el, j) => Number.parseInt(el.textContent) !== last[j]), row, { timeout: 60000 })
  }
  check('摩擦车保持距离', samples.every(([a, b]) => Math.min(Math.abs(a - b), 13200 - Math.abs(a - b)) >= 838))
  check('齿轨往返保持顺序', samples.every(([, , a, b]) => b - a >= 330))
  check('四车各自推进', ids.every((id, i) => new Set(samples.map(row => row[i])).size >= 4))
  await button('暂停')
  const paused = await positions()
  await page.waitForTimeout(550)
  assert.deepEqual(await positions(), paused)
  check('暂停锁定各自里程', true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await shot('mobile')
  check('390 像素页面无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= 391))
  check('两块常驻信息牌不互相遮挡', await page.locator('.sign-card').evaluateAll(cards => {
    const [a, b] = cards.map(card => card.getBoundingClientRect())
    return a && b && (a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left)
  }))
  await page.setViewportSize({ width: 1460, height: 970 })
  await button('复位')
  await button('编辑地图')
  await button('试运行当前拼装')
  assert.deepEqual(await choices(), configured)
  check('重建后四车按原车号重新装配', true)
  await button('编辑地图')
  const crowded = structuredClone(map)
  const rack = crowded.lines[1]
  rack.vehicles.push(...Array.from({ length: 30 }, (_, i) => ({ id: 'X-' + i, driveType: 'pin-rack' })))
  page.once('dialog', d => d.type() === 'confirm' && d.message().includes('「导入地图 JSON」会替换当前地图')
    ? d.accept() : d.dismiss())
  await importMap(crowded)
  await button('试运行当前拼装')
  await page.locator('[data-running-lines="1"][data-running-cars="2"]').waitFor()
  check('拥挤线给出车距不足提示，另一线可独立行车', (await page.locator('.line-warning').innerText()).includes('车距不足'))
  await shot('crowded')
  check('无页面异常或错误输出', !errors.length)
  check('未产生写请求', !writes.length)
} catch (err) {
  await shot('error')
  throw err
} finally {
  await writeFile(dir + '/fleet-browser.json', JSON.stringify({ checks, errors, samples, writes }, null, 2))
  await browser.close()
  await server.close()
}
