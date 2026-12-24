<script setup>
import { computed, onMounted, ref, shallowRef } from 'vue'
import { get, request } from '../api.js'
import ProjectDialog from '../twin/ProjectDialog.vue'

const url = '/api/payload-plugins/management'
const directory = shallowRef(null), dialog = shallowRef(null), picker = ref(null)
const busy = ref(false), error = ref(''), message = ref('')
const hosts = { 'rgv-dual': '双头 RGV', 'rgv-pin-rack': '齿轮版单车头 RGV', 'rgv-side-mounted': '侧挂式 RGV' }
const models = plugin => plugin.hostIds.map(id => hosts[id] || id).join('、')
const groups = computed(() => [
  { label: '外部插件', rows: directory.value.items.filter(row => !row.plugin.builtin) },
  { label: '内置插件', rows: directory.value.items.filter(row => row.plugin.builtin) }
])
const change = body => request(url, { method: 'POST', headers: { 'X-Rgv-Plugin': '1' }, body: JSON.stringify(body) })
async function run(task) {
  if (busy.value) return
  busy.value = true
  error.value = message.value = ''
  try { await task() } catch (e) { error.value = e.message }
  finally { busy.value = false }
}
async function readList() {
  directory.value = null
  const data = await get(url)
  if (!Array.isArray(data?.items)) throw Error('当前服务未提供插件管理，请检查平台版本。')
  directory.value = data
}
function selectFile(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || !directory.value?.local) return
  run(async () => {
    if (!/\.rgvplugin$/i.test(file.name) || !file.size || file.size > 2 * 1024 * 1024) throw Error('请选择不超过 2 MiB 的 .rgvplugin 签名包。')
    const raw = await file.text()
    const { plugin, current, enabled, expected } = await change({ action: 'preview', package: raw })
    dialog.value = { label: current ? '升级' : '安装', plugin, from: current, to: plugin.release, enabled,
      body: { action: 'install', id: plugin.id, expected, package: raw } }
  })
}
function ask({ plugin, revision, previous, enabled }, action) {
  error.value = message.value = ''
  dialog.value = { label: { restore: '恢复', enable: '启用', disable: '停用' }[action], plugin,
    from: plugin.release, to: action === 'restore' ? previous : null, enabled: action === 'restore' ? enabled : !enabled,
    body: { action, id: plugin.id, expected: revision } }
}
function apply() {
  const pending = dialog.value
  if (!pending || !directory.value?.local) return
  run(async () => {
    const result = await change(pending.body)
    if (!result?.ok) throw Error('未收到成功确认，请刷新列表核对。')
    dialog.value = null
    message.value = '已' + pending.label + '「' + pending.plugin.name + '」。请在已打开的场景中刷新插件目录，或重新打开页面。'
    await readList()
  })
}
onMounted(() => run(readList))
</script>

