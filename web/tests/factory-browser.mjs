// 例：在 web 下将 FACTORY_PLAYWRIGHT 指向本机 playwright 包，传入本地 Vite 预览根地址。
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)(process.env.FACTORY_PLAYWRIGHT || 'playwright')
const base = process.argv[2] || 'http://127.0.0.1:4518/'
assert.equal(new URL(base).hostname, '127.0.0.1')
const out = resolve(process.argv[3] || '.build-tmp/factory-browser')
await mkdir(out, { recursive: true })
const report = { base, checks: [], errors: [], requests: [], screens: [] }
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader']
})
try {
  const p = await browser.newPage({ viewport: { width: 1540, height: 970 } })
  p.setDefaultTimeout(25000)
  const check = (name, cond) => {
    console.log(cond ? 'OK' : 'FAIL', name)
    report.checks.push({ name, pass: !!cond })
    assert.ok(cond, name)
  }
  p.on('pageerror', (e) => report.errors.push(e.stack))
  p.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text())
  })
  await p.route('**/api/**', (r) => {
    report.requests.push(r.request().url())
    r.fulfill({ json: [] })
  })
  const f = p.locator('[data-factory]'),
    time = async () => Number(await f.getAttribute('data-time'))
  const click = (sel) => p.locator(sel).click()
  const shot = async (name) => {
    await p.screenshot({ path: out + '/' + name + '.png' })
    report.screens.push(name)
  }
  const wait = (ms) => p.waitForTimeout(ms)
  const action = (k) => click('[data-event=' + k + ']')
  await p.goto(base + '#/demo?scene=factory')
  await f.locator('canvas').waitFor()
  await wait(2000)
  check(
    '直达工厂和 32 辆车',
    (await f.getAttribute('data-count')) === '32' && (await time()) > 0 && p.url().endsWith('scene=factory')
  )
  await shot('factory')
  check('工厂无 API 订阅', !report.requests.length)
  await click('[data-pause]')
  await wait(500)
  const t = await time()
  await wait(620)
  check('暂停冻结', t === (await time()))
  await click('[data-angle=A]')
  await wait(1900)
  await shot('dock')
  await action('full')
  check('满料不再叫料', await p.locator('[data-event=urgent]').isDisabled())
  await action('restore')
  await action('urgent')
  for (const k of ['lock', 'blocked', 'fault']) await action(k)
  check(
    '故障及互锁',
    (await f.innerText()).includes('31 / 32') &&
      (await f.locator('.events [aria-pressed=true]').count()) === 3
  )
  await shot('events')
  await action('restore')
  await click('[data-pause]')
  await wait(650)
  check('设备恢复', (await f.innerText()).includes('32 / 32') && (await time()) > t)
  await p.selectOption('select[aria-label=跟随车辆]', 'H01')
  await wait(1600)
  await shot('sky')
  check('跟车', (await f.locator('.script').innerText()).includes('H01'))
  await click('[data-expand]')
  check('大屏', await f.evaluate((e) => e.classList.contains('expanded')))
  await p.keyboard.press('Escape')
  await click('[data-reset]')
  await p.selectOption('select[aria-label=仿真速度]', '4')
  await click('[data-tour]')
  const chapters = []
  let auto = false
  const start = Date.now()
  while (Date.now() - start < 150000) {
    const part = await p.evaluate(() => [
      document.querySelector('[data-chapter]')?.dataset.chapter,
      document.querySelector('[data-event=blocked]').getAttribute('aria-pressed')
    ])
    if (part[0] == null) break
    if (part[1] === 'true') auto = true
    if (!chapters.includes(part[0])) {
      chapters.push(part[0])
      console.log('chapter', part[0])
      if (['3', '5', '7'].includes(part[0])) {
        await wait(1200)
        await shot('tour-' + part[0])
      }
    }
    await wait(160)
  }
  report.chapters = chapters
  check(
    '三分钟九段讲解和自动恢复',
    chapters.join() === '0,1,2,3,4,5,6,7,8' &&
      auto &&
      (await f.locator('[data-chapter]').count()) === 0 &&
      (await f.locator('.events [aria-pressed=true]').count()) === 0
  )
  await click('[data-reset]')
  await click('[data-angle=gear]')
  await wait(2200)
  await shot('gear')
  await p.getByRole('tab', { name: '齿轮线', exact: true }).click()
  await p.waitForSelector('[data-single-line-view]')
  await wait(300)
  const frozen = await time()
  await wait(450)
  check('隐藏后停止仿真', (await time()) === frozen)
  await p.getByRole('tab', { name: '摩擦线', exact: true }).click()
  await wait(700)
  check('切回摩擦线', p.url().endsWith('#/demo') && (await p.locator('.demo-hub canvas:visible').count()) > 0)
  await p.getByRole('tab', { name: '智能物流工厂' }).click()
  await wait(900)
  check('重开保留进度', (await time()) > frozen)
  await p.setViewportSize({ width: 760, height: 900 })
  await click('[data-angle=global]')
  await wait(2000)
  await shot('mobile')
  check('760 像素无横向溢出', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.evaluate(() => {
    location.hash = '#/parts'
  })
  await wait(1400)
  check('部件库和卸载', (await f.count()) === 0 && (await p.locator('canvas:visible').count()) > 0)
  check('浏览器无错误', !report.errors.length)
} finally {
  console.log(report.errors.slice(0, 3))
  await writeFile(out + '/report.json', JSON.stringify(report, null, 2))
  await browser.close()
}
