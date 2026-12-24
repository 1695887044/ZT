<template>
  <div class="assistant-page">
    <div class="assistant-session-bar">
      <div class="as-sessions" role="tablist" aria-label="网络助手会话">
        <div
          v-for="(s, idx) in sessions"
          :key="s.sessionId"
          class="as-session-tab"
          :class="{ active: s.sessionId === activeSessionId }"
          role="tab"
          :aria-selected="s.sessionId === activeSessionId"
          @click="selectSession(s.sessionId)"
        >
          <span class="status-dot" :class="sessionDotClass(s)"></span>
          <span class="as-session-name">通道 {{ idx + 1 }}</span>
          <span class="as-session-host">{{ sessionHost(s) }}</span>
          <button
            v-if="sessions.length > 1"
            class="as-session-close"
            type="button"
            title="关闭此通道"
            @click.stop="removeSession(s.sessionId)"
          >×</button>
        </div>
      </div>
      <button class="btn small" type="button" :disabled="!canAddSession || creatingSession" @click="createSession">
        {{ creatingSession ? '创建中…' : '+ 新建连接' }}
      </button>
      <span class="hint">最多 {{ maxSessions }} 路，各路独立连接与日志</span>
    </div>

    <div class="assistant-workspace">
    <div class="assistant-left">
      <div class="card">
        <div class="card-head">
          <h3>连接小车 / 通讯模块</h3>
          <span class="badge" :class="statusClass" style="margin-left: auto">{{ statusText }}</span>
        </div>
        <div class="card-body assistant-conn-body">
          <div class="form-grid">
            <div class="fld">
              <label>目标 IP / 主机</label>
              <input v-model="host" placeholder="192.168.1.50" :disabled="connecting" />
            </div>
            <div class="fld">
              <label>目标端口</label>
              <input v-model.number="port" type="number" min="1" max="65535" :disabled="connecting" />
            </div>
            <div class="fld span2">
              <label>接收解析协议</label>
              <select v-model="protocolId" :disabled="connecting || connected">
                <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <div class="fld span2">
              <label>落盘设备键（留空按目标 IP）</label>
              <input v-model="deviceKey" placeholder="默认使用上方目标 IP" :disabled="connecting" @change="updateOptions" />
            </div>
          </div>
          <div class="assistant-switches">
            <label class="switch-line">
              <input type="checkbox" v-model="autoReconnect" @change="updateOptions" />
              <span>断线自动重连</span>
            </label>
            <label class="switch-line">
              <input type="checkbox" v-model="recordToFile" @change="updateOptions" />
              <span>记录到报文文件与历史帧（默认关闭）</span>
            </label>
            <label class="switch-line">
              <input type="checkbox" v-model="streamRaw" @change="updateOptions" />
              <span>不切帧（原始流）：按 TCP 到达块显示，长度与抓包一致</span>
            </label>
          </div>
          <div class="btn-row">
            <button class="btn primary" :disabled="connecting" @click="connect">{{ connecting ? '连接中…' : (connected ? '重新连接' : '连接') }}</button>
            <button class="btn" :disabled="status.status === 'disconnected' && !connected" @click="disconnect">断开连接</button>
          </div>
          <p v-if="status.lastError" class="hint-line" style="color: var(--err-text); margin: 0">最近错误：{{ status.lastError }}</p>
          <p class="hint-line" style="margin: 0">
            由服务端主动连接小车或通讯模块并保持长连接；断线后按「自动重连」开关决定是否每秒重试。调试报文默认只保存在会话日志，打开落盘开关后发送和接收都会按设备键写入原始报文文件与 SQLite 历史帧。
          </p>
        </div>
      </div>
    </div>

    <div class="assistant-center">
      <div class="card assistant-log-card">
        <div class="card-head">
          <h3>收发日志</h3>
          <span class="badge" :class="connected ? 'ok' : 'muted'">
            {{ (dirFilter !== 'ALL' || keyword.trim()) ? `${filteredLogs.length} / ${logs.length}` : logs.length }} 条
          </span>
          <div class="as-filter-bar">
            <div class="as-dir-group" role="group" aria-label="方向过滤">
              <button type="button" class="as-dir-btn" :class="{ active: dirFilter === 'ALL' }" @click="dirFilter = 'ALL'">全部</button>
              <button type="button" class="as-dir-btn" :class="{ active: dirFilter === 'TX' }" @click="dirFilter = 'TX'">TX</button>
              <button type="button" class="as-dir-btn" :class="{ active: dirFilter === 'RX' }" @click="dirFilter = 'RX'">RX</button>
            </div>
            <input
              v-model="keyword"
              type="search"
              class="as-keyword-input"
              placeholder="过滤 HEX / 字段 / 模板…"
              title="按原始 HEX、解析字段、模板名或备注过滤"
            />
          </div>
          <span class="spacer"></span>
          <label class="raw-toggle" title="暂停后新报文不再自动滚动到底部；鼠标悬停在日志区也会自动暂停">
            <input type="checkbox" v-model="pauseScroll" /> 暂停滚动
          </label>
          <label class="raw-toggle"><input type="checkbox" v-model="rawOnly" /> 仅原始 HEX</label>
          <button class="btn small ghost" @click="copyLogs">复制</button>
          <button class="btn small ghost" @click="exportLogs">导出</button>
          <button class="btn small ghost" @click="clearLogs">清空</button>
        </div>
        <div class="card-body assistant-log-body">
          <div v-if="!logs.length" class="empty">
            <div class="empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 11a8 8 0 0 1 8-8" />
                <path d="M4 16a4 4 0 0 1 4-4" />
                <circle cx="5" cy="19" r="1.4" fill="currentColor" stroke="none" />
                <path d="M14 11h7" />
                <path d="M18 7l4 4-4 4" />
              </svg>
            </div>
            <b>还没有收发记录</b>
            <span>连接小车后发送一帧，或等待小车主动上报回传。</span>
          </div>
          <div v-else-if="!filteredLogs.length" class="empty">
            <b>没有匹配的收发记录</b>
            <span>调整方向或关键字过滤条件后再看。</span>
          </div>
          <div
            v-else
            ref="logBox"
            class="assistant-logs"
            @mouseenter="logHovering = true"
            @mouseleave="logHovering = false"
          >
            <div v-for="l in filteredLogs" :key="l.id" class="as-log" :class="l.direction === 'TX' ? 'tx' : 'rx'">
              <div class="as-meta">
                <span class="as-dir">{{ l.direction }}</span>
                <span class="t">{{ (l.timeText || '').slice(11) }}</span>
                <span class="as-size">{{ l.bytes }} B</span>
                <template v-if="l.parsed">
                  <span class="as-tag" :class="crcClass(l.parsed)">{{ crcText(l.parsed) }}</span>
                  <span class="as-tag blue">{{ l.parsed.templateName || l.parsed.templateId || '帧' }}</span>
                </template>
                <span v-if="l.note" class="as-note">{{ l.note }}</span>
                <button
                  v-if="!l.parsed"
                  class="as-sample-btn"
                  title="把这段字节带到「协议配置」，直接作为示例帧新建模板"
                  @click.stop="useAsSample(l)"
                >作为示例帧 →</button>
              </div>
              <div class="as-content">
                <div class="as-raw mono">{{ l.rawHex }}</div>
                <div v-if="!rawOnly && l.parsed && l.parsed.fields && l.parsed.fields.length" class="as-fields">
                  <span v-for="(f, fi) in l.parsed.fields" :key="fi" class="as-field" :class="{ missing: f.missing }">
                    <em>{{ f.name }}</em>{{ f.missing ? '—' : (f.main + (f.unit ? ' ' + f.unit : '')) }}
                  </span>
                </div>
                <div v-if="!rawOnly && l.parsed && l.parsed.errors && l.parsed.errors.length" class="as-errors">{{ l.parsed.errors.join('；') }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="card assistant-send-card">
        <div class="card-head">
          <h3>发送控制帧</h3>
          <span class="hint" style="margin-left: auto">
            {{ sendMode === 'hex' ? 'HEX，支持多行 / 空格 / 0x' : '文本，按 UTF-8 编码发送' }}
          </span>
        </div>
        <div class="card-body assistant-send-body">
          <div class="btn-row" style="margin-bottom: 8px">
            <button class="chip" :class="{ active: sendMode === 'hex' }" @click="sendMode = 'hex'">HEX</button>
            <button class="chip" :class="{ active: sendMode === 'text' }" @click="sendMode = 'text'">文本</button>
            <span class="hint" style="margin-left: auto">文本模式仅用于手动发送；周期 / 批量发送仍按 HEX</span>
          </div>
          <textarea
            v-if="sendMode === 'hex'"
            v-model="hexText"
            rows="4"
            spellcheck="false"
            class="term-area"
            placeholder="例如：C5 56 00 1A ..."
          ></textarea>
          <textarea
            v-else
            v-model="textPayload"
            rows="4"
            spellcheck="false"
            class="term-area"
            placeholder="直接输入要发送的文本，例如：AT+VERSION?"
          ></textarea>
          <div class="btn-row">
            <button class="btn primary" :disabled="sending || !connected" @click="manualSend">{{ sending ? '发送中…' : '发送' }}</button>
            <span class="spacer"></span>
            <input v-model.number="intervalMs" type="number" min="50" step="50" style="width: 100px" title="周期发送间隔（毫秒）" :disabled="periodicRunning" />
            <button class="btn" :class="{ danger: periodicRunning }" :disabled="!connected && !periodicRunning" @click="togglePeriodic">
              {{ periodicRunning ? '停止周期发送' : '开始周期发送' }}
            </button>
          </div>
          <div v-if="sendMode === 'hex'" class="btn-row">
            <button class="chip" @click="hexText = UP_FRAME">上行示例 C5 56</button>
            <button class="chip" @click="hexText = DOWN_FRAME">下行示例 D5 56</button>
            <button class="chip" @click="hexText = UP_FRAME + '\n' + DOWN_FRAME">上下行组合</button>
          </div>
          <p class="hint-line" style="margin: 0" :class="{ 'hex-invalid': sendMode === 'hex' && hexError }">
            <template v-if="sendMode === 'text'">{{ textBytes }} 字节（UTF-8）</template>
            <template v-else>
              {{ hexError || (periodicRunning
                ? `周期发送中，每 ${intervalMs} ms 一次 · 已锁定启动时的 ${periodicByteCount} 字节报文，修改输入框不影响本轮`
                : `${byteCount} 字节`) }}
            </template>
          </p>
        </div>
      </div>
    </div>

    <div class="assistant-right">
      <div class="card assistant-cmd-card">
        <div class="card-head cmd-tab-head">
          <div class="cmd-tabs" role="tablist">
            <button
              type="button"
              class="cmd-tab"
              :class="{ active: cmdTab === 'templates' }"
              role="tab"
              :aria-selected="cmdTab === 'templates'"
              @click="cmdTab = 'templates'"
            >
              命令模板<span class="cmd-tab-count">{{ templates.length }}</span>
            </button>
            <button
              type="button"
              class="cmd-tab"
              :class="{ active: cmdTab === 'commands' }"
              role="tab"
              :aria-selected="cmdTab === 'commands'"
              @click="cmdTab = 'commands'"
            >
              常用命令<span class="cmd-tab-count">{{ commands.length }}</span>
            </button>
            <button
              type="button"
              class="cmd-tab"
              :class="{ active: cmdTab === 'batch' }"
              role="tab"
              :aria-selected="cmdTab === 'batch'"
              @click="cmdTab = 'batch'"
            >
              批量发送<span class="cmd-tab-count">{{ batchItems.length }}</span>
            </button>
          </div>
          <span class="spacer"></span>
          <div class="cmd-head-actions">
            <button v-if="cmdTab === 'templates'" class="btn small" @click="templatesOpen = true">管理模板</button>
            <button v-else-if="cmdTab === 'commands'" class="btn small" @click="commonOpen = true">管理常用命令</button>
            <button class="btn small ghost" type="button" @click="transferOpen = true">导入</button>
            <button class="btn small ghost" type="button" :disabled="!templates.length && !commands.length" @click="exportLibraryFile">导出</button>
          </div>
        </div>
        <div class="cmd-tab-hintline">
          {{ cmdTab === 'templates' ? '参数不固定 · 点击模板后填写参数再发送' : cmdTab === 'commands' ? '参数固定 · 连接后点击即可直接发送' : '勾选报文并设置每条间隔，按列表顺序逐条定时发送' }}
        </div>
        <div class="card-body assistant-cmd-body" :class="{ 'batch-body': cmdTab === 'batch' }">
          <template v-if="cmdTab === 'templates'">
            <div v-if="!templates.length" class="empty" style="padding: 18px 12px">
              还没有命令模板<br />点击右上角「管理模板」，绑定协议帧模板并配置参数
            </div>
            <div v-else class="cmd-list">
              <div v-for="t in templates" :key="t.id" class="cmd-row">
                <button class="cmd-item" @click="useTemplate(t)">
                  <span class="badge blue">模板</span>
                  <span class="cmd-item-main">
                    <b>{{ t.name }}</b>
                    <span class="mono">{{ templateSummary(t) }}</span>
                  </span>
                  <span class="cmd-go">填写参数 →</span>
                </button>
                <button class="btn small ghost cmd-copy" type="button" aria-label="复制这条模板为 JSON" title="复制这条模板为 JSON，可粘贴到其他机器导入" @click="copyOne(exportTemplateItem(t, profiles))">
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="11" height="11" rx="2"></rect>
                    <path d="M6.5 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v.5"></path>
                  </svg>
                </button>
              </div>
            </div>
          </template>
          <template v-else-if="cmdTab === 'commands'">
            <div v-if="!commands.length" class="empty" style="padding: 18px 12px">
              还没有常用命令<br />在「命令模板」页签填好参数后「另存为常用命令」，或点上方「管理常用命令」新建纯 HEX 命令
            </div>
            <div v-else class="cmd-list">
              <div v-for="c in commands" :key="c.id" class="cmd-row">
                <button class="cmd-item" :disabled="!!commandSendingId" @click="useCommand(c)">
                  <span class="badge" :class="c.kind === 'template' ? 'blue' : 'muted'">{{ c.kind === 'template' ? '模板' : 'HEX' }}</span>
                  <span class="cmd-item-main">
                    <b>{{ c.name }}</b>
                    <span class="mono">{{ cmdSummary(c) }}</span>
                  </span>
                  <span class="cmd-go">直接发送 →</span>
                </button>
                <button class="btn small ghost cmd-copy" type="button" aria-label="复制这条常用命令为 JSON" title="复制这条常用命令为 JSON，可粘贴到其他机器导入" @click="copyOne(exportCommandItem(c, templates))">
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="11" height="11" rx="2"></rect>
                    <path d="M6.5 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v.5"></path>
                  </svg>
                </button>
              </div>
            </div>
          </template>
          <template v-else>
            <div class="batch-toolbar">
              <label class="batch-check-all">
                <input
                  type="checkbox"
                  :checked="allBatchSelected"
                  :disabled="!batchItems.length || batchRunning"
                  @change="toggleAllBatch"
                />
                全选
              </label>
              <span class="hint">已选 {{ selectedBatchCount }} 条</span>
              <span class="spacer"></span>
              <button class="btn small ghost" :disabled="!selectedBatchCount || batchRunning" @click="removeSelectedBatch">删除选中</button>
              <button class="btn small" :disabled="batchRunning" @click="addBatchItem">添加报文</button>
            </div>
            <div class="batch-mode-row">
              <label>发送方式</label>
              <select v-model="batchMode" :disabled="batchRunning">
                <option value="loop">持续循环</option>
                <option value="once">仅发一轮</option>
              </select>
              <span class="hint">{{ batchMode === 'loop' ? '按顺序循环发送，手动停止或断开后结束' : '按顺序各发送一次后自动停止' }}</span>
            </div>
            <div class="batch-list">
              <div v-for="(item, index) in batchItems" :key="item.id" class="batch-item" :class="{ sending: batchSendingId === item.id }">
                <div class="batch-item-head">
                  <input v-model="item.selected" type="checkbox" :disabled="batchRunning" :aria-label="`选择报文 ${index + 1}`" />
                  <input v-model="item.name" class="batch-name" :disabled="batchRunning" placeholder="报文名称" />
                  <label class="batch-interval">
                    <input v-model.number="item.interval" type="number" min="50" step="50" title="本条发送后等待多久再发下一条（毫秒，最小 50）" :disabled="batchRunning" />
                    ms
                  </label>
                  <button class="batch-remove" title="删除此报文" :disabled="batchRunning" @click="removeBatchItem(item.id)">×</button>
                </div>
                <textarea v-model="item.hex" rows="2" class="mono" spellcheck="false" :disabled="batchRunning" placeholder="HEX 报文，例如：D5 56 00 1A"></textarea>
              </div>
            </div>
            <div class="batch-actions">
              <button class="btn primary" :disabled="(!connected || !selectedBatchCount) && !batchRunning" :class="{ danger: batchRunning }" @click="toggleBatch">
                {{ batchRunning ? '停止批量发送' : '开始批量发送' }}
              </button>
              <span class="hint">{{ batchStatus }}</span>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
  </div>

  <CommandConfigModal
    v-if="templatesOpen"
    :protocols="profiles"
    :templates="templates"
    @close="templatesOpen = false"
    @saved="onTemplatesSaved"
  />
  <CommonCommandModal
    v-if="commonOpen"
    :commands="commands"
    :templates="templates"
    @close="commonOpen = false"
    @changed="onCommandsSaved"
    @editTemplateCommand="onEditTemplateCommand"
  />
  <CommandTransferModal
    v-if="transferOpen"
    :protocols="profiles"
    :templates="templates"
    :commands="commands"
    :initial-text="transferSeed"
    @close="closeTransfer"
    @imported="onImported"
  />
  <CommandRunModal
    v-if="runCtx"
    :template="runCtx.template"
    :fixed-command="runCtx.fixedCommand"
    :all-commands="commands"
    :mode="runCtx.mode"
    :session-id="activeSessionId"
    @close="runCtx = null"
    @sent="onCommandSent"
    @commandsChanged="onRunCommandsChanged"
  />
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { get, post, put, del, downloadText } from '../api'
import {
  store, showToast, assistantSessionById, addAssistantSession, removeAssistantSession,
  applyAssistantSessionsState, setAssistantStatus, clearAssistantLogs
} from '../store'
import { parseHexStrict } from '../assistant'
import { UP_FRAME, DOWN_FRAME } from '../samples'
import CommandConfigModal from '../components/CommandConfigModal.vue'
import CommonCommandModal from '../components/CommonCommandModal.vue'
import CommandRunModal from '../components/CommandRunModal.vue'
import CommandTransferModal from '../components/CommandTransferModal.vue'
import {
  exportLibrary, exportTemplateItem, exportCommandItem, transferFileName
} from '../lib/commandTransfer'

const profiles = ref([])
const templates = ref([])
const commands = ref([])
const templatesOpen = ref(false)
const commonOpen = ref(false)
const transferOpen = ref(false)
const transferSeed = ref('')
const runCtx = ref(null)
const cmdTab = ref('templates')
const protocolId = ref('')
const host = ref('127.0.0.1')
const port = ref(30000)
const deviceKey = ref('')
const autoReconnect = ref(true)
const recordToFile = ref(false)
const streamRaw = ref(false)
const hexText = ref(DOWN_FRAME)
const sendMode = ref('hex')
const textPayload = ref('')
const intervalMs = ref(500)
const sending = ref(false)
const periodicRunning = ref(false)
const periodicFrame = ref('')       // 周期发送启动时锁定的报文，避免运行中被常用命令回填悄悄改掉
const periodicByteCount = ref(0)
const commandSendingId = ref('')    // 常用命令单条发送占用，防止连点重复下发
let periodicTimer = null
let periodicBusy = false
const rawOnly = ref(false)
const logBox = ref(null)
const dirFilter = ref('ALL')
const keyword = ref('')
const pauseScroll = ref(false)
const logHovering = ref(false)
let batchSequence = 0
const batchItems = ref([
  { id: ++batchSequence, name: '上行示例', hex: UP_FRAME, interval: 500, selected: true },
  { id: ++batchSequence, name: '下行示例', hex: DOWN_FRAME, interval: 500, selected: true }
])
const batchMode = ref('loop')
const batchRunning = ref(false)
const batchSendingId = ref(null)
const batchStatus = ref('未启动')
const batchSentCount = ref(0)
let batchRunId = 0

const selectedBatchCount = computed(() => batchItems.value.filter(item => item.selected).length)
const allBatchSelected = computed(() => batchItems.value.length > 0 && selectedBatchCount.value === batchItems.value.length)

const sessions = computed(() => store.assistantSessions || [])
const activeSessionId = computed(() => store.assistantActiveSessionId || '')
const maxSessions = computed(() => store.assistantMaxSessions || 4)
const canAddSession = computed(() => sessions.value.length < maxSessions.value)
const activeSession = computed(() => assistantSessionById(activeSessionId.value))
const status = computed(() => activeSession.value?.status || { status: 'disconnected', connected: false })
const logs = computed(() => activeSession.value?.logs || [])
const creatingSession = ref(false)
const filteredLogs = computed(() => {
  const dir = dirFilter.value
  const kw = keyword.value.trim().toLowerCase()
  return logs.value.filter((l) => {
    if (dir !== 'ALL' && l.direction !== dir) return false
    if (!kw) return true
    if ((l.rawHex || '').toLowerCase().includes(kw)) return true
    if ((l.note || '').toLowerCase().includes(kw)) return true
    if (l.parsed) {
      if ((l.parsed.templateName || '').toLowerCase().includes(kw)) return true
      if ((l.parsed.templateId || '').toLowerCase().includes(kw)) return true
      if ((l.parsed.fields || []).some((f) =>
        (f.name || '').toLowerCase().includes(kw) ||
        String(f.main ?? '').toLowerCase().includes(kw)
      )) return true
    }
    return false
  })
})
const connected = computed(() => !!status.value.connected)
const connecting = computed(() => status.value.status === 'connecting')
const statusText = computed(() => {
  const st = status.value.status
  if (st === 'connected') return '已连接'
  if (st === 'connecting') return '连接中…'
  if (st === 'error') return status.value.autoReconnect ? '重连中…' : '连接失败'
  return '未连接'
})
const statusClass = computed(() => {
  if (connected.value) return 'ok'
  if (status.value.status === 'connecting') return 'warn'
  if (status.value.status === 'error') return 'err'
  return 'muted'
})

const hexParsed = computed(() => parseHexStrict(hexText.value))
const hexError = computed(() => (hexText.value.trim() ? hexParsed.value.error : ''))
const byteCount = computed(() => (hexError.value ? 0 : hexParsed.value.bytes.length))
const textBytes = computed(() => new TextEncoder().encode(textPayload.value).length)

function sessionDotClass(s) {
  if (s?.status?.connected) return 'ok'
  if (s?.status?.status === 'connecting') return 'warn'
  if (s?.status?.status === 'error') return 'err'
  return 'muted'
}

function sessionHost(s) {
  const st = s?.status
  if (!st?.host) return '未连接'
  return st.port ? `${st.host}:${st.port}` : st.host
}

function selectSession(sessionId) {
  if (!sessionId || sessionId === activeSessionId.value) return
  stopPeriodic()
  stopBatch()
  store.assistantActiveSessionId = sessionId
  const target = assistantSessionById(sessionId)
  if (target) applyStatusToForm(target.status)
}

async function createSession() {
  if (!canAddSession.value || creatingSession.value) return
  stopPeriodic()
  stopBatch()
  creatingSession.value = true
  try {
    const created = await post('/api/assistant/sessions', {})
    addAssistantSession(created)
    store.assistantActiveSessionId = created.sessionId
    applyStatusToForm(created.status)
    showToast(`已新建通道 ${sessions.value.length}`)
  } catch (e) {
    showToast('新建通道失败：' + e.message)
  } finally {
    creatingSession.value = false
  }
}

async function removeSession(sessionId) {
  if (sessions.value.length <= 1) return
  const wasActive = sessionId === activeSessionId.value
  if (wasActive) {
    stopPeriodic()
    stopBatch()
  }
  try {
    await del(`/api/assistant/sessions/${encodeURIComponent(sessionId)}`)
    removeAssistantSession(sessionId)
    if (wasActive) {
      const next = sessions.value[0]
      if (next) applyStatusToForm(next.status)
    }
    showToast('通道已关闭')
  } catch (e) {
    showToast('关闭通道失败：' + e.message)
  }
}

function applyStatusToForm(st) {
  if (!st) return
  host.value = st.host || ''
  port.value = st.port || 30000
  if (st.protocolId) protocolId.value = st.protocolId
  autoReconnect.value = st.autoReconnect !== false
  recordToFile.value = !!st.recordToFile
  streamRaw.value = !!st.rawStream
  deviceKey.value = st.deviceKey && st.deviceKey !== st.host ? st.deviceKey : ''
}

function crcText(p) {
  if (!p || !p.crcStatus) return '无 CRC'
  return p.crcStatus === 'ok' ? 'CRC 通过' : 'CRC 失败'
}
function crcClass(p) {
  if (!p || !p.crcStatus) return ''
  return p.crcStatus === 'ok' ? 'ok' : 'err'
}

function templateSummary(t) {
  const p = profiles.value.find(x => x.id === t.protocolId)
  const ft = (p?.templates || []).find(x => x.id === t.templateId)
  const params = (t.params || []).map(x => x.label || x.fieldName).filter(Boolean)
  return `${p?.name || t.protocolId} / ${ft?.name || t.templateId}${params.length ? ' · 参数：' + params.join('、') : ' · 无参数'}`
}

function cmdParamKey(p) {
  return p.bitIndex >= 0 ? `${p.fieldIndex}.${p.bitIndex}` : String(p.fieldIndex)
}

function cmdSummary(c) {
  if (c.kind !== 'template') return c.hex || '（未填写报文）'
  const tpl = templates.value.find(t => t.id === c.templateId)
  if (!tpl) return '引用的命令模板已不存在，请修改或删除'
  const parts = []
  for (const p of tpl.params || []) {
    const v = (c.values || {})[cmdParamKey(p)]
    if (v !== undefined && v !== '') parts.push(v)
  }
  return `${tpl.name}${parts.length ? '：' + parts.slice(0, 4).join('，') : ''}`
}

async function loadTemplates() {
  try {
    const arr = await get('/api/assistant/templates')
    templates.value = Array.isArray(arr) ? arr : []
  } catch { }
}

async function loadCommands() {
  try {
    const arr = await get('/api/assistant/commands')
    commands.value = Array.isArray(arr) ? arr : []
  } catch { }
}

function onTemplatesSaved(list) {
  templates.value = Array.isArray(list) ? list : []
}

function onCommandsSaved(list) {
  commands.value = Array.isArray(list) ? list : []
}

function onRunCommandsChanged(list) {
  onCommandsSaved(list)
  cmdTab.value = 'commands'
}

function onCommandSent(res) {
  if (res?.hex) hexText.value = res.hex
  loadTemplates()
}

function closeTransfer() {
  transferOpen.value = false
  transferSeed.value = ''
}

async function copyOne(payload) {
  const text = JSON.stringify(payload, null, 2)
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      showToast('已复制 JSON，粘贴到其他机器的「导入」里即可', 3600)
      return
    } catch { /* 权限被拒或非安全上下文，退回面板手动复制 */ }
  }
  transferSeed.value = text
  transferOpen.value = true
  showToast('浏览器不允许直接写剪贴板，已放入面板，点「全选文本」后复制', 5200)
}

