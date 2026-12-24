import { createDefaultMap, serializeMap, parseMap, buildPortIndex } from '../src/components/track-models/trackRegistry.js'
import { partChoices } from '../src/parts-library/partChoices.js'

export async function checkSymbols({page, el, click, button, check, shot}) {
  const target=el('[data-port-key="m14:out"]')
  const entry=el('[data-placement-entry]')
  const json=el('[aria-label="地图 JSON"]')
  const current=(scope,key)=>el('[data-'+scope+'="'+key+'"]').getAttribute('aria-pressed').then(x=>x==='true')
  const choose=id=>click('[data-library-id="'+id+'"]')
  const tab=()=>page.keyboard.press('Tab')
  const line=(id,x,z,length)=>({id,moduleId:'straight',name:'工字直轨',params:{length},x,y:0,z,rot:Math.PI/2,station:null})
  const sample=serializeMap([line('m13',0,1500,4800),line('m14',-1100,0,1800)])
  const angle=el('[data-editor-properties] input[step="90"]')
  const preview=()=>el('[data-preview-port]').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.previewPort,[+n.getAttribute('cx'),+n.getAttribute('cy')]])))
  const center=async node=>node.evaluate(n=>{const r=n.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  async function documentPanel(data) {
    await click('[data-show-files]');await button('导入 / 导出')
    if(data){await json.fill(JSON.stringify(data));await button('导入');await button('读取当前')}
    const doc=JSON.parse(await json.inputValue())
    await button('导入 / 导出');await click('[data-show-tools]')
    if(data)await click('.me-fit-btn')
    return doc
  }
  await page.setViewportSize({width:1366,height:768})
  await documentPanel(sample)
  for(const [id,ports] of [['curve',['entry','exit']],['rotation',['common','a','b']]]) {
    check(await el('[data-library-id="'+id+'"]').count()===1 && await el('[data-library-id^="'+id+'-"]').count()===0,id+' 轨道库只有一个入口')
    await choose(id)
    check(await el('[data-variant-key]').count()===2 && await entry.locator('option').count()===ports.length+1,id+' 左右变量和接入口分别选择')
    for (const port of ports) {
      const name=id+' / '+port
      await click('[data-variant-key="A"]');await entry.selectOption(port);await el('.me-svg').focus();await target.hover()
      const a=await preview()
      const label=await el('[data-variant-entry]').innerText()
      check(!(port in a)&&Object.keys(a).length===ports.length-1,name+' 从指定口预览 A')
      await tab()
      const b=await preview()
      check(await current('variant-key','B') && await entry.inputValue()===port && await el('[data-variant-entry]').innerText()===label && !(port in b),name+' Tab 后接入口不变')
      check(Object.keys(a).some(p=>distance(a[p],b[p])>10) && !await el('[data-module-id="m15"]').count(),name+' 实际镜像且仅预览')
      if(port==='common') await shot('preview-right')
      await tab();check(JSON.stringify(await preview())===JSON.stringify(a),name+' 再按 Tab 复原')
      await tab()
      const points=await Promise.all(Object.keys(b).map(p=>center(el('[data-preview-port="'+p+'"]'))))
      await target.click()
      const placed=await Promise.all(Object.keys(b).map(p=>center(el('[data-port-key="m15:'+p+'"] .me-port-hit'))))
      check(placed.every((p,i)=>distance(p,points[i])<1)&&await current('selected-variant','B'),name+' 落轨位置和 B 预览一致')
      await tab()
      check(await current('selected-variant','A') && await el('[data-port-key="m15:'+port+'"]').count()===0,name+' 落轨后 Tab 切回 A')
      await click('.me-undo-btn');check(await current('selected-variant','B'),name+' 撤销只还原变量')
      await click('.me-redo-btn');check(await current('selected-variant','A'),name+' 重做变量')
      await click('[data-show-properties]')
      const degrees=await angle.inputValue()
      await click('[data-selected-variant="B"]')
      check(await current('selected-variant','B') && (['exit','b'].includes(port)||await angle.inputValue()===degrees),name+' 属性切换与安装角度')
      if(port==='exit')await shot('curve-properties')
      await click('[data-switch-variant]')
      check(await current('selected-variant','A'),name+' 底部按钮切换选中件')
      const doc=await documentPanel()
      const parsed=parseMap(doc)
      check(!parsed.error && parsed.instances.at(-1).moduleId===id+'-left' && buildPortIndex(parsed.instances).links.get('m14:out')==='m15:'+port,name+' 导出保留型号和配对')
      if(port==='b'){
        const restored=await documentPanel(doc)
        check(JSON.stringify(restored.modules)===JSON.stringify(doc.modules),'分支口反接后整图重新导入无变化')
      }
      await documentPanel(sample);await choose(id)
    }
  }
  await choose('curve');check(await entry.inputValue()==='exit','回到弯轨保留出口选择')
  await choose('rotation');check(await entry.inputValue()==='b','回到旋转切轨保留分支口选择')
  await entry.selectOption('');await click('[data-variant-key="A"]');await target.hover()
  const automatic=await el('[data-variant-entry]').innerText();await tab()
  check(await entry.inputValue()==='' && await el('[data-variant-entry]').innerText()===automatic,'自动选口按实际接入口切换，不覆盖自动设置')
  await page.keyboard.press('Escape');check(await el('[data-preview-port]').count()===0,'Esc 取消预览')
  await click('[data-variant-key="A"]');await click('.me-pending-btn')
  const box=await el('.me-svg').boundingBox(), x=box.x+box.width*.68,y=box.y+box.height*.48
  await page.mouse.move(x,y);await page.keyboard.press('r');await tab();await page.mouse.click(x,y)
  await click('[data-show-properties]')
  check(await current('selected-variant','B') && await angle.inputValue()==='90','自由旋转 90° 后切 B 落轨，不叠加旧局部轴偏差')
  await angle.fill('180');await angle.blur();await click('[data-selected-variant="A"]')
  check(await angle.inputValue()==='180','编辑 B 安装角后切回 A 保持主朝向')
  const closed=serializeMap(createDefaultMap())
  await documentPanel(closed)
  const branch=el('[data-module-id="m17"] .me-rail-center').first()
  const pt=await branch.evaluate(p=>{const q=p.getPointAtLength(p.getTotalLength()*.34).matrixTransform(p.getScreenCTM());return [q.x,q.y]})
  await page.mouse.click(...pt);await el('[data-switch-variant]').waitFor();await tab()
  check((await el('.readout').innerText()).includes('断开')&&await current('selected-variant','B'),'已接通的分支拒绝断开')
  await shot('protected')
  const after=await documentPanel()
  check(buildPortIndex(parseMap(after).instances).free.length===0,'保护后地图仍然闭合')
  await page.goto(new URL('#/parts',page.url()).href)
  await click('[data-category="track"]')
  check(await el('.part-card').count()===partChoices('track').length,'部件库按合并后数量显示轨道')
  for (const family of ['curve','rotation']) {
    await click('[data-part-family="'+family+'"]')
    for (const [key,hand] of [['A','left'],['B','right']]) {
      const id='track-'+family+'-'+hand
      await click('[data-part-variant="'+key+'"]')
      await page.waitForFunction(id=>window.__partsLibraryApp?.info().selectedId===id,id)
      const state=await page.evaluate(()=>({info:window.__partsLibraryApp.info(),sample:window.__partsLibraryApp.sample()}))
      check(!state.info.error && state.sample.stddev>2 && await current('part-variant',key) && await el('[data-part-family="'+family+'"].selected').count()===1,id+' 3D 单件及卡片选中状态')
      if(family==='rotation') {
        await click('[data-action="to-b"]')
        await page.waitForFunction(()=>{const p=window.__partsLibraryApp.info();return !p.moving && p.status.text.includes('B 口') && p.disabledActions.includes('to-b')})
        check(await current('part-variant',key),id+' 导向板切分支口不改变符号变量')
      }
      await shot(id)
    }
  }
  await page.setViewportSize({width:760,height:900})
  await click('[data-part-variant="A"]')
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1) && await current('part-variant','A'),'窄屏可切换变量，无页面横向溢出')
}
