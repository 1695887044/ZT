<script setup>
import { onMounted, ref } from 'vue'
import { request } from '../api.js'
import UpgradeSetupGuide from '../components/UpgradeSetupGuide.vue'
const status = ref(null), link = ref(''), loading = ref(true), error = ref(''), showGuide = ref(false)
const history = ref([]), historyLoading = ref(false), historyError = ref('')
async function load() {
  loading.value = true
  link.value = error.value = ''
  history.value = []
  historyError.value = ''
  try {
    const [info, center] = await Promise.all([request('/api/status'), request('/api/system/update-center')])
    status.value = info
    if (center.configured && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(center.address) && Number.isInteger(center.port) && center.port >= 1024 && center.port <= 65535) {
      link.value = 'https://' + center.address + ':' + center.port + '/'
      historyLoading.value = true
      try {
        const records = await request('/api/system/update-center/history')
        history.value = Array.isArray(records) ? records.slice(0, 5) : []
      } catch { historyError.value = '暂时无法读取升级记录，请在升级中心查看。' }
      finally { historyLoading.value = false }
    }
  } catch { error.value = '未能读取升级入口。若主程序正在重启，请直接打开已收藏的升级中心地址。' }
  finally { loading.value = false }
}
const stateLabels = { running: '进行中', succeeded: '成功', failed: '失败', interrupted: '中断' }
function stateLabel(state) { return stateLabels[state] || state || '状态未知' }
function stateClass(state) {
  if (state === 'succeeded') return 'success'
  if (state === 'failed' || state === 'interrupted') return 'failure'
  return 'pending'
}
function formatTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value || '时间未知' : new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).format(date)
}
onMounted(load)
</script>
<template>
  <div class="view-stack upgrade">
    <section class="card">
      <div class="heading"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
        <div><h3>远程升级中心</h3><p>从管理电脑提交签名包，查看升级进度、回退版本或恢复中断的操作。</p></div>
      </div>
      <div v-if="status" class="facts">
        <div>工程电脑<strong>{{ status.machineName }}</strong></div>
        <div>采集程序版本<strong>v{{ status.version }}</strong></div>
        <div>运行模式<strong>{{ status.isWindowsService ? 'Windows 服务' : '免安装' }}</strong></div>
      </div>
      <p v-if="loading" role="status">正在读取升级入口…</p>
      <p v-else-if="error" class="warn" role="alert">{{ error }}</p>
      <template v-else-if="link">
        <div class="destination"><span class="mono">{{ link }}</span><a :href="link + '?from=platform'" class="btn primary" rel="noreferrer">打开升级中心 ↗</a></div>
        <p>请核对工程电脑地址，选择已授权的管理员证书。建议收藏上方地址，采集程序停机时也能查看进度。</p>
        <p v-if="status?.restartRequired" class="warn">监听设置尚未生效，请先完成重启再升级。</p>
        <button class="btn small" @click="showGuide = !showGuide">{{ showGuide ? '收起首次部署 SOP' : '首次部署 SOP / 其他电脑授权说明' }}</button>
      </template>
      <template v-else><h4>尚未配置升级中心</h4><p>首次启用需要在工程电脑上安装随完整发行包提供的独立升级服务，并授权管理电脑的地址和证书。下方引导会一步步带你完成，无需手写命令；旧版仍可使用 RgvUpdater.exe 离线升级。</p></template>
      <button v-if="!loading && !link" class="btn" @click="load">重新检查</button>
    </section>
    <UpgradeSetupGuide v-if="(!loading && !link && !error) || (link && showGuide)" :status="status" @refresh="load" />
    <section v-if="link" class="card history-card" aria-labelledby="upgrade-history-title">
      <div class="history-head">
        <h3 id="upgrade-history-title">最近升级记录</h3>
        <a :href="link + '?from=platform'" class="btn small ghost" rel="noreferrer">查看全部 ↗</a>
      </div>
      <p v-if="historyLoading" class="history-empty" role="status">正在读取升级记录…</p>
      <p v-else-if="historyError" class="history-empty warn" role="status">{{ historyError }}</p>
      <p v-else-if="!history.length" class="history-empty">暂无升级记录</p>
      <div v-else class="history-list">
        <article v-for="record in history" :key="record.id" class="history-row">
          <div class="history-main">
            <strong>v{{ record.from }} → v{{ record.to }}</strong>
            <span class="history-state" :class="stateClass(record.state)">{{ stateLabel(record.state) }}</span>
          </div>
          <div class="history-meta"><span>{{ formatTime(record.finished || record.started) }}</span><span>{{ record.kind || '升级操作' }}</span></div>
          <p v-if="record.notes" class="history-note">{{ record.notes }}</p>
          <p v-else-if="record.message" class="history-note">{{ record.message }}</p>
        </article>
      </div>
    </section>
    <section class="card"><h3>升级前准备</h3><p>先保存打开的方案和草稿。网页包要求后端和基线一致，采集进程可保持运行。完整包和增量包会暂时中断采集，请安排维护时间。</p>
      <p>升级中心会检查签名、版本和备份空间。升级后请核对项目、变量绑定与设备状态，回退程序时保留当前数据库。</p>
    </section>
  </div>
</template>
<style scoped>
.upgrade{max-width:930px;line-height:1.7}.upgrade .card{padding:24px;overflow-wrap:anywhere}.heading,.facts,.destination{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.heading svg{width:44px;height:44px;border-radius:11px;padding:10px;fill:none;stroke:var(--accent);stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8;background:var(--accent-soft)}.heading div{flex:1;min-width:160px}h3,h4,p{margin:0}h3{font-size:17px}p,.facts{color:var(--muted);font-size:14px}.facts{padding:18px 0;border-block:1px solid var(--line);margin:22px 0}.facts div{flex:1;min-width:130px}strong{display:block;color:var(--text);font-size:17px}p+p,.destination+p,h3+p,h4+p,.btn{margin-top:10px}.destination .btn{margin:0;text-decoration:none}.destination{justify-content:space-between}.warn{color:var(--warn-text)}
.history-head,.history-main,.history-meta{display:flex;align-items:center;gap:10px}.history-head{justify-content:space-between;margin-bottom:8px}.history-head .btn{margin:0;text-decoration:none}.history-list{margin-top:10px}.history-row{padding:13px 0;border-top:1px solid var(--line)}.history-main{justify-content:space-between;flex-wrap:wrap}.history-main strong{font-size:14px}.history-state{flex:none;padding:2px 8px;border-radius:5px;font-size:12px;font-weight:600}.history-state.success{color:var(--ok-text);background:var(--ok-soft)}.history-state.failure{color:var(--err-text);background:var(--err-soft)}.history-state.pending{color:var(--accent-text);background:var(--accent-soft)}.history-meta{flex-wrap:wrap;margin-top:5px;color:var(--muted);font-size:12px}.history-meta span+span:before{content:'·';margin-right:10px}.history-note,.history-empty{margin-top:7px;color:var(--muted);font-size:13px}.history-empty{padding-top:4px}.history-empty.warn{color:var(--warn-text)}
@media(max-width:560px){.upgrade .card{padding:17px}.history-meta{gap:4px 10px}}
</style>