function exportLibraryFile() {
  const payload = exportLibrary({ templates: templates.value, commands: commands.value, protocols: profiles.value })
  downloadText(transferFileName('命令库'), JSON.stringify(payload, null, 2))
  showToast(`已导出 ${templates.value.length} 条模板、${commands.value.length} 条常用命令`, 4200)
}

async function onImported(res) {
  const addedTemplates = res?.templates || []
  const addedCommands = res?.commands || []
  const skipped = res?.skipped || []
  if (!addedTemplates.length && !addedCommands.length) {
    showToast(skipped.length ? '没有可导入的条目，全部被跳过' : '没有可导入的条目', 4600)
    return
  }
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const prevTemplates = clone(templates.value)
  const prevCommands = clone(commands.value)
  let templatesSaved = false
  try {
    if (addedTemplates.length) {
      const next = [...prevTemplates, ...addedTemplates]
      const saved = await put('/api/assistant/templates', next)
      templates.value = Array.isArray(saved) ? saved : next
      templatesSaved = true
    }
    if (addedCommands.length) {
      const next = [...prevCommands, ...addedCommands]
      const saved = await put('/api/assistant/commands', next)
      commands.value = Array.isArray(saved) ? saved : next
    }
  } catch (e) {
    if (templatesSaved) {
      try { await put('/api/assistant/templates', prevTemplates) } catch { /* 失败时下面会重新拉取服务端状态 */ }
    }
    await Promise.all([loadTemplates(), loadCommands()])
    showToast('导入保存失败：' + e.message, 5200)
    return
  }
  closeTransfer()
  const parts = []
  if (addedTemplates.length) parts.push(`${addedTemplates.length} 条模板`)
  if (addedCommands.length) parts.push(`${addedCommands.length} 条常用命令`)
  const skip = skipped.length ? `；跳过 ${skipped.length} 条` : ''
  const warn = skip || (res?.warnings?.length ? `；${res.warnings.length} 条需手动补齐引用` : '')
  showToast(`已导入 ${parts.join('、')}${warn}`, 5200)
  if (addedCommands.length) cmdTab.value = 'commands'
}

