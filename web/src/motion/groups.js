import { bindingKey, motionFields, payloadParts } from './registry.js'
import { mountFaces } from '../components/track-models/vehicleMounts.js'

const vehicleTitle = '小车自身属性'
const payloadTitle = '负载属性'

// 以成功装配的定义为准。双侧负载共用一个分组，按安装面分别列出。
export function previewMotionGroups(part, mounted = []) {
  const fields = motionFields(part.id)
  if (part.category !== 'vehicle') {
    return [{ id: part.category, title: part.category === 'payload' ? payloadTitle : '', fields }]
  }
  const faces = mountFaces(part.id)
  const loads = faces.map((face, i) => {
    const def = mounted[i]
    const label = faces.length > 1 ? face.label + ' · ' : ''
    if (!def) return { id: face.plateId + '/' + face.faceId, name: label + '未安装负载', fields: [] }
    const fields = Object.hasOwn(payloadParts, def.id)
      ? motionFields(payloadParts[def.id]) : motionFields(def.id, def.fields)
    return { id: face.plateId + '/' + face.faceId, name: label + def.name, fields }
  })
  return [
    { id: 'vehicle', title: vehicleTitle, fields },
    { id: 'payload', title: payloadTitle, loads, fields: loads.flatMap(load => load.fields) }
  ]
}

// 界面按车选择。绑定和手动采样仍用各自的实例、型号和字段，换装时不会串用。
export function groupMotionTargets(targets) {
  const payloads = new Map(targets.filter(t => t.payload).map(t => [t.payload, t]))
  const group = (title, target) => ({
    title, target, fields: target?.fields.map(f => ({ ...f, id: bindingKey(target, f.key) })) ?? []
  })
  return targets.filter(t => !t.payload).map(t => ({
    ...t, groups: t.vehicle
      ? [group(vehicleTitle, t), group(payloadTitle, payloads.get(t.vehicle))]
      : [group('', t)]
  }))
}
