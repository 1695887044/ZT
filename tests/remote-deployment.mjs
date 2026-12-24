import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('clean full release defaults enable private-LAN Web and expose the RGV TCP listener on all interfaces', () => {
  const release = read('deploy/offline-release.ps1')
  const match = release.match(/\$settings='([^']+)'/)
  assert.ok(match, 'release builder should define clean service defaults')
  const settings = JSON.parse(match[1])
  assert.equal(settings.web.listenAddress, '127.0.0.1')
  assert.equal(settings.web.allowLan, true)
  assert.equal(settings.tcp.listenAddress, '0.0.0.0')
  assert.equal(settings.tcp.port, 30121)
  const sourceConfig = JSON.parse(read('src/RgvCollector/Config/service.json'))
  assert.equal(sourceConfig.web.listenAddress, '127.0.0.1')
  assert.equal(sourceConfig.web.allowLan, true)
  assert.equal(sourceConfig.tcp.listenAddress, '0.0.0.0')
})

test('LAN Web mode binds loopback plus each currently available private IPv4 address', () => {
  const program = read('src/RgvCollector/Program.cs')
  assert.match(program, /cfg\.Web\.AllowLan\s*\?\s*WebNetwork\.Available\(\)\.Where\(n\s*=>\s*n\.IsPrivate\)/)
  assert.match(program, /options\.Listen\(webAddress,\s*webPort\)/)
  assert.match(program, /foreach\s*\(var address in lanAddresses \?\? \[\]\) options\.Listen\(IPAddress\.Parse\(address\), webPort\)/)
})

test('full release includes one-click workstation setup and laptop certificate helper', () => {
  const release = read('deploy/offline-release.ps1')
  assert.match(release, /一键部署远程升级\.cmd.*一键部署远程升级\.ps1/)
  assert.match(release, /generate-client-cert\.cmd.*generate-client-cert\.ps1/)
  assert.match(release, /笔记本远程升级配置指南\.txt/)
  const verify = read('tests/verify-full-release.ps1')
  for (const file of [
    '一键部署远程升级.cmd',
    '一键部署远程升级.ps1',
    'update-center/generate-client-cert.cmd',
    'update-center/generate-client-cert.ps1',
    '笔记本远程升级配置指南.txt'
  ]) assert.ok(verify.includes(file), `full release verifier should require ${file}`)
})

test('laptop setup guide matches certificate, trust, network, and signed-upload workflow', () => {
  const guide = read('deploy/笔记本远程升级配置指南.txt')
  for (const text of [
    'generate-client-cert.cmd',
    'ClientSha256',
    '固定私网 IPv4 地址',
    '一键部署远程升级.cmd',
    'Server certificate SHA-256',
    'Cert:\\CurrentUser\\Root',
    'https://工程电脑私网IP:30122/',
    '.rgvupdate',
    '1.0.3 ZIP 不含'
  ]) assert.ok(guide.includes(text), `laptop guide should explain ${text}`)
})

test('remote upgrade manual describes the published full-package version and private-LAN Web setup', () => {
  const manual = read('docs/远程升级中心.md')
  assert.match(manual, /1\.0\.12 完整发行包根目录附带一键部署工具和\[笔记本远程升级配置指南\]/)
  assert.match(manual, /Web 管理页设为本机及所有私有 IPv4 网卡可访问/)
  assert.doesNotMatch(manual, /将 Web 管理页设为 `127\.0\.0\.1`/)
})

