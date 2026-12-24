<template>
  <div v-if="doc" class="proto-grid">
    <div class="card">
      <div class="card-head">
        <h3>协议方案</h3>
        <span class="badge blue" style="margin-left: auto">{{ doc.profiles.length }} 套</span>
      </div>
      <div class="proto-list">
        <div v-for="p in doc.profiles" :key="p.id" class="proto-item" :class="{ active: p.id === activeProfileId }" @click="selectProfile(p.id)">
          <b>{{ p.name || '未命名协议' }}</b>
          <span>{{ p.templates.length }} 个帧模板 · {{ p.deviceIdField ? 'ID字段 ' + p.deviceIdField : '按 IP 识别' }}</span>
        </div>
      </div>
      <div class="card-body" style="border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: 8px">
        <div class="btn-row">
          <button class="btn small primary" @click="addProfile">新增方案</button>
          <button class="btn small" @click="dupProfile">复制</button>
          <button class="btn small danger" @click="delProfile">删除</button>
        </div>
        <div class="divider" style="margin: 4px 0"></div>
        <div class="btn-row">
          <button class="btn small ghost" @click="fileInput?.click()">导入配置 JSON</button>
          <button class="btn small ghost" @click="exportConfig">导出配置</button>
        </div>
        <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onImportFile" />
        <p class="hint-line" style="margin: 0">兼容参考页「报文解析器」导出的 JSON 配置，导入后自动追加为新协议方案。</p>
      </div>
    </div>

    <div v-if="activeProfile" class="detail-col">
      <div class="card">
        <div class="card-head">
          <h3>方案基础设置</h3>
          <span class="spacer"></span>
          <span v-if="dirty" class="badge warn">● 有未保存修改</span>
          <button class="btn primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : isRunning ? '保存并生效' : '保存项目协议' }}</button>
        </div>
        <div class="card-body">
          <div class="form-grid">
            <div class="fld span2">
              <label>方案名称</label>
              <input v-model="activeProfile.name" maxlength="40" placeholder="例如：PLC 报文解析规范" />
            </div>
            <div class="fld span2">
              <label>设备标识字段（小车ID）</label>
              <input v-model="activeProfile.deviceIdField" placeholder="例如：小车ID；留空则按远端 IP 识别" />
            </div>
            <div class="fld span2">
              <label>每行提取正则（仅手动调试 / 按行文本解析）</label>
              <input v-model="activeProfile.lineRegex" placeholder="留空按默认方式提取；匹配后取捕获组 1" spellcheck="false" />
            </div>
            <label class="switch">
              <input type="checkbox" v-model="activeProfile.lineRegexSkip" />
              <span class="track"></span>
              <span>没匹配上的行不参与解析</span>
            </label>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>帧模板</h3>
          <div class="btn-row" style="margin-left: auto">
            <button class="btn small primary" title="粘贴一段报文，逐字节手动规划匹配区域、缺省值、长度字段并新建帧模板" @click="openTemplateBuilder">从报文新建模板</button>
            <button class="btn small" @click="addTemplate">新增模板</button>
            <button class="btn small" @click="dupTemplate">复制</button>
            <button class="btn small danger" @click="delTemplate">删除</button>
            <button class="btn small ghost" @click="resetTemplates">恢复默认</button>
            <button class="btn small ghost" type="button" title="粘贴或选择帧模板 JSON（可多个），追加到当前协议，不覆盖已有模板" @click="openTransfer('templates')">导入模板</button>
            <button class="btn small ghost" type="button" title="导出当前协议的全部帧模板（含字段表）" @click="exportTemplates">导出模板</button>
          </div>
        </div>
        <div class="card-body">
          <div class="tpl-list">
            <button v-for="t in activeProfile.templates" :key="t.id" class="tpl-chip" :class="{ active: t.id === activeTplId }" @click="selectTemplate(t.id)">
              <b>{{ t.name || '未命名模板' }}</b>
              <span>{{ t.matchRegex ? ((t.regexMode === 'frame' ? '整帧 ' : '正则 ') + t.matchRegex) : (t.match ? ((Number(t.matchOffset) > 0 ? '@' + Number(t.matchOffset) + ' ' : '') + t.match) : '—') }}<template v-if="t.fixedChecks && t.fixedChecks.length"> · 另 {{ t.fixedChecks.length }} 处固定</template></span>
            </button>
            <div v-if="!activeProfile.templates.length" class="empty" style="padding: 12px; width: 100%">还没有帧模板，点击「新增模板」创建</div>
          </div>
          <p class="hint-line">
            帧模板按「帧标识」区分，例如上行帧以 <code>C5 56</code> 开头、下行帧以 <code>D5 56</code> 开头。也可把「帧标识偏移」设为非 0（如偏移 6），只严格匹配帧内某一段命令标识，前面字节由长度字段或字段表定义。帧头会变的协议可用「识别帧头」正则，例如 <code>^C5(56|57)</code>；定长帧或带起止符的协议可用「匹配整帧」正则，例如 <code>^7E.*?7E</code>。
          </p>
        </div>
      </div>

      <template v-if="activeTemplate">
        <div class="card">
          <div class="card-head">
            <h3>模板参数 · {{ activeTemplate.name || '未命名模板' }}</h3>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="fld span2">
                <label>模板名称</label>
                <input v-model="activeTemplate.name" placeholder="例如：上行帧" />
              </div>
              <div class="fld">
                <label>方向</label>
                <select v-model="activeTemplate.direction">
                  <option value="">未指定</option>
                  <option value="TX">TX（上行 / 发送）</option>
                  <option value="RX">RX（下行 / 接收）</option>
                </select>
              </div>
              <div class="fld">
                <label>帧标识（十六进制）</label>
                <input v-model="activeTemplate.match" placeholder="如 C5 56" spellcheck="false" />
              </div>
              <div class="fld">
                <label>帧标识偏移（0 = 帧开头）</label>
                <input type="number" min="0" v-model.number="activeTemplate.matchOffset" title="大于 0 时表示在帧内该固定偏移处严格匹配" />
              </div>
              <div class="fld span2">
                <label>帧标识正则（可选）</label>
                <input v-model="activeTemplate.matchRegex" placeholder="如 ^C5(56|57)，留空用左侧帧标识" spellcheck="false" />
              </div>
              <div class="fld">
                <label>正则用法</label>
                <select v-model="activeTemplate.regexMode">
                  <option value="header">识别帧头（按长度切帧）</option>
                  <option value="frame">匹配整帧（正则定帧范围）</option>
                </select>
              </div>
              <div class="fld">
                <label>长度偏移</label>
                <input type="number" min="0" v-model.number="activeTemplate.lenOffset" />
              </div>
              <div class="fld">
                <label>长度字节数</label>
                <input type="number" min="0" v-model.number="activeTemplate.lenSize" />
              </div>
              <div class="fld">
                <label>长度字节序</label>
                <select v-model="activeTemplate.lenEndian">
                  <option value="be">大端（高位在前）</option>
                  <option value="le">小端（低位在前）</option>
                </select>
              </div>
              <div class="fld">
                <label>长度含义</label>
                <select v-model="activeTemplate.lenMode">
                  <option value="payload">数据区长度</option>
                  <option value="total">整帧长度</option>
                  <option value="custom">自定义计入区段</option>
                  <option value="check">仅校验允许值（不切帧）</option>
                  <option value="ignore">忽略（不切帧也不校验）</option>
                  <option value="none">无长度字段</option>
                </select>
              </div>
              <div v-if="activeTemplate.lenMode === 'custom'" class="fld">
                <label>不计入长度的固定字节数</label>
                <input type="number" min="0" v-model.number="activeTemplate.lenFixedOverhead" title="整帧长度 = 长度字段值 + 此字节数" />
              </div>
              <div v-if="activeTemplate.lenMode !== 'none' && activeTemplate.lenMode !== 'ignore'" class="fld">
                <label>长度允许值（逗号分隔，可空）</label>
                <input
                  :value="(activeTemplate.lenAllowedValues || []).join(', ')"
                  placeholder="如 6 或 6, 8, 12"
                  spellcheck="false"
                  title="留空表示不限制允许值；可同时配合最小值/最大值校验"
                  @change="setLenAllowedText($event.target.value)"
                />
              </div>
              <div v-if="activeTemplate.lenMode !== 'none' && activeTemplate.lenMode !== 'ignore'" class="fld">
                <label>长度最小值（可空）</label>
                <input
                  :value="activeTemplate.lenMinValue ?? ''"
                  placeholder="如 4"
                  inputmode="numeric"
                  @change="setLenBound('lenMinValue', $event.target.value)"
                />
              </div>
              <div v-if="activeTemplate.lenMode !== 'none' && activeTemplate.lenMode !== 'ignore'" class="fld">
                <label>长度最大值（可空）</label>
                <input
                  :value="activeTemplate.lenMaxValue ?? ''"
                  placeholder="如 64"
                  inputmode="numeric"
                  @change="setLenBound('lenMaxValue', $event.target.value)"
                />
              </div>
              <div v-if="activeTemplate.lenMode === 'check' || activeTemplate.lenMode === 'ignore'" class="fld">
                <label>示例默认值（组帧写入）</label>
                <input type="number" min="0" v-model.number="activeTemplate.lenDefaultValue" title="组帧时写入长度字段的固定值；check 模式下若不符合允许值会取允许值首项" />
              </div>
              <div class="fld">
                <label>CRC 字节数</label>
                <select v-model.number="activeTemplate.crcLen">
                  <option :value="0">无 CRC</option>
                  <option :value="1">1 字节</option>
                  <option :value="2">2 字节</option>
                  <option :value="4">4 字节</option>
                </select>
              </div>
              <div class="fld">
                <label>CRC 算法</label>
                <select v-model="activeTemplate.crcAlgo">
                  <option value="modbus">CRC16-Modbus</option>
                  <option value="ccitt">CRC16-CCITT</option>
                  <option value="xmodem">CRC16-XMODEM</option>
                  <option value="none">不校验</option>
                </select>
              </div>
              <div class="fld">
                <label>CRC 字节序</label>
                <select v-model="activeTemplate.crcEndian">
                  <option value="be">大端（高位在前）</option>
                  <option value="le">小端（低位在前）</option>
                </select>
              </div>
              <div class="fld span4">
                <label>备注</label>
                <input v-model="activeTemplate.note" />
              </div>
            </div>
            <p v-if="activeTemplate.lenMode === 'custom'" class="hint-line" style="margin: 6px 0 0">
              自定义长度：整帧长度 = 长度字段值 + {{ activeTemplate.lenFixedOverhead || 0 }} 字节（不计入长度的固定字节）<template v-if="activeTemplate.lenCountRanges && activeTemplate.lenCountRanges.length">；标记计入长度的区段：{{ activeTemplate.lenCountRanges.map(r => '#' + r.offset + '~#' + (r.offset + r.size - 1)).join('、') }}</template>
            </p>
            <p v-else-if="activeTemplate.lenMode === 'check'" class="hint-line" style="margin: 6px 0 0">
              仅校验：长度字段不参与切帧，帧范围按下一个匹配帧头切分（最后一帧由超时/结束冲刷），解析后按允许值 / 最小值 / 最大值校验长度值。
            </p>
            <p v-else-if="activeTemplate.lenMode === 'ignore'" class="hint-line" style="margin: 6px 0 0">
              忽略：长度字段不参与切帧也不校验，帧范围按下一个匹配帧头切分；组帧时写入「示例默认值」。
            </p>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>附加固定匹配条件</h3>
            <div class="btn-row" style="margin-left: auto">
              <button class="btn small" @click="addFixedCheck">＋ 添加固定条件</button>
            </div>
          </div>
          <div class="card-body">
            <p class="hint-line" style="margin-top: 0">
              除上方「帧标识」之外的其他固定字节条件：可位于帧内任意偏移、可配置多处；全部条件同时满足才算命中该模板，上方「帧标识」作为扫描定位锚点，首字节即帧头。
            </p>
            <div v-if="!(activeTemplate.fixedChecks || []).length" class="empty" style="padding: 12px">暂无附加固定匹配条件</div>
            <div v-else class="fixed-check-list">
              <div
                v-for="(fc, i) in activeTemplate.fixedChecks"
                :key="i"
                class="form-grid"
                style="grid-template-columns: 1.2fr 100px 1.8fr auto; align-items: end; gap: 8px; margin-bottom: 8px"
              >
                <div class="fld">
                  <label>条件名称</label>
                  <input v-model="fc.name" placeholder="如 固定类型" />
                </div>
                <div class="fld">
                  <label>帧内偏移</label>
                  <input type="number" min="0" v-model.number="fc.offset" />
                </div>
                <div class="fld">
                  <label>固定值（HEX）</label>
                  <input v-model="fc.hex" placeholder="如 00 00 或 01" spellcheck="false" />
                </div>
                <button class="btn small ghost" @click="activeTemplate.fixedChecks.splice(i, 1)">删除</button>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>字段表</h3>
            <div class="btn-row" style="margin-left: auto">
              <button class="btn small primary" title="粘贴一段报文，按字节合并分组成字段" @click="openFieldBuilder">从报文配置字段</button>
              <button class="btn small" @click="addField">添加字段</button>
              <button class="btn small ghost" title="按字段顺序重新计算非负偏移" @click="autoOffset">按顺序续接偏移</button>
              <button class="btn small ghost" type="button" title="粘贴或选择字段表 JSON，替换或追加到当前模板" @click="openTransfer('fields')">导入字段</button>
              <button class="btn small ghost" type="button" title="导出当前模板的字段表" :disabled="!activeTemplate.fields.length" @click="exportFields">导出字段</button>
            </div>
          </div>
          <div class="card-body">
            <div class="table-wrap">
              <table class="fields-table">
                <thead>
                  <tr>
                    <th style="width: 19%">名称</th>
                    <th style="width: 64px">偏移</th>
                    <th style="width: 58px">长度</th>
                    <th style="width: 112px">类型</th>
                    <th style="width: 124px">字节序</th>
                    <th style="width: 108px">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="(f, i) in activeTemplate.fields" :key="i">
                    <tr>
                      <td><input v-model="f.name" /></td>
                      <td><input type="number" v-model.number="f.offset" title="负数表示从帧尾倒数，如 -2 = 最后 2 字节" /></td>
                      <td><input type="number" min="0" v-model.number="f.size" /></td>
                      <td>
                        <select v-model="f.type">
                          <option v-for="o in typeOptions" :key="o[0]" :value="o[0]">{{ o[1] }}</option>
                        </select>
                      </td>
                      <td>
                        <select v-model="f.endian">
                          <option v-for="o in endianOptions" :key="o[0]" :value="o[0]">{{ o[1] }}</option>
                        </select>
                      </td>
                      <td style="white-space: nowrap">
                        <button class="icon-btn" :title="f.type === 'bits' ? '位定义' : '单位 / 系数 / 枚举'" @click="toggleExpand(i)">{{ expandedIndex === i ? '▾' : '▸' }}</button>
                        <button class="icon-btn" title="上移" @click="moveField(i, -1)">↑</button>
                        <button class="icon-btn" title="下移" @click="moveField(i, 1)">↓</button>
                        <button class="icon-btn danger" title="删除" @click="delField(i)">✕</button>
                      </td>
                    </tr>
                    <tr v-if="expandedIndex === i">
                      <td colspan="6">
                        <div class="field-extra">
                          <template v-if="f.type === 'bits'">
                            <div class="hint" style="margin-bottom: 8px">位定义（高位在上） · 共 {{ (f.size | 0) * 8 }} 位</div>
                            <div class="bit-grid">
                              <div class="bit-row head"><span>位</span><span>名称</span><span>为 1 时</span><span>为 0 时</span></div>
                              <div v-for="k in bitIndexes(f)" :key="k" class="bit-row">
                                <span class="bidx">bit {{ k }}</span>
                                <input :value="getBit(f, k).name" placeholder="名称，如 使能" @input="setBit(f, k, 'name', $event.target.value)" />
                                <input :value="getBit(f, k).on" placeholder="置 1 时含义" @input="setBit(f, k, 'on', $event.target.value)" />
                                <input :value="getBit(f, k).off" placeholder="置 0 时含义" @input="setBit(f, k, 'off', $event.target.value)" />
                              </div>
                            </div>
                            <div class="fld" style="margin-top: 10px"><label>说明</label><input v-model="f.note" /></div>
                          </template>
                          <div v-else class="form-grid" style="grid-template-columns: 1fr 1.2fr 2fr 2fr">
                            <div class="fld"><label>单位</label><input v-model="f.unit" placeholder="mm / mm/s" /></div>
                            <div class="fld"><label>系数（显示值 = 原值 × 系数）</label><input v-model.number="f.scale" type="number" step="any" /></div>
                            <div class="fld">
                              <label>枚举（每行 值=含义）</label>
                              <textarea v-model="f.enumText" rows="2" placeholder="0=停止&#10;1=运行"></textarea>
                            </div>
                            <div class="fld"><label>说明</label><input v-model="f.note" /></div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </template>
                  <tr v-if="!activeTemplate.fields.length">
                    <td colspan="6"><div class="empty" style="padding: 18px">还没有字段，点击「添加字段」</div></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
  <div v-else class="card"><div class="empty">正在加载协议配置…</div></div>
  <MessageFieldBuilderModal
    v-if="builderOpen && activeTemplate"
    :existing-fields="activeTemplate.fields"
    :template-name="activeTemplate.name"
    @close="builderOpen = false"
    @apply="applyBuilderFields"
  />
  <TemplateBuilderModal
    v-if="templateBuilderOpen && activeProfile"
    :suggested-name="templateBuilderSuggestedName"
    :profile-id="activeProfile.id"
    :existing-templates="activeProfile.templates"
    :initial-sample="templateBuilderSeed"
    @close="templateBuilderOpen = false"
    @create="createTemplateFromBuilder"
    @update="updateTemplateFromBuilder"
  />
  <TemplateTransferModal
    v-if="transferMode"
    :mode="transferMode"
    :protocol-name="activeProfile?.name || ''"
    :template-name="activeTemplate?.name || ''"
    :existing-templates="activeProfile?.templates || []"
    :existing-fields="activeTemplate?.fields || []"
    @close="transferMode = ''"
    @apply="applyTransfer"
  />
