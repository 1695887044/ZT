import { resolveFace, acceptsPayload } from '../track-models/vehicleMounts.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM } from '../track-models/railProfile.js'
import { getPayloadDef } from '../track-models/payloadRegistry.js'

const identifier = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const validId = id => typeof id === 'string' && identifier.test(id) && !Object.hasOwn(Object.prototype, id)
const text = s => typeof s === 'string' && s.trim().length > 0

export function describePlugin(plugin) {
  if (plugin?.apiVersion !== 1 || !validId(plugin.id) || !text(plugin.name) || typeof plugin.create !== 'function') {
    throw Error('需要版本 1、有效的 id、名称和 create 方法')
  }
  const schema = plugin.getDataSchema?.()
  if (!Array.isArray(schema)) throw Error('getDataSchema 必须返回数组')
  const keys = new Set()
  const fields = schema.map(f => {
    if (!validId(f?.key) || keys.has(f.key) || !text(f.label) || !['boolean', 'number', 'string'].includes(f.type)) {
      throw Error('变量名称、类型无效或标识重复')
    }
    keys.add(f.key)
    return { key: f.key, label: f.label, type: f.type, unit: text(f.unit) ? f.unit : '', optional: f.optional === true }
  })
  const anchor = plugin.anchor ?? 'payloadMount'
  if (!['payloadMount', 'side-mount'].includes(anchor)) throw Error('未识别的安装面')
  const def={ id: plugin.id, name: plugin.name, anchor, fields, create: context => plugin.create(context) }
  if (plugin.signMechanisms !== undefined) {
    if (!Array.isArray(plugin.signMechanisms)) throw Error('信息板机构声明无效')
    const ids=new Set()
    def.mechanisms=plugin.signMechanisms.map(({id,name,field})=>{
      if (!validId(id) || ids.has(id) || !text(name) || !keys.has(field)) throw Error('信息板机构标识重复或字段缺失')
      ids.add(id)
      return {id:'plugin-'+id,name,field}
    })
  }
  return def
}

export function fitsPlugin(face, def) {
  return !!face && (!def.host || def.host === face.modelId) &&
    (!def.hostIds || def.hostIds.includes(face.modelId)) && acceptsPayload(face, def.id, def.anchor ?? 'payloadMount')
}

export async function loadPlugins(entries, load = url => import(/* @vite-ignore */ url)) {
  const definitions = [], errors = [], ids = new Set()
  for (const { file, version, id, name, anchor, fields, hostIds } of entries) {
    try {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.payload\.js$/.test(file)) throw Error('文件名无效')
      const module = await load('/api/payload-plugins/' + file + '?v=' + encodeURIComponent(version))
      const def = describePlugin(module.default)
      if (id !== undefined) {
        if (id !== def.id || name !== def.name || anchor !== def.anchor || !Array.isArray(hostIds) || !hostIds.length ||
            (fields != null && (fields.length !== def.fields.length || def.fields.some((f,i) =>
              Object.keys(f).some(k => f[k] !== fields[i]?.[k]))))) throw Error('插件模块与平台登记的声明不一致')
        def.hostIds = hostIds
      }
      if (getPayloadDef(def.id) || ids.has(def.id)) throw Error('负载标识冲突 ' + def.id)
      ids.add(def.id)
      definitions.push({ ...def, file, version })
    } catch (e) { errors.push(file + ' · ' + (e?.message || '加载失败')) }
  }
  return { definitions, errors }
}

// 仅传入尺寸和只读数据。每车独立实例，隔离单个扩展的生命周期错误。
export function createPluginInstance(def, vehicleId, plate, packet, report) {
  let model, previous, mountFace, failed = false, disposed = false
  function fail(e) {
    failed = true
    report(def.name + ' · ' + (e?.message || '运行出错'))
  }
  function dispose() {
    if (disposed) return
    disposed = true
    try { model?.dispose?.() } catch (e) { fail(e) }
  }
  try {
    mountFace = resolveFace(plate)
    if (!fitsPlugin(mountFace, def) ||
        plate.anchor !== mountFace.anchor || plate.normal !== mountFace.normal ||
        plate.widthMm !== mountFace.widthMm || plate.lengthMm !== mountFace.lengthMm) throw Error('插件安装面与车体不匹配')
    model = def.create({ THREE, RoundedBoxGeometry, mm: MM, vehicleId, plate: mountFace })
    for (const sub of def.mechanisms || []) {
      const node=model?.signNodes?.[sub.id.slice(7)]
      if (!node?.isObject3D || model.group?.getObjectById(node.id)!==node) throw Error('缺少本插件的信息板挂点 '+sub.name)
    }
    if (!(model?.group instanceof THREE.Group) || model.group.parent || typeof model.onData !== 'function' ||
        typeof model.dispose !== 'function' || (model.update != null && typeof model.update !== 'function')) {
      throw Error('需要独立的 group、onData 和 dispose 方法')
    }
  } catch (e) {
    fail(e)
    if (!model?.group?.parent) dispose()
    return null
  }
  return {
    group: model.group, type: def.id, def, mountFace, dispose,
    signNode(id) {
      if (!id) return
      return id.startsWith('plugin-') ? model.signNodes?.[id.slice(7)] : model.groups?.[id] ?? model.signNodes?.[id]
    },
    readings() {
      if (failed || disposed || !previous?.ready) return null
      return def.host && typeof model.jointValues==='function' ? model.jointValues() : previous.data
    },
    isMoving() {
      if (failed || disposed || !previous?.ready) return false
      // 无 isMoving 的旧版动画插件在读数有效时仍需逐帧更新。
      try { return model.isMoving ? !!model.isMoving() : !!model.update } catch (e) { fail(e); return false }
    },
    update(dt) {
      if (failed || disposed) return
      try {
        const next = packet()
        if (!next) return
        if (previous !== next) {
          previous = next
          model.onData(next)
        }
        if (next.ready) model.update?.(dt)
      } catch (e) { fail(e) }
    }
  }
}
