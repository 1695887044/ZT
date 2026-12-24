import { MM } from '../components/track-models/railProfile.js'
import { sorted, widthMm, clamp, neighbors } from './survey.mjs'
const svgNS='http://www.w3.org/2000/svg'
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const plus=(p,x,y)=>({x:p.x+x,y:p.y+y})
const color={rfid:'#008374',mark:'#8943bc'}
const within=(p,w,h)=>p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h
const overlap=(a,b)=>Math.abs(a.x-b.x)<(a.w+b.w)*.5+4 && Math.abs(a.y-b.y)<(a.h+b.h)*.5+4
function node(parent,name,attrs){
  const n=document.createElementNS(svgNS,name)
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
  parent.append(n)
  return n
}
function path(parent,pts,stroke,width=1,dash=null){
  const coords=pts.map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ')
  node(parent,'polyline',{points:coords,stroke,'stroke-width':width,'stroke-linejoin':'round',fill:'none',...(dash?{'stroke-dasharray':dash}:{})})
}
function marker(parent,q,kind,active,r){
  const fill=color[kind],attrs={fill,stroke:'#fff','stroke-width':active?2:1.3}
  if(active)node(parent,'circle',{cx:q.x,cy:q.y,r:r+4,fill,opacity:.2})
  if(kind==='mark')node(parent,'rect',{x:q.x-r,y:q.y-r,width:r*2,height:r*2,rx:1,transform:'rotate(45 '+q.x+' '+q.y+')',...attrs})
  else node(parent,'circle',{cx:q.x,cy:q.y,r,...attrs})
}
export class Labels {
  constructor(el,svg,scale){this.el=el;this.svg=svg;this.scale=scale;this.buttons=new Map();this.hits=[]}
  nearest(x,y){return this.hits.map(h=>({...h,d:dist(h,{x,y})})).filter(h=>h.d<13).sort((a,b)=>a.d-b.d)[0]}
  draw(view,selected,pointId,mixed,visible,running){
    const w=view.width,h=view.height,compact=w<575,margin=compact?6:9
    const mmPerPx=1/(MM*view.scale),unit=10**Math.floor(Math.log10(mmPerPx*(compact?56:88)))
    const mm=[1,2,5,10].map(n=>n*unit).filter(n=>n/mmPerPx<=(compact?95:150)).at(-1)??unit
    this.scale.style.width=mm/mmPerPx+'px'
    this.scale.textContent=mm>=1000?mm/1000+' m':+mm.toPrecision(4)+' mm'
    const used=new Set(),blocked=[],rail=[],lines=document.createDocumentFragment(),dots=document.createDocumentFragment()
    this.hits=[]
    const button=(key,cls,label,tip,pos,data,kind)=>{
      if(!pos)return
      let b=this.buttons.get(key)
      if(!b){b=document.createElement('button');b.type='button';this.buttons.set(key,b);this.el.append(b)}
      if(b.textContent!==label){
        b.textContent=label
        if(kind){const i=document.createElement('i');i.className='dot '+kind;b.prepend(i)}
      }
      b.title=tip;b.setAttribute('aria-label',tip);b.className=cls;b.disabled=!!running
      b.style.left=pos.x+'px';b.style.top=pos.y+'px'
      Object.assign(b.dataset,data);used.add(key)
    }
    const reserve=(x,y,width,height)=>blocked.push({x,y,w:width,h:height})
    reserve(w-24,h*.52,58,165)
    const minY=compact?91:60,maxY=h-(compact?40:45)
    const note=this.el.getRootNode().getElementById('note')
    if(!note.hidden)reserve(note.offsetLeft+note.offsetWidth/2,note.offsetTop+note.offsetHeight/2,note.offsetWidth,note.offsetHeight)
    const seat=(preferred,width,height,essential=false)=>{
      let fallback=null
      for(const p of preferred){
        const rect={x:clamp(p.x,width/2+margin,w-width/2-margin),y:clamp(p.y,minY+height/2,maxY-height/2),w:width,h:height}
        if(blocked.some(b=>overlap(rect,b)))continue
        if(!fallback)fallback=rect
        if(rail.some(b=>overlap(rect,b)))continue
        blocked.push(rect);return rect
      }
      if(essential&&fallback){blocked.push(fallback);return fallback}
      return null
    }
    const selectedPart=view.parts.find(q=>q.s.id===selected)
    if(visible && selectedPart){
      const part=selectedPart,s=part.s,current=s.points.find(p=>p.id===pointId)??s.points.at(-1)
      const gapKind=mixed?null:(current?.kind??'rfid')
      const group=sorted(s,gapKind)
      if(!running&&current){
        const {prev,next}=neighbors(s,current,mixed,view.parts.map(t=>t.s))
        if(prev?.segmentId)group.unshift(prev)
        if(next?.segmentId)group.push(next)
      }
      function atDistance(mm){
        let i=view.parts.indexOf(part)
        while(mm<0&&i>0)mm+=view.parts[--i].s.lengthMm
        while(mm>view.parts[i].s.lengthMm&&i<view.parts.length-1)mm-=view.parts[i++].s.lengthMm
        return view.projectedGap(view.parts[i],mm)
      }
      const gapSide=gapKind==='mark'?1:-1
      const gauge=clamp(66*MM*view.scale,6,85)
      for(const part of view.parts){
        const n=clamp(Math.ceil(part.s.lengthMm*MM*view.scale/24),5,90)
        for(let i=0;i<=n;i++){
          const q=view.screen(part,part.s.lengthMm*i/n)
          if(within(q,w,h))rail.push({...q,w:gauge*1.8+14,h:2*gauge})
        }
        for(const p of part.s.points){
          const q=view.screen(part,p.offsetMm,p)
          if(!within(q,w,h))continue
          const active=p.id===pointId
          this.hits.push({...q,surveyId:part.s.id,pointId:p.id})
          marker(dots,q,p.kind,active,active?6:part.s===s?4.5:3.4)
        }
      }
      // 两个尺寸端点均对应安装中心线里程，弧线长度不取两点之间的弦长。
      const measures=[]
      for(let i=1;i<group.length;i++){
        const left=group[i-1],right=group[i],linked=left===current||right===current
        const a=atDistance(left.offsetMm),b=atDistance(right.offsetMm)
        if(!within(a,w,h)&&!within(b,w,h))continue
        if((left.segmentId||right.segmentId)&&(!within(a,w,h)||!within(b,w,h)))continue
        const delta=right.offsetMm-left.offsetMm
        const tight=(left.kind===right.kind&&left.side===right.side&&delta<widthMm(left.kind))
        const dimColor=tight?'#c94d58':linked?'#3671c6':'#6785a6'
        const m=(left.offsetMm+right.offsetMm)/2,mid=atDistance(m)
        const horizontal=Math.abs(a.x-b.x)>Math.abs(a.y-b.y)*.8
        const off=gauge+(compact?20:28),ox=horizontal?0:off,oy=horizontal?off*gapSide:0
        const preferred=[]
        for(const mult of [1,1.5,2,2.5,-1,-1.6,-2.2]){
          for(const slide of [0,24,-24])preferred.push(plus(mid,ox*mult+(horizontal?slide:0),oy*mult+(horizontal?0:slide)))
        }
        for(const sign of [1,-1])for(const d of [1,1.55,2.1])preferred.push(plus(mid,sign*d*off,sign*off*gapSide))
        const label=delta+' mm',width=(compact?5.8:6.6)*label.length+13
        measures.push({left,right,a,b,mid,linked,delta,tight,dimColor,label,width,preferred,horizontal})
      }
      const pins=s.points.map(p=>({p,q:view.screen(part,p.offsetMm,p)})).filter(t=>within(t.q,w,h))
      const drawPin=({p,q})=>{
        const isMark=p.kind==='mark',active=p.id===pointId
        const side=isMark?-1:1,dx=compact?37:55,base=(compact?34:49)+Math.min(gauge,46)
        const width=isMark?(compact?51:59):(compact?76:96),height=compact?25:29
        const candidates=[]
        for(const sign of [side,-side])for(const dist of [base,base+height+7,base+2*(height+7)]){
          for(const shift of [0,-dx*.66,dx*.66,-dx,dx,-dx*1.8,dx*1.8])candidates.push(plus(q,shift,sign*dist))
        }
        const pos=seat(candidates,width,height,active)
        if(!pos)return
        const edge=plus(pos,0,(pos.y>q.y?-1:1)*height/2)
        path(lines,[q,plus(edge,0,(q.y-edge.y)*.3),edge],color[p.kind],active?1.7:1.15)
        button('pin'+p.id,'pin '+p.kind+(active?' active':''),isMark?'M'+p.label.replace(/^M/,''):p.label,
          (isMark?'Mark ':'RFID ')+p.label+'，距段起点 '+p.offsetMm+' mm，拖动调整',pos,{point:p.id,track:s.id},p.kind)
      }
      const drawMeasure=({left,right,a,b,mid,linked,delta,tight,dimColor,label,width,preferred,horizontal})=>{
        if(!linked && dist(a,b)<width*(compact?.75:.45))return
        const pos=seat(preferred,width,22,linked)
        if(!pos)return
        const shiftX=horizontal?0:pos.x-mid.x,shiftY=horizontal?pos.y-mid.y:0
        const offset=q=>plus(q,shiftX,shiftY)
        const chain=[]
        const n=part.path.segments.length===1&&!left.segmentId&&!right.segmentId?1:24
        for(let j=0;j<=n;j++)chain.push(offset(atDistance(left.offsetMm+delta*j/n)))
        for(const q of [a,b]){
          const end=offset(q)
          path(lines,[q,end],dimColor,.9,'3 3')
          path(lines,[plus(end,-3,4),plus(end,3,-4)],dimColor,1.3)
        }
        path(lines,chain,dimColor,1.1)
        if(dist(offset(mid),pos)>width*.42)path(lines,[offset(mid),pos],dimColor,1)
        const tip=left.label+' 至 '+right.label+'，沿轨 '+label+'。点击调整'+(right.segmentId?'本段末点。':'后一个点。')
        button('gap'+left.id+'_'+right.id,'measure'+(linked?' linked':'')+(tight?' conflict':''),label,tip,pos,{gap:right.segmentId?left.id:right.id,field:right.segmentId?'next':'prev',first:left.id})
      }
      pins.filter(t=>t.p===current).forEach(drawPin)
      measures.filter(m=>m.linked).forEach(drawMeasure)
      pins.filter(t=>t.p!==current).forEach(drawPin)
      measures.filter(m=>!m.linked).forEach(drawMeasure)
      for(const item of view.parts){
        if(item===part||running)continue
        const q=view.screen(item,item.s.lengthMm*.5)
        if(!within(q,w,h))continue
        const pos=seat([plus(q,0,-42),plus(q,0,42),plus(q,49,-34),plus(q,-49,40),plus(q,52,62),plus(q,-52,-62)],42,23)
        if(!pos)continue
        path(lines,[q,pos],'#65809c',1)
        button('seg'+item.s.id,'small-label',item.s.id,'切换到 '+item.s.id+' '+item.s.name,pos,{segment:item.s.id})
      }
      if(part.extra){
        const q=view.project(vPort(part.extra))
        if(within(q,w,h)){
          const pos=seat([plus(q,0,-45),plus(q,0,45),plus(q,-52,0),plus(q,55,0)],86,23)
          if(pos){path(lines,[q,pos],'#65809c',1,'3 3');button('unused','small-label',part.extra.id.toUpperCase()+' 口待采','本次未选择该出口',pos,{note:'unused'})}
        }
      }
      if(s.partial||running){
        const q=view.screen(part,s.collectedMm,null,running?.94:.76)
        if(within(q,w,h)){
          node(dots,'circle',{cx:q.x,cy:q.y,r:5,fill:'#165bcb',stroke:'white','stroke-width':2})
          const pos=seat([plus(q,0,-62),plus(q,0,62),plus(q,-65,-36),plus(q,58,35)],80,23)
          if(pos){path(lines,[q,pos],'#2561b7',1.2);button('progress','small-label active',running?Math.floor(s.collectedMm)+' mm':'停车点',running?'当前模拟里程':'采集在此结束',pos,{note:'progress'})}
        }
      }
    }
    for(const [id,b] of this.buttons)if(!used.has(id)){b.remove();this.buttons.delete(id)}
    this.svg.replaceChildren(lines,dots)
  }
}
const vPort=port=>({x:port.world.x*MM,y:.35,z:port.world.z*MM})
