<script setup>
import { computed, onMounted, ref } from 'vue'
import { editLines, editVehicleLinks } from '../components/map-editor/mapDocumentStore.js'
import { PLATES, lineVehicles, modelFitIssue, normalizeVehicleLinks, vehicleIssue, vehicleModels, vehiclePart } from '../components/track-models/lineConfig.js'

const emit = defineEmits(['apply', 'close'])
const dialog = ref(null)
const draft = ref(normalizeVehicleLinks(editVehicleLinks.value))
const before = JSON.stringify(draft.value)
const fleet = computed(() => editLines.value.flatMap(line => lineVehicles(line).map(car => ({
  car, line, partId: vehiclePart(car, line.plateId).id,
  blocked: !!vehicleIssue(car, line.plateId, editVehicleLinks.value)
}))))
const rows = computed(() => vehicleModels.map(part => {
  const cells = PLATES.map(plate => ({ plate, checked: draft.value.byPlate[plate.id].includes(part.id),
    issue: modelFitIssue(part, plate.id) }))
  const linked = cells.filter(c => c.checked)
  return { part, cells, count: fleet.value.filter(item => item.partId === part.id).length,
    exclusive: !draft.value.manyToMany && linked.length > 0,
    conflict: !draft.value.manyToMany && linked.length > 1 }
}))
const conflicts = computed(() => rows.value.filter(row => row.conflict))
const pending = computed(() => rows.value.flatMap(row => row.cells).filter(cell => cell.checked && cell.issue).length)
const changes = computed(() => {
  const paused = [], resumed = []
  for (const { car, line, blocked } of fleet.value) {
    const next = !!vehicleIssue(car, line.plateId, draft.value)
    if (next !== blocked) (next ? paused : resumed).push(line.name + ' / ' + car.id)
  }
  return { paused, resumed }
})
const changed = computed(() => !conflicts.value.length && JSON.stringify(normalizeVehicleLinks(draft.value)) !== before)
function apply() {
  if (!changed.value) return
  emit('apply', draft.value)
  dialog.value.close()
}
onMounted(() => dialog.value.showModal())
</script>

<template>
  <dialog ref="dialog" class="vehicle-links" aria-labelledby="vehicle-links-title" data-vehicle-links @close="emit('close')">
    <form @submit.prevent="apply">
      <header>
        <div><h2 id="vehicle-links-title">轨道与车型关联</h2><small>当前方案 · 全部 {{ editLines.length }} 条线路</small></div>
        <label class="toggle">多对多<input v-model="draft.manyToMany" type="checkbox" role="switch" data-many-to-many /></label>
      </header>
      <div class="content">
        <p class="hint" id="link-hint">{{ draft.manyToMany ? '同一车型可以关联多种轨道。驱动不符或待确认的组合仍不能运行。' : '一对多模式下，每种轨道可选多款车。更换归属时，请先取消该车型原有的关联。' }}</p>
        <table aria-label="轨道类型与小车型号" aria-describedby="link-hint">
          <thead><tr><th scope="col">小车型号</th><th v-for="p in PLATES" :key="p.id" scope="col">{{ p.name }}</th></tr></thead>
          <tbody>
            <tr v-for="{ part, cells, exclusive, conflict, count } in rows" :key="part.id" :class="{ conflict }" :data-link-model="part.id">
              <th scope="row">{{ part.name }}<small>{{ part.id }}<span v-if="count"> · 已用 {{ count }} 辆</span></small></th>
              <td v-for="{ plate, checked, issue } in cells" :key="plate.id">
                <label :class="{ chosen: checked, invalid: checked && issue, locked: exclusive && !checked }" :title="issue || '部件库已确认适配'">
                  <span class="plate">{{ plate.name }}</span>
                  <input type="checkbox" v-model="draft.byPlate[plate.id]" :value="part.id" :data-link-plate="plate.id"
                    :aria-label="part.name + ' 关联' + plate.name" :disabled="exclusive && !checked" />
                  <span>{{ issue ? (part.vehicle.driveType ? '驱动不符' : '待确认') : checked ? '已关联' : '可适配' }}</span>
                </label>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="conflicts.length" role="alert" class="error" data-link-conflict>有 {{ conflicts.length }} 款车关联了多种轨道。请为标红的车型各保留一种轨道，或重新开启多对多。</p>
        <p v-if="pending" class="error" data-link-pending>{{ pending }} 项关联未通过部件库适配校验，仅记录选型，不能运行。</p>
        <div class="impact" role="status" data-link-impact>
          <p v-if="changes.paused.length" class="error">暂停 {{ changes.paused.length }} 辆车　{{ changes.paused.join('、') }}</p>
          <p v-if="changes.resumed.length" class="ok">恢复适配 {{ changes.resumed.length }} 辆车　{{ changes.resumed.join('、') }}</p>
          <p>保留原车、负载和绑定。应用后请保存方案。</p>
        </div>
      </div>
      <footer>
        <button type="button" class="btn small ghost" data-reset-links @click="draft = normalizeVehicleLinks()">恢复默认</button>
        <button type="button" class="btn small" @click="dialog.close()">取消</button>
        <button class="btn small primary" :disabled="!changed" data-apply-links>应用关联</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.vehicle-links { width:min(710px,95vw); max-width:95vw; max-height:94dvh; padding:0; color:var(--text-2); background:var(--surface); box-shadow:var(--shadow-lg); border:1px solid var(--line); border-radius:14px; font-size:13px; line-height:1.5; overflow-wrap:anywhere }
