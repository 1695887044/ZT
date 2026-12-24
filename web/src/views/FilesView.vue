<template>
  <div class="files-page">
    <div class="stat-grid">
      <div class="stat">
        <span>在线设备</span>
        <b>{{ overview ? `${overview.onlineCount} / ${overview.deviceCount}` : '—' }}</b>
        <em>采集服务连接状态</em>
      </div>
      <div class="stat">
        <span>报文文件</span>
        <b>{{ overview ? overview.fileCount : '—' }}</b>
        <em>小时分段 · 保留 {{ overview ? fmtDays(overview.retentionDays) : '—' }}</em>
      </div>
      <div class="stat">
        <span>原始报文占用</span>
        <b>{{ overview ? fmtBytes(overview.totalBytes) : '—' }}</b>
        <em>单机上限 {{ overview ? fmtMB(overview.maxStorageMBPerDevice) : '—' }}</em>
      </div>
      <div class="stat">
        <span>磁盘剩余</span>
        <b>{{ overview && overview.diskTotalBytes ? fmtBytes(overview.diskFreeBytes) : '—' }}</b>
        <em>{{ overview && overview.diskTotalBytes ? '总容量 ' + fmtBytes(overview.diskTotalBytes) : '磁盘信息不可用' }}</em>
      </div>
      <div class="stat">
        <span>最早文件</span>
        <b class="small">{{ overview && overview.oldestTs ? fmtDateTime(overview.oldestTs) : '—' }}</b>
        <em>{{ overview ? '保留目录 ' + overview.rawDir : '—' }}</em>
      </div>
      <div class="stat">
        <span>最新报文</span>
        <b class="small">{{ overview && overview.newestTs ? fmtDateTime(overview.newestTs) : '—' }}</b>
        <em>按文件最后写入统计</em>
      </div>
    </div>

    <div class="files-grid">
      <div class="card dir-card">
        <div class="card-head">
          <h3>设备目录</h3>
          <span v-if="loading" class="badge muted">扫描中</span>
          <button class="btn small ghost" style="margin-left: auto" :disabled="loading" @click="loadOverview()">刷新</button>
        </div>
        <div class="dev-search">
          <input v-model="deviceQuery" placeholder="搜索车号 / 名称 / IP" />
        </div>
        <div class="dir-list">
          <button
            v-for="g in filteredDevices"
            :key="g.deviceKey"
            class="dir-item"
            :class="{ active: g.deviceKey === selectedKey }"
            @click="selectGroup(g.deviceKey)"
          >
            <span class="dir-line">
              <span class="dot" :class="g.online ? 'on' : 'off'" :title="g.online ? '在线' : '离线'"></span>
              <span class="dir-name">{{ deviceTitle(g) }}</span>
              <span class="badge" :class="g.fileCount ? 'blue' : 'muted'">{{ g.fileCount }} 文件</span>
            </span>
            <span class="dir-sub mono">{{ deviceSub(g) }}</span>
            <span class="dir-sub">
              {{ fmtBytes(g.totalBytes) }} · {{ g.lastFrameAt ? '最后 ' + fmtTimeShort(g.lastFrameAt) : '尚未上报' }}
            </span>
            <span class="dir-tags">
              <span v-if="g.isLocal" class="badge muted">本机</span>
              <span v-if="g.isUnknown" class="badge warn">未识别</span>
              <span v-if="g.bound" class="badge ok">已绑定</span>
              <span v-if="g.protocolName" class="badge muted">{{ g.protocolName }}</span>
            </span>
          </button>
          <div v-if="!loading && !filteredDevices.length" class="empty" style="padding: 24px">
            没有匹配的设备<br />等待小车上报后自动生成文件
          </div>
          <div v-if="loading && !devices.length" class="empty" style="padding: 24px">正在扫描设备目录…</div>
        </div>
      </div>

      <div class="detail-col">
        <div class="card">
          <div class="card-head">
            <h3>报文文件<template v-if="selectedGroup"> · {{ selectedGroup.name }}</template></h3>
            <span v-if="selectedGroup" class="badge" :class="selectedGroup.online ? 'ok' : 'muted'">
              {{ selectedGroup.online ? '在线' : '离线' }}
            </span>
            <span v-if="selectedGroup && selectedGroup.remoteIp" class="badge muted mono">{{ selectedGroup.remoteIp }}</span>
            <span class="spacer"></span>
            <span v-if="statsLoading" class="badge muted">统计文件条数中…</span>
            <span class="hint">行格式：[时间戳] + 原始 HEX</span>
          </div>
          <div class="table-wrap" style="border: 0; border-radius: 0 0 16px 16px">
            <table class="files-table">
              <thead>
                <tr>
                  <th>文件名</th>
                  <th style="width: 88px">大小</th>
                  <th style="width: 78px">条数</th>
                  <th style="width: 118px">首条时间</th>
                  <th style="width: 118px">末条时间</th>
                  <th style="width: 104px">状态</th>
                  <th style="width: 132px">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="f in currentFiles"
                  :key="f.name"
                  :class="{ 'frame-row selected': activeFile && activeFile.name === f.name }"
                >
                  <td class="mono file-name-cell" :title="f.name">{{ fileLabel(f) }}</td>
                  <td class="mono">{{ fmtBytes(f.sizeBytes) }}</td>
                  <td class="mono">{{ statFor(f)?.lines ?? '—' }}</td>
                  <td class="mono small">{{ fmtCell(statFor(f)?.firstTs ?? f.firstTs) }}</td>
                  <td class="mono small">{{ fmtCell(statFor(f)?.lastTs ?? f.lastTs) }}</td>
                  <td>
                    <span class="badge" :class="statusOf(f).cls">{{ statusOf(f).text }}</span>
                  </td>
                  <td>
                    <div class="btn-row row-actions">
                      <button class="btn small ghost" @click="openFile(f)">查看</button>
                      <a class="btn small" :href="fileDownloadUrl(selectedKey, f.name)">下载</a>
                    </div>
                  </td>
                </tr>
                <tr v-if="!currentFiles.length">
                  <td colspan="7"><div class="empty" style="padding: 26px">该设备目录下暂无报文文件</div></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="page" class="card viewer-card">
          <div class="card-head viewer-head">
            <h3 class="file-title mono">{{ page.name }}</h3>
            <span class="badge blue">{{ fmtBytes(page.sizeBytes) }}</span>
            <span class="badge">{{ page.totalLines }} 行</span>
            <span v-if="page.isLive && follow" class="badge ok">实时跟随</span>
            <span v-else-if="page.isLive" class="badge warn">仍在写入</span>
            <span class="spacer"></span>
            <button class="btn small ghost" @click="closeViewer">收起</button>
          </div>

          <div class="viewer-toolbar">
            <div class="seg">
              <button :class="{ active: viewMode === 'hex' }" @click="viewMode = 'hex'">HEX</button>
              <button :class="{ active: viewMode === 'text' }" @click="viewMode = 'text'">文本</button>
              <button :class="{ active: viewMode === 'parse' }" @click="viewMode = 'parse'">解析</button>
            </div>
            <input
              v-model="searchQuery"
              class="search-input"
              placeholder="搜索 HEX / 文本，回车执行（后端全文件扫描）"
              @keyup.enter="doSearch"
            />
            <button class="btn small" :disabled="!searchQuery.trim()" @click="doSearch">搜索</button>
            <button v-if="searchResult" class="btn small ghost" @click="clearSearch">清除</button>
            <span class="spacer"></span>
            <label class="follow-toggle">
              <input v-model="follow" type="checkbox" /> 自动刷新
            </label>
          </div>

          <div v-if="searchResult" class="search-panel">
            <div class="search-summary">
              <span>匹配 <b>{{ searchResult.matches.length }}</b> 条{{ searchResult.truncated ? '（已截断）' : '' }}，扫描 {{ searchResult.scanned }} 行</span>
              <span v-if="hitList.length" class="search-nav">
                <button class="btn small ghost" :disabled="hitIndex <= 0" @click="stepHit(-1)">上一条</button>
                <span class="hit-pos">{{ hitIndex + 1 }} / {{ hitList.length }}</span>
                <button class="btn small ghost" :disabled="hitIndex >= hitList.length - 1" @click="stepHit(1)">下一条</button>
              </span>
              <span class="spacer"></span>
              <span class="search-legend">
                <span class="legend-chip"><i class="sw sw-hex"></i>HEX 命中</span>
                <span class="legend-chip"><i class="sw sw-text"></i>文本命中</span>
              </span>
            </div>
            <div ref="searchResultsRef" class="search-results">
              <div
                v-for="(hit, i) in hitList"
                :key="hit.number"
                class="hit-card"
                :class="{ active: i === hitIndex }"
                @click="gotoHit(i)"
              >
                <div class="hit-head">
                  <span class="hit-line">#{{ hit.number }}</span>
                  <span class="hit-time">{{ hit.timeText }}</span>
                  <span class="spacer"></span>
                  <button class="hit-copy" @click.stop="copyHit(hit)">复制 HEX</button>
                </div>
                <div class="hit-body">
                  <div v-if="hit.textOnly" class="hit-row text-hit">
                    <span class="hit-k">文本</span>
                    <code class="hit-code"><span
                      v-for="(seg, si) in hit.textSegs"
                      :key="si"
                      :class="{ 'hit-mark': seg.mark }"
                    >{{ seg.text }}</span></code>
                  </div>
                  <div v-if="hit.hexSegs.length" class="hit-row">
                    <span class="hit-k">HEX</span>
                    <code class="hit-code"><span
                      v-for="(seg, si) in hit.hexSegs"
                      :key="si"
                      :class="{ 'hit-mark': seg.mark }"
                    >{{ seg.text }}</span></code>
                  </div>
                  <div v-if="!hit.hexSegs.length && !hit.textOnly" class="hit-row">
                    <span class="hit-k">HEX</span>
                    <code class="hit-code">{{ hit.hex }}</code>
                  </div>
                  <div v-if="hit.textSegs.length && !hit.textOnly" class="hit-row text-hit">
                    <span class="hit-k">文本</span>
                    <code class="hit-code"><span
                      v-for="(seg, si) in hit.textSegs"
                      :key="si"
                      :class="{ 'hit-mark': seg.mark }"
                    >{{ seg.text }}</span></code>
                  </div>
                </div>
              </div>
              <div v-if="!hitList.length" class="empty" style="padding: 20px">没有匹配内容</div>
            </div>
          </div>

          <template v-else>
            <div class="pager">
              <button class="btn small ghost" :disabled="page.offset <= 0" @click="gotoPage(0)">首页</button>
              <button class="btn small ghost" :disabled="page.offset <= 0" @click="prevPage">上一页</button>
              <span class="pager-info">
                第 {{ page.offset + 1 }}–{{ pageEnd }} 行 / 共 {{ page.totalLines }} 行
              </span>
              <span v-if="viewMode === 'parse'" class="pager-hint">↑ / ↓ 切换行（页首 / 页尾自动翻页）</span>
              <button class="btn small ghost" :disabled="pageEnd >= page.totalLines" @click="nextPage">下一页</button>
              <button class="btn small ghost" @click="gotoTail">最新</button>
              <span class="spacer"></span>
              <input v-model.number="jumpLine" class="jump-input" type="number" min="1" placeholder="跳转行号" @keyup.enter="jumpTo" />
              <button class="btn small ghost" @click="jumpTo">跳转</button>
              <select v-model.number="pageSize" class="page-size" @change="reloadPage">
                <option :value="100">100 行/页</option>
                <option :value="200">200 行/页</option>
                <option :value="500">500 行/页</option>
              </select>
            </div>

            <div ref="viewerRef" class="viewer-body" :class="{ 'text-mode': viewMode === 'text' }">
              <div
                v-for="line in page.lines"
                :key="line.number"
                class="log-line"
                :class="{ selected: selectedLine === line.number }"
                :data-line="line.number"
                @click="viewMode === 'parse' ? parseLine(line) : (selectedLine = line.number)"
              >
                <span class="ln">{{ line.number }}</span>
                <span class="lt">{{ lineTime(line) }}</span>
                <code v-if="viewMode === 'text'" class="ascii">{{ line.text }}</code>
                <code v-else class="hex">{{ line.hex }}</code>
                <span v-if="viewMode === 'parse'" class="parse-cell">
                  <button class="btn small ghost" @click.stop="parseLine(line)">解析</button>
                </span>
              </div>
              <div v-if="!page.lines.length" class="empty" style="padding: 24px">该文件暂无内容</div>
            </div>
          </template>

          <div v-if="parseResult" class="parse-panel">
            <div class="parse-head">
              <h4>第 {{ parseResult.line }} 行解析 · {{ parseResult.protocolName || '未知协议' }}</h4>
              <span class="badge" :class="parseResult.error ? 'warn' : 'ok'">
                {{ parseResult.error || `${parseResult.frameCount} 帧` }}
              </span>
              <span class="spacer"></span>
              <button class="btn small ghost" @click="parseResult = null">收起</button>
            </div>
            <div class="parse-hex mono">{{ parseResult.hex }}</div>
            <div v-for="(frame, fi) in parseResult.frames" :key="fi" class="frame-block">
              <div class="frame-title">
                <b>帧 {{ fi + 1 }}</b>
                <span>{{ frame.templateName || '未匹配模板' }}</span>
                <span class="badge muted">{{ frame.length }} B</span>
                <span v-if="frame.crcStatus" class="badge" :class="frame.crcStatus === 'ok' ? 'ok' : 'err'">
                  CRC {{ frame.crcStatus }}
                </span>
                <span v-if="frame.deviceIdText" class="badge blue">设备 {{ frame.deviceIdText }}</span>
              </div>
              <div v-if="frame.errors && frame.errors.length" class="parse-errors">{{ frame.errors.join('；') }}</div>
              <table class="fields-table parse-fields">
                <thead>
                  <tr>
                    <th style="width: 150px">字段</th>
                    <th style="width: 64px">偏移</th>
                    <th style="width: 168px">原始值</th>
                    <th>解析值 / 说明</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(field, i) in frame.fields" :key="i">
                    <td>{{ field.name }}</td>
                    <td class="mono">{{ field.offset }}</td>
                    <td class="mono small">{{ field.rawHex }}</td>
                    <td>
                      <template v-if="field.missing"><span class="badge warn">缺字节</span></template>
                      <template v-else>
                        <span v-if="field.num != null" class="mono">{{ field.num }}</span>
                        <span v-if="field.note" class="field-note">{{ field.note }}</span>
                        <span v-if="!field.note && field.num == null" class="mono">{{ field.rawHex }}</span>
                      </template>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="!parseResult.frames.length" class="empty" style="padding: 18px">
              未能按协议模板解析，请切到 HEX/文本视图核对原始报文
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { get, fileDownloadUrl, fmtBytes, fmtTimeShort } from '../api'
import { showToast } from '../store'

