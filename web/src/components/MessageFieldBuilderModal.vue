<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal msg-modal">
      <div class="modal-head">
        <div>
          <h3>从报文配置字段 · {{ templateName || '未命名模板' }}</h3>
          <p class="hint-line" style="margin: 4px 0 0">
            粘贴一段报文 HEX，解析后拖动或点选相邻字节合并成字段，再设置类型与字节序；应用前不会修改当前模板。
          </p>
        </div>
        <button class="icon-btn" aria-label="关闭" @click="emit('close')">✕</button>
      </div>

      <div class="modal-body msg-body">
        <div class="msg-paste-row">
          <textarea
            v-model="sampleText"
            class="term-area msg-paste"
            rows="3"
            spellcheck="false"
            placeholder="粘贴报文，例如：C5 56 00 1A 00 36 ...（支持空格、换行、0x 前缀，也支持带 TX / RX 的日志行）"
          ></textarea>
          <div class="msg-paste-side">
            <button class="btn primary" @click="parseSample">解析报文字节</button>
            <button class="btn small ghost" @click="clearSample">清空报文</button>
            <span v-if="parseError" class="msg-err">{{ parseError }}</span>
            <span v-else-if="bytes.length" class="hint">{{ bytes.length }} 字节 · {{ groups.length }} 个分组</span>
            <span v-else-if="originalFields.length" class="hint">当前模板已有 {{ originalFields.length }} 个字段，解析后按偏移映射</span>
          </div>
        </div>

        <div v-if="!bytes.length" class="empty" style="padding: 26px">
          粘贴报文并点击「解析报文字节」，然后就能把相邻字节合并成字段
        </div>

        <div v-else class="msg-work">
          <div class="msg-layout">
            <div class="msg-toolbar">
              <span class="hint">未分组字节：点击或按住拖动选择连续字节 → 合并成字段；已分组字节：点击分组块编辑</span>
              <span class="spacer"></span>
              <span v-if="selectedRange.count" class="badge blue">
                已选 #{{ selectedRange.start }}~#{{ selectedRange.end }}（{{ selectedRange.count }} 字节）
              </span>
              <button class="btn small primary" :disabled="!canMerge" @click="mergeSelection">合并成字段</button>
              <button
                class="btn small danger"
                :disabled="!groups.length"
                title="把所有分组拆回未分组单字节；如需恢复当前模板原有字段分组，可重新点击「解析报文字节」"
                @click="dissolveAll"
              >
                一键拆分
              </button>
            </div>

            <div class="msg-bytes">
              <template v-for="seg in segments" :key="seg.key">
                <div
                  v-if="seg.type === 'group'"
                  class="msg-group"
                  :class="{ selected: selectedGroupId === seg.group.id, error: !!groupSizeError(seg.group) }"
                  :style="{ '--grp-color': seg.color }"
                  @click.stop="selectGroup(seg.group.id)"
                >
                  <div class="msg-group-head">
                    <span class="msg-group-range">#{{ seg.group.offset }}~#{{ seg.group.offset + seg.group.size - 1 }}</span>
                    <b>{{ seg.group.name || '未命名字段' }}</b>
                    <span class="msg-group-type">{{ typeLabel(seg.group.type) }}</span>
                  </div>
                  <div class="msg-group-cells">
                    <div v-for="(val, k) in seg.bytes" :key="k" class="msg-cell grouped">
                      <span class="idx">{{ seg.group.offset + k }}</span>
                      <span class="hex mono">{{ hex2(val) }}</span>
                      <span class="ascii">{{ asciiOf(val) }}</span>
                    </div>
                  </div>
                </div>
                <div
                  v-else
                  class="msg-cell single"
                  :class="{ selected: isByteSelected(seg.index) }"
                  @mousedown.prevent="startDrag(seg.index, $event)"
                  @mouseenter="dragEnter(seg.index)"
                  @click="clickByte(seg.index, $event)"
                >
                  <span class="idx">{{ seg.index }}</span>
                  <span class="hex mono">{{ hex2(seg.value) }}</span>
                  <span class="ascii">{{ asciiOf(seg.value) }}</span>
                </div>
              </template>
            </div>

            <div v-if="unmappedFields.length" class="msg-unmapped">
              <div class="hint" style="margin-bottom: 5px">
                未映射到当前报文的原有字段（{{ unmappedFields.length }} 个，应用「替换」时会原样保留）
              </div>
              <div class="msg-unmapped-list">
                <span v-for="(f, i) in unmappedFields" :key="i" class="msg-unmapped-chip">
                  <b>{{ f.name || '未命名字段' }}</b>
                  <span class="mono">@{{ f.offset }} · {{ f.size }}B · {{ typeLabel(f.type) }}</span>
                  <button class="icon-btn" title="移除该字段" @click="removeUnmapped(i)">✕</button>
                </span>
              </div>
            </div>
          </div>

          <aside class="msg-editor">
            <template v-if="selectedGroup">
              <div class="msg-editor-head">
                <b>字段设置</b>
                <span class="badge blue">#{{ selectedGroup.offset }}~#{{ selectedGroup.offset + selectedGroup.size - 1 }}</span>
              </div>
              <div class="fld">
                <label>字段名称</label>
                <input v-model="selectedGroup.name" placeholder="例如：帧号 / 报文标识" />
                <span v-if="!selectedGroup.name.trim()" class="msg-err">请填写字段名称</span>
              </div>
              <div class="fld">
                <label>数据类型</label>
                <select v-model="selectedGroup.type">
                  <option v-for="o in TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                </select>
                <span v-if="groupSizeError(selectedGroup)" class="msg-err">{{ groupSizeError(selectedGroup) }}</span>
              </div>
              <div class="fld">
                <label>字节序 / 字节颠倒</label>
                <select v-model="selectedGroup.endian" :disabled="ignoresEndian(selectedGroup)">
                  <option v-for="o in ENDIAN_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                </select>
                <span class="hint">{{ endianHint(selectedGroup) }}</span>
              </div>
              <div class="msg-preview">
                <div class="msg-preview-head">
                  <b>解析预览</b>
                  <span v-if="previewOf(selectedGroup).sub" class="hint mono">{{ previewOf(selectedGroup).sub }}</span>
                </div>
                <div v-if="previewOf(selectedGroup).error" class="msg-err">{{ previewOf(selectedGroup).error }}</div>
                <div v-else class="msg-preview-main mono">{{ previewOf(selectedGroup).main }}</div>
                <div class="hint msg-preview-bytes mono">
                  原始字节：{{ rawHexOf(selectedGroup) }}
                </div>
              </div>
              <div class="btn-row" style="margin-top: 2px">
                <button class="btn small danger" @click="dissolveSelected">拆成单字节</button>
              </div>
            </template>
            <div v-else class="empty msg-editor-empty">
              {{ selectedRange.count ? `已选 #${selectedRange.start}~#${selectedRange.end}（${selectedRange.count} 字节），点击「合并成字段」` : '点击未分组字节或已合并的分组开始配置' }}
            </div>
            <div class="msg-editor-tip">
              <b>字节序规则</b><br />
              ABCD 大端：保持原顺序；DCBA 小端：整段字节反转；BADC 字节交换：每两个相邻字节互换；CDAB 字交换：4 字节时前后两个 16 位字互换，其他长度按 16 位字倒序。字符串 / ASCII 按原始字节解码，不受字节序影响。
            </div>
          </aside>
        </div>
      </div>

      <div class="modal-foot msg-foot">
        <span class="hint msg-foot-hint" :title="footHint">{{ footHint }}</span>
        <span class="spacer"></span>
        <button class="btn ghost" @click="emit('close')">取消</button>
        <button
          class="btn"
          :disabled="!canAppend"
          title="保持当前模板原有字段不变，只把本次新建的分组追加到字段表末尾；修改原有分组请用「替换现有字段」"
          @click="applyWith('append')"
        >
          追加新分组
        </button>
        <button
          class="btn primary"
          :disabled="!canReplace"
          title="用弹窗中的分组替换当前模板字段；未映射的原字段原样保留"
          @click="applyWith('replace')"
        >
          替换现有字段
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { showToast } from '../store'

