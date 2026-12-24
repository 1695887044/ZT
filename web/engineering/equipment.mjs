import { signSpec } from '../src/components/signs/signRegistry.js'
import { ASSEMBLY_SNAP } from '../src/equipment/assembly.js'
import { FLOW_LIMITS, FLOW_TYPES, CONDITIONS } from '../src/equipment/flow.js'
import { hosts } from '../src/equipment/document.mjs'
import { deck, drives, kinds } from '../src/equipment/model.js'

// 用户自建的装配体是方案数据。此处仅列出设计器模板，不能作为 DXF 型号或轨道端口使用。
export function equipmentRules() {
  const faces = Object.entries(hosts).map(([host,installation]) => {
    const { modelId,plateId,faceId,widthMm,lengthMm } = deck({ host, installation, id:'load-000000000001' })
    return { modelId, plateId, faceId, widthMm, lengthMm }
  })
  const design = (id,name,parameters,connections,compatibility) => ({
    id,name,parameters,connections,compatibility,source:'web/src/equipment/templates.js',
    display:{ route:'#/equipment', map2d:false, map3d:false, automatic:false, boards:{...signSpec(id),dynamic:connections.slotCapacity ? ['joint','slot',...(connections.drive==='fixed'?[]:['drive'])] : ['joint',...(connections.point?['grip']:[])]} }
  })
  return {
    version:1, units:{ position:'mm',rotation:'deg',speed:'mm/s',mass:'kg' },
    modes:['rule','physics'], motion:['slide','rotate'],
    assembly:{ pose:'zero', partRotation:'XYZ', origin:'installation.origin', mountedRotation:'deck-Y', snap:ASSEMBLY_SNAP, moveBoundMaterial:false },
    picking:{ slide:'plane-normal', rotate:['cylinder','circular-face'], requireConfirmation:true, fallback:'manual' },
    flow:{ optional:true, scope:'designer-only', actions:FLOW_TYPES, conditions:Object.keys(CONDITIONS), limits:FLOW_LIMITS,
      units:{ time:'s', slideSpeed:'mm/s', rotateSpeed:'deg/s' }, nestedParallel:false, release:'require-target-before-detach' },
    templates:[
      design('equipment-load',kinds.load,['installation','grip','joints'],{anchor:'payloadMount', point:'grip'}, { manualOnly:true, faces }),
      ...Object.entries(drives).map(([drive,name])=>design('equipment-dock-'+drive,name,['position','rotation','slots',...(drive==='fixed'?[]:['speed'])],
        { station:'many-to-one',slotCapacity:1,drive },{ material:'equipment-material', transport:drive!=='fixed' })),
      design('equipment-material',kinds.material,['mass','position','rotation'],{origin:'bottom-center',slot:'optional'}, { independent:true })
    ]
  }
}
