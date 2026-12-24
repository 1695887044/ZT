import * as T from 'three'
import { sampleFlow } from './flow.js'
import { blank, encode } from './document.mjs'
import { uid, empty } from './model.js'
import { MM } from '../components/track-models/railProfile.js'
import { PAYLOAD_MOUNT_Y } from '../components/track-models/payloadRegistry.js'

export const deckHeight = PAYLOAD_MOUNT_Y / MM
export function primitive(name, size, center, tint, joint = 'fixed', type = 'box') {
  const [x, y, z] = size
  const g = type === 'box' ? new T.BoxGeometry(x, y, z) : new T.CylinderGeometry(x / 2, x / 2, y, 32).scale(1, 1, z / x)
  g.translate(...center)
  const part = { name, color: new T.Color(tint).toArray(), joint, folder: '自建零件', primitive: type,
    vertices: encode(g.attributes.position.array), normals: encode(g.attributes.normal.array), faces: encode(new Uint32Array(g.index.array)) }
  g.dispose()
  return part
}
export function slot(n, y = 260) {
  return { id: uid(), name: '料位 ' + n, point: [0,y,(n-1)*165], size: [175,12,135], joint: 'fixed' }
}
export function newItem(kind, n=1) {
  const model = blank(({ load:'伸缩取放臂', dock:'对接台', material:'料箱' })[kind] + ' ' + n)
  const row = { kind, model, position: [0,0,0], rotation: [0,0,0] }
  const add = (...args) => model.parts.push(primitive(...args))
  if (kind === 'load') {
    model.serial = 2
    model.joints = [
      { id:'axis1', name:'左右伸缩', kind:'slide', parent:'fixed', axis:[1,0,0], pivot:[0,0,0], lo:-350, hi:350 },
      { id:'axis2', name:'垂直升降', kind:'slide', parent:'axis1', axis:[0,1,0], pivot:[0,0,0], lo:0, hi:60 }
    ]
    add('安装座',[190,16,325],[0,8,0],0x41536b)
    for (const z of [-115,115]) add('立柱',[24,290,24],[0,161,z],0xb3c2ce)
    add('横梁',[205,30,260],[0,306,0],0x2360a8)
    add('伸缩梁',[540,24,56],[0,282,0],0x8097aa,'axis1')
    add('升降杆',[24,112,24],[0,235,0],0x37465a,'axis2')
    add('抓取头',[95,10,60],[0,260-deckHeight+65,0],0x297574,'axis2')
    row.grip = { point:[0,260-deckHeight,0], joint:'axis2' }
    row.position[2] = (n-1)*600
  } else {
    model.host = 'free'
    model.installation.width = model.installation.length = null
    if (kind === 'dock') {
      row.position = [n%2 ? 350 : -350,0,Math.floor((n-1)/2)*600]
      Object.assign(row, { drive:'fixed', speed:100, station:'P', slots:[slot(1)] })
      for (const x of [-91,91]) for (const z of [-176,176]) add('支脚',[18,242,18],[x,121,z],0x566577)
      add('承接板',[220,18,390],[0,251,0],0x7592aa)
    } else {
      Object.assign(row, { mass:2, slot:'', position:[350,260,(n-1)*165] })
      add('箱体',[130,56,92],[0,28,0],0xd68027)
      add('箱盖',[134,4,96],[0,58,0],0xffbc52)
    }
  }
  return row
}
export function sample() {
  const set = empty(), dock = newItem('dock'), other = newItem('dock',2), box = newItem('material')
  box.slot = dock.slots[0].id
  other.drive = 'roller'
  other.slots.push(slot(2))
  set.items = [newItem('load'), dock, other, box]
  set.flow = sampleFlow(set.items)
  return set
}
