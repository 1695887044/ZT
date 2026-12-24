<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { request } from '../api.js'
import { cleanFingerprint, isPrivateIPv4, validateSopForm, sopReadiness } from '../platform/upgradeSop.js'

const props = defineProps({
  status: { type: Object, default: null }
})
const emit = defineEmits(['refresh'])
const STORAGE_KEY = 'rgv-upgrade-sop-form-v1'

const info = ref(null)
const infoError = ref('')
const loadingInfo = ref(true)
const form = reactive({ serverAddress: '', clientAddress: '', administrator: '', clientSha256: '', port: 30122 })
const touched = reactive({})
const submitted = ref(false)
const downloadedSetup = ref(false)
const downloading = ref(false)
const actionError = ref('')
const copied = ref('')
const clientPrefillSource = ref('')

const errors = computed(() => validateSopForm(form))
const readiness = computed(() => sopReadiness(form))
const fieldErrors = computed(() => Object.fromEntries(Object.entries(errors.value).filter(([k]) => submitted.value || touched[k])))
const serverChoices = computed(() => {
  const list = [...(info.value?.privateAddresses || [])]
  if (form.serverAddress && isPrivateIPv4(form.serverAddress) && !list.includes(form.serverAddress)) list.push(form.serverAddress)
  return list
})
const targetUrl = computed(() => 'https://' + (form.serverAddress || '工程电脑IP') + ':' + (Number(form.port) || 30122) + '/')
const importCommand = 'Import-Certificate -FilePath .\\server.cer -CertStoreLocation Cert:\\CurrentUser\\Root'
const manualCommand = computed(() => '.\\offline-service.ps1 Install\nSet-Location .\\update-center\n.\\update-center.ps1 -Action Install -ListenAddress ' + (form.serverAddress || '工程电脑IP') + ' -Port ' + (Number(form.port) || 30122) + ' -ClientAddress ' + (form.clientAddress || '笔记本IP') + " -Administrator '" + (form.administrator || '张工') + "' -ClientSha256 '" + (cleanFingerprint(form.clientSha256) || '64位指纹') + "' -OpenFirewall")

function applyDefaults() {
  if (!info.value) return
  const d = info.value.defaultServerAddress || info.value.privateAddresses?.[0] || ''
  if (!form.serverAddress) form.serverAddress = d
  if (!form.clientAddress) {
    if (info.value.clientAddress) {
      form.clientAddress = info.value.clientAddress
      clientPrefillSource.value = '已按访问来源自动填入笔记本 IP'
    } else if (isPrivateIPv4(window.location.hostname)) {
      form.clientAddress = window.location.hostname
      clientPrefillSource.value = '已填入当前访问地址，如用其他笔记本管理请修改'
    }
  }
}

onMounted(async () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (saved && typeof saved === 'object') {
      for (const k of ['serverAddress', 'clientAddress', 'administrator', 'clientSha256', 'port']) {
        if (saved[k] !== undefined && saved[k] !== '') form[k] = saved[k]
      }
      if (form.clientSha256) form.clientSha256 = cleanFingerprint(form.clientSha256)
      clientPrefillSource.value = '已恢复本浏览器上次填写的参数'
    }
  } catch {}
  try {
    info.value = await request('/api/system/update-center/setup-info')
    applyDefaults()
  } catch {
    infoError.value = '暂时未能自动读取网卡和来源 IP，可手动填写后下载部署包。'
    applyDefaults()
  } finally { loadingInfo.value = false }
})

watch(form, () => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...form })) } catch {}
}, { deep: true })

async function copyText(key, text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
    } else {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      if (!ok) throw new Error('copy blocked')
    }
    copied.value = key
    setTimeout(() => { if (copied.value === key) copied.value = '' }, 2000)
  } catch {
    window.prompt('请手动复制以下内容：', text)
  }
}

async function downloadSetupPackage() {
  submitted.value = true
  actionError.value = ''
  if (Object.keys(errors.value).length) {
    actionError.value = '请先修正下方标红的参数，再生成部署包。'
    return
  }
  downloading.value = true
  try {
    const res = await fetch('/api/system/update-center/setup-script', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverAddress: form.serverAddress,
        clientAddress: form.clientAddress,
        administrator: form.administrator,
        clientSha256: cleanFingerprint(form.clientSha256),
        port: Number(form.port) || 30122
      })
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.error || (res.status + ' 下载失败'))
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'RGV-one-click-setup.zip'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    downloadedSetup.value = true
  } catch (e) {
    actionError.value = '生成部署包失败：' + e.message
  } finally { downloading.value = false }
}
</script>

