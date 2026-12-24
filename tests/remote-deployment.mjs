import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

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
  const verify = read('tests/verify-full-release.ps1')
  for (const file of [
    '一键部署远程升级.cmd',
    '一键部署远程升级.ps1',
    'update-center/generate-client-cert.cmd',
    'update-center/generate-client-cert.ps1'
  ]) assert.ok(verify.includes(file), `full release verifier should require ${file}`)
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
