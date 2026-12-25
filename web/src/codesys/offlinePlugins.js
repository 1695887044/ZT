import { loadPlugins } from '../components/payloads/pluginHost.js'
import { mapVehicles, restoreVehicleMounts } from '../components/payloads/mountSettings.js'
import { getPayloadDef } from '../components/track-models/payloadRegistry.js'

// 仅接收平台插件目录按已验证版本返回的独立模块，方案中的字符串不能充当脚本。
function classicPlugin(source, name) {
  const error=()=>Error(name+' 不符合离线插件格式，请提供无外部依赖的单文件默认导出。')
  if (/\b(?:import|fetch|XMLHttpRequest|WebSocket|EventSource|Worker|eval|Function)\b|https?:\/\//.test(source)) throw error()
  let count=0
  const code=source.replace(/\bexport\s+(?=(?:const|let|var|class|function)\s)/g,'')
    .replace(/\bexport\s+default\s+/g,()=>{ count++; return 'const __rgvOfflinePlugin = ' })
  if (count!==1 || /\bexport\b/.test(code)) throw error()
  return '(function() {\n"use strict";\n'+code+'\n;(window.RgvExportPlugins ||= []).push(__rgvOfflinePlugin);\n})();'
}
export async function collectOfflinePlugins(document, request=fetch, load) {
  const loads=new Set((document.equipment?.items || []).filter(d=>d.kind==='load').map(d=>d.model.id))
  const rows=restoreVehicleMounts(document.payloads,mapVehicles(document.map.lines))
  const ids=new Set(rows.map(r=>r.payloadId).filter(id=>!getPayloadDef(id) && !loads.has(id) && !['xyz-stage','side-lift'].includes(id)))
  if (!ids.size) return []
  const reply=await request('/api/payload-plugins',{cache:'no-store'})
  if (!reply.ok) throw Error('无法读取负载插件目录，请检查平台连接。')
  const entries=(await reply.json()).filter(entry=>ids.has(entry.id))
  const ready=[]
  for (const id of ids) {
    const entry=entries.find(e=>e.id===id)
    if (!entry || !entry.version || entry.file!==id+'.payload.js') throw Error('请先安装并启用负载插件 '+id)
    const url='/api/payload-plugins/'+entry.file+'?v='+encodeURIComponent(entry.version)
    const response=await request(url,{cache:'no-store'})
    if (!response.ok) throw Error('负载插件版本已变更，请刷新后再导出 '+id)
    const script=classicPlugin(await response.text(),id)
    const {definitions:[def],errors}=await loadPlugins([entry],load)
    if (!def) throw Error(errors.join('，'))
    const {name,anchor,fields,hostIds,mechanisms}=def
    ready.push({id,name,anchor,fields,hostIds,mechanisms,script})
  }
  return ready
}
