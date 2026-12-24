import test from 'node:test'
import assert from 'node:assert/strict'
import { addresses, firewallMessage, runtimeWeb, sameWeb } from '../src/platform/webAccess.js'

const nics = [
  { name:'以太网', address:'192.168.1.8', isPrivate:true },
  { name:'WLAN', address:'10.0.0.9', isPrivate:true },
  { name:'其他', address:'203.0.113.5', isPrivate:false }
]
const web = { listenAddress:'127.0.0.1', port:30120 }
const urls = (cfg,bound) => addresses(cfg,nics,bound).map(n => n.url)
test('本机、多网卡、绑定旧地址与无可用地址', () => {
  assert.deepEqual(urls(web),['http://127.0.0.1:30120'])
  const auto = { ...web,allowLan:true }
  assert.deepEqual(urls(auto),[...urls(web),'http://192.168.1.8:30120','http://10.0.0.9:30120'])
  assert.deepEqual(urls(auto,[]),urls(web))
  assert.deepEqual(urls(auto,['10.0.0.9','192.168.1.7']),[...urls(web),'http://10.0.0.9:30120'])
  assert.deepEqual(urls({...web,port:65536}),[])
})
test('原有指定地址和所有网卡配置，运行中与待重启分离', () => {
  assert.deepEqual(urls({...web,listenAddress:'192.168.1.8'}),['http://192.168.1.8:30120'])
  assert.deepEqual(urls({...web,listenAddress:'0.0.0.0'}),urls({...web,allowLan:true}))
  assert.deepEqual(urls({...web,listenAddress:'::1'}),['http://[::1]:30120'])
  const status = {runtimeAddress:web.listenAddress,runtimePort:web.port,configAllowLan:true,configPort:30500}
  assert.ok(sameWeb(runtimeWeb(status),web))
  assert.ok(!sameWeb(runtimeWeb({...status,runtimeLanAddresses:[]}),web))
})
test('防火墙按网络类型分别提示，权限不足、缺规则和命中规则都不推断跨设备连通', () => {
  assert.match(firewallMessage({reason:'permission'}),/权限不足/)
  assert.match(firewallMessage(null),/无法读取/)
  const message = firewallMessage({profiles:[{name:'专用',state:'allowRule'},{name:'公用',state:'missing'}]})
  assert.match(message,/专用.*仍需验证/)
  assert.match(message,/公用.*默认阻止/)
  assert.doesNotMatch(message,/已连通|已放行/)
})