const props = defineProps({
  existingFields: { type: Array, default: () => [] },
  templateName: { type: String, default: '' }
})
const emit = defineEmits(['close', 'apply'])

const TYPE_OPTIONS = [
  { value: 'u', label: '无符号整数 uint' },
  { value: 'i', label: '有符号整数 int' },
  { value: 'f32', label: '32 位浮点数 float' },
  { value: 'bytes', label: '字节数组 bytes（HEX）' },
  { value: 'hex', label: '十六进制 hex' },
  { value: 'ascii', label: 'ASCII 字符串' },
  { value: 'string', label: '字符串（UTF-8/GBK）' },
  { value: 'bits', label: '位域 bits' }
]
const ENDIAN_OPTIONS = [
  { value: 'be', label: 'ABCD 大端' },
  { value: 'le', label: 'DCBA 小端（整段反转）' },
  { value: 'badc', label: 'BADC 字节交换（每两字节互换）' },
  { value: 'cdab', label: 'CDAB 字交换（16 位字逆序）' }
]
const PALETTE = ['#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#6366f1']
const MAX_BYTES = 512

const originalFields = JSON.parse(JSON.stringify(props.existingFields || []))
const sampleText = ref('')
const parseError = ref('')
const bytes = ref([])
const groups = ref([])
const unmappedFields = ref([])
const selectedGroupId = ref(null)
const selStart = ref(-1)
const selEnd = ref(-1)
const anchorIndex = ref(-1)

