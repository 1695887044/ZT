import { readVisual } from './modelVisual.js'
// 只有属性定义可共享。绑定仍以目标、物理型号和字段三元组单独保存。
export const PROPERTY_TYPES = ['BOOL', 'INT', 'DINT', 'REAL', 'LREAL', 'STRING']
const text = (value, max, required = false) => {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f]/.test(value) || (required && !value.trim()))
    throw Error('属性文字格式错误或超过 ' + max + ' 个字符')
  return value.trim()
}
const assert = (ok, message) => { if (!ok) throw Error(message) }
const field = (key, label, type = 'BOOL', unit = '', group = '') => ({
  key, label, type, unit, group, initial: type === 'BOOL' ? false : type === 'STRING' ? '' : 0
})
export const PROPERTY_MODULES = [
  ['升降', field('height','升降位置','LREAL','mm'), field('liftSpeed','升降速度','LREAL','mm/s'), field('upperLimit','上到位'), field('lowerLimit','下到位')],
  ['旋转', field('angle','旋转角度','LREAL','°'), field('angularSpeed','角速度','LREAL','°/s'), field('home','原点')],
  ['输送', field('beltSpeed','输送速度','LREAL','mm/s'), field('running','运行中'), field('reverse','反向')],
  ['夹爪', field('opened','开到位'), field('closed','关到位'), field('clamped','夹紧')],
  ['物料', field('hasMaterial','有无物料'), field('materialId','物料编号','STRING'), field('materialType','物料类型','STRING')],
  ['对接', field('request','请求'), field('allow','允许'), field('busy','忙碌'), field('done','完成')],
  ['车载监测', field('battery','电池电量','REAL','%'), field('distance','避障距离','LREAL','mm'), field('signal','无线信号强度','INT','dBm')]
].map(([name,...fields]) => ({ name, fields: fields.map(f => ({ ...f, group:name })) }))

const limits = { INT:32768, DINT:2147483648 }
export function validPropertyValue(f, value) {
  if (f.type === 'BOOL') return typeof value === 'boolean'
  if (f.type === 'STRING') return typeof value === 'string' && value.length <= 255
  const limit = limits[f.type]
  return Number.isFinite(value) && (!limit || (Number.isInteger(value) && value >= -limit && value < limit)) &&
    (f.type !== 'REAL' || Number.isFinite(Math.fround(value))) &&
    (f.min == null || value >= f.min) && (f.max == null || value <= f.max)
}

const vehicleFields = [
  field('routePositionMm','路线位置','LREAL','mm'), field('speedMmPerSec','运行速度','LREAL','mm/s'),
  field('currentStation','当前站号','STRING'), field('targetStation','目标站号','STRING'),
  field('direction','运行方向','STRING'), field('taskId','任务编号','STRING'), field('taskState','任务状态','STRING')
]
const deviceFields = [field('deviceState','设备状态','STRING'),field('online','在线状态'),field('operationMode','运行模式','STRING'),field('faultCode','故障代码','DINT'),field('alarmText','报警信息','STRING')]
export function basicProperties(partId) {
  return [...deviceFields, ...(partId.startsWith('rgv-') ? vehicleFields : [])]
}
function baseFields(target) {
  const fields = [
    field('id',target.id.startsWith('vehicle:') ? '车号' : '设备编号','STRING'),
    field('name','名称','STRING'), field('partId','型号','STRING'),
    ...basicProperties(target.partId)
  ].map(f => ({...f, group:'基础属性'}))
  for (const f of [...(target.fields || []),...(target.inherited || [])]) {
    if (f.custom || f.basic || fields.some(b => b.key === f.key)) continue
    fields.push(field(f.key, f.label, f.type || ({flag:'BOOL',rfid:'STRING',anchor:'STRING'}[f.driver] || 'LREAL'), f.unit, '型号属性'))
  }
  return fields
}
const reserved = new Set(['id','name','partid','state','zone','host','load','progress','value','reading','constructor','prototype',
  'tag','currentrfid','fault','cargo',...basicProperties('rgv-dual').map(f=>f.key.toLowerCase())])
