<template>
  <div class="flow-fields">
    <label>动作
      <select :value="action.type" aria-label="动作类型" @change="set({type:$event.target.value})">
        <option v-for="kind in types" :key="kind" :value="kind" :disabled="!resources.available[kind]">{{ FLOW_NAMES[kind] }}</option>
      </select>
    </label>
    <template v-if="action.type==='move'">
      <label>运动副
        <select :value="axisKey" aria-label="选择运动副" @change="chooseAxis($event.target.value)">
          <option v-for="a in resources.axes" :key="a.key" :value="a.key">{{ a.label }}</option>
        </select>
      </label>
      <div class="pair">
        <label>目标 {{ unit }}<input type="number" step="any" aria-label="轴目标" :min="axis.lo" :max="axis.hi" :value="action.to" @change="set({to:$event.target.valueAsNumber})" /></label>
        <label>速度 {{ unit }}/s<input type="number" step="any" min="0" :max="FLOW_LIMITS.speed" aria-label="轴速度" :value="action.speed" @change="set({speed:$event.target.valueAsNumber})" /></label>
      </div>
      <small>行程 {{ axis.lo }} 至 {{ axis.hi }} {{ unit }}</small>
    </template>
    <label v-if="action.type==='wait'">延时（秒）
      <input type="number" step="any" min="0" :max="FLOW_LIMITS.seconds" aria-label="延时秒数" :value="draft.seconds ?? action.seconds" @input="draft={seconds:$event.target.value}" @change="set({seconds:$event.target.valueAsNumber})" />
    </label>
    <label v-if="action.type==='condition'">满足条件
      <select aria-label="料位条件" :value="action.condition" @change="chooseCondition($event.target.value)">
        <option v-for="(title,key) in CONDITIONS" :key="key" :value="key" :disabled="key==='material'&&!resources.materials.length">{{ title }}</option>
      </select>
    </label>
    <label v-if="action.type==='pick'">抓取机构
      <select aria-label="流程抓取机构" :value="action.model" @change="set({model:$event.target.value})">
        <option v-for="v in resources.arms" :key="v.id" :value="v.id">{{ v.label }}</option>
      </select>
    </label>
    <label v-if="action.material">物料
      <select aria-label="流程物料" :value="action.material" @change="set({material:$event.target.value})">
        <option v-for="v in resources.materials" :key="v.id" :value="v.id">{{ v.label }}</option>
      </select>
    </label>
    <label v-if="action.slot">{{ action.type==='condition' ? '检查料位' : '目标料位' }}
      <select aria-label="流程料位" :value="action.slot" @change="set({slot:$event.target.value})">
        <option v-for="v in slots" :key="v.id" :value="v.id">{{ v.label }}</option>
      </select>
    </label>
    <label>{{ action.type==='parallel'?'整组超时':'超时' }}（秒）
      <input type="number" step="any" min="0" :max="FLOW_LIMITS.seconds" aria-label="超时秒数" :value="draft.timeout ?? action.timeout" @input="draft={timeout:$event.target.value}" @change="set({timeout:$event.target.valueAsNumber})" />
    </label>
    <div v-if="waitSeconds" class="timing" role="status">
      {{ action.type==='parallel'?'分支':'' }}延时 {{ waitSeconds }} 秒超过{{ action.type==='parallel'?'整组':'' }}超时 {{ draft.timeout ?? action.timeout }} 秒。可保留此设置测试超时。
      <button class="btn small" @click="set({timeout:waitSeconds})">将超时调至 {{ waitSeconds }} 秒</button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { CONDITIONS, conflictingWait, FLOW_LIMITS, FLOW_NAMES, FLOW_TYPES } from './flow.js'

const props = defineProps({ action:Object, resources:Object, nested:Boolean })
const emit = defineEmits(['change'])
const types = computed(() => FLOW_TYPES.filter(t => !props.nested || t!=='parallel'))
const axisKey = computed(() => props.action.model+'/'+props.action.joint)
const axis = computed(() => props.resources.axes.find(a => a.key===axisKey.value)?.axis)
const unit = computed(() => axis.value?.kind==='rotate'?'°':'mm')
const slots = computed(() => props.action.type==='convey' ? props.resources.powered : props.resources.slots)
const draft = ref({})
const waitSeconds = computed(() => conflictingWait({...props.action,
  timeout:Number(draft.value.timeout ?? props.action.timeout),
  seconds:Number(draft.value.seconds ?? props.action.seconds)
}))
function set(patch) { draft.value={}; emit('change',patch) }
function chooseAxis(key) {
  const { model,axis } = props.resources.axes.find(a=>a.key===key)
  set({ model, joint:axis.id, to:0 })
}
function chooseCondition(condition) {
  set({ condition, material:condition==='material' ? props.resources.materials[0].id : undefined })
}
</script>

<style scoped>
.flow-fields,.flow-fields label { display:grid; min-width:0; gap:5px }
.flow-fields { gap:8px; font-size:12px }
select,input { width:100%; min-width:0; height:30px; padding:4px 6px; font-size:12px }
select { padding-right:24px }
small { font-size:11px; color:var(--muted) }
.pair { display:grid; grid-template-columns:1fr 1fr; gap:8px }
.timing { display:grid; gap:6px; padding:7px; border-radius:6px; color:var(--warn-text); background:var(--warn-soft); line-height:1.5; overflow-wrap:anywhere }
</style>