const overview = ref(null)
const devices = ref([])
const selectedKey = ref('')
const deviceQuery = ref('')
const loading = ref(false)
const statsLoading = ref(false)

const page = ref(null)
const activeFile = ref(null)
const viewMode = ref('hex')
const searchQuery = ref('')
const searchResult = ref(null)
const hitIndex = ref(0)
const searchResultsRef = ref(null)
const follow = ref(false)
const parseResult = ref(null)
const selectedLine = ref(null)
const jumpLine = ref('')
const pageSize = ref(200)
const viewerRef = ref(null)

const fileStats = ref({})
const statsLoadedKeys = new Set()
let followTimer = null
let overviewTimer = null

const selectedGroup = computed(() => devices.value.find(g => g.deviceKey === selectedKey.value) || null)
const currentFiles = computed(() => selectedGroup.value?.files || [])
const filteredDevices = computed(() => {
  const q = deviceQuery.value.trim().toLowerCase()
  if (!q) return devices.value
  return devices.value.filter(g =>
    g.deviceKey.toLowerCase().includes(q) ||
    (g.name || '').toLowerCase().includes(q) ||
    (g.remoteIp || '').includes(q))
})

function deviceTitle(g) {
  if (g.bound || g.isLocal || g.isUnknown) return g.name
  return /^\d+$/.test(g.name || '') ? `车号 ${g.name}` : (g.name || g.deviceKey)
}

