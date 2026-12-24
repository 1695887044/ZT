<template>
  <div class="view-stack">
    <section class="card device-strip" @contextmenu.prevent="openCtxMenu">
      <div class="strip-head">
        <div class="strip-title">
          <h3>设备列表</h3>
          <span class="count-chip">{{ mergedDevices.length }}</span>
          <DeviceProfiles :selected="selectedKey" @profiles="profiles = $event" />
          <button v-if="historyConfig" type="button" class="history-policy" :class="{ disabled: !historyConfig.enabled }"
            :title="historyConfig.enabled ? '每台车最多保留 ' + historyConfig.maxFramesPerDevice + ' 帧或 ' + historyConfig.maxDays + ' 天，先达到的限制生效。点击查看服务配置。' : '点击前往服务配置开启历史帧记录。原始报文文件单独保存。'"
            @click="emit('navigate', 'service')">
            {{ historyConfig.enabled ? '历史记录已开启' : '历史记录已关闭' }}
          </button>
          <span v-else class="hint">自动发现 · 上报即上线</span>
        </div>
        <div class="strip-summary">
          <span class="sum-item"><i class="status-dot" :class="{ on: onlineCount > 0 }"></i>在线 <b>{{ onlineCount }}</b></span>
          <span class="sum-sep"></span>
          <span class="sum-item">累计帧 <b>{{ totalFrames }}</b></span>
          <span class="sum-sep"></span>
          <span class="sum-item">TCP <b class="mono">{{ store.status?.tcp?.listening ? store.status.tcp.runtimePort : '未监听' }}</b></span>
          <span class="sum-sep"></span>
          <button
            type="button"
            class="unknown-toggle"
            :class="{ active: showUnknown }"
            :title="showUnknown ? '隐藏未匹配连接' : '显示未匹配连接（也可右键卡片打开菜单）'"
            @click.stop="toggleUnknown"
          >
            <span class="ut-dot" :class="{ on: unknownOnline > 0 }"></span>
            未匹配 <b>{{ unknownConns.length }}</b>
          </button>
          <button
            type="button"
            class="btn small ghost strip-unmatch-clear"
            :disabled="!totalUnmatched || clearingUnmatched"
            :title="totalUnmatched ? `一键清空所有车累计的未匹配字节计数（当前 ${fmtBytes(totalUnmatched)}），历史报文和原始文件不受影响` : '当前没有未匹配计数'"
            @click.stop="clearAllUnmatched"
          >
            {{ clearingUnmatched ? '清空中…' : '清空未匹配' }}
          </button>
          <button
            type="button"
            class="btn small wall-open"
            title="全屏展示所有在线小车的 3D 车体与实时遥测状态"
            @click.stop="openWall"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 3H3v5 M16 3h5v5 M21 16v5h-5 M3 16v5h5" />
            </svg>
            全屏监控
          </button>
          <button
            type="button"
            class="btn small ghost strip-clean"
            :disabled="!offlineCount || clearingOffline"
            :title="offlineCount ? `剔除 ${offlineCount} 台离线设备及绑定配置，保留设备档案和报文` : '当前没有离线设备'"
            @click.stop="clearOfflineDevices"
          >
            {{ clearingOffline ? '清理中…' : `清理离线${offlineCount ? ` (${offlineCount})` : ''}` }}
          </button>
        </div>
      </div>
      <div v-if="mergedDevices.length" class="device-strip-list">
        <button
          v-for="d in mergedDevices"
          :key="d.key"
          type="button"
          class="device-pill"
          :class="{ active: d.key === selectedKey, offline: !d.online }"
          @click="selectDevice(d.key)"
          @contextmenu.prevent.stop="openCtxMenu($event, d)"
        >
          <span class="status-dot" :class="{ on: d.online }"></span>
          <span class="dp-main">
            <b>{{ d.name || d.key }}</b>
            <small v-if="profiles.has(d.profileKey)" class="profile-model">{{ profiles.get(d.profileKey).model }}</small>
            <small>ID {{ d.key }} · {{ d.remoteIp && d.remoteIp !== '—' ? d.remoteIp : '未连接' }}<template v-if="d.mac"> · {{ d.mac }}</template></small>
          </span>
          <span class="dp-side">
            <span v-if="d.identityConflict" class="badge err" :title="d.identityConflict">身份冲突</span>
            <span
              v-if="unmatchedOf(d.key) > 0"
              class="badge warn badge-clear"
              :title="`该设备的连接累计有 ${unmatchedOf(d.key)} 字节没有匹配到任何帧模板，已写入原始报文文件（设备分组 unknown-远端IP）。点击可清空该设备的未匹配计数（不影响历史报文与原始文件）`"
              @click.stop="clearDeviceUnmatched(d)"
            >未识别 {{ unmatchedOf(d.key) }} B <span class="badge-x" aria-hidden="true">×</span></span>
            <span class="badge" :class="d.online ? 'ok' : d.connected ? 'warn' : 'muted'">{{ d.online ? '在线' : d.connected ? '数据不全' : '离线' }}</span>
            <small v-if="d.plc">{{ d.protocolName }} · {{ d.plc.variables.length }} 点</small>
            <small v-else>{{ d.frameCount || 0 }} 帧</small>
          </span>
        </button>
      </div>
      <div v-if="hasUnknownVisible" class="unknown-strip">
        <div class="unknown-head">
          <span class="badge warn">未匹配连接 {{ unknownConns.length }}</span>
          <span class="hint">有数据但没有一帧匹配到协议模板，所以不会被当作小车；断开后保留 5 分钟</span>
        </div>
        <div class="device-strip-list">
          <div
            v-for="c in unknownConns"
            :key="'conn-' + c.id"
            class="device-pill unknown"
            :class="{ offline: !c.connected }"
          >
            <span class="status-dot" :class="{ on: c.connected }"></span>
            <span class="dp-main">
              <b>未知设备（连接 #{{ c.id }}）</b>
              <small>{{ c.remoteIp }}<template v-if="c.mac"> · {{ c.mac }}</template> · 未识别 {{ c.unmatchedBytes }} B / 共 {{ c.totalBytes }} B</small>
            </span>
            <span class="dp-side">
              <span class="badge" :class="c.connected ? 'warn' : 'muted'">{{ c.connected ? '在线·未匹配' : '已断开' }}</span>
              <small>{{ fmtAgo(c.lastDataAt) }}</small>
            </span>
          </div>
        </div>
      </div>
      <div v-else-if="!mergedDevices.length" class="empty device-empty">
        <div class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 9h11v7H2z" />
            <path d="M13 12h3.6l3.4 3.2V16h-7" />
            <circle cx="6" cy="18.4" r="1.7" />
            <circle cx="17" cy="18.4" r="1.7" />
          </svg>
        </div>
        <b>还没有小车接入</b>
        <span>请确认小车连接到 TCP 端口 {{ store.status?.tcp?.runtimePort || 30000 }}，或先到「网络助手」手动发送一帧测试链路。</span>
        <button class="btn primary small" @click="emit('navigate', 'assistant')">前往网络助手</button>
      </div>

      <Teleport to="body">
        <div v-if="ctxMenu" ref="ctxMenuEl" class="ctx-menu" :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }" @click.stop @contextmenu.prevent>
          <template v-if="ctxTarget && !ctxTarget.plc">
            <button type="button" class="ctx-item ctx-danger" :disabled="ctxTarget.online" @click="removeDeviceItem(ctxTarget)">
              <span class="ctx-check"></span>
              <span>{{ ctxTarget.online ? `剔除设备「${ctxTarget.name || ctxTarget.key}」（在线，不可剔除）` : `剔除设备「${ctxTarget.name || ctxTarget.key}」` }}</span>
            </button>
            <button type="button" class="ctx-item" :disabled="!unmatchedOf(ctxTarget.key)" @click="clearDeviceUnmatched(ctxTarget)">
              <span class="ctx-check"></span>
              <span>清空未匹配计数（{{ fmtBytes(unmatchedOf(ctxTarget.key)) }}）</span>
            </button>
            <div class="ctx-sep"></div>
          </template>
          <button type="button" class="ctx-item" @click="toggleUnknown">
            <span class="ctx-check">{{ showUnknown ? '✓' : '' }}</span>
            <span>显示未匹配连接（{{ unknownConns.length }}）</span>
          </button>
          <button type="button" class="ctx-item" :disabled="!closedCount" @click="clearClosedConns">
            <span class="ctx-check"></span>
            <span>清除已断开记录（{{ closedCount }}）</span>
          </button>
          <button type="button" class="ctx-item ctx-danger" :disabled="!offlineCount || clearingOffline" @click="clearOfflineDevices">
            <span class="ctx-check"></span>
            <span>剔除全部离线设备（{{ offlineCount }}）</span>
          </button>
          <div class="ctx-hint">在「设备列表」卡片或设备上右键可再次打开</div>
        </div>
      </Teleport>
    </section>

    <template v-if="selectedDevice">
      <div class="monitor-hero">
        <section class="card stage-card">
          <div class="card-head">
            <div class="head-title">
              <h3>车体实时态势</h3>
              <span class="hint">{{ protocolOf(selectedDevice) }} · 3D 视图</span>
            </div>
            <span class="spacer"></span>
            <button v-if="!selectedDevice.plc" class="btn small ghost" @click="openHistory">报文历史</button>
            <button class="btn small ghost" @click="openBinding(selectedDevice)">编辑绑定</button>
          </div>
          <div class="stage-wrap">
            <AgvScene :state="agvState" :title="selectedDevice.name || selectedDevice.key" :hud="hudItems" :paused="wallOpen" />
          </div>
        </section>

        <section class="card telemetry-card">
          <div class="card-head">
            <div class="head-title">
              <h3>实时遥测</h3>
              <span class="hint">{{ selectedDevice.name || selectedDevice.key }} · {{ selectedDevice.remoteIp !== '—' ? selectedDevice.remoteIp : '未连接' }}</span>
            </div>
            <span class="spacer"></span>
            <button class="btn small ghost" @click="openDisplayConfig">配置展示属性</button>
            <span v-if="selectedDevice.plc" class="badge" :class="online ? 'ok' : 'warn'">{{ online ? '采集正常' : '采集不可用' }}</span>
            <span v-else class="badge" :class="selectedDevice.connected ? 'ok' : 'muted'">
              {{ selectedDevice.connected ? '在线' : '离线' }}
            </span>
            <span class="badge blue">{{ protocolOf(selectedDevice) }}</span>
          </div>
          <div class="telemetry-body">
            <div class="state-banner" :class="stateInfo.tone">
              <span class="state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path :d="stateInfo.icon" />
                </svg>
              </span>
              <div class="state-text">
                <b>{{ stateInfo.title }}</b>
                <small>{{ stateInfo.detail }}</small>
              </div>
              <span class="state-time" title="最后上报时间">{{ selectedDevice.lastFrameAt ? fmtAgo(selectedDevice.lastFrameAt) : '—' }}</span>
            </div>

            <div v-if="displayResults.length" class="metric-grid">
              <div
                v-for="m in displayResults"
                :key="m.id || m.label"
                class="metric"
                :class="[m.tone ? 'tone-' + m.tone : '', { 'has-error': !!m.error }]"
              >
                <span class="metric-k">{{ m.label }}</span>
                <b :class="{ muted: !m.found, 'small-val': m.mono }" :title="m.valueText">{{ m.valueText }}</b>
                <small :class="{ 'metric-rule-text': !!m.ruleText }" :title="m.ruleText || m.hint">{{ m.ruleText || m.hint }}</small>
              </div>
            </div>
            <div v-else class="empty" style="padding: 14px">还没有展示属性，点击右上角「配置展示属性」添加</div>

            <details v-if="lastFrame" class="last-frame">
              <summary>最后一帧 · {{ fmtTime(lastFrame.timestamp) }} · 已失效</summary>
              <p v-if="lastFrame.errors?.length || lastFrame.crcStatus === 'fail'">这帧未通过校验。</p>
              <p v-else>{{ lastValues || '没有有效字段' }}</p>
              <button class="btn small ghost" @click="copyFrame(lastFrame)">复制最后一帧 HEX</button>
            </details>

            <div class="state-bits-block">
              <div class="block-k">小车状态位</div>
              <div v-if="statusChips.length" class="state-chips">
                <span v-for="b in statusChips" :key="b.index" class="state-chip" :class="{ on: b.value === 1 }">
                  <i></i>{{ b.name }}
                </span>
              </div>
              <div v-else class="hint">当前协议未返回字段「{{ activeMapping.statusField }}」的位定义，3D 视图将按在线状态展示。</div>
            </div>

            <div class="mapping-note">
              <span class="mapping-dot"></span>
              <span>3D 遥测映射：{{ mappingOrigin }} · 展示属性：{{ displayOrigin }}（{{ activeDisplayItems.length }} 项）</span>
              <span class="spacer"></span>
              <button class="link-btn" @click="openBinding(selectedDevice)">修改映射</button>
            </div>
          </div>
        </section>
      </div>

      <section v-if="selectedDevice.plc" class="card">
        <div class="card-head">
          <h3>PLC 实时变量</h3>
          <span class="badge blue">只读</span>
          <span class="spacer"></span>
          <span class="hint">{{ selectedDevice.plc.variables.length }} 个变量 · 异常时保留上次读数</span>
        </div>
        <div v-if="selectedDevice.plc.variables.length" class="table-wrap">
          <table>
            <thead><tr><th>变量名</th><th>地址</th><th>类型</th><th>读数</th><th>质量</th><th>最后采样</th></tr></thead>
            <tbody>
              <tr v-for="v in selectedDevice.plc.variables" :key="v.name">
                <td>{{ v.name }}</td><td class="mono">{{ v.address }}</td><td>{{ v.type }}</td>
                <td class="mono" :class="{ muted: v.quality !== 'Good' }">{{ formatPlcValue(v.value) }} {{ v.unit }}</td>
                <td><span class="badge" :class="v.quality === 'Good' ? 'ok' : v.quality === 'Uncertain' ? 'warn' : 'err'">
                  {{ v.quality === 'Good' ? '正常' : v.quality === 'Uncertain' ? '不确定' : '无效' }}
                </span></td>
                <td class="mono">{{ v.updatedAt ? fmtTimeShort(v.updatedAt) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="empty">{{ selectedDevice.plc.error || '等待采集' }}</div>
      </section>
      <section v-else class="card live-frames-card">
        <div class="card-head">
          <div class="head-title">
            <h3>实时报文</h3>
            <span class="hint">
              {{ selectedDevice.name || selectedDevice.key }} ·
              {{ livePaused ? '已暂停 · ' : '' }}{{ liveRows.length ? `显示 ${liveRows.length} 条` : '暂无' }}
            </span>
          </div>
          <span class="spacer"></span>
          <select v-model.number="liveLimit" class="lf-limit" title="最多显示条数">
            <option :value="20">20 条</option>
            <option :value="50">50 条</option>
            <option :value="100">100 条</option>
            <option :value="200">200 条</option>
          </select>
          <button class="btn small ghost" @click="toggleLivePause">{{ livePaused ? '继续' : '暂停' }}</button>
          <button class="btn small ghost" @click="clearLiveFramesList">清空</button>
        </div>
        <div class="live-frames-body">
          <div v-if="liveRows.length" class="lf-list">
            <div
              v-for="f in liveRows"
              :key="f.id || f.timestamp + f.rawHex"
              class="lf-row"
              :class="{ unmatched: !f.templateName }"
              title="点击复制这一帧的完整 HEX"
              @click="copyFrame(f)"
            >
              <div class="lf-head">
                <span class="lf-time">{{ shortTime(f) }}</span>
                <span class="lf-dir" :class="(f.direction || 'RX').toLowerCase()">{{ f.direction || 'RX' }}</span>
                <span class="lf-len">{{ f.length }} B</span>
                <span class="lf-tpl">{{ f.templateName || '未匹配' }}</span>
                <span v-if="f.crcStatus && f.crcStatus !== 'ok'" class="lf-crc">CRC {{ f.crcStatus }}</span>
              </div>
              <div class="lf-hex">{{ f.rawHex }}</div>
            </div>
          </div>
          <div v-else class="hint lf-empty">
            {{ livePaused ? '已暂停，点「继续」恢复接收' : '还没有收到这台小车的报文（连上并上报一帧后这里会滚动显示）' }}
          </div>
        </div>
      </section>

    </template>

    <div v-else-if="mergedDevices.length" class="card">
      <div class="empty device-empty">
        <div class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 5h16v11H4z" />
            <path d="M9 19h6" />
            <path d="M12 16v3" />
          </svg>
        </div>
        <b>尚未选择设备</b>
        <span>点击上方设备卡片，查看实时 3D 车体与遥测状态。</span>
      </div>
    </div>

    <div v-if="showBindModal" class="modal-mask" @click.self="showBindModal = false">
      <div class="modal modal-lg">
        <div class="modal-head">
          <div>
            <h3>设备绑定与遥测映射</h3>
            <p class="hint-line" style="margin: 4px 0 0">设备标识：<code>{{ bindForm.key }}</code></p>
          </div>
          <button class="icon-btn" aria-label="关闭" @click="showBindModal = false">✕</button>
        </div>
        <div class="modal-body">
          <div class="section-label">基础绑定</div>
          <div class="form-grid">
            <div class="fld span2">
              <label>设备名称（显示用别名，留空则显示设备标识）</label>
              <input v-model="bindForm.name" placeholder="例如：1号小车" />
            </div>
            <div v-if="!selectedDevice?.plc" class="fld">
              <label>绑定协议方案</label>
              <select v-model="bindForm.protocolId">
                <option value="">跟随默认协议</option>
                <option v-for="p in protocols" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <div v-if="!selectedDevice?.plc" class="fld">
              <label>设备识别方式</label>
              <select v-model="bindForm.identityMode">
                <option value="">跟随全局设置</option>
                <option value="field">按协议字段（小车ID）</option>
                <option value="ip">按远端 IP</option>
              </select>
            </div>
            <div v-if="!selectedDevice?.plc" class="fld span2">
              <label>设备标识字段名（留空跟随协议里的“设备标识字段”）</label>
              <input v-model="bindForm.identityField" placeholder="例如：小车ID" />
            </div>
          </div>

          <div class="section-label" style="margin-top: 18px">3D 遥测字段映射覆盖</div>
          <p class="hint-line" style="margin: 0 0 10px">留空表示跟随全局默认；仅需填写与全局不同的字段名。全局默认值显示在输入框提示中。</p>
          <div class="form-grid">
            <div v-for="f in TELEMETRY_FIELDS" :key="f.key" class="fld">
              <label>{{ f.label }}</label>
              <select v-if="selectedDevice?.plc" v-model="bindForm.telemetry[f.key]">
                <option value="">跟随全局（{{ globalTelemetry[f.key] }}）</option>
                <option v-for="v in selectedDevice.plc.variables" :key="v.name" :value="v.name">{{ v.name }} · {{ v.address }}</option>
              </select>
              <input v-else v-model="bindForm.telemetry[f.key]" :placeholder="`跟随全局：${globalTelemetry[f.key] || '未设置'}`" />
              <span class="fld-hint">{{ f.desc }}</span>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn ghost" @click="showBindModal = false">取消</button>
          <button class="btn primary" :disabled="savingBind" @click="saveBinding">{{ savingBind ? '保存中…' : '保存绑定' }}</button>
        </div>
      </div>
    </div>

    <DisplayConfigModal
      v-if="displayConfigOpen"
      :device="selectedDevice"
      :protocols="protocols"
      :global-items="globalDisplayItems"
      :global-lamp-rules="globalLampRules"
      :motion="motion"
      :bindings="store.bindings || []"
      @close="displayConfigOpen = false"
      @saved="onDisplaySaved"
    />

    <Teleport to="body">
      <MonitorWall
        v-if="wallOpen"
        :devices="mergedDevices"
        :protocols="protocols"
        :default-protocol-id="defaultProtocolId"
        :global-telemetry="globalTelemetry"
        :global-display-items="globalDisplayItems"
        :global-lamp-rules="globalLampRules"
        @close="wallOpen = false"
      />
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AgvScene from '../components/AgvScene.vue'
import DisplayConfigModal from '../components/DisplayConfigModal.vue'
import MonitorWall from '../components/MonitorWall.vue'
import DeviceProfiles from '../collector/DeviceProfiles.vue'
import { evaluateDisplayItems, evaluateLamp } from '../monitorDisplay'
import { get, post, put, del, fmtTime, fmtTimeShort, fmtBytes } from '../api'
import { store, showToast, setBindings, clearLiveFrames, removeDevice, formatPlcValue } from '../store'

const emit = defineEmits(['navigate'])

const TELEMETRY_DEFAULTS = {
  statusField: '小车状态',
  directionField: '运动方向',
  currentRfidField: '当前RFID',
  targetRfidField: '目的地RFID',
  speedField: '速度',
  warningField: '小车警告',
  errorField: '小车报错',
  taskStatusField: '任务执行状态'
}
const TELEMETRY_FIELDS = [
  { key: 'statusField', label: '小车状态字段', desc: '位域字段，用于读取运行中 / 暂停 / 到达等状态位' },
  { key: 'directionField', label: '运动方向字段', desc: '枚举字段，0=停止，1=正向，2=反向' },
  { key: 'currentRfidField', label: '当前 RFID 字段', desc: '小车当前所在站点 / RFID' },
  { key: 'targetRfidField', label: '目的地 RFID 字段', desc: '任务目的地 RFID' },
  { key: 'speedField', label: '速度字段', desc: '上行帧速度值，用于驱动车轮滚动与遥测显示' },
  { key: 'warningField', label: '告警字段', desc: '位域 / 数值字段，非 0 视为告警' },
  { key: 'errorField', label: '报错字段', desc: '位域 / 数值字段，非 0 视为故障' },
  { key: 'taskStatusField', label: '任务执行状态字段', desc: '任务状态枚举或数值' }
]
function emptyOverride() {
  const o = {}
  for (const f of TELEMETRY_FIELDS) o[f.key] = ''
  return o
}

let restoreKey = store.pendingMonitorDevice || store.lastMonitorDevice
const selectedKey = ref('')
const profiles = ref(new Map())
store.pendingMonitorDevice = ''
const historyConfig = ref(null)
const protocols = ref([])
const defaultProtocolId = ref('')
const globalTelemetry = ref({ ...TELEMETRY_DEFAULTS })
const globalDisplayItems = ref([])
const globalLampRules = ref([])
const displayConfigOpen = ref(false)
const wallOpen = ref(false)
const showBindModal = ref(false)
const savingBind = ref(false)
const bindForm = ref({ key: '', name: '', protocolId: '', identityMode: '', identityField: '', telemetry: emptyOverride() })
const nowTick = ref(Date.now())
const showUnknown = ref(localStorage.getItem('rgv.monitor.showUnknown') === '1')
const conns = ref([])
const ctxMenu = ref(null)
const ctxMenuEl = ref(null)
const ctxTarget = ref(null)
const clearingOffline = ref(false)
const clearingUnmatched = ref(false)
let connTimer = null
let tickTimer = null

/// 该设备的连接累计未识别字节（来自 /api/connections；连接断开后随快照保留 5 分钟）
function unmatchedOf(key) {
  if (!key) return 0
  let sum = 0
  for (const c of conns.value) {
    if (!c || c.unknown) continue
    if (String(c.deviceKey || '').toLowerCase() === String(key).toLowerCase()) sum += c.unmatchedBytes || 0
  }
  return sum
}

const mergedDevices = computed(() => {
  const list = store.devices.map(d => {
    const name = profiles.value.get(d.profileKey)?.name
    return name ? { ...d, name } : d
  })
  for (const b of store.bindings || []) {
    if (!b.key || /^plc:/i.test(b.key)) continue
    if (!list.some(d => d.key === b.key)) {
      list.push({
        key: b.key,
        name: b.name || b.key,
        remoteIp: '—',
        connected: false,
        online: false,
        frameCount: 0,
        lastFrameAt: null,
        protocolId: '',
        protocolName: '',
        boundProtocolId: b.protocolId || '',
        prebound: true
      })
    }
  }
  return list.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1
    return String(a.key).localeCompare(String(b.key), undefined, { numeric: true })
  })
})

