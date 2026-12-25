<template>
  <div class="sign-face" :style="faceStyle" @pointerdown.self="emit('select', '')">
    <div v-for="{ i, text, value, status, level } in cells" :key="i.id" :data-sign-item="i.id" :data-level="level" class="sign-cell"
      :class="{ editable, selectable, selected: selected === i.id, rule: i.type === 'line', unavailable: status }"
      :style="cellStyle(i, level)" :title="status || (level ? LEVELS[level].name + ' · ' + text : editable ? TYPES[i.type] : text)" :aria-label="status || LEVELS[level]?.name"
      @pointerdown="start($event, i, false)" @pointermove="move" @lostpointercapture="drag = null">
      <div class="sign-value">
        <span v-if="i.type === 'line'" class="sign-rule"></span>
        <span v-else-if="i.type === 'bar' && ratio(i,value) != null" class="sign-bar" role="progressbar" :aria-valuenow="ratio(i,value)" :aria-label="i.plc?.variable || i.source"><i :style="{width: ratio(i,value) + '%'}"></i></span>
        <template v-else-if="i.type === 'lamp'">
          <i class="sign-lamp" :class="level ? 'on' : lampState(value)"></i>{{ level ? (i.text || LEVELS[level].name) : lampState(value) === 'unknown' ? '—' : i.text }}
        </template>
        <span v-else class="sign-content">{{ text }}</span>
      </div>
      <span v-if="editable && selected === i.id" class="sign-grip" data-resize @pointerdown.stop="start($event, i, true)"></span>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { TYPES, clamp, itemText, itemValue, lampState } from './signModel.js'
import { useSignPlc } from './signPlc.js'
import { LEVELS, itemLevel } from './signRules.js'
const props = defineProps({ layout: Object, values: Object, editable: Boolean, selectable:Boolean, selected: String, readAt: Function, active: { type: Boolean, default: true } })
const read = useSignPlc(() => props.active && !props.readAt && props.layout.items.some(i => i.plc?.deviceId && i.plc.variable))
const cells = computed(() => props.layout.items.map(i => {
  const reading = i.plc && props.active
    ? (props.readAt ? props.readAt(i.plc, i.rules ? undefined : props.values?.lineId) : read(i.plc))
    : null
  const value = itemValue(i, props.values, reading)
  const level = itemLevel(i, value)
  const status = reading?.status || (i.rules && !level ? '无有效读数或条件' : '')
  return { i, value, text: itemText(i, props.values, reading), status, level }
}))
const emit = defineEmits(['select', 'geometry'])
let drag = null
const faceStyle = computed(() => ({ width: props.layout.width + 'px', height: props.layout.height + 'px',
  backgroundColor: props.layout.background + Math.round(props.layout.opacity * 2.55).toString(16).padStart(2, '0') }))
function cellStyle(i, level) {
  return { left: i.x + 'px', top: i.y + 'px', width: i.w + 'px', height: i.h + 'px', color: LEVELS[level]?.color || i.color,
    fontSize: i.font + 'px', fontWeight: i.bold ? 700 : 400, textAlign: i.align,
    '--justify': { left: 'flex-start', right: 'flex-end', center: 'center' }[i.align] }
}
function ratio(i, v) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return null
  return clamp(Number(v) * 100 / i.max, 0, 100)
}
function start(e, i, resize) {
  if (props.selectable && e.button === 0) {
    emit('select', i.id)
    return
  }
  if (!props.editable || e.button !== 0) return
  e.preventDefault()
  const node = e.currentTarget.closest('.sign-cell')
  drag = { id: e.pointerId, item: { ...i }, resize, x: e.clientX, y: e.clientY, scale: node.getBoundingClientRect().width / i.w }
  node.setPointerCapture(e.pointerId)
  emit('select', i.id)
}
function move(e) {
  if (!drag || e.pointerId !== drag.id) return
  const i = drag.item, dx = Math.round((e.clientX - drag.x) / drag.scale), dy = Math.round((e.clientY - drag.y) / drag.scale)
  emit('geometry', drag.resize ? { w: clamp(i.w + dx, 12, props.layout.width - i.x), h: clamp(i.h + dy, 2, props.layout.height - i.y) }
    : { x: i.x + dx, y: i.y + dy })
}
</script>
<style scoped>
.sign-face{position:relative;border-radius:10px;box-shadow:0 6px 22px #08152530,inset 0 0 0 1px #a7c5e630;font:14px/1.18 system-ui,'Microsoft YaHei',sans-serif;user-select:none;flex-shrink:0;font-variant-numeric:tabular-nums}
.sign-cell{position:absolute;box-sizing:border-box}
.unavailable .sign-value{color:#a4b4c8}
.sign-value{display:flex;align-items:center;justify-content:var(--justify);overflow:hidden;white-space:pre;height:100%;width:100%;gap:5px}
.sign-content{max-width:100%;overflow:hidden;text-overflow:ellipsis}
.sign-cell.editable{touch-action:none;cursor:move;outline:1px dashed #b8c9df3b}
.sign-cell.selectable{cursor:pointer}
.sign-cell.selectable:hover,.sign-cell.editable:hover,.sign-cell.selected{outline:1px solid #6db5ff;z-index:1}
.sign-grip{position:absolute;background:#fff;border:2px solid #2574eb;width:11px;height:11px;right:-6px;bottom:-6px;cursor:nwse-resize;touch-action:none;border-radius:2px}
.sign-rule{height:100%;width:100%;background:currentColor}
.sign-bar{display:block;height:58%;border-radius:4px;overflow:hidden;background:#8493a444;width:100%}
.sign-bar i{display:block;background:currentColor;height:100%}
.sign-lamp{display:block;flex-shrink:0;width:.78em;height:.78em;border-radius:50%;background:currentColor;box-shadow:0 0 7px currentColor}
.sign-lamp.off,.sign-lamp.unknown{background:#78879b;box-shadow:none}
</style>
