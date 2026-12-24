// 由 platform-browser.mjs <dist> --ui-context 调用。使用隔离回环服务，不接触真实设备。
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { simulator, modbusReply } from '../../tests/plc-simulators.mjs'

export async function checkUiContext({ send, show, evaluate, click, shot, check, origin, home, viewport, noOverflow, until }) {
  async function saveShot(name) {
    const out = process.env.RGV_UI_SHOT_DIR
    if (!out) return
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(out, name + '.png'), Buffer.from(data, 'base64'))
  }
  const api = async (path, method = 'GET', body, expected = 200) => {
    const r = await fetch(origin + '/api/' + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    })
    const text = await r.text()
    assert.equal(r.status, expected, method + ' ' + path + ' ' + text.slice(0, 200))
    return text ? JSON.parse(text) : null
  }
  const data = Buffer.alloc(16); data.writeUInt16BE(111)
  const modbus = await simulator('modbus', req => modbusReply(req, data, 1))
  const projectA = await api('twin/projects', 'POST', { name: '后台采集A' })
  const projectB = await api('twin/projects', 'POST', { name: '编辑工程B' })
  const sample = { enabled: true, sources: [{
    id: 'line-a', name: 'A 线 Modbus', protocol: 'ModbusTcp', intervalMs: 150, enabled: true,
    options: { ip: '127.0.0.1', port: modbus.port, station: 1, byteOrder: 'ABCD' },
    variables: [{ name: '当前卡号', address: '40001', type: 'UInt16' }]
  }] }
  const savedCfg = await api('plc/config?project=' + projectA.id, 'PUT', { version: (await api('plc/config?project=' + projectA.id)).version, config: sample })
  await api('collection/activate', 'POST', { projectId: projectA.id, version: savedCfg.version, expectedRun: (await api('collection')).run })


  try {
    // 1. 进入编辑工程B，顶部显示编辑对象B与采集对象A分离
    await send('Page.navigate', { url: origin + '/#/simulation?project=' + projectB.id })
    await show('!!document.querySelector(".demo-mode") && document.querySelector("#editing-project option:checked, #editing-project span")?.textContent === "编辑工程B"')
    await show('document.querySelector("[data-collection-name]")?.textContent === "后台采集A"')
    const href = await evaluate('document.querySelector("[data-open-collection]")?.getAttribute("href")')
    check('顶栏区分编辑对象与后台采集对象，采集链接指向实际采集项目', href === '#/plc?project=' + projectA.id, href)
    check('静态预览默认隐藏仿真速度，PLC Web 导出收进菜单', await evaluate('!document.querySelector(".design-bar input[aria-label=仿真速度]") && !!document.querySelector("[data-export-menu]") && !document.querySelector("[data-export-webvisu]")'))
    await click('[data-export-menu]')
    await show('!!document.querySelector("[data-export-webvisu]")')
    check('展开交付导出后可见 PLC Web 前端入口', true)
    await click('[data-export-menu]')

    // 2. 点击后台采集入口打开 A 的通讯配置，不改动正在编辑的 B
    await click('[data-open-collection]')
    await show('location.hash.startsWith("#/plc?project=") && document.querySelector(".project-config strong")?.textContent === "后台采集A"', 'open collection project config')
    check('点后台采集打开采集项目通讯配置且编辑项目仍为 B', await evaluate('location.hash === "' + '#/plc?project=' + projectA.id + '" && document.querySelector("#editing-project option:checked, #editing-project span")?.textContent === "编辑工程B"'))
    await send('Page.reload', { ignoreCache: true })
    await show('document.querySelector(".project-config strong")?.textContent === "后台采集A" && document.querySelector("#editing-project option:checked, #editing-project span")?.textContent === "编辑工程B"')
    check('刷新采集配置仍保留标签页的编辑项目', true)
    // 同一组件已挂载时修改 hash query，验证能响应切到原有配置
    await evaluate('location.hash = "#/plc?project=legacy"')
    await show('document.querySelector(".project-config strong")?.textContent === "原有配置"')
    check('通讯页内 hash query 变化即时切换目标配置', await evaluate('location.hash === "#/plc?project=legacy" && document.querySelector(".project-config strong")?.textContent === "原有配置"'))
    check('打开其他项目配置未改动后台采集状态', (await api('collection')).projectId === projectA.id)

    await click('.nav-btn[data-page=plc]')
    await show('location.hash === "#/plc" && document.querySelector(".project-config strong")?.textContent === "编辑工程B"')
    check('同页点击通讯配置回到编辑项目', true)

    // 3. 小车管理、绑卡、设备设计器不再平铺 PLC Web 导出；设计器不显示仿真速度
    for (const key of ['vehicles', 'mapbind']) {
      await evaluate('location.hash = "#/' + key + '"')
      await show('location.hash === "#/' + key + '" && !!document.querySelector(".design-bar")')
      check(key + ' 不显示 PLC Web 前端导出', await evaluate('!document.querySelector("[data-export-webvisu]") && !document.querySelector("[data-export-menu]")'))
    }
    await evaluate('location.hash = "#/equipment"')
    await show('!!document.querySelector(".equipment-workspace .design-bar")')
    check('通用设备设计器不显示无关仿真速度和 PLC Web 导出', await evaluate('!document.querySelector(".design-bar input[aria-label=仿真速度]") && !document.querySelector("[data-export-menu]")'))

    // 4. 加载示例闭环后试运行与现场直播切换：仿真速度只在仿真模式，线路延时在现场直播显示并随方案保存
    await evaluate('location.hash = "#/mapeditor?project=' + projectB.id + '"')
    await show('document.querySelector("#editing-project option:checked, #editing-project span")?.textContent === "编辑工程B" && !!document.querySelector("[data-show-files]")')
    await click('[data-show-files]')
    await click('[data-lines-example]')
    await show('document.querySelectorAll("[data-module-id]").length > 0')
    await click('[data-show-tools]')
    const fillDelay = seconds => evaluate('(() => { const el=document.querySelector("[data-line-delay]"); el.value='+seconds+'; el.dispatchEvent(new Event("input",{bubbles:true})) })()')
    const chooseLine = (selector,i) => evaluate('(() => {const s=document.querySelector("'+selector+'");s.selectedIndex='+i+';s.dispatchEvent(new Event("change",{bubbles:true}));return s.value})()')
    const first = await chooseLine('[data-line-select]',0)
    await click('[data-edit-line]')
    await fillDelay(61)
    check('超限延时禁止保存', await evaluate('document.querySelector("[data-save-line]").disabled'))
    await fillDelay(2.5)
    await saveShot('07-线路属性')
    await click('[data-save-line]')
    await click('.me-undo-btn')
    await click('[data-edit-line]')
    check('撤销单独的延时修改', await evaluate('document.querySelector("[data-line-delay]").value==="0"'))
    await click('.lines form .ghost')
    await click('.me-redo-btn')
    await click('[data-edit-line]')
    check('重做恢复本线延时', await evaluate('document.querySelector("[data-line-delay]").value==="2.5"'))
    await click('.lines form .ghost')
    const second = await chooseLine('[data-line-select]',1)
    await click('[data-edit-line]')
    check('第二条线路初始不继承第一条的延时', await evaluate('document.querySelector("[data-line-delay]").value==="0"'))
    await fillDelay(0.7)
    await click('[data-save-line]')
    await evaluate('location.hash = "#/simulation"')
    await show('location.hash === "#/simulation" && !!document.querySelector("[data-live-motion]")')
    await evaluate('[...document.querySelectorAll(".demo-mode button")].find(b => b.textContent.trim() === "试运行当前拼装").click()')
    await show('document.querySelector(".demo-page")?.dataset.mode === "run"')
    check('试运行模式显示仿真速度且不显示只针对直播的延时框', await evaluate('!!document.querySelector(".design-bar input[aria-label=仿真速度]") && !document.querySelector("[data-toolbar-delay]")'))
    await viewport(1440)
    await saveShot('01-试运行-显示仿真速度')

    await click('[data-live-motion]')
    await show('document.querySelector("[data-live-delay]")?.textContent.includes("0.7") && document.querySelector(".topbar")?.innerText.includes("现场直播")')
    check('现场直播隐藏仿真速度和延时编辑框', await evaluate('!document.querySelector(".design-bar input[aria-label=仿真速度],.simulation-label,[data-play-delay],[data-toolbar-delay]") && !!document.querySelector("[data-context-badge]")'))
    check('直播默认查看地图当前线路', await evaluate('document.querySelector("[data-delay-line]").value') === second)
    await show('document.querySelector("[data-live-delay]").textContent.includes("0.7") && document.querySelector("[data-display-delay]").textContent.includes("0.7")')
    assert.equal(await chooseLine('[data-delay-line]',0),first)
    await show('document.querySelector("[data-live-delay]").textContent.includes("2.5")')
    check('切换查看线路时只读显示生效延时',first && second && first!==second)
    await viewport(1440)
    await saveShot('02-现场直播-显示线路延时')
    await click('[data-export-menu]')
    await wait(150)
    await saveShot('04-交付导出下拉菜单')
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: home })
    await click('[data-export-webvisu]')
    const zip = await until(() => readFile(join(home, 'RGV WebVisu_WebVisu.zip')), '下载 WebVisu 工程')
    const runtimePath = await evaluate('performance.getEntriesByType("resource").map(e => new URL(e.name).pathname).find(p => p.startsWith("/assets/ViewerRuntime"))')
    assert.match(runtimePath, /^\/assets\/ViewerRuntime-[\w-]+\.js$/, '热更新须使用带哈希的运行文件')
    const runtime = await readFile(join(home, 'wwwroot', runtimePath))
    check('交付包内含签名目录的完整运行文件和变量表', zip.includes(runtime) && zip.includes('RGV_WebVisu/变量表.csv'))
    await viewport(390)
    await wait(250)
    await saveShot('03-现场直播-窄屏390')
    await viewport(1440)
    await evaluate('[...document.querySelectorAll(".design-bar button")].find(b => b.textContent.trim() === "存为方案").click()')
    await show('!!document.querySelector("dialog[open] select")')
    await evaluate('(() => { const s = document.querySelector("dialog[open] select"); s.value = "' + projectB.id + '"; s.dispatchEvent(new Event("change", { bubbles: true })); const inputs = [...document.querySelectorAll("dialog[open] input")].filter(i => i.type !== "hidden"); const name = inputs[inputs.length - 1]; name.value = "延时归属验证方案"; name.dispatchEvent(new Event("input", { bubbles: true })); return true })()')
    await evaluate('document.querySelector("dialog[open] form").requestSubmit()')
    await show('!document.querySelector("dialog[open]") && document.querySelector(".design-bar strong")?.textContent === "延时归属验证方案"')
    const designs = await api('twin/projects/' + projectB.id)
    const detail = await api('twin/designs/' + designs.designs[0].id)
    assert.deepEqual(Object.fromEntries(detail.document.map.lines.map(l=>[l.id,l.liveDelay])), { [first]: 2.5, [second]: 0.7 })
    assert.equal(detail.document.motion?.lineDelays, undefined)
    check('双线延时按线路 ID 随方案保存', true)
    // 切回 3D 预览，延时与试运行速度均收起
    await evaluate('[...document.querySelectorAll(".demo-mode button")].find(b => b.textContent.trim() === "3D 预览").click()')
    await show('!document.querySelector("[data-toolbar-delay]")')
    check('切回 3D 预览后隐藏直播延时和试运行速度', await evaluate('!document.querySelector(".design-bar input[aria-label=仿真速度]")'))
    await viewport(390)
    await wait(300)
    check('390px 窄屏方案仿真页无横向溢出', await noOverflow())

    // ---- 第二批检查：现场操作分组、读写卡安全条、项目与方案合并、本地预览不显示工程保存 ----
    await viewport(1440)
    await evaluate('location.hash = "#/rfid"')
    await show('!!document.querySelector("[data-rfid-safety-bar]")')
    check('读写卡位于独立「现场操作」分组', await evaluate('document.querySelector(".nav-btn[data-page=rfid]")?.closest("#nav-collector-field") != null'))
    check('读写卡安全控制条独立展示且顶部不再平铺交管按钮', await evaluate('!!document.querySelector("[data-rfid-safety-bar] .traffic") && !document.querySelector(".switchbar .traffic")'))
    check('读写卡顶部工具栏不再放「巡线建图」按钮', await evaluate('![...document.querySelectorAll(".switchbar button")].some(b => b.textContent.includes("巡线建图"))'))
    await saveShot('05-读写卡-现场操作分组与安全条')
    for (const width of [390, 320]) {
      await viewport(width)
      await wait(250)
      check(width + 'px 读写卡安全条及记录工具完整显示', await evaluate('(()=>{ const bar=document.querySelector("[data-rfid-safety-bar]"); const items=[...document.querySelectorAll("[data-rfid-safety-bar] button,.reads .tools button")];return getComputedStyle(bar).position==="sticky" && items.length>=6 && items.every(b=>{const r=b.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.width>0 && b.scrollWidth<=b.clientWidth+1}) && document.documentElement.scrollWidth<=innerWidth })()'))
    }
    await viewport(1440)
    // 巡线建图按钮移到读取记录卡中
    await evaluate('[...document.querySelectorAll(".switchbar .tabs button")].find(b => b.textContent.trim() === "读卡").click()')
    check('用读取记录巡线建图入口保留在读取记录区', await evaluate('!!document.querySelector(".reads [data-survey-records]")'))

    // 项目与方案合并：侧边栏只有一个入口，两个 Tab 可切换，#/designs 旧地址自动映射
    const projectsNavCount = await evaluate('document.querySelectorAll(".nav-btn[data-page=projects]").length')
    check('侧边栏只有「项目与方案」一个合并入口', projectsNavCount === 1)
    await evaluate('location.hash = "#/designs"')
    await show('location.hash === "#/projects?tab=designs" && !!document.querySelector("[data-tab=designs][aria-selected=true]")')
    check('旧 #/designs 地址自动落到合并页的方案管理 Tab', true)
    await show('!!document.querySelector(".project-item")')
    await evaluate('[...document.querySelectorAll(".project-item")].find(el=>el.textContent.includes("后台采集A")).click()')
    await show('document.querySelector(".design-title")?.textContent.includes("后台采集A")')
    check('浏览其他项目方案不切换当前编辑项目',await evaluate('document.querySelector("#editing-project option:checked, #editing-project span")?.textContent === "编辑工程B"'))
    await evaluate('document.querySelector("[data-tab=projects]").click()')
    await show('document.querySelector("[data-tab=projects]")?.getAttribute("aria-selected") === "true"')
    check('切回项目概览 Tab 正常显示项目详情', await evaluate('!!document.querySelector(".project-info")'))

    await saveShot('06-项目与方案')
    await click('[data-project-properties]')
    await show('document.querySelector("#project-dialog-title")?.textContent === "项目属性"')
    check('项目属性只管理项目资料', await evaluate('!!document.querySelector("dialog textarea") && !document.querySelector("dialog [data-line-delay]")'))
    await saveShot('08-项目属性')
    await evaluate('(()=>{const e=document.querySelector("dialog textarea");e.value="属性隔离验证";e.dispatchEvent(new Event("input",{bubbles:true}))})()')
    await click('dialog [type=submit]')
    await show('document.querySelector(".project-info .note")?.textContent === "属性隔离验证"')
    assert.deepEqual((await api('twin/designs/' + designs.designs[0].id)).document, detail.document)
    check('保存项目属性不改动方案和线路',true)
    // 信息牌切到本机演示场景：顶部工程保存与导出 DesignBar 隐藏
    await evaluate('location.hash = "#/signs"')
    await show('!!document.querySelector("[data-design-scope]") && !!document.querySelector(".plan-config")')
    await evaluate('(() => { const s = document.querySelector("[data-design-scope]"); s.value = "dual"; s.dispatchEvent(new Event("change", { bubbles: true })); return true })()')
    await show('!document.querySelector(".demo-page > .card > .design-bar")')
    check('信息牌切到本机演示后隐藏工程保存与导出 DesignBar', true)
    await evaluate('(() => { const s = document.querySelector("[data-design-scope]"); s.value = "plan"; s.dispatchEvent(new Event("change", { bubbles: true })); return true })()')
    await show('!!document.querySelector(".design-bar")')
    check('切回当前方案后恢复工程保存与导出 DesignBar', true)
  } finally {
    try { modbus.close() } catch { }
  }
}
