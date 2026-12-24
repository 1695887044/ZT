import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

test('服务状态提供进程资源、主机内存和程序所在磁盘信息', () => {
  const api = read('src/RgvCollector/Api/ApiEndpoints.cs')
  const sampler = read('src/RgvCollector/SystemInfo/RuntimeResourceSampler.cs')
  assert.ok(api.includes('resources = new { snapshot = resources.Snapshot(), disk }'))
  assert.ok(api.includes('drive.AvailableFreeSpace'))
  for (const field of ['workingSetBytes', 'privateMemoryBytes', 'managedBytes', 'gcHeapBytes', 'cpuPercent', 'threadCount', 'handleCount']) {
    assert.ok(sampler.includes(field), 'sampler includes ' + field)
  }
  assert.ok(sampler.includes('GlobalMemoryStatusEx'))
  assert.ok(sampler.includes('RuntimeInformation.FrameworkDescription'))
})

test('服务配置页展示系统资源，并使用共享状态轮询结果', () => {
  const view = read('web/src/views/ServiceView.vue')
  assert.ok(view.includes('<h3>系统资源</h3>'))
  assert.ok(view.includes('store.status?.resources?.snapshot'))
  assert.ok(view.includes('服务进程内存'))
  assert.ok(view.includes('主机内存'))
  assert.ok(view.includes('程序所在磁盘'))
  assert.ok(view.includes('fmtBytes(resourceSnapshot.process.workingSetBytes)'))
})
