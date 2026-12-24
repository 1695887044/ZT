<template>
  <section class="card access" aria-label="Web 控制台访问">
    <div class="card-head">
      <h3>Web 控制台访问</h3>
      <span class="badge" :class="liveLan ? 'blue' : 'muted'">{{ !live ? '读取中' : liveLan ? '内网监听中' : customLive ? '自定义监听' : live.allowLan ? '暂无可用内网地址' : '仅本机' }}</span>
      <span v-if="dirty || pending" class="badge warn">{{ dirty ? '未保存' : '待重启' }}</span>
      <span class="spacer"></span>
      <button class="btn small" :disabled="networkState === 'loading' || checking" @click="refresh">刷新并检查</button>
    </div>
    <div class="card-body">
      <div class="options">
        <label class="switch">
          <input type="checkbox" role="switch" aria-label="允许内网设备访问" :checked="enabled" :disabled="saving" @change="toggle($event.target.checked)" />
          <span class="track"></span><b>允许内网设备访问</b>
        </label>
        <label class="port">Web 端口 <input type="number" min="1" max="65535" v-model.number="web.port" /></label>
        <details :open="custom" class="advanced">
          <summary>高级监听设置</summary>
          <div v-if="web.allowLan">自动监听本机及启动时的私有 IPv4 地址。<button class="btn small" @click="toggle(false)">改为手动设置</button></div>
          <template v-else>
            <ListenAddressPicker v-model="web.listenAddress" :interfaces="interfaces" />
            <span v-if="custom">手动指定地址会覆盖自动模式。<button class="btn small" @click="toggle(true)">改用自动内网</button></span>
          </template>
        </details>
      </div>
      <p v-if="custom && wildcard(web.listenAddress)" class="warning">所有网卡都接受连接，可能包含公网。建议改用自动内网。</p>
      <p v-else class="info">所有项目共用。{{ enabled ? '内网设备可免登录查看数据、修改配置，请仅在可信网络开启。' : '开启后可用同一局域网的电脑、手机或平板访问，不会改动小车 TCP 端口。' }}</p>
      <p v-if="dirty" class="warning">点击上方「保存配置」并重启服务后生效。{{ !enabled && liveLan ? '重启前其他设备仍可访问。' : '' }}</p>
      <p v-else-if="pending && !enabled && liveLan" class="warning">已保存关闭设置，重启前内网仍可访问。</p>
      <p v-if="networkState === 'error'" class="warning">无法读取部署电脑网卡，请刷新重试。</p>
      <p v-else-if="enabled && networkState === 'ready' && !prospective.some(r => !r.local)" class="warning">未找到匹配的私有 IPv4 地址。请检查部署电脑的网线或 Wi-Fi，连接后刷新并重启服务。</p>
      <p v-else-if="changedNetwork" class="warning">网卡地址已变化，重启服务后才能使用新地址。</p>
      <div class="urls" v-if="live">
        <div class="row" v-for="r in current" :key="r.url">
          <span class="name">{{ r.name }}</span>
          <code class="url">{{ r.url }}</code>
          <div v-if="!r.local" class="actions">
            <button class="btn small" @click="copy(r.url)">复制地址</button>
            <button class="btn small" @click="showCode(r)">二维码</button>
            <button v-if="firewall?.reason !== 'remote'" class="btn small primary" :disabled="starting" @click="startTrial(r)">跨设备验证</button>
          </div>
          <small v-else>仅部署电脑使用</small>
        </div>
        <div v-for="r in future" :key="'future-'+r.url" class="row future">
          <span class="name">{{ r.name }}</span><code class="url">{{ r.url }}</code><small>{{ dirty ? '保存并重启后' : '重启后' }}</small>
        </div>
        <p v-if="!current.length" class="info">当前监听 {{ runtime.runtimeAddress }}，没有可分享的私有 IPv4 地址。</p>
      </div>
      <div class="diagnostic" v-if="live" aria-live="polite">
        <b>Windows 防火墙 · TCP {{ live.port }}</b>
        <span :class="{ warning:firewallWarning }">{{ checking ? '正在检查入站规则…' : firewallMessage(firewall) }}</span>
        <span v-if="firewallWarning && firewall?.reason !== 'remote'">请核对当前网络配置文件，仅允许可信内网来源访问 TCP {{ live.port }}。这里不会修改防火墙。</span>
        <span v-if="liveLan">请用另一台设备做跨设备验证，确认该设备能否打开网页。</span>
      </div>
      <div v-if="share" class="share" role="status">
        <img v-if="!share.result" :src="qr" alt="内网访问二维码" width="164" height="164" />
        <div class="instructions">
          <b v-if="share.result==='ok'" class="success">已收到另一台设备的回执，当前访问路径可用。</b>
          <b v-else-if="share.result==='timeout'" class="warning">60 秒内未收到其他设备的回执，无法确认连通。</b>
          <b v-else-if="share.result==='failed'" class="warning">另一台设备未能打开页面，请按下方提示检查网络。</b>
          <b v-else-if="share.result==='error'" class="warning">{{ share.error }}</b>
          <b v-else>{{ share.id ? '请在 ' + share.seconds + ' 秒内用另一台设备扫码，或打开验证链接' : '用同一局域网的手机扫码打开控制台' }}</b>
          <template v-if="!share.result">
            <code class="url">{{ share.url }}</code>
            <button class="btn small" @click="copy(share.url)">{{ share.id ? '复制验证链接' : '复制地址' }}</button>
          </template>
          <button v-if="share.id && !share.result" class="btn small" @click="share.result='failed'; stopPolling()">另一台设备打不开</button>
          <button v-if="share.result && share.result!=='ok'" class="btn small" @click="startTrial(share.row)">重新验证</button>
        </div>
        <button class="btn small" @click="close">关闭</button>
      </div>
      <details class="help" :open="!!share?.result && share.result !== 'ok'">
        <summary>其他设备无法访问？</summary>
        <ol>
          <li>确认已保存并重启，使用对应网卡的内网地址。手机请连接同一局域网的 Wi-Fi，关闭蜂窝数据后再试。</li>
          <li>在部署电脑打开「Windows Defender 防火墙 → 高级设置 → 入站规则」，核对当前网络类型和 TCP {{ live?.port || web.port }} 端口。只允许受信任的本地子网。</li>
          <li>检查是否接入访客 Wi-Fi，向网络管理员确认访客网络隔离、AP 隔离、有线无线隔离或跨网段限制。服务无法直接读取路由器配置。</li>
        </ol>
      </details>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import qrcode from 'qrcode-generator'
