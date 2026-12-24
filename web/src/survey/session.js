// 仅存于当前标签页的内存。旧图和其他工程不会读取本次记录。
const drafts=new Map(),records=new Map()
export const draftKey=(project,design)=>JSON.stringify([project,design?.id??null,design?.version??null])
export const restoreDraft=key=>drafts.get(key)
export function storeDraft(key,value){if(value?.segments.length)drafts.set(key,value);else drafts.delete(key)}
export function passReadings(project,data){
  if(data?.rows?.length)records.set(project,{data,open:true})
  else records.delete(project)
}
export function getReadings(project){
  const record=records.get(project)
  if(!record)return {}
  const result={...record};record.open=false
  return result
}