const selectedDevice = computed(() => mergedDevices.value.find(d => d.key === selectedKey.value) || null)
const onlineCount = computed(() => mergedDevices.value.filter(d => d.online).length)
const totalFrames = computed(() => mergedDevices.value.reduce((sum, d) => sum + (d.frameCount || 0), 0))
const unknownConns = computed(() => conns.value.filter(c => c.unknown && c.totalBytes > 0))
const hasUnknownVisible = computed(() => showUnknown.value && unknownConns.value.length > 0)
const closedCount = computed(() => conns.value.filter(c => !c.connected).length)
const offlineCount = computed(() => mergedDevices.value.filter(d => !d.online && !d.plc).length)
const unknownOnline = computed(() => conns.value.filter(c => c.unknown && c.connected).length)
/// 所有连接累计的未匹配字节（含未匹配连接），用于头部「清空未匹配」按钮
const totalUnmatched = computed(() => conns.value.reduce((sum, c) => sum + (c?.unmatchedBytes || 0), 0))

const liveFrames = computed(() => (selectedKey.value ? (store.liveFrames[selectedKey.value] || []) : []))
const samples = computed(() => store.samples[selectedKey.value] || [])
const lastFrame = computed(() => {
  if (selectedDevice.value?.plc || samples.value.length) return null
  return selectedDevice.value?.lastFrame || liveFrames.value[0]
})
const lastValues = computed(() => lastFrame.value?.fields?.filter(f => !f.missing && f.main != null)
  .map(f => f.name + ' ' + f.main + (f.unit || '')).join(' · '))
