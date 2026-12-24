// 隔离回环测试首次部署 SOP：只启动临时端口的采集进程，不安装/停止任何系统服务或证书。
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'

const root = resolve('.')
const webDir = resolve(process.argv[2] || join(root, '.build-tmp', 'sop-web-2'))
const binDir = resolve(process.argv[3] || join(root, '.build-tmp', 'sop-artifacts', 'bin', 'RgvCollector', 'debug'))
const exe = join(binDir, 'RgvCollector.exe')
assert.ok(existsSync(exe), 'RgvCollector.exe not found: ' + exe)
assert.ok(existsSync(join(webDir, 'index.html')), 'web build not found: ' + webDir)

const work = mkdtempSync(join(root, '.build-tmp', 'sop-api-test-'))
const home = join(work, 'mock-home')
mkdirSync(join(home, 'config'), { recursive: true })
cpSync(webDir, join(home, 'wwwroot'), { recursive: true })

async function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer()
    s.on('error', fail)
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) })
  })
}
const webPort = await freePort()
let tcpPort = await freePort()
while (tcpPort === webPort) tcpPort = await freePort()
writeFileSync(join(home, 'config', 'service.json'), JSON.stringify({
  serviceName: 'RgvSopTest',
  web: { listenAddress: '127.0.0.1', port: webPort, allowLan: false },
  tcp: { listenAddress: '127.0.0.1', port: tcpPort }
}))
writeFileSync(join(home, 'config', 'plc.json'), JSON.stringify({ enabled: false, sources: [] }))

