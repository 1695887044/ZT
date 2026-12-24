// 在 web 目录运行。与 equipment-tools-browser 共用 RGV_ORIGIN、NODE_PATH 和 RGV_TEST_OUT。
// 所有 API 在隔离浏览器内模拟，保存只用于验证已存版本和未保存草稿的不同布局。
const {chromium} = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const out=process.env.RGV_TEST_OUT || path.resolve('.build-tmp/equipment-layout')
const origin=process.env.RGV_ORIGIN || 'http://127.0.0.1:5174'
async function run() {
  await fs.mkdir(out,{recursive:true})
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args:['--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'})
  page.setDefaultTimeout(9500)
  const errors=[], samples=[], checks=[]
  const project={id:'1'.repeat(32),name:'一期测试线'}
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/api/**',route=>{
    const req=route.request(), key=new URL(req.url()).pathname
    const mock={'/api/twin/projects':[project], '/api/collection':{name:'原有配置',projectId:'legacy',run:1,enabled:false}}
    if (req.method()==='POST' && key==='/api/twin/projects/'+project.id+'/designs') {
      return route.fulfill({json:{id:'2'.repeat(32),projectId:project.id,name:req.postDataJSON().name,revision:4}})
    }
    if (req.method()!=='GET') errors.push(req.method()+' '+key)
    return route.fulfill({json:mock[key] || {}})
  })
  await page.routeWebSocket('**/ws**',()=>errors.push('unexpected websocket'))
  const btn=name=>page.getByRole('button',{name,exact:true})
  const click=name=>btn(name).click()
  const label=name=>page.getByLabel(name,{exact:true})
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')})
  const check=(ok,title)=>{assert.ok(ok,title);checks.push(title)}
  const measure=async (width,height,mode)=>{
    await page.setViewportSize({width,height})
    await page.waitForFunction(()=>{
      const c=document.querySelector('.viewport canvas')
      return c && c.clientWidth===c.parentNode.clientWidth && c.clientHeight===c.parentNode.clientHeight
    })
    const data=await page.evaluate(()=>{
      const el=s=>document.querySelector(s)
      const rect=s=>el(s).getBoundingClientRect()
      const overflow=Array.from(document.querySelectorAll('.studio,.desk,.tree,.files,.toolbar,.run,.panel,.inspector,.flow-editor,.design-bar,.center,.compact-tree,#preview-options'))
        .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>n.className || n.id)
      const r=rect('.studio'), c=rect('.scene'), bar=rect('.toolbar')
      return {overflow,doc:document.documentElement.scrollWidth, work:Math.round(r.width),right:Math.round(innerWidth-r.right),
        bottom:Math.round(r.bottom),canvas:[Math.round(c.width),Math.round(c.height)],toolbar:Math.round(bar.height),
        clip:rect('.panel').right>r.right+1 || rect('.panel').bottom>r.bottom+1 || rect('.run').bottom>r.bottom+1,
        compact:!!el('.compact-tree').offsetHeight}
    })
    samples.push({width,height,mode,...data})
    const msg=width+'×'+height+' '+mode
    check(!data.clip && data.doc<=width && !data.overflow.length,msg+' 无横溢或面板裁切 '+data.overflow)
    check(data.canvas[0]>=270 && data.canvas[1]>=225 && data.toolbar<=50,msg+' 画布与单排编辑工具')
    if(width>=1184) check(data.bottom<=height && !data.compact && data.right<=10,msg+' 三栏占满工作区')
    return data
  }
  try {
    await page.goto(origin+'/#/equipment')
    await page.locator('.studio output').waitFor()
    await measure(1366,768,'双台交接');await shot('demo')
    await click('动作预览')
    const height=(await page.locator('.scene').boundingBox()).height
    await click('动作预览')
    check((await page.locator('.scene').boundingBox()).height<height,'预览收起后归还画布空间')
    await click('动作流程 · 11'); await click('展开画布')
    await click('运行流程');await click('暂停')
    check(await btn('继续').isVisible(),'展开画布后可暂停与继续')
    await click('还原布局')
    check(await page.locator('.flow-editor .status').first().innerText().then(s=>s.includes('已暂停')),'还原布局保留暂停状态')
    await click('仿真复位');await click('设备属性')
    await click('＋ 对接台');await click('＋ 方体');await click('＋ 对接台')
    await page.locator('.devices .entry').filter({hasText:'对接台 1'}).click()
    await click('存为方案');await page.locator('dialog input').last().fill('摩擦线');await click('保存并打开')
    await page.locator('.design-bar .saved').waitFor()
    await label('台型').selectOption('roller')
    await btn('保存后导出').waitFor()
    check(await page.locator('.parts .entry').count()===6,'双台草稿保留六个零件')
    const wide=await measure(2348,1230,'双对接台');await click('全景')
    check(wide.canvas[0]>1400,'宽屏工作区不受普通页宽限制')
    await page.mouse.move(0,0);await shot('desktop')
    await measure(1440,900,'设备');await shot('workbench')
    await page.locator('.parts .entry').nth(2).click()
    check(await label('零件名称').inputValue()==='支脚' && await label('设备名称').count()===0,'选零件只显示零件属性')
    const pos=await label('零件中心 XYZ · mm X').inputValue()
    await click('展开画布');await click('还原布局')
    check(await label('零件中心 XYZ · mm X').inputValue()===pos && await page.locator('.parts .active').count()===1,'还原时保留选中零件与坐标')
    await shot('part')
    await page.locator('[title="返回设备属性"]').click(); await label('台型').waitFor()
    for(const w of [1366,1280,1221,1184,1180,1080,1024,961,946,916,861,860,768,701,680,430,390,360,320]) {
      await measure(w,w<=860?844:768,'草稿')
      if(w===1366 || w===390) await shot('dock-'+w)
    }
    await label('当前零件').selectOption('3')
    check(await label('零件名称').inputValue()==='支脚','窄屏选择第四个重名零件')
    await click('设备工具');await measure(320,740,'设备工具');await shot('narrow-tools')
    await click('＋ 圆柱');await click('设备工具')
    check(await label('零件名称').inputValue()==='圆柱','窄屏添加零件并定位属性')
    await measure(1440,900,'返回桌面');await click('切换到黑夜主题')
    await page.locator('html[data-theme=dark]').waitFor();await page.waitForTimeout(300);await shot('dark')
    await click('收起侧栏');await measure(1024,768,'收起主导航')
    await page.locator('input[accept=".json"]').setInputFiles({name:'empty.json',mimeType:'application/json',buffer:Buffer.from('{}')})
    await page.locator('.message.warning').waitFor()
    check(await label('零件名称').inputValue()==='圆柱','拒绝无效文件且未丢失选择')
    await measure(1024,768,'拒绝提示');await click('关闭提示')
    assert.deepEqual(errors,[])
    console.log(checks.length+' 项通过，'+samples.length+' 组布局')
  } catch(e) {await shot('failure');console.error(samples.at(-1),errors);throw e}
  finally {await fs.writeFile(path.join(out,'layout.json'),JSON.stringify({checks,samples,errors},null,2)); await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