const unavailable = computed(() => lastFrame.value || !selectedDevice.value?.online && selectedDevice.value?.lastFrameAt ? '已失效' : '待采集')

// —— 实时报文：可暂停、可调最大条数（条数记在 localStorage） ——
const liveLimit = ref(readLiveLimit())
const livePaused = ref(false)
const frozenFrames = ref([])
const liveSource = computed(() => (livePaused.value ? frozenFrames.value : liveFrames.value))
const liveRows = computed(() => liveSource.value.slice(0, liveLimit.value))

function readLiveLimit() {
  const saved = Number(localStorage.getItem('rgv.monitor.liveLimit'))
  return [20, 50, 100, 200].includes(saved) ? saved : 50
}

function toggleLivePause() {
  if (livePaused.value) {
    livePaused.value = false
    frozenFrames.value = []
    return
  }
  // 暂停时把当前这批帧冻结下来，等待中的新帧照常进 store，恢复后一次性接上
  frozenFrames.value = liveFrames.value.slice()
  livePaused.value = true
}

function clearLiveFramesList() {
  frozenFrames.value = []
  if (selectedKey.value) clearLiveFrames(selectedKey.value)
}

/// 列表里只显示「时:分:秒.毫秒」，完整日期到报文历史看，避免时间列折成三行
function shortTime(frame) {
  const text = frame.timeText || ''
  const space = text.indexOf(' ')
  return space > 0 ? text.slice(space + 1) : fmtTimeShort(frame.timestamp)
}

