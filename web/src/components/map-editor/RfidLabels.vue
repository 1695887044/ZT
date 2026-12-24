<template>
  <div ref="layer" class="rfid-layer" :class="{ editing, passive }">
    <svg aria-hidden="true" width="100%" height="100%">
      <g v-for="label in layout.labels" :key="label.key" :class="{ chosen: label.selected }">
        <line :x1="label.x" :y1="label.y" :x2="label.lineX" :y2="label.lineY" />
        <circle :cx="label.x" :cy="label.y" r="3" />
      </g>
    </svg>
    <button v-for="label in layout.labels" :key="label.key" type="button" :data-rfid-label="label.id"
      :disabled="passive" :aria-pressed="editing ? label.selected : undefined"
      :title="label.id + (editing ? ' · 拖动调整里程，Ctrl 点击多选' : ' · 点击编辑')"
      :style="{ left: label.left + 'px', top: label.t + 'px', width: label.w + 'px' }"
      @pointerdown="editing && emit('grab', label.key, $event)"
      @click="(!editing || $event.detail === 0) && emit('select', label.key, $event)">{{ label.id }}</button>
    <span v-if="layout.hidden" class="hidden-count">还有 {{ layout.hidden }} 个编号，放大查看</span>
  </div>
</template>

<script setup>
import { ref, shallowRef } from 'vue'
import { Matrix4 } from 'three'
import { layoutRfidLabels } from './rfidLabelLayout.js'

const props = defineProps({ editing: Boolean, passive: Boolean })
const emit = defineEmits(['grab', 'select'])
const layer = ref(null)
const layout = shallowRef({ labels: [], hidden: 0 })
const projection = new Matrix4()
const view = new Matrix4()
let previous, lastWidth, lastHeight
function update(camera, targets, ends) {
  const width = layer.value.clientWidth
  const height = layer.value.clientHeight
  if (previous === targets && width === lastWidth && height === lastHeight &&
    view.equals(camera.matrixWorldInverse) && projection.equals(camera.projectionMatrix)) return
  previous = targets
  lastWidth = width
  lastHeight = height
  view.copy(camera.matrixWorldInverse)
  projection.copy(camera.projectionMatrix)
  const compact = height < 480
  const top = props.editing ? (compact ? 47 : 65) : (layer.value.parentNode.querySelector('.demo-preview-overlay')?.offsetHeight || 0) + 22
  layout.value = layoutRfidLabels(targets, camera, width, height, top, props.editing ? (compact ? 65 : 86) : 30, ends)
}
defineExpose({ update })
</script>

<style scoped>
.rfid-layer { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
svg { position: absolute; inset: 0; filter: drop-shadow(0 1px 1px #0b183d66); }
g { color: #7dd3fc; }
g.chosen { color: #facc52; }
line { stroke: currentColor; stroke-width: 1.5; }
circle { stroke: #102642; fill: currentColor; }
button { position: absolute; height: 28px; padding: 0 6px; border-radius: 6px; background: #e0f2fe; color: #092a4b; border: 1px solid #7dd3fc; box-shadow: 0 2px 6px #06122442; font: 700 14px/26px var(--font-mono); white-space: nowrap; text-overflow: ellipsis; overflow: hidden; text-align: center; }
.rfid-layer:not(.passive) button { pointer-events: auto; cursor: pointer; }
.rfid-layer.editing:not(.passive) button { cursor: grab; touch-action: none; user-select: none; }
button[aria-pressed=true] { background: #fde68a; border-color: #facc15; color: #412609; }
button:hover, button:focus-visible { outline: 2px solid white; outline-offset: 1px; }
.hidden-count { position: absolute; bottom: 5px; right: 8px; color: #e0f2fe; background: #0b182bd9; padding: 4px 8px; font-size: 11px; border-radius: 5px; }
</style>