<template>
  <section class="card guide" aria-label="首次部署引导">
    <div class="guide-head">
      <div>
        <h3>首次部署引导（SOP）</h3>
        <p>只需在工程电脑做一次本地授权。完成后，以后升级只需在笔记本网页上传签名升级包。</p>
      </div>
      <span class="badge blue">参数准备 {{ readiness.readyCount }}/3</span>
    </div>
    <div class="meter" aria-hidden="true"><span :style="{ width: (readiness.readyCount / 3 * 100) + '%' }"></span></div>
    <div class="legend">
      <span><i class="dot laptop"></i>标「笔记本」的步骤在管理电脑上操作</span>
      <span><i class="dot server"></i>标「工程电脑」的步骤在现场主机上操作</span>
    </div>

    <ol class="steps">
      <li class="step">
        <div class="num">1</div>
        <div class="body">
          <div class="title-row"><h4>在工程电脑解压完整发行包</h4><span class="role server">工程电脑</span></div>
          <p>把包含 <code>update-center</code> 文件夹的完整 ZIP（如 <code>RgvCollector-{{ status?.version || '' }}-full-win-x64.zip</code>）解压到一个固定本机目录，例如 <code>C:\RgvCollector</code>。脚本包需要放在 <code>RgvCollector.exe</code> 同级目录运行。</p>
          <div class="notice warn">
            不要在压缩软件预览窗口里直接双击，也不要放在桌面、下载目录或网盘同步目录里运行。下面的定制脚本会自动修正目录权限；如果工程电脑当前已缺 <code>offline-service.ps1</code>，请用完整 ZIP 补齐。
          </div>
          <div class="meta-line">
            <span v-if="loadingInfo">正在读取网卡地址…</span>
            <template v-else>
              <span>本机私网 IP：<strong>{{ info?.privateAddresses?.join('、') || '未检测到' }}</strong></span>
              <button v-if="info?.privateAddresses?.length" class="btn small ghost" type="button" @click="copyText('ips', info.privateAddresses.join(', '))">{{ copied === 'ips' ? '已复制' : '复制 IP' }}</button>
            </template>
          </div>
          <div class="meta-line">
            <span v-if="info?.localScriptsReady" class="badge ok">当前运行目录含安装脚本</span>
            <span v-else class="badge warn">当前运行目录缺安装脚本（需完整 ZIP）</span>
            <a href="https://github.com/1695887044/ZT/releases/latest" target="_blank" rel="noreferrer" class="link">下载官方完整发行 ZIP ↗</a>
          </div>
        </div>
      </li>

      <li class="step">
        <div class="num">2</div>
        <div class="body">
          <div class="title-row"><h4>在笔记本生成管理员证书并粘贴指纹</h4><span class="role laptop">笔记本</span><span v-if="readiness.certReady" class="badge ok">指纹已就绪</span></div>
          <p>在管理笔记本上下载这个证书小工具（无需下载几百 MB 的完整包），解压到笔记本本地文件夹，双击 <code>generate-client-cert.cmd</code> 输入姓名，把显示的 64 位指纹粘贴到下面。</p>
          <div class="actions">
            <a class="btn" href="/api/system/update-center/laptop-cert-tool" download="RGV-client-cert-tool.zip">下载笔记本证书工具</a>
            <span class="hint-inline">证书保存在笔记本当前用户证书库，私钥不会外传</span>
          </div>
          <div class="form-grid two">
            <div class="fld">
              <label for="sop-admin">升级管理员姓名</label>
              <input id="sop-admin" v-model="form.administrator" autocomplete="off" placeholder="例如：张工" @blur="touched.administrator = true" />
              <span v-if="fieldErrors.administrator" class="err-text">{{ fieldErrors.administrator }}</span>
            </div>
            <div class="fld">
              <label for="sop-fp">笔记本客户端证书 SHA-256 指纹</label>
              <input id="sop-fp" class="mono" :value="form.clientSha256" maxlength="80" autocomplete="off" placeholder="粘贴 64 位十六进制指纹（自动去除空格与冒号）" @input="form.clientSha256 = cleanFingerprint($event.target.value); touched.clientSha256 = true" />
              <span v-if="fieldErrors.clientSha256" class="err-text">{{ fieldErrors.clientSha256 }}</span>
              <span v-else class="fld-hint">已识别 {{ cleanFingerprint(form.clientSha256).length }}/64 位 · 后续会自动带入部署脚本，无需再手动抄到工程电脑</span>
            </div>
          </div>
        </div>
      </li>

      <li class="step">
        <div class="num">3</div>
        <div class="body">
          <div class="title-row"><h4>下载免输入参数的部署包并一键执行</h4><span class="role server">工程电脑</span><span v-if="downloadedSetup" class="badge ok">部署包已下载</span></div>
          <div class="form-grid three">
            <div class="fld">
              <label for="sop-sip">工程电脑私网 IP</label>
              <select id="sop-sip" v-model="form.serverAddress" @blur="touched.serverAddress = true">
                <option v-for="ip in serverChoices" :key="ip" :value="ip">{{ ip }}</option>
                <option v-if="!serverChoices.length" value="">请选择网卡 IP</option>
              </select>
              <span v-if="fieldErrors.serverAddress" class="err-text">{{ fieldErrors.serverAddress }}</span>
              <span v-else class="fld-hint">仅监听这条私网网卡地址</span>
            </div>
            <div class="fld">
              <label for="sop-cip">笔记本固定私网 IP</label>
              <input id="sop-cip" v-model.trim="form.clientAddress" placeholder="例如：192.168.2.66" @blur="touched.clientAddress = true" />
              <span v-if="fieldErrors.clientAddress" class="err-text">{{ fieldErrors.clientAddress }}</span>
              <span v-else class="fld-hint">{{ clientPrefillSource || '升级 HTTPS 只放行这个 IP' }}</span>
            </div>
          </div>
          <details class="adv">
            <summary>高级：自定义升级中心 HTTPS 端口（默认 30122）</summary>
            <div class="port-line">
              <label for="sop-port">HTTPS 端口</label>
              <input id="sop-port" v-model.number="form.port" type="number" min="1024" max="65535" />
            </div>
          </details>
          <div class="actions">
            <button class="btn primary" type="button" :disabled="downloading" @click="downloadSetupPackage">{{ downloading ? '正在生成…' : (downloadedSetup ? '重新下载一键部署包' : '下载一键部署包（参数已预填）') }}</button>
          </div>
          <p v-if="actionError" class="err-text" role="alert">{{ actionError }}</p>
          <p v-if="infoError" class="hint-warn">{{ infoError }}</p>

          <div v-if="downloadedSetup" class="next-box" aria-live="polite">
            <strong>部署包已生成，请在工程电脑上完成这 3 下操作：</strong>
            <ol>
              <li>解压刚下载的 <code>RGV-one-click-setup.zip</code>，把里面的 <code>setup-remote-upgrade.cmd</code> 和 <code>setup-remote-upgrade.ps1</code> 放进第 1 步的完整包目录（与 <code>RgvCollector.exe</code> 同级）。</li>
              <li>双击 <code>setup-remote-upgrade.cmd</code>，在 UAC 窗口点「是」。全程自动，不再输入任何 IP 或指纹。</li>
              <li>窗口显示「首次部署成功」后，回到本页点击第 4 步的「检查部署结果」。</li>
            </ol>
          </div>
          <details class="adv">
            <summary>IT 管理员备用：手动命令部署</summary>
            <div class="cmd-box mono">{{ manualCommand }}</div>
            <button class="btn small" type="button" @click="copyText('manual', manualCommand)">{{ copied === 'manual' ? '已复制' : '复制命令' }}</button>
          </details>
        </div>
      </li>

      <li class="step last">
        <div class="num">4</div>
        <div class="body">
          <div class="title-row"><h4>核对证书指纹，打开升级中心</h4><span class="role laptop">笔记本</span></div>
          <p>部署成功后，把工程电脑上的 <code>update-center\server.cer</code> 复制到笔记本（只复制这一个公开证书文件）。核对指纹与脚本窗口输出的 <code>Server certificate SHA-256</code> 一致后，在存放该文件的目录运行：</p>
          <div class="cmd-box mono">{{ importCommand }}</div>
          <div class="actions">
            <button class="btn small" type="button" @click="copyText('import', importCommand)">{{ copied === 'import' ? '已复制' : '复制导入命令' }}</button>
            <span v-if="info?.serverSha256" class="hint-inline mono">本机 server.cer 指纹：{{ info.serverSha256.slice(0, 16) }}…</span>
          </div>
          <div class="finish-bar">
            <span>部署完成后的入口：<code class="mono">{{ targetUrl }}</code></span>
            <button class="btn primary" type="button" @click="emit('refresh')">检查部署结果</button>
          </div>
          <p class="muted-note">提示：升级 HTTPS 与当前管理页相互独立。导入证书后建议直接收藏该 HTTPS 地址；若本机 Web 页面地址尚未对局域网开放，可先用「服务配置」开启内网访问。</p>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.guide { padding: 22px 24px; line-height: 1.65; overflow-wrap: anywhere; }
