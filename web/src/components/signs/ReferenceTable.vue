<script setup>
import { computed, ref, watch } from 'vue'
import { displayUrl, groups, searchText, targetName, targetType } from './displayReferences.js'

const props = defineProps({ rows:Array, linked:String, name:String, scene:String })
const emit = defineEmits(['reset'])
const filter = ref(''), limit = ref(80)
const matches = computed(() => props.rows.filter(row => {
  if (props.linked && row.templateId !== props.linked) return false
  const needle = filter.value.toLowerCase()
  return !needle || [row.name, row.position, row.board, row.target && groups[targetType(row.target)],
    row.target ? searchText(row.target) : row.key].join(' ').toLowerCase().includes(needle)
}))
watch(() => props.linked, () => { filter.value = '' })
watch([filter, () => props.linked], () => { limit.value = 80 })
</script>

<template>
  <section class="cross" aria-label="交叉引用表">
    <div class="controls">
      <strong>交叉引用表 <small>{{ matches.length }} / {{ rows.length }}</small></strong>
      <button v-if="linked" class="chip" @click="emit('reset')" title="清除模板筛选">{{ name }}　×</button>
      <input v-model.trim="filter" type="search" aria-label="搜索交叉引用" placeholder="搜索模板、设备、线路或位置" />
    </div>
    <p v-if="linked && rows.some(r => r.templateId === linked)" class="note">此模板正在使用。删除前，请先到下列设备更换模板或解除引用。</p>
    <table v-if="matches.length">
      <thead><tr><th>模板名称</th><th>设备类型</th><th>设备名称 / 编号</th><th>引用位置</th><th>操作</th></tr></thead>
      <tbody>
        <tr v-for="r in matches.slice(0,limit)" :key="r.id" :data-reference="r.templateId">
          <td>{{ r.name }}</td>
          <td>{{ r.face ? '小车' : r.target ? groups[targetType(r.target)] || '装配' : '未知' }}</td>
          <td>{{ r.target ? targetName(r.target) : r.key }}<small v-if="r.target?.lineId">{{ r.target.lineId }}</small></td>
          <td>{{ r.position }}<small v-if="r.board">{{ r.board }}</small></td>
          <td><a v-if="r.target" :href="displayUrl(r.key, scene, r.board, r.face)" :data-locate="r.key">定位设备 →</a><span v-else>设备已失效</span></td>
        </tr>
      </tbody>
    </table>
    <p v-else>{{ filter ? '未找到匹配的引用。' : linked ? '此模板尚未被引用。' : '当前范围还没有模板引用。' }}请在「小车管理 → 设备显示」中配置设备。</p>
    <button v-if="matches.length>limit" class="btn small more" @click="limit+=80">显示更多（剩余 {{ matches.length-limit }}）</button>
  </section>
</template>

<style scoped>
.cross { margin-top:20px; container-type:inline-size }
.controls { display:flex; gap:10px; align-items:center; flex-wrap:wrap; padding:12px; border-radius:9px; background:var(--bg-subtle) }
strong { color:var(--text); font-size:14px }
small,p { color:var(--muted); font-weight:400; font-size:12px; line-height:1.65 }
small { margin-left:6px }
input { width:min(240px,100%); margin-left:auto; background:var(--bg-card); color:var(--text); border:1px solid var(--line); border-radius:7px; padding:7px 10px; font:inherit; box-sizing:border-box }
.chip { border:none; border-radius:6px; background:var(--accent-soft); padding:5px 9px; font:inherit; overflow-wrap:anywhere; cursor:pointer }
.chip,a { color:var(--accent-text); text-decoration:none }
a:hover { text-decoration:underline }
table { width:100%; border-collapse:collapse; table-layout:fixed; font:inherit; text-align:left }
th,td { padding:11px 12px; border-bottom:1px solid var(--line); overflow-wrap:anywhere; text-align:left }
th { font-weight:500; color:var(--muted); font-size:12px }
th:nth-child(2) { width:12% } th:last-child { width:86px }
td:first-child { font-weight:550; color:var(--text) }
tbody tr:hover { background:var(--bg-subtle) }
.more { display:block; margin:12px auto }
p { padding:10px 12px }
.note { padding:0 12px; margin:10px 0 0 }
@container(max-width:700px) {
  table,tbody { display:block }
  thead { display:none }
  tr { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; border-bottom:1px solid var(--line); padding:12px 3px }
  td { padding:0; border:0; font-size:12px }
  td:nth-child(3) { grid-column:1/-1 }
  td:nth-child(even),td:last-child { text-align:right }
  td:nth-child(4) { text-align:left; color:var(--muted) }
}
@container(max-width:460px) { input { width:100% } }
</style>