function deviceSub(g) {
  if (g.remoteIp) return g.remoteIp
  if (g.isLocal) return '本机回环地址'
  if (g.deviceKey !== g.name) return `键 ${g.deviceKey}`
  return '无 IP 记录'
}

function fileLabel(f) {
  const prefix = `${selectedKey.value}_`
  return f.name.startsWith(prefix) ? f.name.slice(prefix.length) : f.name
}

function lineTime(line) {
  const text = line.timeText || ''
  return text.length > 11 ? text.slice(11) : text
}

const pageEnd = computed(() => {
  if (!page.value) return 0
  return page.value.offset + page.value.lines.length
})

const fileGaps = computed(() => {
  const map = {}
  const arr = currentFiles.value
    .map(f => ({ name: f.name, first: statFor(f)?.firstTs, last: statFor(f)?.lastTs }))
    .filter(f => f.first && f.last)
    .sort((a, b) => a.first - b.first)
  for (let i = 1; i < arr.length; i++) {
    const gapMs = arr[i].first - arr[i - 1].last
    if (gapMs > 120000) map[arr[i].name] = Math.round(gapMs / 60000)
  }
  return map
})

function statKey(name) {
  return `${selectedKey.value}::${name}`
}

function statFor(f) {
  return fileStats.value[statKey(f.name)] || null
}

