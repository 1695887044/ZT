<template>
  <section class="card variable-card">
    <div class="card-head">
      <h3>变量管理</h3><span class="badge muted">{{ points.length }}</span>
      <span class="spacer"></span>
      <input v-model="filter" type="search" placeholder="搜索名称或地址" aria-label="搜索变量" />
      <button class="btn small" :aria-expanded="pasteOpen" @click="pasteOpen = !pasteOpen">批量粘贴</button>
      <button class="btn small primary" @click="append([editPoint({ type: types?.includes('UInt16') ? 'UInt16' : types?.[0] || '' })])">＋ 添加变量</button>
    </div>
    <div v-if="pasteOpen" class="paste">
      <div>从 Excel 复制数据行，按名称、地址、类型、单位、倍率、偏移排列，后三列可选。支持制表符或逗号分隔。</div>
      <textarea v-model="pasteText" rows="4" aria-label="粘贴变量" placeholder="每行一个变量，无表头" />
      <div class="btn-row">
        <button class="btn small primary" @click="insert">追加到点表</button>
        <button class="btn small" @click="cancelPaste">取消</button>
        <span v-if="pasteError" class="err-text">{{ pasteError }}</span>
      </div>
    </div>
    <slot />
    <div class="table-wrap">
      <table v-if="visible.length">
        <thead><tr><th>#</th><th>变量名</th><th>地址</th><th>数据类型</th><th class="center">合并读</th><th>当前值 / 质量</th><th>操作</th></tr></thead>
        <tbody>
          <template v-for="{ point, i } in visible" :key="i">
            <tr :class="{ editing: expanded === point }">
              <td class="index">{{ i + 1 }}</td>
              <td><input v-model="point.name" :aria-label="'变量名 ' + (i+1)" placeholder="变量名"
                @focus="beginEdit(point, 'name')" @blur="editing = null" @keydown="finishEdit" /></td>
              <td><input class="address" v-model.trim="point.address" :aria-label="'地址 ' + (i+1)" placeholder="设备地址"
                @focus="beginEdit(point, 'address')" @blur="editing = null" @keydown="finishEdit" /></td>
              <td>
                <select v-if="types?.length" v-model="point.type" :aria-label="'数据类型 ' + (i+1)">
                  <option v-if="!types.includes(point.type)" :value="point.type">{{ point.type }}</option>
                  <option v-for="type in types" :key="type">{{ type }}</option>
                </select>
                <input v-else v-model.trim="point.type" :aria-label="'数据类型 ' + (i+1)" />
              </td>
              <td class="center"><input type="checkbox" v-model="point.mergeAdjacentRead" :aria-label="'合并读 ' + (i+1)" title="取消后单独读取该变量" /></td>
              <td>
                <div v-if="values.has(point.name)" class="reading" :title="sampleTitle(values.get(point.name))">
                  <span class="dot" :class="values.get(point.name).quality"></span>
                  <b>{{ formatPlcValue(values.get(point.name).value) }}</b> {{ point.unit }}
                  <small>{{ quality[values.get(point.name).quality] }}</small>
                </div>
                <span v-else class="subtle">— {{ point.unit }}</span>
              </td>
              <td class="actions">
                <button class="btn small" :class="{ tuned: point.bitText || point.scale !== 1 || point.offset !== 0 }" :aria-expanded="expanded === point" @click="expanded = expanded === point ? null : point">{{ expanded === point ? '收起' : '参数' }}</button>
                <button class="btn small ghost remove" :aria-label="'删除变量 ' + (i+1)" @click="remove(i)">删除</button>
              </td>
            </tr>
            <tr v-if="expanded === point"><td colspan="7" class="detail">
              <div class="adjustments">
                <label>单位<input v-model="point.unit" placeholder="如 mm/s" /></label>
                <label>倍率<input v-model.number="point.scale" type="number" step="any" /></label>
                <label>偏移<input v-model.number="point.offset" type="number" step="any" /></label>
                <label>位定义 · 每行一个<textarea v-model="point.bitText" rows="2" placeholder="0=运行中&#10;1=暂停" /></label>
              </div>
              <span class="subtle">显示值 = 原始值 × 倍率 + 偏移。使用位定义时保持倍率 1、偏移 0，位号从 0 起。</span>
            </td></tr>
          </template>
        </tbody>
      </table>
      <div v-else class="empty">{{ points.length ? '没有匹配的变量' : '添加变量或粘贴点表，即可预览每轮读取范围。' }}</div>
    </div>
    <div class="pager" v-if="pages > 1">
      <button class="btn small" :disabled="page === 1" @click="page--">上一页</button>
      {{ page }} / {{ pages }}
      <button class="btn small" :disabled="page >= pages" @click="page++">下一页</button>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { fmtTime } from '../api'
