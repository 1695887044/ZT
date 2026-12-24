import { createLineExample } from '../components/track-models/lineRoutes.js'
import { validateMapMarkers } from '../components/track-models/trackRegistry.js'

// 独立教学图，卡号刻意不按数值顺序排列。只写入本地可撤销的地图草稿。
export function motionExample() {
  const example=createLineExample()
  const install=(id,pathId,tags)=>{
    const item=example.instances.find(x=>x.id===id)
    const rfid=tags.map(([id,offset])=>({id,pathId,offset,side:'left'}))
    const result=validateMapMarkers(item,{rfid})
    if (result.error) throw Error(result.error)
    item.markers=result.markers
  }
  install('m1','through',[['018',300],['006',900]])
  install('m2','through',[['023',350]])
  install('m19','b-through',[['011',425]])
  install('m5','through',[['009',430]])
  install('m6','through',[['072',650],['005',3000]])
  install('m20','through',[['A1',300],['A2',1200]])
  install('m21','through',[['A3',300],['A4',1200]])
  return example
}
