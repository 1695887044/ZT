<script setup>
import { computed, ref, watch } from 'vue'
import { emptyMarks, faceKeys, FACES, referenceMark } from './bodyMarks.js'
const props = defineProps({ doc: Object, cars: Array, vehicle: String, expanded: Boolean, focusFace: String })
const emit = defineEmits(['apply'])
const car = computed(() => props.cars.find(c => c.id === props.vehicle))
const faces = computed(() => faceKeys(car.value?.kind))
const face = ref('mainFront')
watch(faces, list => { if (!list.includes(face.value)) face.value = list[0] })
const rows = computed(() => props.doc?.faces.filter(f => f.vehicle === props.vehicle) || [])
const current = key => rows.value.find(f => f.face === key)
const selected = key => current(key)?.templateId || (current(key) ? 'local/' : '')
function update(key, event) {
  const id = event.target.value
  event.target.value = selected(key)
  if (selected(key) === id || id === 'local/') return
  if (current(key) && !window.confirm('确认' + (id ? '替换' : '移除') + props.vehicle + ' 的' + FACES[key] + '标识吗？其他安装面不受影响。')) return
  emit('apply', referenceMark(props.doc || emptyMarks(), props.cars, props.vehicle, key, id))
}
</script>
<template>
  <div class="mark-ref" :class="{ expanded }" :data-mark-owner="vehicle">
    <select v-if="!expanded" v-model="face" :aria-label="vehicle + ' 标识安装面'" data-reference-face>
      <option v-for="key in faces" :key="key" :value="key">{{ FACES[key] }}{{ current(key) ? ' ✓' : '' }}</option>
    </select>
    <label v-for="key in expanded ? faces : [face]" :key="key" :class="{ focused:focusFace === key }">
      <span v-if="expanded">{{ FACES[key] }}</span>
      <select :value="selected(key)" :aria-label="vehicle + ' ' + FACES[key] + ' 引用车身标识'" :data-mark-reference="key" @change="update(key,$event)">
        <option value="">{{ current(key) ? '无标识' : '引用标识' }}</option>
        <option v-if="selected(key) === 'local/'" disabled value="local/">单独设计</option>
        <option v-for="t in doc?.templates" :key="t.id" :value="t.id">{{ t.name }}</option>
      </select>
    </label>
  </div>
</template>
<style scoped>
.mark-ref { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-width:0; max-width:100% }
.mark-ref label { display:flex; flex-direction:column; gap:5px; flex:1 1 98px; font-size:12px; color:var(--muted); min-width:0; margin:0 }
.mark-ref.expanded { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(115px,100%),1fr)); gap:10px }
.mark-ref select { min-width:0; width:100%; max-width:100%; height:31px; padding:4px 6px; color:var(--text-2); border:1px solid var(--line-strong); border-radius:7px; font:inherit; font-size:12px; text-overflow:ellipsis; background:var(--bg-card) }
.mark-ref label.focused select { border-color:var(--accent); box-shadow:0 0 0 2px var(--accent-soft) }
.mark-ref>select { width:98px }
</style>
