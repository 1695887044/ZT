// node tests/platform-browser.mjs <dist> --webvisu
// 从地图编辑的下载文件读取实际 JS 和 XML，离线加载，按 XML 中的回调驱动画面。
import { join } from 'node:path'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { customDesign } from './custom-webvisu-fixture.mjs'
import { createWebVisuExport } from '../src/codesys/exportModel.js'
import { controlName } from '../src/codesys/package.js'
import { MM } from '../src/components/track-models/railProfile.js'

function unpack(buffer) {
  const files = new Map()
  for (let at=0; buffer.readUInt32LE(at)===0x04034b50;) {
    if (buffer.readUInt16LE(at+8)) throw Error('只支持未压缩的导出包')
    const size=buffer.readUInt32LE(at+18), n=buffer.readUInt16LE(at+26)
    const name=buffer.toString('utf8',at+30,at+30+n)
    at+=30+n+buffer.readUInt16LE(at+28)
    files.set(name.split('/').at(-1),buffer.toString('utf8',at,at+size))
    at+=size
  }
  return files
}

export async function checkWebVisu({send,show,evaluate,click,shot,check,origin,home,until}) {
  const {document:doc,file}=customDesign()
  const expected=createWebVisuExport({document:doc})
  doc.motion.properties.instances=doc.motion.properties.instances.filter(i=>i.id!=='vehicle:RGV-01')
  const body={name:'离线导出',designs:[{name:'双线验收',document:doc}]}
  const response=await fetch(origin+'/api/twin/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  check('隔离项目创建成功',response.ok)
  const path=join(home,'转运车.properties.json')
  await writeFile(path,JSON.stringify(file))
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:home})
  const visit=hash=>send('Page.navigate',{url:origin+'/#/'+hash})
  const visible=s=>show('!!document.querySelector('+JSON.stringify(s)+')')
  const open=async()=>{
    await visit('projects')
    await click('.design-row .btn-row button:first-child')
    await visible('[data-export-menu]')
  }
  await open()
  await click('[data-page=vehicles]')
  await click('[data-car="RGV-01"] [data-properties]')
  const dialog='.prop-dialog[open] '
  await click(dialog+'summary')
  const {root}=await send('DOM.getDocument')
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:dialog+'input[type=file]:not([data-geometry])'})
  await send('DOM.setFileInputFiles',{nodeId,files:[path]})
  await visible(dialog+'.geometry')
  await shot('model-import')
  await click(dialog+'[data-apply-properties]')
  await show('document.querySelector("[data-car=RGV-01] [data-properties]").innerText.includes("青色转运车")')
  await click('[data-page=mapeditor]')
  await show('!!document.querySelector(".design-bar .dirty")')
  await evaluate('[...document.querySelectorAll(".design-bar button")].find(b=>b.innerText==="保存方案").click()')
  await visible('.design-bar .saved')
  await send('Page.reload',{ignoreCache:true})
  await visible('.nav-btn[data-page=projects]')
  await open()
  await click('[data-export-menu]')
  await click('[data-export-webvisu]')
  async function download(text) {
    const name=await until(async()=>(await readdir(home)).find(s=>s.includes(text)&&s.endsWith('_WebVisu.zip')),'下载 '+text)
    return unpack(await readFile(join(home,name)))
  }
  const files=await download('双线验收')
  const model=JSON.parse(files.get('场景快照.json'))
  check('导入型号、保存和重开后保留车、轨道、背负装配及全部变量',
    model.scene.visuals.length===3 && model.scene.payloads.defs.length===1 &&
    JSON.stringify(model.variables.map(v=>v.id))===JSON.stringify(expected.variables.map(v=>v.id)))
  check('车和机械手信息牌沿用实例属性', ['custom_batch','custom_barcode'].every(key=>model.scene.boardReferences.some(b=>b.variableId.endsWith('/'+key))))
  await visit('demo?scene=single')
  await click('[data-export-gear]')
  const gear=await download('齿轮线')
  check('齿轮线独立入口打包 11 车与 10 工位',JSON.parse(gear.get('场景快照.json')).scene.boards.length===23)
  await send('Page.navigate',{url:'about:blank'})
  await show('location.href==="about:blank"')
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
  for(const [title,entries] of [['custom',files],['gear',gear]]) {
    const data=JSON.parse(entries.get('场景快照.json'))
    const native=entries.get('RGV_WebVisu.export')
    const bindings=[...native.matchAll(/Name="Value" Type="string">(GVL_Rgv\w+\.\w+)<\/Single>/g)].map(m=>m[1])
    check(title+' 原生页面与 CSV 的每一项变量路径相同',
      native.includes('>'+controlName(data)+'_RgvPlatform</Single>') && bindings.length===data.variables.length &&
      bindings.every((path,i)=>path.endsWith('.'+data.variables[i].variableName) && entries.get('变量表.csv').includes('"'+path+'"')))
    const callbacks=[...entries.get('ElementDescription.html5control.xml').matchAll(/HierarchicalPropertiesDataEntryVariable" Type="string">([^<]+)</g)].map(m=>m[1])
    check(title+' XML 与变量表逐项匹配',callbacks.length===data.variables.length && callbacks.every((cb,i)=>cb===data.variables[i].callback))
    for(const name of ['ViewerRuntime.js','ElementWrapper.js']) {
      await evaluate('(()=>{const s=document.createElement("script");s.textContent='+JSON.stringify(entries.get(name))+';document.head.appendChild(s)})()')
    }
    await evaluate('window.viewer=new '+controlName(data)+'ElementWrapper(1440,880);true')
    const set=async changes=>{
      const updates=data.variables.map((v,i)=>[callbacks[i],changes[v.id] ?? changes[v.id.split('/').at(-1)] ?? (v.iecType==='STRING'?'':0)])
      await evaluate('for(const [cb,value] of '+JSON.stringify(updates)+') viewer[cb](value)')
    }
    const inspect=()=>evaluate('viewer.runtime.inspect()')
    const choose=(key,value)=>evaluate('(()=>{const el=document.querySelector("[data-rgv-'+key+']");el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("change"))})()')
    const carKey='vehicle:RGV-01'
    const routeInput=data.variables.find(v=>v.id===carKey+'/routePositionMm')
    const move=value=>evaluate('viewer['+JSON.stringify(routeInput.callback)+']('+JSON.stringify(value)+')')
    await choose('focus',carKey)
    check(title+' 未提供车位时等待，不把原点当作车辆', (await inspect()).view.waiting)
    await click('[data-rgv-fit]')
    await set({routePositionMm:0,currentRfid:0xAABB0012,custom_batch:1234,custom_barcode:'BOX-785',custom_joint_axis1:39,axis1:12,axis2:21})
    await show('viewer.runtime.inspect().visibleSigns>=2')
    // 设备设计器的背负关节逐帧趋近目标，等实际姿态到位后再验收。
    if (title==='custom') await show('viewer.runtime.inspect().vehicles[0].payloadJoints?.axis2===21')
    const first=await inspect()
    check(title+' 离线渲染全部车辆和十六进制卡号',first.vehicles.every(v=>v.visible && v.tag==='AABB0012'))
    if(title==='custom') {
      await show('document.body.innerText.includes("BOX-785")&&document.body.innerText.includes("1234")')
      check('自定义网格运动与背负设备关节分别受控',first.visuals['vehicle:RGV-01'].joints.axis1===39 && first.vehicles[0].payloadJoints?.axis2===21)
      await set({routePositionMm:0,currentRfid:1,custom_joint_axis1:160,custom_batch:9999,custom_barcode:'BOX-900'})
      await show('document.body.innerText.includes("BOX-900")&&document.body.innerText.includes("9999")')
      const second=await inspect()
      check('零里程优先于读卡，挡块限位',second.vehicles[0].routePositionMm===0 && second.visuals['vehicle:RGV-01'].joints.axis1===60)
      await set({routePositionMm:1200,currentRfid:2,custom_batch:2304,custom_barcode:'BOX-206'})
      check('位置回调带动车辆沿轨道移动',(await inspect()).vehicles[0].routePositionMm===1200)
      const stop = {'vehicle:RGV-01/routePositionMm':6300,'vehicle:RGV-02/routePositionMm':1200}
      await set(stop)
      const entry=await inspect()
      await set({...stop,'module:L01-TR/animationProgress':0.5})
      const mid=await inspect()
      check('普通地图保持停车里程时随轨横移 250 mm，另一条线不受影响',
        Math.abs(mid.vehicles[0].position[2]/MM-250)<0.01 &&
        JSON.stringify(entry.vehicles[1].position)===JSON.stringify(mid.vehicles[1].position))
      await set({...stop,'module:L01-TR/animationProgress':1})
      const exit=await inspect()
      await set({'vehicle:RGV-01/routePositionMm':6950})
      const clear=await inspect()
      check('横移到位后车辆继续驶离，空轨复位不带回车辆',
        Math.abs(exit.vehicles[0].position[2]/MM-500)<0.01 &&
        Math.abs(clear.vehicles[0].position[2]/MM-500)<0.01 &&
        Math.abs((exit.vehicles[0].position[0]-clear.vehicles[0].position[0])/MM-650)<0.01)
    } else {
      const overview=first.view
      check('全景默认简化销排和车体，列出全部车辆和工位',
        overview.simplified===15 && await evaluate('document.querySelector("[data-rgv-focus]").options.length===22'))
      const changes=Object.fromEntries(first.vehicles.map((v,i)=>['vehicle:'+v.id+'/routePositionMm',i?i*1200:7475]))
      await set(changes)
      const start=(await inspect()).vehicles[0].position
      await choose('focus',carKey)
      await show('viewer.runtime.inspect().view.simplified<15')
      const near=await inspect()
      check('跟车放大并恢复近景细节',near.view.distance<overview.distance && near.view.key===carKey)
      await set({...changes,'module:m4/animationProgress':0.85})
      await evaluate('new Promise(done=>setTimeout(done,100))')
      await set({...changes,'module:m4/animationProgress':1})
      check('切轨从 85% 到位与放行同批上报时，端点不滞后',(await inspect()).moduleProgress.m4===1)
      check('切轨带动停在交接点的车辆',Math.abs((await inspect()).vehicles[0].position[2]-start[2])>1)
      await show('Math.abs(viewer.runtime.inspect().view.target[2]-viewer.runtime.inspect().vehicles[0].position[2])<0.00001')
      check('相机随横移更新，保留缩放距离',Math.abs((await inspect()).view.distance-near.view.distance)<0.001)
      await move(7800)
      await show('Math.abs(viewer.runtime.inspect().view.target[0]-viewer.runtime.inspect().vehicles[0].position[0])<0.00001')
      await shot('follow')
      await move(null)
      await show('viewer.runtime.inspect().view.waiting')
      await move(8000)
      await show('!viewer.runtime.inspect().view.waiting')
      check('恢复反馈后自动继续跟车',(await inspect()).view.key===carKey)
      await choose('focus','work:5')
      const fixed=(await inspect()).view
      await move(8600)
      await shot('station')
      const current=(await inspect()).view
      check('聚焦 06 工位保持固定，车辆继续行驶',fixed.key==='work:5' && Math.abs(fixed.target[0]/MM-4010)<0.01 &&
        JSON.stringify(fixed.target)===JSON.stringify(current.target) && current.distance<overview.distance)
      await click('[data-rgv-smooth]')
      await move(8645)
      check('关闭平滑直接显示原值',!(await inspect()).view.smooth && (await inspect()).vehicles[0].routePositionMm===8645)
      await click('[data-rgv-fit]')
      await show('viewer.runtime.inspect().view.simplified===15')
      await choose('quality','full')
      await show('viewer.runtime.inspect().view.simplified===0')
      const full=(await inspect()).view
      check('恢复全景且精细档恢复所有模型',!full.key && full.triangles>overview.triangles && full.calls>overview.calls)
      await choose('quality','eco')
      const eco=await inspect()
      check('省电档降低画布宽高',eco.canvas[0]===1080 && eco.canvas[1]===660)
      await choose('quality','auto')
      await show('viewer.runtime.inspect().view.simplified===15')
    }
    await shot('offline-'+title)
    await evaluate('viewer.dispose()')
    check(title+' 释放画布与工具栏',await evaluate('!document.querySelector("canvas,[data-rgv-focus]")'))
  }
}
