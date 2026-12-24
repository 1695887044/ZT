import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { newLine } from '../src/components/track-models/lineConfig.js'
import { buildPortIndex, placeModuleAtPort, serializeMap } from '../src/components/track-models/trackRegistry.js'

const { chromium } = createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT || 'playwright')
const outDir = process.env.RGV_TEST_DIST || '.build-tmp/map-bind-page/dist'
const server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
const url = server.resolvedUrls.local[0]
const folder = resolve(process.env.RGV_EVIDENCE_DIR || '.build-tmp/map-bind-page/screens')
await mkdir(folder, { recursive: true })

function baseMap() {
  const line1 = newLine([], 'friction', '主线')
  const line2 = newLine([line1], 'friction', '装配线')
  const items = []
  const add = (id, moduleId, lineId, targetKey, entryPortId, params = {}) => {
    let pose = { x: 0, y: 0, z: 0, rot: 0, params }
    if (targetKey) {
      const t = buildPortIndex(items).entries.find(e => e.key === targetKey).port
      pose = placeModuleAtPort(moduleId, params, t.world, t.dir, entryPortId)
    }
    items.push({ id, moduleId, name: id, lineId, plateId: 'friction', params: pose.params, x: pose.x, y: pose.y || 0, z: pose.z, rot: pose.rot, station: null })
  }
  add('m1', 'straight', line1.id, null, null, { length: 1200 })
  add('q1', 'rotation-right', line1.id, 'm1:out', 'common')
  add('sA', 'straight', line1.id, 'q1:a', 'in', { length: 1200 })
  add('sB', 'straight', line1.id, 'q1:b', 'in', { length: 1200 })
  add('t1', 'straight', line2.id, null, null, { length: 1000 })
  items[4].z = 5000; items[4].x = 0
  add('t2', 'straight', line2.id, 't1:out', 'in', { length: 1000 })
  items[3].markers = { rfid: [{ id: '2F000103', pathId: 'through', offset: 500, side: 'right', anchor: 'rail-web' }], mark: [] }
  return { json: JSON.stringify(serializeMap(items, { lines: [line1, line2] })), line1Id: line1.id, line2Id: line2.id }
}
const fixture = baseMap()

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
const errors = [], writes = [], report = []
page.setDefaultTimeout(8000)
page.on('pageerror', e => { errors.push(e.message); console.error(e.stack?.slice(0, 400)) })
page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.log('ERR', m.text().slice(0, 250)) } })
await page.route('**/api/**', route => {
  const req = route.request(), path = new URL(req.url()).pathname
  if (req.method() !== 'GET') writes.push({ method: req.method(), path })
  const routes = {
    '/api/payload-plugins': [], '/api/status': { version: 'test', tcp: { listening: false }, uptimeSeconds: 5 },
    '/api/collection': { projectId: 'legacy', run: 'test-run', name: '测试工程' }, '/api/devices': [], '/api/plc/config': { config: { sources: [] } },
    '/api/devices/bindings': [], '/api/connections': [], '/api/assistant/state': { sessions: [], maxSessions: 4 },
    '/api/twin/projects': [], '/api/protocols': { profiles: [] },
    '/api/rfid': { port: 30000, listening: false, truncated: false, links: [], events: [], cursor: 0 }
  }
  return route.fulfill({ json: routes[path] ?? {} })
})
await page.context().routeWebSocket('**/ws**', () => {})
const el = q => page.locator(q), click = q => el(q).first().click(), btn = name => page.getByRole('button', { name, exact: true }).first().click()
const test = (ok, name) => { assert.ok(ok, name); report.push(name); console.log('PASS', name) }
const frame = async () => { await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))) }
const shot = async name => { await page.waitForTimeout(180); await page.screenshot({ fullPage: true, path: resolve(folder, name + '.png') }) }
const clickShadow = sel => page.evaluate(s => {
  const root = document.querySelector('[data-survey-view] .surface')?.shadowRoot
  const t = root?.querySelector(s)
  if (!t) throw new Error('shadow 控件未找到 ' + s)
  t.click()
}, sel)
const downloadJson = async selector => {
  const [file] = await Promise.all([page.waitForEvent('download'), click(selector)])
  return JSON.parse(await readFile(await file.path(), 'utf8'))
}
const openIoRead = async () => {
  await click('[data-show-files]')
  if (!(await el('textarea[aria-label="地图 JSON"]').isVisible().catch(() => false)))
    await page.getByRole('button', { name: '导入 / 导出', exact: true }).click()
  await click('button:has-text("读取当前")')
  const data = JSON.parse(await el('textarea[aria-label="地图 JSON"]').inputValue())
  await page.getByRole('button', { name: '导入 / 导出', exact: true }).click()
  return data
}