function useTemplate(tpl) {
  if (!tpl) return
  const profile = profiles.value.find(p => p.id === tpl.protocolId)
  const ft = (profile?.templates || []).find(x => x.id === tpl.templateId)
  if (!profile || !ft) {
    showToast('模板绑定的协议或帧模板不存在，请到「管理模板」中重新编辑')
    return
  }
  runCtx.value = { template: tpl, fixedCommand: null, mode: 'template' }
}

async function useCommand(cmd) {
  if (!cmd) return
  if (!connected.value) { showToast('请先建立连接'); return }
  if (commandSendingId.value) return
  commandSendingId.value = cmd.id
  try {
    const res = await post('/api/assistant/commands/execute', { id: cmd.id, sessionId: activeSessionId.value })
    if (res?.hex) hexText.value = res.hex
    showToast(res?.warning ? `已发送「${cmd.name}」，但${res.warning}` : `已发送「${cmd.name}」`, res?.warning ? 6000 : 3200)
  } catch (e) {
    showToast('发送失败：' + e.message)
  } finally {
    commandSendingId.value = ''
  }
}

function onEditTemplateCommand({ command, template }) {
  commonOpen.value = false
  runCtx.value = { template, fixedCommand: command, mode: 'editCommand' }
}

async function connect() {
  const h = host.value.trim()
  if (!h) { showToast('请填写目标 IP 或主机名'); return }
  const p = Number(port.value)
  if (!(p >= 1 && p <= 65535)) { showToast('端口范围应为 1~65535'); return }
  try {
    const st = await post('/api/assistant/connect', {
        sessionId: activeSessionId.value,
        host: h,
        port: p,
        protocolId: protocolId.value,
        autoReconnect: autoReconnect.value,
        recordToFile: recordToFile.value,
        rawStream: streamRaw.value,
        deviceKey: deviceKey.value.trim()
    })
    setAssistantStatus(activeSessionId.value, st)
    applyStatusToForm(st)
    showToast('已发起连接，等待小车响应')
  } catch (e) {
    showToast('连接失败：' + e.message)
  }
}

