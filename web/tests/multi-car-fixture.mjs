import sample from '../../docs/ai-engineering/examples/two-lines.input.json' with { type: 'json' }
import { compileProject } from '../engineering/project.mjs'

// 原图只提供几何。额外车号和读卡点均为本地验收数据，不改双线教学原件。
export function multiCarExample() {
  const doc = structuredClone(sample)
  const sheet = 'SIM-4'
  const evidence = location => ({ sheet, location })
  doc.drawings.push({ id: sheet, title: '四车模拟数据', project: doc.project, revision: doc.revision })
  for (const [i, line] of doc.lines.entries()) {
    line.vehicles = [line.vehicle, { ...line.vehicle, id: 'RGV-0' + (3 + i) }]
    delete line.vehicle
    line.evidence = evidence(line.id + ' 按双线教学图布置，每线增加一辆仿真车')
    const card = line.tracks[0].attachments[0]
    card.id = '2C00010D'
    card.evidence = evidence(line.tracks[0].id + ' 首卡改为 2C00010D')
    if (i === 1) line.tracks[1].attachments = [{ ...card, id: '0004', offset: 800, evidence: evidence('L02-U2 800 mm') }]
  }
  const result = compileProject(doc)
  result.project.name = '双线四车 · 跨线同号读卡仿真'
  result.project.designs[0].name = '同号定位 2C00010D'
  return result
}