function statusOf(f) {
  if (f.isLive) return { text: '写入中', cls: 'ok' }
  const gap = fileGaps.value[f.name]
  if (gap) return { text: `断流 ${gap} 分`, cls: 'warn' }
  return { text: '已结束', cls: 'muted' }
}

function fmtDateTime(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function fmtCell(ms) {
  return ms ? fmtDateTime(ms) : '—'
}

function fmtDays(days) {
  if (days == null) return '—'
  return Number(days).toFixed(days % 1 ? 1 : 0) + ' 天'
}

function fmtMB(mb) {
  if (mb == null) return '—'
  return Number(mb).toFixed(0) + ' MB'
}

async function loadOverview(silent = false) {
  if (!silent) loading.value = true
  try {
    const data = await get('/api/files')
    overview.value = data
    devices.value = data.devices || []
    // 保留已加载的文件统计，避免刷新页面时重新扫描
    for (const g of devices.value) {
      if (statsLoadedKeys.has(g.deviceKey)) {
        g.statsLoaded = true
        g.firstTs = null
        g.lastTs = null
        for (const f of g.files) {
          const st = fileStats.value[`${g.deviceKey}::${f.name}`]
          if (!st) continue
          f.lines = st.lines
          f.firstTs = st.firstTs
          f.lastTs = st.lastTs
          if (st.firstTs && (!g.firstTs || st.firstTs < g.firstTs)) g.firstTs = st.firstTs
          if (st.lastTs && (!g.lastTs || st.lastTs > g.lastTs)) g.lastTs = st.lastTs
        }
      }
    }
    if (!devices.value.some(g => g.deviceKey === selectedKey.value)) {
      const first = devices.value[0]?.deviceKey || ''
      if (first) selectGroup(first)
      else {
        selectedKey.value = ''
        closeViewer()
      }
    }
  } catch (e) {
    if (!silent) showToast('加载报文文件失败：' + e.message)
  } finally {
    loading.value = false
  }
}

async function loadDeviceStats(key) {
  if (!key || statsLoadedKeys.has(key)) return
  statsLoading.value = true
  try {
    const list = await get(`/api/files/stats?deviceKey=${encodeURIComponent(key)}`)
    const next = { ...fileStats.value }
    for (const st of list) {
      next[`${key}::${st.name}`] = st
    }
    fileStats.value = next
    statsLoadedKeys.add(key)
    const g = devices.value.find(x => x.deviceKey === key)
    if (g) {
      g.statsLoaded = true
      for (const f of g.files) {
        const st = next[`${key}::${f.name}`]
        if (!st) continue
        f.lines = st.lines
        f.firstTs = st.firstTs
        f.lastTs = st.lastTs
      }
    }
  } catch (e) {
    showToast('统计文件条数失败：' + e.message)
  } finally {
    statsLoading.value = false
  }
}

function selectGroup(key) {
  if (selectedKey.value !== key) {
    selectedKey.value = key
    closeViewer()
  }
  loadDeviceStats(key)
}

function stopFollow() {
  if (followTimer) {
    clearInterval(followTimer)
    followTimer = null
  }
}

function startFollow() {
  stopFollow()
  if (!page.value) return
  followTimer = setInterval(() => {
    if (follow.value && page.value && !searchResult.value) loadPage({ tail: true, silent: true })
  }, 2000)
}

watch(follow, (enabled) => {
  if (enabled) {
    if (page.value && pageEnd.value < page.value.totalLines) {
      loadPage({ tail: true })
    } else {
      startFollow()
      nextTick(scrollToBottom)
    }
  } else {
    stopFollow()
  }
})

function scrollToBottom() {
  if (viewerRef.value) viewerRef.value.scrollTop = viewerRef.value.scrollHeight
}

async function openFile(f) {
  closeViewer(false)
  activeFile.value = f
  follow.value = !!f.isLive
  await loadPage({ tail: true })
}

async function loadPage(opts = {}) {
  if (!activeFile.value || !selectedKey.value) return
  try {
    const params = new URLSearchParams({
      deviceKey: selectedKey.value,
      name: activeFile.value.name,
      limit: String(pageSize.value)
    })
    if (opts.tail) params.set('tail', 'true')
    else params.set('offset', String(opts.offset ?? 0))

    const res = await get('/api/files/page?' + params.toString())
    page.value = res
    // 复用分页结果更新该文件统计，避免再扫一遍
    const st = fileStats.value[statKey(res.name)] || {}
    fileStats.value = {
      ...fileStats.value,
      [statKey(res.name)]: {
        ...st,
        name: res.name,
        sizeBytes: res.sizeBytes,
        lines: res.totalLines,
        firstTs: res.firstTs ?? st.firstTs ?? null,
        lastTs: res.lastTs ?? st.lastTs ?? null
      }
    }
    const g = devices.value.find(x => x.deviceKey === selectedKey.value)
    const f = g?.files.find(x => x.name === res.name)
    if (f) {
      f.lines = res.totalLines
      f.firstTs = res.firstTs ?? f.firstTs
      f.lastTs = res.lastTs ?? f.lastTs
    }
    if (opts.tail) nextTick(scrollToBottom)
    if (opts.tail && follow.value) startFollow()
  } catch (e) {
    if (!opts.silent) showToast('读取文件失败：' + e.message)
  }
}

function closeViewer(resetFile = true) {
  stopFollow()
  page.value = null
  searchResult.value = null
  parseResult.value = null
  selectedLine.value = null
  jumpLine.value = ''
  if (resetFile) {
    follow.value = false
    activeFile.value = null
  }
}

function gotoPage(offset) {
  follow.value = false
  searchResult.value = null
  loadPage({ offset })
}

function prevPage() {
  if (!page.value) return
  gotoPage(Math.max(0, page.value.offset - pageSize.value))
}

function nextPage() {
  if (!page.value) return
  gotoPage(page.value.offset + pageSize.value)
}

function gotoTail() {
  searchResult.value = null
  follow.value = true
  loadPage({ tail: true })
}

function reloadPage() {
  if (!page.value) return
  loadPage({ offset: page.value.offset })
}

function jumpTo() {
  const n = Number(jumpLine.value)
  if (!Number.isFinite(n) || n < 1) return
  gotoLine(n)
}

function gotoLine(n, keepSearch = false) {
  follow.value = false
  if (!keepSearch) searchResult.value = null
  selectedLine.value = n
  loadPage({ offset: Math.max(0, n - 1) }).then(() => {
    nextTick(() => {
      const el = viewerRef.value?.querySelector(`[data-line="${n}"]`)
      if (el) el.scrollIntoView({ block: 'center' })
    })
  })
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 把一行 HEX 文本按查询切段；匹配是忽略大小写、忽略空白的（和后端一致）
function splitHexSegments(hex, query) {
  const text = hex || ''
  const compact = new stringOf(text).replace(/[^0-9a-fA-F]/g, '')
  const q = (query || '').replace(/[^0-9a-fA-F]/g, '')
  if (!q) return [{ text, mark: false }]
  const lower = compact.toLowerCase()
  const qLower = q.toLowerCase()
  // 在去空白的串上找匹配位置，再映射回原串索引
  const map = []
  for (let i = 0; i < text.length; i++) {
    if (/[0-9a-fA-F]/.test(text[i])) map.push(i)
  }
  const segs = []
  let pos = 0
  let from = 0
  while (true) {
    const hit = lower.indexOf(qLower, from)
    if (hit < 0) break
    const start = map[hit]
    const end = map[hit + q.length - 1] + 1
    if (start > pos) segs.push({ text: text.slice(pos, start), mark: false })
    segs.push({ text: text.slice(start, end), mark: true })
    pos = end
    from = hit + q.length
  }
  if (pos < text.length) segs.push({ text: text.slice(pos), mark: false })
  return segs
}

function stringOf(v) { return v == null ? '' : String(v) }

function splitTextSegments(text, query) {
  const src = text || ''
  const q = (query || '').trim()
  if (!q) return [{ text: src, mark: false }]
  const re = new RegExp(escapeRegExp(q), 'gi')
  const segs = []
  let pos = 0
  let m
  while ((m = re.exec(src)) !== null) {
    if (m.index > pos) segs.push({ text: src.slice(pos, m.index), mark: false })
    segs.push({ text: m[0], mark: true })
    pos = m.index + m[0].length
    if (m[0].length === 0) re.lastIndex++
  }
  if (pos < src.length) segs.push({ text: src.slice(pos), mark: false })
  return segs
}

// 给每条命中预先切好 HEX/文本两套高亮分段，避免模板里反复计算
const hitList = computed(() => {
  const matches = searchResult.value?.matches || []
  const q = searchResult.value?.query || ''
  return matches.map(hit => {
    const hexSegs = splitHexSegments(hit.hex, q)
    const textSegs = splitTextSegments(hit.text, q)
    const hexHit = hexSegs.some(s => s.mark)
    const textHit = textSegs.some(s => s.mark)
    return {
      ...hit,
      hexSegs: hexHit ? hexSegs : [],
      textSegs: textHit ? textSegs : [],
      textOnly: textHit && !hexHit
    }
  })
})

function stepHit(delta) {
  if (!hitList.value.length) return
  const next = Math.min(hitList.value.length - 1, Math.max(0, hitIndex.value + delta))
  hitIndex.value = next
  nextTick(() => {
    const card = searchResultsRef.value?.querySelectorAll('.hit-card')[next]
    if (card) card.scrollIntoView({ block: 'nearest' })
  })
}

function gotoHit(i) {
  hitIndex.value = i
  const hit = hitList.value[i]
  if (hit) gotoLine(hit.number, true)
}

function copyHit(hit) {
  const text = hit.hex || ''
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => showToast('已复制该行 HEX')).catch(() => {})
  else showToast('复制失败：浏览器不支持剪贴板')
}

async function doSearch() {
  const q = searchQuery.value.trim()
  if (!q) {
    clearSearch()
    return
  }
  if (!activeFile.value) return
  follow.value = false
  try {
    const res = await get(
      `/api/files/search?deviceKey=${encodeURIComponent(selectedKey.value)}&name=${encodeURIComponent(activeFile.value.name)}&q=${encodeURIComponent(q)}&limit=200`
    )
    searchResult.value = res
    hitIndex.value = 0
  } catch (e) {
    showToast('搜索失败：' + e.message)
  }
}

function clearSearch() {
  searchResult.value = null
  searchQuery.value = ''
  hitIndex.value = 0
}

async function parseLine(line) {
  if (!activeFile.value) return
  selectedLine.value = line.number
  try {
    const res = await get(
      `/api/files/parse?deviceKey=${encodeURIComponent(selectedKey.value)}&name=${encodeURIComponent(activeFile.value.name)}&line=${line.number}`
    )
    parseResult.value = res
  } catch (e) {
    showToast('解析失败：' + e.message)
  }
}

// 选中一行并解析，同时把它滚进可视区（block: 'nearest' 不做多余滚动）
async function selectAndParse(line) {
  selectedLine.value = line.number
  await parseLine(line)
  await nextTick()
  const el = viewerRef.value?.querySelector(`[data-line="${line.number}"]`)
  if (el) el.scrollIntoView({ block: 'nearest' })
}

// 解析模式下 ↑ / ↓ 逐行切换；当前页首行再往上、末行再往下时自动翻页
async function moveSelection(delta) {
  const p = page.value
  if (!p || !p.lines.length) return
  const first = p.lines[0].number
  const last = p.lines[p.lines.length - 1].number
  let target = selectedLine.value
  if (target == null || target < first || target > last) target = delta > 0 ? first : last
  else target += delta

  if (target < first) {
    if (p.offset <= 0) return
    follow.value = false
    searchResult.value = null
    await loadPage({ offset: Math.max(0, p.offset - pageSize.value) })
    const prev = page.value?.lines || []
    if (prev.length) await selectAndParse(prev[prev.length - 1])
    return
  }
  if (target > last) {
    if (pageEnd.value >= p.totalLines) return
    follow.value = false
    searchResult.value = null
    await loadPage({ offset: p.offset + pageSize.value })
    const next = page.value?.lines || []
    if (next.length) await selectAndParse(next[0])
    return
  }
  const line = p.lines.find(x => x.number === target)
  if (line) await selectAndParse(line)
}

function onViewerKeydown(e) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  if (viewMode.value !== 'parse' || !page.value) return
  if (e.ctrlKey || e.altKey || e.metaKey) return
  const t = e.target
  const tag = t?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return
  if (document.querySelector('.modal-mask')) return
  e.preventDefault()
  moveSelection(e.key === 'ArrowDown' ? 1 : -1)
}

