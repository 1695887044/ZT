// 由 platform-browser.mjs <dist> --device-profiles 调用，测试限定为隔离的本地回环服务。
export async function checkDeviceProfiles({ send, show, evaluate, click, shot, check, origin, viewport, noOverflow, requests }) {
  const fill = async (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    el.value = ${JSON.stringify(value)}
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles:true }))
  })()`)
  await send('Page.navigate', { url: origin + '/#/monitor' })
  await show('document.querySelector("[data-open-profiles]")?.innerText.includes("待认领 3")')
  await click('[data-open-profiles]')
  await show('document.querySelectorAll("[data-profile]").length === 3')
  await click('[data-profile="1"]')
  await fill('[data-profile-name]', '一号搬运车')
  await fill('[data-profile-model]', 'rgv-dual')
  await fill('[data-profile-macs]', '02:00:00:00:00:01')
  await click('[data-save-profile]')
  await show('!document.querySelector(".profiles[open]") && document.querySelector(".device-strip-list").innerText.includes("一号搬运车")')
  check('监控卡片显示已确认车型和待认领数量', await evaluate('document.querySelector(".device-strip-list").innerText.includes("双头 RGV") && document.querySelector("[data-open-profiles]").innerText.includes("待认领 2")'))
  // 模拟打开弹窗时档案响应慢于用户点选，初始默认值不得覆盖已选设备。
  await evaluate(`(() => {
    const original = window.fetch
    const gate = new Promise(resolve => { window.releaseProfiles = resolve })
    window.fetch = async (...args) => {
      if (!String(args[0]).startsWith('/api/device-profiles?')) return original(...args)
      window.fetch = original
      const response = await original(...args)
      await gate
      const read = response.json.bind(response)
      response.json = async () => {
        const rows = await read()
        requestAnimationFrame(() => { window.profilesRefreshed = true })
        return rows
      }
      return response
    }
  })()`)
  await click('[data-open-profiles]')
  await click('[data-profile="2"]')
  await show('document.querySelector(".profiles section b")?.innerText === "2"')
  await fill('[data-profile-name]', '二号搬运车')
  await evaluate('window.releaseProfiles(); delete window.releaseProfiles')
  await show('window.profilesRefreshed')
  check('延迟返回的档案列表保留当前设备和草稿', await evaluate('document.querySelector(".profiles section b")?.innerText === "2" && document.querySelector("[data-profile-name]").value === "二号搬运车"'))
  await fill('[data-profile-model]', 'rgv-single-head')
  await fill('[data-profile-macs]', '020000000001')
  await click('[data-save-profile]')
  await show('document.querySelector(".profiles [role=alert]")?.innerText.includes("已归属")')
  check('冲突提示保留第二辆车未提交的配置', await evaluate('document.querySelector("[data-profile-name]").value === "二号搬运车"'))
  await shot('profile-conflict')
  await fill('[data-profile-macs]', '02-00-00-00-00-02')
  await click('[data-save-profile]')
  await show('!document.querySelector(".profiles[open]") && document.querySelector(".device-strip-list").innerText.includes("二号搬运车")')
  await send('Page.reload')
  await show('!window.profilesRefreshed && document.querySelector(".device-strip-list")?.innerText.includes("二号搬运车")')
  check('刷新后两车型独立保留', await evaluate('document.querySelector(".device-strip-list").innerText.includes("一号搬运车") && document.querySelector(".device-strip-list").innerText.includes("窄型单车头")'))
  await viewport(390)
  await click('[data-open-profiles]')
  await show('document.querySelector(".profiles form")')
  check('窄屏档案无横向溢出', await noOverflow() && await evaluate('document.querySelector(".profiles").scrollWidth <= document.querySelector(".profiles").clientWidth'))
  await shot('profiles-narrow')
  await viewport(1536)
  await evaluate('document.querySelector(".profiles").close()')
  await send('Page.navigate', { url: origin + '/#/vehicles' })
  await show('!!document.querySelector("[data-edit-vehicles]")')
  const marker = requests.length
  await click('[data-edit-vehicles]')
  await show('document.querySelector("[data-live-source]")?.innerText.includes("二号搬运车")')
  await fill('[data-live-source]', '2')
  await show('document.querySelector("[data-draft-notice]")?.innerText.includes("不一致")')
  await click('[data-save-vehicles]')
  await show('document.querySelector("[data-vehicle-state]")?.innerText.includes("速度 6")')
  check('选择不同现场车型后保留工程双头车并显示只读读数', await evaluate(
    'document.querySelector("[data-car=RGV-01]")?.dataset.model === "rgv-dual" && document.querySelector("[data-vehicle-state]").innerText.includes("二号搬运车") && document.querySelector("[data-source-notice]").innerText.includes("不一致")'))
  await shot('vehicle-source')
  await click('[data-edit-vehicles]')
  check('再次打开仍选中二号车', await evaluate('document.querySelector("[data-live-source]").value === "2"'))
  await fill('[data-live-source]', '1')
  await click('[data-save-vehicles]')
  await show('document.querySelector("[data-vehicle-state]")?.innerText.includes("一号搬运车")')
  check('切换到匹配车型后解除提示', await evaluate('!document.querySelector("[data-source-notice]")'))
  await click('[data-edit-vehicles]')
  await fill('[data-live-source]', '')
  await click('[data-save-vehicles]')
  check('解除来源后清空读数', await evaluate('!document.querySelector("[data-vehicle-state]")'))
  await click('.plan-config > .tools button:nth-of-type(2)')
  await show('document.querySelector("[data-vehicle-state]")?.innerText.includes("一号搬运车")')
  check('撤销解除后恢复来源和状态', await evaluate('document.querySelector("[data-vehicle-state]").innerText.includes("速度 6")'))
  await click('.plan-config > .tools button:nth-of-type(3)')
  check('重做解除后隐藏现场状态', await evaluate('!document.querySelector("[data-vehicle-state]")'))
  await click('[data-edit-vehicles]')
  await viewport(390)
  check('窄屏来源选择无横向溢出', await evaluate('document.querySelector(".draft-list").scrollWidth <= document.querySelector(".draft-list").clientWidth'))
  await viewport(1536)
  await evaluate('document.querySelector(".vehicle-edit").close()')
  const calls = requests.slice(marker)
  check('工程小车经状态接口读取，无档案或原始帧访问', calls.includes('/api/vehicle-states') &&
    !calls.some(path => /^\/api\/(device-profiles|devices|frames)(\/|$)/.test(path) || path === '/ws'))
}
