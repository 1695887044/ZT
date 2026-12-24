import assert from 'node:assert/strict'
import { join } from 'node:path'

export async function testAccessPage({browser,home,base,webPort,status,cfg,api}) {
  const page = await browser.newPage({viewport:{width:1360,height:885}})
  const errors=[]
  page.on('pageerror',e => errors.push(e.message))
  page.setDefaultTimeout(9000)
  const card = page.locator('.access')
  const check = card.getByRole('switch')
  const button = (name, where=card) => where.getByRole('button',{name,exact:true}).first().click()
  const text = t => card.getByText(t,{exact:false}).first().waitFor()
  const shot = name => card.screenshot({path:join(home,name+'.png')})
  const map = (path,body) => page.route('**/api/'+path,r=>r.fulfill({json:body()}))
  try {
    await page.goto(base+'/#/service')
    await text('仅本机')
    await text('Windows 防火墙')
    assert.equal(await check.isChecked(),false)
    assert.equal(await card.locator('.row .url').first().innerText(),base)
    await card.locator('.switch').click()
    await text('未保存')
    assert.equal(await card.getByRole('button',{name:'跨设备验证',exact:true}).count(),0)
    page.once('dialog',dialog=>dialog.dismiss())
    await button('保存配置',page)
    assert.equal((await api('service/config')).web.allowLan,false)
    page.once('dialog',dialog=>dialog.accept())
    await button('保存配置',page)
    await text('待重启')
    await page.reload()
    await text('待重启')
    assert.equal(await check.isChecked(),true)
    assert.equal(await card.getByText('复制地址').count(),0)
    await page.getByText(/请在部署电脑按 Ctrl/).waitFor()
    await card.locator('.switch').click(); await button('保存配置',page)
    await page.locator('.access .badge.warn').waitFor({state:'detached'})
    assert.deepEqual((await api('service/config')).web,cfg.web)
    console.log('PASS Edge 真实接口，仅本机、确认取消、保存重载、待重启、关闭恢复')

    // 浏览器模拟网卡和对端回执，不在工作电脑开放端口或改防火墙。
    const address='192.168.1.8', id='76b5d465-0b22-4f23-8ce1-dce87e078854'
    let list=[{name:'以太网',address,isPrivate:true},{name:'WLAN',address:'10.0.0.9',isPrivate:true}]
    let result = {seconds:0,received:false}, policy='missing'
    await map('system/network-interfaces',()=>list)
    await map('service/config',()=>({...cfg,web:{...cfg.web,allowLan:true}}))
    await map('status',()=>({...status,web:{...status.web,configAllowLan:true,runtimeLanAddresses:[address]}}))
    await map('system/web-firewall',()=>({port:webPort,profiles:[{name:'专用网络',state:policy}]}))
    await map('system/lan-check?address='+address,()=>({id,seconds:60}))
    await map('system/lan-check/'+id,()=>result)
    await page.reload();await text('内网监听中');await text('默认阻止入站')
    assert.equal(await card.getByRole('button',{name:'跨设备验证',exact:true}).count(),1)
    await text('网卡地址已变化')
    await button('二维码');await card.locator('img').waitFor()
    assert.ok(await card.locator('img').evaluate(el=>el.naturalWidth>80))
    assert.equal(await card.locator('.share .url').innerText(),'http://'+address+':'+webPort)
    await button('关闭');await button('跨设备验证');await text('秒内用另一台设备扫码')
    assert.equal(await card.locator('.share .url').innerText(),'http://'+address+':'+webPort+'/?lanCheck='+id)
    await text('60 秒内未收到');await text('有线无线隔离');await shot('timeout')
    result={seconds:44,received:true};await button('重新验证');await text('已收到另一台设备')
    await button('关闭');policy='allowRule';await button('刷新并检查');await text('发现允许规则')
    await button('跨设备验证');await button('另一台设备打不开');await text('另一台设备未能打开页面');await text('有线无线隔离')
    await button('关闭');await button('二维码');await shot('access')
    await page.setViewportSize({width:390,height:844}); await shot('mobile')
    assert.ok(await card.evaluate(el=>el.scrollWidth <= el.clientWidth+1))
    await button('关闭');list=[];await button('刷新并检查');await text('未找到匹配的私有')
    assert.equal(await card.getByText('复制地址').count(),0)
    console.log('PASS Edge 模拟双网卡、端口、二维码、缺失或匹配规则、超时、打不开、成功回执、手机及断网')
    let receipt=false
    await page.unroute('**/api/system/lan-check/'+id)
    await page.route('**/api/system/lan-check/'+id,r=>{receipt=r.request().method()==='POST';return r.fulfill({json:{ok:true}})})
    await page.goto(base+'/?lanCheck='+id)
    await page.getByText('内网访问成功，已通知部署电脑').waitFor()
    assert.ok(receipt && !page.url().includes('lanCheck'))
    assert.deepEqual(errors,[])
    console.log('PASS 验证链接进入真实前端并清理短时参数，无脚本异常')
  } catch(e) {
    await page.screenshot({path:join(home,'failure.png')})
    console.error((await card.innerText({timeout:1000}).catch(()=>'')),errors)
    throw e
  } finally { await page.close() }
}