let dragging = false
let dragBaseAnchor = -1
let dragStartIndex = -1
let dragMoved = false
let blockClickAfterDrag = false

const groupByByte = computed(() => {
  const map = new Map()
  for (const g of groups.value) {
    for (let i = g.offset; i < g.offset + g.size; i++) map.set(i, g)
  }
  return map
})

const selectedGroup = computed(() => groups.value.find(g => g.id === selectedGroupId.value) || null)

const selectedRange = computed(() => {
  if (selStart.value < 0 || selEnd.value < 0) return { start: -1, end: -1, count: 0 }
  const start = Math.min(selStart.value, selEnd.value)
  const end = Math.max(selStart.value, selEnd.value)
  return { start, end, count: end - start + 1 }
})

const canMerge = computed(() => selectedRange.value.count > 0 && allUngroupedBetween(selectedRange.value.start, selectedRange.value.end))

const segments = computed(() => {
  const out = []
  const indexMap = new Map()
  groups.value.forEach((g, gi) => {
    for (let i = g.offset; i < g.offset + g.size; i++) indexMap.set(i, { g, gi })
  })
  let i = 0
  while (i < bytes.value.length) {
    const hit = indexMap.get(i)
    if (hit) {
      const g = hit.g
      out.push({
        type: 'group',
        key: g.id,
        group: g,
        color: PALETTE[hit.gi % PALETTE.length],
        bytes: bytes.value.slice(g.offset, g.offset + g.size)
      })
      i = g.offset + g.size
    } else {
      out.push({ type: 'byte', key: 'b' + i, index: i, value: bytes.value[i] })
      i++
    }
  }
  return out
})

const newCount = computed(() => groups.value.filter(g => g.origin === 'new').length)
const invalidCount = computed(() => groups.value.filter(g => !!groupError(g)).length)
const hasInvalid = computed(() => invalidCount.value > 0)
const canAppend = computed(() => bytes.value.length > 0 && !hasInvalid.value && newCount.value > 0)
const canReplace = computed(() => bytes.value.length > 0 && !hasInvalid.value && (groups.value.length > 0 || unmappedFields.value.length > 0))
const footHint = computed(() => {
  if (!bytes.value.length) return '先粘贴报文并解析字节'
  if (hasInvalid.value) return `有 ${invalidCount.value} 个分组需要修正名称或字节长度`
  const parts = [`分组 ${groups.value.length} 个`, `本次新建 ${newCount.value} 个`]
  if (unmappedFields.value.length) parts.push(`未映射原字段 ${unmappedFields.value.length} 个`)
  parts.push('「追加新分组」只写入新建分组')
  return parts.join(' · ')
})

