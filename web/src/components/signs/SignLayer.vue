<template>
  <div ref="layer" class="sign-layer">
    <Teleport v-if="dock" :to="dock">
      <details v-for="row in docked" :key="row.board.id" class="sign-reading" :data-sign-target-key="row.board.target">
        <summary>{{ row.values.name }} · <b>{{ row.values.reading ?? row.values.state }}</b></summary>
        <SignFace :layout="row.layout" :values="row.values" :active="active" :read-at="readAt" />
      </details>
    </Teleport>
    <svg v-if="visible.length" width="100%" height="100%" aria-hidden="true">
      <g v-for="row in visible" :key="row.board.id" :stroke="row.stroke" :visibility="row.outside ? 'hidden' : 'visible'">
        <line :x1="row.ax" :y1="row.ay" :x2="row.lx" :y2="row.ly" stroke-width="1.5"/>
        <circle :cx="row.ax" :cy="row.ay" r="3" :fill="row.stroke"/>
      </g>
    </svg>
    <div v-for="row in visible" :key="row.board.id" class="sign-card" :data-sign-target-key="row.board.target"
      :data-alarm="row.level" :style="{transform:row.transform, '--alarm':row.stroke}">
      <SignFace :layout="row.layout" :values="row.values" :active="active" :read-at="readAt" />
      <div v-if="row.level" class="sign-alert" role="status">
        <b>{{ LEVELS[row.level].name }}</b><span>{{ row.values.name }}{{ row.outside ? ' · 画面外' : '' }}</span>
      </div>
      <button v-if="row.board.mode === 'timed' || row.popup" class="sign-close" type="button" :aria-label="'关闭 ' + row.values.name + ' 信息牌'"
        @click.stop="close(row)">{{ row.popup ? '收起' : row.left + 's' }} ×</button>
    </div>
  </div>
