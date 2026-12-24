import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
// 仅装入 platform-browser 自建的隔离浏览器。模拟点表和只读推送，项目保存使用本机隔离后端。
function mockCollector() {
  const fetchLocal=window.fetch.bind(window)
  const car={key:'car01',protocolId:'sample',online:true,connected:true,connectedSince:Date.now()-5000}
  const points=['位置','原位','到位'].map(name=>({name}))
  window.fetch=(u,...rest)=>{
    const path=new URL(u,location.href).pathname
    const data={
      '/api/collection':{projectId:'legacy',run:'sample-run',name:'模拟源'},
      '/api/devices':[car],
      '/api/protocols':{profiles:[{id:'sample',templates:[{id:'tx',direction:'TX',fields:[{name:'当前RFID'}]}]}]},
      '/api/plc/config':{config:{enabled:true,sources:[{id:'line',name:'切轨',enabled:true,variables:points}]}}
    }[path]
    return data?Promise.resolve(Response.json(data)):fetchLocal(u,...rest)
  }
  window.WebSocket=class {
    constructor(url){
      if(new URL(url).searchParams.get('project')!=='legacy')throw Error('意外的订阅项目')
      window.feed=this
      setTimeout(()=>{
        this.push({type:'init',runId:'sample-run',projectId:'legacy',devices:[car],server:{wsTime:Date.now()}})
        this.timer=setInterval(()=>this.emit(),120)
      },20)
    }
    push(msg){this.onmessage?.({data:JSON.stringify(msg)})}
    emit(){
      if (window.pauseFeed) return
      const time=Date.now(), values=window.motionValues||[125,1,0]
      this.push({type:'device',device:{key:'plc:line',connected:true,plc:{variables:points.map((v,i)=>({...v,value:values[i],updatedAt:time,quality:window.bad?'Bad':'Good'}))}}})
      this.push({type:'frame',deviceKey:car.key,frame:{timestamp:time,templateId:'tx',direction:'TX',fields:[{name:'当前RFID',main:'RF-01'}]}})
    }
    send(){throw Error('只读订阅不允许写入')}
    close(){clearInterval(this.timer);this.onclose?.()}
  }
}
export async function checkMotion({ send, show, evaluate, click, shot, check, origin, viewport }) {
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+mockCollector.toString()+')()'})
  await send('Page.navigate',{url:origin+'/#/mapeditor'})
  const files = async () => {
    await show('!!document.querySelector("[data-show-files]")')
    if (!await evaluate('!!document.querySelector("[data-lines-example]")')) await click('[data-show-files]')
  }
  const simulation = async () => {
    await evaluate('location.hash="#/simulation"')
    await show('!!document.querySelector("[data-live-motion]")')
  }
  await files()
  await click('[data-lines-example]')
  await click('[data-show-tools]')
  await click('[data-edit-line]')
  await evaluate('(()=>{const input=document.querySelector("[data-line-delay]");input.value="0.5";input.dispatchEvent(new Event("input",{bubbles:true}))})()')
  await click('[data-save-line]')
  await simulation()
  await evaluate('window.el=s=>document.querySelector(s);window.change=(s,v)=>{const x=el(s);x.value=v;x.dispatchEvent(new Event(x.tagName==="SELECT"?"change":"input",{bubbles:true}))};window.btn=t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t).click()')
  const input=async(s,v)=>{await evaluate('change('+JSON.stringify(s)+','+JSON.stringify(v)+')');await wait(60)}
  const target=s=>input('[data-motion-target]',s)
  const drive=s=>input('.attribute-title select',s)
  const point=async(slot,d,v)=>{
    const sel='[data-slot='+slot+'] '
    await input(sel+'label:first-child select',d)
    await input(sel+'label:nth-child(2) select',v)
  }
  const panel=s=>show('el("[data-motion-panel]")?.innerText.includes('+JSON.stringify(s)+')')
  const liveState=state=>show('el("[data-live-status]")?.dataset.liveStatus==='+JSON.stringify(state))
  await click('[data-manual-motion]');await click('[data-suggest-car]')
  check('教学图车辆按卡数提示，切车不自动读卡',await evaluate('el("[data-test-target]").selectedIndex===1 && !el("[data-feedback]")'))
  await click('.tags button');await panel('读卡 RF-01')
  await click('[data-live-motion]');await liveState('unbound')
  check('无绑定不点亮直播，不沿用手动值',await evaluate('!el("[data-live-status].ok") && !el("[data-feedback]")'))
  await click('[data-manual-motion]')
  check('返回手动保留选车',await evaluate('el("[data-test-target]").value==="vehicle:RGV-02"'))
  await evaluate('btn("3D 预览")')
  await click('[data-open-motion]')
  await show('el("[data-motion-target]")?.options.length>20')
  await target('vehicle:RGV-02');await drive('rfid');await point('value',0,0)
  check('小车按 RFID 单点绑定',await evaluate('el(".motion-dialog").innerText.includes("只需绑定当前卡号") && document.querySelectorAll("[data-slot]").length===1'))
  await target('module:m19');await drive('axis');await point('value',1,0)
  await click('[data-motion-apply]');await show('el(".motion-dialog .error")?.innerText.includes("起点")')
  await input('.calibration label:first-child input',0);await input('.calibration label:last-child input',250)
  check('部件运行属性不再修改线路延时',await evaluate('!el("[data-motion-delay]")'))
  await shot('bindings')
  await target('module:m17');await drive('switch');await point('home',1,1);await point('end',1,2)
  await viewport(390);await wait(300)
  check('窄屏开关量配置可用',await evaluate('el(".motion-dialog").scrollWidth<=el(".motion-dialog").clientWidth+1'))
  await shot('switch');await viewport(1536);await click('[data-motion-apply]')
  await show('!el(".motion-dialog")');await evaluate('window.pauseFeed=true');await click('[data-live-motion]')
  await liveState('waiting');await evaluate('window.pauseFeed=false');await liveState('valid')
  check('收到有效反馈后独立标注采样时间及画面延时',await evaluate('!!el("[data-live-status].ok") && el("[data-live-time]").innerText.includes(":") && el("[data-display-delay]").innerText.includes("0.5")'))
  await panel('读卡 RF-01');await panel('反馈 50%');await panel('起点到位')
  check('只读直播同时接收 PLC 和车报文',await evaluate('!el("[data-play-delay]") && el("[data-live-delay]").textContent.includes("0.5") && !!el(".demo-canvas canvas")'))
  await wait(1100);await shot('live')
  await evaluate('window.motionValues=[250,0,1]');await panel('终点到位');await panel('反馈 100%')
  await evaluate('window.motionValues=[250,1,1]');await panel('互斥信号冲突')
  await evaluate('window.bad=true');await panel('读数无效');await liveState('partial')
  await evaluate('window.pauseFeed=true');await liveState('invalid')
  check('断流后取消绿色标识并保留有效反馈时间',await evaluate('!el("[data-live-status].ok") && el("[data-live-time]").innerText.includes(":")'))
  await evaluate('window.pauseFeed=false;window.bad=false;window.motionValues=[125,1,0]');await panel('反馈 50%');await liveState('valid')
  check('端位冲突与坏质量均能恢复',true)
  await click('[data-manual-motion]')
  await input('[data-test-target]','vehicle:RGV-02');await click('.tags button');await panel('读卡 RF-01')
  await input('[data-test-target]','module:m19');await input('[data-manual=position] input',65);await panel('手动 65%')
  await shot('manual');check('手动读卡与横移',true)
  await evaluate('btn("试运行当前拼装")');await show('el("[data-running-lines]")?.dataset.runningLines==="2"')
  await evaluate('btn("3D 预览")');await show('!el("[data-motion-panel]")')
  await evaluate('btn("存为方案")');await show('!!el("dialog select")');await input('dialog select','')
  await input('dialog label:nth-child(2) input','数据测试');await input('dialog label:nth-child(3) input','运行绑定')
  await evaluate('el("dialog form").requestSubmit()');await show('el(".design-bar strong")?.innerText==="运行绑定"')
  const get=url=>fetch(origin+'/api/twin/'+url).then(r=>r.json())
  const project=(await get('projects')).find(p=>p.name==='数据测试')
  const saved=(await get('designs/'+project.designs[0].id)).document
  check('方案回读保留三项独立绑定和延时',saved.map.lines[0].liveDelay===.5 && Object.keys(saved.motion.bindings).length===3)
  await click('[data-live-motion]');await panel('本项目未在采集')
  check('未采集的另一个项目不会使用同名数据',await evaluate('!el("[data-feedback]")'))
  await shot('inactive')
  await evaluate('btn("返回地图")')
  await show('!!el("[data-show-tools]")?.offsetWidth')
  if (!await evaluate('el("[data-show-tools]").getAttribute("aria-pressed")==="true"')) await click('[data-show-tools]')
  await click('[data-edit-line]')
  await input('[data-line-delay]',1.2)
  await click('[data-save-line]')
  await show('!!el(".design-bar .dirty")')
  await evaluate('btn("保存方案")')
  await show('!!el(".design-bar .saved")')
  const changed=(await get('designs/'+project.designs[0].id)).document
  saved.map.lines[0].liveDelay=1.2
  assert.deepEqual(changed,saved)
  check('只改延时再保存，三项运行绑定和其余方案内容完整保留',true)
  await files();await click('[data-motion-example]');await simulation();await click('[data-manual-motion]')
  await show('document.querySelectorAll(".tags button").length===7')
  // 仅最后的手动读卡使用测试时钟，给软件 WebGL 留出渲染中间位置的时间。
  // 前面的只读采集、停推过期与断线检查始终使用真实时钟。
  const setTime=ms=>evaluate('Date.now=()=>window.sampleStart+'+ms+';true')
  await evaluate('window.actualClock=Date.now;window.sampleStart=Date.now()')
  try {
    await setTime(0);await evaluate('btn("018")')
    await setTime(1400);await evaluate('btn("006")')
    await setTime(2700);await panel('018 → 006');await shot('rfid')
    await setTime(3500);await panel('读卡 006')
    await setTime(4000);await evaluate('btn("018")')
    await setTime(5000);await panel('006 → 018')
    await setTime(6100);await panel('读卡 018')
    check('定位示例按指定采样间隔沿轨插值并反向',true)
  } finally { await evaluate('Date.now=window.actualClock;delete window.actualClock;delete window.sampleStart') }
}
