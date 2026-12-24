<template>
  <div ref="root" class="rfid">
    <div v-if="platform" class="source-bar">
      <span class="source-tag" :class="{ real: live }">{{ live ? '实车操作' : '本地模拟' }}</span>
      <b v-if="live">{{ project }} · TCP {{ fleet.listening ? fleet.port : '未监听' }}</b>
      <span v-if="live">已识别 {{ online.length }} 台<span v-if="fleet.others"> · 其他连接 {{ fleet.others }} 条</span></span>
      <span v-else>模拟操作仅影响本页示例</span>
      <button class="btn" :disabled="live && fleet.sending" @click="$emit('toggle-mode')">{{ live ? '切换到本地模拟' : '返回实车操作' }}</button>
    </div>
    <div v-if="live && fleet.silent.length" class="probe-bar">
      <span>未上报数据的连接</span>
      <select v-model="probeId" aria-label="待识别连接">
        <option :value="0">选择已核对的 R_UI 连接</option>
        <option v-for="link in fleet.silent" :key="link.connectionId" :value="link.connectionId">#{{ link.connectionId }} · {{ link.address }}</option>
      </select>
      <button class="btn" :disabled="!probe || fleet.sending" @click="openPanel('probe')">查询车号</button>
    </div>
    <section class="card target" :aria-label="live ? '采集车辆' : '模拟车辆'">
      <div class="identity">
        <div class="metric-label">目标小车 <span v-if="!live" class="local"><Icon name="sim" />本地模拟</span>
          <span v-else class="local" :class="{ offline: !fresh }">{{ !car.id ? '未识别' : !car.online ? '已断开' : !fresh ? '待核实' : '心跳正常' }}</span></div>
        <div class="picker">
          <select v-model="carId" @change="query = ''" aria-label="目标小车" :disabled="busy || !cars.length">
            <option v-if="!cars.length" :value="0">等待连接</option>
            <option v-for="item in cars" :key="item.id" :value="item.id">{{ item.title }}{{ live ? ' · #' + item.id + (item.online ? '' : ' 已断开') : '' }}</option>
          </select><Icon name="down" />
        </div>
        <span class="address mono">{{ car.address }}</span>
      </div>
      <div class="stat">
        <span class="metric-label">最新读取 UID</span>
        <strong class="current mono">{{ latest?.rfid || '—' }}
          <button v-if="latest" class="icon-btn" aria-label="复制最新 UID" title="复制最新 UID" @click="copy(latest.rfid)"><Icon name="copy" /></button>
        </strong>
      </div>
      <div class="stat total"><span class="metric-label">{{ live ? '读取记录' : '本次读取' }}</span><strong>{{ car.rows.length }} <small>张</small></strong></div>
      <div class="stat protocol"><span class="metric-label">{{ live ? '心跳位置 UID' : '协议参考' }}</span><strong>{{ live ? car.uid || '—' : 'R_UI V2.0' }}</strong><span class="address mono">{{ live ? 'R_UI V2.0' : '离线预览' }}</span></div>
    </section>

    <div v-if="live" class="feedback">
      <template v-if="car.id">
        <span :class="{ error: !fresh || car.pending }">{{ status }}</span>
        <span>末次心跳 {{ clock(car.heartbeatAt) }} · 速度 {{ car.speed }} · {{ car.running ? '运行位开' : '运行位关' }} · 交管位{{ car.commandStop ? '开' : '关' }}</span>
        <button class="btn" :disabled="!available || fleet.sending" @click="dispatch('heartbeat')">查询心跳</button>
        <label><input v-model="fleet.tracking" type="checkbox" :disabled="!available" />持续查询本车</label>
      </template>
      <span v-else>等待 R_UI 心跳。请将车辆连接到当前采集端口，静默连接可手动查询车号。</span>
      <span v-if="fleet.message" :class="{ error: fleet.failed }" role="status">{{ fleet.message }}</span>
      <span v-if="fleet.error || fleet.warning" class="error" role="alert">{{ fleet.error || fleet.warning }}</span>
    </div>
    <div v-if="live && fleet.stops.length" class="stop-results" aria-label="全部停车反馈">
      <b>全部停车反馈</b>
      <button v-for="result in stopResults" :key="result.id" type="button" :disabled="!result.known"
        :class="{ error: !result.confirmed }" @click="carId = result.id; query = ''">
        {{ result.label }} · {{ result.status }}
      </button>
      <button class="icon-btn" aria-label="收起全部停车反馈" @click="fleet.stops = []"><Icon name="close" /></button>
    </div>
    <div class="switchbar">
      <div class="tabs" role="tablist" aria-label="读写卡" @keydown.left.prevent="chooseTab()" @keydown.right.prevent="chooseTab()">
        <button v-for="(label,i) in ['读卡','写卡']" :id="'rfid-tab-' + i" :key="label" role="tab" aria-controls="rfid-panel"
          :aria-selected="writing === !!i" :tabindex="writing === !!i ? 0 : -1" :disabled="busy && writing !== !!i" @click="writing = !!i">
          <Icon :name="i ? 'write' : 'read'" />{{ label }}
        </button>
      </div>
      <div class="actions">
        <span class="bar-label">{{ writing ? '写卡辅助' : '读卡辅助' }}</span>
        <button v-if="live && !car.readRequested && !writing && !car.writePending" class="btn danger" :disabled="!available" @click="stopRead">停止读卡</button>
        <button class="btn" :disabled="live && !car.id" @click="openPanel('frame')"><Icon name="code" />报文预览</button>
        <button v-if="!live" class="btn ghost" title="重置当前小车的示例" aria-label="重置示例" :disabled="busy" @click="openPanel('reset')"><Icon name="reset" /><span>重置示例</span></button>
      </div>
    </div>
    <div class="safety-bar" :class="{ sim: !live }" data-rfid-safety-bar>
      <div class="safety-caption">
        <strong>{{ live ? '现场安全控制' : '模拟安全控制' }}</strong>
        <small>{{ live ? '直接作用于当前采集项目的车辆 · 需现场核实' : '仅中断本页模拟任务，不影响实车' }}</small>
      </div>
      <RfidTraffic v-bind="traffic" @stop="holdTraffic" @release="openPanel('release')" />
    </div>

    <div id="rfid-panel" class="work" role="tabpanel" :aria-labelledby="'rfid-tab-' + Number(writing)">
      <section class="card settings">
        <header><Icon name="params" /><h3>{{ writing ? '写卡参数' : '读卡参数' }}</h3><span class="cmd mono">0x{{ command }}</span></header>
        <div class="form-content">
          <template v-if="!writing">
            <div>
              <div class="field-title">读取方向</div>
              <div class="seg" role="group" aria-label="读取方向">
                <button v-for="(label, i) in ['正向','反向']" :key="label" :disabled="readLocked" :aria-pressed="car.read.mode === i + 1" @click="car.read.mode = i + 1">
                  <Icon :name="i ? 'left' : 'arrow'" />{{ label }}
                </button>
              </div>
            </div>
            <UidField v-model="car.read.start" label="起始 UID" :disabled="readLocked" />
            <UidField v-model="car.read.end" label="结束 UID" :disabled="readLocked" />
            <div>
              <label class="field-title" for="read-speed">读取速度 <small>协议值</small></label>
              <div class="stepper">
                <button aria-label="降低速度" :disabled="readLocked || car.read.speed <= -32768" @click="changeSpeed(-10)"><Icon name="minus" /></button>
                <input id="read-speed" v-model.number="car.read.speed" type="number" min="-32768" max="32767" :disabled="readLocked" />
                <button aria-label="提高速度" :disabled="readLocked || car.read.speed >= 32767" @click="changeSpeed(10)"><Icon name="plus" /></button>
              </div>
            </div>
          </template>
          <fieldset v-else class="write-fields" :disabled="writingNow">
            <div>
              <div class="field-title">写卡方式</div>
              <div class="seg" role="group" aria-label="写卡方式">
                <button :aria-pressed="!batch" @click="batch = false">逆序连续 0A</button>
                <button :aria-pressed="batch" @click="batch = true">多点批量 A0</button>
              </div>
            </div>
            <div v-if="batch" class="edit-title">正在编辑第 {{ car.selected + 1 }} 组</div>
            <div v-if="batch" class="bounds">
              <UidField v-model="edit.start" label="查找起始 UID" :choices="car.rows" />
              <UidField v-model="edit.end" label="查找结束 UID" :choices="car.rows" />
            </div>
            <UidField v-else v-model="edit.start" label="原 UID" :choices="car.rows" />
            <UidField v-model="edit.target" label="新起始 UID" />
            <div v-if="batch" class="flags">
              <label v-for="(label, i) in flagLabels" :key="label"><input v-model="car.flags[i]" type="checkbox" />{{ label }}</label>
            </div>
          </fieldset>
          <p v-if="live" class="note" :class="{ error: blocking && !car.readRequested, caution: writing && !blocking }" role="status"><Icon name="info" />{{ blocking || issue || (writing ? '将向实车写卡，请仔细核对车号与全部 UID。' : '读卡可能使小车移动，请确认沿途安全。') }}</p>
          <p v-else-if="held" class="note error" role="status"><Icon name="hold" />{{ car.title }} 处于模拟交管状态。解除后需手动开始读写。</p>
          <p v-else-if="writingNow" class="note" role="status"><Icon name="clock" />模拟写入中，已完成 {{ completed }} / {{ plan.length }} 组。</p>
          <p v-else-if="issue" role="alert" class="note error"><Icon name="info" />{{ issue }}</p>
          <p v-else-if="writing" class="note caution"><Icon name="info" />请核对车号和{{ batch ? '全部分组' : '起始 UID' }}，仅模拟写入。</p>
          <p v-else class="note"><Icon name="info" />按{{ car.read.mode === 1 ? '正向' : '反向' }}模拟连续卡号，{{ span > readLimit ? '仅展示前' : '预计读取' }} {{ count }} 张。</p>
          <div class="run">
            <button v-if="live && car.writePending" class="btn" :disabled="!available || fleet.sending" @click="openPanel('finish')">核实写卡结束</button>
            <button v-else-if="live && car.readRequested" class="btn danger" :disabled="!available" @click="stopRead"><Icon name="stop" />停止读卡</button>
            <button v-else-if="writingNow" class="btn danger" @click="holdTraffic(false)"><Icon name="hold" />本车交管停车</button>
            <button v-else-if="writing" class="btn primary" :disabled="held || !!issue || !!blocking" @click="openPanel('confirm')"><Icon name="write" />核对写入{{ batch ? '（' + plan.length + ' 组）' : '' }}</button>
            <button v-else-if="reading" class="btn danger" @click="stopRead"><Icon name="stop" />停止读卡</button>
            <button v-else class="btn primary" :disabled="held || !!issue || !!blocking" @click="startRead"><Icon name="play" fill="currentColor" />开始读卡</button>
          </div>
        </div>
      </section>

      <section v-if="!writing" class="card reads">
        <header>
          <h3>读取记录</h3><span class="count">{{ car.rows.length }}</span>
          <div class="tools">
            <label class="find"><Icon name="search" /><input v-model.trim="query" type="search" placeholder="搜索 UID" aria-label="搜索 UID" /></label>
            <button v-if="platform" class="btn" data-survey-records :disabled="surveyBlocked" :title="surveyBlocked ? '请先结束读写并核实车辆状态' : '将当前车读取记录带入巡线建图复核，不发送控制命令'" @click="openSurvey">用记录巡线建图</button>
            <button class="btn" :disabled="reading || !records.length" @click="download"><Icon name="save" />导出 JSON</button>
            <button class="icon-btn danger" :disabled="reading || !car.rows.length" aria-label="清空读取记录" title="清空全部读取记录" @click="openPanel('clear')"><Icon name="bin" /></button>
          </div>
        </header>
        <div v-if="records.length" class="table-wrap">
          <table>
            <thead><tr><th>计数</th><th>卡片 UID</th><th>标记</th><th title="dist 为协议原值">距离 <small>dist</small></th><th>读取时间</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="row in visibleRecords" :key="row.seq ?? row.count" :class="{ latest: row === latest }">
                <td class="mono">{{ String(row.count).padStart(2, '0') }}</td>
                <td><b class="mono uid">{{ row.rfid }}</b><span v-if="row === latest" class="newest">最新</span></td>
                <td class="mono">{{ row.mark }}</td>
                <td><div class="distance mono">{{ row.dist }}<i v-if="!live"><i :style="{width: row.dist / 6 + '%'}"></i></i></div></td>
                <td class="mono">{{ clock(row.time) }}</td>
                <td><button class="link-btn" :disabled="reading" @click="toWrite(row.rfid)">转写卡 <Icon name="transfer" /></button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="blank"><Icon :name="query ? 'search' : 'read'" />{{ query ? '没有匹配的 UID' : '开始读卡后，记录会逐条显示在这里。' }}
          <button v-if="query" class="link-btn" @click="query = ''">清除筛选</button>
        </div>
        <footer><span class="state" :class="{ busy: reading }" role="status">{{ car.state }}</span>
          <span v-if="records.length > visibleRecords.length">显示最新 {{ visibleRecords.length }} 条 · 可导出 {{ records.length }} 条</span>
          <span v-else-if="query">匹配 {{ records.length }} 条，导出当前结果</span>
          <span v-else-if="reading">{{ car.rows.length }} / {{ count }} 张</span>
          <span v-else>共 {{ car.rows.length }} 条记录</span>
        </footer>
      </section>

      <div v-else class="write-side">
        <section class="card plans">
          <header>
            <h3>{{ batch ? '批量写入清单' : '写入预览' }}</h3>
            <span v-if="batch" class="count">{{ plan.length }} / {{ groupLimit }} 组</span>
            <button v-if="batch" class="btn add" :disabled="writingNow || plan.length >= groupLimit" @click="addGroup"><Icon name="plus" />添加分组</button>
            <span v-else class="hint">{{ car.title }} · 逆序连续写</span>
          </header>
          <div v-if="batch" class="table-wrap queue">
            <table>
              <thead><tr><th>组号</th><th>查找起始 UID</th><th>查找结束 UID</th><th>新起始 UID</th><th>操作</th></tr></thead>
              <tbody><tr v-for="(group, i) in plan" :key="i" :class="{latest: car.selected === i}" @click="!writingNow && (car.selected = i)">
                <td data-col="组号">{{ i + 1 }}</td><td class="mono" data-col="查找起始">{{ group.start || '—' }}</td><td class="mono" data-col="查找结束">{{ group.end || '—' }}</td>
                <td class="mono uid" data-col="新起始 UID">{{ group.target || '—' }}</td>
                <td v-if="writingNow">{{ i < completed ? '已模拟' : i === completed ? '模拟中' : '等待中' }}</td>
                <td v-else><button class="link-btn" @click="car.selected = i">{{ car.selected === i ? '编辑中' : '编辑' }}</button>
                  <button class="icon-btn danger" :disabled="plan.length === 1" :aria-label="'移除第' + (i+1) + '组'" @click.stop="removeGroup(i)"><Icon name="bin" /></button></td>
              </tr></tbody>
            </table>
          </div>
          <div v-else class="mapping">
            <div><span>原 UID</span><strong class="mono">{{ edit.start || '—' }}</strong></div>
            <Icon name="arrow" />
            <div><span>新起始 UID</span><strong class="mono">{{ edit.target || '—' }}</strong></div>
          </div>
          <footer>{{ batch ? '点击分组可编辑。核对写入时会包含清单内全部分组。' : '0A 使用新起始 UID 连续编号，实际覆盖张数由车端决定。' }}</footer>
        </section>
        <section class="card logs">
          <header><h3>{{ live ? '写卡请求与回报' : '模拟写卡记录' }}</h3><span class="count">{{ car.log.length }}</span><span class="hint">{{ car.writeState }}</span></header>
          <div v-if="live && car.log.length" class="table-wrap">
            <table class="reports"><thead><tr><th>时间</th><th>命令</th><th>内容</th><th>数量</th><th>记录</th></tr></thead>
              <tbody><tr v-for="line in car.log" :key="line.seq" :title="line.raw">
                <td class="mono">{{ clock(line.time) }}</td><td class="mono">{{ line.command }} · #{{ line.index }}</td>
                <template v-if="line.kind === 'writeReport'">
                  <td class="mono uid" data-col="回显 UID">{{ line.payload.rfid }}</td><td data-col="写入计数">{{ line.payload.count }}</td>
                  <td>回报 · 待核实<br />[6] {{ line.payload.byte6 }} · [8] {{ line.payload.byte8 }}</td>
                </template>
                <template v-else>
                  <td class="mono"><div v-for="g in line.payload" :key="g.target">{{ g.start }}{{ g.end ? ' – ' + g.end : '' }} → {{ g.target }}</div></td>
                  <td>{{ line.payload.length }} 组</td><td>写入请求</td>
                </template>
              </tr></tbody>
            </table>
          </div>
          <div v-else-if="car.log.length" class="table-wrap">
            <table><thead><tr><th>时间</th><th>命令</th><th>查找 UID</th><th>新起始 UID</th><th>状态</th></tr></thead>
              <tbody><tr v-for="(line, i) in car.log" :key="i"><td class="mono">{{ clock(line.time) }}</td><td class="mono">{{ line.command }}</td><td class="mono" data-col="查找 UID">{{ line.start }}{{ line.end ? ' – ' + line.end : '' }}</td><td class="mono uid" data-col="新起始 UID">{{ line.target }}</td><td class="done">已模拟</td></tr></tbody>
            </table>
          </div>
          <div v-else class="blank"><Icon name="clock" />{{ live ? '写卡请求和车端回报会分别显示。' : '确认模拟写入后，可在这里核对每组记录。' }}</div>
        </section>
      </div>
    </div>
    <div v-if="live" class="notice"><Icon name="info" />全部停车仅覆盖当前项目已识别的 R_UI 小车。交管后查询一次心跳，请核对交管位、速度及现场状态。交管不能替代硬件急停，也无法确认写卡终止。离开页面不会停机。</div>
    <div v-else class="notice"><Icon name="sim" />本页仅在浏览器内模拟，未连接车辆。刷新或离开页面会清除模拟记录。</div>

    <dialog ref="modal" aria-labelledby="rfid-dialog-title" @close="panel = ''">
      <div class="modal-top">
        <header><h3 id="rfid-dialog-title">{{ panel === 'release' && live ? '解除实车交管' : titles[panel] }}</h3><button autofocus class="icon-btn" aria-label="关闭" @click="modal.close()"><Icon name="close" /></button></header>
        <RfidTraffic compact v-bind="traffic" @stop="holdTraffic" />
      </div>
      <div class="dialog-body">
        <template v-if="panel === 'frame'">
          <div class="seg frame-choices">
            <button v-for="choice in frameChoices" :key="choice" :aria-pressed="frameType === choice" @click="frameType = choice; copied = false">{{ choice }}</button>
          </div>
          <p>{{ car.title }} · 0x{{ isTrafficFrame ? '02' : command }} · 序号 {{ isTrafficFrame ? 0 : car.index }} <span v-if="frame.size">· {{ frame.size }} 字节</span></p>
          <p v-if="frame.error" class="error">{{ frame.error }}</p><pre v-else>{{ frame.hex }}</pre>
          <p v-if="isTrafficFrame" class="hint">交管模式 {{ frameType === '停车帧' ? '01 停车' : '00 解除' }}，全部停车时按车号分别组帧。</p>
          <p class="hint">A5 请求帧 · 大端 · CRC16 高字节在前。仅预览，不发送。</p>
        </template>
        <p v-if="panel === 'probe'">请确认 #{{ probeId }} · {{ probe?.address }} 是 R_UI 小车。将仅向这一条连接发送一次 01 心跳查询。</p>
        <p v-if="panel === 'finish'">请在现场确认 {{ car.title }} 写卡任务已经结束。确认后允许下一次读写，不向车辆发送指令，不判定写入成功。</p>
        <template v-if="panel === 'release'">
          <p v-if="live">请确认现场安全。解除交管后车辆可能恢复运动。</p>
          <p v-else>选择要解除交管的模拟车。已中断的任务不会自动继续。</p>
          <label v-for="item in stoppedCars" :key="item.id" class="release-car">
            <input v-model="releaseIds" type="checkbox" :value="item.id" />
            <b>{{ item.title }}</b><span class="mono">{{ item.address }}</span>
          </label>
        </template>
        <template v-if="panel === 'confirm'">
          <p>{{ car.title }} · {{ car.address }} · 0x{{ command }}</p>
          <p v-if="batch" class="hint">{{ car.flags.map((on,i) => on && flagLabels[i]).filter(Boolean).join('、') || '未勾选模式位' }} · 共 {{ plan.length }} 组</p>
          <div class="verify"><div v-for="(g,i) in plan" :key="i" class="mono">{{ i + 1 }}. {{ g.start }}{{ g.end ? ' – ' + g.end : '' }} → {{ g.target }}</div></div>
          <template v-if="live">
            <p class="error">将向实车发送写卡请求，可能覆盖已有标签。请核对现场车辆和全部 UID。</p>
            <p v-if="dialogTarget?.revision !== car.revision" class="error">车辆操作状态已变化，请关闭并重新核对。</p>
            <p v-else-if="blocking" class="error">{{ blocking }}
              <button v-if="!fresh && available" type="button" class="btn" :disabled="fleet.sending" @click="dispatch('heartbeat')">查询心跳</button>
            </p>
          </template>
          <p v-else class="hint">本次仅添加模拟记录，不会向车辆发送指令。</p>
        </template>
        <p v-if="panel === 'clear'">{{ live ? '仅清空当前页面显示的' : '清空' }} {{ car.title }} 的全部 {{ car.rows.length }} 条读取记录？写卡记录将保留。</p>
        <p v-if="panel === 'reset'">恢复 {{ car.title }} 的示例参数和读卡数据？这辆车的模拟写卡记录和编辑内容将清除，交管状态保留。</p>
        <div class="dialog-actions">
          <button class="btn" @click="modal.close()">{{ panel === 'frame' ? '关闭' : '取消' }}</button>
          <button v-if="panel === 'frame'" class="btn primary" :disabled="!frame.hex" @click="copy(frame.hex)">{{ copied ? '已复制' : '复制报文' }}</button>
          <button v-else-if="panel === 'release'" class="btn primary" :disabled="!releaseIds.length || (live && (fleet.sending || !releasable))" @click="accept">确认解除（{{ releaseIds.length }} 台）</button>
          <button v-else class="btn" :disabled="!!dialogBlocked" :class="panel === 'confirm' && !live ? 'primary' : 'danger'" @click="accept">{{ panel === 'confirm' ? live ? '确认实车写入' : '确认模拟写入' : titles[panel] }}</button>
        </div>
      </div>
    </dialog>
    <div v-if="message" class="toast" role="status">{{ message }}</div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import UidField from '../collector/UidField.vue'
