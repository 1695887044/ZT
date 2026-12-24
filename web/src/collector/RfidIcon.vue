<template>
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path :d="icons[name]" />
  </svg>
</template>
<script setup>
defineProps({ name: { type: String, required: true } })
const icons = {
  hold: 'M8 2h8l6 6v8l-6 6H8l-6-6V8z M9 9h6v6H9z',
  unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0m-4 8v2',
  read: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M3 12h18M8 8v8m4-8v8m4-8v8',
  write: 'M20 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6m6.8.2a2.3 2.3 0 0 1 3.2 3.2L12 15.5 8 16.5 9 12.5z M16 5l3 3',
  sim: 'M9 3h6M10 3v6L4 19a1.5 1.5 0 0 0 1.5 2h13a1.5 1.5 0 0 0 1.5-2L14 9V3M8 13h8',
  reset: 'M3 4v6h6M3.7 9a8.5 8.5 0 1 1 .6 8',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  down: 'm6 9 6 6 6-6', copy: 'M8 8h12v13H8zM4 16V4h12',
  params: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  arrow: 'M4 12h16m-6-6 6 6-6 6', left: 'M20 12H4m6-6-6 6 6 6',
  play: 'M6 4v16l13-8z', stop: 'M6 6h12v12H6z',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  save: 'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 3v12m-5-5 5 5 5-5',
  bin: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0m12 5 6 6',
  transfer: 'M4 5v7a3 3 0 0 0 3 3h13m-5-5 5 5-5 5',
  plus: 'M4 12h16M12 4v16', minus: 'M4 12h16', close: 'M6 6l12 12M18 6 6 18',
  info: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 11v5m0-9v.5',
  check: 'M4 12l5 5L20 6', clock: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v5l3 2'
}
</script>
<style scoped>svg { width: 17px; height: 17px; flex: none; vertical-align: middle; }</style>
