import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanFingerprint, isPrivateIPv4, isAdminName, validateSopForm, sopReadiness } from '../src/platform/upgradeSop.js'

test('客户端证书指纹清洗分隔符并限制 64 位大写十六进制', () => {
  assert.equal(cleanFingerprint(' aa:bb-11 ' + 'C'.repeat(64)), ('AABB11' + 'C'.repeat(58)).slice(0, 64))
  assert.equal(cleanFingerprint('zz-12-').length, 2)
})

test('私网 IPv4 校验拒绝公网、回环、APIPA、越界和前导零', () => {
  for (const ip of ['10.0.0.8', '172.16.1.2', '172.31.255.1', '192.168.2.165']) assert.equal(isPrivateIPv4(ip), true, ip)
  for (const ip of ['127.0.0.1', '169.254.1.1', '8.8.8.8', '172.32.0.1', '192.168.01.1', '10.0.0.256', '192.168.1', '']) assert.equal(isPrivateIPv4(ip), false, ip)
})

test('管理员姓名允许中英文与常用符号，拒绝脚本引号和控制符', () => {
  for (const name of ['张工', 'Admin_01', 'Li Ming']) assert.equal(isAdminName(name), true, name)
  for (const name of ['', "Admin'; exit", 'a'.repeat(51), '张三\n']) assert.equal(isAdminName(name), false, JSON.stringify(name))
})

test('表单校验给出逐项提示，参数准备度如实统计', () => {
  const bad = validateSopForm({ serverAddress: '127.0.0.1', clientAddress: '', administrator: '', clientSha256: 'AB' })
  assert.equal(Object.keys(bad).length, 4)
  assert.match(bad.clientSha256, /2 位/)
  const good = { serverAddress: '192.168.2.165', clientAddress: '192.168.2.66', administrator: '张工', clientSha256: 'f'.repeat(64) }
  assert.deepEqual(validateSopForm(good), {})
  assert.deepEqual(sopReadiness(good), { serverIpReady: true, certReady: true, clientIpReady: true, packageReady: true, readyCount: 3 })
})
