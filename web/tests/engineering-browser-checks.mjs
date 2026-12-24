import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sample from '../../docs/ai-engineering/examples/two-lines.map.json' with { type: 'json' }

export async function testEngineering({ check, evaluate, count, wait, waitFor, input, attr, shot, click, send }) {
  async function button(label) {
    const found = await evaluate('(()=>{const e=[...document.querySelectorAll("button")].find(b=>b.offsetWidth && b.innerText.trim()===' + JSON.stringify(label) + '); if(!e)return false;e.click();return true})()')
    if (!found) throw Error('未找到按钮 ' + label)
    await wait(350)
  }
  const io = '[aria-label="地图 JSON"]'
  await button('文件与示例')
  await button('导入 / 导出')
  await input(io, JSON.stringify(sample))
  await button('导入')
  check('双线工程导入', await count('.me-track-group') === 5 && await count('[data-background-line]') === 2)
  if (await count(io)) await button('导入 / 导出')
  await button('导入 / 导出')
  assert.deepEqual(JSON.parse(await attr(io, 'value')), sample)
  check('轨道、工位、附件、车辆与信息牌完整往返', true)
  await button('导入 / 导出')
  await button('3D 预览')
  await waitFor(() => count('[data-running-lines="0"]'), '静态预览', 12000)
  await wait(1100)
  check('两线静态预览', await count('[data-plan-id]') === 2)
  check('切轨牌常驻，车牌等待点击', await count('[data-sign-target-key^="module:"]') === 2 && !await count('[data-sign-target-key^="vehicle:"]'))
  await shot('preview.png')
  await button('试运行当前拼装')
  await waitFor(() => count('[data-running-lines="2"]'), '双线运行', 12000)
  const travel = () => evaluate('Array.from(document.querySelectorAll("[data-travel]"),e=>e.innerText)')
  const before = await travel()
  const after = await waitFor(async () => {
    const now = await travel()
    return now.length === 2 && now.every((s, i) => s !== before[i]) && now
  }, '两辆车里程分别推进', 30000)
  check('两车里程分别推进', true, JSON.stringify({ before, after }))
  await button('暂停')
  await wait(500)
  await shot('run.png')
  await click('.project-bar .manage')
  const selector = 'input[aria-label="项目文件"]'
  await waitFor(() => count(selector), '项目管理', 10000)
  await waitFor(()=>evaluate('document.querySelector(".project-page .toolbar button")?.disabled===false'),'项目管理加载完毕',10000)
  const { root } = await send('DOM.getDocument')
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
  const path = fileURLToPath(new URL('../../docs/ai-engineering/examples/two-lines.project.json', import.meta.url))
  await send('DOM.setFileInputFiles', { nodeId, files: [path] })
  await waitFor(() => count('dialog[open] input'), '读取项目导入表单', 5000)
  check('项目管理识别项目编号及一套方案', await attr('dialog[open] input', 'value') === 'DEMO-02' &&
    (await attr('dialog[open]', 'innerText')).includes('1 套方案'))
  await shot('project.png')
}