async function disconnect() {
  stopPeriodic()
  stopBatch()
  try {
    const st = await post('/api/assistant/disconnect', { sessionId: activeSessionId.value })
    setAssistantStatus(activeSessionId.value, st)
    showToast('已断开连接')
  } catch (e) {
    showToast('断开失败：' + e.message)
  }
}

async function updateOptions() {
  try {
    const res = await post('/api/assistant/options', {
      sessionId: activeSessionId.value,
      autoReconnect: autoReconnect.value,
      recordToFile: recordToFile.value,
      rawStream: streamRaw.value,
      deviceKey: deviceKey.value.trim()
    })
    setAssistantStatus(activeSessionId.value, res)
    showToast('选项已更新')
  } catch (e) {
    showToast('更新选项失败：' + e.message)
  }
}

async function sendCore(text) {
  if (!text.trim()) throw new Error('请填写报文内容')
  if (!connected.value) throw new Error('请先建立连接')
  return post('/api/assistant/send', { hexText: text, sessionId: activeSessionId.value })
}

async function manualSend() {
  if (sending.value) return
  if (sendMode.value === 'text') {
    if (!textPayload.value.trim()) { showToast('请填写要发送的文本'); return }
    if (!connected.value) { showToast('请先建立连接'); return }
    sending.value = true
    try {
      await post('/api/assistant/send', { text: textPayload.value, sessionId: activeSessionId.value })
    } catch (e) {
      showToast('发送失败：' + e.message)
    } finally {
      sending.value = false
    }
    return
  }
  if (hexError.value) { showToast('发送失败：' + hexError.value); return }
  sending.value = true
  try {
    await sendCore(hexText.value)
  } catch (e) {
    showToast('发送失败：' + e.message)
  } finally {
    sending.value = false
  }
}