async function copyFrame(frame) {
  try {
    await navigator.clipboard.writeText(frame.rawHex || '')
    showToast(`已复制 ${frame.length} B 报文（${frame.templateName || '未匹配'}）`, 2600)
  } catch (e) {
    showToast('复制失败：' + e.message, 3200)
  }
}

watch(liveLimit, v => localStorage.setItem('rgv.monitor.liveLimit', String(v)))
// 切换小车时取消暂停，避免把上一台车的报文定格在新车上
watch(selectedKey, () => {
  livePaused.value = false
  frozenFrames.value = []
})

const activeBinding = computed(() => (store.bindings || []).find(b => b.key === selectedKey.value) || null)

const activeMapping = computed(() => {
  const g = { ...TELEMETRY_DEFAULTS, ...(globalTelemetry.value || {}) }
  const o = activeBinding.value?.telemetry || {}
  const result = {}
  for (const k of Object.keys(TELEMETRY_DEFAULTS)) {
    const ov = String(o[k] || '').trim()
    result[k] = ov || g[k] || TELEMETRY_DEFAULTS[k]
  }
  return result
})

const mappingOrigin = computed(() => {
  const o = activeBinding.value?.telemetry || {}
  const n = Object.keys(TELEMETRY_DEFAULTS).filter(k => String(o[k] || '').trim()).length
  return n > 0 ? `全局默认 + 设备覆盖（${n} 项）` : '全局默认'
})