.guide-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.guide-head h3 { margin: 0; font-size: 17px; }
.guide-head p, .step p { margin: 4px 0 0; color: var(--muted); font-size: 13.5px; }
.meter { height: 5px; border-radius: 4px; background: var(--bg-subtle); overflow: hidden; margin: 14px 0 10px; }
.meter span { display: block; height: 100%; background: var(--accent-solid); transition: width .2s ease; }
.legend { display: flex; flex-wrap: wrap; gap: 16px; font-size: 12px; color: var(--muted); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
.dot.laptop { background: var(--accent); }
.dot.server { background: var(--ok-text); }
.steps { list-style: none; padding: 0; margin: 18px 0 0; }
.step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; padding: 0 0 20px; position: relative; }
.step:not(.last)::before { content: ''; position: absolute; left: 15px; top: 34px; bottom: 6px; width: 2px; background: var(--line); }
.num { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-weight: 650; background: var(--accent-soft); color: var(--accent-text); border: 1px solid var(--accent-border); z-index: 1; }
.body { padding: 4px 0 18px; border-bottom: 1px solid var(--line); min-width: 0; }
.last .body { border-bottom: 0; padding-bottom: 0; }
.title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.title-row h4 { margin: 0; font-size: 15px; color: var(--text); }
.role { font-size: 11.5px; padding: 2px 8px; border-radius: 4px; font-weight: 600; }
.role.laptop { background: var(--accent-soft); color: var(--accent-text); }
.role.server { background: var(--ok-soft); color: var(--ok-text); }
code { font-family: Consolas, monospace; font-size: .92em; background: var(--bg-subtle); padding: 1px 5px; border-radius: 4px; }
.mono { font-family: Consolas, monospace; }
.notice { margin-top: 10px; padding: 8px 11px; border-radius: 6px; font-size: 12.5px; }
.notice.warn { background: var(--warn-soft); color: var(--warn-text); }
.meta-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; font-size: 13px; color: var(--muted); }
.meta-line strong { color: var(--text); }
.link { color: var(--accent-text); font-size: 13px; text-decoration: underline; text-underline-offset: 3px; }
.actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
.actions .btn { text-decoration: none; }
.hint-inline, .muted-note { font-size: 12px; color: var(--muted); }
.form-grid { display: grid; gap: 12px; margin-top: 12px; }
.form-grid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.form-grid.three { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.err-text { color: var(--err-text); font-size: 12px; }
.hint-warn { color: var(--warn-text); font-size: 12.5px; }
.adv { margin-top: 12px; font-size: 12.5px; color: var(--muted); }
.adv summary { cursor: pointer; color: var(--text-2); }
.port-line { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.port-line input { width: 120px; }
.cmd-box { margin: 8px 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg-subtle); font-size: 12.5px; white-space: pre-wrap; user-select: all; }
.next-box { margin-top: 14px; padding: 12px 14px; border-left: 3px solid var(--accent-solid); background: var(--accent-soft); border-radius: 0 7px 7px 0; font-size: 13px; }
.next-box ol { margin: 6px 0 0; padding-left: 20px; }
.next-box li + li { margin-top: 4px; }
.finish-bar { margin-top: 14px; padding-top: 14px; border-top: 1px dashed var(--line); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13.5px; }
.muted-note { margin-top: 10px !important; font-size: 12px !important; }
@media (max-width: 720px) {
  .guide { padding: 18px 16px; }
  .form-grid.two, .form-grid.three { grid-template-columns: 1fr; }
  .finish-bar .btn { width: 100%; }
}
</style>