</template>

<script setup>
import { editingId, projectUrl, isRunning, guardSelection } from '../platform/projects.js'
const editorProject = editingId.value
const scoped = path => projectUrl(path, editorProject)

import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { get, put, postText, downloadText } from '../api'
import { store, showToast } from '../store'
import MessageFieldBuilderModal from '../components/MessageFieldBuilderModal.vue'
import TemplateBuilderModal from '../components/TemplateBuilderModal.vue'
import TemplateTransferModal from '../components/TemplateTransferModal.vue'
import { exportFieldTable, exportProfileTemplates, transferFileName } from '../lib/frameTemplateTransfer'

const typeOptions = [
  ['u', '无符号整数'],
  ['i', '有符号整数'],
  ['f32', '32 位浮点数'],
  ['bytes', '字节数组（HEX）'],
  ['hex', '十六进制'],
  ['ascii', 'ASCII 字符串'],
  ['string', '字符串（UTF-8/GBK）'],
  ['bits', '位域']
]
const endianOptions = [
  ['be', 'ABCD 大端'],
  ['le', 'DCBA 小端'],
  ['badc', 'BADC 字节交换'],
  ['cdab', 'CDAB 字交换']
]

const doc = ref(null)
const savedSnapshot = ref('')
const activeProfileId = ref('')
const activeTplId = ref('')
const expandedIndex = ref(-1)
const defaultTemplates = ref([])
const fileInput = ref(null)
const saving = ref(false)
const builderOpen = ref(false)
const templateBuilderOpen = ref(false)
const templateBuilderSuggestedName = ref('新帧模板')
const templateBuilderSeed = ref('')
const transferMode = ref('')