const activeDisplayItems = computed(() => {
  const ov = activeBinding.value?.monitorDisplay
  if (ov && ov.enabled) return Array.isArray(ov.items) ? ov.items : []
  return globalDisplayItems.value || []
})
const displayOrigin = computed(() => (activeBinding.value?.monitorDisplay?.enabled ? '当前设备覆盖' : '全局默认'))
const displayResults = computed(() => evaluateDisplayItems(activeDisplayItems.value, samples.value, unavailable.value))

function openDisplayConfig() {
  if (!selectedDevice.value) return
  displayConfigOpen.value = true
}

function openWall() {
  wallOpen.value = true
}

function onDisplaySaved(payload) {
  if (payload?.globalItems) globalDisplayItems.value = payload.globalItems
  if (payload?.lampRules) globalLampRules.value = payload.lampRules
  if (payload?.bindings) setBindings(payload.bindings)
  displayConfigOpen.value = false
}

function findField(name) {
  const target = String(name || '').trim().toLowerCase()
  if (!target) return null
  for (const frame of samples.value) {
    const field = (frame.fields || []).find(x => !x.missing && String(x.name || '').trim().toLowerCase() === target)
    if (field) return { field, frame }
  }
  return null
}

function toNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function hexMask(v) {
  const n = toNum(v)
  if (n === 0) return '0x0000'
  return '0x' + Math.round(n).toString(16).toUpperCase().padStart(4, '0')
}

