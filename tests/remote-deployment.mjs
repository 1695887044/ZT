import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('clean full release defaults keep Web local and expose the RGV TCP listener on all interfaces', () => {
  const release = read('deploy/offline-release.ps1')
  const match = release.match(/\$settings='([^']+)'/)
  assert.ok(match, 'release builder should define clean service defaults')
  const settings = JSON.parse(match[1])
  assert.equal(settings.web.listenAddress, '127.0.0.1')
  assert.equal(settings.web.allowLan, false)
  assert.equal(settings.tcp.listenAddress, '0.0.0.0')
  assert.equal(settings.tcp.port, 30121)
  const sourceConfig = JSON.parse(read('src/RgvCollector/Config/service.json'))
  assert.equal(sourceConfig.web.listenAddress, '127.0.0.1')
  assert.equal(sourceConfig.web.allowLan, false)
  assert.equal(sourceConfig.tcp.listenAddress, '0.0.0.0')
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

test('one-click setup restricts Web, limits TCP firewall to the local subnet, and pins upgrade access to one laptop', () => {
  const setup = read('deploy/一键部署远程升级.ps1')
  assert.match(setup, /\$cfg\.tcp\.listenAddress = '0\.0\.0\.0'/)
  assert.match(setup, /\$cfg\.web\.listenAddress = '127\.0\.0\.1'/)
  assert.match(setup, /\$cfg\.web\.allowLan = \$false/)
  assert.match(setup, /-Profile Domain,Private[\s\S]*?-RemoteAddress LocalSubnet/)
  assert.match(setup, /-ClientAddress \$clientAddress[\s\S]*?-ClientSha256 \$fingerprint -OpenFirewall/)
  assert.match(setup, /configBackup/)
})
