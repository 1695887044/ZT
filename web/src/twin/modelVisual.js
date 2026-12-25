import { blank, validate } from '../equipment/document.mjs'

// 外形与运动接口分开。装配原点使用基础型号的局部坐标，保留既有端口、车轮路径和安装面。
export const canUseVisual = part => /^(rgv-|track-|payload-|plugin:)/.test(part)
const unitOf = joint => joint.kind === 'slide' ? 'mm' : '°'
const check = (ok, message) => { if (!ok) throw Error(message) }

export function readVisual(visual, partId, fields) {
  if (visual === undefined) return
  check(canUseVisual(partId), '该对象不支持替换三维模型')
  const model = validate(visual?.model, true)
  const axes = {}
  for (const j of model.joints) {
    const key = visual.axes?.[j.id]
    const f = fields.find(f => f.key === key)
    check(f && ['REAL','LREAL','INT','DINT'].includes(f.type) && f.unit === unitOf(j),
      j.name + ' 需要绑定单位为 ' + unitOf(j) + ' 的数值属性')
    axes[j.id] = key
  }
  return { model, axes }
}

// 仅提取设备装配几何，原设备的点位、安装许可和流程不能随外形文件迁移。
export function withGeometry(draft, target, input) {
  const source = validate(input, input?.host === 'free')
  const model = { ...source, host:'free', installation:{ ...source.installation, width:null, length:null } }
  const instance = [...draft.instance], fields = [...draft.model, ...instance], axes = {}
  const used = new Set([...draft.base, ...fields].map(f => f.key.toLowerCase()))
  for (const j of model.joints) {
    let key = 'joint_' + j.id
    for (let n=2; used.has(key.toLowerCase()); n++) key = 'joint_' + j.id + '_' + n
    used.add(key.toLowerCase())
    instance.push({ key, label:j.name, type:'LREAL', unit:unitOf(j), group:'模型运动副', min:j.lo, max:j.hi, initial:0 })
    axes[j.id] = key
  }
  const visual = readVisual({ model, axes }, target.partId, [...draft.model, ...instance])
  return { ...draft, instance, visual, name:model.name.slice(0,60) }
}

export function stepGeometry(name, parts) {
  const model = blank(name.slice(0,70))
  model.parts = parts
  model.host = 'free'
  Object.assign(model.installation, { width:null, length:null, origin:[0,0,0] })
  return model
}

export function visualFor(config, id, partId) {
  return config?.properties?.instances.find(r => r.id === id && r.partId === partId)?.visual
}
