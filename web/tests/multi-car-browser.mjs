// NODE_PATH 指向 Playwright 所在目录。只用模拟 API 和只读本地反馈。
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { multiCarExample } from './multi-car-fixture.mjs'
import { readFile as readDesign } from '../src/twin/designDocument.js'
const { chromium }=createRequire(import.meta.url)('playwright')
const out=resolve(process.env.CAR_EVIDENCE || '.build-tmp/multi-cars/evidence')
await mkdir(out,{recursive:true})
const build=process.env.CAR_BUILD || '.build-tmp/multi-cars/dist'
const server=process.env.CAR_URL ? null : await preview({ configFile:false,build:{outDir:build},preview:{host:'127.0.0.1',port:4246} })
const origin=process.env.CAR_URL || server.resolvedUrls.local[0]
const browser=await chromium.launch({ channel:'msedge',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] })
const page=await browser.newPage({ viewport:{width:1730,height:1020},acceptDownloads:true })
page.setDefaultTimeout(16000)
const errors=[],checks=[],writes=[],report={origin,checks,errors,writes}
const check=(ok,what)=>{assert.ok(ok,what);checks.push(what);console.log(what)}
const q=selector=>page.locator(selector)
const button=name=>page.getByRole('button',{name,exact:true})
const shot=name=>page.screenshot({path:resolve(out,name+'.png')})
const ids=['RGV-01','RGV-03','RGV-02','RGV-04']
const cards=['2C00010D','0002','2C00010D','0004']
const devices=ids.map((id,i)=>({key:'D'+i,name:id,protocolId:'SIM',online:true,connected:true,connectedSince:1}))
const {map}=multiCarExample()
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('dialog',d=>d.accept())
await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname
  if(req.method()!=='GET')writes.push(path)
  const data={ '/api/payload-plugins':[], '/api/status':{version:'offline',tcp:{listening:false},uptimeSeconds:5},
    '/api/collection':{projectId:'legacy',run:'local-sim'},'/api/devices':devices, '/api/plc/config':{config:{enabled:true,sources:[]}},
    '/api/devices/bindings':[],'/api/connections':[], '/api/assistant/state':{sessions:[],maxSessions:4},'/api/twin/projects':[],
    '/api/protocols':{profiles:[{id:'SIM',templates:[{id:'tx',direction:'TX',fields:[{name:'当前RFID'}]}]}]} }
  await route.fulfill({json:data[path]??{}})
})
await page.addInitScript(({devices,cards})=>{
  window.simCards=cards
  window.WebSocket=class {
    constructor(){
      setTimeout(()=>{
        this.push({type:'init',projectId:'legacy',runId:'local-sim',server:{wsTime:Date.now()},devices})
        this.timer=setInterval(()=>devices.forEach((device,i)=>{
          const frame={templateId:'tx',timestamp:Date.now(),fields:[{name:'当前RFID',main:window.simCards[i]}]}
          this.push({type:'frame',deviceKey:device.key,frame})
        }),150)
      },30)
    }
    push(m){this.onmessage?.({data:JSON.stringify(m)})}
    close(){clearInterval(this.timer)}
    send(){throw Error('模拟连接禁止写入')}
  }
},{devices,cards})
async function exported(){
  const download=page.waitForEvent('download')
  await button('导出草稿').click()
  const text=await readFile(await (await download).path(),'utf8')
  return readDesign(text.trim(),'rgv-design','multi.design.json').document
}
const feedback=()=>q('[data-feedback]').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[JSON.parse(n.dataset.feedback)[0].slice(8),n.dataset.value])))
const active=()=>page.waitForFunction(()=>document.querySelectorAll('[data-feedback][data-value]').length===4)
try {
  await page.goto(origin+'#/mapeditor')
  await button('导入 / 导出').click()
  await page.getByLabel('地图 JSON').fill(JSON.stringify(map))
  await button('导入').click()
  await q('[data-line-select] option[value=L01]').waitFor({state:'attached'})
  await q('[data-edit-line]').click()
  await q('[data-add-vehicle]').click()
  const newId=q('.lines [data-vehicle-id]').last()
  await newId.fill('RGV-02')
  check(await q('[data-save-line]').isDisabled(),'拒绝另一线路已使用的车辆编号')
  await newId.fill('CAR-50')
  await q('[data-save-line]').click()
  await q('.car-list').filter({hasText:'CAR-50'}).waitFor()
  await button('撤销').click()
  check(!(await q('.car-list').innerText()).includes('CAR-50'),'新增与撤销后恢复原车队')
  await button('3D 预览').click()
  await q('.line-summary [data-vehicle-id]').first().waitFor()
  check(await q('.line-summary [data-vehicle-id]').count()===4,'3D 预览列出两线四车')
  await button('试运行当前拼装').click()
  await q('[data-running-lines="2"][data-running-cars="4"]').waitFor()
  await page.getByLabel('RGV-01 载荷').selectOption('pallet')
  await page.getByLabel('RGV-03 载荷').selectOption('three_axis')
  await page.waitForTimeout(900)
  await shot('run')
  await button('编辑地图').click()
  await q('[data-open-motion]').click()
  const target=q('[data-motion-target]'),field=q('[data-motion-field=tag]')
  async function bind(i,deviceIndex){
    await target.selectOption('vehicle:'+ids[i])
    await field.locator('.attribute-title select').selectOption('rfid')
    const select=field.locator('.point select')
    await select.nth(0).selectOption(String(deviceIndex))
    await select.nth(1).selectOption('0')
  }
  await bind(0,0);await bind(1,0)
  await q('[data-motion-apply]').click()
  await q('.motion-dialog [role=alert]').filter({hasText:'来源重复'}).waitFor()
  check(true,'阻止一份读卡反馈重复绑定两辆车')
  await bind(1,1);await bind(2,2);await bind(3,3)
  await shot('binding')
  await q('[data-motion-apply]').click()
  await q('.motion-dialog').waitFor({state:'hidden'})
  const saved=await exported()
  check(Object.keys(saved.motion.bindings).length===4 && saved.payloads.selected[ids[0]]==='pallet' && saved.payloads.selected[ids[1]]==='three_axis','方案导出回读保留四份定位绑定和两种独立负载')
  await q('[data-live-motion]').click()
  await active()
  const live=await feedback()
  report.live=live
  check(live[ids[0]]==='2500' && live[ids[2]]==='1700' && new Set(Object.values(live)).size===4,'模拟四台设备直播，同号卡分别落在 2500 和 1700 mm')
  const labels=await q('[data-card-position]').allTextContents()
  check(labels.some(s=>s.includes('L01-U1')&&s.includes('2500 mm')) && labels.some(s=>s.includes('L02-U1')&&s.includes('1700 mm')),'读卡面板展示实际轨段及本线里程')
  await shot('live')
  await page.evaluate(()=>window.simCards[1]='0004')
  await q('[data-feedback]').filter({hasText:'未知卡 0004'}).waitFor()
  check((await feedback())[ids[3]]===live[ids[3]],'本线未知卡不串到另一条线，其他车辆继续定位')
  await page.evaluate(()=>window.simCards[1]='2C00010D')
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-feedback]')].filter(n=>n.textContent.includes('位置冲突')).length===2)
  check((await feedback())[ids[2]]==='1700','同线冲突提示不影响另一条线的同号卡')
  await page.evaluate(()=>window.simCards[1]='0002')
  await active()
  await q('[data-manual-motion]').click()
  for(const [i,id] of ids.entries()){
    await q('[data-test-target]').selectOption('vehicle:'+id)
    const tags=q('[data-manual=tag] button')
    assert.deepEqual((await tags.allTextContents()).map(s=>s.trim()).sort(),[cards[0],i<2?'0002':'0004'].sort())
    await tags.filter({hasText:cards[i]}).click()
  }
  await active()
  assert.deepEqual(await feedback(),live)
  check(true,'四车手动调试只提供本线卡点，结果与模拟直播一致')
  await shot('manual')
  await button('编辑地图').click()
  await q('[data-edit-line]').click()
  await q('.lines [data-remove-vehicle]').last().click()
  await q('[data-save-line]').click()
  const without=await exported()
  check(!JSON.stringify(without).includes(ids[1]) && Object.keys(without.motion.bindings).length===3,'移除第二辆车时清理其负载、信息牌和绑定')
  await button('撤销').click()
  assert.deepEqual(await exported(),saved)
  check(true,'撤销移除后整份方案完全还原')
  const cached=await page.evaluate(()=>localStorage.getItem('rgv.payloads.v1.map'))
  await page.reload()
  const blank=await exported()
  check(blank.map.lines.length===1 && blank.payloads.mounts.every(row=>row.vehicleId==='RGV-01') &&
    JSON.parse(cached).mounts.length===4 && cached===await page.evaluate(()=>localStorage.getItem('rgv.payloads.v1.map')),
    '刷新后空白图可导出，未带入其余三车的装配，原有浏览器存档不变')
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
} catch(e) {
  await shot('failure')
  console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-990)))
  throw e
} finally {
  await writeFile(resolve(out,'browser.json'),JSON.stringify(report,null,2))
  await browser.close()
  await server?.close()
}
