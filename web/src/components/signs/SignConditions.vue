<template>
  <section class="conditions">
    <label class="toggle"><input type="checkbox" aria-label="条件变色" :checked="!!item.rules" @change="toggle($event.target.checked)">条件变色 <small>模板共用</small></label>
    <template v-if="item.rules">
      <div v-for="key in ['fault','warning']" :key="key" class="condition">
        <label :style="{ '--tone': LEVELS[key].color }"><i></i>{{ LEVELS[key].name }}</label>
        <select :aria-label="LEVELS[key].name + '比较方式'" :value="item.rules[key]?.op || ''" @change="setOperator(key,$event.target.value)">
          <option value="">不启用</option>
          <option v-for="(label,op) in OPERATORS" :key="op" :value="op">{{ label }}</option>
        </select>
        <input v-if="item.rules[key]" v-model="item.rules[key].value" maxlength="100" :aria-label="LEVELS[key].name + '条件值'" placeholder="值">
      </div>
      <div class="otherwise"><i :style="{ '--tone': LEVELS.normal.color }"></i>正常 · 其余有效值</div>
      <p>比较映射前的值，故障优先。布尔值可填 0 或 1。无数据不触发。</p>
    </template>
  </section>
</template>
<script setup>
import { LEVELS, OPERATORS, defaultRules } from './signRules.js'
const props = defineProps({ item: Object, binary: Boolean })
function toggle(enabled) {
  if (enabled) props.item.rules = defaultRules(props.binary)
  else delete props.item.rules
}
function setOperator(key, op) {
  const rules = props.item.rules
  if (op) rules[key] = { op, value: rules[key]?.value ?? (key === 'fault' && !props.binary ? '2' : '1') }
  else delete rules[key]
  if (!rules.warning && !rules.fault) toggle(false)
}
</script>
<style scoped>
.conditions{display:grid;gap:8px;padding:10px;border:1px solid var(--line);border-radius:9px;font-size:12px}
label,.otherwise{display:flex;align-items:center;gap:5px;white-space:nowrap}
.toggle{font-weight:650;cursor:pointer}.toggle input{width:15px;height:15px;accent-color:var(--accent);margin:0}
small{margin-left:auto;font-weight:400;color:var(--muted);font-size:11px}
.condition{display:grid;grid-template-columns:46px minmax(0,1fr) minmax(0,1fr);align-items:center;gap:5px}
input,select{font:inherit;width:100%;min-width:0;padding:5px;height:30px;border-radius:5px;background:var(--surface);color:var(--text);border:1px solid var(--line-strong);appearance:auto}
i{background:var(--tone);width:9px;height:9px;border-radius:50%;box-shadow:inset 0 0 0 1px #0001}
p{margin:0;line-height:1.5;color:var(--muted)}
</style>
