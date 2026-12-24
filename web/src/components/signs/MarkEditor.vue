<template>
  <div class="sheet" :class="{ sky: kind === 'hoist' }">
    <i class="light"></i>
    <div class="surface" ref="area" @pointerdown.self="emit('select','')">
      <MarkGraphic :items="items" :images="images" @error="emit('error',$event)" />
      <span v-if="!items.length" class="empty">在这里放置 Logo 和文字</span>
      <div v-for="i of items" :key="i.id" :style="position(i)" class="cell" :class="{ active: selected === i.id }"
        :data-mark-item="i.id" @pointerdown="start($event,i,false)" @pointermove="move" @lostpointercapture="drag = null">
        <i v-if="selected === i.id" class="grip" @pointerdown.stop="start($event,i,true)"></i>
      </div>
    </div>
    <div v-if="face === 'mainFront' && kind !== 'hoist'" class="panel"><i></i><i></i><b>01</b><em></em></div>
  </div>
</template>
<script setup>
import { ref } from 'vue'
import { MARK_AREA } from './bodyMarks.js'
import { clamp } from './signModel.js'
import MarkGraphic from './MarkGraphic.vue'
defineProps({ kind: String, face: String, items: Array, images: Array, selected: String })
const emit = defineEmits(['select', 'move', 'error'])
const area = ref()
const { width, height } = MARK_AREA
const position = i => ({ left: i.x / width * 100 + '%', top: i.y / height * 100 + '%', width: i.w / width * 100 + '%', height: i.h / height * 100 + '%' })
let drag
function start(e,i,resize) {
  if (e.button !== 0) return
  e.preventDefault()
  const cell = e.currentTarget.closest('.cell')
  cell.setPointerCapture(e.pointerId)
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, item: { ...i }, resize, scale: width / area.value.getBoundingClientRect().width }
  emit('select',i.id)
}
function move(e) {
  if (!drag || e.pointerId !== drag.id) return
  const { item: i, x, y, scale } = drag
  const dx = Math.round((e.clientX - x) * scale), dy = Math.round((e.clientY - y) * scale)
  emit('move', drag.resize ? { w: clamp(i.w + dx,12,width - i.x), h: clamp(i.h + dy,2,height - i.y) } : { x: i.x + dx, y: i.y + dy })
}
</script>
<style scoped>
.sheet{position:relative;box-sizing:border-box;width:min(94%,59vh,590px);aspect-ratio:155.16/113.76;container-type:inline-size;border-radius:5%;background:linear-gradient(160deg,#fafbfc,#dfe5eb);box-shadow:inset 0 1px 3px #fff,inset 0 -3px 5px #8995a3,0 0 0 4px #33404f,0 13px 25px #233c5a33;user-select:none}
.light,.panel,.surface{position:absolute;left:50%;transform:translate(-50%,-50%)}
.light{width:45%;height:9%;top:13.6%;background:#26caad;border:.95cqw solid #283444;box-shadow:0 0 0 .9cqw #95a0af;border-radius:1cqw;box-sizing:border-box}
.panel{top:81.6%;width:42%;height:18%;border-radius:3cqw;background:#202731;display:flex;align-items:center;justify-content:space-evenly;box-shadow:0 0 0 .6cqw #85919d}
.panel i{width:12%;aspect-ratio:1;border-radius:50%;background:#06b173;box-shadow:0 0 0 .6cqw #b5bdc6}.panel i+i{background:#ef4141}.panel b{background:#092e33;color:#8fffd5;text-align:center;width:29%;font:700 4cqw/1.4 monospace}.panel em{border:.4cqw solid #93a1ae;width:6%;height:36%;border-radius:.6cqw;background:#151a21}
.surface{width:85.07%;top:47.54%;outline:1px dashed #438bc7;background:#2183e508}
.surface canvas,.empty{pointer-events:none}.empty{position:absolute;inset:0;display:grid;place-items:center;color:#637991;font:500 clamp(12px,3.5cqw,18px) system-ui}
.cell{position:absolute;cursor:move;touch-action:none}.cell:hover,.active{outline:1.5px solid #1971e8}.active{z-index:1}.grip{position:absolute;bottom:-6px;right:-6px;width:12px;height:12px;cursor:nwse-resize;border-radius:2px;border:2px solid #1971e8;background:white}
.sky{aspect-ratio:166/117}.sky .surface{top:40.6%;width:79.52%}.sky .light{top:82.5%;background:#7296ff;border-color:#acb6c2;box-shadow:none}
</style>