import ListenAddressPicker from './ListenAddressPicker.vue'
import { get, post } from '../api.js'
import { showToast } from '../store.js'
import { addresses, firewallMessage, localOnly, runtimeWeb, sameWeb, wildcard } from '../platform/webAccess.js'

const props = defineProps({ runtime:Object, saved:Object, interfaces:Array, networkState:String, saving:Boolean })
const emit = defineEmits(['refresh'])
const web = defineModel({ type:Object, required:true })
const live = computed(() => runtimeWeb(props.runtime))
const custom = computed(() => !web.value.allowLan && !localOnly(web.value.listenAddress))
const enabled = computed(() => web.value.allowLan || custom.value)
const customLive = computed(() => live.value && !live.value.allowLan && !localOnly(live.value.listenAddress))
const dirty = computed(() => !sameWeb(props.saved,web.value))
const pending = computed(() => live.value && !sameWeb(live.value,props.saved))
const current = computed(() => addresses(live.value,props.interfaces,props.runtime?.runtimeLanAddresses))
const prospective = computed(() => addresses(web.value,props.interfaces))
const future = computed(() => prospective.value.filter(r => !current.value.some(item=>item.url===r.url)))
const liveLan = computed(() => current.value.some(r => !r.local))
const changedNetwork = computed(() => live.value?.allowLan && !dirty.value && !pending.value && !!future.value.length)
function toggle(value) { web.value = { ...web.value, allowLan:value, listenAddress:'127.0.0.1' } }

const checking = ref(false), firewall = ref(null)
const firewallWarning = computed(() => !checking.value && (!firewall.value?.profiles?.length ||
  firewall.value.profiles.some(p => !['allowRule','defaultAllow'].includes(p.state))))