function readFields(fields, inherited = []) {
  assert(Array.isArray(fields) && fields.length <= 256, '每组最多 256 个属性')
  const used = new Set([...reserved,...inherited.map(f=>f.key.toLowerCase())])
  return fields.map(f => {
    const key = text(f?.key,48,true), type = f.type
    assert(/^[A-Za-z][A-Za-z0-9_]*$/.test(key), '属性标识须以字母开头，只能包含英文字母、数字和下划线')
    assert(!used.has(key.toLowerCase()), '属性标识重复或已被基础属性占用：' + key)
    used.add(key.toLowerCase())
    assert(PROPERTY_TYPES.includes(type), '不支持的属性类型：' + key)
    const row = { key, label:text(f.label,40,true), type, unit:text(f.unit ?? '',16), group:text(f.group ?? '',40), initial:f.initial }
    if (!['BOOL','STRING'].includes(type)) {
      for (const k of ['min','max']) if (f[k] != null && f[k] !== '') {
        assert(validPropertyValue({type}, f[k]), '属性范围无效：' + key)
        row[k] = f[k]
      }
    }
    assert(validPropertyValue(row,row.initial), '请检查初始值、类型和范围：' + key)
    return row
  })
}
export function propertyDraft(config, target) {
  const {models=[],instances=[]} = config?.properties || {}
  const item = instances.find(r=>r.id===target.id && r.partId===target.partId)
  return {base:baseFields(target), model:readFields(models.find(r=>r.partId===target.partId)?.fields || []),
    instance:readFields(item?.fields || []), name:item?.name || '',
    ...(item?.visual && {visual:JSON.parse(JSON.stringify(item.visual))})}
}
export function propertyTemplate(draft,target,name) {
  const fields=readFields([...draft.model,...draft.instance],baseFields(target))
  const visual=readVisual(draft.visual,target.partId,fields)
  return {kind:'rgv-property-model',format:1,partId:target.partId,name:text(name,60,true),
    fields,...(visual && {visual})}
}
export function applyTemplate(draft,target,file) {
  assert(file?.kind==='rgv-property-model' && file.format===1,'请选择属性型号文件（版本 1）')
  assert(file.partId===target.partId,'基础型号不匹配，不能换型套用')
  const fields=readFields(file.fields,baseFields(target))
  const merged=readFields([...draft.model,...draft.instance],baseFields(target))
  const instance=readFields(draft.instance)
  for (const f of fields) {
    const prev=merged.find(x=>x.key.toLowerCase()===f.key.toLowerCase())
    if (!prev) instance.push(f)
    else assert(JSON.stringify(prev)===JSON.stringify(f),'属性定义冲突：'+f.key)
  }
  const visual=readVisual(file.visual,target.partId,fields)
  return {...draft,instance,name:text(file.name,60,true),...(visual && {visual})}
}
export function acceptsPropertyTarget(id,partId) {
  const prefix = partId.startsWith('rgv-') ? 'vehicle:' : partId.startsWith('track-') ? 'module:' :
    partId.startsWith('attachment-') ? 'marker:' : partId.startsWith('equipment-') ? 'equipment:' : 'payload:'
  return id.startsWith(prefix) && id.length > prefix.length
}
export function readProperties(data, fieldsFor = () => []) {
  assert(data?.version===1 && Array.isArray(data.models) && Array.isArray(data.instances),'设备属性版本或结构无效')
  const seen=new Set()
  function read(row,instance) {
    const partId=text(row?.partId,128,true), id=instance ? text(row.id,512,true) : ''
    assert(/^(rgv-|track-|attachment-|payload-|plugin:|equipment-)[\w-]+$/.test(partId),'无效的属性型号')
    if (instance) assert(acceptsPropertyTarget(id,partId),'无效的属性对象')
    const key=JSON.stringify([id,partId])
    assert(!seen.has(key),'设备属性重复：'+key)
    seen.add(key)
    const inherited=[...fieldsFor(partId)]
    if (instance) inherited.push(...(models.find(m=>m.partId===partId)?.fields || []))
    const fields=readFields(row.fields,inherited)
    const visual=instance && readVisual(row.visual,partId,[...(models.find(m=>m.partId===partId)?.fields || []),...fields])
    return {partId,...(instance && {id,name:text(row.name ?? '',60)}),fields,...(visual && {visual})}
  }
  const models=data.models.map(row=>read(row,false))
  return {version:1,models,instances:data.instances.map(row=>read(row,true))}
}
export function propertyFields(config,id,partId) {
  const p=config?.properties
  if (!p) return []
  const model=p.models.find(m=>m.partId===partId)
  const instance=p.instances.find(i=>i.id===id && i.partId===partId)
  return [...(model?.fields || []),...(instance?.fields || [])].map(f=>asMotionField(f,true))
}
function asMotionField(f,custom) {
  return {...f, key:custom?'custom_'+f.key:f.key, custom, basic:!custom, iecType:f.type,
    driver:f.type==='BOOL'?'flag':f.type==='STRING'?'text':'number'}
}
export function extendTarget(config,t) {
  const base=basicProperties(t.partId).map(f=>asMotionField(f,false))
  return {...t, fields:[...t.fields,...base,...propertyFields(config,t.id,t.partId)]}
}
// 信息牌上的负载使用安装面键，运行反馈沿用车号 + 负载型号。子机构只显示自己的原有字段。
export function propertyTarget(t) {
  if (t.owner || t.station || !t.partId || t.dormant) return
  return {id:t.payloadId?'payload:'+t.vehicleId:t.key,
    partId:t.payloadId && !t.partId.startsWith('payload-')?'plugin:'+t.partId:t.partId}
}
export function propertySigns(targets,config) {
  return targets.map(t=>{
    const target=propertyTarget(t)
    if (!target) return t
    const extra=extendTarget(config,{...target,fields:[]}).fields
    const labels=Object.fromEntries(extra.map(f=>[f.key,(f.group?f.group+' · ':'')+f.label+(f.unit?' ('+f.unit+')':'')]))
    const initial=Object.fromEntries(extra.filter(f=>f.custom).map(f=>[f.key,f.initial]))
    return {...t,fields:{...t.fields,...labels},initial}
  })
}
export function equipmentPropertyTargets(targets) {
  return targets.filter(t=>!t.owner).map(t=>({id:t.key,partId:t.partId,label:t.caption || t.name,
    fields:[], inherited:Object.entries(t.fields || {}).map(([key,label])=>field(key,label,({station:'STRING',count:'DINT',slot:'STRING',held:'STRING'})[key] || 'LREAL'))}))
}
export function withPropertyDraft(config,target,draft) {
  const {partId,id}=target
  const old=config?.properties || {models:[],instances:[]}
  const model=readFields(draft.model,baseFields(target))
  const instance=readFields(draft.instance,[...baseFields(target),...model])
  const models=old.models.filter(m=>m.partId!==partId)
  const instances=old.instances.filter(r=>r.id!==id || r.partId!==partId)
  if (model.length) models.push({partId,fields:model})
  if (instance.length || draft.name || draft.visual) instances.push({partId,id,name:draft.name || '',fields:instance,...(draft.visual && {visual:draft.visual})})
  return replaceProperties(config,{version:1,models:models.sort((a,b)=>a.partId.localeCompare(b.partId)),instances})
}
export function replaceProperties(config,data) {
  const properties=readProperties(data)
  const next={delay:0,...config,bindings:{...config?.bindings},properties}
  for (const key of Object.keys(next.bindings)) {
    const [id,partId,k]=JSON.parse(key)
    if (!k.startsWith('custom_')) continue
    const def=propertyFields(next,id,partId).find(f=>f.key===k)
    if (!def) delete next.bindings[key]
    else assert(propertyFields(config,id,partId).find(f=>f.key===k)?.type===def.type,'已绑定的属性不能更改类型：'+k)
  }
  if (!properties.models.length && !properties.instances.length) delete next.properties
  return next
}