import Icon from '../collector/RfidIcon.vue'
import RfidTraffic from '../collector/RfidTraffic.vue'
import { downloadText } from '../api.js'
import { targetOf, trafficState, useRfidLive } from '../collector/rfidLive.js'
import { makeDemo, groupLimit, readLimit, sampleCards, previewFrame, trafficPreview, exportRoadInfo, readError, writeError } from '../collector/rfidPreview.js'

const props = defineProps({ run: String, platform: Boolean, project: String })
const emit = defineEmits(['toggle-mode','survey'])
// RfidPage 按 run 重建组件。独立 HTML 不传入任务，不创建任何采集请求或模拟车以外的目标。
const live = Boolean(props.run)
const carId = ref(live ? 0 : 1)
const session = live ? useRfidLive(props.run, carId) : null
const fleet = session?.state
const cars = live ? computed(() => fleet.cars) : ref([makeDemo(1), makeDemo(2)])
const car = session?.current ?? computed(() => cars.value[carId.value - 1])
const online = computed(() => cars.value.filter(c => c.online))
const available = computed(() => live && car.value.online && !car.value.conflict)
const fresh = computed(() => available.value && car.value.fresh && !fleet.error)
const status = computed(() => live ? trafficState(car.value, fleet.error) : '')
const stopResults = computed(() => fleet.stops.map(result => {
  const device = cars.value.find(c => c.id === result.connectionId)
  const confirmed = result.accepted && device?.online && !device.conflict && device.fresh && !fleet.error
    && !device.pending && device.commandStop && device.speed === 0 && !device.running
  return { id: result.connectionId, known: !!device, confirmed, label: device?.title || '车号 ' + result.carId,
    status: !result.accepted ? result.message : device ? trafficState(device, fleet.error) : '等待连接状态' }
}))
const probeId = ref(0)
const probe = computed(() => live && fleet.silent.find(c => c.connectionId === probeId.value))
const writing = ref(false)
const batch = ref(false)
const reading = ref(false)
const readLocked = computed(() => live ? car.value.readRequested || !available.value : reading.value)
const writingNow = ref(false)
const completed = ref(0)
const busy = computed(() => reading.value || writingNow.value)
const surveyBlocked = computed(() => busy.value || (live && (fleet.sending || cars.value.some(c => c.readRequested || c.writePending || c.pending || (c.online && c.running)))))
function openSurvey() {
  if (!props.platform || surveyBlocked.value) return
  const c = car.value
  emit('survey', { kind: live ? 'live' : 'demo', vehicle: c.title, carId: live ? c.carId : c.id,
    connectionId: live ? c.id : null, rows: c.rows })
}
// 交管状态独立于示例数据，切换车辆和重置示例都不能解除。
const heldIds = ref(new Set())
const held = computed(() => live ? !!(car.value.commandStop || car.value.pending) : heldIds.value.has(carId.value))
const stoppedCars = computed(() => cars.value.filter(item => live
  ? item.online && item.fresh && !item.conflict && item.commandStop && !item.pending && !fleet.error
  : heldIds.value.has(item.id)))
