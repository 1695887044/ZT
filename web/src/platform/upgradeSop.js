export function cleanFingerprint(value) {
  return String(value || '').replace(/[^0-9a-fA-F]/g, '').slice(0, 64).toUpperCase()
}

export function isPrivateIPv4(value) {
  const text = String(value || '').trim()
  const parts = text.split('.')
  if (parts.length !== 4 || parts.some(p => !/^\d{1,3}$/.test(p) || String(Number(p)) !== p || Number(p) > 255)) return false
  const [a, b] = parts.map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function isAdminName(value) {
  const raw = String(value || '')
  if (/[\r\n\t\0]/.test(raw)) return false
  const name = raw.trim()
  return name.length >= 1 && name.length <= 50 && /^[\p{L}\p{N}._ -]+$/u.test(name)
}

export function validateSopForm(form) {
  const errors = {}
  if (!isPrivateIPv4(form.serverAddress)) errors.serverAddress = '请选择工程电脑当前的私网 IPv4 地址（10.x、172.16–31.x 或 192.168.x）'
  if (!isPrivateIPv4(form.clientAddress)) errors.clientAddress = '请填写笔记本固定的私网 IPv4 地址（10.x、172.16–31.x 或 192.168.x）'
  if (!isAdminName(form.administrator)) errors.administrator = '管理员姓名需为 1–50 位中英文、数字、空格、点、下划线或连字符'
  const fp = cleanFingerprint(form.clientSha256)
  if (fp.length !== 64) errors.clientSha256 = '请粘贴 64 位十六进制客户端证书指纹（当前已识别 ' + fp.length + ' 位）'
  return errors
}

// 这里只反映网页上参数是否准备齐全，不冒充服务端已安装状态。
export function sopReadiness(form) {
  const serverIpReady = isPrivateIPv4(form.serverAddress)
  const certReady = isAdminName(form.administrator) && cleanFingerprint(form.clientSha256).length === 64
  const clientIpReady = isPrivateIPv4(form.clientAddress)
  const packageReady = serverIpReady && certReady && clientIpReady
  return {
    serverIpReady,
    certReady,
    clientIpReady,
    packageReady,
    readyCount: [serverIpReady, certReady, clientIpReady].filter(Boolean).length
  }
}
