const local = '127.0.0.1'
export const localOnly = address => address?.trim().startsWith('127.') || ['localhost','::1','[::1]'].includes(address?.trim().toLowerCase())
export const wildcard = address => ['0.0.0.0','*','+'].includes(address?.trim())
export const sameWeb = (a,b) => a?.port === b?.port && a?.listenAddress === b?.listenAddress && !!a?.allowLan === !!b?.allowLan

export function runtimeWeb(runtime) {
  return runtime && { listenAddress:runtime.runtimeAddress, port:runtime.runtimePort, allowLan:Array.isArray(runtime.runtimeLanAddresses) }
}

export function addresses(web, interfaces, bound) {
  if (!web || !Number.isInteger(web.port) || web.port < 1 || web.port > 65535) return []
  const address = web.listenAddress?.trim() || ''
  const rows = []
  if (web.allowLan || localOnly(address) || wildcard(address)) {
    const ip = localOnly(address) ? address : local
    const host = ip === '::1' ? '[::1]' : ip
    rows.push({ name:'部署电脑', url:'http://' + host + ':' + web.port, local:true })
  }
  for (const n of interfaces) {
    if (!n.isPrivate || (web.allowLan ? bound && !bound.includes(n.address) : address !== n.address && !wildcard(address))) continue
    rows.push({ name:n.name, address:n.address, url:'http://' + n.address + ':' + web.port })
  }
  return rows
}

const feedback = {
  blocked:'已阻止所有入站连接',
  blockRule:'发现可能匹配的阻止规则，请核对规则范围',
  missing:'未找到匹配的允许规则，默认阻止入站',
  allowRule:'发现允许规则，仍需验证来源地址和网卡范围',
  defaultAllow:'默认允许入站，仍需跨设备验证',
  disabled:'防火墙未启用，建议启用并只放行受信网络'
}
export function firewallMessage(result) {
  if (result?.reason === 'remote') return '请在部署电脑上检查防火墙并发起跨设备验证。'
  if (result?.reason === 'permission') return '权限不足，无法确认防火墙策略。请在部署电脑核对入站规则，或直接进行跨设备验证。'
  if (!result?.profiles?.length) return '无法读取防火墙策略，请在部署电脑核对入站规则。'
  return result.profiles.map(p => p.name + ' · ' + (feedback[p.state] || '无法确认')).join('。')
}