function startPeriodic() {
  if (!connected.value) { showToast('请先建立连接'); return }
  if (hexError.value) { showToast('周期发送无法启动：' + hexError.value); return }
  const ms = Math.max(50, Number(intervalMs.value) || 500)
  intervalMs.value = ms
  stopBatch()                       // 与批量发送互斥，避免两条定时任务同时下发
  periodicFrame.value = hexText.value
  periodicByteCount.value = hexParsed.value.bytes.length
  periodicRunning.value = true
  periodicTimer = setInterval(async () => {
    if (periodicBusy) return
    if (!connected.value) { stopPeriodic(); return }
    periodicBusy = true
    try {
      await sendCore(periodicFrame.value)
    } catch (e) {
      showToast('周期发送失败：' + e.message)
      stopPeriodic()
    } finally {
      periodicBusy = false
    }
  }, ms)
}

function stopPeriodic() {
  periodicRunning.value = false
  periodicFrame.value = ''
  periodicByteCount.value = 0
  if (periodicTimer) { clearInterval(periodicTimer); periodicTimer = null }
}

function togglePeriodic() {
  if (sendMode.value === 'text') { showToast('周期发送仅支持 HEX 模式'); return }
  if (periodicRunning.value) stopPeriodic()
  else startPeriodic()
}

