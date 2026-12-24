export const format='rgv-load-studio/1'
export const hosts={
 'rgv-dual':{width:216,length:460.8,label:'双头 RGV'},
 'rgv-pin-rack':{width:180,length:230.4,label:'齿轮单头 RGV'}
}
export function blank(name,host='rgv-dual'){
 const {width,length}=hosts[host]
 const id='load-'+Array.from(crypto.getRandomValues(new Uint8Array(6)),x=>x.toString(16).padStart(2,'0')).join('')
 return {format,id,name,host,installation:{width,length,up:[0,1,0],yaw:0,offset:[0,0,0]},joints:[],parts:[],serial:0}
}
export function encode(buffer){
 const bytes=new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength)
 const list=[]
 for(let i=0;i<bytes.length;i+=16384)list.push(String.fromCharCode(...bytes.subarray(i,i+16384)))
 return btoa(list.join(''))
}
export function fromStep(data){
 if(!data?.success || !data.meshes?.length)throw Error('未读出三维实体，请检查 STEP 是否包含完整的实体或曲面。')
 const groupPaths=[]
 function visit(n,parents){
   const path=n.name?[...parents,n.name]:parents
   for(const id of n.meshes||[])groupPaths[id]=path.join(' / ').slice(-240)
   for(const child of n.children||[])visit(child,path)
 }
 visit(data.root,[])
 return data.meshes.map((m,i)=>({
   name:(m.name?.trim()||('零件 '+(i+1))).slice(0,120), folder:groupPaths[i]||'装配体',joint:'fixed',
   color:m.color?.map(c=>Math.min(1,Math.max(0,c)))||m.brep_faces?.find(f=>f.color)?.color?.map(c=>Math.min(1,Math.max(0,c)))||[.45,.54,.63],
   vertices:encode(new Float32Array(m.attributes.position.array)),
   faces:encode(new Uint32Array(m.index.array)),
   normals:m.attributes.normal?.array?.length?encode(new Float32Array(m.attributes.normal.array)):''
 }))
}
function ensure(cond,m='方案数据不完整或不兼容') { if(!cond) throw Error(m) }
function num(v){ return Number.isFinite(v)&&Math.abs(v)<=1e7 }
function vec(a){return Array.isArray(a)&&a.length===3&&a.every(num)}
function str(s,n=120){return typeof s==='string'&&s.trim().length&&s.length<=n}
function unpack(s,T) {
 ensure(typeof s==='string'&&s.length>0)
 const b=atob(s),bytes=new Uint8Array(b.length)
 for(let i=0;i<b.length;i++)bytes[i]=b.charCodeAt(i)
 return new T(bytes.buffer)
}
// 只接受数据。读入方案时丢弃未声明字段，不反序列化函数。
export function validate(d,free=false){
 ensure(d?.format===format && typeof d.id==='string' && typeof d.host==='string' && /^load-[a-f0-9]{12}$/.test(d.id) && str(d.name,70) && (free ? d.host==='free' : Object.hasOwn(hosts,d.host)),'设备类型或安装车型无效')
 const {width,length}=free ? {width:null,length:null} : hosts[d.host], m=d.installation
 ensure(m?.width===width && m.length===length && vec(m.offset) && vec(m.up)&&m.up.filter(Boolean).length===1 && Math.hypot(...m.up)===1 && num(m.yaw),'安装面或方向不匹配')
 ensure(m.origin===undefined || vec(m.origin),'安装原点无效')
 ensure(Array.isArray(d.joints)&&d.joints.length<=128 && Number.isSafeInteger(d.serial)&&d.serial>=0&&d.serial<1e8)
 const used=new Set(['fixed'])
 const joints=d.joints.map(({id,name,kind,parent,axis,pivot,lo,hi})=>{
   ensure(typeof id==='string'&&/^axis[1-9][0-9]*$/.test(id)&&Number(id.slice(4))<=d.serial&&!used.has(id)&&str(name,40)&&['slide','rotate'].includes(kind)&&vec(axis)&& Math.hypot(...axis)>1e-7 &&vec(pivot),'运动副名称、编号或轴向有误')
   ensure(num(lo)&&num(hi)&&lo<=0&&hi>=0&&lo<hi,'下限须小于上限，且装配零位须在范围内。')
   used.add(id)
   return {id,name,kind,parent,axis,pivot,lo,hi}
 })
 const links=new Map(joints.map(j=>[j.id,j.parent]))
 for(const j of joints){
   let p=j.parent, depth=0
   while(p!=='fixed'){ensure(links.has(p)&&++depth<joints.length,'运动副缺少父级或存在循环');p=links.get(p)}
 }
 ensure(Array.isArray(d.parts)&&d.parts.length>0,'请先导入 STEP 或添加一个零件')
 const parts=d.parts.map(({name,folder,vertices,normals,faces,color,joint,primitive,rotation})=>{
   ensure(used.has(joint)&&str(name)&&str(folder,240)&&vec(color)&&color.every(c=>c>=0&&c<=1),'零件名称、颜色或运动副无效')
   const v=unpack(vertices,Float32Array), f=unpack(faces,Uint32Array)
   ensure(v.length>=9&&v.length%3===0&&v.every(num)&&f.length>=3&&f.length%3===0&&f.every(i=>i<v.length/3),'零件网格无效')
   if(normals!==''){const n=unpack(normals,Float32Array);ensure(n.length===v.length&&n.every(num),'零件法线无效')}
   ensure(primitive===undefined||primitive==='box'||primitive==='cylinder','未知的自建零件类型')
   ensure(rotation===undefined||vec(rotation),'零件旋转角无效')
   return {name,folder,vertices,normals,faces,color,joint,primitive,...(rotation && {rotation})}
 })
 return {format,id:d.id,name:d.name,host:d.host,serial:d.serial,installation:{width,length,up:m.up,offset:m.offset,yaw:m.yaw,...(m.origin && {origin:m.origin})},joints,parts}
}