const releaseIds = ref([])
const traffic = computed(() => ({ car: car.value, held: held.value, heldCount: stoppedCars.value.length,
  total: live ? online.value.length : cars.value.length, live, available: available.value, status: status.value }))
const blocking = computed(() => {
  if (!live) return ''
  if (!available.value) return car.value.conflict || (carId.value ? '连接已断开，请选择在线车辆。' : '等待识别 R_UI 小车。')
  if (fleet.error) return fleet.error
  if (fleet.sending) return '正在发送请求…'
  if (car.value.writePending) return '写卡结果待核实，车端停止和写入完成均需现场确认。'
  if (car.value.readRequested) return '已发起读卡。结束时请发送停读指令，交管停车独立操作。'
  if (!fresh.value) return '心跳超过 5 秒，请查询心跳后再开始读写。'
  if (held.value) return status.value + '，暂停新读写。'
  return ''
})
const query = ref('')
const latest = computed(() => car.value.rows.at(-1))
const records = computed(() => car.value.rows.filter(r => r.rfid.includes(query.value.toUpperCase())).reverse())
// 高频回报时限制 DOM 行数，保留完整的本页搜索和导出数据。
const visibleRecords = computed(() => live ? records.value.slice(0, 300) : records.value)
const command = computed(() => !writing.value ? '09' : batch.value ? 'A0' : '0A')
const plan = computed(() => batch.value ? car.value.groups : [car.value.single])
const edit = computed(() => plan.value[batch.value ? car.value.selected : 0])
const flagLabels = ['覆盖', '向前（递减）', '不检查 0']
const issue = computed(() => writing.value ? writeError(plan.value, batch.value) : readError(car.value.read))
const span = computed(() => Math.abs(parseInt(car.value.read.end, 16) - parseInt(car.value.read.start, 16)) + 1)
const count = computed(() => Math.min(readLimit, span.value))
const clock = time => new Date(time).toTimeString().slice(0, 8)
const titles = { frame: '请求报文预览', confirm: '核对写卡清单', clear: '清空读取记录', reset: '重置示例', release: '解除模拟交管', probe: '确认查询车号', finish: '已现场核实写卡结束' }
const root = ref(null)
const modal = ref(null)
const panel = ref('')
const dialogTarget = ref(null)
const releaseTargets = ref([])
const releasable = computed(() => releaseIds.value.every(id => stoppedCars.value.some(c => c.id === id &&
  releaseTargets.value.some(t => t.connectionId === id && t.revision === c.revision))))
