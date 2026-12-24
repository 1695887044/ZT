import { readProperties, extendTarget, acceptsPropertyTarget } from '../twin/propertyModels.js'
import { LineProperties } from '../twin/properties.js'
import { isCasePoint } from './caseReplay.js'
import { HOIST_FIELDS } from '../components/track-models/hoistSettings.js'

// 属性 ID 用于方案引用。预览件只声明机构，是否允许装入地图仍由工程目录决定。
const field = (key, label, driver, unit = '') => ({ key, label, driver, unit })
const flag = (key, label) => field(key, label, 'flag')
const axis = (key, label, unit = 'mm') => field(key, label, 'axis', unit)
const car = [field('tag', '当前 RFID', 'rfid'), flag('fault', '故障')]
export const materialField = Object.freeze(flag('cargo', '有无物料'))
const fixed = [flag('occupied', '占用')]
const lateral = [axis('position', '横移位置'), flag('onboard', '小车在桥上')]
const rotation = [axis('position', '旋转角度', '°')]
const anchor = [field('id', '地图安装编号', 'anchor')]
export const motionRegistry = {
  'rgv-dual': car, 'rgv-single-head': car, 'rgv-pin-rack': car,
  'rgv-suspended': [...car, ...Object.entries(HOIST_FIELDS).map(([key, spec]) =>
    field(key, spec.label, key === 'hoist' ? 'axis' : 'number', spec.unit))], 'rgv-side-mounted': car,
  'track-straight': fixed, 'track-pin-rack': fixed, 'track-curve-left': fixed, 'track-curve-right': fixed,
  'track-rotation-left': rotation, 'track-rotation-right': rotation, 'track-rot90': rotation,
  'track-flip': [axis('roll', '翻转角度', '°')], 'track-servo-three-way': rotation,
  'track-lift': [axis('position', '提升位置（上 → 下）')],
  'track-translation': lateral, 'track-end-transfer': lateral, 'track-dual-transfer': lateral,
  'track-telescopic-transfer': [axis('servo', '伺服位置'), axis('cylinder', '气缸行程')],
  'attachment-rfid': anchor, 'attachment-qrcode': anchor, 'attachment-mark': anchor,
  'attachment-sensor': [flag('detected', '检测到物体')],
  'payload-pallet': [materialField],
  'payload-three-axis': [...['x','y','z'].map(key => axis(key, key.toUpperCase() + ' 轴位置')), materialField],
  'payload-lift-dual-belt': [axis('lift', '顶升高度'), field('belt', '皮带方向（负 / 零 / 正）', 'number'), materialField]
}
export const driverNames = { text:'文本', rfid: '卡号定位', axis: '连续位置 / 开关量', flag: '开关量', number: '数值', anchor: '地图定位', plugin: '插件变量' }
export function motionFields(id, pluginFields) {
  if (pluginFields) {
    // 物料反馈独立于插件的动作输入，不把夹爪闭合等同于有料。
    const fields = pluginFields.filter(f => f.key !== materialField.key).map(f => field(f.key, f.label, 'plugin', f.unit))
    return [...fields, { ...materialField }]
  }
  if (!Object.hasOwn(motionRegistry, id)) throw Error('未声明运行属性 ' + id)
  return motionRegistry[id].map(f => ({ ...f }))
}
export const payloadParts = { pallet: 'payload-pallet', three_axis: 'payload-three-axis', lift_dual_belt: 'payload-lift-dual-belt' }
export const maxDelay = LineProperties.maxDelay
export function emptyMotion() { return { delay: 0, bindings: {} } }
export function bindingKey(target, key) { return JSON.stringify([target.id, target.partId, key]) }
export function slots(mode) {
  return mode === 'switch' ? ['home', 'end', 'forward', 'reverse'] : ['value']
}
const object = v => v && typeof v === 'object' && !Array.isArray(v)
const str = x => typeof x === 'string' && !!x.trim()
export function validateMotion(config, { allowLegacyCargo = false } = {}) {
  if (!object(config) || !Number.isFinite(config.delay) || config.delay < 0 || config.delay > maxDelay || !object(config.bindings)) throw Error('请检查直播延时和运行属性')
  if (config.lineDelays !== undefined && (!object(config.lineDelays) ||
    Object.entries(config.lineDelays).some(([id, delay]) => !str(id) || !Number.isFinite(delay) || delay < 0 || delay > maxDelay)))
    throw Error('请检查线路延时')
  if (config.properties !== undefined) {
    const properties = readProperties(config.properties, part => {
      if (/^plugin:|^equipment-/.test(part)) return []
      return motionFields(part)
    })
    config = { ...config, properties }
  }
  const readers = new Map()
  for (const [id,b] of Object.entries(config.bindings)) {
    let k
    try { k = JSON.parse(id) } catch { throw Error('无效的运行属性标识') }
    if (!Array.isArray(k) || k.length !== 3 || !k.every(str)) throw Error('无效的运行属性标识')
    const [target, part, key] = k
    const plugin = /^plugin:[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(part)
    const original = plugin ? [materialField] : part.startsWith('equipment-') ? [] : motionFields(part)
    const {fields} = extendTarget(config,{id:target,partId:part,fields:original})
    const legacy = allowLegacyCargo && key === 'cargo' && part.startsWith('rgv-') && /^vehicle:\S/.test(target)
    const def = legacy ? materialField : fields.find(f => f.key === key)
    if (!legacy && (plugin || part.startsWith('payload-')) && !/^payload:\S/.test(target)) throw Error('负载属性必须绑定至负载实例')
    if (def?.iecType && !acceptsPropertyTarget(target,part)) throw Error('设备属性归属无效')
    if (!def || !object(b) || !object(b.points) || !(def.driver === 'axis' ? ['axis','switch'] : ['flag','number','rfid','text'].includes(def.driver) ? [def.driver] : []).includes(b.mode)) throw Error('部件与动画方式不匹配')
    if (b.mode === 'axis' && (!Number.isFinite(b.min) || !Number.isFinite(b.max) || b.min === b.max)) throw Error('起点和终点应为不同的数值')
    if (b.mode === 'switch' && ![b.outSec,b.backSec].every(x=>Number.isFinite(x) && x > 0 && x <= 3600)) throw Error('动作时间应大于 0 且不超过 3600 秒')
    const keys = Object.keys(b.points)
    if (!keys.length || keys.some(key => !slots(b.mode).includes(key))) throw Error('请选择反馈变量')
    for (const p of Object.values(b.points)) {
      if (!object(p) || !str(p.variable) || !str(p.deviceId) || (!['car','plc'].includes(p.kind) && !isCasePoint(p)) ||
        (p.kind === 'car' && (!str(p.protocolId) || !str(p.templateId))) ||
        (p.bit !== undefined && (!Number.isInteger(p.bit) || p.bit<0 || p.bit>63)) ||
        (p.invert !== undefined && typeof p.invert !== 'boolean')) throw Error('无效的运行属性变量引用')
      if (b.mode === 'rfid') {
        if (!k[0].startsWith('vehicle:') || !k[0].slice(8).trim()) throw Error('RFID 定位必须指定小车')
        // 十六进制显示、协议版本和反转选项不改变点位来源。
        const source = JSON.stringify([p.kind, p.deviceId, p.kind === 'car' ? p.templateId : null, p.variable, p.bit])
        const vehicle = k[0].slice(8), previous = readers.get(source)
        if (previous && previous !== vehicle) throw Error(previous + ' 和 ' + vehicle + ' 的 RFID 来源重复，请为每辆车选择独立的设备或变量。')
        readers.set(source, vehicle)
      }
    }
  }
  return config
}
