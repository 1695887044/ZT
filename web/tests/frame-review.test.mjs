import test from 'node:test'
import assert from 'node:assert/strict'
import { clearTarget, pendingQuery, parseSummary, sourceProfile } from '../src/collector/frameReview.js'

test('历史清空只接受已查询完成的单台设备，任一未生效的筛选和失败请求都锁定目标', () => {
  const applied = { deviceKey: '0', templateId: '', direction: '', keyword: '', onlyError: false, fromMs: null, toMs: null }
  const pending = filters => pendingQuery(filters, applied, false)
  assert.equal(clearTarget(applied, pending({ ...applied }), false), '0')
  for (const k of Object.keys(applied)) {
    const change = { ...applied, [k]: k === 'onlyError' ? true : '1' }
    assert.equal(clearTarget(applied, pending(change), false), '')
  }
  assert.equal(clearTarget(applied, pendingQuery(applied, applied, true), false), '')
  assert.equal(clearTarget(applied, false, true), '')
  assert.equal(clearTarget({ deviceKey: '  ' }, false, false), '')
})

test('历史协议优先采用采集 ID，旧库仅能推断唯一归属，缺失和歧义交给用户确认', () => {
  const profiles = [{ id: 'a', templates: [{ id: 'up' }] }, { id: 'b', templates: [{ id: 'up' }, { id: 'temp_up' }] }]
  assert.equal(sourceProfile({ protocolId: 'a', templateId: 'up' }, profiles), profiles[0])
  assert.equal(sourceProfile({ templateId: 'temp_up' }, profiles), profiles[1])
  assert.equal(sourceProfile({ protocolId: 'removed', templateId: 'temp_up' }, profiles), null)
  assert.equal(sourceProfile({ templateId: 'up' }, profiles), null)
  assert.equal(sourceProfile({}, profiles), null)
})

test('离线解析分别统计协议匹配、未匹配段及 CRC，匹配帧不等于 CRC 通过', () => {
  assert.equal(parseSummary('A', [{}]), '协议「A」已匹配 0 帧，未匹配 1 段')
  assert.equal(parseSummary('B', [{templateId:'up',crcStatus:'fail'}, {templateId:'up',crcStatus:'ok'}, {}]),
    '协议「B」已匹配 2 帧，未匹配 1 段 · CRC 通过 1 帧')
})