const dialogBlocked = computed(() => {
  if (!live) return false
  if (panel.value === 'probe') return !probe.value || fleet.sending
  if (panel.value !== 'confirm' && panel.value !== 'finish') return false
  if (dialogTarget.value?.revision !== car.value.revision || !available.value || fleet.sending) return true
  return panel.value === 'confirm' ? !!(blocking.value || issue.value) : !car.value.writePending
})
const frameType = ref('')
const frameChoices = computed(() => [...(writing.value ? ['写卡帧'] : ['读卡帧', '停读帧']), '停车帧', '解除帧'])
const isTrafficFrame = computed(() => ['停车帧', '解除帧'].includes(frameType.value))
const frame = computed(() => isTrafficFrame.value ? trafficPreview(live ? car.value.carId : carId.value, frameType.value === '停车帧')
  : previewFrame(live && frameType.value === '停读帧' ? { ...car.value, read: { speed: car.value.readSpeed } } : car.value,
    command.value, frameType.value === '停读帧'))
const message = ref('')
const copied = ref(false)
let timer, toastTimer, copiedTimer, topbarObserver

onMounted(() => {
  const topbar = root.value.closest('.main')?.querySelector('.topbar')
  if (!topbar) return
  topbarObserver = new ResizeObserver(() => root.value?.style.setProperty('--rfid-top', topbar.offsetHeight + 'px'))
  topbarObserver.observe(topbar)
})

