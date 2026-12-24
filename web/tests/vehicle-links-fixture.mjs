import { multiCarExample } from './multi-car-fixture.mjs'
import { bindVehicle } from '../src/components/track-models/lineConfig.js'
import { emptyMarks, putMark } from '../src/components/signs/bodyMarks.js'
import { mapVehicles, restoreVehicleMounts, saveMounts } from '../src/components/payloads/mountSettings.js'
import { bindingKey } from '../src/motion/registry.js'

// 两线四车。模拟旧版隐式双头车和手选窄型车共线，保留独立的装配、车牌和只读测试点。
export function vehicleLinkExample() {
  const { project } = multiCarExample()
  project.name = '轨道与车型关联验收'
  const { document } = project.designs[0]
  const { lines, signs } = document.map
  delete lines[0].vehicles[0].partId
  lines[0].vehicles[1] = bindVehicle('RGV-03', 'rgv-single-head')
  const mounts = restoreVehicleMounts({}, mapVehicles(lines))
  mounts[0].payloadId = 'pallet'
  mounts[2].payloadId = 'xyz-stage'
  mounts[2].bindings['xyz-stage'] = { source: { kind: 'manual' }, fields: {} }
  document.payloads = saveMounts(mounts, {}, true)
  signs.bodyMarks = emptyMarks()
  putMark(signs.bodyMarks, 'RGV-01', 'rearFront', [{ id: 'test', type: 'text', x: 20, y: 20, w: 380, h: 108,
    text: '测试 01', align: 'center', bold: true, color: '#304080', font: 60 }])
  const key = bindingKey({ id: 'vehicle:RGV-01', partId: 'rgv-dual' }, 'tag')
  document.motion = { delay: 1, bindings: { [key]: { mode: 'rfid', points: { value: { kind: 'plc', deviceId: 'sim', variable: 'card1' } } } } }
  return project
}
