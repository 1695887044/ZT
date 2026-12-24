// 设计器和导出插件共用。每个运动副在 STEP 原始毫米坐标里定义，层级按装配零位建立。
export function makePayload(doc,free=false) {
  if (free !== (doc.host==='free')) throw Error('设备安装类型不匹配')
  const { parts, joints, installation: mount } = doc
  const keys = joints.map(j => j.id)
  function bound(j,v) { return Math.max(j.lo,Math.min(j.hi,v)) }
  function cycle(j, i, t) {
    const phase = ((t / 6 - i * .105) % 1 + 1) % 1
    return j.lo + (j.hi - j.lo) * (.5 - .5 * Math.cos(phase * Math.PI * 2))
  }
  return {
    apiVersion: 1, id: doc.id, name: doc.name, anchor: 'payloadMount', cycle,
    getDataSchema() {
      const list = joints.map(j=>({key:j.id, label:j.name, type:'number', unit:j.kind==='slide'?'mm':'°'}))
      if(list.length) list.push({key:'cycleDemo',label:'循环演示（仅手动）',type:'boolean',optional:true})
      return list
    },
    create({THREE:T,mm,plate}) {
      if(!free && (plate?.anchor!=='payloadMount' || plate.modelId!==doc.host || plate.plateId!=='deck' || plate.faceId!=='top' || plate.widthMm!==mount.width || plate.lengthMm!==mount.length)) throw Error('仅供已选顶装背板 '+mount.width+' × '+mount.length+' mm 仿真')
      const group = new T.Group(), root=new T.Group()
      group.name=doc.id
      group.scale.setScalar(mm)
      group.add(root)
      function floats(s, Type) {
        const raw=atob(s), bytes=new Uint8Array(raw.length)
        for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i)
        return new Type(bytes.buffer)
      }
      const meshes=parts.map((p,i)=>{
        const geo=new T.BufferGeometry()
        geo.setAttribute('position',new T.BufferAttribute(floats(p.vertices,Float32Array),3))
        geo.setIndex(new T.BufferAttribute(floats(p.faces,Uint32Array),1))
        if(p.normals) geo.setAttribute('normal',new T.BufferAttribute(floats(p.normals,Float32Array),3))
        else geo.computeVertexNormals()
        geo.computeBoundingBox()
        const mat=new T.MeshStandardMaterial({color:new T.Color(...p.color),metalness:.21,roughness:.46,side:T.DoubleSide})
        const m=new T.Mesh(geo,mat)
        // 网格仍使用导入坐标，独立保存绕原包围盒中心的装配角，便于修改自建件尺寸。
        if (p.rotation) {
          m.rotation.set(...p.rotation.map(a=>a*Math.PI/180))
          const center=geo.boundingBox.getCenter(new T.Vector3())
          m.position.copy(center).sub(center.clone().applyQuaternion(m.quaternion))
        }
        m.updateMatrix()
        m.name=p.name
        m.userData.partIndex=i
        return m
      })
      const groups=Object.create(null)
      groups.fixed=root
      for(const j of joints){const g=new T.Group(); g.name=j.id; groups[j.id]=g}
      for(const j of joints) groups[j.parent].add(groups[j.id])
      meshes.forEach((m,i)=>groups[parts[i].joint].add(m))
      // 自动贴底只用装配初始姿态，移动后不重新居中。
      const up=new T.Vector3().fromArray(mount.up), yAxis=new T.Vector3(0,1,0)
      root.quaternion.setFromUnitVectors(up,yAxis)
      root.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(yAxis,mount.yaw*Math.PI/180))
      const bounds=new T.Box3(), v=new T.Vector3()
      for(const m of meshes) {
        const a=m.geometry.attributes.position
        const matrix=new T.Matrix4().makeRotationFromQuaternion(root.quaternion).multiply(m.matrix)
        for(let i=0;i<a.count;i++) bounds.expandByPoint(v.fromBufferAttribute(a,i).applyMatrix4(matrix))
      }
      const mid=bounds.getCenter(new T.Vector3())
      // 旧方案初次加载沿用自动贴底。第一次拖动后冻结装配基准，避免其它零件跟着跳动。
      const origin=mount.origin ? new T.Vector3(...mount.origin) : mid.setY(bounds.min.y).applyQuaternion(root.quaternion.clone().invert())
      root.position.fromArray(mount.offset).sub(origin.clone().applyQuaternion(root.quaternion))
      let elapsed=0, auto=false, target=null, values=joints.map(()=>0)
      function pose(input) {
        joints.forEach((j,i)=>{
          const g=groups[j.id], val=bound(j, input[i]), axis=new T.Vector3(...j.axis).normalize()
          values[i]=val
          if(j.kind==='slide') g.position.copy(axis).multiplyScalar(val)
          else {
            g.quaternion.setFromAxisAngle(axis,val*Math.PI/180)
            const p=new T.Vector3(...j.pivot)
            g.position.copy(p).sub(p.clone().applyQuaternion(g.quaternion))
          }
        })
      }
      return {
        group,root,groups,meshes,pose,bounds,origin,
        jointValues:()=>Object.fromEntries(keys.map((key,i)=>[key,values[i]])),
        onData({source,ready,data}) {
          auto=!!ready && source==='manual' && data?.cycleDemo===true
          target=ready && keys.every(k=>Number.isFinite(data?.[k])) ? joints.map(j=>bound(j,data[j.id])) : null
        },
        isMoving(){return !!target && (auto || values.some((x,i)=>x!==target[i]))},
        update(dt) {
          if(!target || !(dt>0) || !Number.isFinite(dt)) return
          if(auto) elapsed+=dt
          const k=1-Math.exp(-10*dt)
          pose(joints.map((j,i)=>{
            const end=auto ? cycle(j,i,elapsed) : target[i]
            return Math.abs(end-values[i])<.0001 ? end : values[i]+(end-values[i])*k
          }))
        },
        dispose(){for(const m of meshes){m.geometry.dispose();m.material.dispose()} group.clear()}
      }
    }
  }
}

