import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRoute } from '../src/platform/navigation.js'
import {
  selectedProject, editingId, scopedProjectId, pageProjectId, running,
  collectionProjectId, activate
} from '../src/platform/projects.js'

const A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

test('路由保留 projects / plc 的合法 project 参数，非法参数忽略', () => {
  assert.equal(resolveRoute('#/plc?project=' + A).hash, '#/plc?project=' + A)
  assert.equal(resolveRoute('#/projects?project=legacy').hash, '#/projects?project=legacy')
  assert.equal(resolveRoute('#/plc?project=not-an-id').hash, '#/plc')
  assert.equal(resolveRoute('#/protocol?project=' + A).hash, '#/protocol')
})

test('页面级项目作用域不覆盖全局编辑项目，采集项目跟随后台运行状态', () => {
  const previousEditing = selectedProject.value
  try {
    selectedProject.value = B
    scopedProjectId.value = ''
    assert.equal(editingId.value, B)
    assert.equal(pageProjectId.value, B)
    scopedProjectId.value = 'legacy'
    assert.equal(editingId.value, B, '查看后台采集项目时全局编辑项目不变')
    assert.equal(pageProjectId.value, 'legacy')

    running.value = { projectId: A, name: '现场采集 A', run: 'run-1', enabled: false }
    assert.equal(collectionProjectId.value, A)
  } finally {
    scopedProjectId.value = ''
    running.value = null
    selectedProject.value = previousEditing
  }
})

test('activate 校验目标必须属于页面项目作用域且 run token 匹配', async () => {
  selectedProject.value = B
  scopedProjectId.value = 'legacy'
  running.value = { projectId: 'legacy', name: '原有配置', run: 'run-legacy' }
  await assert.rejects(() => activate(B, 1, 'run-legacy'), /项目或后台任务已变化/)
  await assert.rejects(() => activate('legacy', 1, 'stale-token'), /项目或后台任务已变化/)
  assert.equal(selectedProject.value, B)
});
