<template>
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="icons[name]" />
  </svg>
</template>
<script setup>
defineProps({ name: { type: String, required: true } })
const icons = {
  load: 'M3 21h12M6 21V5h4v16M10 7h11v4H10M18 11v4m-3 3v-3h6v3',
  dock: 'M3 6h18v8H3zM6 14v5m12-5v5M7 9v2m5-2v2m5-2v2',
  material: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5v4',
  box: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  cylinder: 'M5 6a7 3 0 1 0 14 0 7 3 0 1 0-14 0v12a7 3 0 0 0 14 0V6',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h5',
  open: 'M3 18V5h7l3 3h7v3M3 19l3-8h16l-3 8z',
  export: 'M4 14v6h16v-6M12 15V3m-5 5 5-5 5 5',
  select: 'M4 3l16 9-7 1 4 7-3 1.5-4-7-5 5z',
  translate: 'M2 12h20M12 2v20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
  rotate: 'M3 4v6h6M4 9a8.5 8.5 0 1 1 1 9M11 12h2',
  plane: 'M9 9l-6 9h13l6-9h-6M12 14V2m-3 3 3-3 3 3',
  axis: 'M6 7a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0v10a6 2.5 0 1 0 12 0V7M12 2v3m0 7v2m0 4v4',
  fit: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8v6H8z',
  focus: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 2v5m0 10v5M2 12h5m10 0h5M11 12h2',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  restore: 'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  back: 'M20 12H4m6-6-6 6 6 6', down: 'm6 9 6 6 6-6',
  play: 'M6 4v16l13-8z', stop: 'M5 5h14v14H5z', close: 'M6 6l12 12M18 6 6 18'
}
</script>