function addBatchItem() {
  batchItems.value.push({
    id: ++batchSequence,
    name: `报文 ${batchItems.value.length + 1}`,
    hex: '',
    interval: 500,
    selected: true
  })
}

function removeBatchItem(id) {
  batchItems.value = batchItems.value.filter(item => item.id !== id)
}

function toggleAllBatch(event) {
  for (const item of batchItems.value) item.selected = event.target.checked
}

function removeSelectedBatch() {
  batchItems.value = batchItems.value.filter(item => !item.selected)
}

function batchDelay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function runBatch(selected, runId, once) {
  while (batchRunning.value && batchRunId === runId) {
    for (let i = 0; i < selected.length; i++) {
      if (!batchRunning.value || batchRunId !== runId) return
      const item = selected[i]
      const startedAt = Date.now()
      batchSendingId.value = item.id
      try {
        await sendCore(item.hex)
        batchSentCount.value++
      } catch (e) {
        if (batchRunId === runId) {
          batchStatus.value = `「${item.name || '未命名报文'}」发送失败：${e.message}`
          showToast(batchStatus.value)
          stopBatch(false)
        }
        return
      }
      batchSendingId.value = null
      if (once && i === selected.length - 1) return
      const wait = Math.max(50, Number(item.interval) || 500) - (Date.now() - startedAt)
      await batchDelay(Math.max(0, wait))
    }
    if (once) return
  }
}

async function startBatch() {
  if (!connected.value) { showToast('请先建立连接'); return }
  const selected = batchItems.value.filter(item => item.selected)
  if (!selected.length) { showToast('请至少勾选一条报文'); return }
  for (const item of selected) {
    if (!item.hex.trim()) { showToast(`请填写「${item.name || '未命名报文'}」的 HEX 报文`); return }
    const parsed = parseHexStrict(item.hex)
    if (parsed.error) { showToast(`「${item.name || '未命名报文'}」报文有误：${parsed.error}`); return }
    item.interval = Math.max(50, Number(item.interval) || 500)
  }

  stopPeriodic()
  batchRunning.value = true
  batchSendingId.value = null
  batchSentCount.value = 0
  batchStatus.value = batchMode.value === 'loop' ? '持续循环发送中' : '本轮发送中'
  const runId = ++batchRunId
  const once = batchMode.value === 'once'
  await runBatch(selected, runId, once)
  if (once && batchRunId === runId && batchRunning.value) {
    stopBatch(false)
    batchStatus.value = `一轮完成，共发送 ${batchSentCount.value} 条`
    showToast('批量发送一轮已完成')
  }
}

function stopBatch(resetStatus = true) {
  if (!batchRunning.value) return
  batchRunning.value = false
  batchRunId++
  batchSendingId.value = null
  if (resetStatus) batchStatus.value = `已停止，共发送 ${batchSentCount.value} 条`
}

function toggleBatch() {
  if (batchRunning.value) stopBatch()
  else startBatch()
}

watch(connected, (v) => {
  if (v) return
  stopPeriodic()
  stopBatch()
})

