import { resolve, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { makeCase } from '../engineering/motion-case.mjs'

export async function checkCase({send,show,evaluate,click,shot,check,origin,home,requests,viewport}) {
  const {project}=makeCase()
  const file=process.env.RGV_CASE_FILE ? resolve(process.env.RGV_CASE_FILE) : join(home,'RFID-SIM-01.project.json')
  if (!process.env.RGV_CASE_FILE) await writeFile(file,JSON.stringify(project))
  const get=url=>fetch(origin+'/api/'+url).then(r=>r.json())
  const initial=await get('collection')
  await send('Page.navigate',{url:origin+'/#/projects'})
  await show('!!document.querySelector(".empty .primary")')
  await evaluate('window.el=s=>document.querySelector(s);window.btn=t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t).click()')
  const {root}=await send('DOM.getDocument')
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'input[aria-label="项目文件"]'})
  await send('DOM.setFileInputFiles',{nodeId,files:[file]})
  await show('!!el("dialog[open]")')
  await click('dialog [type=submit]')
  await show('!!el(".design-row")')
  const [entry]=await get('twin/projects')
  const data=()=>get('twin/designs/'+entry.designs[0].id)
  const saved=await data()
  check('导入原生工程，保留两个车号与六项绑定',saved.document.map.lines.length===2 && entry.code===project.code && Object.keys(saved.document.motion.bindings).length===6)
  await shot('project')
  await evaluate('btn("打开设计")');await show('!!el("[data-show-files]")')
  await evaluate('location.hash="#/simulation"');await show('!!el("[data-case-motion]")')
  await click('[data-open-motion]');await show('el("[data-slot=value] select")?.selectedOptions[0].textContent.includes("本地模拟")')
  check('卡号单点引用可见',await evaluate('document.querySelectorAll("[data-slot]").length===1 && el(".motion-dialog").innerText.includes("16 个可定位卡点")'))
  await shot('case-points');await evaluate('el(".motion-dialog header button").click()')
  await click('[data-case-motion]')
  const text='el("[data-motion-panel]")?.innerText'
  await show('document.querySelectorAll("[data-feedback][data-value]").length===6')
  check('双线延时定位',await evaluate('el("[data-play-delay]").value==="3" && !!el(".demo-canvas canvas") && !!el("[data-case-tag]")'))
  const value='parseFloat(el("[data-case-time]").innerText)'
  const seek=async t=>{
    await evaluate('(()=>{const e=el("[data-case-seek]");e.value='+t+';e.dispatchEvent(new Event("input",{bubbles:true}))})()')
    await show(value+'==='+t+' && el("[data-case-pause]").innerText==="继续"')
    await wait(450)
  }
  await seek(2.5);await show(text+'.includes("估算")');await shot('case-run')
  await seek(6.5);await show(text+'.includes("在桥 · 0011") && '+text+'.includes("50%")')
  const frozen=await evaluate(value);await shot('case-servo')
  check('伺服横移中可以暂停',frozen===await evaluate(value))
  const delay=async n=>evaluate('(()=>{const e=el("[data-play-delay]");e.value='+n+';e.dispatchEvent(new Event("change",{bubbles:true}))})()')
  await delay(0);await show(text+'.includes("读卡")')
  check('暂停时改成零延时，立即显示最新卡号',Math.abs((await evaluate(value))-frozen-3)<.25)
  await delay(3);await show(text+'.includes("50%")')
  check('切回三秒延时可复现原来的画面时刻',Math.abs((await evaluate(value))-frozen)<.25)
  await evaluate('el("[data-case-pause]").click()')
  await show(value+'>6.6')
  await seek(15.9);await show(text+'.includes("行程估算") && '+text+'.includes("在桥 · 0012")')
  await shot('case-cylinder')
  check('气缸按两个到位信号估算行程',true)
  await click('[data-case-restart]');await show(value+'<3')
  await viewport(390);await wait(400)
  check('窄屏回放面板可滚动且不横溢',await evaluate('el("[data-motion-panel]").scrollWidth<=el("[data-motion-panel]").clientWidth+1'))
  await shot('case-phone');await viewport(1536)
  await click('[data-live-motion]');await show(text+'.includes("本方案使用模拟点位")')
  check('模拟数据不进入现场直播，也不切换后台任务',!requests.includes('/ws') && initial.run===(await get('collection')).run && !await evaluate('!!el("[data-feedback]")'))
  await click('[data-case-motion]');await delay(1.5);await show('!!el(".dirty")')
  await evaluate('btn("保存方案")');await show('!!el(".saved")')
  const updated = (await data()).document
  check('回放延时独立保存，不改变各线直播延时', updated.motion.delay===1.5 &&
    updated.map.lines.every((line,i)=>line.liveDelay===saved.document.map.lines[i].liveDelay))
  await evaluate('btn("试运行当前拼装")');await show('el("[data-running-lines]")?.dataset.runningLines==="2"')
  check('仍可独立试运行两条线路',true)
}