function toast(text) {
  message.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { message.value = '' }, 2400)
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    if (!modal.value?.open) return toast('UID 已复制')
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 1500)
  } catch {
    if (modal.value?.open) {
      const range = document.createRange()
      range.selectNodeContents(modal.value.querySelector('pre'))
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
    } else toast('浏览器未允许复制，请手动选择 UID')
  }
}
function changeSpeed(step) {
  const read = car.value.read
  read.speed = Math.min(32767, Math.max(-32768, Math.trunc(Number(read.speed) || 0) + step))
}
async function chooseTab() {
  if (busy.value) return
  writing.value = !writing.value
  await nextTick()
  document.getElementById('rfid-tab-' + Number(writing.value))?.focus()
}
function toWrite(uid) {
  batch.value = false
  car.value.single.start = uid
  writing.value = true
  nextTick(() => document.getElementById('rfid-tab-1')?.focus())
}
function dispatch(action, fields = {}) {
  session.send([{ ...targetOf(car.value), action, ...fields }])
}
function startRead() {
  if (held.value || busy.value || issue.value || blocking.value) return
  if (live) {
    query.value = ''
    return dispatch('read', car.value.read)
  }
  const device = car.value
  const samples = sampleCards(device.read, Date.now())
  device.rows = []
  device.state = '模拟读取中'
  query.value = ''
  reading.value = true
  device.index++
  let offset = 0
  // 播放节奏仅用于预览，和车端速度、距离单位无关。
  const next = () => {
    if (!reading.value || heldIds.value.has(device.id)) return
    device.rows.push({ ...samples[offset++], time: Date.now() })
    if (offset < samples.length) timer = setTimeout(next, samples.length > 32 ? 75 : 550)
    else {
      device.state = '模拟读取完成'
      reading.value = false
    }
  }
  next()
}
function stopRead() {
  if (live) return dispatch('stopRead')
  clearTimeout(timer)
  reading.value = false
  car.value.state = '已停止模拟'
  car.value.index++
}
function startWrite() {
  if (held.value || busy.value || issue.value || blocking.value) return
  if (live) return dispatch(batch.value ? 'batch' : 'write', {
    ...dialogTarget.value, confirmed: true, groups: plan.value,
    mode: car.value.flags.reduce((mask, enabled, i) => mask | (Number(enabled) << i), 0)
  })
  const device = car.value
  const snapshot = plan.value.map(group => ({ ...group, command: command.value }))
  completed.value = 0
  writingNow.value = true
  device.writeState = ''
  device.index++
  // 按组播放模拟进度，为停车保留操作时间。这里没有车端回执。
  const next = () => {
    if (!writingNow.value || heldIds.value.has(device.id)) return
    device.log.unshift({ ...snapshot[completed.value], time: Date.now() })
    completed.value++
    if (completed.value < snapshot.length) timer = setTimeout(next, 1000)
    else {
      writingNow.value = false
      device.writeState = '本次完成 ' + completed.value + ' 组'
      toast('已生成 ' + completed.value + ' 组模拟写卡记录')
    }
  }
  timer = setTimeout(next, 1500)
}
function holdTraffic(all) {
  if (live) {
    modal.value.close()
    return dispatch(all ? 'holdAll' : 'hold')
  }
  // 0x02 交管和 0x09 停止读卡是两条独立命令。交管仅打断本页的模拟播放。
  const device = car.value
  for (const target of all ? cars.value : [device]) heldIds.value.add(target.id)
  clearTimeout(timer)
  if (reading.value) device.state = '交管中断读卡'
  if (writingNow.value) device.writeState = '交管中断，已完成 ' + completed.value + ' / ' + plan.value.length + ' 组'
  reading.value = false
  writingNow.value = false
  modal.value.close()
  toast((all ? '全部模拟车' : device.title) + ' 已模拟交管停车')
}
function download() {
  const rows = exportRoadInfo([...records.value].reverse())
  downloadText(car.value.title + (live ? '-读卡-' : '-模拟读卡-') + rows[0].rfid + '.json', JSON.stringify(rows, null, 2))
}
async function addGroup() {
  if (plan.value.length >= groupLimit) return
  car.value.groups.push({ start: '', end: '', target: '' })
  car.value.selected = plan.value.length - 1
  await nextTick()
  document.querySelector('.rfid .queue .latest')?.scrollIntoView({ block: 'nearest' })
  document.querySelector('.rfid input[aria-label="查找起始 UID"]')?.focus()
}
function removeGroup(i) {
  const device = car.value
  device.groups.splice(i, 1)
  if (i < device.selected || device.selected >= device.groups.length) device.selected--
}
function openPanel(name) {
  if (name === 'confirm' && (held.value || busy.value || issue.value || blocking.value)) return
  if (live) dialogTarget.value = targetOf(car.value)
  if (name === 'release') {
    releaseIds.value = stoppedCars.value.includes(car.value) ? [carId.value] : []
    if (live) releaseTargets.value = stoppedCars.value.map(targetOf)
  }
  panel.value = name
  frameType.value = frameChoices.value[0]
  copied.value = false
  nextTick(() => {
    modal.value.showModal()
    modal.value.scrollTop = 0
  })
}
function accept() {
  const device = car.value
  if (dialogBlocked.value) return
  if (live && panel.value === 'probe') {
    session.send([{ action: 'heartbeat', connectionId: probeId.value, carId: 0, confirmed: true }])
  } else if (live && panel.value === 'finish') {
    dispatch('finishWrite', { ...dialogTarget.value, confirmed: true })
  } else if (live && panel.value === 'release') {
    if (!releasable.value) return
    session.send(releaseTargets.value.filter(t => releaseIds.value.includes(t.connectionId))
      .map(t => ({ ...t, action: 'release', confirmed: true })))
  } else if (panel.value === 'release') {
    const released = stoppedCars.value.filter(item => releaseIds.value.includes(item.id))
    for (const item of released) heldIds.value.delete(item.id)
    toast(released.map(item => item.title).join('、') + ' 已解除模拟交管')
  } else if (panel.value === 'confirm') {
    startWrite()
  } else if (panel.value === 'reset') {
    cars.value[carId.value - 1] = makeDemo(carId.value)
    query.value = ''
    toast('已恢复当前小车的示例数据')
  } else if (panel.value === 'clear') {
    device.rows = []
    device.state = '等待读取'
    query.value = ''
  }
  modal.value.close()
}
onBeforeUnmount(() => {
  topbarObserver?.disconnect()
  clearTimeout(timer)
  clearTimeout(toastTimer)
  clearTimeout(copiedTimer)
})
</script>

<style scoped src="../collector/rfid.css"></style>
