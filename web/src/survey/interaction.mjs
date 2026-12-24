// 画面用正交相机，部件和标签都能作为抓手。指针交给固定容器，标签换行时不中断拖动。
export function bindInteraction(panel,view,labels,handlers){
  const touches=new Map()
  let gesture=null
  function xy(e){const r=panel.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  function pair(){
    const [a,b]=touches.values()
    return {distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2}
  }
  panel.addEventListener('contextmenu',e=>{if(!e.target.closest('select'))e.preventDefault()})
  panel.addEventListener('wheel',e=>{
    if(e.target.closest('select,.panel')||gesture)return
    e.preventDefault()
    const {x,y}=xy(e);view.zoom(Math.exp(-Math.max(-400,Math.min(400,e.deltaY))*.0015),x,y);handlers.draw()
  },{passive:false})
  panel.addEventListener('pointerdown',e=>{
    if(e.target.closest('.panel,[data-gap],[data-segment],[data-note]')||e.button>2)return
    const {x,y}=xy(e)
    if(e.pointerType==='touch'){
      touches.set(e.pointerId,{x,y})
      if(touches.size>1){
        if(gesture?.point)handlers.endDrag(gesture,false)
        gesture={pinch:pair()};panel.setPointerCapture(e.pointerId);return
      }
    }
    if(gesture)return
    const pin=e.target.closest('[data-point]')
    const hit=pin?{surveyId:pin.dataset.track,pointId:pin.dataset.point}:labels.nearest(x,y)??view.hit(x,y)
    const start={id:e.pointerId,x,y,prevX:x,prevY:y,moved:false,hit,pan:e.button!==0||e.shiftKey}
    if(hit?.pointId&&!start.pan&&!handlers.running()){
      e.preventDefault()
      panel.getRootNode().activeElement?.blur()
      const part=view.parts.find(p=>p.s.id===hit.surveyId)
      const point=part?.s.points.find(p=>p.id===hit.pointId)
      if(!point)return
      const q=view.screen(part,point.offsetMm,point)
      Object.assign(start,{point,part,base:point.offsetMm,dx:q.x-x,dy:q.y-y})
      handlers.pick(part.s.id,point.id)
    }
    gesture=start;panel.setPointerCapture(e.pointerId)
  })
  panel.addEventListener('pointermove',e=>{
    const g=gesture
    if(!g)return
    const {x,y}=xy(e)
    if(touches.has(e.pointerId))touches.set(e.pointerId,{x,y})
    if(g.pinch){
      if(touches.size<2)return
      const now=pair(),before=g.pinch
      view.pan(now.x-before.x,now.y-before.y);view.zoom(now.distance/before.distance,now.x,now.y)
      g.pinch=now;handlers.draw();return
    }
    if(e.pointerId!==g.id)return
    if(!g.moved && Math.hypot(x-g.x,y-g.y)<3)return
    g.moved=true
    if(g.point){
      const mm=view.nearest(g.part,g.point,x+g.dx,y+g.dy)
      if(g.point.offsetMm!==mm)handlers.drag(g,mm)
    }else{
      if(g.pan)view.pan(x-g.prevX,y-g.prevY)
      else view.orbit(x-g.prevX,y-g.prevY)
      handlers.draw()
    }
    g.prevX=x;g.prevY=y
  })
  function release(e){
    touches.delete(e.pointerId)
    const g=gesture
    if(!g)return
    if(g.pinch){if(touches.size===0)gesture=null;return}
    if(g.id!==e.pointerId)return
    gesture=null
    if(g.point)handlers.endDrag(g,e.type==='pointerup')
    else if(!g.moved&&!g.pan&&g.hit?.surveyId&&e.type==='pointerup'&&!handlers.running())handlers.pick(g.hit.surveyId)
  }
  for(const name of ['pointerup','lostpointercapture','pointercancel'])panel.addEventListener(name,release)
  panel.addEventListener('click',e=>{
    const key=e.target.closest('#labels button')?.dataset
    if(!key||handlers.running())return
    if(key.gap)handlers.gap(key.gap,key.field)
    if(key.segment)handlers.pick(key.segment)
    if(key.point&&e.detail===0)handlers.pick(key.track,key.point)
  })
  return ()=>{
    const g=gesture
    if(!g)return
    gesture=null;touches.clear()
    if(g.point)handlers.endDrag(g,false)
    if(g.id!==undefined&&panel.hasPointerCapture(g.id))panel.releasePointerCapture(g.id)
  }
}