function logText() {
  return logs.value.map((l) => {
    let line = `[${l.timeText || ''}] ${l.direction} ${l.rawHex}`
    if (!rawOnly.value && l.parsed) {
      const parts = (l.parsed.fields || []).filter(f => !f.missing).map(f => `${f.name}=${f.main}${f.unit ? ' ' + f.unit : ''}`)
      if (parts.length) line += '  | ' + parts.join(' ')
      if (l.parsed.errors && l.parsed.errors.length) line += '  | 错误: ' + l.parsed.errors.join('；')
    }
    if (l.note) line += '  | ' + l.note
    return line
  }).join('\n')
}

/// 把未匹配条目的字节带到「协议配置」，由模板构建器直接当示例帧解析
function useAsSample(l) {
  const hex = (l && l.rawHex ? l.rawHex : '').trim()
  if (!hex) { showToast('该条目没有报文内容'); return }
  store.protocolSample = {
    hex,
    note: `网络助手 ${l.direction === 'TX' ? '发送' : '接收'} ${l.bytes} B${l.note ? '（' + l.note + '）' : ''}`
  }
  showToast('已带入协议配置，正在打开模板构建器')
  location.hash = '#/protocol'
}

async function copyLogs() {
  if (!logs.value.length) { showToast('暂无日志'); return }
  const text = logText()
  try {
    await navigator.clipboard.writeText(text)
    showToast('日志已复制')
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy'); showToast('日志已复制') } catch { showToast('复制失败') }
    document.body.removeChild(ta)
  }
}

function exportLogs() {
  if (!logs.value.length) { showToast('暂无日志'); return }
  const blob = new Blob([logText()], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  a.download = `rcv-assistant-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.txt`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 500)
  showToast('日志已导出')
}

async function clearLogs() {
  try {
    await post('/api/assistant/clear-logs', { sessionId: activeSessionId.value })
    clearAssistantLogs(activeSessionId.value)
    showToast('日志已清空')
  } catch (e) {
    showToast('清空失败：' + e.message)
  }
}

watch(() => filteredLogs.value.length, async () => {
  if (pauseScroll.value || logHovering.value) return
  await nextTick()
  const el = logBox.value
  if (el) el.scrollTop = el.scrollHeight
})

onMounted(async () => {
  if (store.status?.tcp?.runtimePort && !port.value) port.value = store.status.tcp.runtimePort
  try {
    const doc = await get('/api/protocols')
    profiles.value = doc.profiles || []
    if (!protocolId.value || !profiles.value.some(p => p.id === protocolId.value)) {
      protocolId.value = doc.activeProfile || profiles.value[0]?.id || ''
    }
  } catch { }
  await Promise.all([
    loadTemplates(),
    loadCommands(),
    (async () => {
      try {
        const state = await get('/api/assistant/state')
        applyAssistantSessionsState(state)
        const first = state.sessions?.find(s => s.sessionId === store.assistantActiveSessionId)
        if (first) applyStatusToForm(first.status)
      } catch { }
    })()
  ])
  await nextTick()
  if (logBox.value) logBox.value.scrollTop = logBox.value.scrollHeight
})

onBeforeUnmount(() => {
  stopPeriodic()
  stopBatch()
})
</script>

<style scoped>
.assistant-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: calc(100vh - 126px);
  min-height: 620px;
}
.assistant-session-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.as-sessions {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
}
.as-session-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  color: var(--text-2);
  cursor: pointer;
  white-space: nowrap;
  font-size: 12.5px;
}
.as-session-tab:hover { border-color: var(--line-strong); }
.as-session-tab.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--text);
}
.as-session-tab .status-dot { flex: none; }
.as-session-name { font-weight: 600; }
.as-session-host { color: var(--text-3); font-size: 11.5px; font-family: var(--mono); }
.as-session-close {
  border: 0;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  padding: 0 1px;
  font-size: 15px;
  line-height: 1;
}
.as-session-close:hover { color: var(--err-text); }
.assistant-workspace {
  display: grid;
  grid-template-columns: 268px minmax(0, 1fr) 344px;
  gap: 16px;
  flex: 1;
  min-height: 0;
}
.assistant-left,
.assistant-center,
.assistant-right {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.assistant-left .form-grid { grid-template-columns: 1fr; }
.assistant-left .form-grid .span2 { grid-column: auto; }
.assistant-left .assistant-switches { flex-direction: column; align-items: flex-start; gap: 8px; }
.assistant-conn-body,
.assistant-send-body { display: flex; flex-direction: column; gap: 13px; }
.assistant-log-card { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.assistant-log-body { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 6px 10px 8px; }
.assistant-log-body > .empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.assistant-send-card { flex: none; }
.assistant-cmd-card { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.cmd-tab-head { padding-left: 14px; padding-right: 14px; gap: 8px; }
.cmd-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--bg-subtle);
}
.cmd-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  padding: 6px 9px;
  border-radius: 7px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.cmd-tab:hover { color: var(--text); }
.cmd-tab.active { background: var(--surface); color: var(--accent-text); box-shadow: var(--shadow-sm); }
.cmd-tab-count {
  min-width: 18px;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: 999px;
  background: var(--bg-hover);
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.cmd-tab.active .cmd-tab-count { background: var(--accent-soft); color: var(--accent-text); }
.cmd-tab-hintline {
  flex: none;
  padding: 8px 18px;
  border-bottom: 1px solid var(--line-2);
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.5;
}
.assistant-cmd-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px; }
.assistant-cmd-body.batch-body { display: flex; flex-direction: column; overflow: hidden; }
.batch-toolbar,
.batch-item-head,
.batch-actions { display: flex; align-items: center; gap: 8px; }
.batch-toolbar { flex: none; min-height: 30px; }
.batch-check-all { display: inline-flex; align-items: center; gap: 5px; color: var(--text-2); font-size: 12px; cursor: pointer; }
.batch-check-all input,
.batch-item-head > input[type="checkbox"] { width: 15px; height: 15px; flex: none; accent-color: var(--accent); }
.batch-mode-row { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; margin: 8px 0 12px; color: var(--text-2); font-size: 12px; }
.batch-mode-row label { flex: none; white-space: nowrap; }
.batch-mode-row select { width: 108px; height: 30px; font-size: 12px; }
.batch-mode-row .hint { flex: 1 0 100%; font-size: 11px; line-height: 1.4; }
.batch-list { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 1px 3px 1px 1px; }
.batch-item { flex: none; padding: 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg-subtle); transition: border-color 0.15s ease, background-color 0.15s ease; }
.batch-item.sending { border-color: var(--accent-border); background: var(--accent-soft); }
.batch-item-head { margin-bottom: 8px; }
.batch-name { flex: 1; width: 0; height: 29px; font-size: 12px; }
.batch-interval { display: flex; align-items: center; gap: 4px; color: var(--muted); font-size: 11px; white-space: nowrap; }
.batch-interval input { width: 66px; height: 29px; padding: 0 6px; font-size: 12px; }
.batch-remove { width: 25px; height: 25px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 19px; line-height: 1; }
.batch-remove:hover { background: var(--err-soft); color: var(--err-text); }
.batch-remove:disabled { opacity: 0.4; cursor: not-allowed; }
.batch-item textarea { width: 100%; min-height: 54px; resize: vertical; font-size: 11.5px; word-break: break-all; }
.batch-actions { flex: none; padding-top: 12px; flex-wrap: wrap; }
.batch-actions .btn { flex: none; }
.batch-actions .hint { flex: 1; min-width: 100px; line-height: 1.4; }
.assistant-cmd-body .cmd-list { max-height: none; overflow-y: visible; }
.assistant-switches {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 22px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-subtle);
}
.switch-line {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
}
.switch-line input {
  width: 15px;
  height: 15px;
  accent-color: var(--accent);
}
.raw-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
  cursor: pointer;
  white-space: nowrap;
}
.raw-toggle input { accent-color: var(--accent); }
.cmd-list { display: flex; flex-direction: column; gap: 7px; max-height: 280px; overflow-y: auto; }
.cmd-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cmd-row {
  display: flex;
  align-items: stretch;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-subtle);
  overflow: hidden;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.cmd-row:hover { border-color: var(--accent-border); background: var(--accent-soft); }
