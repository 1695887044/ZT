<template><canvas ref="canvas" :width="MARK_AREA.width * 2" :height="MARK_AREA.height * 2" /></template>
<script setup>
import { ref, watchPostEffect } from 'vue'
import { MARK_AREA } from './bodyMarks.js'
import { drawMark } from './markCanvas.js'
const props = defineProps({ items: Array, images: Array })
const emit = defineEmits(['error'])
const canvas = ref()
watchPostEffect(cleanup => {
  if (canvas.value) cleanup(drawMark(canvas.value, props.items, props.images, null, message => emit('error', message)))
})
</script>
<style scoped>canvas{display:block;width:100%;height:auto}</style>