const dirty = computed(() => !!doc.value && JSON.stringify(doc.value) !== savedSnapshot.value)
const activeProfile = computed(() => {
  if (!doc.value) return null
  return doc.value.profiles.find(p => p.id === activeProfileId.value) || doc.value.profiles[0] || null
})
const activeTemplate = computed(() => {
  const p = activeProfile.value
  if (!p || !p.templates.length) return null
  return p.templates.find(t => t.id === activeTplId.value) || p.templates[0]
})

function newId(prefix) {
  return prefix + '_' + Math.random().toString(36).slice(2, 9)
}

const LEN_MODES = ['payload', 'total', 'none', 'custom', 'check', 'ignore']
const FIELD_KINDS = ['match', 'length', 'crc']

function normalizeTemplate(t) {
  t = t && typeof t === 'object' ? t : {}
  t.id = t.id || newId('tpl')
  t.name = t.name || '帧模板'
  t.direction = t.direction || ''
  t.match = t.match || ''
  t.matchOffset = Math.max(0, Number(t.matchOffset) || 0)
  t.matchRegex = t.matchRegex || ''
  t.regexMode = t.regexMode === 'frame' ? 'frame' : 'header'
  t.fixedChecks = Array.isArray(t.fixedChecks)
    ? t.fixedChecks.map((c, idx) => ({
        offset: Math.max(0, Number(c?.offset) || 0),
        hex: String(c?.hex || '').trim(),
        name: String(c?.name || '').trim() || `固定匹配 ${idx + 2}`
      })).filter(c => c.hex)
    : []
  t.lenOffset = Number(t.lenOffset) || 0
  t.lenSize = Math.max(0, Number(t.lenSize) || 0)
  t.lenEndian = t.lenEndian === 'le' ? 'le' : 'be'
  t.lenMode = LEN_MODES.includes(t.lenMode) ? t.lenMode : 'payload'
  t.lenFixedOverhead = Math.max(0, Number(t.lenFixedOverhead) || 0)
  t.lenCountRanges = Array.isArray(t.lenCountRanges)
    ? t.lenCountRanges.map(r => ({ offset: Math.max(0, Number(r.offset) || 0), size: Math.max(0, Number(r.size) || 0) })).filter(r => r.size > 0)
    : []
  t.lenAllowedValues = Array.isArray(t.lenAllowedValues)
    ? [...new Set(t.lenAllowedValues.map(v => Number(v)).filter(v => Number.isFinite(v) && v >= 0).map(v => Math.floor(v)))].sort((a, b) => a - b)
    : []
  const parseBound = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Math.max(0, Math.floor(Number(v)))
  t.lenMinValue = parseBound(t.lenMinValue)
  t.lenMaxValue = parseBound(t.lenMaxValue)
  if (t.lenMinValue != null && t.lenMaxValue != null && t.lenMinValue > t.lenMaxValue) {
    const tmp = t.lenMinValue
    t.lenMinValue = t.lenMaxValue
    t.lenMaxValue = tmp
  }
  t.lenDefaultValue = Math.max(0, Number(t.lenDefaultValue) || 0)
  t.crcLen = Number(t.crcLen) || 0
  t.crcAlgo = t.crcAlgo || 'none'
  t.crcEndian = t.crcEndian === 'le' ? 'le' : 'be'
  t.note = t.note || ''
  t.fields = (t.fields || []).map(f => {
    f.name = f.name || ''
    f.offset = Number(f.offset) || 0
    f.size = Number(f.size) || 0
    f.type = f.type || 'u'
    f.endian = f.endian || 'be'
    f.unit = f.unit || ''
    f.scale = f.scale == null ? 1 : Number(f.scale)
    f.enumText = f.enumText || ''
    f.note = f.note || ''
    f.defaultValue = f.defaultValue || ''
    f.kind = FIELD_KINDS.includes(String(f.kind || '').trim().toLowerCase()) ? String(f.kind).trim().toLowerCase() : ''
    if (!Array.isArray(f.bitList)) f.bitList = []
    return f
  })
  return t
}

