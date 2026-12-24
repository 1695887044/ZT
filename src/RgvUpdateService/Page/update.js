'use strict'
const el = id => document.getElementById(id)
const text = (id, value) => { el(id).textContent = value }
const show = (id, yes) => { el(id).hidden = !yes }
const notice = (id, value, style = 'danger') => {
  text(id, value || '')
  el(id).className = 'notice ' + style
  show(id, !!value)
}
const clock = value => new Date(value).toLocaleString('zh-CN', { hour12: false })
const size = n => (n / 1048576).toFixed(1) + ' MiB'
const names = { upload: '升级', rollback: '回退', recover: '恢复', start: '启动' }
const states = { running: '执行中', succeeded: '已完成', failed: '未完成', interrupted: '已中断' }
const steps = { Verify: '复核文件与运行状态', Stop: '正常停止采集', Backup: '备份现场文件', Migrate: '检查数据库兼容性', Switch: '切换程序与网页', Start: '启动采集服务', Check: '检查运行版本、网页、项目库和 TCP', Restore: '恢复原程序' }
let status, ticket, working = false, connected = false, upload, timer, serial = 0, previousHistory = ''
let following = sessionStorage.getItem('rgv-update-job'), countdown, seconds = 0
function renderHistory(items) {
  const key = JSON.stringify(items)
  if (previousHistory === key) return
  previousHistory = key
  const content = document.createDocumentFragment()
  if (!items.length) content.append('尚无远程操作记录')
  for (const entry of items) {
    const row = document.createElement('div'), info = document.createElement('div')
    row.className = 'record'
    const label = document.createElement('b'), meta = document.createElement('small'), badge = document.createElement('span')
    label.textContent = entry.kind + '　' + entry.from + ' → ' + entry.to
    meta.textContent = [clock(entry.started), entry.actor.name, entry.actor.address, entry.mode].join(' · ')
    info.append(label, meta)
    const note = document.createElement('p')
    note.textContent = entry.message || steps[entry.step]
    info.append(note)
    badge.className = 'state ' + entry.state
    badge.textContent = states[entry.state]
    row.append(info, badge)
    content.append(row)
  }
  el('history').replaceChildren(content)
}
function progress(phase, detail, percent) {
  show('busyBox', true)
  text('phase', phase)
  text('detail', detail)
  text('amount', percent == null ? '' : percent + '%')
  if (percent == null) el('progress').removeAttribute('value')
  else el('progress').value = percent
}
function review(next) {
  if (next?.token !== ticket?.token) el('confirm').checked = false
  ticket = next
  show('review', !!ticket)
  if (!ticket) return
  text('versions', 'v' + ticket.from + ' → v' + ticket.to)
  text('kind', ticket.kind)
  text('notes', ticket.notes || '无附加说明')
  text('verified', ticket.action === 'upload' ? '签名、文件、版本与空间检查通过' : '本机记录和程序文件检查通过')
  text('space', ticket.backupBytes ? '至少 ' + size(ticket.backupBytes) : '使用现有文件')
  text('expiry', clock(ticket.expires))
  notice('impact', ticket.maintenance ? '将暂时中断采集，完成后尝试重启并检查。' : ticket.action === 'start' ? '将启动本机采集服务并执行健康检查。' : ticket.mode === '已停机' ? '操作后仍为停机状态，请按现场计划启动。' : '采集进程保持运行。', ticket.maintenance ? 'warn' : '')
  text('terms', ticket.maintenance ? '已保存修改并安排维护时间，允许暂时中断采集。' : '已核对目标电脑和操作内容，确认继续。')
  text('apply', '确认' + names[ticket.action])
  el('apply').disabled = !connected || !el('confirm').checked || working
}
function stopReturn() {
  clearInterval(countdown)
  seconds = 0
  show('stay', false)
  following = null
  sessionStorage.removeItem('rgv-update-job')
}
el('stay').onclick = () => { stopReturn(); render() }
function render() {
  if (!status || working) return
  const { actor, target: t, busy, history, reserved, preview, journalError } = status
  const last = history[0]
  text('user', actor.name + ' · ' + actor.address)
  text('machine', status.machine + '　/　' + status.collectorService + '　/　' + location.host)
  text('signer', status.signer)
  text('version', t?.version ? 'v' + t.version : '—')
  text('core', t?.core ? 'v' + t.core : '—')
  text('mode', busy && last?.state === 'running' ? '正在执行' : t?.mode || '待核对')
  text('recent', last ? states[last.state] : '暂无')
  renderHistory(history)
  const link = status.platformPort ? 'http://' + location.hostname + ':' + status.platformPort + '/#/monitor' : null
  show('platform', !!link && !busy && t?.mode && t.mode !== '已停机')
  if (link) el('platform').href = link
  const idle = connected && !busy && !reserved && !preview && !!t && !t.error
  show('actions', idle && !t.recovery)
  show('pending', idle && t.recovery)
  show('start', t?.canStart)
  show('abort', false)
  show('busyBox', busy || reserved)
  text('opTitle', preview ? '确认' + names[preview.action] : busy ? '操作进度' : t?.recovery ? '中断恢复' : '导入升级包')
  text('tag', preview ? '预检通过' : busy ? '处理中' : '离线签名包')
  text('help', preview ? '核对版本、操作说明和采集影响后再确认。' : busy ? '不要重复提交，断线后可重新打开本页查看进度。' : t?.error || (t?.recovery ? '新的升级暂时不可用。' : '选择开发方签发的 .rgvupdate 文件。预检期间采集保持运行。'))
  review(preview)
  if (busy || reserved) {
    const running = last?.state === 'running'
    progress(reserved ? '其他管理员正在核对预检' : running ? steps[last.step] : '接收或检查升级包', running ? last.kind + '　' + last.from + ' → ' + last.to : '稍后将自动刷新。')
  }
  if (last?.id === following && last.state !== 'running' && !busy && t) {
    if (last.state === 'succeeded' && t.version === last.to && !t.error && !t.recovery && link && t.mode !== '已停机' && location.search === '?from=platform') {
      if (!seconds) {
        seconds = 8
        show('stay', true)
        countdown = setInterval(() => {
          if (!connected || working || status.busy || status.preview) { stopReturn(); return }
          if (--seconds === 0) { stopReturn(); location.replace(link) } else render()
        }, 1000)
      }
    } else stopReturn()
  }
  const result = last && !busy && !preview ? last.message + (seconds ? ' ' + seconds + ' 秒后返回监控平台。' : '') : ''
  notice('result', journalError || result, journalError ? 'danger' : last?.state)
}
async function refresh() {
  if (working) return
  clearTimeout(timer)
  const id = ++serial
  try {
    const res = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(12000) })
    if (!res.ok) throw Error('HTTP ' + res.status)
    const value = await res.json()
    if (id !== serial) return
    status = value
    connected = true
    notice('network', '')
  } catch {
    if (id !== serial) return
    connected = false
    notice('network', '升级中心连接中断，正在重试。已受理的任务会继续执行，请勿重复提交。', 'warn')
  } finally {
    if (id === serial) {
      el('signal').classList.toggle('on', connected)
      render()
      timer = setTimeout(refresh, status?.busy || !status?.target || following ? 950 : 5000)
    }
  }
}
function change(action, file) {
  if (working || !connected) return
  notice('failure','')
  if (file && (!/.rgvupdate$/i.test(file.name) || !file.size || file.size > status.maxBytes)) {
    notice('failure','请选择非空 .rgvupdate 文件，最大 ' + size(status.maxBytes) + '。')
    return
  }
  const confirm = action === 'apply', useTicket = confirm || action === 'cancel'
  if (useTicket && (!ticket || (confirm && !el('confirm').checked))) return
  working = true
  ++serial
  stopReturn()
  clearTimeout(timer)
  for (const id of ['actions','review','pending','result']) show(id,false)
  text('opTitle', file ? '上传与预检' : '处理请求')
  text('tag','处理中')
  text('help', '请等待服务器响应。')
  progress(file ? '正在上传' : useTicket ? '正在提交' : '正在预检', file?.name || '', file ? 0 : null)
  const xhr = new XMLHttpRequest()
  xhr.open('POST', '/api/' + (useTicket ? action : 'preview/' + action))
  xhr.setRequestHeader('X-Rgv-Update','1')
  if (useTicket) xhr.setRequestHeader('X-Rgv-Confirm',ticket.token)
  if (confirm && ticket.maintenance) xhr.setRequestHeader('X-Rgv-Maintenance','confirmed')
  if (file) {
    upload = xhr
    show('abort',true)
    xhr.setRequestHeader('Content-Type','application/octet-stream')
    xhr.upload.onprogress = e => { if (e.lengthComputable) progress('正在上传',file.name,Math.floor(100*e.loaded/e.total)) }
    xhr.upload.onload = () => { show('abort',false); progress('校验签名、文件与本机版本',file.name) }
  }
  xhr.timeout = file ? 960000 : 180000
  xhr.responseType = 'json'
  xhr.onload = () => {
    if (xhr.status >= 400) notice('failure',xhr.response?.error || '请求失败，请核对管理员证书及访问权限。')
    else if (confirm && xhr.response?.id) {
      following = xhr.response.id
      sessionStorage.setItem('rgv-update-job',following)
    }
  }
  xhr.onerror = xhr.ontimeout = () => notice('failure','未收到完整响应，请先查看最新进度和记录，避免重复操作。')
  xhr.onabort = () => notice('failure','已取消上传。','warn')
  xhr.onloadend = () => { working = false; upload = null; show('abort',false); refresh() }
  xhr.send(file || null)
}
el('drop').onclick = () => el('picker').click()
el('picker').onchange = e => { const file = e.target.files[0]; e.target.value = ''; if (file) change('upload',file) }
for (const event of ['dragover','dragleave','drop']) el('drop').addEventListener(event,e => {
  e.preventDefault()
  el('drop').classList.toggle('drag', event === 'dragover')
  if (event === 'drop') {
    const files = e.dataTransfer.files
    if (files.length === 1) change('upload',files[0]); else notice('failure','每次请选择一个升级包。')
  }
})
el('confirm').onchange = () => { el('apply').disabled = !connected || working || !el('confirm').checked }
el('abort').onclick = () => upload?.abort()
for (const id of ['apply','cancel','rollback','recover','start']) el(id).onclick = () => change(id)
refresh()
