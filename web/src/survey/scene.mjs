import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MM, RAIL_PROFILE } from '../components/track-models/railProfile.js'
import { createTrackInstance } from '../components/track-models/trackRegistry.js'
import { createMapAttachment, WEB_FACE, TOP_FACE } from '../components/track-models/trackAttachmentPlacement.js'
import { MARK_PLATE_MM, RFID_CARD_MM } from '../components/track-models/trackAttachments.js'
import { createServoThreeWayTrack } from '../components/track-models/servoThreeWayTrack.js'
import { createRgvSingleHeadVehicle } from '../components/track-models/rgvSingleHeadVehicle.js'
import { atPoint, clamp, isUnsupported, layout, sample, maxOffset } from './survey.mjs'

const v=(p,y=0)=>new T.Vector3(p.x*MM,(p.y??0)*MM+y,p.z*MM)
const horizontal=(yaw,dist)=>new T.Vector3(Math.cos(yaw)*dist,0,-Math.sin(yaw)*dist)
const move=(obj,p)=>{ obj.position.copy(v(p)); obj.rotation.y=p.yaw }
const yawOf=dir=>Math.atan2(dir.dirX,dir.dirZ)
const maxPitch=Math.PI/2-.0001
const topMark=TOP_FACE+MARK_PLATE_MM.height*MM
const tagFace=WEB_FACE+(RFID_CARD_MM.thickness+RFID_CARD_MM.adhesive)*MM
const measureVector=new T.Vector3()
function dispose(node){
  const all=new Set()
  node.traverse(obj=>{
    if(obj.geometry) all.add(obj.geometry)
    for(const material of [obj.material??[]].flat()){
      if(material.map) all.add(material.map)
      all.add(material)
    }
  })
  node.removeFromParent()
  for(const item of all) item.dispose()
}
function shadows(group,yes=true){group.traverse(obj=>{if(obj.isMesh) obj.castShadow=obj.receiveShadow=yes})}
export function previewSize(){
  const servo=createServoThreeWayTrack().group
  const extent=name=>new T.Box3().setFromObject(servo.getObjectByName(name)).max.z
  const half=Math.round(extent('center-straight')/MM),tailEnd=Math.round(extent('left-curve')/MM)
  dispose(servo)
  return {half,tailEnd}
}
function line(group,points,color,opacity=1,dash=false){
  const geometry=new T.BufferGeometry().setFromPoints(points)
  const opts={color,transparent:true,opacity,depthWrite:false}
  const material=dash?new T.LineDashedMaterial({...opts,dashSize:24*MM,gapSize:14*MM}):new T.LineBasicMaterial(opts)
  const obj=new T.Line(geometry,material)
  if(dash) obj.computeLineDistances()
  group.add(obj)
}
function addPlaceholder(part,group){
  const chosen=Number(part.s.route[1])-1
  const normal=horizontal(yawOf(part.start.dir),1)
  for(let i=0;i<3;i++){
    const center=(chosen-i)*200*MM, a=v(part.start.world),b=v(part.end.world)
    const color=chosen===i?0x196ad3:0x9b7d44
    const at=(p,dx,h)=>p.clone().addScaledVector(normal,center+dx*MM).setY(h*MM)
    for(const dx of [-54,54]){
      line(group,[at(a,dx,120),at(b,dx,120)],color,.8,true)
      line(group,[at(a,dx,6),at(b,dx,6)],color,.55,true)
      for(const p of [a,b]) line(group,[at(p,dx,6),at(p,dx,120),at(p,-dx,120)],color,.6)
    }
    line(group,[at(a,0,64),at(b,0,64)],color,.9,true)
  }
}
function makeRail(part){
  const {s,instance}=part
  const root=new T.Group()
  root.userData.surveyId=s.id
  if(instance){
    const runtime=createTrackInstance(instance)
    runtime.setProgress?.(s.pathId==='b'?1:0)
    if(runtime.flowParts) for(const {mesh} of runtime.flowParts.flowDots) mesh.visible=false
    root.add(runtime.group)
  } else if(s.mode==='servo'){
    const obj=createServoThreeWayTrack()
    obj.setAngle(s.route==='left'?-90:s.route==='right'?90:0)
    const base=new T.Group()
    base.rotation.y=yawOf(part.start.dir)
    base.position.copy(v(part.start.world))
    obj.group.position.z=s.previewSize.half*MM
    base.add(obj.group); root.add(base)
  } else addPlaceholder(part,root)
  shadows(root)
  return root
}
function makeStripe(part){
  // 蓝色里程带只用于显示所选通路。旋转机构的中间区域落在低位导向面。
  const {s,path}=part, verts=[],indices=[],mmList=new Set([0,s.lengthMm])
  for(const seg of path.segments) mmList.add(seg.end)
  if(s.mode==='rotation'){
    const out=s.lengthMm-(s.pathId==='a'?156:152.2)
    for(const d of [202,204,out,out+2]) mmList.add(d)
  }
  const values=[...mmList].sort((a,b)=>a-b)
  for(const [i,d] of values.entries()){
    const p=sample(part,d)
    const low=s.mode==='rotation'&&d>=204&&d<=s.lengthMm-(s.pathId==='a'?156:152.2)
    const pos=v(p,low?56*MM:TOP_FACE+.006)
    for(const sign of [-1,1]) verts.push(...pos.clone().add(horizontal(p.yaw,sign*4.2*MM)).toArray())
    const j=i*2
    if(i) indices.push(j-2,j-1,j, j,j-1,j+1)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(verts,3)); geometry.setIndex(indices)
  const obj=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x216ee3,side:T.DoubleSide,depthWrite:false}))
  obj.userData.surveyId=s.id
  return obj
}
function gridPlane(){
  // 正交相机下以世界坐标生成淡色网格，使用屏幕导数防止缩小时出现条纹。
  const mat=new T.ShaderMaterial({
    uniforms:{pitch:{value:100*MM}},
    vertexShader:'varying vec2 coord;void main(){vec4 w=modelMatrix*vec4(position,1.);coord=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader:[
      'varying vec2 coord;uniform float pitch;',
      'float grid(vec2 p){vec2 d=abs(fract(p-.5)-.5)/max(fwidth(p),vec2(.0001));return 1.-min(min(d.x,d.y),1.);}',
      'void main(){vec2 p=coord/pitch;float g=grid(p)*.073+grid(p/5.)*.103;',
      'vec3 c=mix(vec3(.904,.937,.969),vec3(.40,.55,.71),g);',
      'gl_FragColor=vec4(c,1.);}'
    ].join('\n')
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1),mat)
  mesh.rotation.x=-Math.PI/2
  return mesh
}
export class SurveyScene {
  constructor(canvas){
    this.canvas=canvas
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:false})
    const renderer=this.renderer
    renderer.toneMapping=T.NeutralToneMapping
    renderer.toneMappingExposure=.94
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1))
    renderer.shadowMap.enabled=true; renderer.shadowMap.type=T.PCFSoftShadowMap
    this.scene=new T.Scene()
    this.camera=new T.OrthographicCamera(-1,1,1,-1,.01,3000)
    this.camera.position.set(0,20,30)
    const room=new RoomEnvironment(), gen=new T.PMREMGenerator(renderer)
    this.environment=gen.fromScene(room,.04)
    this.scene.environment=this.environment.texture
    this.scene.environmentIntensity=.78
    gen.dispose();room.dispose()
    const sky=new T.HemisphereLight(0xf7fbff,0xc3cede,1.15)
    this.light=new T.DirectionalLight(0xfffcf7,2.25)
    this.light.castShadow=true
    const shadow=this.light.shadow
    shadow.mapSize.set(2048,2048); shadow.bias=-.00018; shadow.normalBias=.006
    const rim=new T.DirectionalLight(0xdbecff,1.2);rim.position.set(2,2,-3)
    this.grid=gridPlane();this.grid.position.y=-.082
    this.floor=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShadowMaterial({opacity:.185,color:0x1f3655,depthWrite:false}))
    this.floor.receiveShadow=true;this.floor.rotation.x=-Math.PI/2;this.floor.position.y=-.08
    this.world=new T.Group()
    this.scene.add(this.world,sky,this.light,this.light.target,rim,this.floor,this.grid)
    this.center=new T.Vector3();this.right=new T.Vector3();this.up=new T.Vector3()
    this.width=1;this.height=1;this.scale=1;this.yaw=.4;this.pitch=.55;this.mode='all'
    this.parts=[];this.nodes=new Map();this.attachments=new Map();this.ray=new T.Raycaster()
    this.resize()
  }
  resize(){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight
    if(!w||!h)return
    this.width=w;this.height=h
    this.renderer.setSize(w,h,false)
  }
  destroy(){
    if(this.car){this.car.group.removeFromParent();this.car.dispose()}
    this.light.shadow.dispose()
    dispose(this.world);dispose(this.grid);dispose(this.floor)
    this.environment.dispose();this.renderer.dispose()
    this.scene.clear();this.parts=[];this.nodes.clear();this.attachments.clear()
  }
  setSegments(list){
    for(const node of [...this.world.children])dispose(node)
    this.nodes.clear();this.attachments.clear()
    this.parts=layout(list)
    for(const part of this.parts){
      const group=makeRail(part),stripe=makeStripe(part)
      part.bounds=new T.Box3().setFromObject(group)
      this.nodes.set(part.s.id,{group,stripe});this.world.add(group,stripe)
    }
    this.syncPoints()
    this.configureShadow()
  }
  configureShadow(){
    const box=new T.Box3()
    for(const p of this.parts)box.union(p.bounds)
    if(box.isEmpty())return
    const center=box.getCenter(new T.Vector3()), extent=Math.max(4,box.getSize(new T.Vector3()).length()*.64+1)
    this.light.position.set(-.53,1.5,.78).multiplyScalar(extent*1.5).add(center)
    this.light.target.position.copy(center)
    const cam=this.light.shadow.camera
    Object.assign(cam,{left:-extent,right:extent,bottom:-extent,top:extent,near:.1,far:extent*6})
    cam.updateProjectionMatrix()
  }
  syncPoints(){
    for(const part of this.parts){
      for(const p of part.s.points){
        const open=isUnsupported(part.s,p)||part.s.mode==='trapezoid'
        let obj=this.attachments.get(p.id)
        if(!obj){
          obj=createMapAttachment(p.kind,{id:p.label,...(p.kind==='rfid'?{side:p.side}:{})})
          obj.userData.surveyId=part.s.id;obj.userData.pointId=p.id
          obj.traverse(child=>{
            if(child.name.startsWith('mark-step-')){
              child.material.color.setHex(0x9947bf);child.material.metalness=.28
            }
            if(child.name==='rfid-card')child.material.color.setHex(0x007d70)
          })
          shadows(obj);this.world.add(obj);this.attachments.set(p.id,obj)
        }
        obj.visible=!open
        move(obj,atPoint(part,p))
      }
    }
  }
  updateTravel(active){
    if(active && !this.car){
      this.car=createRgvSingleHeadVehicle(RAIL_PROFILE,{cargo:false,screenText:'01'})
      this.car.setLampColor('#14b8a6');shadows(this.car.group)
      this.scene.add(this.car.group)
    }
    if(this.car)this.car.group.visible=!!active
    if(active){
      move(this.car.group,sample(this.parts.at(-1),active.collectedMm))
      this.car.spinWheels((active.collectedMm-(this.lastDistance||0))/20)
      this.lastDistance=active.collectedMm
    }else this.lastDistance=0
  }
  basis(){
    const a=this.yaw,b=this.pitch
    this.right.set(Math.cos(a),0,-Math.sin(a))
    this.up.set(-Math.sin(a)*Math.sin(b),Math.cos(b),-Math.cos(a)*Math.sin(b))
  }
  orient(part,top=false){
    const a=part.start.world,b=part.end.world
    this.yaw=-Math.atan2(b.z-a.z,b.x-a.x)+(top?0:.38)
    this.pitch=top?maxPitch:.54
  }
  frame(mode,selected,pointId,orient=true){
    this.mode=mode
    if(mode==='free'||!this.parts.length)return
    const chosen=this.parts.find(p=>p.s.id===selected)||this.parts[0]
    const focused=mode==='point'?chosen.s.points.find(p=>p.id===pointId):null
    const parts=mode==='all'?this.parts:[chosen]
    if(orient){
      this.orient(mode==='all'?this.parts[0]:chosen)
      if(focused){
        const p=atPoint(chosen,focused)
        this.yaw=p.yaw-Math.PI/2+(focused.kind==='rfid'?.15:.32)
        this.pitch=focused.kind==='rfid'?.23:.62
      }
    }
    this.basis()
    const W=this.width,H=this.height,compact=W<575
    const left=compact?29:Math.min(102,W*.087),right=compact?54:Math.min(127,W*.105)
    const top=compact?125:Math.min(135,H*.3),bottom=compact?91:Math.min(111,H*.25)
    if(focused){
      this.center.copy(v(atPoint(chosen,focused),.38))
      this.scale=Math.min((W-left-right)/(360*MM),(H-top-bottom)/(190*MM))
    }else{
      const box=new T.Box3(),samples=[]
      for(const part of parts){
        box.union(part.bounds)
        for(const seg of part.path.segments)samples.push(v(seg.a),v(seg.b))
        if(part.extra)samples.push(v(part.extra.world))
        if(!part.s.moduleId)for(const x of [part.bounds.min.x,part.bounds.max.x])for(const z of [part.bounds.min.z,part.bounds.max.z])samples.push(new T.Vector3(x,0,z))
      }
      box.getCenter(this.center)
      let lowX=Infinity,lowY=Infinity,highX=-Infinity,highY=-Infinity
      for(const p of samples){
        const d=p.clone().setY(.37).sub(this.center)
        const x=d.dot(this.right),y=d.dot(this.up)
        lowX=Math.min(lowX,x);highX=Math.max(highX,x);lowY=Math.min(lowY,y);highY=Math.max(highY,y)
      }
      this.center.addScaledVector(this.right,(lowX+highX)/2).addScaledVector(this.up,(lowY+highY)/2)
      this.scale=Math.min((W-left-right)/(highX-lowX+.78),(H-top-bottom)/(highY-lowY+1.04),390)
      if(parts.length===1&&parts[0].s.mode==='straight'&&highX-lowX>5&&this.scale<(W-left-right)/(highX-lowX+.78)*.85&&orient){
        this.yaw-=.22;this.frame(mode,selected,pointId,false);return
      }
    }
    this.scale=clamp(this.scale,.01,1300)
    this.center.addScaledVector(this.right,(right-left)/(2*this.scale)).addScaledVector(this.up,(top-bottom)/(2*this.scale))
  }
  orbit(dx,dy){this.mode='free';this.yaw-=dx*.007;this.pitch=clamp(this.pitch+dy*.006,.085,maxPitch)}
  pan(dx,dy){this.mode='free';this.center.addScaledVector(this.right,-dx/this.scale).addScaledVector(this.up,dy/this.scale)}
  zoom(factor,x=this.width/2,y=this.height/2){
    this.mode='free'
    const newScale=clamp(this.scale*factor,.01,1300),diff=1/this.scale-1/newScale
    this.center.addScaledVector(this.right,(x-this.width/2)*diff).addScaledVector(this.up,(this.height/2-y)*diff)
    this.scale=newScale
  }
  draw(selected){
    this.basis()
    const c=this.camera,w=this.width/(2*this.scale),h=this.height/(2*this.scale)
    const size=Math.max(w,h)*4+50
    c.left=-w;c.right=w;c.top=h;c.bottom=-h;c.far=size*5
    c.position.crossVectors(this.right,this.up).multiplyScalar(size).add(this.center)
    c.lookAt(this.center); c.updateProjectionMatrix();c.updateMatrixWorld()
    for(const flat of [this.grid,this.floor]){
      flat.scale.setScalar(2*size/Math.sin(this.pitch));flat.position.x=this.center.x;flat.position.z=this.center.z
    }
    const pitch=10**Math.floor(Math.log10(155/(this.scale*MM)))
    this.grid.material.uniforms.pitch.value=pitch*MM
    for(const [id,item] of this.nodes)item.stripe.visible=id===selected
    this.renderer.render(this.scene,c)
  }
  project(p){
    measureVector.copy(p).sub(this.center)
    return {x:this.width/2+measureVector.dot(this.right)*this.scale,y:this.height/2-measureVector.dot(this.up)*this.scale}
  }
  screen(part,mm,point=null,height=.36){
    const loc=sample(part,mm)
    if(!point)return this.project(v(loc,height))
    const mark=point.kind==='mark'
    const off=mark?RAIL_PROFILE.flangeSlotOffset:tagFace*(point.side==='right'?-1:1)
    const at=v(loc,mark?topMark:RAIL_PROFILE.webY).add(horizontal(loc.yaw,off))
    return this.project(at)
  }
  projectedGap(part,mm){return this.screen(part,mm,null,.36)}
  nearest(part,p,x,y){
    // 先搜索整段折线，再在最佳局部范围细化。旋转后仍按投影的真实行程移动。
    const error=d=>{const q=this.screen(part,d,p);return (q.x-x)**2+(q.y-y)**2}
    const length=maxOffset(part.s),n=part.path.segments.length>1?128:8,step=length/n
    let best=Infinity,offset=0
    for(let i=0;i<=n;i++){const val=error(step*i);if(val<best){best=val;offset=step*i}}
    let a=Math.max(0,offset-step),b=Math.min(length,offset+step)
    for(let i=0;i<21;i++){
      const l=(2*a+b)/3,r=(a+2*b)/3
      if(error(l)<error(r)) b=r;else a=l
    }
    return Math.round((a+b)*.5)
  }
  hit(x,y){
    this.ray.setFromCamera({x:2*x/this.width-1,y:1-2*y/this.height},this.camera)
    for(const hit of this.ray.intersectObjects(this.world.children,true)){
      let obj=hit.object
      if(obj.material?.opacity===0)continue
      for(;obj&&obj.visible;obj=obj.parent){if(obj.userData.surveyId)return obj.userData}
    }
    return null
  }
}