onMounted(() => {
  loadOverview()
  overviewTimer = setInterval(() => loadOverview(true), 20000)
  window.addEventListener('keydown', onViewerKeydown)
})

onBeforeUnmount(() => {
  stopFollow()
  window.removeEventListener('keydown', onViewerKeydown)
  if (overviewTimer) clearInterval(overviewTimer)
})
</script>

<style scoped>
.files-page { display: flex; flex-direction: column; gap: 14px; }

.stat-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.row-actions { flex-wrap: nowrap; gap: 6px; }
.row-actions .btn.small { padding: 0 8px; }
.stat {
  display: flex; flex-direction: column; gap: 3px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}
.stat span { font-size: 11.5px; color: var(--muted); }
.stat b { font-size: 20px; font-weight: 650; color: var(--text); line-height: 1.2; }
.stat b.small { font-size: 13.5px; font-weight: 600; }
.stat em { font-style: normal; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.files-grid { grid-template-columns: 300px minmax(0, 1fr); }
.dir-card .card-head { gap: 8px; }
.dev-search { padding: 0 10px 8px; }
.dev-search input { width: 100%; }

.dir-item { display: flex; flex-direction: column; align-items: stretch; gap: 3px; padding: 9px 10px; }
.dir-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dir-name { font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dir-sub { font-size: 11px; color: var(--muted); font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dir-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.dir-item.active .dir-name { color: var(--accent-text); }
.dir-item.active .dir-sub { color: var(--accent-text); opacity: 0.75; }
.dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.dot.on { background: var(--ok-text, #16a34a); box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.14); }
.dot.off { background: var(--line-strong, #94a3b8); }

.detail-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.file-title { font-size: 13px; font-weight: 600; }
.small { font-size: 11.5px; }
.files-table { table-layout: fixed; width: 100%; min-width: 700px; }
.files-table .file-name-cell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.viewer-head { flex-wrap: wrap; }
.viewer-toolbar {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 0 12px 10px;
}
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.seg button {
  border: 0; background: transparent; padding: 5px 12px; font-size: 12px; color: var(--muted);
  border-right: 1px solid var(--line);
}
.seg button:last-child { border-right: 0; }
.seg button.active { background: var(--accent-soft); color: var(--accent-text); font-weight: 600; }
.search-input { flex: 1; min-width: 220px; }
.follow-toggle { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text-2); white-space: nowrap; }

.viewer-body {
  max-height: 520px; overflow: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
  margin: 0 12px 12px;
  background: var(--file-viewer-bg);
  color: var(--file-viewer-text);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
}
.log-line {
  display: grid;
  grid-template-columns: 62px 100px minmax(0, 1fr) auto;
  gap: 8px;
  padding: 2px 10px;
  white-space: nowrap;
  cursor: default;
}
.log-line:hover { background: var(--file-viewer-hover); }
.log-line.selected { background: var(--file-viewer-sel); box-shadow: inset 3px 0 0 var(--accent); }
.viewer-body code { background: transparent; border: 0; border-radius: 0; padding: 0; color: inherit; font-size: 12px; }
.ln { color: var(--file-viewer-muted); text-align: right; user-select: none; }
.lt { color: var(--file-viewer-muted); font-size: 11px; }
.hex { white-space: pre-wrap; word-break: break-all; }
.ascii { white-space: pre-wrap; word-break: break-all; }
.text-mode .log-line { grid-template-columns: 62px 100px minmax(0, 1fr); }
.parse-cell { display: flex; align-items: center; }
.viewer-body .empty { color: var(--file-viewer-muted); }

.pager {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 0 12px 8px;
}
.pager-info { font-size: 12px; color: var(--muted); }
.pager-hint { font-size: 11.5px; color: var(--muted); opacity: 0.85; }
.jump-input { width: 96px; }
.page-size { width: auto; }

.search-panel {
  margin: 0 12px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--file-viewer-bg);
  color: var(--file-viewer-text);
  overflow: hidden;
}
.search-summary {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 8px 12px; font-size: 12px; color: var(--file-viewer-text);
  border-bottom: 1px solid var(--line);
}
.search-summary b { color: var(--file-viewer-text); }
.search-nav { display: inline-flex; align-items: center; gap: 6px; }
.hit-pos { font-size: 11.5px; opacity: 0.75; font-variant-numeric: tabular-nums; }
.search-legend { display: inline-flex; align-items: center; gap: 10px; font-size: 11px; opacity: 0.8; }
.legend-chip { display: inline-flex; align-items: center; gap: 4px; }
.sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.sw-hex { background: #f59e0b; }
.sw-text { background: #10b981; }

.search-results { max-height: 460px; overflow-y: auto; padding: 6px; }
.hit-card {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 7px 9px;
  margin-bottom: 6px;
  background: var(--file-viewer-hover);
  cursor: pointer;
}
.hit-card:hover { border-color: var(--accent-border); background: var(--file-viewer-sel); }
.hit-card.active { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent-border); }
.hit-head { display: flex; align-items: center; gap: 8px; font-size: 11.5px; margin-bottom: 4px; }
.hit-line { font-family: var(--font-mono); color: var(--accent-text); font-weight: 600; }
.hit-time { font-family: var(--font-mono); color: var(--file-viewer-muted); }
.hit-copy {
  border: 1px solid var(--line-strong); background: transparent; color: var(--file-viewer-text);
  font-size: 11px; border-radius: 5px; padding: 1px 7px; cursor: pointer;
}
.hit-copy:hover { background: var(--file-viewer-sel); }
.hit-row { display: flex; gap: 8px; align-items: flex-start; }
.hit-k { flex: 0 0 34px; font-size: 10.5px; color: var(--file-viewer-muted); padding-top: 2px; }
.hit-code {
  flex: 1; min-width: 0;
  font-family: var(--font-mono); font-size: 12px; line-height: 1.65;
  white-space: pre-wrap; word-break: break-all; color: var(--file-viewer-text);
}
.hit-mark {
  background: var(--hit-hex-bg, #fde68a);
  color: var(--hit-hex-fg, #7c2d12);
  border-radius: 2px;
  padding: 0 1px;
  box-shadow: 0 0 0 1px var(--hit-hex-ring, #f59e0b);
  font-weight: 700;
}
.hit-row.text-hit .hit-mark {
  background: var(--hit-text-bg, #a7f3d0);
  color: var(--hit-text-fg, #064e3b);
  box-shadow: 0 0 0 1px var(--hit-text-ring, #10b981);
}

.parse-panel { margin: 0 12px 12px; border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
.parse-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.parse-head h4 { margin: 0; font-size: 13px; }
.parse-hex { margin: 8px 0; padding: 8px 10px; background: var(--bg-subtle); border-radius: 6px; font-size: 11.5px; white-space: pre-wrap; word-break: break-all; }
.frame-block { margin-top: 10px; }
.frame-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12.5px; }
.parse-errors { margin-top: 5px; color: var(--err-text, #dc2626); font-size: 12px; }
.parse-fields { margin-top: 6px; width: 100%; }
.parse-fields td { padding: 4px 8px; font-size: 11.5px; }
.field-note { margin-left: 6px; color: var(--muted); font-size: 11.5px; }

@media (max-width: 1180px) {
  .stat-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .files-grid { grid-template-columns: 1fr; }
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