<template>
  <div class="view-stack plugins">
    <section class="card">
      <div class="card-head">
        <h3>负载插件</h3><span v-if="directory" class="badge" :class="directory.local ? 'blue' : 'warn'">{{ directory.local ? '本机管理' : '只读' }}</span>
        <span class="spacer"></span>
        <button class="btn" :disabled="busy" @click="run(readList)">刷新列表</button>
        <input ref="picker" type="file" accept=".rgvplugin" hidden aria-label="选择插件包" @change="selectFile" />
        <button v-if="directory?.local" class="btn primary" :disabled="busy || !directory.fingerprint" @click="picker.click()">导入插件包</button>
      </div>
      <div class="card-body" v-if="directory">
        <div v-if="!directory.local">请在部署电脑使用 127.0.0.1 或 localhost 打开本页进行管理。</div>
        <div v-else-if="!directory.fingerprint" class="tone-warn">当前平台缺少签发公钥，无法安装外部插件。</div>
        <div v-else>选择开发方签发的 .rgvplugin 文件（最大 2 MiB），核对版本和适配车型后再安装。</div>
        <p class="hint-line">平台主版本 {{ directory.platformMajor }}　·　签发公钥指纹 SHA-256　<span class="mono">{{ directory.fingerprint || '未配置' }}</span></p>
      </div>
    </section>
    <div v-if="busy && !dialog" class="banner info" role="status">{{ directory ? '正在校验插件包…' : '正在读取插件列表…' }}</div>
    <div v-if="message" class="banner info" role="status">{{ message }}</div>
    <div v-if="error && !dialog" class="banner err" role="alert">{{ error }}</div>
    <template v-if="directory">
      <section v-if="directory.alerts.length" class="banner issues" role="alert">
        <strong>以下文件未加载</strong>
        <div v-for="item in directory.alerts" :key="item.file"><b>{{ item.file }}</b>　{{ item.reason }}</div>
      </section>
      <section v-for="group in groups" :key="group.label" class="card">
        <div class="card-head"><h3>{{ group.label }}</h3><span class="count-chip">{{ group.rows.length }}</span></div>
        <div v-if="!group.rows.length" class="empty">尚未安装外部插件</div>
        <article v-for="row in group.rows" :key="row.plugin.id" :data-plugin="row.plugin.id">
          <div>
            <div class="btn-row"><b>{{ row.plugin.name }}</b><span class="mono">v{{ row.plugin.release }}</span>
              <span class="badge" :class="row.enabled ? 'ok' : 'muted'">{{ row.enabled ? '已启用' : '已停用' }}</span>
            </div>
            <div class="hint">{{ row.plugin.id }}　·　{{ models(row.plugin) }}</div>
            <div class="note" v-if="row.plugin.notes">{{ row.plugin.notes }}</div>
          </div>
          <div v-if="!row.plugin.builtin && directory.local" class="btn-row">
            <button v-if="row.previous" class="btn small" :disabled="busy" @click="ask(row, 'restore')">恢复到 {{ row.previous }}</button>
            <button class="btn small" :disabled="busy" @click="ask(row, row.enabled ? 'disable' : 'enable')">{{ row.enabled ? '停用' : '启用' }}</button>
          </div>
        </article>
      </section>
    </template>
    <ProjectDialog v-if="dialog" :title="dialog.label + '插件'" :action="'确认' + dialog.label" :danger="dialog.body.action === 'disable'"
      :busy="busy" :error="error" @submit="apply" @close="dialog = null; error = ''">
      <strong>{{ dialog.plugin.name }} · {{ dialog.plugin.id }}</strong>
      <div>{{ dialog.from || '首次安装' }}<template v-if="dialog.to"> → {{ dialog.to }}</template>　·　操作后{{ dialog.enabled ? '启用' : '停用' }}</div>
      <template v-if="dialog.body.action === 'install'">
        <div><span class="badge ok">签名及平台兼容性校验通过</span></div>
        <div>适配车型　{{ models(dialog.plugin) }} · 顶板上表面</div>
        <p class="note">{{ dialog.plugin.notes || '未填写更新说明' }}</p>
      </template>
      <p>变更影响此平台的所有项目，保留各车已保存的变量绑定。已打开的场景需刷新插件目录。{{ dialog.enabled ? '请核对变量和实际安装条件。' : '停用后该负载将无法载入。' }}</p>
    </ProjectDialog>
  </div>
</template>

<style scoped>
.plugins { overflow-wrap: anywhere }
.card-head, .banner { flex-wrap: wrap }
.issues { display: grid; grid-template-columns: minmax(0,1fr); gap: 6px }
article { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 12px; padding: 16px 18px }
article + article { border-top: 1px solid var(--line-2) }
article > div { min-width: 0 }
.hint, article .note { margin-top: 5px }
.note { white-space: pre-line; color: var(--text-2); font-size: 13px }
.mono { font-size: 12px; user-select: all; color: var(--text-2) }
</style>
