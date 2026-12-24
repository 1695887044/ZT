<template>
  <div class="traffic" :class="{ compact }" role="group" :aria-label="live ? '实车交管' : '模拟交管'">
    <div class="status" :class="{ held }" role="status">
      <b>{{ car.title }} <small>{{ live ? '实车' : '模拟' }}</small></b>
      <span v-if="live">{{ status }}</span>
      <span v-else>{{ held ? '已交管' : '未交管' }}<template v-if="heldCount"> · {{ heldCount }}/{{ total }} 台</template></span>
    </div>
    <button type="button" class="stop-one" :disabled="live ? !available : held" :title="(live ? '向本车发送交管停车指令 ' : '立即模拟停止 ') + car.title" @click="emit('stop', false)">
      <Icon name="hold" />本车停车
    </button>
    <button type="button" class="stop-all" :disabled="live ? !total : heldCount === total" :title="live ? '本项目已识别的 R_UI 车辆，按连接逐车停车' : '立即停止全部模拟车'" @click="emit('stop', true)">
      <Icon name="hold" />全部停车
    </button>
    <button v-if="!compact" type="button" class="release" :disabled="!heldCount" @click="emit('release')">
      <Icon name="unlock" />解除交管
    </button>
  </div>
</template>

<script setup>
import Icon from './RfidIcon.vue'
defineProps({ car: Object, held: Boolean, heldCount: Number, total: Number, compact: Boolean,
  live: Boolean, available: Boolean, status: String })
const emit = defineEmits(['stop', 'release'])
</script>

<style scoped>
.traffic { display: flex; align-items: center; gap: 9px; padding-left: 18px; border-left: 1px solid var(--line-strong); }
.status { display: grid; gap: 1px; min-width: 98px; font-size: 12px; color: var(--muted); line-height: 17px; }
.status b { color: var(--text); font-size: 13px; display: flex; align-items: center; gap: 5px; }
.status small { color: var(--accent-text); font-size: 11px; font-weight: 500; }
.status span { max-width: 135px; }
.status.held span { color: var(--err-text); font-weight: 600; }
button { display: inline-flex; justify-content: center; align-items: center; gap: 7px; height: 40px; border-radius: 8px; padding: 0 15px; font-weight: 600; font-size: 14px; white-space: nowrap; }
button svg { width: 18px; height: 18px; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.stop-one { color: var(--err-text); background: var(--err-soft); border: 1px solid color-mix(in srgb, var(--err), var(--surface) 42%); }
.stop-one:enabled:hover { border-color: var(--err); background: color-mix(in srgb, var(--err) 14%, var(--surface)); }
.stop-all { color: white; background: #cc2b26; border: 1px solid #c02822; }
.stop-all:enabled:hover { background: #ad211d; }
.release { color: var(--text-2); background: var(--surface); border: 1px solid var(--input-border); font-weight: 500; }
.release:enabled:hover { color: var(--accent-text); border-color: var(--accent); }
button:disabled { cursor: not-allowed; color: var(--muted); background: var(--bg-subtle); border-color: var(--line); }
.compact { border: 0; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--bg-subtle); }
.compact .status { margin-right: auto; }
@container rfid (max-width: 970px) {
  .traffic:not(.compact) { padding-left: 10px; gap: 6px; }
  button { padding-inline: 9px; font-size: 13px; gap: 4px; }
}
@container rfid (max-width: 785px) {
  .traffic:not(.compact) { width: 100%; padding: 0; border-left: none; }
  .status { margin-right: auto; }
  .traffic:not(.compact) button { flex: 1; max-width: 144px; }
}
@container rfid (max-width: 460px) {
  .traffic { gap: 5px; }
  .traffic:not(.compact) { gap: 5px; }
  .compact { padding: 10px; }
  button { height: 42px; padding-inline: 4px; flex: 1; }
  .status { min-width: 85px; font-size: 11px; }
  .status b { font-size: 12px; }
  .traffic:not(.compact) svg { display: none; }
}
@container rfid (max-width: 345px) {
  .status { min-width: 72px; font-size: 10px; }
  .status b { gap: 2px; font-size: 11px; }
  button { font-size: 12px; }
  .compact button svg { display: none; }
}
</style>
