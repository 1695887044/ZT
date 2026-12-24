import { Box3, BufferAttribute, Color, Vector3 } from 'three'
import { primitive } from './templates.js'
import { encode } from './document.mjs'

function positions(part) {
  const bytes = Uint8Array.from(atob(part.vertices),c => c.charCodeAt(0))
  return new BufferAttribute(new Float32Array(bytes.buffer),3)
}
export function dimensions(part) {
  const bounds = new Box3().setFromBufferAttribute(positions(part))
  const numbers = v => v.toArray().map(n=>Math.round(n*1000)/1000)
  return { size:numbers(bounds.getSize(new Vector3())), center:numbers(bounds.getCenter(new Vector3())), rotation:part.rotation?.slice() || [0,0,0], tint:'#'+new Color(...part.color).getHexString() }
}
export function reshape(part, changes) {
  const { rotation = part.rotation } = changes
  if (rotation !== undefined && (!Array.isArray(rotation) || rotation.length !== 3 || !rotation.every(Number.isFinite))) throw Error('零件旋转角无效')
  let result = { ...part }
  if (part.primitive && changes.size) {
    const { size, center, tint } = { ...dimensions(part), ...changes }
    if (size.some(n=>n<=0)) throw Error('零件尺寸必须大于零')
    result = primitive(part.name,size,center,tint,part.joint,part.primitive)
  } else if (changes.center) {
    const v = positions(part)
    const center = new Box3().setFromBufferAttribute(v).getCenter(new Vector3()).toArray()
    for (let i=0;i<v.array.length;i++) v.array[i] += changes.center[i%3]-center[i%3]
    result.vertices = encode(v.array)
  }
  if (changes.tint) result.color = new Color(changes.tint).toArray()
  if (rotation) result.rotation = rotation.slice()
  return result
}