test('one-click setup enables private-LAN Web and limits Web/TCP firewall to the local subnet', () => {
  const setup = read('deploy/一键部署远程升级.ps1')
  assert.match(setup, /\$cfg\.tcp\.listenAddress = '0\.0\.0\.0'/)
  assert.match(setup, /\$cfg\.web\.listenAddress = '127\.0\.0\.1'/)
  assert.match(setup, /\$cfg\.web\.allowLan = \$true/)
  assert.equal((setup.match(/Ensure-CollectorFirewallRule -Name/g) || []).length, 2)
  assert.equal((setup.match(/\$null = Test-CollectorFirewallRule -Name/g) || []).length, 2)
  assert.equal((setup.match(/-RemoteAddress LocalSubnet/g) || []).length, 1)
  assert.match(setup, /-Profile Domain,Private[\s\S]*?-RemoteAddress LocalSubnet/)
  assert.match(setup, /-ClientAddress \$clientAddress[\s\S]*?-ClientSha256 \$fingerprint -OpenFirewall/)
  assert.match(setup, /configBackup/)
  assert.match(setup, /没有登录认证/)
  const readme = read('deploy/offline-readme.txt')
  assert.match(readme, /Web 管理页没有登录认证/)
  assert.match(readme, /Web 管理页和小车 TCP 监听所有私有网卡/)
})

test('one-click launcher passes a Chinese script path through PowerShell 5.1 and keeps the exit code', t => {
  if (process.platform !== 'win32') return t.skip('requires Windows')
  const cmd = resolve('deploy', '一键部署远程升级.cmd')
  assert.ok(existsSync(process.env.ComSpec || 'cmd.exe'))
  const dir = mkdtempSync(join(tmpdir(), 'rgv-launch-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const base = '一键部署远程升级'
  copyFileSync(cmd, join(dir, base + '.cmd'))
  writeFileSync(join(dir, base + '.ps1'), '\ufeffparam([switch]$Elevated)\n' +
    '[pscustomobject]@{ Elevated=[bool]$Elevated; Encoding=[Console]::OutputEncoding.CodePage } | ConvertTo-Json -Compress\nexit 17\n', 'utf8')
  const r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', `call chcp 936 >nul & call .\\${base}.cmd`], { encoding: 'utf8', cwd: dir })
  assert.equal(r.status, 17, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout.trim()), { Elevated: false, Encoding: 65001 })
})

test('one-click setup keeps a UTF-8 BOM and reports non-admin access before any installation', t => {
  const deploy = resolve('deploy')
  const base = '一键部署远程升级'
  const ps1 = join(deploy, base + '.ps1')
  assert.deepEqual([...readFileSync(ps1).subarray(0, 3)], [0xef, 0xbb, 0xbf])
  const script = readFileSync(ps1, 'utf8')
  const cmd = readFileSync(join(deploy, base + '.cmd'), 'latin1')
  assert.match(cmd, /chcp 65001/)
  assert.match(cmd, /powershell\.exe/i)
  assert.match(cmd, /if errorlevel 1 exit \/b %ERRORLEVEL%/)
  assert.match(script, /if \(\$Elevated\) \{ throw '请接受 UAC 提权后继续部署；未获得管理员权限。' \}/)
  assert.match(script, /catch \{\s+try \{\s+Write-Host "未启动管理员安装向导：\$\(\$_\.Exception\.Message\)"/)
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const code = `$ErrorActionPreference='Stop'; $t=$null; $e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${ps1.replaceAll("'", "''")}',[ref]$t,[ref]$e); if($e.Count){throw ($e | % Message)}`
  const checked = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stderr)
})

test('Chinese-containing PowerShell scripts launched by cmd or Windows PowerShell have UTF-8 BOM', () => {
  for (const rel of ['deploy/一键部署远程升级.ps1', 'deploy/generate-client-cert.ps1', 'deploy/offline-release.ps1']) {
    assert.deepEqual([...readFileSync(rel).subarray(0, 3)], [0xef, 0xbb, 0xbf], rel + ' needs UTF-8 BOM for PowerShell 5.1')
  }
})

test('runtime data ignore rules must not exclude application C# source files', t => {
  if (!existsSync('.git')) return t.skip('git checkout metadata not present')
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', 'src/RgvCollector/Data/FrameRepository.cs'], { encoding: 'utf8' })
  assert.equal(tracked.status, 0, 'FrameRepository.cs must be tracked by git')
  const ignored = spawnSync('git', ['check-ignore', '-q', 'src/RgvCollector/Data/FrameRepository.cs'])
  assert.equal(ignored.status, 1, 'FrameRepository.cs must not be ignored')
})