const rawTelemetry = computed(() => {
  const map = activeMapping.value
  const statusHit = findField(map.statusField)
  const dirHit = findField(map.directionField)
  const curRfidHit = findField(map.currentRfidField)
  const tgtRfidHit = findField(map.targetRfidField)
  const speedHit = findField(map.speedField)
  const warnHit = findField(map.warningField)
  const errHit = findField(map.errorField)
  const taskHit = findField(map.taskStatusField)

  const statusBits = statusHit?.field.bits || []
  const bitOn = (name) => statusBits.some(b => b.value === 1 && b.name === name)
  const bitLike = (kw) => statusBits.some(b => b.value === 1 && String(b.name || '').includes(kw))

  const dirValue = dirHit ? toNum(dirHit.field.rawNum ?? dirHit.field.num) : 0
  const dirFallback = { 0: '停止', 1: '正向', 2: '反向' }[dirValue] || String(dirValue)
  const dirLabel = dirHit ? (dirHit.field.main && String(dirHit.field.main).trim() !== String(dirValue) ? dirHit.field.main : dirFallback) : '—'

  const speedValue = speedHit ? (speedHit.field.num ?? speedHit.field.rawNum ?? null) : null
  const speedText = speedHit ? (speedHit.field.main || '—') : '—'

  const warningMask = warnHit ? toNum(warnHit.field.rawNum ?? warnHit.field.num) : 0
  const errorMask = errHit ? toNum(errHit.field.rawNum ?? errHit.field.num) : 0

  const lost = bitOn('丢失位置')
  const paused = bitOn('暂停') || bitOn('手动停止') || bitOn('光电停止') || bitLike('暂停')
  const running = bitOn('运行中') || bitLike('运行')
  const arrived = bitOn('到达工作点') || bitOn('到达停车位') || bitLike('到达')

  const alarmHit = errorMask > 0 || warningMask > 0
  const alarmText = !warnHit && !errHit
    ? '—'
    : (errorMask > 0 ? '设备报错' : (warningMask > 0 ? '设备告警' : '正常'))

  return {
    statusFound: !!statusHit,
    statusBits,
    running,
    paused,
    arrived,
    lost,
    directionFound: !!dirHit,
    dirValue,
    dirLabel,
    currentRfidFound: !!curRfidHit,
    currentRfid: curRfidHit?.field.main || '—',
    targetRfidFound: !!tgtRfidHit,
    targetRfid: tgtRfidHit?.field.main || '—',
    speedFound: !!speedHit,
    speedValue,
    speedText,
    warningFound: !!warnHit,
    warningMask,
    errorFound: !!errHit,
    errorMask,
    warningHex: warnHit ? hexMask(warningMask) : '—',
    errorHex: errHit ? hexMask(errorMask) : '—',
    taskFound: !!taskHit,
    taskText: taskHit?.field.main || '—',
    alarmText,
    alarmHit
  }
})

const statusChips = computed(() => {
  const bits = rawTelemetry.value.statusBits || []
  return bits
    .filter(b => b.name && !/^bit\d+$/i.test(b.name))
    .slice()
    .sort((a, b) => b.value - a.value || b.index - a.index)
    .slice(0, 10)
})

const online = computed(() => !!selectedDevice.value?.online)

const motion = computed(() => {
  const t = rawTelemetry.value
  if (!online.value) return 'offline'
  if (t.errorMask > 0) return 'error'
  if (t.lost) return 'warning'
  if (t.paused) return 'paused'
  if (t.warningMask > 0) return 'warning'
  if (t.running) return 'running'
  return 'idle'
})

