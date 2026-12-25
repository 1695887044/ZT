import { readFileSync } from 'node:fs'
import { normalizeDocument } from '../src/twin/designDocument.js'
import { propertyDraft, propertyTemplate, applyTemplate, withPropertyDraft } from '../src/twin/propertyModels.js'
import { withGeometry, stepGeometry } from '../src/twin/modelVisual.js'
import { newItem, primitive } from '../src/equipment/templates.js'
import { motionFields } from '../src/motion/registry.js'
import { createBoard, makeItem, starterTemplates } from '../src/components/signs/signModel.js'

export function customDesign() {
  const project=JSON.parse(readFileSync(new URL('../../docs/ai-engineering/examples/two-lines.project.json',import.meta.url)))
  const doc=normalizeDocument(project.designs[0].document)
  const load=newItem('load')
  load.model.name='伸缩机械手'
  load.model.id='load-0123456789ab'
  const field=(key,type,initial,unit='')=>({key,type,initial,unit,label:key,group:'过程数据'})
  const board=(target,source)=>{
    const template=starterTemplates()[2]
    template.id='test-'+source
    template.items=[makeItem('field','read',{slot:true,source:'state',w:150})]
    const doc={templates:[template],boards:[]}
    const b=createBoard(doc,{key:target},template.id)
    b.bindings=[{id:'read',source}]
    doc.boards.push(b)
    return doc
  }
  doc.equipment={version:1,mode:'rule',items:[load],signs:board('equipment:'+load.model.id,'custom_barcode')}
  doc.payloads={selected:{'RGV-01':load.model.id}}
  const arm={id:'equipment:'+load.model.id,partId:'equipment-load'}
  doc.motion=withPropertyDraft(null,arm,{model:[],instance:[field('barcode','STRING','00123')]})
  const vehicle={id:'vehicle:RGV-01',partId:'rgv-dual',fields:motionFields('rgv-dual')}
  const shell=stepGeometry('青色转运车',[
    primitive('车架',[208,110,462],[0,78,0],0x007c8e),
    primitive('伸缩挡块',[24,38,75],[108,86,0],0xffa028,'axis1')
  ])
  shell.id='load-123456789abc'
  shell.joints=[{id:'axis1',parent:'fixed',name:'挡块伸出',kind:'slide',axis:[1,0,0],pivot:[0,0,0],lo:0,hi:60}]
  shell.serial=1
  const author=withGeometry(propertyDraft(null,vehicle),vehicle,shell)
  author.model=[field('batch','DINT',121)]
  author.instance.push({...field('heat','REAL',23,'°C'),min:-25,max:125},field('clamp','BOOL',false))
  const file=propertyTemplate(author,vehicle,shell.name)
  const imported=applyTemplate(propertyDraft(doc.motion,vehicle),vehicle,JSON.parse(JSON.stringify(file)))
  doc.motion=withPropertyDraft(doc.motion,vehicle,imported)
  const rail=stepGeometry('定制直轨',[
    primitive('腹板',[12,82,3000],[0,-18,0],0x889eaf),
    primitive('运行面',[120,10,3000],[0,24,0],0x536379)
  ])
  rail.id='load-130000000000'
  for (const id of ['module:L01-U1','module:L01-U2']) {
    const target={id,partId:'track-straight',fields:motionFields('track-straight')}
    const track=withGeometry(propertyDraft(doc.motion,target),target,rail)
    track.model=[field('wear','INT',1,'mm')]
    doc.motion=withPropertyDraft(doc.motion,target,track)
  }
  const extra=board(vehicle.id,'custom_batch')
  doc.map.signs.templates.push(...extra.templates)
  doc.map.signs.boards.push({...extra.boards[0],id:'read-batch',y:150})
  return {document:normalizeDocument(doc),file,vehicle,load}
}
