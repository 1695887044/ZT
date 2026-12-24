<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal tpl-modal">
      <div class="modal-head">
        <div>
          <h3>从报文新建 / 更新帧模板</h3>
          <p class="hint-line" style="margin: 4px 0 0">
            粘贴一段报文后逐字节手动规划：固定匹配条件（可多段、任意位置）、任意占位字段（如序列号）、长度字段及其作用、缺省值字段，并标记哪些字节计入长度；CRC 手动设置。可载入已保存的规划草稿继续修改，确认时选择「创建为新模板」或「更新已有模板」；确认后当前规划会自动保存为草稿。
          </p>
        </div>
        <button class="icon-btn" aria-label="关闭" @click="emit('close')">✕</button>
      </div>

      <div class="modal-body tpl-body">
        <div class="tpl-draft-row">
          <span class="tpl-draft-label">已保存规划</span>
          <select v-model="selectedDraftId" class="tpl-draft-select" @change="loadSelectedDraft">
            <option value="">不使用草稿（重新粘贴报文）</option>
            <option v-for="d in drafts" :key="d.id" :value="d.id">{{ draftLabel(d) }}</option>
          </select>
          <button class="btn small ghost" :disabled="!selectedDraftId" @click="deleteSelectedDraft">删除草稿</button>
          <span class="hint">{{ drafts.length ? `当前方案共 ${drafts.length} 条草稿` : '暂无草稿，确认创建/更新后会自动保存' }}</span>
        </div>
        <div class="tpl-paste-row">
          <textarea
            v-model="sampleText"
            class="term-area tpl-paste"
            rows="3"
            spellcheck="false"
            placeholder="粘贴报文，例如：C5 56 00 1A 00 36 ...（支持空格、换行、0x 前缀，也支持带 TX/RX 的日志行）"
          ></textarea>
          <div class="tpl-paste-side">
            <button class="btn primary" @click="analyze">解析报文字节</button>
            <button class="btn small ghost" @click="clearSample">清空报文</button>
            <span v-if="parseError" class="tpl-err">{{ parseError }}</span>
            <span v-else-if="bytes.length" class="hint">{{ bytes.length }} 字节</span>
          </div>
        </div>

        <div v-if="!bytes.length" class="tpl-empty">
          粘贴报文并点击「解析报文字节」，系统只会把字节按序号列出，不会自动判断任何区域；全部角色由你手动圈选配置
        </div>

        <template v-else>
          <div class="tpl-work">
            <div class="tpl-pane">
              <div class="tpl-section-head">
                <b>报文字节（{{ bytes.length }} 字节）</b>
                <span class="hint">点击/拖动选择连续字节，Shift+点击扩选；双击字节可改 HEX；匹配条件可多段分别设置，长度字段可分段选择自动合并</span>
              </div>

              <div class="tpl-toolbar">
                <span v-if="selection.count" class="badge blue">已选 #{{ selection.start }}~#{{ selection.end }}（{{ selection.count }} 字节）</span>
                <span v-else class="hint">未选择字节</span>
                <span class="spacer"></span>
                <button class="btn small primary" :disabled="!selection.count" @click="assignHeader">设为匹配区域</button>
                <button class="btn small" :disabled="!selection.count" @click="assignAny">设为任意字段</button>
                <button class="btn small" :disabled="!selection.count" @click="assignLength">设为长度字段</button>
                <button class="btn small" :disabled="!selection.count" @click="assignDefault">设为缺省值</button>
                <button class="btn small ghost" :disabled="!selection.count" @click="clearSelected">清除区段</button>
              </div>
              <div class="tpl-toolbar tpl-toolbar-count">
                <span class="hint">长度计数：</span>
                <button class="btn small" :disabled="!selection.count" @click="setCount(true)">选中计入长度</button>
                <button class="btn small" :disabled="!selection.count" @click="setCount(false)">选中不计入长度</button>
                <span class="spacer"></span>
                <span class="hint">计入 {{ countedCount }} 字节 · 不计入 {{ bytes.length - countedCount }} 字节</span>
              </div>

              <div class="tpl-legend">
                <span><i class="dot header"></i>匹配区域</span>
                <span><i class="dot any"></i>任意字段</span>
                <span><i class="dot len"></i>长度字段</span>
                <span><i class="dot crc"></i>CRC</span>
                <span><i class="dot data"></i>缺省值</span>
                <span><i class="dot none"></i>未规划</span>
                <span><i class="dot count">计</i>计入长度</span>
              </div>

              <div class="tpl-bytes">
                <div
                  v-for="c in byteCells"
                  :key="c.index"
                  class="tpl-byte"
                  :class="[c.role, { selected: c.selected, counted: c.counted, editing: editingIndex === c.index }]"
                  :title="c.title"
                  @mousedown.prevent="onDown(c.index, $event)"
                  @mouseenter="onEnter(c.index)"
                  @dblclick="startEditByte(c.index)"
                >
                  <span class="off">{{ c.index }}</span>
                  <span v-if="c.counted" class="tpl-count-mark" title="计入长度">计</span>
                  <input
                    v-if="editingIndex === c.index"
                    v-model="editingValue"
                    class="tpl-byte-input mono"
                    maxlength="2"
                    spellcheck="false"
                    @mousedown.stop
                    @click.stop
                    @dblclick.stop
                    @keydown.enter.prevent="commitEditByte"
                    @keydown.esc.prevent="cancelEditByte"
                    @blur="commitEditByte"
                  />
                  <template v-else>
                    <span class="hex mono">{{ c.hex }}</span>
                    <span class="ascii">{{ c.ascii }}</span>
                  </template>
                  <span class="role">{{ c.label }}</span>
                </div>
              </div>

              <p class="hint-line" style="margin: 0">
                匹配区域可选择帧内任意位置的多段字节并分别设置（例如 #0~#1 帧头、#6~#7 固定为 0、#8 固定为 1），全部条件满足才算命中，第一处作为扫描定位帧头。任意字段只占字节数、不校验内容（如序列号），可再标记计入长度。长度字段可分段选择自动合并，设置后可在右侧「当前长度字段」旁点击「取消长度字段」取消，或选中长度字节点「清除区段」；长度作用可选用于切帧、仅校验允许值或忽略。匹配区域、任意字段、缺省值字段、长度字段之间可直接互相覆盖（覆盖到长度字段时原长度字段整体取消）；CRC 帧尾区域除外，需调整 CRC 字节数。标记「缺省值」时该区段默认「计入长度」，可再选中后点「选中不计入长度」取消。双击任意字节可直接改写其 HEX 值（角色、区段保持不变）。
              </p>
            </div>

            <div class="tpl-pane">
              <div class="tpl-section">
                <div class="tpl-section-head"><b>模板信息</b></div>
                <div class="form-grid">
                  <div class="fld">
                    <label>模板名称</label>
                    <input v-model="name" placeholder="例如：下行控制帧" />
                  </div>
                  <div class="fld">
                    <label>方向</label>
                    <select v-model="direction">
                      <option value="">未指定</option>
                      <option value="TX">TX（上行 / 发送）</option>
                      <option value="RX">RX（下行 / 接收）</option>
                    </select>
                  </div>
                  <div class="fld span2">
                    <label>备注</label>
                    <input v-model="note" placeholder="可选" />
                  </div>
                  <div class="fld span2">
                    <label>确认方式</label>
                    <div class="tpl-confirm-row">
                      <select v-model="confirmMode" style="flex: 1; min-width: 130px">
                        <option value="create">创建为新模板</option>
                        <option value="update">更新已有模板</option>
                      </select>
                      <select
                        v-if="confirmMode === 'update'"
                        v-model="updateTemplateId"
                        style="flex: 1.4; min-width: 170px"
                        @change="applyUpdateTargetInfo"
                      >
                        <option value="" disabled>请选择要更新的模板</option>
                        <option v-for="t in existingTemplates" :key="t.id" :value="t.id">{{ t.name || '未命名模板' }}（{{ t.id }}）</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div class="tpl-section">
                <div class="tpl-section-head">
                  <b>固定匹配条件（可多处，全部严格匹配）</b>
                  <span class="badge" :class="headerInfo.badgeClass">{{ headerInfo.badge }}</span>
                </div>
                <p class="tpl-validate mono" :class="{ bad: !!headerInfo.error }">{{ headerInfo.detail }}</p>
              </div>

              <div class="tpl-section">
                <div class="tpl-section-head">
                  <b>长度字段</b>
                  <span class="badge" :class="lenInfo.badgeClass">{{ lenInfo.badge }}</span>
                </div>
                <div class="form-grid tpl-grid-2">
                  <div class="fld">
                    <label>长度字节序</label>
                    <select v-model="lenEndian" :disabled="!lengthRange">
                      <option value="be">大端（高位在前）</option>
                      <option value="le">小端（低位在前）</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label>当前长度字段</label>
                    <div style="display: flex; gap: 6px; align-items: center">
                      <input :value="lengthText" readonly style="flex: 1; min-width: 0" />
                      <button
                        class="btn small ghost"
                        :disabled="!lengthRange"
                        title="取消长度字段标记，该区段恢复为未规划"
                        @click="clearLength"
                      >取消长度字段</button>
                    </div>
                  </div>
                  <div class="fld span2">
                    <label>长度字段作用</label>
                    <select v-model="lenUsage" :disabled="!lengthRange">
                      <option value="framing">用于切帧（按计入长度字节计算帧长）</option>
                      <option value="check">仅校验允许值（不参与切帧，按下一帧头切分）</option>
                      <option value="ignore">忽略（不切帧也不校验）</option>
                    </select>
                  </div>
                  <template v-if="lengthRange && lenUsage !== 'ignore'">
                    <div class="fld">
                      <label>允许值（逗号分隔，可空）</label>
                      <input v-model="lenAllowedText" placeholder="如 6 或 6,8,12" spellcheck="false" />
                    </div>
                    <div class="fld">
                      <label>最小值（可空）</label>
                      <input v-model="lenMinText" placeholder="如 4" inputmode="numeric" />
                    </div>
                    <div class="fld">
                      <label>最大值（可空）</label>
                      <input v-model="lenMaxText" placeholder="如 64" inputmode="numeric" />
                    </div>
                  </template>
                </div>
                <p class="tpl-validate mono" :class="{ bad: !!lenInfo.error }">{{ lenInfo.detail }}</p>
              </div>

              <div class="tpl-section">
                <div class="tpl-section-head">
                  <b>CRC 校验（手动设置）</b>
                  <span class="badge" :class="crcInfo.badgeClass">{{ crcInfo.badge }}</span>
                </div>
                <div class="form-grid tpl-grid-3">
                  <div class="fld">
                    <label>CRC 字节数</label>
                    <select v-model.number="crcLen">
                      <option :value="0">无 CRC</option>
                      <option :value="1">1 字节</option>
                      <option :value="2">2 字节</option>
                      <option :value="4">4 字节</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label>CRC 算法</label>
                    <select v-model="crcAlgo" :disabled="!crcLen">
                      <option value="modbus">CRC16-Modbus</option>
                      <option value="ccitt">CRC16-CCITT</option>
                      <option value="xmodem">CRC16-XMODEM</option>
                      <option value="none">不校验</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label>CRC 字节序</label>
                    <select v-model="crcEndian" :disabled="!crcLen">
                      <option value="be">大端（高位在前）</option>
                      <option value="le">小端（低位在前）</option>
                    </select>
                  </div>
                </div>
                <p class="tpl-validate mono" :class="{ bad: !!crcInfo.error }">{{ crcInfo.detail }}</p>
              </div>

              <div class="tpl-section">
                <div class="tpl-section-head">
                  <b>将写入的字段（{{ generatedFields.length }} 个）</b>
                  <span class="hint">匹配/长度/CRC 为结构字段；缺省值字段默认值取自示例报文；任意字段不约束内容</span>
                </div>
                <div class="tpl-field-list">
                  <div v-for="(f, i) in generatedFields" :key="i" class="tpl-field-row" :class="{ placeholder: f._placeholder }">
                    <b>{{ f.name }}</b>
                    <span class="mono">@{{ f.offset }} · {{ f.size }}B · {{ f.type }}</span>
                    <span class="mono tpl-field-default" :title="f.defaultValue || f._roleText">{{ f._placeholder ? (f.defaultValue || '—') : f._roleText }}</span>
                  </div>
                  <div v-if="!generatedFields.length" class="hint">还没有规划出任何字段</div>
                </div>
                <p class="hint-line" style="margin: 0">
                  点击「创建帧模板」后会生成一个新帧模板并追加到当前画面方案，不会修改已有模板；仍需点击页面右上角「保存并生效」。缺省值字段进入命令模板参数后可修改；如需把一个缺省值区段拆成 int / float 等多个字段，可在保存后用字段表「从报文配置字段」调整。
                </p>
              </div>
            </div>
          </div>

          <div v-if="issues.length" class="tpl-issues">
            <div v-for="(it, i) in issues" :key="i" class="tpl-issue">⚠ {{ it }}</div>
          </div>
        </template>
      </div>

      <div class="modal-foot tpl-foot">
        <span class="hint tpl-foot-hint" :title="footHint">{{ footHint }}</span>
        <span class="spacer"></span>
        <button class="btn ghost" @click="emit('close')">取消</button>
        <button
          class="btn primary"
          :disabled="!canCreate || savingDraft"
          :title="confirmMode === 'update' ? '覆盖所选已有模板的匹配条件、长度/CRC 规则与字段表（同位置字段保留扩展设置）' : '在当前方案中新建帧模板，不改动已有模板'"
          @click="create"
        >
          {{ savingDraft ? '保存中…' : confirmMode === 'update' ? '更新所选模板' : '创建帧模板' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { editingId, projectUrl } from '../platform/projects.js'
const editorProject = editingId.value
const scoped = path => projectUrl(path, editorProject)

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { get, post, del } from '../api'

const props = defineProps({
  suggestedName: { type: String, default: '新帧模板' },
  profileId: { type: String, default: '' },
  existingTemplates: { type: Array, default: () => [] },
  initialSample: { type: String, default: '' }
})
const emit = defineEmits(['close', 'create', 'update'])

const MAX_BYTES = 512
const sampleText = ref('')
const parseError = ref('')
const bytes = ref([])
const name = ref(props.suggestedName || '新帧模板')
const direction = ref('TX')
const note = ref('')

const drafts = ref([])
const selectedDraftId = ref('')
const confirmMode = ref('create')
const updateTemplateId = ref('')
const savingDraft = ref(false)

const matchMask = ref([])
const anyMask = ref([])
const lengthRange = ref(null)
const defaultMask = ref([])
const countMask = ref([])
const lenEndian = ref('be')
const lenUsage = ref('framing')
const lenAllowedText = ref('')
const lenMinText = ref('')
const lenMaxText = ref('')
const crcLen = ref(0)
const crcAlgo = ref('modbus')
const crcEndian = ref('be')

const selStart = ref(-1)
const selEnd = ref(-1)
const anchor = ref(-1)
const dragging = ref(false)
const editingIndex = ref(-1)
const editingValue = ref('')

function hex2(n) {
  return Number(n).toString(16).toUpperCase().padStart(2, '0')
}

function parseHexBytes(text) {
  const rawText = String(text || '')
  if (!rawText.trim()) return []
  const compact = rawText.replace(/0x/ig, '').replace(/[\s,;:\-_|]/g, '')
  if (compact.length > 0 && compact.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(compact)) {
    const out = []
    for (let i = 0; i < compact.length; i += 2) out.push(parseInt(compact.slice(i, i + 2), 16))
    return out
  }

  const cleaned = rawText.replace(/\[[^\]]*\]/g, ' ')
  const lines = cleaned.split(/\r?\n/)
  const blocks = []
  let cur = []
  const flush = () => {
    if (cur.length) {
      blocks.push(cur)
      cur = []
    }
  }
  for (const rawLine of lines) {
    let line = rawLine.trim()
    if (!line) { flush(); continue }
    const isHeader = /^(TX|RX)\b/i.test(line)
    if (isHeader) {
      flush()
      line = line.replace(/^(TX|RX)\b[:\s-]*/i, '').trim()
      if (!line) continue
    }
    const tokens = line.split(/[\s,;]+/).filter(Boolean)
    const parsed = []
    let ok = tokens.length > 0
    for (const tok of tokens) {
      const t = tok.replace(/^0x/i, '')
      if (/^[0-9a-fA-F]+$/.test(t) && t.length % 2 === 0) {
        for (let i = 0; i < t.length; i += 2) parsed.push(parseInt(t.slice(i, i + 2), 16))
      } else {
        ok = false
        break
      }
    }
    if (ok) cur.push(...parsed)
    else flush()
  }
  flush()
  return blocks.length ? blocks[0] : []
}

function applyEndianBytes(raw, endian) {
  const out = raw.slice()
  if (endian === 'le') return out.reverse()
  if (endian === 'badc') {
    for (let i = 0; i + 1 < out.length; i += 2) {
      const t = out[i]
      out[i] = out[i + 1]
      out[i + 1] = t
    }
    return out
  }
  if (endian === 'cdab') {
    if (out.length === 4) return [out[2], out[3], out[0], out[1]]
    const words = []
    for (let i = 0; i + 1 < out.length; i += 2) words.push([out[i], out[i + 1]])
    if (out.length % 2 === 1) words.push([out[out.length - 1]])
    words.reverse()
    return words.flat()
  }
  return out
}

function readUIntEndian(arr, endian) {
  const ob = applyEndianBytes(arr, endian)
  let v = 0n
  for (const b of ob) v = (v << 8n) | BigInt(b)
  return v
}

function asNumber(big) {
  return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big
}

function calcCrc(algo, data) {
  let c = algo === 'modbus' ? 0xffff : algo === 'ccitt' ? 0xffff : 0
  for (const b of data) {
    if (algo === 'modbus') {
      c ^= b
      for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (c >> 1) ^ 0xa001 : c >> 1
    } else {
      c ^= b << 8
      for (let k = 0; k < 8; k++) c = (c & 0x8000) !== 0 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff
    }
  }
  return c & 0xffff
}

function crcAlgoLabel(algo) {
  return ({ modbus: 'CRC16-Modbus', ccitt: 'CRC16-CCITT', xmodem: 'CRC16-XMODEM', none: '不校验' })[algo] || algo
}

const selection = computed(() => {
  if (selStart.value < 0 || selEnd.value < 0) return { start: 0, end: -1, count: 0 }
  const start = Math.min(selStart.value, selEnd.value)
  const end = Math.max(selStart.value, selEnd.value)
  return { start, end, count: end - start + 1 }
})

function isSelected(i) {
  const r = selection.value
  return r.count > 0 && i >= r.start && i <= r.end
}

function clearByteSelection() {
  selStart.value = -1
  selEnd.value = -1
  anchor.value = -1
  dragging.value = false
}

function onDown(idx, ev) {
  if (ev && ev.shiftKey && anchor.value >= 0) {
    selStart.value = Math.min(anchor.value, idx)
    selEnd.value = Math.max(anchor.value, idx)
    dragging.value = false
    return
  }
  dragging.value = true
  anchor.value = idx
  selStart.value = idx
  selEnd.value = idx
}

function onEnter(idx) {
  if (!dragging.value || anchor.value < 0) return
  selStart.value = Math.min(anchor.value, idx)
  selEnd.value = Math.max(anchor.value, idx)
}

function stopDrag() {
  dragging.value = false
}

onMounted(() => {
  window.addEventListener('mouseup', stopDrag)
  loadDrafts()
  // 由「未匹配报文 → 作为示例帧」带入：预填示例报文并立即解析
  if (props.initialSample) {
    sampleText.value = props.initialSample
    nextTick(analyze)
  }
})
onBeforeUnmount(() => window.removeEventListener('mouseup', stopDrag))

async function loadDrafts() {
  if (!props.profileId) {
    drafts.value = []
    return
  }
  try {
    const list = await get(scoped(`/api/template-drafts?profileId=${encodeURIComponent(props.profileId)}`))
    drafts.value = Array.isArray(list) ? list : []
  } catch {
    drafts.value = []
  }
}

function draftLabel(d) {
  const count = parseHexBytes(d?.bytesHex || '').length
  const d8 = d?.updatedAt ? new Date(d.updatedAt) : null
  const ts = d8
    ? `${d8.getMonth() + 1}/${d8.getDate()} ${String(d8.getHours()).padStart(2, '0')}:${String(d8.getMinutes()).padStart(2, '0')}`
    : ''
  return `${d?.name || '未命名模板'} · ${count} 字节${ts ? ' · ' + ts : ''}`
}

function loadSelectedDraft() {
  const d = drafts.value.find(x => x.id === selectedDraftId.value)
  if (!d) return
  const parsed = parseHexBytes(d.bytesHex || '')
  if (!parsed.length) {
    toast('该草稿没有可用的报文字节')
    selectedDraftId.value = ''
    return
  }
  parseError.value = ''
  resetPlanning(parsed)
  const plan = d.plan || {}
  const n = parsed.length
  const toMask = (arr) => {
    const out = new Array(n).fill(false)
    if (Array.isArray(arr)) {
      for (let i = 0; i < n; i++) out[i] = !!arr[i]
    }
    return out
  }
  matchMask.value = toMask(plan.matchMask)
  anyMask.value = toMask(plan.anyMask)
  defaultMask.value = toMask(plan.defaultMask)
  countMask.value = toMask(plan.countMask)
  if (plan.lengthRange && Number(plan.lengthRange.size) > 0) {
    const start = Math.max(0, Math.min(n - 1, Number(plan.lengthRange.start) || 0))
    const size = Math.max(1, Math.min(n - start, Number(plan.lengthRange.size) || 0))
    lengthRange.value = { start, size }
  }
  lenUsage.value = ['framing', 'check', 'ignore'].includes(plan.lenUsage) ? plan.lenUsage : 'framing'
  lenEndian.value = plan.lenEndian === 'le' ? 'le' : 'be'
  lenAllowedText.value = plan.lenAllowedText || ''
  lenMinText.value = plan.lenMinText || ''
  lenMaxText.value = plan.lenMaxText || ''
  crcLen.value = Math.max(0, Number(plan.crcLen) || 0)
  crcAlgo.value = ['modbus', 'ccitt', 'xmodem', 'none'].includes(plan.crcAlgo) ? plan.crcAlgo : 'modbus'
  crcEndian.value = plan.crcEndian === 'le' ? 'le' : 'be'
  sampleText.value = parsed.map(hex2).join(' ')
  name.value = d.name || props.suggestedName
  direction.value = d.direction || ''
  note.value = d.note || ''
  editingIndex.value = -1
}

async function deleteSelectedDraft() {
  const id = selectedDraftId.value
  if (!id) return
  if (!window.confirm('确定删除这条报文规划草稿吗？')) return
  try {
    await del(scoped(`/api/template-drafts/${encodeURIComponent(id)}`))
    drafts.value = drafts.value.filter(d => d.id !== id)
    selectedDraftId.value = ''
    toast('已删除该规划草稿')
  } catch (e) {
    toast('删除草稿失败：' + (e?.message || e))
  }
}

function applyUpdateTargetInfo() {
  const tpl = (props.existingTemplates || []).find(t => t.id === updateTemplateId.value)
  if (!tpl) return
  name.value = tpl.name || name.value
  direction.value = tpl.direction || ''
  note.value = tpl.note || ''
}

function runsOfMask(mask) {
  const out = []
  const n = mask.length
  let i = 0
  while (i < n) {
    if (!mask[i]) { i++; continue }
    let j = i
    while (j + 1 < n && mask[j + 1]) j++
    out.push({ start: i, end: j, size: j - i + 1 })
    i = j + 1
  }
  return out
}

const matchRuns = computed(() => runsOfMask(matchMask.value))
const anyRuns = computed(() => runsOfMask(anyMask.value))
const matchRange = computed(() => matchRuns.value[0] || null)

function roleOfIndex(i) {
  const n = bytes.value.length
  if (crcLen.value > 0 && i >= n - crcLen.value) return 'crc'
  if (lengthRange.value && i >= lengthRange.value.start && i < lengthRange.value.start + lengthRange.value.size) return 'len'
  if (matchMask.value[i]) return 'header'
  if (anyMask.value[i]) return 'any'
  if (defaultMask.value[i]) return 'default'
  return 'none'
}

function rangesOverlap(aStart, aSize, bStart, bSize) {
  return aStart < bStart + bSize && bStart < aStart + aSize
}

function rangeHex(run) {
  if (!bytes.value.length || !run) return ''
  return bytes.value.slice(run.start, run.start + run.size).map(hex2).join(' ')
}

const matchHex = computed(() => rangeHex(matchRange.value))

const countedCount = computed(() => countMask.value.reduce((sum, v) => sum + (v ? 1 : 0), 0))

const byteCells = computed(() => bytes.value.map((v, i) => {
  const role = roleOfIndex(i)
  const label = ({ header: '匹配', any: '任意', len: '长度', crc: 'CRC', default: '缺省', none: '未规划' })[role]
  const ascii = v >= 32 && v < 127 ? String.fromCharCode(v) : '·'
  return {
    index: i,
    hex: hex2(v),
    ascii,
    role,
    label,
    counted: !!countMask.value[i],
    selected: isSelected(i),
    title: `#${i}  ${hex2(v)} · ${label}${countMask.value[i] ? ' · 计入长度' : ''}（双击修改字节值）`
  }
}))

function startEditByte(idx) {
  if (idx < 0 || idx >= bytes.value.length) return
  dragging.value = false
  editingIndex.value = idx
  editingValue.value = hex2(bytes.value[idx])
  nextTick(() => {
    const el = document.querySelector('.tpl-byte-input')
    if (el && typeof el.focus === 'function') {
      el.focus()
      if (typeof el.select === 'function') el.select()
    }
  })
}

function commitEditByte() {
  if (editingIndex.value < 0) return
  const idx = editingIndex.value
  const raw = editingValue.value.trim().replace(/^0x/i, '')
  if (/^[0-9a-fA-F]{1,2}$/.test(raw)) {
    bytes.value[idx] = parseInt(raw.padStart(2, '0'), 16)
    parseError.value = ''
  } else {
    toast('字节值应为 00~FF 的一位或两位十六进制')
  }
  editingIndex.value = -1
  editingValue.value = ''
}

function cancelEditByte() {
  editingIndex.value = -1
  editingValue.value = ''
}

const defaultRuns = computed(() => {
  const runs = []
  const n = bytes.value.length
  let i = 0
  while (i < n) {
    if (roleOfIndex(i) !== 'default') { i++; continue }
    let j = i
    while (j + 1 < n && roleOfIndex(j + 1) === 'default') j++
    const raw = bytes.value.slice(i, j + 1)
    let countedBytes = 0
    for (let k = i; k <= j; k++) if (countMask.value[k]) countedBytes++
    runs.push({ offset: i, size: j - i + 1, hex: raw.map(hex2).join(' '), countedBytes })
    i = j + 1
  }
  return runs
})

const countRanges = computed(() => {
  const runs = []
  const n = bytes.value.length
  let i = 0
  while (i < n) {
    if (!countMask.value[i]) { i++; continue }
    let j = i
    while (j + 1 < n && countMask.value[j + 1]) j++
    runs.push({ offset: i, size: j - i + 1 })
    i = j + 1
  }
  return runs
})

const unplannedCount = computed(() => {
  const n = bytes.value.length
  let c = 0
  for (let i = 0; i < n; i++) if (roleOfIndex(i) === 'none') c++
  return c
})

function parseLenRules() {
  const out = { allowed: [], min: null, max: null, error: '' }
  const raw = String(lenAllowedText.value || '').trim()
  if (raw) {
    for (const tok of raw.split(/[,，\s;；]+/).filter(Boolean)) {
      if (!/^\d+$/.test(tok)) { out.error = `允许值「${tok}」应为非负整数`; return out }
      if (!out.allowed.includes(Number(tok))) out.allowed.push(Number(tok))
    }
    out.allowed.sort((a, b) => a - b)
  }
  const parseOpt = (text, label) => {
    const s = String(text || '').trim()
    if (!s) return { ok: true, val: null }
    if (!/^\d+$/.test(s)) return { ok: false, val: null, error: `${label}应为非负整数` }
    return { ok: true, val: Number(s) }
  }
  const mn = parseOpt(lenMinText.value, '最小值')
  if (!mn.ok) { out.error = mn.error; return out }
  const mx = parseOpt(lenMaxText.value, '最大值')
  if (!mx.ok) { out.error = mx.error; return out }
  out.min = mn.val
  out.max = mx.val
  if (out.min !== null && out.max !== null && out.min > out.max) {
    out.error = '长度最小值不能大于最大值'
  }
  return out
}

function ruleSummary(rules) {
  const parts = []
  if (rules.allowed.length) parts.push(`允许值 [${rules.allowed.join(', ')}]`)
  if (rules.min !== null) parts.push(`≥ ${rules.min}`)
  if (rules.max !== null) parts.push(`≤ ${rules.max}`)
  return parts.join('，')
}

function ruleFailure(val, rules) {
  if (rules.allowed.length && !rules.allowed.includes(Number(val))) return `不在允许值 [${rules.allowed.join(', ')}] 中`
  if (rules.min !== null && Number(val) < rules.min) return `小于最小值 ${rules.min}`
  if (rules.max !== null && Number(val) > rules.max) return `大于最大值 ${rules.max}`
  return ''
}

function sampleLengthRaw() {
  if (!lengthRange.value) return { hex: '', val: null }
  const r = lengthRange.value
  const rawBytes = bytes.value.slice(r.start, r.start + r.size)
  return { hex: rawBytes.map(hex2).join(' '), val: asNumber(readUIntEndian(rawBytes, lenEndian.value)) }
}

const headerInfo = computed(() => {
  const n = bytes.value.length
  if (!n) return { error: '', detail: '', badge: '未设置', badgeClass: 'muted' }
  const runs = matchRuns.value
  if (!runs.length) {
    return { error: '请选择至少一处匹配区域', detail: '尚未设置固定匹配条件：在左侧选中一段连续字节点击「设为匹配区域」，可重复设置形成多处严格匹配', badge: '未设置', badgeClass: 'muted' }
  }
  for (const r of runs) {
    const end = r.end + 1
    if (r.start < 0 || end > n) return { error: '匹配区域不能超过报文长度', detail: '匹配区域不能超过报文长度', badge: '冲突', badgeClass: 'warn' }
    if (crcLen.value > 0 && end > n - crcLen.value) {
      const msg = '匹配区域与 CRC 区域重叠或超出报文长度'
      return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
    }
    if (lengthRange.value && rangesOverlap(r.start, r.size, lengthRange.value.start, lengthRange.value.size)) {
      const msg = '匹配区域与长度字段重叠'
      return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
    }
    for (let i = r.start; i <= r.end; i++) {
      if (anyMask.value[i] || defaultMask.value[i]) {
        const msg = '匹配区域与任意字段 / 缺省值字段重叠'
        return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
      }
    }
  }
  if (runs.length === 1) {
    const r = runs[0]
    const where = r.start === 0 ? '帧开头' : `帧内偏移 ${r.start}`
    return {
      error: '',
      detail: `固定匹配条件 #${r.start}~#${r.end}：${rangeHex(r)}（在${where}严格匹配这些字节，不是整帧相等）`,
      badge: '匹配',
      badgeClass: 'ok'
    }
  }
  const parts = runs.map(r => `#${r.start}~#${r.end} ${rangeHex(r)}`)
  return {
    error: '',
    detail: `固定匹配条件 ${runs.length} 处：${parts.join('；')}（全部严格匹配；第 1 处作为扫描定位帧头，其余在命中后按偏移校验）`,
    badge: `匹配 ${runs.length} 处`,
    badgeClass: 'ok'
  }
})

const lengthText = computed(() => {
  if (!lengthRange.value) return '未设置'
  const r = lengthRange.value
  return `#${r.start}~#${r.start + r.size - 1}（${r.size} 字节）`
})

const lenInfo = computed(() => {
  if (!bytes.value.length) return { error: '', detail: '', badge: '未设置', badgeClass: 'muted' }
  if (!lengthRange.value) {
    return { error: '', detail: '未设置长度字段：不计算长度，按匹配条件与帧模板边界切帧', badge: '未设置', badgeClass: 'muted' }
  }
  const n = bytes.value.length
  const r = lengthRange.value
  const end = r.start + r.size
  if (end > n - crcLen.value) {
    const msg = '长度字段与 CRC 区域重叠或超出报文长度'
    return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
  }
  if (matchRuns.value.some(m => rangesOverlap(r.start, r.size, m.start, m.size))) {
    const msg = '匹配区域与长度字段重叠'
    return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
  }
  for (let i = r.start; i < end; i++) {
    if (defaultMask.value[i] || anyMask.value[i]) {
      const msg = '长度字段与缺省值字段 / 任意字段重叠'
      return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
    }
  }
  const { hex, val: rawVal } = sampleLengthRaw()
  const counted = countedCount.value
  const endianText = lenEndian.value === 'le' ? '小端' : '大端'
  if (lenUsage.value === 'ignore') {
    return {
      error: '',
      detail: `长度字段 #${r.start}~#${r.start + r.size - 1} 设为忽略：不参与切帧与值校验（组帧时写入示例值 ${rawVal}）`,
      badge: '忽略',
      badgeClass: 'muted'
    }
  }
  const rules = parseLenRules()
  if (rules.error) {
    return { error: rules.error, detail: rules.error, badge: '校验条件有误', badgeClass: 'warn' }
  }
  const hasRules = rules.allowed.length > 0 || rules.min !== null || rules.max !== null
  if (lenUsage.value === 'check') {
    if (!hasRules) {
      const msg = '仅校验模式请至少填写允许值或最小/最大值；若不需要校验请把长度字段作用改为「忽略」'
      return { error: msg, detail: msg, badge: '未设置校验', badgeClass: 'warn' }
    }
    const fail = ruleFailure(rawVal, rules)
    if (fail) {
      const msg = `示例长度字段 ${hex}（${endianText}）= ${rawVal}，${fail}`
      return { error: msg, detail: msg, badge: '校验失败', badgeClass: 'warn' }
    }
    return {
      error: '',
      detail: `示例长度字段 ${hex}（${endianText}）= ${rawVal}，满足校验条件（${ruleSummary(rules)}）✓；不参与切帧，按匹配条件与下一帧头切分`,
      badge: '校验通过',
      badgeClass: 'ok'
    }
  }
  if (rawVal !== counted) {
    const msg = `示例长度字段 ${hex} = ${rawVal}，与当前标记「计入长度」的字节数 ${counted} 不一致；请调整计入/不计入标记或重新选择长度字段`
    return { error: msg, detail: msg, badge: '不一致', badgeClass: 'warn' }
  }
  if (hasRules) {
    const fail = ruleFailure(rawVal, rules)
    if (fail) {
      const msg = `示例长度字段值 ${rawVal} ${fail}，不满足长度校验条件`
      return { error: msg, detail: msg, badge: '不满足', badgeClass: 'warn' }
    }
  }
  return {
    error: '',
    detail: `示例长度字段 ${hex}（${endianText}）= ${rawVal}，与已标记「计入长度」的 ${counted} 字节一致 ✓；不计入长度的固定字节数为 ${n - counted}${hasRules ? `；同时满足校验条件（${ruleSummary(rules)}）` : ''}`,
    badge: '一致',
    badgeClass: 'ok'
  }
})

const crcInfo = computed(() => {
  if (!bytes.value.length) return { error: '', detail: '', badge: '未设置', badgeClass: 'muted' }
  const n = bytes.value.length
  const cl = crcLen.value
  if (cl <= 0) return { error: '', detail: '未启用 CRC 校验', badge: '未启用', badgeClass: 'muted' }
  if (cl > n) return { error: 'CRC 字节数超出报文长度', detail: 'CRC 字节数超出报文长度', badge: '冲突', badgeClass: 'warn' }
  const tailStart = n - cl
  for (let i = tailStart; i < n; i++) {
    let roleName = ''
    if (matchMask.value[i]) roleName = '匹配区域'
    else if (lengthRange.value && i >= lengthRange.value.start && i < lengthRange.value.start + lengthRange.value.size) roleName = '长度字段'
    else if (anyMask.value[i]) roleName = '任意字段'
    else if (defaultMask.value[i]) roleName = '缺省值字段'
    if (roleName) {
      const msg = `帧尾 CRC 区域与${roleName}重叠，请清除重叠区段或调整 CRC 字节数`
      return { error: msg, detail: msg, badge: '冲突', badgeClass: 'warn' }
    }
  }
  if (crcAlgo.value === 'none') {
    return { error: '', detail: `CRC ${cl} 字节，算法设为「不校验」，不检查示例帧尾`, badge: '不校验', badgeClass: 'muted' }
  }
  const calc = calcCrc(crcAlgo.value, bytes.value.slice(0, tailStart))
  const rawActual = bytes.value.slice(tailStart)
  const actualBig = readUIntEndian(rawActual, crcEndian.value)
  const actualNum = asNumber(actualBig)
  const actualHex = actualBig.toString(16).toUpperCase().padStart(cl * 2, '0')
  const calcHex = calc.toString(16).toUpperCase().padStart(cl * 2, '0')
  if (actualNum !== calc) {
    const msg = `示例帧尾（${crcEndian.value === 'le' ? '小端' : '大端'}）为 0x${actualHex}，与 ${crcAlgoLabel(crcAlgo.value)} 计算值 0x${calcHex} 不一致（示例报文可能改动过字节）；不影响创建模板，仅将帧尾 ${cl} 字节标记为 CRC 校验位`
    return { error: '', detail: msg, badge: '仅标记位置', badgeClass: 'warn' }
  }
  return {
    error: '',
    detail: `示例帧尾 ${rawActual.map(hex2).join(' ')}（${crcEndian.value === 'le' ? '小端' : '大端'}）= 0x${actualHex}，与 ${crcAlgoLabel(crcAlgo.value)} 计算值一致 ✓`,
    badge: '匹配',
    badgeClass: 'ok'
  }
})

const issues = computed(() => {
  if (!bytes.value.length) return []
  const out = []
  if (!name.value.trim()) out.push('请填写模板名称')
  if (confirmMode.value === 'update') {
    if (!(props.existingTemplates || []).length) out.push('当前方案还没有可更新的模板')
    else if (!updateTemplateId.value) out.push('请选择要更新的已有模板')
  }
  if (headerInfo.value.error) out.push(headerInfo.value.error)
  if (lenInfo.value.error) out.push(lenInfo.value.error)
  if (crcInfo.value.error) out.push(crcInfo.value.error)
  if (unplannedCount.value > 0) out.push(`还有 ${unplannedCount.value} 个字节未规划：请在左侧选中后设为缺省值、任意字段，或划入匹配区域 / 长度字段 / CRC 区域`)
  return [...new Set(out)]
})

const canCreate = computed(() => bytes.value.length > 0 && issues.value.length === 0)

const generatedFields = computed(() => {
  if (!bytes.value.length) return []
  const n = bytes.value.length
  const list = []
  matchRuns.value.forEach((run, idx) => {
    const atStart = run.start === 0
    const isFirst = idx === 0
    list.push({
      name: isFirst ? (atStart ? '帧头' : '命令') : `固定匹配 ${idx + 1}`,
      offset: run.start, size: run.size, type: 'bytes',
      endian: 'be', unit: '', scale: 1, enumText: '', kind: 'match',
      note: isFirst
        ? (atStart ? `固定匹配条件；运行时严格匹配帧开头 ${rangeHex(run)}` : `固定匹配条件；运行时在帧内偏移 ${run.start} 处严格匹配 ${rangeHex(run)}`)
        : `固定匹配条件；运行时在帧内偏移 ${run.start} 处严格匹配 ${rangeHex(run)}`,
      bitList: [], defaultValue: '',
      _roleText: `严格匹配 @${run.start}`
    })
  })
  if (lengthRange.value && !lenInfo.value.error) {
    const ignore = lenUsage.value === 'ignore'
    const { hex: lenHex, val: lenVal } = sampleLengthRaw()
    list.push({
      name: ignore ? '长度字段（忽略）' : '数据长度',
      offset: lengthRange.value.start, size: lengthRange.value.size,
      type: ignore ? 'bytes' : 'u',
      endian: lenEndian.value, unit: '', scale: 1, enumText: '', kind: 'length',
      note: ignore
        ? '忽略长度字段：不参与切帧与校验'
        : lenUsage.value === 'check'
          ? '长度字段仅校验允许值/范围，不参与切帧'
          : `按计入长度字节数自动写入（不计入长度的固定字节数 ${n - countedCount.value}）`,
      bitList: [],
      defaultValue: ignore ? lenHex : '',
      _roleText: ignore ? '忽略' : (lenUsage.value === 'check' ? '校验字段' : '自动计算')
    })
    if (ignore) list[list.length - 1]._placeholder = true
  }
  anyRuns.value.forEach((run, idx) => {
    list.push({
      name: `任意字段 ${idx + 1}`, offset: run.start, size: run.size, type: 'bytes', endian: 'be',
      unit: '', scale: 1, enumText: '', kind: '',
      note: '任意内容占位字段；不约束内容、不校验值', bitList: [],
      defaultValue: '', _placeholder: true, _roleText: '任意内容'
    })
  })
  defaultRuns.value.forEach((run, idx) => {
    const countText = run.countedBytes === run.size
      ? '计入长度'
      : run.countedBytes === 0
        ? '不计入长度'
        : `部分计入（${run.countedBytes}/${run.size}）`
    list.push({
      name: `字段 ${idx + 1}`, offset: run.offset, size: run.size, type: 'bytes', endian: 'be',
      unit: '', scale: 1, enumText: '', kind: '', note: `示例报文默认值；${countText}`, bitList: [],
      defaultValue: run.hex, _placeholder: true, _roleText: countText
    })
  })
  if (crcLen.value > 0 && crcLen.value <= n) {
    list.push({
      name: 'CRC16', offset: -crcLen.value, size: crcLen.value, type: 'hex', endian: crcEndian.value,
      unit: '', scale: 1, enumText: '', kind: 'crc', note: '帧尾 CRC，由程序自动校验/写入', bitList: [],
      defaultValue: '', _roleText: '自动校验'
    })
  }
  return list.sort((a, b) => {
    const ao = a.offset < 0 ? 1e9 : a.offset
    const bo = b.offset < 0 ? 1e9 : b.offset
    return ao - bo
  })
})

const footHint = computed(() => {
  if (!bytes.value.length) return '先粘贴报文并解析'
  if (issues.value.length) return `还有 ${issues.value.length} 项需要处理`
  const lenText = lengthRange.value
    ? `#${lengthRange.value.start}~#${lengthRange.value.start + lengthRange.value.size - 1}（${lenUsage.value === 'framing' ? '切帧' : lenUsage.value === 'check' ? '仅校验' : '忽略'}）`
    : '无'
  const crcText = crcLen.value > 0 ? `${crcLen.value} 字节 · ${crcAlgoLabel(crcAlgo.value)}` : '无'
  const matchText = matchRuns.value.length
    ? matchRuns.value.map(r => `#${r.start}~#${r.end}`).join('、')
    : '无'
  const targetTpl = confirmMode.value === 'update'
    ? (props.existingTemplates || []).find(t => t.id === updateTemplateId.value)
    : null
  const actionText = confirmMode.value === 'update'
    ? `将更新帧模板「${targetTpl ? (targetTpl.name || targetTpl.id) : '未选择'}」`
    : `将新建帧模板「${name.value.trim()}」`
  return `${actionText}：固定匹配 ${matchRuns.value.length} 处（${matchText}） · 长度字段 ${lenText} · CRC ${crcText} · 任意字段 ${anyRuns.value.length} 个 · 缺省值字段 ${defaultRuns.value.length} 个`
})

function toast(msg) {
  // 弹窗内轻量提示：写入页面状态会打断布局，这里通过临时错误条展示
  parseError.value = msg
  window.setTimeout(() => {
    if (parseError.value === msg) parseError.value = ''
  }, 2600)
}

function mergeAdjacentRange(oldRange, newSel) {
  if (!oldRange) return { start: newSel.start, size: newSel.count }
  const oldEnd = oldRange.start + oldRange.size - 1
  if (newSel.start <= oldEnd + 1 && oldRange.start <= newSel.end + 1) {
    const start = Math.min(oldRange.start, newSel.start)
    const end = Math.max(oldEnd, newSel.end)
    return { start, size: end - start + 1 }
  }
  return { start: newSel.start, size: newSel.count }
}

function overlapsCrc(r) {
  const n = bytes.value.length
  if (crcLen.value <= 0) return false
  const crcStart = n - crcLen.value
  return r.end >= crcStart
}

function clearLengthIfOverlap(r) {
  const lr = lengthRange.value
  if (!lr) return
  const ls = lr.start
  const le = ls + lr.size - 1
  if (r.end < ls || r.start > le) return
  for (let i = ls; i <= le; i++) countMask.value[i] = false
  lengthRange.value = null
}

function clearRoleMasks(start, end) {
  for (let i = start; i <= end; i++) {
    matchMask.value[i] = false
    anyMask.value[i] = false
    defaultMask.value[i] = false
    countMask.value[i] = false
  }
}

function assignHeader() {
  const r = selection.value
  if (!r.count) return
  if (overlapsCrc(r)) {
    toast('匹配区域不能与 CRC 帧尾区域重叠，请调整 CRC 字节数或改选')
    return
  }
  clearLengthIfOverlap(r)
  clearRoleMasks(r.start, r.end)
  for (let i = r.start; i <= r.end; i++) {
    matchMask.value[i] = true
    countMask.value[i] = false
  }
  clearByteSelection()
}

function assignAny() {
  const r = selection.value
  if (!r.count) return
  if (overlapsCrc(r)) {
    toast('任意字段不能与 CRC 帧尾区域重叠，请调整 CRC 字节数或改选')
    return
  }
  clearLengthIfOverlap(r)
  clearRoleMasks(r.start, r.end)
  for (let i = r.start; i <= r.end; i++) {
    anyMask.value[i] = true
    countMask.value[i] = false
  }
  clearByteSelection()
}

function assignLength() {
  const r = selection.value
  if (!r.count) return
  if (lengthRange.value && lengthRange.value.start === r.start && lengthRange.value.size === r.count) {
    clearLength()
    return
  }
  const target = mergeAdjacentRange(lengthRange.value, r)
  const targetEnd = target.start + target.size - 1
  if (overlapsCrc({ start: target.start, end: targetEnd })) {
    toast('长度字段不能与 CRC 帧尾区域重叠，请调整 CRC 字节数或改选')
    return
  }
  if (lengthRange.value) {
    for (let i = lengthRange.value.start; i < lengthRange.value.start + lengthRange.value.size; i++) countMask.value[i] = false
  }
  for (let i = r.start; i <= r.end; i++) {
    matchMask.value[i] = false
    anyMask.value[i] = false
    defaultMask.value[i] = false
  }
  lengthRange.value = target
  for (let i = target.start; i <= targetEnd; i++) countMask.value[i] = false
  clearByteSelection()
}

function clearLength() {
  if (!lengthRange.value) return
  for (let i = lengthRange.value.start; i < lengthRange.value.start + lengthRange.value.size; i++) {
    countMask.value[i] = false
  }
  lengthRange.value = null
  clearByteSelection()
}

function assignDefault() {
  const r = selection.value
  if (!r.count) return
  if (overlapsCrc(r)) {
    toast('缺省值字段不能与 CRC 帧尾区域重叠，请调整 CRC 字节数或改选')
    return
  }
  clearLengthIfOverlap(r)
  clearRoleMasks(r.start, r.end)
  for (let i = r.start; i <= r.end; i++) {
    defaultMask.value[i] = true
    countMask.value[i] = true
  }
  clearByteSelection()
}

function clearSelected() {
  const r = selection.value
  if (!r.count) return
  for (let i = r.start; i <= r.end; i++) {
    defaultMask.value[i] = false
    anyMask.value[i] = false
    matchMask.value[i] = false
    countMask.value[i] = false
  }
  if (lengthRange.value) {
    const ls = lengthRange.value.start
    const le = ls + lengthRange.value.size - 1
    if (!(r.end < ls || r.start > le)) lengthRange.value = null
  }
  clearByteSelection()
}

function setCount(val) {
  const r = selection.value
  if (!r.count) return
  for (let i = r.start; i <= r.end; i++) countMask.value[i] = val
}

function resetPlanning(length) {
  bytes.value = length ? [...length] : []
  matchMask.value = new Array(length ? length.length : 0).fill(false)
  anyMask.value = new Array(length ? length.length : 0).fill(false)
  lengthRange.value = null
  defaultMask.value = new Array(length ? length.length : 0).fill(false)
  countMask.value = new Array(length ? length.length : 0).fill(false)
  lenUsage.value = 'framing'
  lenAllowedText.value = ''
  lenMinText.value = ''
  lenMaxText.value = ''
  clearByteSelection()
}

function analyze() {
  parseError.value = ''
  const parsed = parseHexBytes(sampleText.value)
  if (!parsed.length) {
    parseError.value = '未识别到 HEX 字节，请粘贴如 C5 56 00 1A ... 的报文'
    return
  }
  if (parsed.length > MAX_BYTES) {
    parseError.value = `报文过长（${parsed.length} 字节），最多支持 ${MAX_BYTES} 字节`
    return
  }
  resetPlanning(parsed)
}

function clearSample() {
  sampleText.value = ''
  parseError.value = ''
  resetPlanning([])
}

async function create() {
  if (!canCreate.value || savingDraft.value) return
  if (confirmMode.value === 'update' && !updateTemplateId.value) {
    toast('请选择要更新的已有模板')
    return
  }
  const fields = generatedFields.value.map(f => ({
    name: f.name,
    offset: f.offset,
    size: f.size,
    type: f.type,
    endian: f.endian,
    unit: f.unit || '',
    scale: Number(f.scale) || 1,
    enumText: f.enumText || '',
    note: f.note || '',
    kind: f.kind || '',
    bitList: Array.isArray(f.bitList) ? JSON.parse(JSON.stringify(f.bitList)) : [],
    defaultValue: f.defaultValue || ''
  }))
  const runs = matchRuns.value
  const primary = runs[0] || null
  const fixedChecks = runs.slice(1).map((r, idx) => ({
    offset: r.start,
    hex: rangeHex(r),
    name: `固定匹配 ${idx + 2}`
  }))
  const lenMode = !lengthRange.value ? 'none'
    : lenUsage.value === 'framing' ? 'custom'
      : lenUsage.value === 'check' ? 'check' : 'ignore'
  const useRules = !!lengthRange.value && lenUsage.value !== 'ignore'
  const rules = parseLenRules()
  const { val: sampleLenVal } = sampleLengthRaw()
  const lenDefault = lengthRange.value && sampleLenVal !== null && Number.isFinite(Number(sampleLenVal)) ? Number(sampleLenVal) : 0
  const payload = {
    name: name.value.trim(),
    direction: direction.value || '',
    note: note.value.trim(),
    match: primary ? rangeHex(primary) : '',
    matchOffset: primary ? primary.start : 0,
    fixedChecks,
    lenMode,
    lenOffset: lengthRange.value ? lengthRange.value.start : 0,
    lenSize: lengthRange.value ? lengthRange.value.size : 0,
    lenEndian: lenEndian.value,
    lenFixedOverhead: lengthRange.value && lenUsage.value === 'framing' ? bytes.value.length - countedCount.value : 0,
    lenCountRanges: lengthRange.value && lenUsage.value === 'framing' ? countRanges.value.map(r => ({ offset: r.offset, size: r.size })) : [],
    lenAllowedValues: useRules ? rules.allowed : [],
    lenMinValue: useRules ? rules.min : null,
    lenMaxValue: useRules ? rules.max : null,
    lenDefaultValue: lenDefault,
    crcLen: crcLen.value,
    crcAlgo: crcAlgo.value,
    crcEndian: crcEndian.value,
    fields
  }
  if (props.profileId) {
    savingDraft.value = true
    try {
      await post(scoped('/api/template-drafts'), {
        profileId: props.profileId,
        name: payload.name || '未命名模板',
        direction: payload.direction,
        note: payload.note,
        sampleText: sampleText.value,
        bytesHex: bytes.value.map(hex2).join(' '),
        plan: {
          matchMask: [...matchMask.value],
          anyMask: [...anyMask.value],
          defaultMask: [...defaultMask.value],
          countMask: [...countMask.value],
          lengthRange: lengthRange.value ? { start: lengthRange.value.start, size: lengthRange.value.size } : null,
          lenUsage: lenUsage.value,
          lenEndian: lenEndian.value,
          lenAllowedText: lenAllowedText.value,
          lenMinText: lenMinText.value,
          lenMaxText: lenMaxText.value,
          crcLen: crcLen.value,
          crcAlgo: crcAlgo.value,
          crcEndian: crcEndian.value
        }
      })
    } catch (e) {
      console.warn('保存规划草稿失败', e)
    } finally {
      savingDraft.value = false
    }
  }
  if (confirmMode.value === 'update') emit('update', { templateId: updateTemplateId.value, ...payload })
  else emit('create', payload)
}
</script>

<style scoped>
.tpl-modal {
  width: min(1160px, 96vw);
  height: min(820px, 92vh);
}
.tpl-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: auto;
}
.tpl-draft-row {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.tpl-draft-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
}
.tpl-draft-select {
  flex: 1 1 280px;
  min-width: 200px;
}
.tpl-confirm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tpl-paste-row {
  flex: 0 0 auto;
  display: flex;
  gap: 10px;
  align-items: stretch;
}
.tpl-paste {
  flex: 1;
  min-width: 0;
  min-height: 70px;
  resize: vertical;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.45;
}
.tpl-paste-side {
  flex: 0 0 160px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-width: 0;
}
.tpl-err {
  font-size: 12px;
  color: var(--err-text);
  line-height: 1.4;
}
.tpl-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 26px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  color: var(--muted);
  font-size: 12.5px;
  text-align: center;
  line-height: 1.6;
}
.tpl-work {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.9fr);
  gap: 12px;
}
.tpl-pane {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
  overflow: auto;
}
.tpl-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--line-2);
}
.tpl-section:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}
.tpl-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tpl-section-head b {
  font-size: 13px;
  color: var(--text);
}
.tpl-section-head .badge { margin-left: auto; }
.tpl-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.tpl-toolbar-count {
  padding-top: 2px;
}
.tpl-grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tpl-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.tpl-validate {
  margin: 0;
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--surface);
  border: 1px solid var(--line);
  font-size: 11px;
  line-height: 1.45;
  color: var(--muted);
  word-break: break-all;
}
.tpl-validate.bad {
  color: var(--err-text);
  border-color: color-mix(in srgb, var(--err) 35%, var(--line));
}
.tpl-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 11px;
  color: var(--muted);
}
.tpl-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  display: inline-block;
}
.dot.header { background: #3b82f6; }
.dot.any { background: #06b6d4; }
.dot.len { background: #8b5cf6; }
.dot.crc { background: #f59e0b; }
.dot.data { background: #10b981; }
.dot.none { background: var(--line-strong); }
.dot.count {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  font-size: 9px;
  line-height: 14px;
  text-align: center;
  font-style: normal;
}
.tpl-bytes {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-subtle);
  user-select: none;
}
.tpl-byte {
  position: relative;
  width: 46px;
  height: 58px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  cursor: pointer;
}
.tpl-byte .off {
  font-size: 9px;
  line-height: 1;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.tpl-byte .hex {
  font-size: 12px;
  font-weight: 650;
  line-height: 1.15;
  color: var(--text);
}
.tpl-byte .ascii {
  font-size: 9px;
  line-height: 1;
  color: var(--muted);
}
.tpl-byte .role {
  font-size: 9px;
  line-height: 1.1;
  color: var(--muted);
}
.tpl-count-mark {
  position: absolute;
  top: 2px;
  right: 3px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  font-size: 8px;
  line-height: 13px;
  text-align: center;
  font-weight: 700;
}
.tpl-byte.header { border-color: #3b82f6; background: color-mix(in srgb, #3b82f6 10%, var(--surface)); }
.tpl-byte.any { border-color: #06b6d4; background: color-mix(in srgb, #06b6d4 10%, var(--surface)); }
.tpl-byte.len { border-color: #8b5cf6; background: color-mix(in srgb, #8b5cf6 10%, var(--surface)); }
.tpl-byte.crc { border-color: #f59e0b; background: color-mix(in srgb, #f59e0b 12%, var(--surface)); }
.tpl-byte.default { border-color: #10b981; background: color-mix(in srgb, #10b981 10%, var(--surface)); }
.tpl-byte.none { border-style: dashed; background: var(--surface); }
.tpl-byte.selected {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
}
.tpl-byte.editing {
  cursor: text;
  z-index: 2;
}
.tpl-byte-input {
  width: 30px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--accent);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 650;
  text-align: center;
  text-transform: uppercase;
  outline: none;
  user-select: text;
}
.tpl-field-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.tpl-field-row {
  display: grid;
  grid-template-columns: 78px minmax(90px, 0.8fr) minmax(0, 1.4fr);
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  font-size: 11px;
  color: var(--muted);
}
.tpl-field-row b {
  color: var(--text);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tpl-field-row.placeholder {
  border-color: color-mix(in srgb, #10b981 40%, var(--line));
}
.tpl-field-default {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}
.tpl-issues {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--err) 35%, var(--line));
  border-radius: 8px;
  background: color-mix(in srgb, var(--err) 7%, var(--surface));
}
.tpl-issue {
  font-size: 12px;
  line-height: 1.45;
  color: var(--err-text);
}
.tpl-foot {
  align-items: center;
  gap: 8px;
}
.tpl-foot-hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
}
@media (max-width: 920px) {
  .tpl-modal { height: 94vh; }
  .tpl-paste-row { flex-direction: column; }
  .tpl-paste-side { flex: 0 0 auto; flex-direction: row; flex-wrap: wrap; align-items: center; }
  .tpl-work { grid-template-columns: 1fr; }
  .tpl-foot-hint { display: none; }
}
</style>
