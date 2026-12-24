<template>
  <DemoView page="editor" :section="section" @navigate="$emit('navigate', $event)" @canvas-state="$emit('canvas-state', $event)" @motion-source-change="$emit('motion-source-change', $event)" />
</template>

<script setup>
import DemoView from './DemoView.vue'
defineProps({ section: { type: String, default: 'mapeditor' } })
defineEmits(['navigate', 'canvas-state', 'motion-source-change'])
</script>
