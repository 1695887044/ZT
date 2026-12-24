import { mountFaces } from '../src/components/track-models/vehicleMounts.js'

// 签名仅确认代码来源。外接负载仍须明确列出已审核的宿主，并由用户手动装配。
export const payloadPolicy = {
  format: 'rgv.payload/1', platformMajor: 1, apiVersion: 1,
  builtins: ['side-lift', 'xyz-stage'], externalHosts: ['rgv-dual', 'rgv-pin-rack'],
  anchor: 'payloadMount', signedOnly: true, readOnly: true, autoMap: false
}
export function validateExternalPart(part, catalog) {
  const { id, name, display, compatibility, connections } = part
  const reserved = ['none', 'pallet', 'three_axis', 'lift_dual_belt', ...Object.getOwnPropertyNames(Object.prototype), ...catalog.parts.map(p => p.id)]
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id) || /^load-[a-f0-9]{12}$/i.test(id) || reserved.some(r => r.toLowerCase() === id.toLowerCase())) throw Error('插件 ID 已保留或无效')
  if (part.category !== 'payload' || part.capability !== 'plugin' || name.length > 80 || connections.type !== 'plugin' ||
      connections.apiVersion !== payloadPolicy.apiVersion || connections.anchor !== payloadPolicy.anchor || connections.readOnly !== true ||
      display.previewId !== id || display.map2d !== false || display.map3d !== false || display.whenInvalid !== 'freeze') throw Error('仅支持手动装配的只读顶装负载')
  const hosts = compatibility.hostIds
  if (!hosts?.length || !hosts.every(host => payloadPolicy.externalHosts.includes(host) && mountFaces(host).some(f => f.anchor === connections.anchor))) throw Error('宿主车型或安装面未确认')
  if (!Array.isArray(connections.fields) || connections.fields.some(f => !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(f.key) || Object.hasOwn(Object.prototype, f.key))) throw Error('插件字段标识无效')
  if (new Set(connections.fields.map(f => f.key)).size !== connections.fields.length) throw Error('插件字段重复')
}
