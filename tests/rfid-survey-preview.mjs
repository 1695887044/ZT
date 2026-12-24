import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { chromium } = createRequire(import.meta.url)(process.env.RGV_PLAYWRIGHT || 'playwright')
const folder = resolve('output/读写卡方案')
const url = pathToFileURL(resolve(folder,'RFID巡线建图仿真.html')).href
const browser = await chromium.launch({ channel:'msedge', headless:true })
try {
  const page = await browser.newPage({viewport:{ width:1440,height:960 }})
  const errors=[], network=[]
  page.on('pageerror', e=>errors.push(e.message))
  page.on('request', r=>{ if (/^https?:|^wss?:/.test(r.url())) network.push(r.url()) })
  const button = name => page.getByRole('button',{ name,exact:true })
  const click = name => button(name).click()
  const text = selector => page.locator(selector).innerText()
  const route = id => page.locator('[data-route='+id+']')
  const saved = async () => {
    await click('查看地图草稿')
    const file = page.waitForEvent('download')
    await click('导出仿真记录')
    return JSON.parse(await readFile(await (await file).path(),'utf8'))
  }
  const screenshot=async name=>{await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(folder,name+'.png'),fullPage:true})}
  const cases=[
    ['rotation-left',['b','a'],'track-rotation-left'],
    ['rotation-right',['b','a'],'track-rotation-right'],
    ['trapezoid',['p1','p2','p3'],null],
    ['servo',['left','center','right'],'track-servo-three-way'],
  ]
  for(const [type,ids,catalogId] of cases){
    await page.goto(url)
    await page.evaluate(()=>{document.querySelector('#forward').click();document.querySelector('#pause').click()})
    assert.equal(await text('#cards'),'0')
    await click(type==='trapezoid'?'梯形切轨':type==='servo'?'伺服三向':'旋转切轨')
    if(type==='rotation-right')await click('B · 右分岔')
    await click(type==='rotation-right'?'右弯':'左弯')
    await route(ids[0]).click()
    assert.equal(await route(ids[0]).getAttribute('aria-pressed'),'true')
    if(type==='trapezoid')await screenshot('零读卡停车后预选分支')
    await page.locator('#speed').selectOption('3')
    await click('前进')
    if(type==='rotation-left'){
      await page.waitForFunction(()=>+document.querySelector('#cards').textContent>=2)
      await click('本车停车');const count=await text('#cards');await page.waitForTimeout(250)
      assert.equal(await text('#cards'),count);assert.ok(await button('前进').isDisabled())
      await click('解除模拟交管');assert.equal(await text('#cards'),count)
      await click('前进')
    }
    await click('结束支轨')
    if(type==='rotation-right')await page.locator('#method').selectOption('one')
    await click('添加轨道');await click('前进');await click(type==='rotation-right'?'继续采集直轨':'驶出弯轨')
    assert.ok(await button('左弯').isDisabled())
    await click('添加轨道');await click('前进');await click('结束直轨');await click('添加轨道')
    assert.equal(await route(ids[0]).getAttribute('aria-pressed'),'true')
    for(const [i,id] of ids.entries()){
      if(i){await click('回到入口补采分支');assert.ok(await route(ids[0]).isDisabled());await route(id).click()}
      assert.ok(await button('旋转切轨').isDisabled())
      assert.ok(await button('前进').isDisabled())
      if(i===0){
        await page.locator('#actual').selectOption(ids[1]);await click('标记模拟到位')
        assert.match(await text('#position'),/不一致/);assert.ok(await button('前进').isDisabled())
      }
      await page.locator('#source').selectOption(i%2===0?'manual':'plc')
      await page.locator('#actual').selectOption(id);await click('标记模拟到位')
      if(type==='rotation-left'&&i===0)await screenshot('巡线切轨选择')
      await click('前进');await click('驶出切轨')
      assert.ok(await route(id).isDisabled())
      await click('添加轨道');await click('前进');await click('完成这条出口')
      assert.equal(await text('#coverageCount'),(i+1)+' / '+ids.length+' 条出口完成')
      if(i===0){
        await click('生成地图')
        assert.equal(await page.locator('#tracks [data-branch='+id+']').count(),2)
        assert.equal(await page.locator('#tracks [data-evidence=pending]').count(),0)
        const draft=await saved()
        assert.equal(draft.complete,false)
        assert.equal(draft.topology.device.exits.filter(e=>e.status==='pending').length,ids.length-1)
        assert.equal(draft.topology.edges.length,5)
        if(type==='servo')await screenshot('伺服切轨一支已采')
      }
    }
    await click('生成地图')
    assert.ok(await button('回到入口补采分支').isHidden())
    const draft=await saved(),device=draft.topology.device,edges=draft.topology.edges
    assert.equal(draft.version,2);assert.equal(draft.simulated,true);assert.equal(draft.complete,true)
    assert.equal(device.id,'Q01');assert.equal(device.catalogId,catalogId)
    assert.equal(device.portMapping,type.startsWith('rotation')?'catalog-example':'unconfirmed')
    assert.equal(edges.length,3+2*ids.length)
    assert.equal(new Set(edges.map(e=>e.id)).size,edges.length)
    assert.equal(edges.filter(e=>e.stage===3&&e.from==='Q01/in').length,ids.length)
    assert.ok(device.exits.every(e=>e.status==='recorded'&&e.positionEvidence.id===e.id))
    assert.equal(new Set(device.exits.map(e=>e.exitUid)).size,ids.length)
    assert.equal(new Set(draft.segments.filter(s=>s.stage===3).map(s=>s.in)).size,1)
    assert.equal(draft.segments[1].out==='待核对',type==='rotation-right')
    assert.ok(draft.readings.every(r=>/^[0-9A-F]{8}$/.test(r.uid)&&r.uid.slice(2,4)==='00'))
    if(type==='servo')assert.deepEqual(device.exits.map(e=>e.positionEvidence.angleDeg),[-90,0,90])
    if(type==='servo')await screenshot('伺服三出口地图草稿')
    if(type==='trapezoid')await screenshot('梯形三位置地图草稿')
    if(type==='rotation-left')await screenshot('巡线建图完成')
  }
  for(const width of [320,390,720,1024,1440]){
    await page.setViewportSize({width,height:740})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'layout width '+width)
  }
  assert.deepEqual(errors,[]);assert.deepEqual(network,[])
  console.log('PASS 旋转 A/B、梯形三位置和伺服左中右全部出口，零读卡选位、到位不一致阻止前进、补采合并、草稿 JSON、交管、窄屏与零网络请求')
} finally {await browser.close()}

