import { Box3Helper, Box3 } from 'three'
import { MM } from '../components/track-models/railProfile.js'
import { PIN_DRIVE } from '../components/track-models/rgvPinRackVehicle.js'
import { localToWorld } from '../components/track-models/trackRegistry.js'

// 独立的反馈画面不会调用线路调度或按仿真时间推进车辆、切轨。
function bridgePose(runtime, car, progress) {
  const { pitch } = runtime.params
  const x = runtime.def.id === 'dual-transfer' ? pitch*progress : pitch*(progress-.5)
  const local = car.bridgePosition
  const p=localToWorld(runtime.instance,{x,y:0,z:local.z})
  return { ...p, heading:local.heading }
}
function setIndicator(obj,on,color) {
  if (!obj) return
  if (!obj.userData.motionIndicator) {
    if (!on) return
    obj.updateWorldMatrix(true,true)
    const box=new Box3().setFromObject(obj).applyMatrix4(obj.matrixWorld.clone().invert())
    const outline=new Box3Helper(box,color)
    obj.add(outline)
    obj.userData.motionIndicator=outline
  }
  obj.userData.motionIndicator.visible=on
}
export function applyFeedbackFrame({rows,cars,runtimes,dt,epoch,placeCustomCar,placeCar,manual}) {
  const byCar=new Map(cars.map(car=>[car.vehicleId ?? car.line?.vehicle?.id,car]))
  byCar.delete(undefined)
  for (const runtime of runtimes.values()) if (runtime.motionEpoch!==epoch) {
    runtime.motionEpoch=epoch; runtime.hasPosition=false; runtime.feedback=''
    runtime.setProgress?.(runtime.def.kind==='translation'?1:0)
    setIndicator(runtime.group,false)
    for (const group of runtime.markerGroups?.values()||[]) setIndicator(group,false)
  }
  for (const car of cars) if (car.motionEpoch!==epoch) {
    car.motionEpoch=epoch; car.veh.group.visible=false; car.location=null; car.feedback=''; car.bridgePosition=null
    car.lastBridgePose=null
    if (car.payload) car.payload.cargoRead=null
    car.veh.setCargoVisible?.(false); car.veh.setLampColor?.(car.tone)
    car.payload?.setCargoVisible?.(false); car.payload?.setBeltSpeed?.(0)
    car.payload?.setLiftProgress?.(0); car.payload?.setAxes?.({x:0,y:0,z:0})
  }
  const positionRows=new Map(), active=new Map(), grounded=new Set()
  for (const {target,f,value,status} of rows) {
    const runtime=runtimes.get(target.module||target.sensor)
    if (!runtime) continue
    if (f.key==='position' && runtime.setProgress) {
      runtime.feedback=status
      runtime.hasPosition=value!=null
      if (value!=null && value!==runtime.progress) runtime.setProgress(value)
      positionRows.set(target.module,value)
    }
    if (f.key==='onboard') active.set(target.module,value)
    if (f.key==='occupied' || f.key==='detected') {
      const obj=f.key==='occupied'?runtime.group:runtime.markerGroups?.get(target.id)
      setIndicator(obj,value===true,0xfb923c)
      if(f.key==='occupied') runtime.feedback=value==null?status:value?'占用':'空闲'
    }
  }
  for (const row of rows) {
    const {target,f,value,status,tag,estimate}=row
    const car=byCar.get(target.vehicle || target.payload)
    if (!car || (target.lineId && car.line?.id!==target.lineId)) continue
    if (f.key==='tag') {
      car.feedback=status
      if (value==null) continue
      grounded.add(car)
      const changed=tag.id!==car.location?.id
      if (changed) car.bridgePosition=null
      let delta=car.location ? value-car.s : 0
      if (!car.route.rack && Math.abs(delta)>car.route.length/2) delta-=Math.sign(delta)*car.route.length
      car.s=value
      car.location=tag
      car.veh.group.visible=true
      if (car.route.rack) {
        const {origin,heading}=car.route
        placeCar(car,origin.x+Math.sin(heading)*value,origin.z+Math.cos(heading)*value,heading,origin.y-PIN_DRIVE.railY)
        car.veh.setTravel(value)
      } else {
        placeCustomCar(car)
        if (estimate && car.radius && Math.abs(delta)<100) car.veh.spinWheels?.((car.direction ?? 1)*delta*MM/car.radius)
      }
    } else if (f.key==='fault') {
      car.veh.setLampColor?.(value===true?'#ef4444':value===false?car.tone:'#727982')
    } else if (target.payload && car.payload && car.payload.type===target.payloadId) {
      const p=car.payload
      if (f.key==='cargo') {
        p.cargoRead=value==null ? null : Number(value)
        if (value!=null) p.setCargoVisible?.(value)
      } else if (f.key==='belt') p.setBeltSpeed?.(value??0)
      else if (value==null) continue
      else if (f.key==='lift') p.setLiftProgress?.(value)
      else if (Number.isFinite(p.limits?.[f.key])) {
        const range=p.limits[f.key]
        p.setAxes({[f.key]:f.key==='y'?range*value:range*(2*value-1)})
      }
    }
  }
  for (const car of cars) {
    const module=car.location?.module
    if (!module) continue
    const runtime=runtimes.get(module)
    if (grounded.has(car) && active.get(module)===true && positionRows.get(module)!=null) {
      const { group }=runtime
      const position=group.worldToLocal(car.veh.group.position.clone())
      const z=position.z/MM
      const bound=runtime.def.id==='translation'?runtime.opening:runtime.params.length
      if (Math.abs(z)<=bound/2) {
        car.bridgePosition={z,heading:car.veh.group.rotation.y}
        const p=bridgePose(runtime,car,positionRows.get(module))
        placeCar(car,p.x,p.z,p.heading,p.y)
        car.feedback='随活动桥移动'
      }
    } else if (grounded.has(car) && car.bridgePosition) {
      // 最新 RFID 仍是桥上那张卡时，保持离桥前的确认姿态，等待下一张卡。
      const p=car.lastBridgePose
      if (p) placeCar(car,p.x,p.z,p.heading,p.y)
    }
    if (car.bridgePosition) {
      const p=car.veh.group.position
      car.lastBridgePose={x:p.x/MM,y:p.y/MM,z:p.z/MM,heading:car.veh.group.rotation.y}
    }
    if (car.veh.group.visible && (!car.payload?.def || !manual)) car.payload?.update?.(dt)
  }
}