import { formatPlcValue } from '../store'
import { editPoint, pastePoints } from '../plcEditor'
const props = defineProps({ points: Array, types: Array, samples: Array })
const pasteText = defineModel('pasteText', { type: String, default: '' })
const expanded = ref(null), filter = ref(''), pasteOpen = ref(!!pasteText.value), pasteError = ref('')
const editing = ref(null)
function beginEdit(point, field) {
  editing.value = { point, field, original: point[field] }
}
function finishEdit(event) {
  if (!editing.value || event.isComposing || event.keyCode === 229 || !['Enter', 'Escape'].includes(event.key)) return
  event.preventDefault()
  const { point, field, original } = editing.value
  if (event.key === 'Escape') point[field] = original
  event.target.blur()
}
const page = ref(1), size = 40
const quality = { Good: '正常', Uncertain: '可疑', Bad: '无效' }
const values = computed(() => new Map((props.samples || []).map(v => [v.name, v])))
const sampleTitle = sample => '最近采样 ' + fmtTime(sample.updatedAt) + (sample.quality === 'Good' ? '' : ' · 非有效实时值')
const filtered = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  return props.points.map((point, i) => ({ point, i })).filter(({ point }) =>
    !keyword || editing.value?.point === point || (point.name + ' ' + point.address).toLowerCase().includes(keyword))
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / size)))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch(filter, () => { page.value = 1 }, { flush: 'sync' })
watch(pages, total => { page.value = Math.min(total, page.value) })
function append(rows) {
  filter.value = ''
  expanded.value = null
  props.points.push(...rows)
  page.value = pages.value
}
function cancelPaste() {
  pasteError.value = pasteText.value = ''
  pasteOpen.value = false
}
function insert() {
  try {
    append(pastePoints(pasteText.value, props.points))
    cancelPaste()
  } catch (e) { pasteError.value = e.message }
}
function remove(i) {
  const [removed] = props.points.splice(i, 1)
  if (expanded.value === removed) expanded.value = null
}
</script>

<style scoped>
.variable-card { overflow: hidden }
.card-head input { width: 160px; height: 29px; font-size: 12px }
th, td { padding: 8px 6px }
th:first-child, td:first-child { padding-left: 16px }
th:last-child, td:last-child { padding-right: 12px }
.index, .subtle, .empty, .pager { color: var(--muted); font-size: 12px }
.empty { padding: 36px 16px; text-align: center }
.center { text-align: center }
td input:not([type=checkbox]), td select, textarea { width: 100%; min-width: 88px; font-size: 12.5px }
td input:not([type=checkbox]), td select { height: 31px; padding-left: 8px }
td input.address { font-family: var(--font-mono); min-width: 118px }
input[type=checkbox] { height: 15px; width: 15px; vertical-align: middle; accent-color: var(--accent); cursor: pointer }
.actions { white-space: nowrap; width: 112px }
.remove:hover, .err-text { color: var(--err-text) }
.editing, .detail, .paste { background: var(--bg-subtle) }
.adjustments { display: grid; grid-template-columns: 1fr 1fr 1fr 2fr; gap: 14px; margin-bottom: 8px }
.adjustments label, .paste { display: grid; gap: 6px; align-content: start; font-size: 12px }
.paste { padding: 14px 18px }
.tuned { color: var(--accent-text); border-color: var(--accent-border) }
.reading { display: flex; gap: 5px; align-items: center; white-space: nowrap; font-size: 12px }
.reading b { font-family: var(--font-mono); font-size: 13px }
.reading small { font-size: 11px; color: var(--muted) }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--err) }
.dot.Good { background: var(--ok) }
.dot.Uncertain { background: var(--warn) }
.pager { display: flex; gap: 10px; justify-content: flex-end; align-items: center; padding: 8px 16px }
</style>