try {
  await page.goto(url + '#/mapeditor')
  await el('.me-svg').waitFor()
  await click('[data-show-files]')
  await page.getByRole('button', { name: '导入 / 导出', exact: true }).click()
  await el('textarea[aria-label="地图 JSON"]').fill(fixture.json)
  await click('section.me-card button.primary:text-is("导入")')
  await page.waitForFunction(() => document.querySelectorAll('.me-svg [data-module-id]').length >= 4)
  await page.getByRole('button', { name: '导入 / 导出', exact: true }).click()
  await click('[data-show-tools]')

  // 1. 学习演示页保留，作为入口跳到独立地图绑卡界面
  await click('[data-open-survey]')
  await page.waitForFunction(() => document.querySelector('[data-survey-view] .surface')?.shadowRoot?.querySelector('[data-map-binding]'))
  const h1 = await page.evaluate(() => document.querySelector('[data-survey-view] .surface').shadowRoot.querySelector('h1').textContent)
  test(h1.includes('学习演示') && await page.evaluate(() => !!document.querySelector('[data-survey-view] .surface').shadowRoot.querySelector('#forward')), '旧巡线界面保留为学习演示（前进/示例轨道仍在）')
  await clickShadow('[data-map-binding]')
  await el('[data-map-bind-view]').waitFor()
  test(await page.locator('[data-survey-view]').count() === 0 && await el('dialog.binding-dialog').count() === 0 && page.url().endsWith('#/mapbind'), '点地图绑卡进入独立界面，不再盖在学习示例场景或旧弹窗上')
  await el('dialog[open]').filter({ hasText: '选择要绑卡的地图' }).waitFor()
  test(await el('dialog[open] select').count() === 0, '无车辆连接也可进入并自动弹出地图选择（弹窗无车辆下拉）')

  // 2. 选地图后弹窗绑定线路
  await btn('下一步：绑定线路')
  const lineDlg = el('dialog[open]').filter({ hasText: '绑定工作线路' })
  await lineDlg.waitFor()
  test(await lineDlg.locator('[data-line-option]').count() === 2, '线路绑定弹窗列出地图内两条线路且不选车')
  await lineDlg.locator(`[data-line-option="${fixture.line1Id}"] input`).check()
  await btn('进入这条线路')
  await page.locator('[data-bind-3d][data-scene-ready="1"]').waitFor()

  const ids3d = () => el('[data-bind-3d]').getAttribute('data-instance-ids')
  test(await ids3d() === 'm1,q1,sA,sB' && await el('[data-bind-3d]').getAttribute('data-preview-modules') === '4', '选主线后 3D 只渲染主线 4 件，不含装配线 t1/t2')
  test((await el('[data-mb-start-state]').innerText()) === '请先定义起点' && await el('[data-mb-need-start]').isVisible(), '进入线路后首先要求定义起点')

  // 3. 未设起点时输入读卡序列也不跑匹配
  await el('[data-mb-manual]').fill('2F000102\n2F000103')
  await page.waitForTimeout(350)
  test(await el('[data-mb-step="0"]').count() === 0, '未定义起点前不执行读卡序列匹配')

  // 4. 表单定义纯空间起点，顺序匹配并写入
  await el('[data-start-path]').selectOption(JSON.stringify(['m1', 'through']))
  await el('[data-start-offset]').fill('200')
  await click('[data-apply-start]')
  await el('[data-mb-step="0"]').waitFor()
  test(await el('[data-bind-3d]').getAttribute('data-3d-start-offset') === '200' && await el('[data-mb-start-state]').innerText() === '起点已定义', '起点处无 RFID 也可定义空间起点并显示起点旗标数据')
  test(await el('[data-mb-step="0"]').getAttribute('data-mb-status') === 'ambiguous', '空间起点后的新卡遇到多分支仍不盲猜')

  await el('[data-mb-step="0"] [data-mb-step-path]').selectOption(JSON.stringify(['sB', 'through']))
  await el('[data-mb-step="0"] [data-mb-step-offset]').fill('200')
  await el('[data-mb-step="0"] [data-mb-step-offset]').press('Tab')
  await page.waitForFunction(() => document.querySelector('[data-mb-step="1"]')?.getAttribute('data-mb-status') === 'existing')
  await el('[data-mb-step="0"]').click()
  await page.waitForFunction(() => document.querySelector('[data-bind-3d]')?.getAttribute('data-highlight-instance') === 'sB')
  test(await el('[data-bind-3d]').getAttribute('data-highlight-offset') === '200', '人工选支后后续底图卡自动吸附且 3D 高亮同步')

  const evidence = await downloadJson('[data-mb-export]')
  test(evidence.version === 2 && evidence.startPoint?.offset === 200 && evidence.branches.some(b => b.exitPort === 'b' && b.fromUid === '起点'), '证据 JSON v2 包含空间起点和起点→B 支路证据')

  test(await el('[data-mb-apply]').isDisabled(), '未勾选核对时写入按钮不可用')
  await el('[data-mb-confirm]').check()
  await click('[data-mb-apply]')
  await el('.mb-success').waitFor()
  test(await page.locator('[data-map-bind-view]').count() === 1 && (await el('.mb-success').innerText()).includes('已把当前线路的 1 个新 RFID 点位写入'), '独立页面内原子写入当前线路且不强制跳走')
  await click('[data-3d-focus]'); await page.waitForTimeout(200)
  const tagBox = await el('[data-bind-3d] .row-tag').boundingBox()
  test(tagBox && tagBox.width < 220 && tagBox.height < 40, '写入后镜头特写卡位标签为小浮标，不遮挡轨道')
  await shot('独立地图绑卡-主线特写浮标')
  await shot('独立地图绑卡-主线已写入')

  // 5. 切换装配线只显示装配线，切回主线进度不丢
  await el('[data-mb-line-select]').selectOption(fixture.line2Id)
  await page.waitForFunction(() => document.querySelector('[data-bind-3d]')?.getAttribute('data-instance-ids') === 't1,t2')
  test(await el('[data-bind-3d]').getAttribute('data-preview-modules') === '2' && await el('[data-mb-start-state]').innerText() === '请先定义起点', '切到装配线只渲染装配线 2 件且起点独立')
  await shot('独立地图绑卡-装配线3D')
  // 在装配线 3D 画布上网格尝试点击轨道，验证射线拾取直接设起点
  const canvas = el('[data-bind-3d] canvas'), cb = await canvas.boundingBox()
  outer: for (const fy of [0.35, 0.45, 0.5, 0.55, 0.65]) {
    for (const fx of [0.3, 0.4, 0.5, 0.6, 0.7]) {
      await page.mouse.click(cb.x + cb.width * fx, cb.y + cb.height * fy)
      await page.waitForTimeout(40)
      if ((await el('[data-bind-3d]').getAttribute('data-3d-start-instance')) !== '') break outer
    }
  }
  const clickedStart = await el('[data-bind-3d]').getAttribute('data-3d-start-instance')
  test(clickedStart === 't1' || clickedStart === 't2', '直接点击装配线 3D 轨道可拾取起点位置（实例 ' + clickedStart + '）')
  await el('[data-mb-line-select]').selectOption(fixture.line1Id)
  await page.waitForFunction(() => document.querySelector('[data-bind-3d]')?.getAttribute('data-instance-ids') === 'm1,q1,sA,sB')
  const sbOff = await el('[data-bind-3d]').getAttribute('data-3d-start-offset'), sbState = (await el('[data-mb-start-state]').innerText()).trim(); test(sbOff === '200' && sbState === '起点已定义', '切回主线后主线起点与绑定结果保留')

  // 6. 撤销写入，验证编辑器历史栈可用
  await btn('返回地图编辑')
  await el('.me-svg').waitFor(); await frame()
  await click('.me-undo-btn'); await frame()
  const undone = await openIoRead()
  const sBMap = undone.modules.find(m => m.id === 'sB')
  test(sBMap.markers.rfid.length === 1 && undone.modules.length === 6, '一次撤销撤回本次点位写入，轨道数量不变')

  // 7. 窄屏与状态保持
  await page.setViewportSize({ width: 390, height: 880 }); await frame()
  await page.evaluate(() => { location.hash = '#/mapbind' })
  await el('[data-map-bind-view]').waitFor()
  await page.waitForTimeout(400)
  const widthOk = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
  test(widthOk && await el('dialog[open]').count() === 0, '390px 窄屏无横向溢出，且从地图返回绑卡页保留已选线路不强制重开弹窗')
  await shot('独立地图绑卡-窄屏')

  test(errors.length === 0 && writes.length === 0, '无页面运行错误，全程零非 GET 请求与设备指令')
  await writeFile(resolve(folder, 'results.json'), JSON.stringify({ report, errors, writes }, null, 2))
} catch (e) {
  await shot('failed')
  console.log('BODY', (await page.locator('body').innerText()).slice(0, 1400))
  process.exitCode = 1
  throw e
} finally {
  await browser.close()
  await server?.close()
}