.cmd-row .cmd-item {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.cmd-row .cmd-item:hover { border-color: transparent; background: transparent; }
.cmd-copy {
  flex: 0 0 auto;
  width: 34px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-left: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  color: var(--muted);
}
.cmd-copy svg { width: 13px; height: 13px; }
.cmd-copy:hover { color: var(--accent-text); border-color: var(--accent-border); background: var(--accent-soft); }
.cmd-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-subtle);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.cmd-item:hover { border-color: var(--accent-border); background: var(--accent-soft); }
.cmd-item:disabled { opacity: 0.55; cursor: not-allowed; }
.cmd-item:disabled:hover { border-color: var(--line); background: var(--bg-subtle); }
.hex-invalid { color: var(--err-text); }
.cmd-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cmd-item-main b { font-size: 12.5px; }
.cmd-item-main .mono { font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmd-go { font-size: 11.5px; color: var(--accent-text); white-space: nowrap; }
.assistant-logs {
  display: flex;
  flex-direction: column;
  gap: 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}
.as-log {
  display: grid;
  grid-template-columns: 176px minmax(0, 1fr);
  column-gap: 8px;
  align-items: start;
  padding: 2px 5px 2px 7px;
  border-left: 2px solid var(--line-strong);
  border-bottom: 1px solid var(--line-2);
  background: transparent;
  transition: background-color 0.12s ease;
}
.as-log:hover { background: var(--bg-subtle); }
.as-filter-bar { display: inline-flex; align-items: center; gap: 6px; margin-left: 4px; }
.as-dir-group { display: inline-flex; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
.as-dir-btn {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  padding: 2px 8px;
  cursor: pointer;
  line-height: 1.5;
}
.as-dir-btn + .as-dir-btn { border-left: 1px solid var(--border); }
.as-dir-btn.active { background: var(--accent); color: #fff; font-weight: 600; }
.as-keyword-input {
  width: 170px;
  font-size: 12px;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-soft, #fff);
  color: var(--text);
}
.as-log:last-child { border-bottom-color: transparent; }
.as-log.tx { border-left-color: var(--accent); }
.as-log.rx { border-left-color: var(--ok); }
.as-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 4px;
  font-size: 10px;
  line-height: 14px;
  color: var(--muted);
}
.as-dir {
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 9.5px;
  line-height: 14px;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--bg-hover);
  color: var(--text-2);
}
.as-log.tx .as-dir { background: var(--accent-soft); color: var(--accent-text); }
.as-log.rx .as-dir { background: var(--ok-soft); color: var(--ok-text); }
.as-meta .t { font-family: var(--font-mono); font-size: 9.5px; }
.as-size { font-family: var(--font-mono); font-size: 9.5px; }
.as-tag {
  font-size: 9.5px;
  line-height: 14px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--bg-hover);
  color: var(--muted);
  white-space: nowrap;
}
.as-tag.ok { background: var(--ok-soft); color: var(--ok-text); }
.as-tag.err { background: var(--err-soft); color: var(--err-text); }
.as-tag.blue { background: var(--accent-soft); color: var(--accent-text); }
.as-note { color: var(--warn-text); font-size: 10.5px; }
.as-sample-btn {
  margin-left: auto;
  padding: 0 6px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--accent);
  background: transparent;
  border: 1px dashed var(--accent-border);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.as-sample-btn:hover { background: var(--accent-soft); }
.as-content { min-width: 0; display: flex; flex-direction: column; gap: 0; }
.as-raw {
  font-size: 10.5px;
  line-height: 1.25;
  color: var(--raw-text);
  word-break: break-all;
}
.as-fields { display: flex; flex-wrap: wrap; gap: 0 12px; font-size: 11px; line-height: 1.5; color: var(--text-2); }
.as-field { display: inline-flex; align-items: baseline; gap: 3px; }
.as-field em { font-style: normal; color: var(--muted); }
.as-field.missing { opacity: 0.55; }
.as-errors { font-size: 11px; line-height: 1.5; color: var(--err-text); }
@media (max-width: 1280px) {
  .assistant-page { height: auto; min-height: 0; }
  .assistant-workspace { grid-template-columns: 264px minmax(0, 1fr); height: auto; min-height: 0; }
  .assistant-center { height: 640px; }
  .assistant-right { grid-column: 1 / -1; height: 440px; }
}
@media (max-width: 920px) {
  .assistant-workspace { grid-template-columns: 1fr; }
  .assistant-center { height: auto; }
  .assistant-log-card { height: 440px; }
  .assistant-right { grid-column: auto; height: 400px; }
  .assistant-send-body .btn-row { flex-wrap: wrap; }
  .as-log { grid-template-columns: 1fr; row-gap: 1px; }
}
</style>