const stateInfo = computed(() => {
  const t = rawTelemetry.value
  const m = motion.value
  if (selectedDevice.value?.linkLost) return { title: '实时链路中断', detail: '设备状态未知，等待重新连接', tone: 'muted', icon: 'M12 4v8 M12 16v.01' }
  if (online.value && !samples.value.length) return {
    title: lastFrame.value ? '遥测已失效' : '等待有效报文', detail: 'TCP 已连接，收到有效读数后更新遥测', tone: 'muted', icon: 'M12 4v8 M12 16v.01'
  }
  if (m === 'offline') {
    return {
      title: selectedDevice.value?.plc ? 'PLC 数据不可用' : '设备离线',
      detail: selectedDevice.value?.plc ? selectedDevice.value.plc.error || (selectedDevice.value.connected ? '等待全部变量有效，3D 运动已暂停' : '正在连接 PLC') : 'TCP 连接已断开，等待小车重新连接',
      tone: 'muted',
      icon: 'M12 4v8 M12 16v.01 M10.3 3.2L2.6 17a2 2 0 001.8 3h15.2a2 2 0 001.8-3L13.7 3.2a2 2 0 00-3.4 0z'
    }
  }
  if (m === 'error') {
    return { title: '设备报错', detail: `报错掩码 ${t.errorHex}，请检查小车故障信息`, tone: 'err', icon: 'M12 8v5 M12 16v.01 M12 3l9 16H3z' }
  }
  if (m === 'warning') {
    return {
      title: t.lost ? '位置丢失' : '设备告警',
      detail: t.lost ? '状态位提示小车丢失位置或基准' : `告警掩码 ${t.warningHex}，请留意现场状态`,
      tone: 'warn',
      icon: 'M12 8v5 M12 16v.01 M12 3l9 16H3z'
    }
  }
  if (m === 'paused') {
    return { title: '运动暂停', detail: '暂停 / 停止状态位已置位，车体保持静止', tone: 'warn', icon: 'M9 5v14 M15 5v14' }
  }
  if (m === 'running') {
    const speed = t.speedFound ? ` · 速度 ${t.speedText}` : ''
    return { title: '正在运行', detail: `${t.dirLabel}行驶${speed}`, tone: 'accent', icon: 'M5 12h14 M13 6l6 6-6 6' }
  }
  return {
    title: t.arrived ? '到达工位 · 待机' : '在线待机',
    detail: t.arrived ? '小车已到达目标点，等待后续任务' : '心跳正常，等待调度指令',
    tone: 'ok',
    icon: 'M5 12l5 5L20 7'
  }
})

const lampColor = computed(() => {
  const display = activeBinding.value?.monitorDisplay
  const rules = display?.enabled && Array.isArray(display.lampRules) ? display.lampRules : globalLampRules.value
  return evaluateLamp(rules, samples.value, samples.value.length ? motion.value : 'offline').color
})

const agvState = computed(() => ({
  online: online.value,
  lampColor: lampColor.value,
  connected: !!selectedDevice.value?.connected,
  motion: motion.value,
  direction: rawTelemetry.value.directionFound ? rawTelemetry.value.dirValue : 0,
  running: rawTelemetry.value.running,
  speed: rawTelemetry.value.speedValue
}))

const hudItems = computed(() => displayResults.value.map(m => ({
  label: m.label,
  value: m.valueText,
  meta: m.ruleText || m.hint,
  tone: m.tone || ''
})))

function fmtAgo(ts) {
  if (!ts) return '—'
  const s = Math.max(0, Math.floor((nowTick.value - ts) / 1000))
  if (s < 2) return '刚刚'
  if (s < 60) return `${s} 秒前`
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  return fmtTimeShort(ts)
}

function protocolOf(d) {
  if (!d) return store.protocolNames[defaultProtocolId.value] || '默认协议'
  // 绑定协议优先：刚改完绑定、设备离线或还没来帧时，运行态协议还是旧值
  if (d.boundProtocolId && store.protocolNames[d.boundProtocolId]) return store.protocolNames[d.boundProtocolId]
  if (store.protocolNames[d.protocolId]) return store.protocolNames[d.protocolId]
  if (d.protocolName) return d.protocolName
  return store.protocolNames[defaultProtocolId.value] || '默认协议'
}

function selectDevice(key) {
  restoreKey = ''
  if (selectedKey.value === key) return
  selectedKey.value = key
}

/* ============ 未匹配连接（右键开关） ============ */

async function refreshConns() {
  try { conns.value = await get('/api/connections') } catch { }
}

function stopConnPolling() {
  if (connTimer) { clearInterval(connTimer); connTimer = null }
}

function startConnPolling() {
  stopConnPolling()
  refreshConns()
  connTimer = setInterval(refreshConns, 2000)
}

function openCtxMenu(e, device = null) {
  ctxTarget.value = device || null
  ctxMenu.value = { x: e.clientX, y: e.clientY }
  nextTick(() => {
    const el = ctxMenuEl.value
    if (!el || !ctxMenu.value) return
    const margin = 8
    const rect = el.getBoundingClientRect()
    let x = ctxMenu.value.x
    let y = ctxMenu.value.y
    if (x + rect.width + margin > window.innerWidth) x = Math.max(margin, window.innerWidth - rect.width - margin)
    if (y + rect.height + margin > window.innerHeight) y = Math.max(margin, window.innerHeight - rect.height - margin)
    if (x !== ctxMenu.value.x || y !== ctxMenu.value.y) ctxMenu.value = { x, y }
  })
}

function closeCtxMenu() {
  ctxMenu.value = null
  ctxTarget.value = null
}

function toggleUnknown() {
  showUnknown.value = !showUnknown.value
  localStorage.setItem('rgv.monitor.showUnknown', showUnknown.value ? '1' : '0')
  closeCtxMenu()
}

async function clearClosedConns() {
  try {
    const res = await post('/api/connections/clear-closed')
    showToast(`已清除 ${res?.removed ?? 0} 条已断开记录`)
    await refreshConns()
  } catch (e) {
    showToast('清除失败：' + (e?.message || e))
  }
  closeCtxMenu()
}

