// 在 web 下用 node tests/map-fleet-browser.mjs --review 验证。仅使用回环构建和模拟接口。
import { readFile } from 'node:fs/promises'
import { serializeMap, parseMap } from '../src/components/track-models/trackRegistry.js'
import { newLine, bindVehicle } from '../src/components/track-models/lineConfig.js'
import { createBoard, signTargets, starterTemplates } from '../src/components/signs/signModel.js'

export async function checkReview({page, el, click, button, check, shot}) {
  const line = newLine(), second = newLine([line])
  const rail = (id='m1',z=0,extra={}) => ({id,lineId:line.id,moduleId:'straight',name:'直轨 '+id,
    params:{length:2600,slopeDeg:0},x:0,y:0,z,rot:Math.PI/2,station:null,...extra})
  const marked = rail('m1',0,{markers:{rfid:[{id:'A001',pathId:'through',offset:2300}]}})
  const signs = {templates:starterTemplates(),boards:[]}
  signs.boards.push(createBoard(signs,signTargets([marked],[],[line]).find(t=>t.kind==='rfid'),'simple'))
  const twoLines = serializeMap([marked,rail('m2',1200,{lineId:second.id})],{lines:[line,second],signs})
  const json = el('[aria-label="地图 JSON"]')
  const all = () => el('.me-track-group').count()
  const mouse = page.mouse, press = key => page.keyboard.press(key)
  const center = async selector => {
    const b = await el(selector).first().boundingBox()
    return [b.x+b.width/2,b.y+b.height/2]
  }
  const point = id => center('[data-module-id="'+id+'"] .me-rail-center')
  const files = async () => {
    if (await el('[data-show-files]').getAttribute('aria-pressed')!=='true') await click('[data-show-files]')
    if (!await json.isVisible()) await button('导入 / 导出')
  }
  let accept = true, message = ''
  page.on('dialog', async d => {
    message=d.message()
    if (accept) await d.accept()
    else await d.dismiss()
  })
  const load = async map => {
    await files()
    await json.fill(JSON.stringify(map))
    await button('导入')
    await button('导入 / 导出')
    await click('[data-show-files]')
    await click('.me-fit-btn')
  }
  const read = async () => {
    await files()
    await button('读取当前')
    const data=JSON.parse(await json.inputValue())
    await button('导入 / 导出')
    await click('[data-show-files]')
    return data
  }
  const tool = async () => {
    if (await el('[data-show-tools]').getAttribute('aria-pressed')!=='true') await click('[data-show-tools]')
    await click('[data-library-id="translation"]')
    await el('[data-placement-param="length"]').fill('860')
    await click('.me-fit-btn')
  }
  const resize = async (width,height) => {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(280)
  }
  await resize(390,844)
  await click('[data-show-tools]')
  check(await page.getByRole('button',{name:'一键闭合'}).isDisabled() &&
    await page.getByRole('button',{name:'点选两个端口'}).isDisabled(),'空图禁用两种闭合入口')
  await click('[data-show-tools]')
  await el('.me-svg').scrollIntoViewIfNeeded()
  const box = await el('.me-svg').boundingBox()
  const tap = (x,y) => page.touchscreen.tap(Math.round(box.x+x*box.width),Math.round(box.y+y*box.height))
  await tap(.23,.62)
  check(await all()===1,'触摸点按放置首段')
  await click('.me-pending-btn')
  await tap(.77,.43)
  const touch = await read()
  check(touch.modules.length===2 && touch.modules[0].x<0 && touch.modules[1].x>0 &&
    touch.modules[0].z>touch.modules[1].z,'两次触摸按手指实际位置落轨')
  await resize(1366,768)
  await load(serializeMap([rail('m1',0,{taps:[{portId:'tap-1',side:1,z:-480}]})],{lines:[line]}))
  await tool()
  await mouse.move(...await point('m1'))
  check(/tap-1.*100 mm/.test(await el('.me-placement-tip').innerText()),'预览指出 T 接点的最小净距')
  await mouse.click(...await point('m1'))
  check(await all()===1 && /100 mm/.test(await el('.readout').innerText()),'插入被拒绝且地图未变化')
  await shot('tap-rejected')
  await load(twoLines)
  await tool()
  const start=await point('m1')
  await mouse.move(...start)
  await mouse.down()
  check(await all()===1,'按下时只预览')
  await mouse.move(start[0]+35,start[1]+30,{steps:4})
  await mouse.up()
  check(await all()===1,'拖动平移画布不切轨')
  await mouse.move(...await point('m1'))
  await mouse.down()
  await press('Escape')
  await mouse.up()
  await mouse.click(...await point('m1'))
  check(await all()===1 && await el('[data-module-id="m1"].selected').count()===1,'Esc 取消按下的切轨，下一次点击恢复选择')
  await tool()
  await mouse.click(...await point('m1'),{button:'right'})
  check(!await el('[data-library-id="translation"].active').count(),'右键退出平移切轨')
  await tool()
  await mouse.move(...await point('m1'))
  // 已捕获指针时模拟系统中断。
  await el('.me-svg').evaluate(svg => {
    svg.addEventListener('gotpointercapture', e => {
      svg.dispatchEvent(new PointerEvent('pointercancel', { pointerId:e.pointerId, bubbles:true }))
    }, {once:true})
  })
  await mouse.down()
  await mouse.move(...await point('m1'))
  await mouse.up()
  check(await all()===1,'指针取消后松手不插入切轨')
  await page.keyboard.down('Control')
  await mouse.click(...await point('m1'))
  await page.keyboard.up('Control')
  check(await all()===1 && !await el('[data-library-id="translation"].active').count(),'切轨工具下组合点选不拆轨并回到普通选择')
  await tool()
  await mouse.click(...await point('m1'))
  check(await all()===3 && await el('[data-background-line]').count()===1,'同名冲突消除，双线图拆轨保留另一线')
  await shot('inserted')
  const split = await read()
  const attached = split.modules.find(i=>i.markers?.rfid?.length)
  check(!parseMap(split).error && attached.id==='m4' && attached.markers.rfid[0].offset===570 &&
    split.signs.boards[0].target==='marker:["m4","rfid","A001"]','回读保留信息牌和后段 RFID')
  await press('Control+z')
  check((await read()).signs.boards[0].target==='marker:["m1","rfid","A001"]','一次撤销还原信息牌')
  await press('Control+y')
  check((await read()).signs.boards[0].target===split.signs.boards[0].target,'一次重做还原拆分后的信息牌')
  await load(serializeMap([rail('m1',0,{markers:{rfid:[{id:'A001',offset:900,pathId:'through'}]}}),rail('m2',800)],{lines:[line]}))
  const tag=el('[data-attachment-id="A001"]')
  const [x,y]=await center('[data-attachment-id="A001"]')
  await mouse.move(x,y)
  await mouse.down()
  await mouse.move(x+110,y,{steps:6})
  check(!!await el('.me-attachment.dragging').count(),'RFID 进入实际拖动')
  await press('Escape')
  await mouse.up()
  check(/900 毫米/.test(await tag.getAttribute('aria-label')) && !await el('.me-attachment.dragging').count(),'Esc 后松手未改变里程')
  await mouse.click(...await point('m1'))
  const modify = async key => {
    await page.keyboard.down(key)
    await mouse.click(...await point('m2'))
    await page.keyboard.up(key)
  }
  await modify('Control')
  check(await el('.me-track-group.selected').count()===2 && /5200 mm/.test(await el('.readout').innerText()),'Ctrl 多选显示段数与总长')
  await modify('Shift')
  check(await el('.me-track-group.selected').count()===1,'Shift 再点移出选集')
  await modify('Shift')
  await shot('selection')
  await press('Escape')
  check(!await el('.me-track-group.selected').count(),'Esc 清除整个选集')
  await mouse.click(...await point('m1'))
  await modify('Control')
  accept=false
  await press('Delete')
  check(/2 段.*1 件附件/.test(message) && await all()===2,'删除预告附件数量，取消后仍保留两段')
  accept=true
  await press('Delete')
  check(await all()===0,'批量删除两段')
  await press('Control+z')
  check(await all()===2 && await tag.count()===1,'一次撤销恢复全部轨道和附件')
  await mouse.click(...await point('m1'))
  for (const [w,h] of [[1366,768],[390,844]]) {
    await resize(w,h)
    await click('[data-show-properties]')
    const visible = await el('[data-track-param="length"]').evaluate(input=>{
      const r=input.getBoundingClientRect(), panel=input.closest('aside').getBoundingClientRect()
      return r.top>=Math.max(0,panel.top) && r.bottom<=Math.min(innerHeight,panel.bottom) && document.documentElement.scrollWidth<=innerWidth+1
    })
    check(visible,w+' px 打开属性直接看到轨长，页面无横向溢出')
    await shot('properties-'+w)
    await click('[data-show-properties]')
  }
  await resize(1366,768)
  await files()
  await button('读取当前')
  const draft=JSON.parse(await json.inputValue())
  draft.modules[0].params.length=2450
  await json.fill(JSON.stringify(draft))
  const downloaded=page.waitForEvent('download')
  await button('下载当前地图')
  const saved=JSON.parse(await readFile(await (await downloaded).path(),'utf8'))
  check(saved.modules[0].params.length===2600 && await json.inputValue()===JSON.stringify(draft),'下载当前地图保留待导入草稿')
  await button('导入 / 导出')
  await button('导入 / 导出')
  check(await json.inputValue()===JSON.stringify(draft),'关闭并重开文件面板保留草稿')
  accept=false
  await button('读取当前')
  check(message.includes('覆盖尚未导入的文本') && await json.inputValue()===JSON.stringify(draft),'取消读取当前时保留待导入草稿')
  accept=true
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true}))
  await button('复制输入内容')
  check(/手动复制/.test(await el('.readout').innerText()) && await json.evaluate(t=>t.selectionEnd===t.value.length),'剪贴板不可用时选中文本提示手动复制')
  draft.modules[0].rot='待定'
  await json.fill(JSON.stringify(draft))
  await button('导入')
  check(/m1.*rot.*待定/.test(await el('.me-panel').innerText()) && await json.inputValue()===JSON.stringify(draft) && await all()===2,'拒绝错误 JSON，保留原图及输入文本')
  const rack=newLine([],'pin-rack')
  const vehicles=[rack.vehicle,bindVehicle('RGV-02','rgv-pin-rack')]
  delete rack.vehicle
  rack.vehicles=vehicles
  await load(serializeMap([rail('m1',0,{params:{length:480},plateId:'pin-rack'})],{lines:[rack]}))
  check(/560.8 mm/.test(await el('[data-trial-warning]').innerText()) && !/可往返/.test(await el('.me-canvas-status').innerText()),'编辑状态提前显示双车线试运行受阻原因')
  await shot('traffic')
  await mouse.click(...await point('m1'))
  await click('[data-edit-length]')
  await el('[data-track-param="length"]').fill('700')
  await press('Enter')
  check(!await el('[data-trial-warning]').count() && /可往返/.test(await el('.me-canvas-status').innerText()),'轨长调整满足车距后实时解除警告')
  await load(twoLines)
  await files()
  await el('[data-save-name-input]').fill('临时图')
  await click('[data-save-current]')
  await button('文件与示例')
  await button('小车管理')
  const payload=el('[aria-label="RGV-01 负载装配"]')
  await payload.selectOption('pallet')
  await button('← 返回地图')
  await files()
  message=''
  accept=false
  await button('恢复存档 临时图')
  check(/1 件负载/.test(message),'恢复前告知将清空的负载')
  const backup=async()=>{
    const pending=page.waitForEvent('download')
    await click('[data-backup-design]')
    return readFile(await (await pending).path(),'utf8')
  }
  check((await backup()).includes('"pallet"'),'取消恢复保留完整草稿')
  accept=true
  await button('恢复存档 临时图')
  check(!(await backup()).includes('"pallet"'),'确认换图不沿用旧装配')
  await press('Control+z')
  check((await backup()).includes('"pallet"'),'撤销换图恢复旧装配')
}