async function checkFirewall() {
  if (!live.value || checking.value) return
  checking.value = true
  try {
    const result = await get('/api/system/web-firewall')
    firewall.value = result.port === live.value?.port ? result : null
  }
  catch { firewall.value = null }
  finally { checking.value = false }
}
function refresh() { emit('refresh'); checkFirewall() }
watch(() => live.value?.port, checkFirewall, { immediate:true })

const share = ref(null), starting = ref(false)
let timer, generation = 0
function stopPolling() { clearTimeout(timer); generation++ }
function close() { stopPolling(); share.value = null }
function showCode(row) { close(); share.value = { url:row.url,row } }
const qr = computed(() => {
  const code = qrcode(0,'M')
  code.addData(share.value.url); code.make()
  return code.createDataURL(5,20)
})
async function startTrial(row) {
  if (starting.value) return
  close()
  const run = generation
  starting.value = true
  try {
    const { id,seconds } = await post('/api/system/lan-check?address=' + encodeURIComponent(row.address),{})
    if (run !== generation) return
    share.value = { row,id,seconds,url:row.url + '/?lanCheck=' + id }
    async function poll() {
      try {
        const result = await get('/api/system/lan-check/' + id)
        if (run !== generation) return
        share.value.seconds = result.seconds
        if (result.received) share.value.result = 'ok'
        else if (!result.seconds) share.value.result = 'timeout'
        else timer = setTimeout(poll, 1200)
      } catch {
        if (run === generation) Object.assign(share.value,{ result:'error',error:'验证中断，请确认服务仍在运行后重试。' })
      }
    }
    timer = setTimeout(poll, 1200)
  } catch (e) {
    if (run === generation) share.value = { row,result:'error',error:'无法发起验证，请在部署电脑刷新地址后重试。' + e.message }
  } finally { starting.value = false }
}
watch(current, rows => { if (share.value && !rows.some(r => r.url === share.value.row.url)) close() })
onBeforeUnmount(close)
async function copy(url) {
  try { await navigator.clipboard.writeText(url) }
  catch {
    const field = document.createElement('textarea')
    field.value = url; field.style.position = 'fixed'; field.style.opacity = '0'
    document.body.appendChild(field); field.select()
    try { if (!document.execCommand('copy')) throw Error() }
    catch { return showToast('浏览器不允许复制，请长按或选中地址手动复制') }
    finally { field.remove() }
  }
  showToast('地址已复制')
}
</script>

<style scoped>
.access { font-size:13px; line-height:1.6; color:var(--text-2); }
.card-body,.instructions { display:flex; flex-direction:column; gap:12px; }
.options,.port,.row,.actions,.share { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.options { column-gap:28px; }
.port input { width:104px; }
summary { color:var(--accent-text); cursor:pointer; font-size:12px; }
.advanced[open] { flex-basis:100%; }
.advanced :deep(.ip-picker) { max-width:440px; margin:8px 0; }
.info,small,.diagnostic,ol { color:var(--muted); font-size:12px; }
p { margin:0; }
.warning { color:var(--warn-text); }
.success { color:var(--ok-text); }
.urls,.share { border:1px solid var(--line); border-radius:9px; overflow:hidden; }
.row,.urls p { background:var(--bg-subtle); padding:10px 14px; }
.row+.row { border-top:1px solid var(--line); }
.name { width:125px; overflow-wrap:anywhere; }
.url { user-select:all; overflow-wrap:anywhere; white-space:normal; border:0; padding:0; background:transparent; font-size:13px; }
.row .url { flex:1 1 230px; color:var(--accent-text); }
.future .url,.future small { color:var(--warn-text); }
.actions { gap:6px; }
.diagnostic { display:grid; gap:3px; }
.diagnostic b { color:var(--text-2); }
.share { padding:14px; align-items:flex-start; gap:16px; }
.share img { image-rendering:pixelated; }
.instructions { flex:1 1 220px; min-width:0; align-items:flex-start; }
.instructions .url { max-width:100%; }
ol { padding-left:20px; margin:8px 0 0; }
@media(max-width:620px) {
  .options,.row { align-items:flex-start; flex-direction:column; gap:6px; }
  .port { align-items:center; }
  .row .url { flex:auto; }
  .name { width:auto; }
  .row { padding:10px; }
  .actions .btn { padding:0 8px; }
}
</style>