async function clearDeviceUnmatched(device) {
  const key = device?.key
  if (!key) return
  const before = unmatchedOf(key)
  if (!before) {
    showToast('该设备当前没有未匹配计数', 2400)
    closeCtxMenu()
    return
  }
  try {
    const res = await post(`/api/connections/clear-unmatched?deviceKey=${encodeURIComponent(key)}`)
    await refreshConns()
    showToast(`已清空设备「${device.name || key}」的未匹配计数（${res?.bytes ?? before} B）`)
  } catch (e) {
    showToast('清空失败：' + (e?.message || e))
  }
  closeCtxMenu()
}

async function clearAllUnmatched() {
  if (clearingUnmatched.value || !totalUnmatched.value) return
  clearingUnmatched.value = true
  try {
    const res = await post('/api/connections/clear-unmatched')
    await refreshConns()
    showToast(`已清空 ${res?.connections ?? 0} 条连接的未匹配计数（${res?.bytes ?? 0} B）`)
  } catch (e) {
    showToast('清空失败：' + (e?.message || e))
  } finally {
    clearingUnmatched.value = false
  }
  closeCtxMenu()
}

async function removeDeviceItem(device) {
  if (!device || device.online) return
  const label = device.name || device.key
  if (!window.confirm(`确定剔除离线设备「${label}」吗？\n绑定配置会被移除，设备档案、历史报文和原始文件会保留。`)) return
  try {
    await del(`/api/devices/${encodeURIComponent(device.key)}`)
    removeDevice(device.key)
    showToast(`已剔除设备「${label}」`)
  } catch (e) {
    showToast('剔除失败：' + (e?.message || e))
  }
  closeCtxMenu()
}

async function clearOfflineDevices() {
  if (clearingOffline.value || !offlineCount.value) return
  if (!window.confirm(`确定剔除全部 ${offlineCount.value} 台离线设备吗？\n绑定配置会被移除，设备档案、历史报文和原始文件会保留。`)) {
    closeCtxMenu()
    return
  }
  clearingOffline.value = true
  try {
    const res = await post('/api/devices/clear-offline')
    for (const key of res?.removed || []) removeDevice(key)
    showToast(`已剔除 ${res?.removed?.length ?? 0} 台离线设备`)
  } catch (e) {
    showToast('清理失败：' + (e?.message || e))
  } finally {
    clearingOffline.value = false
  }
  closeCtxMenu()
}

function openHistory() {
  if (selectedKey.value) store.pendingHistoryDevice = selectedKey.value
  emit('navigate', 'history')
}

function openBinding(device) {
  const b = (store.bindings || []).find(x => x.key === device.key)
  const override = emptyOverride()
  for (const f of TELEMETRY_FIELDS) override[f.key] = b?.telemetry?.[f.key] || ''
  bindForm.value = {
    key: device.key,
    name: b?.name || '',
    protocolId: b?.protocolId || '',
    identityMode: b?.identityMode || '',
    identityField: b?.identityField || '',
    telemetry: override
  }
  showBindModal.value = true
}

async function saveBinding() {
  savingBind.value = true
  try {
    const list = (store.bindings || []).map(b => ({ ...b }))
    const f = bindForm.value
    const idx = list.findIndex(b => b.key === f.key)
    const telemetry = {}
    for (const tf of TELEMETRY_FIELDS) telemetry[tf.key] = String(f.telemetry?.[tf.key] || '').trim()
    const entry = {
      key: f.key,
      name: f.name.trim(),
      protocolId: f.protocolId || '',
      identityMode: f.identityMode || '',
      identityField: f.identityField.trim(),
      telemetry,
      monitorDisplay: idx >= 0 ? list[idx].monitorDisplay : { enabled: false, items: [] }
    }
    if (idx >= 0) list[idx] = entry
    else list.push(entry)
    const saved = await put('/api/devices/bindings', list)
    setBindings(saved)
    showBindModal.value = false
    showToast('绑定与遥测映射已保存')
  } catch (e) {
    showToast('保存失败：' + e.message)
  } finally {
    savingBind.value = false
  }
}

let unmounted = false
onMounted(async () => {
  try {
    const [doc, cfg] = await Promise.all([get('/api/protocols'), get('/api/service/config')])
    protocols.value = doc.profiles || []
    defaultProtocolId.value = cfg.defaultProtocolId || ''
    historyConfig.value = cfg.history
    if (cfg.telemetry) globalTelemetry.value = { ...TELEMETRY_DEFAULTS, ...cfg.telemetry }
  } catch { }
  if (unmounted) return
  try {
    const display = await get('/api/monitor/display')
    globalDisplayItems.value = display?.items || []
    globalLampRules.value = display?.lampRules || []
  } catch { }
  if (unmounted) return
  tickTimer = setInterval(() => { nowTick.value = Date.now() }, 1000)
  startConnPolling()
  document.addEventListener('click', closeCtxMenu)
})

onBeforeUnmount(() => {
  unmounted = true
  store.lastMonitorDevice = selectedKey.value || restoreKey
  if (tickTimer) clearInterval(tickTimer)
  stopConnPolling()
  document.removeEventListener('click', closeCtxMenu)
})

watch(mergedDevices, (list) => {
  // 绑定清单和实时快照可能先后到达。用户手动选车后，迟到的快照不能抢走选择。
  if (restoreKey && list.some(d => d.key === restoreKey)) selectDevice(restoreKey)
  if (!list.some(d => d.key === selectedKey.value)) selectedKey.value = list[0]?.key || ''
}, { immediate: true })
</script>

<style scoped>
.dp-main .profile-model { color: var(--accent-text); font-family: inherit }
.last-frame { color: var(--muted); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere }
.last-frame summary { cursor: pointer }
.last-frame p { margin: 6px 0 }
</style>
