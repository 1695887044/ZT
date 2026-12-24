<template>
  <div class="coords" role="group" :aria-label="label">
    <span>{{ label.replace(' XYZ','') }}</span>
    <div class="values">
      <label v-for="(n,i) in value" :key="i" :class="{named:axes[i].length>1}">
        <span aria-hidden="true">{{ axes[i] }}</span>
        <input type="number" step="any" :value="n" :aria-label="label+' '+axes[i]" :title="axes[i]" @change="change(i,$event.target)" />
      </label>
    </div>
  </div>
</template>
<script setup>
const props = defineProps({ label: String, value: Array, axes: { type: [String,Array], default: 'XYZ' } })
const emit = defineEmits(['change'])
function change(i,input) {
  const next = props.value.slice()
  if (input.value !== '') {
    next[i] = input.valueAsNumber
    emit('change',next)
  }
  input.value = props.value[i]
}
</script>
<style scoped>
.coords,.values { display:grid; gap:5px; min-width:0 }
.values { grid-template-columns:repeat(3,minmax(0,1fr)) }
label { position:relative; min-width:0 }
label span { position:absolute; left:7px; top:50%; transform:translateY(-50%); color:var(--muted); font-size:11px; pointer-events:none }
input { width:100%; min-width:0; height:31px; padding:4px 4px 4px 21px; border-radius:6px; font-size:12.5px; font-variant-numeric:tabular-nums }
input::-webkit-inner-spin-button { appearance:none }
.values:has(.named) label span { display:none }
.values:has(.named) input { padding-left:7px }
</style>