function newId() {
  return 'grp_' + Math.random().toString(36).slice(2, 9)
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj))
}

function hex2(n) {
  return Number(n).toString(16).toUpperCase().padStart(2, '0')
}

function asciiOf(n) {
  return n >= 32 && n < 127 ? String.fromCharCode(n) : '·'
}

function typeLabel(type) {
  return (TYPE_OPTIONS.find(o => o.value === type) || { label: type }).label
}

function normalizeType(type) {
  return TYPE_OPTIONS.some(o => o.value === type) ? type : 'u'
}

function normalizeEndian(endian) {
  return ENDIAN_OPTIONS.some(o => o.value === endian) ? endian : 'be'
}

function ignoresEndian(g) {
  return g && (g.type === 'ascii' || g.type === 'string' || g.type === 'bytes')
}

function endianHint(g) {
  if (!g) return ''
  if (ignoresEndian(g)) {
    return g.type === 'bytes'
      ? '字节数组按原始字节顺序显示 HEX，字节序选项不生效'
      : '该类型按原始字节顺序解码，字节序选项不生效'
  }
  const map = {
    be: '大端：保持字节顺序不变（ABCD）',
    le: '小端：整个字段字节反转后再解析（ABCD → DCBA）',
    badc: '字节交换：每两个相邻字节互换（ABCD → BADC）',
    cdab: '字交换：4 字节时前后两个 16 位字互换（ABCD → CDAB）；其他长度按 16 位字倒序'
  }
  return map[g.endian] || ''
}

function allUngroupedBetween(a, b) {
  if (a < 0 || b < 0) return false
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  if (hi >= bytes.value.length) return false
  for (let i = lo; i <= hi; i++) {
    if (groupByByte.value.has(i)) return false
  }
  return true
}

function isByteSelected(index) {
  const { count, start, end } = selectedRange.value
  return count > 0 && index >= start && index <= end && !groupByByte.value.has(index)
}

function startDrag(index, e) {
  if (e.button !== 0) return
  blockClickAfterDrag = false
  dragMoved = false
  const shift = !!e.shiftKey && anchorIndex.value >= 0
  dragBaseAnchor = shift ? anchorIndex.value : index
  dragStartIndex = index
  dragging = true
  selectedGroupId.value = null
  if (shift) {
    if (allUngroupedBetween(dragBaseAnchor, index)) {
      selStart.value = dragBaseAnchor
      selEnd.value = index
      anchorIndex.value = dragBaseAnchor
    }
  } else {
    selStart.value = index
    selEnd.value = index
    anchorIndex.value = index
  }
}

function dragEnter(index) {
  if (!dragging) return
  if (index !== dragStartIndex) dragMoved = true
  if (allUngroupedBetween(dragBaseAnchor, index)) {
    selStart.value = dragBaseAnchor
    selEnd.value = index
  }
}

function endDrag() {
  if (!dragging) return
  dragging = false
  if (dragMoved) {
    blockClickAfterDrag = true
    if (selStart.value >= 0) anchorIndex.value = Math.min(selStart.value, selEnd.value)
  }
}

function clickByte(index, e) {
  if (blockClickAfterDrag) {
    blockClickAfterDrag = false
    return
  }
  selectedGroupId.value = null
  if (e.shiftKey && anchorIndex.value >= 0 && allUngroupedBetween(anchorIndex.value, index)) {
    selStart.value = anchorIndex.value
    selEnd.value = index
  } else {
    selStart.value = index
    selEnd.value = index
    anchorIndex.value = index
  }
}

function clearByteSelection() {
  selStart.value = -1
  selEnd.value = -1
  anchorIndex.value = -1
}

function selectGroup(id) {
  selectedGroupId.value = id
  clearByteSelection()
}

function defaultGroupName() {
  const used = new Set(groups.value.map(g => g.name))
  let n = groups.value.filter(g => g.origin === 'new').length + 1
  let name = `字段 ${n}`
  while (used.has(name)) name = `字段 ${++n}`
  return name
}

