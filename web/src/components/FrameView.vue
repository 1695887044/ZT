<template>
  <div v-if="frame">
    <div class="frame-head">
      <span class="meta-chip time">时间 <b>{{ frame.timeText || fmtTime(frame.timestamp) }}</b></span>
      <span v-if="frame.templateName" class="meta-chip">模板 <b>{{ frame.templateName }}</b></span>
      <span v-if="frame.direction" class="badge blue">{{ frame.direction }}</span>
      <span class="meta-chip">长度 <b>{{ frame.length }} B</b></span>
      <span v-if="frame.crcStatus" class="meta-chip">
        CRC
        <span class="badge" :class="frame.crcStatus === 'ok' ? 'ok' : 'err'">
          {{ frame.crcStatus === 'ok' ? 'PASS' : 'FAIL' }}
        </span>
        <b v-if="frame.crcCalc != null" style="font-weight: 400; color: var(--muted)">0x{{ hex4(frame.crcCalc) }} / 0x{{ hex4(frame.crcActual) }}</b>
      </span>
      <span v-if="frame.deviceIdText" class="meta-chip">小车ID <b>{{ frame.deviceIdText }}</b></span>
      <span v-if="frame.id" class="meta-chip">#<b>{{ frame.id }}</b></span>
      <span style="flex: 1"></span>
      <button v-if="frame.rawHex" class="btn small ghost" @click="copyHex">复制 HEX</button>
    </div>

    <div v-if="frame.errors && frame.errors.length" class="banner err" style="margin-bottom: 10px">
      <span>{{ frame.errors.join('；') }}</span>
    </div>

    <div class="raw-hex" style="margin-bottom: 12px">{{ frame.rawHex || '（无报文）' }}</div>

    <div class="table-wrap">
      <table class="frame-fields-table">
        <colgroup>
          <col style="width: 148px" />
          <col style="width: 58px" />
          <col style="width: 58px" />
          <col style="width: 124px" />
          <col style="width: 300px" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>字段</th>
            <th>偏移</th>
            <th>长度</th>
            <th>原始字节</th>
            <th>解析值</th>
            <th>说明</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(f, i) in frame.fields || []" :key="i" :class="{ missing: f.missing }">
            <td class="field-name-cell"><b>{{ f.name }}</b></td>
            <td class="mono">{{ f.offset }}</td>
            <td class="mono">{{ f.size }}</td>
            <td class="mono raw-cell">{{ f.rawHex || '—' }}</td>
            <td>
              <div class="field-main">{{ f.main || '—' }}</div>
              <div v-if="f.sub" class="field-sub">{{ f.sub }}</div>
              <div v-if="f.bits && f.bits.length" class="bit-chips">
                <span v-for="b in visibleBits(f, i)" :key="b.index" class="bit-chip" :class="{ on: b.value === 1 }" :title="'bit ' + b.index + (b.on ? ' · ' + b.on : '')">
                  {{ b.name }}={{ b.value }}
                </span>
                <button
                  v-if="expanded.has(i) || hiddenBitCount(f, i) > 0"
                  type="button"
                  class="bit-toggle"
                  @click="toggleBits(i)"
                >
                  {{ expanded.has(i) ? '收起位明细' : `展开全部 ${f.bits.length} 位` }}
                </button>
              </div>
            </td>
            <td class="hint">{{ f.note || '' }}</td>
          </tr>
          <tr v-if="!frame.fields || !frame.fields.length">
            <td colspan="6"><div class="empty" style="padding: 18px">该帧没有可用字段（可能未匹配到帧模板）</div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  <div v-else class="empty">暂无报文数据</div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { fmtTime } from '../api'
import { showToast } from '../store'

const props = defineProps({
  frame: { type: Object, default: null }
})

const expanded = ref(new Set())

watch(() => props.frame, () => { expanded.value = new Set() })

function isNamedBit(b) {
  return !!b.name && !/^bit\d+$/i.test(b.name)
}

// 默认突出置位位和已命名位，未命名且为 0 的位折叠，避免 32 位状态把表格撑高
function visibleBits(f, i) {
  const bits = f.bits || []
  if (expanded.value.has(i)) return bits
  return bits.filter(b => b.value === 1 || isNamedBit(b))
}

function hiddenBitCount(f, i) {
  return Math.max(0, (f.bits || []).length - visibleBits(f, i).length)
}

function toggleBits(i) {
  const next = new Set(expanded.value)
  if (next.has(i)) next.delete(i)
  else next.add(i)
  expanded.value = next
}

function hex4(v) {
  return Number(v || 0).toString(16).toUpperCase().padStart(4, '0')
}

async function copyHex() {
  const text = props.frame?.rawHex || ''
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    showToast('原始 HEX 已复制到剪贴板')
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy'); showToast('原始 HEX 已复制到剪贴板') } catch { showToast('复制失败，请手动选择复制') }
    document.body.removeChild(ta)
  }
}
</script>
