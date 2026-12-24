<script setup>
defineProps({
  family: { type: Object, required: true },
  current: { type: String, required: true },
  scope: { type: String, required: true }
})
defineEmits(['choose'])
</script>

<template>
  <div class="track-variants" role="group" :aria-label="family.uiKind + '符号变量'" :data-symbol-picker="scope">
    <div class="variant-head">
      <strong>符号变量</strong>
      <span v-if="scope !== 'preview'"><kbd>Tab</kbd> {{ scope === 'selection' ? '切换选中件' : '预览时切换' }}</span>
    </div>
    <button v-for="v in family.variants" :key="v.key" class="me-variant" type="button"
      :class="{ active: current === v.key }" :aria-pressed="current === v.key" :title="v.hint"
      :data-variant-key="scope === 'placement' ? v.key : undefined"
      :data-selected-variant="scope === 'selection' ? v.key : undefined"
      :data-part-variant="scope === 'preview' ? v.key : undefined"
      @click="$emit('choose', v.key, $event)">
      <svg viewBox="0 0 32 32" aria-hidden="true" :class="{ mirror: v.hand === 'right' }">
        <template v-if="family.id === 'rotation'">
          <path d="M22 28 V4 M18 8 L22 4 L26 8" />
          <path d="M22 22 A11 11 0 0 0 11 11 H4 M8 7 L4 11 L8 15" />
        </template>
        <path v-else d="M23 28 V20 A11 11 0 0 0 12 9 H4 M8 5 L4 9 L8 13" />
        <circle :cx="family.id === 'rotation' ? 22 : 23" cy="28" r="2.1" />
      </svg>
      <span><b>{{ v.key }}</b> {{ v.short }}</span>
    </button>
  </div>
</template>

<style scoped>
.track-variants { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; min-width:0; color:var(--text-2); }
.variant-head { grid-column:1 / -1; display:flex; align-items:center; justify-content:space-between; gap:4px; flex-wrap:wrap; font-size:12px; }
.variant-head span { color:var(--muted); font-size:11px; }
kbd { padding:1px 4px; border:1px solid var(--line-strong); border-radius:4px; background:var(--bg-subtle); color:var(--text-2); font:600 10px var(--font-mono); }
.me-variant { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:4px; padding:6px 2px; border-radius:8px; border:1px solid var(--line-strong); background:var(--bg-card); color:inherit; font:inherit; font-size:12px; cursor:pointer; }
.me-variant span { white-space:nowrap; }
.me-variant b { font-family:var(--font-mono); }
.me-variant:hover { border-color:var(--accent-border); background:var(--bg-hover); }
.me-variant.active { color:var(--accent-text); border-color:var(--accent); background:var(--accent-soft); font-weight:600; }
.me-variant:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.me-variant svg { width:21px; height:21px; stroke:currentColor; stroke-width:2.5; stroke-linecap:round; stroke-linejoin:round; fill:none; }
.me-variant circle { fill:var(--bg-card); stroke-width:2; }
.mirror { transform:scaleX(-1); }
</style>