const child = spawn(exe, ['--home=' + home], { cwd: binDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
for (const s of [child.stdout, child.stderr]) s.on('data', d => { log = (log + d).slice(-6000) })
const base = 'http://127.0.0.1:' + webPort
const py = process.env.PYTHON || 'python'

function extractZip(zipBytes, label) {
  const zipFile = join(work, label + '.zip')
  const dest = join(work, label)
  writeFileSync(zipFile, zipBytes)
  const script = join(work, 'unzip-' + label + '.py')
  writeFileSync(script, 'import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert z.testzip() is None\n print("|".join(z.namelist()))\n z.extractall(sys.argv[2])\n', 'utf8')
  const r = spawnSync(py, ['-X', 'utf8', script, zipFile, dest], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return { dir: dest, names: r.stdout.trim().split('|') }
}

function parsePs51(file) {
  const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const code = `$t=$null; $e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file.replaceAll("'", "''")}',[ref]$t,[ref]$e); if($e.Count){$e|%{$_.Message};exit 1}else{'parse-ok'}`
  const r = spawnSync(ps, ['-NoProfile', '-Command', code], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  return true
}

let browser
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/status'); if (r.ok) { ready = true; break } } catch {}
    await sleep(150)
  }
  assert.ok(ready, 'collector did not start: ' + log)

  const center = await (await fetch(base + '/api/system/update-center')).json()
  assert.deepEqual(center, { configured: false })
  const emptyHistory = await (await fetch(base + '/api/system/update-center/history')).json()
  assert.deepEqual(emptyHistory, [])

  const historyDir = join(home, '.rgv-updates', 'center')
  mkdirSync(historyDir, { recursive: true })
  writeFileSync(join(historyDir, 'history.json'), JSON.stringify(Array.from({ length: 7 }, (_, i) => ({
    id: 'upgrade-' + i, action: 'upload', from: '1.0.' + (i + 4), to: '1.0.' + (i + 5),
    kind: i % 2 ? '网页更新' : '完整更新', mode: 'Windows 服务',
    actor: { name: '不得返回的管理员', address: '192.0.2.10' },
    started: '2026-12-24T14:10:50.000Z', finished: '2026-12-24T14:10:52.000Z',
    state: 'succeeded', step: 'Check', message: '操作完成，运行检查通过。', notes: '测试更新说明 ' + i
  }))))
  const historyResponse = await fetch(base + '/api/system/update-center/history')
  assert.equal(historyResponse.status, 200)
  const history = await historyResponse.json()
  assert.equal(history.length, 5)
  assert.equal(history[0].id, 'upgrade-0')
  assert.equal(history[0].notes, '测试更新说明 0')
  assert.ok(!JSON.stringify(history).includes('不得返回的管理员'))
  assert.ok(!JSON.stringify(history).includes('192.0.2.10'))

  const info = await (await fetch(base + '/api/system/update-center/setup-info')).json()
  assert.equal(info.webPort, webPort)
  assert.equal(info.tcpPort, tcpPort)
  assert.equal(info.localScriptsReady, false)
  assert.ok(Array.isArray(info.privateAddresses))

  const certRes = await fetch(base + '/api/system/update-center/laptop-cert-tool')
  assert.equal(certRes.status, 200)
  assert.match(certRes.headers.get('content-type') || '', /application\/zip/)
  const certZip = extractZip(Buffer.from(await certRes.arrayBuffer()), 'laptop-cert')
  assert.deepEqual(certZip.names.sort(), ['README.txt', 'generate-client-cert.cmd', 'generate-client-cert.ps1'])
  const certPs = join(certZip.dir, 'generate-client-cert.ps1')
  assert.deepEqual([...readFileSync(certPs).subarray(0, 3)], [0xef, 0xbb, 0xbf])
  assert.ok(parsePs51(certPs))
  assert.ok(!readFileSync(join(certZip.dir, 'generate-client-cert.cmd'), 'latin1').includes('\n') || readFileSync(join(certZip.dir, 'generate-client-cert.cmd'), 'latin1').includes('\r\n'))

  // 参数拒绝：非私网、非本机、注入字符、短指纹、端口冲突、超大请求
  if (info.privateAddresses.length) {
    const valid = { serverAddress: info.privateAddresses[0], clientAddress: info.privateAddresses[0], administrator: '张工', clientSha256: 'a'.repeat(64), port: 30122 }
    const cases = [
      { ...valid, serverAddress: '8.8.8.8' },
      { ...valid, serverAddress: '10.99.99.99' },
      { ...valid, clientAddress: '127.0.0.1' },
      { ...valid, administrator: "Admin'; exit" },
      { ...valid, clientSha256: '1234' },
      { ...valid, port: webPort },
      null
    ]
    for (const c of cases) {
      const r = await fetch(base + '/api/system/update-center/setup-script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) })
      assert.equal(r.status, 400, JSON.stringify(c))
      assert.ok((await r.json()).error)
    }
    const big = await fetch(base + '/api/system/update-center/setup-script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(20000) }) })
    assert.equal(big.status, 400)

    const okRes = await fetch(base + '/api/system/update-center/setup-script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(valid) })
    assert.equal(okRes.status, 200, await okRes.clone().text())
    const pkg = extractZip(Buffer.from(await okRes.arrayBuffer()), 'setup-pkg')
    assert.deepEqual(pkg.names.sort(), ['README.txt', 'setup-remote-upgrade.cmd', 'setup-remote-upgrade.ps1'])
    const psPath = join(pkg.dir, 'setup-remote-upgrade.ps1')
    const text = readFileSync(psPath, 'utf8')
    assert.ok(text.startsWith('﻿#requires'))
    assert.ok(text.includes("$serverAddress = '" + valid.serverAddress + "'"))
    assert.ok(text.includes("$fingerprint = '" + valid.clientSha256.toUpperCase() + "'"))
    assert.ok(!text.includes('__SERVER_ADDRESS__'))
    assert.ok(parsePs51(psPath))

    // 非提权 + 假目录：必须在任何安装/写配置前拒绝
    const fakeDir = join(work, 'fake-full-pkg')
    mkdirSync(join(fakeDir, 'config'), { recursive: true })
    mkdirSync(join(fakeDir, 'update-center'), { recursive: true })
    cpSync(exe, join(fakeDir, 'RgvCollector.exe'))
    cpSync(join(home, 'config', 'service.json'), join(fakeDir, 'config', 'service.json'))
    writeFileSync(join(fakeDir, 'offline-service.ps1'), 'throw "SHOULD_NOT_RUN"')
    writeFileSync(join(fakeDir, 'update-center', 'update-center.ps1'), 'throw "SHOULD_NOT_RUN"')
    writeFileSync(join(fakeDir, 'update-center', 'RgvUpdateService.exe'), 'MZ')
    const beforeCfg = readFileSync(join(fakeDir, 'config', 'service.json'), 'utf8')
    const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // 脚本位于 work 子目录而非 fakeDir：复制进假目录再测
    const fakeScript = join(fakeDir, 'setup-remote-upgrade.ps1')
    cpSync(psPath, fakeScript)
    const run2 = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fakeScript, '-Elevated'], { cwd: fakeDir, encoding: 'utf8', timeout: 20000 })
    assert.notEqual(run2.status, 0)
    assert.match(run2.stdout + run2.stderr, /UAC/)
    assert.equal(readFileSync(join(fakeDir, 'config', 'service.json'), 'utf8'), beforeCfg)
    assert.ok(!existsSync(join(fakeDir, 'update-center', 'settings.json')))
  }
  console.log('PASS SOP and upgrade history APIs: entry shape unchanged, history redaction/limit, zip packages, PS5.1 parse, validation, non-elevated guard')

  // 浏览器交互验收
  const req = createRequire(import.meta.url)
  const pwPath = process.env.RGV_PLAYWRIGHT
  let hasPlaywright = Boolean(pwPath)
  if (!hasPlaywright) { try { req.resolve('playwright'); hasPlaywright = true } catch {} }
  if (hasPlaywright) {
    const { chromium } = req(pwPath || 'playwright')
    browser = await chromium.launch({ channel: 'msedge', headless: true })
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(e.message))
    await page.goto(base + '/#/upgrade')
    await page.getByRole('heading', { name: '首次部署引导（SOP）' }).waitFor()
    await page.getByText('尚未配置升级中心').waitFor()
    assert.equal(await page.getByRole('button', { name: '重新检查' }).count(), 1)
    await page.locator('#sop-admin').fill('张工')
    await page.locator('#sop-fp').fill('aa:bb ' + 'cd'.repeat(31))
    await page.locator('#sop-fp').blur()
    assert.equal(await page.locator('#sop-fp').inputValue(), ('AABB' + 'CD'.repeat(31)).toUpperCase().slice(0, 64))
    if (!(await page.locator('#sop-cip').inputValue())) await page.locator('#sop-cip').fill(info.privateAddresses[0] || '192.168.2.66')
    await page.getByText('参数准备 3/3').waitFor()

    // 点击下载定制包，捕获浏览器下载文件
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /下载一键部署包/ }).click()
    ])
    assert.equal(dl.suggestedFilename(), 'RGV-one-click-setup.zip')
    const dlPath = join(work, 'browser-download.zip')
    await dl.saveAs(dlPath)
    assert.ok(readFileSync(dlPath).length > 1000)
    await page.getByText('部署包已生成，请在工程电脑上完成这 3 下操作').waitFor()

    // 窄屏无横向溢出
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: join(work, 'sop-mobile.png'), fullPage: true })
    await page.setViewportSize({ width: 1366, height: 900 })
    await page.screenshot({ path: join(work, 'sop-desktop.png'), fullPage: true })

    // 写入升级中心配置后重新检查 -> 显示入口与可折叠 SOP
    if (info.privateAddresses.length) {
      mkdirSync(join(home, 'update-center'), { recursive: true })
      writeFileSync(join(home, 'update-center', 'settings.json'), JSON.stringify({ listenAddress: info.privateAddresses[0], port: 30122 }))
      await page.getByRole('button', { name: '检查部署结果' }).click()
      await page.getByRole('link', { name: /打开升级中心/ }).waitFor()
      await page.getByRole('heading', { name: '最近升级记录' }).waitFor()
      await page.getByText('v1.0.4 → v1.0.5').waitFor()
      await page.getByText('测试更新说明 0').waitFor()
      assert.equal(await page.getByRole('heading', { name: '首次部署引导（SOP）' }).count(), 0)
      await page.getByRole('button', { name: /首次部署 SOP/ }).click()
      await page.getByRole('heading', { name: '首次部署引导（SOP）' }).waitFor()
    }
    assert.deepEqual(pageErrors, [])
    await context.close()
    console.log('PASS browser SOP: stepper, fingerprint cleanup, download, mobile width, recheck and toggle')
    console.log('screenshots in', work)
  } else {
    console.log('SKIP browser (set RGV_PLAYWRIGHT to run)')
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  child.kill()
  await Promise.race([new Promise(r => child.once('exit', r)), sleep(5000)])
}
