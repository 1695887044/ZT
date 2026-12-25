<template>
  <div class="rgv-tools" role="group" aria-label="三维视图" data-sign-obstacle>
    <select aria-label="跟随车辆或聚焦工位" data-rgv-focus :value="state.key" @change="emit('select', $event.target.value)">
      <option value="">跟随 / 聚焦</option>
      <optgroup v-if="vehicles.length" label="跟随车辆">
        <option v-for="item in vehicles" :key="item.key" :value="item.key">跟随 {{ item.label }}</option>
      </optgroup>
      <optgroup v-if="stations.length" label="聚焦工位">
        <option v-for="item in stations" :key="item.key" :value="item.key">聚焦 {{ item.label }}</option>
      </optgroup>
    </select>
    <button type="button" data-rgv-fit title="退出跟随或聚焦，恢复全线视角" @click="emit('select', '')">全景</button>
    <select aria-label="画质" data-rgv-quality :value="state.quality" @change="emit('quality', $event.target.value)">
      <option value="auto">自动细节</option>
      <option value="eco">省电</option>
      <option value="full">精细</option>
    </select>
    <button type="button" :aria-pressed="state.smooth" data-rgv-smooth
      title="平滑只在反馈点之间补帧，最多滞后 250 毫秒。切换到原值可直接查看反馈。" @click="emit('smooth')">
      {{ state.smooth ? '平滑' : '原值' }}
    </button>
    <span v-if="state.waiting" role="status">等待车位</span>
    <span v-else class="fps" title="实际绘制帧率，静止时按需绘制">{{ state.fps ? state.fps + ' FPS' : '静止' }}</span>
  </div>
</template>

<script setup>
const props = defineProps({ state: Object, options: Array })
const emit = defineEmits(['select', 'quality', 'smooth'])
const vehicles = props.options.filter(item => item.moving)
const stations = props.options.filter(item => !item.moving)
</script>

<style scoped>
.rgv-tools {
  position:absolute; top:10px; left:10px; z-index:4; max-width:calc(100% - 20px);
  display:flex; align-items:center; flex-wrap:wrap; gap:5px; padding:5px;
  border:1px solid #32445f; border-radius:9px; background:#0d192bea;
  color:#c6d6e9; font:13px/1.4 'Microsoft YaHei',system-ui,sans-serif;
  pointer-events:auto; box-sizing:border-box; color-scheme:dark;
}
.rgv-tools :is(button,select) {
  margin:0; border:1px solid #394e69; border-radius:5px; background:#192b43;
  font:inherit; color:#eff6ff; height:32px; max-width:100%; padding:0 8px; cursor:pointer;
}
.rgv-tools :is(button,select):hover { border-color:#73c9ed }
.rgv-tools [data-rgv-focus] { max-width:min(210px,100%); color:#92ddff }
.rgv-tools [aria-pressed=true] { background:#114353; color:#95f2e6; border-color:#247683 }
.rgv-tools span { padding:0 5px; color:#ffd483 }
.rgv-tools .fps { min-width:47px; font-variant-numeric:tabular-nums; color:#b3c9e2; text-align:center }
</style>
