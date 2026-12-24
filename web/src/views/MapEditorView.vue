<template>
  <DemoView page="editor" :section="section" @navigate="$emit('navigate', $event)" @canvas-state="$emit('canvas-state', $event)" />
</template>

<script setup>
import DemoView from './DemoView.vue'
defineProps({ section: { type: String, default: 'mapeditor' } })
defineEmits(['navigate', 'canvas-state'])
</script>
