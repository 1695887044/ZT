// 其他窗口切换采集后，来自旧监控页的读写必须被拒绝，不能落入新项目。
let expectedRun = ''
export function setExpectedRun(token) { expectedRun = token || '' }
export async function request(url, options = {}) {
  const headers = { ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
  if (expectedRun && /^\/api\/(devices|frames|files|connections|assistant|simulate|protocols|parse)(?:[/?]|$)/.test(url) && !/[?&]project=/.test(url)) {
    headers['X-Rgv-Run'] = expectedRun
  }
  const res = await fetch(url, { ...options, headers })
  if (!res.ok) {
    let msg = res.status + ' ' + res.statusText
    try {
      const text = await res.text()
      try {
        const j = JSON.parse(text)
        msg = j.error || j.message || j.title || msg
      } catch { if (text) msg = text.slice(0, 200) }
    } catch { }
    throw new Error(msg)
  }
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) return res.json()
  return res.text()
}

export const get = (path) => request(path)
export const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body ?? {}) })
export const put = (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body ?? {}) })
export const del = (path) => request(path, { method: 'DELETE' })
export const postText = (path, text) => request(path, { method: 'POST', body: text, headers: { 'Content-Type': 'application/json' } })

export function fileDownloadUrl(deviceKey, name) {
  return `/api/files/download?deviceKey=${encodeURIComponent(deviceKey)}&name=${encodeURIComponent(name)}`
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 500)
}

export function fmtTime(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

export function fmtTimeShort(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function fmtBytes(n) {
  if (n == null) return '—'
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(2) + ' MB'
  if (n < 1024 * 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  return (n / 1024 / 1024 / 1024 / 1024).toFixed(2) + ' TB'
}

export function fmtDuration(sec) {
  if (sec == null) return '—'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (d > 0) return `${d}天 ${h}小时`
  if (h > 0) return `${h}小时 ${m}分`
  if (m > 0) return `${m}分 ${s}秒`
  return `${s}秒`
}
