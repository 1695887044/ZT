<template>
  <SignLayer ref="layer" :doc="doc" :targets="targets" :resolve="resolve" :active="active" :auto-pick="autoPick" :mm="mm" :dock="dock" />
  <div v-if="warning" class="sign-warning" role="alert">{{ warning }} <button type="button" class="btn small ghost" @click="warning = ''">知道了</button></div>
</template>
<script setup>
import { onMounted, ref, shallowRef } from 'vue'
import SignLayer from './SignLayer.vue'
import { readScene } from './sceneStorage.js'
import { emptySigns } from './signModel.js'
const props = defineProps({ dock:Object, autoPick:Boolean, mm:Number, scope:String, sceneId:String, targets:Array, cars:Array, resolve:Function, active:{ type:Boolean, default:true } })
const emit = defineEmits(['marks'])
const layer = ref(), doc = shallowRef(emptySigns()), warning = ref('')
try { doc.value = readScene(props.sceneId,'signs',props.targets).doc }
catch { warning.value = '信息牌配置不可用，原存档已保留。' }
onMounted(() => {
  if (!props.cars?.length) return
  try { emit('marks',readScene(props.sceneId,'marks',props.cars).doc) }
  catch { warning.value += '车身标识无法读取，原存档已保留。' }
})
defineExpose({ openHit: node=>layer.value?.openHit(node), update: c=>layer.value?.update(c), open: k=>layer.value?.open(k), reset:()=>layer.value?.reset() })
</script>
<style scoped>
.sign-warning{position:absolute;bottom:12px;left:10px;z-index:8;padding:10px;border-radius:8px;color:var(--text);background:var(--surface)}
</style>