.vehicle-links::backdrop { background:rgb(15 23 42 / 42%) }
form { display:flex; flex-direction:column; max-height:93dvh }
header,footer,.toggle { display:flex; align-items:center; gap:10px }
header,footer { padding:16px 22px; justify-content:space-between }
h2 { margin:0; font-size:17px; font-weight:650; color:var(--text) }
small { display:block; font-size:12px; color:var(--muted); font-weight:400; margin-top:2px }
.toggle { cursor:pointer; font-weight:600; white-space:nowrap }
input { width:16px; height:16px; margin:0; flex:none; accent-color:var(--accent); cursor:inherit }
input[role=switch] { appearance:none; width:36px; height:21px; background:var(--muted); border-radius:20px; padding:3px }
input[role=switch]::after { display:block; content:''; width:15px; height:15px; border-radius:50%; background:white }
input[role=switch]:checked { background:var(--accent) }
input[role=switch]:checked::after { transform:translateX(15px) }
input:focus-visible,button:focus-visible { outline:2px solid var(--accent); outline-offset:3px }
.content { padding:0 22px; overflow:auto; overscroll-behavior:contain }
p { margin:0 }
.hint { margin-bottom:14px }
table { border-collapse:collapse; width:100%; table-layout:fixed }
th { text-align:left; padding:10px 12px; font-weight:550; color:var(--text) }
thead th { background:var(--bg-subtle); color:var(--muted); padding-block:8px; font-size:12px }
thead th:not(:first-child) { width:25%; text-align:center }
tr { border-bottom:1px solid var(--line) }
td { padding:4px 6px }
td label { display:flex; align-items:center; justify-content:center; gap:8px; min-height:40px; color:var(--muted); cursor:pointer; border-radius:7px }
td label:hover { background:var(--bg-subtle) }
td .chosen { background:var(--accent-soft); color:var(--accent-text); font-weight:550 }
td .locked { cursor:not-allowed; background:transparent }
.plate { display:none }
td .invalid,.conflict th { background:var(--err-soft); color:var(--err-text) }
.invalid input { accent-color:var(--err-text) }
.impact,.error { margin-top:10px }
.impact { font-size:12px; color:var(--muted); padding:4px 0 }
.impact p + p { margin-top:5px }
.impact .error { margin-top:0 }
.error { color:var(--err-text) }
.ok { color:var(--ok-text) }
footer { justify-content:flex-end; margin-top:10px; border-top:1px solid var(--line) }
footer button:first-child { margin-right:auto }
@media(max-width:560px) {
  header,footer { padding:12px; gap:6px }
  .content { padding:0 12px }
  table,tbody { display:block }
  thead { display:none }
  tr { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5px; padding:7px 0 }
  th { grid-column:1/-1; padding:2px 4px }
  td { padding:0 }
  td label { flex-wrap:wrap; column-gap:6px; row-gap:2px; padding:6px 0; font-size:12px; background:var(--bg-subtle) }
  .plate { display:block; width:100%; text-align:center }
  h2 { font-size:15px }
}
</style>