</template>
<script setup>
import { shallowRef, ref, watch, computed, onMounted, onBeforeUnmount } from 'vue'
import { MM } from '../track-models/railProfile.js'
import { Vector3, Raycaster } from 'three'
import SignFace from './SignFace.vue'
import { clamp, remaining, triggerBoards } from './signModel.js'
import { placeSign } from './signPlacement.js'
import { resolveLayout } from './signBindings.js'
import { LEVELS, alarmLevel, alarmRank, shouldPopup } from './signRules.js'
import { useSignPlc } from './signPlc.js'
const props = defineProps({ stage: Object, dock: Object, autoPick:Boolean, mm:{type:Number,default:MM}, doc: Object, targets: Array, resolve: Function, readAt: Function, active: { type: Boolean, default: true } })
const layer = ref(null), visible = shallowRef([]), docked = shallowRef([])
const deadlines = new Map(), dismissed = new Map(), point = new Vector3()
let previous = new Map()
const entries = computed(() => {
  const targets = new Map(props.targets.map(t => [t.key, t]))
  const templates = new Map(props.doc.templates.map(t => [t.id, t]))
  return props.doc.boards.filter(b => b.enabled && targets.has(b.target) && !targets.get(b.target).dormant && templates.has(b.templateId))
    .map(board => {
      const layout = resolveLayout(templates.get(board.templateId), board)
      const rules = layout.items.filter(i => i.rules)
      return { board, target: targets.get(board.target), layout, rules,
        watchAlarm: rules.length > 0 && (board.mode === 'always' || board.popup !== 'off') }
    })
    .sort((a, b) => Number(a.target.moving) - Number(b.target.moving) || Number(b.board.mode === 'always') - Number(a.board.mode === 'always'))
})
// 限时牌收起后仍要接收报警点，不能依赖已卸载的牌面发起订阅。
const read = useSignPlc(() => props.active && !props.readAt && entries.value.some(e => e.watchAlarm && e.rules.some(i => i.plc?.deviceId && i.plc.variable)))
const watching = computed(() => entries.value.some(e => e.watchAlarm || e.board.mode !== 'timed'))
// 使用实例提供的节点做命中测试。嵌套机构优先，未配牌时交给上一级。
const ray = new Raycaster()
let stage, currentCamera, start, pointer, hovered, lastHover=0
function pickTargets(mode) {
  const roots=new Map()
  for (const {board,target} of entries.value) {
    if (board.mode!==mode) continue
    const state=props.resolve(target)
    for (const g of state?.pick || [state?.group]) if (g) roots.set(g,target.key)
  }
  return roots
}
function match(node, roots) {
  let key
  for (;node;node=node.parent) {
    if (!node.visible) return
    key ??= roots.get(node)
  }
  return key
}
function openHit(node) {
  const key=match(node,pickTargets('timed'))
  return key ? open(key) : false
}
function pick(e, mode) {
  if (!currentCamera || !props.active || !e) return
  const roots=pickTargets(mode)
  if (!roots.size) return
  const box=layer.value.getBoundingClientRect()
  ray.setFromCamera({x:2*(e.clientX-box.left)/box.width-1,y:1-2*(e.clientY-box.top)/box.height},currentCamera)
  for (const hit of ray.intersectObjects([...roots.keys()],true)) {
    const key=match(hit.object,roots)
    if (key) return key
  }
}
function move(e) { pointer=e.target.tagName==='CANVAS' && !e.buttons ? e : null }
function leave() { pointer=start=hovered=null }
function down(e) { start=e.button===0 && e.target.tagName==='CANVAS' ? e : null }
function up(e) {
  if (start && start.target===e.target && Math.hypot(start.clientX-e.clientX,start.clientY-e.clientY)<5) {
    const key=pick(e,'timed')
    if (key) open(key)
  }
  start=null
}
onMounted(()=>{
  stage=props.stage || layer.value.parentElement
  stage.addEventListener('pointermove',move)
  stage.addEventListener('pointerleave',leave)
  if (props.autoPick) { stage.addEventListener('pointerdown',down,true); stage.addEventListener('pointerup',up,true) }
})
onBeforeUnmount(()=>{
  stage?.removeEventListener('pointermove',move)
  stage?.removeEventListener('pointerleave',leave)
  stage?.removeEventListener('pointerdown',down,true)
  stage?.removeEventListener('pointerup',up,true)
})
function reset() {
  leave()
  deadlines.clear()
  dismissed.clear()
  previous.clear()
  visible.value = []
  docked.value = []
}
watch(() => props.doc, reset)
watch(entries,rows=>{
  const active=new Set(rows.map(r=>r.board.id))
  for (const cache of [deadlines,dismissed,previous]) for (const id of cache.keys()) if (!active.has(id)) cache.delete(id)
})
function open(key) {
  for (const board of props.doc.boards) if (board.target === key) dismissed.delete(board.id)
  return triggerBoards(props.doc.boards, key, deadlines, Date.now())
}
function close({board, level, popup}) {
  if (popup) dismissed.set(board.id, LEVELS[level].rank)
  deadlines.delete(board.id)
  previous.delete(board.id)
  visible.value = visible.value.filter(row => row.board !== board)
}
// 渲染循环提供当前相机和设备的世界位置。与仿真时钟分离，暂停或切后台也按实际时间到期。
function update(camera) {
  currentCamera=camera
  if (!props.active || !layer.value || !entries.value.length || !camera) {
    if (visible.value.length || docked.value.length) reset()
    return
  }
  if (!deadlines.size && !watching.value && !visible.value.length) return
  const now = Date.now(), next = [], readings = [], nextById = new Map()
  if (pointer && now-lastHover>=70) { hovered=pick(pointer,'hover'); lastHover=now }
  if (!pointer) hovered=null
  const w = layer.value.clientWidth, h = layer.value.clientHeight
  if (!w || !h) return
  // 侧别标签使用 translate 居中，顶部高度计也有独立的定位父级。
  const origin = layer.value.getBoundingClientRect()
  const occupied = []
  for (const el of stage.querySelectorAll('[data-sign-obstacle]')) {
    const r = el.getBoundingClientRect()
    if (r.width && r.height) occupied.push({ left: r.left - origin.left, right: r.right - origin.left,
      top: r.top - origin.top, bottom: r.bottom - origin.top })
  }
  for (const { board, target, layout, rules, watchAlarm } of entries.value) {
    let left = remaining(board, deadlines, now)
    if (board.mode==='hover' && hovered===target.key) left=Infinity
    if (!left) {
      deadlines.delete(board.id)
      if (!watchAlarm && board.mode!=='near') continue
    }
    const state = props.resolve(target)
    if (!state?.group) continue
    state.group.getWorldPosition(point)
    if (state.point) point.copy(state.point)
    if (board.mode==='near' && point.distanceTo(camera.position)<=board.distanceMm*props.mm) left=Infinity
    const data = { name:target.name,id:target.id,partId:target.partId,length:target.length,lineId:target.lineId,
      host:target.host || target.parent || target.vehicleId || target.station || target.equipmentId,offset:target.offset,
      side:({left:'左侧',right:'右侧'})[target.side],...state.values }
    if (target.field) data.value=data[target.field]
    const units=target.fields?.[target.field]?.match(/[(]([^)]+)[)]$/)?.[1]
    const unit=units || (target.field==='progress'?'%':target.offset!=null && target.kind!=='photoelectric'?'mm':'')
    data.reading=data.value==null?null:typeof data.value==='boolean'?(data.value?'是':'否'):String(data.value)+(unit?' '+unit:'')
    const level = rules.length ? alarmLevel(rules,data,props.readAt || read) : null
    const popup = board.mode !== 'always' && shouldPopup(board, level, dismissed)
    if (!left && !popup) continue
    point.y += state.raise ?? (target.moving ? 1.1 : target.key.startsWith('module:') ? .75 : 0)
    point.project(camera)
    const outside = !(Math.abs(point.z) <= 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1)
    const canDock = props.dock && !level && board.mode === 'always'
    if (outside && !canDock && !popup && !(board.mode === 'always' && alarmRank(board, level))) continue
    const ax = outside ? w - layout.width / 2 - 10 : (point.x + 1) * w / 2
    const ay = outside ? layout.height + 82 : (1 - point.y) * h / 2
    const box = placeSign(ax, ay, w, h, board, layout, outside ? occupied : [...occupied, { left: ax - 14, right: ax + 14, top: ay - 4, bottom: ay + 36 }], !!level)
    if (!box) continue
    // 单件预览中场地不足的常驻牌移到操作栏，可展开查看完整模板。报警牌始终留在画布上。
    const inDock = canDock && (outside || w < 610 || occupied.some(r =>
      box.left < r.right + 1 && box.right > r.left - 1 && box.top < r.bottom + 1 && box.bottom > r.top - 1))
    if (!inDock) occupied.push(box)
    const { x, y, scale } = box
    const transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) scale(' + scale + ')'
    const old = previous.get(board.id)
    // 仅位置变化时复用牌面数据，避免每帧重绘所有文字与仪表。
    const values = old && Object.keys(data).length === Object.keys(old.values).length && Object.keys(data).every(k => Object.is(data[k], old.values[k])) ? old.values : data
    const lx = clamp(ax, x + 5, box.right - 5), ly = clamp(ay, y, box.bottom)
    const row = old && old.layout === layout && old.values === values && old.left === left && old.transform === transform && old.ax === ax && old.ay === ay && old.lx === lx && old.ly === ly && old.level === level && old.popup === popup && old.outside === outside
      ? old : { board, layout, left, transform, ax, ay, lx, ly, level, popup, outside, stroke: LEVELS[level]?.color || (target.moving ? '#3186e4' : '#0b9889'), values }
    if (inDock) readings.push(row)
    else next.push(row)
    nextById.set(board.id, row)
  }
  previous = nextById
  if (readings.length !== docked.value.length || readings.some((r,i) => docked.value[i] !== r)) docked.value = readings
  if (next.length !== visible.value.length || next.some((r,i) => visible.value[i] !== r)) visible.value = next
}
defineExpose({ update, open, openHit, reset })
</script>
<style scoped>
.sign-reading { flex: 1 1 auto; min-width: 0; max-width: 100%; overflow: auto; border: 1px solid var(--line); background: var(--surface); border-radius: 8px; color: var(--text); font-size: 12px; }
.sign-reading summary { padding: 7px; cursor: pointer; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.sign-reading b { color: var(--accent-text); white-space: nowrap; }
.sign-reading[open] { flex-basis: 100%; padding-bottom: 6px; }
.sign-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3}
.sign-card{position:absolute;top:0;left:0;transform-origin:top left}
.sign-card[data-alarm]{outline:2px solid var(--alarm);border-radius:10px;z-index:1}
.sign-card[data-alarm=fault]{z-index:2}
.sign-alert{position:absolute;bottom:calc(100% + 2px);left:0;max-width:100%;padding:3px 7px;font:600 12px/1.25 system-ui;color:#111b2c;background:var(--alarm);border-radius:6px 6px 0 0;display:flex;gap:6px;white-space:nowrap;box-sizing:border-box}
.sign-alert:has(+button){max-width:calc(100% - 58px)}.sign-alert span{overflow:hidden;text-overflow:ellipsis}
.sign-close{pointer-events:auto;position:absolute;right:0;bottom:calc(100% + 2px);background:#122238;color:#fff;border:1px solid #869cb1;border-radius:6px;padding:3px 8px;font:12px/1.25 system-ui;cursor:pointer}
</style>
