<script setup>
import { computed, ref, watch } from 'vue'
import { defaultVehicle, driveName, initialVehicleId, lineVehicles, vehicleIssue, vehicleOptions, PLATES } from '../track-models/lineConfig.js'
import { LineProperties } from '../../twin/properties.js'
import { editVehicleLinks } from './mapDocumentStore.js'

const props = defineProps({ lines: Array, current: Object, count: Number })
const emit = defineEmits(['select', 'change'])
const form = ref('')
const name = ref('')
const plate = ref('friction')
const liveDelay = ref(0)
const invalidDelay = computed(() => !Number.isFinite(liveDelay.value) || liveDelay.value < 0 || liveDelay.value > LineProperties.maxDelay)
const partId = ref('')
const initial = computed(() => initialVehicleId(plate.value, editVehicleLinks.value))
const issue = computed(() => partId.value && vehicleIssue({ partId: partId.value }, plate.value, editVehicleLinks.value))
const currentIds = computed(() => lineVehicles(props.current))
const blocked = computed(() => currentIds.value.filter(car => vehicleIssue(car, props.current.plateId, editVehicleLinks.value)))
const duplicate = computed(() => props.lines.some(line => (form.value === 'add' || line.id !== props.current.id) && line.name === name.value.trim()))
function open(action) {
  form.value = action
  name.value = action === 'add' ? '' : props.current.name
  liveDelay.value = action === 'add' ? 0 : props.current.liveDelay ?? 0
  plate.value = props.current.plateId
  partId.value = initial.value
}
function submit() {
  if (form.value !== 'remove' && (duplicate.value || invalidDelay.value)) return
  if (form.value === 'add' && !partId.value) return
  emit('change', { action: form.value, name: name.value.trim(), plateId: plate.value, liveDelay: liveDelay.value, partId: partId.value })
  form.value = ''
}
watch(() => props.current, () => { form.value = '' })
watch(plate, () => { partId.value = initial.value })
</script>

<template>
  <section class="lines" aria-label="线路管理">
    <div class="bar"><b>当前线路 · {{ lines.length }} 条</b>
      <button type="button" class="link" data-add-line @click="open('add')">＋ 新增</button>
    </div>
    <template v-if="!form">
      <select aria-label="当前线路" data-line-select :value="current.id" @change="emit('select', $event.target.value)">
        <option v-for="line in lines" :key="line.id" :value="line.id">{{ line.name }} · {{ line.plateId === 'friction' ? '摩擦板' : '齿轮齿条板' }}</option>
      </select>
      <div class="bar"><span class="drive" :class="{ rack: current.plateId === 'pin-rack' }">{{ currentIds.length }} 辆车 · {{ driveName(current.plateId) }}</span>
        <button type="button" class="link" data-edit-line title="线路属性" @click="open('edit')">设置</button>
      </div>
      <a class="link" :class="{ mismatch: blocked.length }" href="#/vehicles">{{ blocked.length ? blocked.length + ' 辆车需核对车型' : '管理本线小车' }} ↗</a>
      <div v-if="!count" class="plates" role="group" aria-label="空线路板型">
        <button v-for="p in PLATES" :key="p.id" type="button" :aria-pressed="current.plateId === p.id" :data-line-plate="p.id"
          @click="emit('change', { action: 'edit', name: current.name, plateId: p.id })">{{ p.id === 'friction' ? '摩擦板' : p.name }}</button>
      </div>
    </template>
    <template v-else-if="form === 'remove'">
      <span>移除「{{ current.name }}」和其中 {{ count }} 件轨道、{{ currentIds.length }} 辆车？可撤销。</span>
      <div class="bar"><button class="btn small ghost" @click="form = ''">取消</button><button class="btn small danger" data-remove-line @click="submit">确认移除</button></div>
    </template>
    <form v-else @submit.prevent="submit" @keydown.esc.stop="form = ''">
      <b>{{ form === 'add' ? '新增线路' : '线路属性' }}</b>
      <input v-model="name" aria-label="线路名称" maxlength="48" placeholder="线路名称（可自动编号）" />
      <select v-model="plate" aria-label="线路板型" :disabled="form === 'edit' && count > 0">
        <option v-for="p in PLATES" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
      <span v-if="duplicate" role="alert">线路名称已使用</span>
      <span v-else-if="form === 'edit' && count">已有轨道，板型已锁定。</span>
      <label class="live-delay">直播延时
        <input v-model.number="liveDelay" type="number" data-line-delay required min="0" :max="LineProperties.maxDelay" step="0.1" aria-label="直播延时（秒）" />
        秒
      </label>
      <span v-if="invalidDelay" role="alert">请输入 0 至 {{ LineProperties.maxDelay }} 秒。</span>
      <span v-else class="delay-hint">本线所有车辆和设备共用，实时报警不延时。修改后请保存方案。</span>
      <template v-if="form === 'add'">
        <span v-if="initial">默认添加一辆{{ defaultVehicle(plate).name }}，可在「小车管理」换型。</span>
        <template v-else>
          <span>默认车型未关联，请指定首车。</span>
          <select v-model="partId" aria-label="首车型号" :class="{ mismatch: issue }" required>
            <option disabled value="">请选择小车型号</option>
            <option v-for="part in vehicleOptions(plate, editVehicleLinks)" :key="part.id" :value="part.id">{{ part.name }}{{ part.status ? ' · ' + part.status : '' }}</option>
          </select>
          <span v-if="issue" role="alert">{{ issue }}，本车暂不参与运行。</span>
        </template>
      </template>
      <span v-else-if="plate !== current.plateId" role="alert">更换板型保留车型，需重新配置负载和运行绑定。</span>
      <div class="bar">
        <button v-if="form === 'edit' && lines.length > 1" class="link remove" type="button" @click="open('remove')">移除</button>
        <button type="button" class="btn small ghost" @click="form = ''">取消</button>
        <button type="submit" data-save-line class="btn small primary" :disabled="duplicate || invalidDelay || (form === 'edit' ? !name.trim() : !partId)">{{ form === 'add' ? '创建线路' : '保存设置' }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.lines, form { display:grid; gap:8px; min-width:0; font-size:12px; color:var(--text-2) }
.lines { order:-1; background:var(--bg-subtle); border:1px solid var(--line); border-radius:12px; padding:11px }
b { font-size:13px; color:var(--text) }
.live-delay { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:8px; align-items:center; color:var(--text) }
.delay-hint { line-height:1.5; color:var(--muted) }
.bar,.plates { display:flex; gap:5px; align-items:center; justify-content:space-between; min-width:0 }
[role=alert] { overflow-wrap:anywhere; line-height:1.5 }
.link { padding:2px; background:none; color:var(--accent); font:inherit; cursor:pointer; border:0 }
.remove,[role=alert],.mismatch { color:var(--err-text) }
.drive { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:11px }
.drive::before { content:''; display:inline-block; background:var(--accent); border-radius:50%; width:7px; height:7px; margin-right:5px }
.rack::before { background:#0d9488 }
input, select, .plates button { box-sizing:border-box; border:1px solid var(--line); border-radius:7px; color:var(--text); background-color:var(--bg-card, var(--bg)); font-size:12px; padding:7px; min-width:0; width:100% }
select { padding-right:26px; text-overflow:ellipsis }
.plates button { cursor:pointer; flex:1; padding:5px 0 }
select.mismatch { color:var(--err-text); border-color:var(--err-border) }
.plates [aria-pressed=true] { color:var(--accent); background:var(--accent-soft); border-color:var(--accent) }
</style>