function mergeSelection() {
  const { start, end } = selectedRange.value
  if (start < 0) return
  if (!allUngroupedBetween(start, end)) {
    showToast('选中区间内包含已分组的字节，请先拆成单字节再合并')
    return
  }
  const g = {
    id: newId(),
    offset: start,
    fieldOffset: start,
    size: end - start + 1,
    name: defaultGroupName(),
    type: 'bytes',
    endian: 'be',
    unit: '',
    scale: 1,
    enumText: '',
    note: '',
    bitList: [],
    origin: 'new'
  }
  groups.value.push(g)
  groups.value.sort((a, b) => a.offset - b.offset)
  selectedGroupId.value = g.id
  clearByteSelection()
}

function dissolveSelected() {
  const g = selectedGroup.value
  if (!g) return
  groups.value = groups.value.filter(x => x.id !== g.id)
  selectedGroupId.value = null
  clearByteSelection()
}

function dissolveAll() {
  if (!groups.value.length) return
  groups.value = []
  selectedGroupId.value = null
  clearByteSelection()
}

function removeUnmapped(i) {
  unmappedFields.value.splice(i, 1)
}

function rebuildFromExisting(len) {
  const mapped = []
  const unmapped = []
  const used = new Set()
  for (const raw of originalFields) {
    const f = deepClone(raw)
    const size = Number(f.size)
    const rawOff = Number(f.offset)
    const layoutOff = rawOff < 0 ? len + rawOff : rawOff
    let fits = Number.isInteger(layoutOff) && Number.isInteger(size) && size > 0 && layoutOff >= 0 && layoutOff + size <= len
    if (fits) {
      for (let i = layoutOff; i < layoutOff + size; i++) {
        if (used.has(i)) { fits = false; break }
      }
    }
    if (!fits) {
      unmapped.push(f)
      continue
    }
    for (let i = layoutOff; i < layoutOff + size; i++) used.add(i)
    mapped.push({
      id: newId(),
      offset: layoutOff,
      fieldOffset: Number.isInteger(rawOff) ? rawOff : layoutOff,
      size,
      name: f.name || '',
      type: normalizeType(f.type),
      endian: normalizeEndian(f.endian),
      unit: f.unit || '',
      scale: f.scale == null ? 1 : Number(f.scale),
      enumText: f.enumText || '',
      note: f.note || '',
      defaultValue: f.defaultValue || '',
      bitList: Array.isArray(f.bitList) ? f.bitList : [],
      origin: 'existing'
    })
  }
  groups.value = mapped.sort((a, b) => a.offset - b.offset)
  unmappedFields.value = unmapped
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

function parseSample() {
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
  bytes.value = parsed
  rebuildFromExisting(parsed.length)
  selectedGroupId.value = null
  clearByteSelection()
}

function clearSample() {
  sampleText.value = ''
  parseError.value = ''
  bytes.value = []
  groups.value = []
  unmappedFields.value = []
  selectedGroupId.value = null
  clearByteSelection()
}

function groupSizeError(g) {
  if (!g) return ''
  if (g.size < 1) return '分组至少需要 1 字节'
  if (g.type === 'f32' && g.size !== 4) return '32 位浮点数必须正好 4 字节'
  if ((g.type === 'u' || g.type === 'i') && g.size > 8) return '整数类型最多支持 8 字节'
  return ''
}

function groupError(g) {
  if (!g) return ''
  if (!g.name || !g.name.trim()) return '请填写字段名称'
  return groupSizeError(g)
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

function readUIntBig(arr) {
  let v = 0n
  for (const b of arr) v = (v << 8n) | BigInt(b)
  return v
}

function formatFloatPreview(x) {
  if (Number.isNaN(x)) return 'NaN'
  if (x === Infinity) return 'Infinity'
  if (x === -Infinity) return '-Infinity'
  if (x === 0) return '0'
  return String(parseFloat(x.toPrecision(7)))
}

function decodeTextBytes(raw) {
  let n = 0
  while (n < raw.length && raw[n] !== 0) n++
  if (n === 0) return ''
  const arr = Uint8Array.from(raw.slice(0, n))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(arr)
  } catch { }
  try {
    return new TextDecoder('gbk').decode(arr)
  } catch { }
  return raw.slice(0, n).map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('')
}

function rawHexOf(g) {
  return bytes.value.slice(g.offset, g.offset + g.size).map(hex2).join(' ')
}

function previewOf(g) {
  const sizeErr = groupSizeError(g)
  if (sizeErr) return { main: '', sub: '', error: sizeErr }
  const raw = bytes.value.slice(g.offset, g.offset + g.size)
  const type = g.type
  if (type === 'ascii') {
    return { main: raw.map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join(''), sub: `${raw.length} 字节`, error: '' }
  }
  if (type === 'string') {
    const txt = decodeTextBytes(raw)
    return { main: txt || '（空）', sub: `${raw.length} 字节`, error: '' }
  }
  if (type === 'bytes') {
    return { main: raw.map(hex2).join(' '), sub: `${raw.length} 字节`, error: '' }
  }
  if (type === 'bits') {
    return { main: raw.map(b => b.toString(2).padStart(8, '0')).join(' '), sub: `${raw.length * 8} 位`, error: '' }
  }
  const ob = applyEndianBytes(raw, g.endian)
  if (type === 'hex') {
    const main = '0x' + raw.map(hex2).join('')
    const sub = raw.length <= 6 ? readUIntBig(ob).toString() : ''
    return { main, sub, error: '' }
  }
  if (type === 'f32') {
    const dv = new DataView(Uint8Array.from(ob).buffer)
    const fv = dv.getFloat32(0, false)
    return { main: formatFloatPreview(fv), sub: '0x' + ob.map(hex2).join(''), error: '' }
  }
  let v = readUIntBig(ob)
  if (type === 'i') {
    const bits = BigInt(ob.length * 8)
    const half = 1n << (bits - 1n)
    if (v >= half) v -= 1n << bits
  }
  const scale = Number(g.scale) || 1
  let main = v.toString()
  if (scale !== 1) main = String(Math.round(Number(v) * scale * 1000) / 1000)
  const subParts = []
  if (type === 'u' && raw.length <= 4) {
    subParts.push('0x' + readUIntBig(ob).toString(16).toUpperCase().padStart(raw.length * 2, '0'))
  }
  if (g.unit) subParts.push(g.unit)
  return { main, sub: subParts.join(' · '), error: '' }
}

function serializeGroup(g) {
  return {
    name: (g.name || '').trim(),
    offset: Number.isInteger(g.fieldOffset) ? g.fieldOffset : g.offset,
    size: g.size,
    type: g.type,
    endian: g.endian,
    unit: g.unit || '',
    scale: Number(g.scale) || 1,
    enumText: g.enumText || '',
    note: g.note || '',
    defaultValue: g.defaultValue || '',
    bitList: Array.isArray(g.bitList) ? deepClone(g.bitList) : []
  }
}

function applyWith(mode) {
  if (invalidCount.value > 0) {
    showToast('请先修正未填写名称或字节长度不合适的分组')
    return
  }
  const sorted = [...groups.value].sort((a, b) => a.offset - b.offset)
  if (mode === 'append') {
    const added = sorted.filter(g => g.origin === 'new')
    if (!added.length) {
      showToast('本次没有新建分组可追加')
      return
    }
    emit('apply', { mode: 'append', fields: added.map(serializeGroup) })
    return
  }
  const fields = sorted.map(serializeGroup)
  for (const f of unmappedFields.value) fields.push(deepClone(f))
  emit('apply', { mode: 'replace', fields })
}

onMounted(() => window.addEventListener('mouseup', endDrag))
onBeforeUnmount(() => window.removeEventListener('mouseup', endDrag))
</script>

<style scoped>
.msg-modal {
  width: min(1120px, 96vw);
  height: min(780px, 92vh);
}
.msg-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}
.msg-paste-row {
  flex: 0 0 auto;
  display: flex;
  gap: 10px;
  align-items: stretch;
}
.msg-paste {
  flex: 1;
  min-width: 0;
  min-height: 70px;
  resize: vertical;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.45;
}
.msg-paste-side {
  flex: 0 0 160px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-width: 0;
}
.msg-err {
  font-size: 12px;
  color: var(--err-text);
  line-height: 1.4;
}
.msg-work {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 310px;
  gap: 12px;
}
.msg-layout {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.msg-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.msg-bytes {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-subtle);
  user-select: none;
}
.msg-cell {
  width: 54px;
  height: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: var(--surface);
  cursor: pointer;
  transition: border-color 0.12s ease, box-shadow 0.12s ease, background-color 0.12s ease;
}
.msg-cell.single:hover { border-color: var(--accent); }
.msg-cell.single.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: var(--focus-ring);
}
.msg-cell .idx {
  font-size: 10px;
  line-height: 1;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.msg-cell .hex {
  font-size: 13px;
  font-weight: 650;
  line-height: 1.15;
  color: var(--text);
}
.msg-cell .ascii {
  font-size: 10px;
  line-height: 1;
  color: var(--muted-2);
}
.msg-group {
  display: flex;
  flex-direction: column;
  border: 1.5px solid var(--grp-color);
  border-radius: 9px;
  background: color-mix(in srgb, var(--grp-color) 8%, var(--surface));
  cursor: pointer;
  overflow: hidden;
  transition: box-shadow 0.12s ease;
}
.msg-group:hover { box-shadow: 0 0 0 2px color-mix(in srgb, var(--grp-color) 22%, transparent); }
.msg-group.selected { box-shadow: 0 0 0 3px color-mix(in srgb, var(--grp-color) 30%, transparent); }
.msg-group.error { border-color: var(--err); }
.msg-group-head {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--text-2);
  background: color-mix(in srgb, var(--grp-color) 12%, transparent);
  white-space: nowrap;
}
.msg-group-head b {
  font-weight: 600;
  color: var(--text);
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.msg-group-range {
  font-family: var(--font-mono);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.msg-group-type {
  margin-left: auto;
  color: var(--muted);
  font-size: 10px;
}
.msg-group-cells { display: flex; }
.msg-cell.grouped {
  width: 50px;
  height: 52px;
  border: 0;
  border-right: 1px solid color-mix(in srgb, var(--grp-color) 25%, transparent);
  border-radius: 0;
  background: transparent;
  cursor: pointer;
}
.msg-cell.grouped:last-child { border-right: 0; }
.msg-unmapped {
  flex: 0 0 auto;
  margin-top: 8px;
}
.msg-unmapped-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 74px;
  overflow: auto;
}
.msg-unmapped-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 4px 3px 8px;
  border: 1px dashed var(--line-strong);
  border-radius: 7px;
  background: var(--surface);
  font-size: 11.5px;
  color: var(--text-2);
}
.msg-unmapped-chip b { font-weight: 600; color: var(--text); }
.msg-editor {
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
}
.msg-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.msg-editor-head b { font-size: 13px; color: var(--text); }
.msg-editor .fld { gap: 4px; }
.msg-editor-empty {
  padding: 18px 12px;
  line-height: 1.55;
}
.msg-preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.msg-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
}
.msg-preview-head b { color: var(--text-2); }
.msg-preview-main {
  font-size: 15px;
  font-weight: 600;
  color: var(--accent-text);
  word-break: break-all;
}
.msg-preview-bytes { word-break: break-all; font-size: 11px; }
.msg-editor-tip {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--line-2);
  font-size: 11px;
  line-height: 1.55;
  color: var(--muted);
}
.msg-foot {
  align-items: center;
  gap: 8px;
}
.msg-foot-hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
}
@media (max-width: 860px) {
  .msg-modal { height: 94vh; }
  .msg-paste-row { flex-direction: column; }
  .msg-paste-side { flex: 0 0 auto; flex-direction: row; flex-wrap: wrap; align-items: center; }
  .msg-work { grid-template-columns: 1fr; }
  .msg-editor { max-height: 240px; }
  .msg-foot-hint { display: none; }
}
</style>