function normalizeDoc(raw) {
  const d = raw && typeof raw === 'object' ? raw : { profiles: [] }
  d.profiles = (d.profiles || []).map(p => {
    p.id = p.id || newId('proto')
    p.name = p.name || '未命名协议'
    p.lineRegex = p.lineRegex || ''
    p.lineRegexSkip = !!p.lineRegexSkip
    p.deviceIdField = p.deviceIdField || ''
    p.templates = (p.templates || []).map(normalizeTemplate)
    return p
  })
  return d
}

function isStructuralKind(f) {
  return FIELD_KINDS.includes(String(f?.kind || '').trim().toLowerCase())
}

function setLenAllowedText(text) {
  const t = activeTemplate.value
  if (!t) return
  t.lenAllowedValues = [...new Set(
    String(text || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(s => /^\d+$/.test(s)).map(s => parseInt(s, 10))
  )].sort((a, b) => a - b)
}

function setLenBound(key, text) {
  const t = activeTemplate.value
  if (!t) return
  const s = String(text ?? '').trim()
  if (s === '' || !/^\d+$/.test(s)) {
    t[key] = null
  } else {
    t[key] = parseInt(s, 10)
  }
  if (t.lenMinValue != null && t.lenMaxValue != null && t.lenMinValue > t.lenMaxValue) {
    const tmp = t.lenMinValue
    t.lenMinValue = t.lenMaxValue
    t.lenMaxValue = tmp
  }
}

function addFixedCheck() {
  const t = activeTemplate.value
  if (!t) return
  if (!Array.isArray(t.fixedChecks)) t.fixedChecks = []
  const nextIdx = t.fixedChecks.length + 2
  t.fixedChecks.push({ offset: 0, hex: '', name: `固定匹配 ${nextIdx}` })
}

function syncNames() {
  const map = {}
  for (const p of doc.value.profiles || []) map[p.id] = p.name
  if (isRunning.value) store.protocolNames = map
}

function applyDoc(raw, keepProfileId) {
  const d = normalizeDoc(raw)
  doc.value = d
  savedSnapshot.value = JSON.stringify(d)
  const preferred = keepProfileId && d.profiles.some(p => p.id === keepProfileId) ? keepProfileId
    : (d.profiles.some(p => p.id === d.activeProfile) ? d.activeProfile : (d.profiles[0]?.id || ''))
  activeProfileId.value = preferred
  const prof = d.profiles.find(p => p.id === preferred) || d.profiles[0]
  activeTplId.value = prof?.templates?.[0]?.id || ''
  expandedIndex.value = -1
  syncNames()
}

async function load() {
  try {
    const [raw, defaults] = await Promise.all([
      get(scoped('/api/protocols')),
      get(scoped('/api/protocols/defaults')).catch(() => ({ templates: [] }))
    ])
    defaultTemplates.value = defaults.templates || []
    applyDoc(raw)
  } catch (e) {
    showToast('加载协议配置失败：' + e.message)
  }
}

function selectProfile(id) {
  activeProfileId.value = id
  const p = activeProfile.value
  activeTplId.value = p?.templates?.[0]?.id || ''
  expandedIndex.value = -1
}

function selectTemplate(id) {
  activeTplId.value = id
  expandedIndex.value = -1
}

function uniqueProfileName(base) {
  let name = base
  let n = 2
  while (doc.value.profiles.some(p => p.name === name)) name = `${base} (${n++})`
  return name
}

function addProfile() {
  let n = doc.value.profiles.length + 1
  let name = '新协议 ' + n
  while (doc.value.profiles.some(p => p.name === name)) name = '新协议 ' + (++n)
  const tpl = {
    id: newId('tpl'), name: '帧模板 1', direction: '', match: '', matchOffset: 0, matchRegex: '', regexMode: 'header',
    fixedChecks: [],
    lenOffset: 0, lenSize: 0, lenEndian: 'be', lenMode: 'none',
    lenFixedOverhead: 0, lenCountRanges: [],
    lenAllowedValues: [], lenMinValue: null, lenMaxValue: null, lenDefaultValue: 0,
    crcLen: 0, crcAlgo: 'none', crcEndian: 'be', note: '',
    fields: [{ name: '帧头', kind: 'match', offset: 0, size: 1, type: 'hex', endian: 'be', unit: '', scale: 1, enumText: '', note: '', bitList: [] }]
  }
  const p = { id: newId('proto'), name, lineRegex: '', lineRegexSkip: false, deviceIdField: '', templates: [tpl] }
  doc.value.profiles.push(p)
  selectProfile(p.id)
  showToast(`已新增协议「${name}」，请填写帧标识与长度规则`)
}

function dupProfile() {
  const cur = activeProfile.value
  if (!cur) return
  const copy = JSON.parse(JSON.stringify(cur))
  copy.id = newId('proto')
  copy.name = uniqueProfileName((cur.name || '协议') + ' 副本')
  copy.templates.forEach(t => { t.id = newId('tpl') })
  doc.value.profiles.push(copy)
  selectProfile(copy.id)
  showToast(`已复制为「${copy.name}」`)
}

function delProfile() {
  if (doc.value.profiles.length <= 1) { showToast('至少保留一个协议方案'); return }
  const cur = activeProfile.value
  if (!cur) return
  if (!confirm(`确定删除协议方案「${cur.name}」吗？`)) return
  doc.value.profiles = doc.value.profiles.filter(p => p.id !== cur.id)
  doc.value.activeProfile = doc.value.profiles[0]?.id || ''
  selectProfile(doc.value.profiles[0]?.id || '')
  syncNames()
  showToast('已删除协议方案，记得点击「保存并生效」')
}

function addTemplate() {
  const p = activeProfile.value
  if (!p) return
  let n = p.templates.length + 1
  let name = '帧模板 ' + n
  while (p.templates.some(t => t.name === name)) name = '帧模板 ' + (++n)
  const t = {
    id: newId('tpl'), name, direction: '', match: '', matchOffset: 0, matchRegex: '', regexMode: 'header',
    fixedChecks: [],
    lenOffset: 0, lenSize: 0, lenEndian: 'be', lenMode: 'none',
    lenFixedOverhead: 0, lenCountRanges: [],
    lenAllowedValues: [], lenMinValue: null, lenMaxValue: null, lenDefaultValue: 0,
    crcLen: 0, crcAlgo: 'none', crcEndian: 'be', note: '',
    fields: [{ name: '帧头', kind: 'match', offset: 0, size: 1, type: 'hex', endian: 'be', unit: '', scale: 1, enumText: '', note: '', defaultValue: '', bitList: [] }]
  }
  p.templates.push(t)
  selectTemplate(t.id)
}

function dupTemplate() {
  const p = activeProfile.value
  const t = activeTemplate.value
  if (!p || !t) return
  const copy = JSON.parse(JSON.stringify(t))
  copy.id = newId('tpl')
  let name = t.name + ' 副本'
  let n = 2
  while (p.templates.some(x => x.name === name)) name = t.name + ' 副本 ' + (n++)
  copy.name = name
  p.templates.push(copy)
  selectTemplate(copy.id)
}

function delTemplate() {
  const p = activeProfile.value
  const t = activeTemplate.value
  if (!p || !t) return
  if (p.templates.length <= 1) { showToast('至少保留一个帧模板'); return }
  if (!confirm(`确定删除帧模板「${t.name}」吗？`)) return
  p.templates = p.templates.filter(x => x.id !== t.id)
  selectTemplate(p.templates[0]?.id || '')
}

function resetTemplates() {
  const p = activeProfile.value
  if (!p) return
  if (!confirm('把当前协议的帧模板恢复为默认的两个模板？当前修改会丢失。')) return
  if (!defaultTemplates.value.length) { showToast('默认模板尚未加载'); return }
  p.templates = JSON.parse(JSON.stringify(defaultTemplates.value)).map(t => normalizeTemplate({ ...t, id: newId('tpl') }))
  selectTemplate(p.templates[0]?.id || '')
  showToast('已恢复默认模板，记得点击「保存并生效」')
}

function addField() {
  const t = activeTemplate.value
  if (!t) return
  let next = 0
  for (const f of t.fields) {
    if ((f.offset | 0) >= 0) next = Math.max(next, (f.offset | 0) + (f.size | 0))
  }
  t.fields.push({ name: '新字段', kind: '', offset: next, size: 1, type: 'u', endian: 'be', unit: '', scale: 1, enumText: '', note: '', defaultValue: '', bitList: [] })
  expandedIndex.value = t.fields.length - 1
}

function uniqueTemplateName(base) {
  const p = activeProfile.value
  let name = base
  let n = 2
  while (p?.templates?.some(t => t.name === name)) name = `${base} ${n++}`
  return name
}

function openTemplateBuilder() {
  if (!activeProfile.value) return
  templateBuilderSuggestedName.value = uniqueTemplateName('新帧模板')
  templateBuilderSeed.value = ''
  templateBuilderOpen.value = true
}

function createTemplateFromBuilder(payload) {
  const p = activeProfile.value
  if (!p || !payload) return
  const baseName = (payload.name || '').trim() || '新帧模板'
  let finalName = baseName
  let n = 2
  while (p.templates.some(t => t.name === finalName)) finalName = `${baseName} (${n++})`
  const tpl = normalizeTemplate({
    id: newId('tpl'),
    name: finalName,
    direction: payload.direction || '',
    match: payload.match || '',
    matchOffset: Math.max(0, Number(payload.matchOffset) || 0),
    matchRegex: '',
    regexMode: 'header',
    fixedChecks: Array.isArray(payload.fixedChecks) ? payload.fixedChecks : [],
    lenOffset: Number(payload.lenOffset) || 0,
    lenSize: Number(payload.lenSize) || 0,
    lenEndian: payload.lenEndian === 'le' ? 'le' : 'be',
    lenMode: LEN_MODES.includes(payload.lenMode) ? payload.lenMode : 'none',
    lenFixedOverhead: Math.max(0, Number(payload.lenFixedOverhead) || 0),
    lenCountRanges: Array.isArray(payload.lenCountRanges)
      ? payload.lenCountRanges.map(r => ({ offset: Math.max(0, Number(r.offset) || 0), size: Math.max(0, Number(r.size) || 0) })).filter(r => r.size > 0)
      : [],
    lenAllowedValues: Array.isArray(payload.lenAllowedValues) ? payload.lenAllowedValues : [],
    lenMinValue: payload.lenMinValue ?? null,
    lenMaxValue: payload.lenMaxValue ?? null,
    lenDefaultValue: payload.lenDefaultValue ?? 0,
    crcLen: Number(payload.crcLen) || 0,
    crcAlgo: payload.crcAlgo || 'modbus',
    crcEndian: payload.crcEndian === 'le' ? 'le' : 'be',
    note: (payload.note || '').trim(),
    fields: JSON.parse(JSON.stringify(payload.fields || []))
  })
  p.templates.push(tpl)
  activeTplId.value = tpl.id
  expandedIndex.value = -1
  templateBuilderOpen.value = false
  showToast(`已新建帧模板「${finalName}」，记得点击「保存并生效」`)
}

function mergeUpdateFields(existingFields, generatedFields) {
  const prev = Array.isArray(existingFields) ? existingFields : []
  const used = new Set()
  return (generatedFields || []).map(g => {
    const nf = JSON.parse(JSON.stringify(g))
    const idx = prev.findIndex((ef, i) => !used.has(i)
      && Number(ef.offset) === Number(nf.offset)
      && Number(ef.size) === Number(nf.size))
    if (idx < 0) return nf
    used.add(idx)
    const ef = prev[idx]
    if (String(ef.name || '').trim()) nf.name = ef.name
    if (ef.type) nf.type = ef.type
    if (!isStructuralKind(nf) && ef.endian) nf.endian = ef.endian
    nf.unit = ef.unit || ''
    nf.scale = ef.scale == null ? 1 : (Number(ef.scale) || 1)
    nf.enumText = ef.enumText || ''
    if (Array.isArray(ef.bitList) && ef.bitList.length) nf.bitList = JSON.parse(JSON.stringify(ef.bitList))
    return nf
  })
}

function updateTemplateFromBuilder(payload) {
  const p = activeProfile.value
  if (!p || !payload) return
  const t = p.templates.find(x => x.id === payload.templateId)
  if (!t) {
    showToast('未找到要更新的模板，可能已被删除')
    return
  }
  const baseName = (payload.name || '').trim() || t.name || '帧模板'
  let finalName = baseName
  let n = 2
  while (p.templates.some(x => x.id !== t.id && x.name === finalName)) finalName = `${baseName} (${n++})`
  const merged = normalizeTemplate({
    id: t.id,
    name: finalName,
    direction: payload.direction || '',
    match: payload.match || '',
    matchOffset: Math.max(0, Number(payload.matchOffset) || 0),
    matchRegex: '',
    regexMode: 'header',
    fixedChecks: Array.isArray(payload.fixedChecks) ? payload.fixedChecks : [],
    lenOffset: Number(payload.lenOffset) || 0,
    lenSize: Number(payload.lenSize) || 0,
    lenEndian: payload.lenEndian === 'le' ? 'le' : 'be',
    lenMode: LEN_MODES.includes(payload.lenMode) ? payload.lenMode : 'none',
    lenFixedOverhead: Math.max(0, Number(payload.lenFixedOverhead) || 0),
    lenCountRanges: Array.isArray(payload.lenCountRanges)
      ? payload.lenCountRanges.map(r => ({ offset: Math.max(0, Number(r.offset) || 0), size: Math.max(0, Number(r.size) || 0) })).filter(r => r.size > 0)
      : [],
    lenAllowedValues: Array.isArray(payload.lenAllowedValues) ? payload.lenAllowedValues : [],
    lenMinValue: payload.lenMinValue ?? null,
    lenMaxValue: payload.lenMaxValue ?? null,
    lenDefaultValue: payload.lenDefaultValue ?? 0,
    crcLen: Number(payload.crcLen) || 0,
    crcAlgo: payload.crcAlgo || 'modbus',
    crcEndian: payload.crcEndian === 'le' ? 'le' : 'be',
    note: (payload.note || '').trim(),
    fields: mergeUpdateFields(t.fields, payload.fields || [])
  })
  Object.assign(t, merged)
  activeTplId.value = t.id
  expandedIndex.value = -1
  templateBuilderOpen.value = false
  showToast(`已更新帧模板「${finalName}」，记得点击「保存并生效」`)
}

function openFieldBuilder() {
  if (!activeTemplate.value) return
  builderOpen.value = true
}

function applyBuilderFields(payload) {
  const t = activeTemplate.value
  if (!t || !payload) return
  const list = Array.isArray(payload.fields) ? JSON.parse(JSON.stringify(payload.fields)) : []
  const prevStructural = (t.fields || []).filter(isStructuralKind)
  for (const nf of list) {
    if (isStructuralKind(nf)) continue
    const hit = prevStructural.find(pf => Number(pf.offset) === Number(nf.offset) && Number(pf.size) === Number(nf.size))
    if (hit) nf.kind = hit.kind
  }
  if (payload.mode === 'replace') {
    t.fields = list
    showToast(`已替换为 ${list.length} 个字段，记得点击「保存并生效」`)
  } else {
    if (!list.length) return
    t.fields.push(...list)
    showToast(`已追加 ${list.length} 个新字段，记得点击「保存并生效」`)
  }
  expandedIndex.value = -1
  builderOpen.value = false
}

function autoOffset() {
  const t = activeTemplate.value
  if (!t) return
  let cur = 0
  for (const f of t.fields) {
    if ((f.offset | 0) < 0) continue
    f.offset = cur
    cur += (f.size | 0)
  }
  showToast('已按顺序续接偏移')
}

function toggleExpand(i) {
  expandedIndex.value = expandedIndex.value === i ? -1 : i
}

function moveField(i, dir) {
  const t = activeTemplate.value
  if (!t) return
  const j = i + dir
  if (j < 0 || j >= t.fields.length) return
  const arr = t.fields
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
  expandedIndex.value = -1
}

function delField(i) {
  const t = activeTemplate.value
  if (!t) return
  t.fields.splice(i, 1)
  expandedIndex.value = -1
}

function bitCount(f) {
  const size = Math.max(1, f.size | 0)
  return Math.min(size * 8, 64)
}

function bitIndexes(f) {
  const arr = []
  for (let k = bitCount(f) - 1; k >= 0; k--) arr.push(k)
  return arr
}

function getBit(f, idx) {
  const found = (f.bitList || []).find(b => b.index === idx)
  return found || { index: idx, name: '', on: '', off: '' }
}

function setBit(f, idx, key, value) {
  if (!Array.isArray(f.bitList)) f.bitList = []
  let b = f.bitList.find(x => x.index === idx)
  if (!b) {
    b = { index: idx, name: '', on: '', off: '' }
    f.bitList.push(b)
  }
  b[key] = value
}

async function save() {
  if (!doc.value || !doc.value.profiles.length) { showToast('至少保留一个协议方案'); return }
  for (const p of doc.value.profiles) {
    if (!p.name || !p.name.trim()) { showToast('协议方案名称不能为空'); return }
    if (!p.templates.length) { showToast(`协议「${p.name}」至少需要一个帧模板`); return }
  }
  saving.value = true
  try {
    doc.value.activeProfile = activeProfileId.value
    const saved = await put(scoped('/api/protocols'), doc.value)
    applyDoc(saved, activeProfileId.value)
    showToast(isRunning.value ? '协议配置已保存并生效' : '已保存项目协议，后台采集未切换')
  } catch (e) {
    showToast('保存失败：' + e.message)
  } finally {
    saving.value = false
  }
}

async function onImportFile(ev) {
  const file = ev.target.files && ev.target.files[0]
  ev.target.value = ''
  if (!file) return
  try {
    const text = await file.text()
    const res = await postText(scoped('/api/protocols/import'), text)
    const importedId = res.document?.activeProfile
    applyDoc(res.document, importedId)
    showToast(`已导入 ${res.imported.length} 个协议方案：${res.imported.join('、')}`)
  } catch (e) {
    showToast('导入失败：' + e.message)
  }
}

async function exportConfig() {
  try {
    const res = await fetch(scoped('/api/protocols/export'))
    if (!res.ok) throw new Error('导出失败')
    const text = await res.text()
    downloadText('报文解析配置.json', text)
    showToast('已导出协议配置')
  } catch (e) {
    showToast(e.message)
  }
}

function openTransfer(mode) {
  if (mode === 'templates' && !activeProfile.value) return
  if (mode === 'fields' && !activeTemplate.value) { showToast('请先选择帧模板'); return }
  transferMode.value = mode
}

function exportTemplates() {
  const p = activeProfile.value
  if (!p) return
  if (!p.templates.length) { showToast('当前协议还没有帧模板可导出'); return }
  downloadText(transferFileName('帧模板'), JSON.stringify(exportProfileTemplates(p), null, 2))
  showToast(`已导出 ${p.templates.length} 个帧模板（含字段表）`, 4200)
}

function exportFields() {
  const t = activeTemplate.value
  if (!t) return
  if (!t.fields.length) { showToast('当前模板还没有字段可导出'); return }
  downloadText(transferFileName('字段表'), JSON.stringify(exportFieldTable(t), null, 2))
  showToast(`已导出 ${t.fields.length} 个字段`, 4200)
}

function applyTransfer(res) {
  transferMode.value = ''
  if (!res) return
  if (res.kind === 'templates') {
    const p = activeProfile.value
    if (!p) return
    const added = (res.templates || []).map(t => normalizeTemplate(t))
    if (!added.length) return
    p.templates.push(...added)
    activeTplId.value = added[0].id
    expandedIndex.value = -1
    showToast(`已导入 ${added.length} 个帧模板，记得点击「保存并生效」`, 4200)
    return
  }
  if (res.kind === 'fields') {
    const t = activeTemplate.value
    if (!t) return
    const prevStructural = (t.fields || []).filter(isStructuralKind)
    const list = (res.fields || []).map(raw => {
      const nf = JSON.parse(JSON.stringify(raw))
      if (!isStructuralKind(nf)) {
        const hit = prevStructural.find(pf => Number(pf.offset) === Number(nf.offset) && Number(pf.size) === Number(nf.size))
        if (hit) nf.kind = hit.kind
      }
      return nf
    })
    const normalized = normalizeTemplate({ fields: list }).fields
    if (res.mode === 'replace') {
      t.fields = normalized
      showToast(`已替换为 ${normalized.length} 个字段，记得点击「保存并生效」`, 4200)
    } else {
      t.fields.push(...normalized)
      showToast(`已追加 ${normalized.length} 个字段，记得点击「保存并生效」`, 4200)
    }
    expandedIndex.value = -1
  }
}

/// 从「网络助手 → 作为示例帧」跳转过来时，直接用那段字节打开模板构建器
function consumeProtocolSample() {
  const seed = store.protocolSample
  if (!isRunning.value || !seed || !seed.hex) return
  store.protocolSample = null
  if (!activeProfile.value) {
    showToast('协议方案尚未加载，示例帧未能带入')
    return
  }
  templateBuilderSuggestedName.value = uniqueTemplateName('未匹配帧')
  templateBuilderSeed.value = seed.hex
  templateBuilderOpen.value = true
  showToast(`已用${seed.note || '这段未匹配字节'}打开模板构建器`)
}

const removeGuard = guardSelection(() => !saving.value && (!dirty.value || window.confirm('切换项目将放弃未保存的协议修改，继续吗？')))
onBeforeUnmount(removeGuard)
onMounted(async () => {
  await load()
  consumeProtocolSample()
})
</script>
